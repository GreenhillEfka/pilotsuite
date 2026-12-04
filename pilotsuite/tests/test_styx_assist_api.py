import json
import secrets
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings

ROUTE = '/api/v1/styx/assist'


class StyxAssistAdmissionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.settings = Settings(root, root / 'options.json', canonical_build=True,
                                 ingress_allowed_peers=('127.0.0.1',))
        self.key = secrets.token_urlsafe(32)
        self.options = dict(styx_assist_key=self.key, styx_assist_peer='127.0.0.2',
                            styx_assist_zone_id='test', styx_assist_zone_revision=1,
                            styx_assist_ollama_url='http://127.0.0.1:11434', styx_assist_model='qwen2.5:1.5b')

    async def client(self, options, settings=None):
        self.settings.options_path.write_text(json.dumps(options), encoding='utf-8')
        client = TestClient(TestServer(create_app(settings or self.settings)))
        self.addAsyncCleanup(client.close)
        await client.start_server()
        return client

    async def test_stock_has_no_machine_route_and_workspace_loads(self):
        client = await self.client({})
        self.assertEqual((await client.post(ROUTE, json={'text': 'Hallo'})).status, 404)
        self.assertEqual((await client.get('/')).status, 200)

    async def test_ingress_peer_never_grants_machine_route(self):
        client = await self.client(self.options)
        headers = {'Authorization': 'Bearer ' + self.key, 'X-Forwarded-For': '127.0.0.2'}
        self.assertEqual((await client.post(ROUTE, headers=headers, json={'text': 'Hallo'})).status, 403)
        self.assertEqual((await client.post(ROUTE.replace('/styx/', '//styx/'), headers=headers,
                                            json={'text': 'Hallo'})).status, 403)

    async def test_invalid_bridge_options_do_not_break_workspace_or_open_route(self):
        for overrides in ({'styx_assist_peer': '127.0.0.1'},
                          {'styx_assist_ollama_url': 'https://ollama.com:443'},
                          {'styx_assist_ollama_url': 'http://127.0.0.1:11434/'},
                          {'styx_assist_model': 'qwen3:32b-cloud'}):
            with self.subTest(overrides=overrides):
                client = await self.client(self.options | overrides)
                self.assertEqual((await client.get('/')).status, 200)
                self.assertEqual((await client.post(ROUTE, json={'text': 'Hallo'})).status, 404)
                await client.close()

    async def test_exact_peer_and_key_do_not_open_neighbor_routes(self):
        settings = replace(self.settings, ingress_allowed_peers=('127.0.0.2',))
        client = await self.client(self.options | {'styx_assist_peer': '127.0.0.1'}, settings)
        headers = {'Authorization': 'Bearer ' + self.key}
        self.assertEqual((await client.get('/api/v1/zones', headers=headers)).status, 403)
        self.assertEqual((await client.post(ROUTE, headers=headers, json={'text': '  '})).status, 400)
        self.assertEqual((await client.post(ROUTE, headers=headers, json={'text': 'Status'})).status, 409)

    async def test_hermes_uses_only_the_pinned_private_inference_route(self):
        calls = []
        response_model = 'gpt-6.2-sol'
        broker_key = secrets.token_urlsafe(32)
        broker = web.Application()

        async def infer(request):
            calls.append(await request.json())
            self.assertEqual(request.headers.get('Authorization'), 'Bearer ' + broker_key)
            if response_model is None:
                raise web.HTTPServiceUnavailable()
            return web.json_response({'model': response_model, 'focus': 'struktur'})

        broker.router.add_post('/v1/styx/infer', infer)
        upstream = TestServer(broker)
        await upstream.start_server()
        self.addAsyncCleanup(upstream.close)
        settings = replace(self.settings, ingress_allowed_peers=('127.0.0.2',))
        stock = await self.client({}, settings)
        zone = await stock.app[SERVICE_KEY].zones.save(dict(name='Werkstatt', area_ids=['werkbank'],
            extra_entity_ids=[], enabled=True, profile='observe'))
        await stock.close()
        client = await self.client(self.options | dict(styx_assist_peer='127.0.0.1',
            styx_assist_zone_id=zone['zone_id'], styx_assist_zone_revision=zone['revision'],
            styx_assist_provider='hermes_inference', styx_assist_model='gpt-6.2-sol',
            styx_assist_hermes_url=f'http://127.0.0.1:{upstream.port}', styx_assist_hermes_key=broker_key,
            styx_assist_ollama_url=f'http://127.0.0.1:{upstream.port}'), settings)
        headers = {'Authorization': 'Bearer ' + self.key}
        question = {'text': 'Welche Teilräume sind in der Werkstatt hinterlegt?'}
        response = await client.post(ROUTE, headers=headers, json=question)
        self.assertEqual(response.status, 200)
        self.assertIn('Werkstatt', (await response.json())['speech'])
        self.assertEqual(calls, [question])
        response_model = 'other-model'
        self.assertEqual((await client.post(ROUTE, headers=headers, json=question)).status, 503)
        response_model = None
        self.assertEqual((await client.post(ROUTE, headers=headers, json=question)).status, 503)
        self.assertEqual(calls, [question] * 3)

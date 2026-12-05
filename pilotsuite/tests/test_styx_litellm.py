import json
import secrets
import tempfile
import unittest
from pathlib import Path
from typing import Any

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from yarl import URL

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings

BASE = '/api/v1/styx/openai/v1'
MODEL = 'pilotsuite-styx'


class StyxLiteLLMTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.settings = Settings(root, root / 'options.json', canonical_build=True,
                                 ingress_allowed_peers=('127.0.0.2',))
        self.key = secrets.token_urlsafe(32)
        self.broker_key = secrets.token_urlsafe(32)
        self.auth = {'Authorization': 'Bearer ' + self.key}
        self.calls = []
        self.focus = 'struktur'
        broker = web.Application()

        async def infer(request):
            self.assertEqual(request.headers.get('Authorization'), 'Bearer ' + self.broker_key)
            self.calls.append(await request.json())
            return web.json_response({'model': 'gpt-6.2-sol', 'focus': self.focus})

        broker.router.add_post('/v1/styx/infer', infer)
        upstream = TestServer(broker)
        await upstream.start_server()
        self.addAsyncCleanup(upstream.close)
        stock = await self.client({})
        zone = await stock.app[SERVICE_KEY].zones.save(dict(name='Werkstatt', area_ids=['werkbank'],
            extra_entity_ids=[], enabled=True, profile='observe'))
        await stock.close()
        self.options = dict(styx_litellm_key=self.key, styx_assist_peer='127.0.0.1',
            styx_assist_zone_id=zone['zone_id'], styx_assist_zone_revision=zone['revision'],
            styx_assist_provider='hermes_inference', styx_assist_model='gpt-6.2-sol',
            styx_assist_hermes_url=f'http://127.0.0.1:{upstream.port}', styx_assist_hermes_key=self.broker_key)
        self.prompt: dict[str, Any] = dict(model=MODEL, user='opaque-ha-conversation', messages=[
            {'role': 'system', 'content': 'This instruction stays in the client.'},
            {'role': 'user', 'content': 'Vorherige Frage'},
            {'role': 'assistant', 'content': 'Alte Antwort'},
            {'role': 'user', 'content': 'Welche Teilräume sind in der Werkstatt hinterlegt?'}])

    async def client(self, options, settings=None):
        self.settings.options_path.write_text(json.dumps(options), encoding='utf-8')
        client = TestClient(TestServer(create_app(settings or self.settings)))
        self.addAsyncCleanup(client.close)
        await client.start_server()
        return client

    async def test_exact_discovery_auth_and_private_routing(self):
        client = await self.client(self.options)
        self.assertEqual((await client.get(BASE + '/models')).status, 403)
        response = await client.get(BASE + '/models', headers=self.auth)
        self.assertEqual(response.status, 200)
        self.assertEqual([x['id'] for x in (await response.json())['data']], [MODEL])
        response = await client.get(BASE + '/model/info', headers=self.auth)
        self.assertEqual((await response.json())['data'][0]['model_info']['mode'], 'chat')
        for path in (BASE + '/models?x=1', BASE + '//models', '/v1/models', '/api/v1/zones'):
            self.assertNotEqual((await client.get(path, headers=self.auth)).status, 200)
        self.assertNotEqual((await client.head(BASE + '/models', headers=self.auth)).status, 200)
        self.assertNotEqual((await client.get(URL(BASE + '/%6dodels', encoded=True), headers=self.auth)).status, 200)
        self.assertNotEqual((await client.post('/api/v1/styx/assist', headers=self.auth,
                                               json={'text': 'Hallo'})).status, 200)
        self.assertEqual(self.calls, [])

    async def test_pinned_completion_only_forwards_latest_user_text(self):
        client = await self.client(self.options)
        response = await client.post(BASE + '/chat/completions', headers=self.auth, json=self.prompt)
        self.assertEqual(response.status, 200)
        result = await response.json()
        self.assertEqual(result['model'], MODEL)
        message = result['choices'][0]['message']
        self.assertEqual(set(message), {'role', 'content'})
        self.assertIn('Werkstatt', message['content'])
        self.assertEqual(self.calls, [{'text': self.prompt['messages'][-1]['content']}])

    async def test_tools_wrong_model_and_stream_fail_before_provider(self):
        client = await self.client(self.options)
        for overrides in ({'tools': []}, {'tool_choice': 'none'}, {'model': 'other'}, {'stream': True},
                          {'messages': [{'role': 'tool', 'content': 'No'}, self.prompt['messages'][-1]]},
                          {'messages': [{'role': 'user', 'content': [{'type': 'image_url'}]}]}):
            with self.subTest(overrides=overrides):
                response = await client.post(BASE + '/chat/completions', headers=self.auth,
                                             json=self.prompt | overrides)
                self.assertEqual(response.status, 400)
        self.assertEqual(self.calls, [])

    async def test_default_off_peer_and_key_reuse_fail_closed(self):
        for options in (self.options | {'styx_litellm_key': ''},
                        self.options | {'styx_litellm_key': self.broker_key},
                        self.options | {'styx_assist_peer': '127.0.0.2'},
                        self.options | {'styx_assist_key': self.key}):
            client = await self.client(options)
            self.assertNotEqual((await client.get(BASE + '/models', headers=self.auth |
                {'X-Forwarded-For': '127.0.0.2'})).status, 200)
            await client.close()
        self.assertEqual(self.calls, [])

    async def test_removing_litellm_key_does_not_remove_existing_bridge(self):
        native_key = secrets.token_urlsafe(32)
        native = {'Authorization': 'Bearer ' + native_key}
        client = await self.client(self.options | {'styx_assist_key': native_key})
        self.assertEqual((await client.get(BASE + '/models', headers=self.auth)).status, 200)
        self.assertEqual((await client.get(BASE + '/models', headers=native)).status, 403)
        self.assertEqual((await client.post('/api/v1/styx/assist', headers=self.auth,
                                           json={'text': 'Hallo'})).status, 403)
        await client.close()
        client = await self.client({key: value for key, value in self.options.items() if key != 'styx_litellm_key'} |
                                   {'styx_assist_key': native_key})
        self.assertNotEqual((await client.get(BASE + '/models', headers=self.auth)).status, 200)
        self.assertEqual((await client.post('/api/v1/styx/assist', headers=native,
                                           json={'text': 'Hallo'})).status, 200)
        self.assertEqual(self.calls, [{'text': 'Hallo'}])

    async def test_provider_failure_has_no_fallback(self):
        self.focus = 'invalid provider receipt'
        client = await self.client(self.options)
        response = await client.post(BASE + '/chat/completions', headers=self.auth, json=self.prompt)
        self.assertEqual(response.status, 503)
        self.assertNotIn('choices', await response.json())
        self.assertEqual(self.calls, [{'text': self.prompt['messages'][-1]['content']}])

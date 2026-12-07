import asyncio
import json
import secrets
import tempfile
import unittest
from pathlib import Path
from typing import Any

from aiohttp import ClientSession, TCPConnector, web
from aiohttp.test_utils import TestClient, TestServer
from yarl import URL

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings

BASE = '/api/v1/styx/openai/v1'
MODEL = 'pilotsuite-styx'
HISTORY_NOTICE = ('Diese Antwort berücksichtigt nur deine aktuelle Frage. '
                  'Wenn du dich auf etwas aus dem bisherigen Gespräch beziehst, nenne es bitte noch einmal.')


class StyxLiteLLMTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.settings = Settings(root, root / 'options.json', canonical_build=True,
                                 ingress_allowed_peers=('127.0.0.2',))
        self.key = secrets.token_urlsafe(32)
        self.broker_key = secrets.token_urlsafe(32)
        self.auth = {'Authorization': 'Bearer ' + self.key}
        self.calls = []
        self.raw_calls = []
        self.focus = 'struktur'
        self.broker_entered = asyncio.Event()
        self.broker_release = asyncio.Event()
        self.broker_release.set()
        self.broker_status = 200
        broker = web.Application()

        async def infer(request):
            self.assertEqual(request.headers.get('Authorization'), 'Bearer ' + self.broker_key)
            raw = await request.read()
            self.raw_calls.append(raw)
            self.calls.append(json.loads(raw))
            self.broker_entered.set()
            await asyncio.wait_for(self.broker_release.wait(), 10)
            return web.json_response({'model': 'gpt-6.2-sol', 'focus': self.focus}, status=self.broker_status)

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

    async def test_only_a_prior_user_assistant_exchange_adds_the_notice(self):
        client = await self.client(self.options)
        system, user, assistant, latest = self.prompt['messages']

        async def completion(*history):
            response = await client.post(BASE + '/chat/completions', headers=self.auth,
                                         json=self.prompt | {'messages': [system, *history, latest]})
            self.assertEqual(response.status, 200)
            return (await response.json())['choices'][0]['message']['content']

        fresh = await completion()
        self.assertIn('Werkstatt', fresh)
        self.assertNotIn(HISTORY_NOTICE, fresh)
        for history in ((user,), (assistant,), (assistant, user),
                        (user | {'content': ' '}, assistant), (user, assistant | {'content': ''})):
            with self.subTest(history=history):
                self.assertEqual(await completion(*history), fresh)
        for history in ((user, assistant), (user, assistant, user, assistant)):
            with self.subTest(history=history):
                prior = await completion(*history)
                self.assertEqual(prior, f'{fresh}\n\n{HISTORY_NOTICE}')
                self.assertEqual(prior.count(HISTORY_NOTICE), 1)
        self.assertEqual(self.calls, [{'text': latest['content']}] * 8)
        self.assertEqual(self.raw_calls, [self.raw_calls[0]] * 8)

    async def test_shared_gateway_auth_is_litellm_only(self):
        native_key = secrets.token_urlsafe(32)
        options = {k: v for k, v in self.options.items() if k != 'styx_assist_peer'}
        client = await self.client(options | {'styx_litellm_shared_peer': '127.0.0.1',
                                              'styx_assist_key': native_key})
        for path in ('/models', '/model/info'):
            self.assertEqual((await client.get(BASE + path, headers=self.auth)).status, 200)
            for headers in ({}, {'Authorization': 'Bearer ' + native_key},
                            {'Authorization': 'Bearer ' + self.broker_key},
                            [('Authorization', self.auth['Authorization'])] * 2,
                            self.auth | {'X-Forwarded-For': '127.0.0.1'},
                            self.auth | {'X-Ingress-Path': '/fixture'}):
                self.assertEqual((await client.get(BASE + path, headers=headers)).status, 403)
        for path in ('/api/v1/zones', '/api/v1/status', '/', BASE + '//models'):
            self.assertEqual((await client.get(path, headers=self.auth)).status, 403)
        self.assertEqual((await client.post('/api/v1/styx/assist',
            headers={'Authorization': 'Bearer ' + native_key}, json={'text': 'Hallo'})).status, 403)
        self.assertEqual((await client.post(BASE + '/chat/completions', json=self.prompt)).status, 403)
        for peer in ('127.0.0.2', '127.0.0.3'):  # Ingress and unrelated transport source.
            async with ClientSession(connector=TCPConnector(local_addr=(peer, 0))) as other:
                async with other.get(client.make_url(BASE + '/models'), headers=self.auth) as response:
                    self.assertEqual(response.status, 403)
        self.assertEqual(self.calls, [])
        self.assertEqual((await client.post(BASE + '/chat/completions', headers=self.auth,
                                           json=self.prompt)).status, 200)
        self.assertEqual(self.calls, [{'text': self.prompt['messages'][-1]['content']}])

    async def test_invalid_shared_peer_and_credential_reuse_do_not_fall_back(self):
        for changes in ({'styx_litellm_shared_peer': '127.0.0.2'},
                        {'styx_litellm_shared_peer': '0.0.0.0'},
                        {'styx_litellm_shared_peer': '127.0.0.0/8'},
                        {'styx_litellm_shared_peer': None},
                        {'styx_litellm_key': self.broker_key},
                        {'styx_assist_key': self.key}):
            with self.subTest(fields=tuple(changes)):
                client = await self.client(self.options | {'styx_litellm_shared_peer': '127.0.0.1'} | changes)
                response = await client.get(BASE + '/models', headers=self.auth)
                self.assertNotEqual(response.status, 200)
                await client.close()
        self.assertEqual(self.calls, [])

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
        for self.broker_status in (200, 502):
            with self.subTest(broker_status=self.broker_status):
                response = await client.post(BASE + '/chat/completions', headers=self.auth, json=self.prompt)
                await self.assert_error_contract(response, 503, 'model')
        self.assertEqual(self.calls, [{'text': self.prompt['messages'][-1]['content']}] * 2)

    async def test_only_litellm_busy_disables_sdk_retry(self):
        native_key = secrets.token_urlsafe(32)
        client = await self.client(self.options | {'styx_assist_key': native_key})
        path = BASE + '/chat/completions'
        self.broker_release.clear()

        async def hold_first_completion():
            async with client.post(path, headers=self.auth, json=self.prompt) as response:
                self.assertEqual(response.status, 200)
                self.assertNotIn('x-should-retry', response.headers)
                return await response.json()

        first = asyncio.create_task(hold_first_completion())
        try:
            await asyncio.wait_for(self.broker_entered.wait(), 5)
            async with client.post(path, headers=self.auth, json=self.prompt) as response:
                await self.assert_error_contract(response, 429, 'busy')
            async with client.post('/api/v1/styx/assist', headers={'Authorization': 'Bearer ' + native_key},
                                   json={'text': 'Legacy'}) as response:
                self.assertEqual(response.status, 429)
                self.assertEqual(await response.json(), {'error': 'busy'})
                self.assertNotIn('x-should-retry', response.headers)
            async with client.post(path, json=self.prompt) as response:
                await self.assert_error_contract(response, 403, 'denied')
            async with ClientSession(connector=TCPConnector(local_addr=('127.0.0.2', 0))) as other_peer:
                async with other_peer.post(client.make_url(path), headers=self.auth, json=self.prompt) as response:
                    await self.assert_error_contract(response, 403, 'denied')
            self.assertEqual(self.calls, [{'text': self.prompt['messages'][-1]['content']}])
        finally:
            self.broker_release.set()
            result = await first
        self.assertEqual(result['object'], 'chat.completion')

    async def assert_error_contract(self, response, status, code):
        self.assertEqual(response.status, status)
        self.assertEqual(response.content_type, 'application/json')
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        self.assertNotIn('Retry-After', response.headers)
        self.assertEqual(response.headers.getall('x-should-retry', []), ['false'] if status == 429 else [])
        self.assertEqual(await response.json(), {
            'error': {'message': code, 'type': 'styx_request_error', 'code': code}})

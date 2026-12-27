"""Product chat HTTP with a synthetic substitute for the in-image Ollama socket."""
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings

MODEL = 'qwen2.5:1.5b'
HEADERS = {'X-PilotSuite-Chat': '1', 'Sec-Fetch-Site': 'same-origin'}
QUESTION = {'mode': 'local', 'model': MODEL, 'messages': [{'role': 'user', 'content': 'Was ist 2+2?'}]}


class ProductChatTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.calls = []
        self.enterContext(patch('pilotsuite.chat_api.bundled_running', return_value=True))
        upstream = web.Application()

        async def route(req):
            self.calls.append((req.path, req.headers.get('Authorization'),
                               await req.json() if req.method == 'POST' else None))
            return web.json_response({'models': [{'name': MODEL}, {'name': 'qwen3:0.6b'},
                                                   {'name': 'other:cloud'}]} if req.method == 'GET' else
                                     {'model': MODEL, 'done': True, 'message': {'role': 'assistant', 'content': '4'}})

        upstream.router.add_get('/api/tags', route)
        upstream.router.add_post('/api/chat', route)
        self.ollama = TestServer(upstream)
        await self.ollama.start_server()
        self.addAsyncCleanup(self.ollama.close)

    async def client(self, *, ingress=True):
        root = Path(self.enterContext(tempfile.TemporaryDirectory(dir=self.root)))
        with patch.dict('os.environ', {'PILOTSUITE_CANONICAL_BUILD': '1', 'PILOTSUITE_DATA_DIR': str(root),
                        'PILOTSUITE_OPTIONS': str(root / 'options.json'), 'PILOTSUITE_OLLAMA_PORT': '1',
                        'PILOTSUITE_OLLAMA_CLOUD_KEY': 'ambient-test-only',
                        'PILOTSUITE_OLLAMA_CLOUD_MODELS': MODEL}, clear=True):
            settings = Settings.load()
        if ingress:
            settings = replace(settings, ingress_allowed_peers=('127.0.0.1',))
        with patch('pilotsuite.chat_api.PRODUCT_OLLAMA_URL', str(self.ollama.make_url('')), create=True):
            client = TestClient(TestServer(create_app(settings)))
            await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    async def test_canonical_text_only_using_existing_chat_and_two_model_choices(self):
        client = await self.client()
        index = await (await client.get('/')).text()
        self.assertIn('href="chat"', index)
        self.assertIn('href="belege"', index)
        page = await client.get('/chat')
        self.assertEqual(page.status, 200)
        self.assertIn('data-chat-product="true"', await page.text())
        self.assertIn('id="chat-model-picker" hidden', await page.text())
        self.assertIn('href="#styx-settings"', await page.text())
        self.assertEqual((await client.get('/assets/chat.js')).status, 200)
        self.assertEqual((await client.get('/api/v1/chat/brain')).status, 404)
        catalog = await client.get('/api/v1/chat/models')
        self.assertEqual(catalog.status, 200)
        self.assertEqual(await catalog.json(), {'local': ['qwen3:0.6b', MODEL], 'local_reachable': True,
                                                'cloud': [], 'archive_scopes': []})
        result = await client.post('/api/v1/chat', headers=HEADERS, json=QUESTION)
        self.assertEqual(result.status, 200)
        self.assertEqual(await result.json(), {'answer': '4', 'mode': 'local', 'model': MODEL})
        self.assertEqual([path for path, _, _ in self.calls], ['/api/tags', '/api/tags', '/api/chat'])
        self.assertTrue(all(auth is None for _, auth, _ in self.calls))
        payload = self.calls[-1][2]
        self.assertEqual(set(payload), {'model', 'stream', 'messages', 'keep_alive', 'options'})
        self.assertEqual(payload['messages'][1:], QUESTION['messages'])
        await self.ollama.close()
        for resp in (await client.get('/api/v1/chat/models'),
                     await client.post('/api/v1/chat', headers=HEADERS, json=QUESTION)):
            self.assertEqual(resp.status, 503)
            self.assertNotIn('answer', await resp.json())
        self.assertEqual(len(self.calls), 3)

    async def test_wrong_ingress_cloud_tools_context_or_egress_never_reach_model(self):
        denied = await self.client(ingress=False)
        spoofed = HEADERS | {'X-Forwarded-For': '172.30.32.2', 'X-Ingress-Path': '/fake'}
        self.assertEqual((await denied.get('/chat', headers=spoofed)).status, 403)
        self.assertEqual((await denied.get('/api/v1/chat/models', headers=spoofed)).status, 403)
        self.assertEqual((await denied.post('/api/v1/chat', headers=spoofed, json=QUESTION)).status, 403)
        client = await self.client()
        for headers in ({}, HEADERS | {'Sec-Fetch-Site': 'cross-site'}):
            self.assertEqual((await client.post('/api/v1/chat', headers=headers, json=QUESTION)).status, 403)
        for fields in ({'mode': 'cloud'}, {'cloud_consent': True}, {'archive': {}}, {'brain': {}},
                       {'scoped_evidence': {}}, {'tools': []}, {'model': 'different:cloud'},
                       {'endpoint': 'https://other.invalid'}, {'messages': [{'role': 'system', 'content': 'x'}]}):
            response = await client.post('/api/v1/chat', headers=HEADERS, json=QUESTION | fields)
            self.assertEqual(response.status, 400, fields)
        self.assertEqual(self.calls, [])

    async def test_no_model_calls_without_the_owned_runtime(self):
        client = await self.client()
        with patch('pilotsuite.chat_api.bundled_running', return_value=False):
            self.assertEqual((await client.get('/api/v1/chat/models')).status, 503)
            self.assertEqual((await client.post('/api/v1/chat', headers=HEADERS, json=QUESTION)).status, 503)
        self.assertEqual(self.calls, [])


class PresenceRoutingTests(unittest.TestCase):
    def test_local_signal_stops_before_provider(self):
        from pilotsuite.core.styx_zone_turn import zone_turn

        for text in ('Ist die Präsenz in „Labor“ aktiv?', 'Präsenzsignal Labor',
                     'Pra\u0308senzsignal Labor', 'Ist das Präsenzsignal aktiv?',
                     'Ist das Präsenzsignal im Labor Nord aktiv?', 'Präsenzsignal „Labor Nord“',
                     'Präsenzsignal im Labor', 'Temperatur im Labor'):
            with self.subTest(text=text):
                self.assertEqual((zone_turn(text) or {}).get('mode'), 'zone_review')

    def test_free_chat_stays_available(self):
        from pilotsuite.core.styx_zone_turn import zone_turn

        for text in ('Was ist ein Präsenzsignal?', 'Wie funktioniert eine Automation?',
                     'Erkläre mir das Präsenzsignal', 'Präsenzsignal und Automation vergleichen', 'Guten Tag'):
            self.assertIsNone(zone_turn(text), text)

    def test_short_signal_explanations_and_explicit_names(self):
        from pilotsuite.core.styx_zone_turn import zone_turn

        for text in ('Präsenzsignal erklären', 'Präsenzsignal Definition', 'Präsenzsignal Bedeutung',
                     'Präsenzsignal interpretieren?', 'Präsenzsignal verstehen'):
            with self.subTest(text=text):
                self.assertIsNone(zone_turn(text))
        for text in ('Präsenzsignal in „Bedeutung“', 'Präsenzsignal im Labor', 'Präsenzsignal „Definition“',
                     'Präsenzsignal in Labor', 'Präsenzsignal Labor?'):
            with self.subTest(text=text):
                self.assertEqual((zone_turn(text) or {}).get('mode'), 'zone_review')

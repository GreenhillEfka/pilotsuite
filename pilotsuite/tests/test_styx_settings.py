import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings

API = '/api/v1/chat/settings'
CHAT = '/api/v1/chat'
LOCAL = {'provider': 'ollama_local', 'model': 'qwen3:0.6b'}
OTHER = {'provider': 'ollama_local', 'model': 'qwen2.5:1.5b'}
CLOUD = {'provider': 'ollama_cloud', 'model': 'fixture-cloud'}
OPENAI = {'provider': 'openai', 'model': 'fixture-openai'}
HDR = {'X-PilotSuite-Chat': '1'}


class SettingsTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.settings = Settings(root, root / 'options.json', canonical_build=True,
                                 ingress_allowed_peers=('127.0.0.1',))
        self.codes = {}
        self.fake_response = None
        self.calls = []
        self.started = asyncio.Event()
        self.release = None
        self.installations = [LOCAL['model'], OTHER['model']]
        provider = web.Application()

        async def tags(_):
            return web.json_response({'models': [{'name': m} for m in self.installations]
                + [{'name': 'not-local', 'remote_host': 'external.invalid'}]})

        async def ask(request):
            data = await request.json()
            self.calls.append((request.path, data, request.headers.get('Authorization')))
            self.started.set()
            if self.release is not None:
                await self.release.wait()
            if code := self.codes.get(data['model']):
                return web.json_response({'error': 'internal'}, status=code)
            if self.fake_response is not None:
                return web.json_response(self.fake_response)
            if request.path.endswith('/responses'):
                return web.json_response({'model':data['model'], 'status':'completed', 'output':[{'type':'message', 'role':'assistant',
                    'content':[{'type':'output_text', 'text':'Antwort'}]}]})
            return web.json_response({'model':data['model'], 'done': True, 'message': {'role':'assistant','content':'Antwort'}})

        provider.router.add_get('/api/tags', tags)
        for path in ('/api/chat', '/cloud/chat', '/openai/responses'):
            provider.router.add_post(path, ask)
        upstream = TestServer(provider)
        await upstream.start_server()
        self.addAsyncCleanup(upstream.close)
        base = str(upstream.make_url('/')).rstrip('/')
        for name, value in {'LOCAL_URL': base, 'CLOUD_URL': base+'/cloud', 'OPENAI_URL': base+'/openai',
                            'CONNECTIONS_FILE': root/'connections.json'}.items():
            self.enterContext(patch('pilotsuite.core.styx_settings.' + name, value, create=True))
        provision = root/'connections.json'
        provision.write_text(json.dumps({'openai': {'key':'synthetic-project-grant', 'models':['fixture-openai']},
            'ollama_cloud': {'key':'synthetic-cloud-grant', 'models':['fixture-cloud']}}))
        provision.chmod(0o600)
        self.enterContext(patch('pilotsuite.chat_api.bundled_running', return_value=True))
        self.client = await self.start()

    async def start(self):
        client = TestClient(TestServer(create_app(self.settings)))
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    async def save(self, primary=LOCAL, fallback=None):
        response = await self.client.put(API, headers=HDR, json={'primary':primary,'fallback':fallback})
        self.assertEqual(response.status, 200)
        data = await response.json()
        self.assertEqual((data['primary'], data['fallback']), (primary, fallback))
        self.assertNotIn('synthetic-', json.dumps(data))

    async def turn(self, consent=False, **extra):
        state = await (await self.client.get(API)).json()
        return await self.client.post(CHAT, headers=HDR,
            json={'messages':[{'role':'user','content':'Guten Tag'}],'cloud_consent':consent,
                  'settings_revision':state['revision']} | extra)

    async def test_save_reload_and_exact_model(self):
        stock = await self.client.get(API)
        self.assertEqual(stock.status, 200)
        data = await stock.json()
        self.assertIsNone(data['fallback'])
        self.assertNotIn('not-local', data['providers']['ollama_local']['models'])
        self.assertTrue(data['recommendations'])
        await self.save(OTHER, LOCAL)
        await self.client.close()
        self.client = await self.start()
        self.assertEqual((await (await self.client.get(API)).json())['primary'], OTHER)
        response = await self.turn()
        self.assertEqual(response.status, 200)
        self.assertIsNone((await response.json())['fallback_reason'])
        self.assertEqual([x[1]['model'] for x in self.calls], [OTHER['model']])

    async def test_primary_failure_fallback_and_both_off(self):
        await self.save(LOCAL, OTHER)
        self.codes[LOCAL['model']] = 503
        response = await self.turn()
        self.assertEqual(response.status, 200)
        result = await response.json()
        self.assertEqual((result['provider'], result['model'], result['fallback_reason']),
                         ('ollama_local', OTHER['model'], 'provider_unavailable'))
        self.assertEqual(len(self.calls), 2)
        self.codes[OTHER['model']] = 503
        response = await self.turn()
        self.assertEqual(response.status, 503)
        self.assertEqual((await response.json())['code'], 'fallback_failed')
        self.assertEqual(len(self.calls), 4)

    async def test_no_fallback_for_auth_budget_or_unconsented_cloud(self):
        await self.save(LOCAL, CLOUD)
        for status in (401, 403, 429, 503):
            self.codes[LOCAL['model']] = status
            self.calls.clear()
            response = await self.turn(consent=status != 503)
            self.assertNotEqual(response.status, 200)
            self.assertEqual([row[0] for row in self.calls], ['/api/chat'])
        response = await self.turn(consent=True, brain={'private':'HA context'})
        self.assertEqual(response.status, 400)
        self.assertEqual(len(self.calls), 1)
        response = await self.turn(consent=True)
        self.assertEqual(response.status, 200)
        self.assertEqual([row[0] for row in self.calls[-2:]], ['/api/chat','/cloud/chat'])

    async def test_openai_responses_exact_model_and_no_private_context(self):
        await self.save(OPENAI, LOCAL)
        self.assertNotEqual((await self.turn()).status, 200)
        self.assertEqual(self.calls, [])
        response = await self.turn(consent=True)
        self.assertEqual(response.status, 200)
        [(path, body, auth)] = self.calls
        self.assertEqual((path, body['model'], body['input'], body['store'], auth),
            ('/openai/responses', OPENAI['model'], 'Guten Tag', False, 'Bearer synthetic-project-grant'))
        self.assertNotIn('tools', body)

    async def test_invalid_write_and_cross_site_leave_settings_unchanged(self):
        for payload, headers in (({'primary':{'provider':'ollama_local','model':'not-local'},'fallback':None}, HDR),
                ({'primary':LOCAL,'fallback':LOCAL}, HDR), ({'primary':LOCAL,'fallback':None}, {}),
                ({'primary':LOCAL,'fallback':None},HDR | {'Sec-Fetch-Site':'cross-site'})):
            self.assertNotEqual((await self.client.put(API, json=payload, headers=headers)).status, 200)
        self.assertIsNone((await (await self.client.get(API)).json())['primary'])
        self.assertEqual(self.calls, [])

    async def test_cloud_consent_for_previous_pair_does_not_authorize_new_pair(self):
        await self.save(LOCAL, CLOUD)
        state = await (await self.client.get(API)).json()
        await self.save(OPENAI, LOCAL)
        response = await self.turn(consent=True, settings_revision=state['revision'])
        self.assertEqual(response.status, 409)
        self.assertEqual(self.calls, [])

    async def test_can_not_save_new_target_during_turn(self):
        await self.save(LOCAL, CLOUD)
        self.release = asyncio.Event()
        running = asyncio.create_task(self.turn())
        try:
            await asyncio.wait_for(self.started.wait(), 4)
            response = await self.client.put(API, headers=HDR, json={'primary':OTHER,'fallback':CLOUD})
            self.assertEqual(response.status, 409)
            self.assertEqual((await response.json())['code'], 'settings_busy')
        finally:
            self.release.set()
            self.assertEqual((await asyncio.wait_for(running, 4)).status, 200)
        self.assertEqual((await (await self.client.get(API)).json())['primary'], LOCAL)

    async def test_missing_provisioning_is_not_advertised_or_selected(self):
        (self.settings.data_dir / 'connections.json').chmod(0o644)
        state = await (await self.client.get(API)).json()
        for name in ('openai','ollama_cloud'):
            self.assertEqual(state['providers'][name], {'status':'not_configured','models':[]})
        response = await self.client.put(API, headers=HDR, json={'primary':OPENAI,'fallback':None})
        self.assertEqual(response.status, 409)
        self.assertEqual(self.calls, [])

    async def test_withdrawn_cloud_binding_is_not_used_for_pending_fallback(self):
        await self.save(LOCAL, CLOUD)
        self.codes[LOCAL['model']] = 503
        self.release = asyncio.Event()
        running = asyncio.create_task(self.turn(consent=True))
        try:
            await asyncio.wait_for(self.started.wait(), 4)
            (self.settings.data_dir / 'connections.json').unlink()
        finally:
            self.release.set()
        self.assertEqual((await asyncio.wait_for(running, 4)).status, 409)
        self.assertEqual([x[0] for x in self.calls], ['/api/chat'])

    async def test_switching_away_and_back_does_not_restore_old_consent(self):
        await self.save(OPENAI, LOCAL)
        state = await (await self.client.get(API)).json()
        await self.save(LOCAL, CLOUD)
        await self.save(OPENAI, LOCAL)
        self.assertEqual((await self.turn(consent=True, settings_revision=state['revision'])).status, 409)
        self.assertEqual(self.calls, [])

    async def test_wrong_model_remote_alias_or_wrong_role_never_succeeds_or_falls_back(self):
        await self.save(LOCAL, OTHER)
        good = {'model':LOCAL['model'],'done':True,'message':{'role':'assistant','content':'Antwort'}}
        for variant in ({'model':OTHER['model']}, {'remote_host':'example.invalid'},
                        {'message':{'role':'user','content':'Antwort'}}):
            self.fake_response = good | variant
            self.assertEqual((await self.turn()).status, 502)
        self.assertEqual([x[1]['model'] for x in self.calls], [LOCAL['model']] * 3)

    async def test_invalid_charset_rejected_without_save_or_model_turn(self):
        for method, route in (('PUT', API),('POST', CHAT)):
            response = await self.client.request(method, route, data=b'{}', headers=HDR |
                                {'Content-Type':'application/json; charset=not-an-encoding'})
            self.assertEqual(response.status, 415)
        self.assertEqual(self.calls, [])

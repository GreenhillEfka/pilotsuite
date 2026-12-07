"""Private Assist HTTP contract with real app and loopback provider fixtures."""
import json
import secrets
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings

BASE = '/api/v1/styx/openai/v1'
MODEL = 'pilotsuite-styx'
PRIMARY = 'fixture-openai'
LOCAL = 'qwen2.5:1.5b'
SMALL = 'qwen3:0.6b'
PREFERRED = 'qwen3:4b-instruct-2507-q4_K_M'
APP_HEADER = {'X-PilotSuite-Chat': '1', 'X-Test-Ingress': '1'}
SETTINGS = '/api/v1/chat/settings'
CHAT = '/api/v1/chat'
CONNECTIONS = '/api/v1/chat/connections'
CLOUD = 'fixture-cloud:b'


class StyxAssistTextTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        # Also used as synthetic model IDs in redaction tests; keep the
        # first character valid for that grammar on every run.
        self.key = 'h' + secrets.token_urlsafe(32)
        self.primary_model = PRIMARY
        self.cloud_key = 'c' + secrets.token_urlsafe(32)
        self.provider_key = 'p' + secrets.token_urlsafe(32)
        # Secret bindings live outside the preference directory in the package.
        owner_dir = root / 'owner'
        owner_dir.mkdir()
        self.binding = owner_dir / 'assist-grant.json'
        self.binding.touch(mode=0o600)
        self.binding.write_text(json.dumps({'openai': {'key': self.provider_key, 'models': [PRIMARY]}}))
        self.enterContext(patch('pilotsuite.styx_assist_api.ASSIST_CONNECTIONS_FILE', self.binding, create=True))
        self.app_grant = owner_dir / 'app-grant.json'
        self.app_key = secrets.token_urlsafe(32)
        self.app_grant.touch(mode=0o600)
        self.app_grant.write_text(json.dumps({'openai': {'key': self.app_key, 'models': [PRIMARY]}}))
        self.enterContext(patch('pilotsuite.core.styx_settings.CONNECTIONS_FILE', self.app_grant))
        self.enterContext(patch('pilotsuite.styx_assist_api.bundled_running', lambda app: self.running, create=True))
        self.enterContext(patch('pilotsuite.chat_api.bundled_running', lambda app: self.running))
        self.running = True
        self.failure = None
        self.tags = [{'name': model} for model in (LOCAL, SMALL, PREFERRED)]
        self.ollama_failure = False
        self.local_model = None
        self.calls = []
        self.used_key = None
        self.openai = await self.start_primary()
        local = web.Application()

        async def tags(request):
            self.calls.append(('catalog', None))
            return web.json_response({'models': self.tags})

        async def chat(request):
            body = await request.json()
            self.assertNotIn('Authorization', request.headers)
            self.assertNotIn('tools', body)
            self.assertIn(body['model'], (LOCAL, SMALL, PREFERRED))
            self.local_model = body['model']
            self.assertEqual([msg['role'] for msg in body['messages']], ['system', 'user'])
            self.calls.append(('ollama', body['messages'][-1]['content']))
            if self.ollama_failure:
                return web.Response(status=503)
            return web.json_response({'model': body['model'], 'done': True, 'done_reason': 'stop',
                                      'message': {'role': 'assistant', 'content': 'Lokale Antwort.'}})

        local.router.add_get('/api/tags', tags)
        local.router.add_post('/api/chat', chat)

        async def cloud(request):
            self.calls.append(('cloud', None))
            self.assertTrue(request.headers.get('Authorization') == 'Bearer ' + self.cloud_key)
            self.assertEqual((await request.json())['model'], CLOUD)
            return web.json_response({'model': CLOUD, 'done': True,
                                      'message': {'role': 'assistant', 'content': 'Cloud-Antwort.'}})

        local.router.add_post('/cloud/chat', cloud)
        ollama = TestServer(local)
        await ollama.start_server()
        self.addAsyncCleanup(ollama.close)
        for name, value in {'OPENAI_URL': str(self.openai.make_url('/v1')),
                            'LOCAL_URL': str(ollama.make_url('/')).rstrip('/'),
                            'CLOUD_URL': str(ollama.make_url('/cloud'))}.items():
            self.enterContext(patch('pilotsuite.core.styx_settings.' + name, value))
        settings = Settings(root, root / 'options.json', canonical_build=True,
                            ingress_allowed_peers=('127.0.0.2',))
        settings.options_path.write_text(json.dumps({'styx_litellm_key': self.key,
            'styx_litellm_shared_peer': '127.0.0.1', 'styx_litellm_mode': 'text',
            'styx_litellm_openai_model': PRIMARY, 'styx_litellm_ollama_model': LOCAL}))
        self.settings = settings
        self.client = TestClient(TestServer(self.app()))
        self.addAsyncCleanup(self.client.close)
        await self.client.start_server()
        self.headers = {'Authorization': 'Bearer ' + self.key}

    def app(self):
        app = create_app(self.settings)

        @web.middleware
        async def fixture_ingress_peer(request, handler):
            # macOS does not bind 127.0.0.2 by default; simulate just the second
            # TCP peer for App requests. The shipped guard still runs for both.
            if request.headers.get('X-Test-Ingress') == '1':
                request = request.clone(remote='127.0.0.2')
            return await handler(request)

        app.middlewares.insert(0, fixture_ingress_peer)
        return app

    async def save(self, local=LOCAL):
        view = await (await self.client.get(SETTINGS, headers=APP_HEADER)).json()
        response = await self.client.put(SETTINGS, headers=APP_HEADER, json={
            'primary': {'provider': 'openai', 'model': self.primary_model},
            'fallback': {'provider': 'ollama_local', 'model': local},
            'settings_revision': view['revision'],
        })
        self.assertEqual(response.status, 200, await response.text())
        return await response.json()

    async def app_turn(self, view, consent=True, *, client=None):
        return await (self.client if client is None else client).post(CHAT, headers=APP_HEADER, json={
            'messages': [{'role': 'user', 'content': 'App-Test.'}],
            'settings_revision': view['revision'], 'cloud_consent': consent})

    async def save_local(self, fallback=None):
        view = await (await self.client.get(SETTINGS, headers=APP_HEADER)).json()
        response = await self.client.put(SETTINGS, headers=APP_HEADER, json={
            'primary': {'provider': 'ollama_local', 'model': PREFERRED},
            'fallback': fallback, 'settings_revision': view['revision'],
        })
        self.assertEqual(response.status, 200, await response.text())
        return await response.json()

    async def test_saved_local_primary_answers_both_callers_without_openai_grants(self):
        self.binding.unlink()
        self.app_grant.unlink()
        view = await self.save_local()  # Explicitly resolves legacy options with the canonical picker.
        question = 'Warum erscheint der Himmel blau?'
        async with TestClient(TestServer(self.app())) as restarted:
            self.calls.clear()
            await self.assert_answer(await self.turn(question, client=restarted), 'Lokale Antwort.')
            self.assertEqual(self.local_model, PREFERRED)
            loaded = await (await restarted.get(SETTINGS, headers=APP_HEADER)).json()
            for slot in ('primary', 'fallback', 'assist_text'):
                self.assertEqual(loaded[slot], view[slot])
            self.assertEqual(loaded['assist_text'], 'offline_selection')
            self.assertEqual(loaded['providers']['openai']['models'], [])
            response = await self.app_turn(loaded, False, client=restarted)
            self.assertEqual(response.status, 200, await response.text())
            self.assertEqual((await response.json())['answer'], 'Lokale Antwort.')
        self.assertEqual([call for call in self.calls if call[0] != 'catalog'],
                         [('ollama', question), ('ollama', 'App-Test.')])
        self.assertFalse(self.binding.exists())
        self.assertFalse(self.app_grant.exists())

    async def test_offline_primary_requires_existing_machine_auth_and_no_tools(self):
        await self.save_local()
        self.calls.clear()
        for headers in ({}, {'Authorization': 'Bearer ' + self.provider_key},
                        self.headers | {'X-Forwarded-For': '127.0.0.1'}, self.headers | APP_HEADER):
            with self.subTest(headers=tuple(headers)):
                self.assertEqual((await self.turn(headers=headers)).status, 403)
        self.assertEqual((await self.turn(tools=[])).status, 400)
        self.assertEqual((await self.turn('Nicht senden: ' + self.key)).status, 400)
        self.assertEqual((await self.turn('Nicht senden: ' + self.provider_key)).status, 400)
        self.assertEqual(self.calls, [])

    async def test_assist_does_not_infer_from_app_default_then_accepts_explicit_smaller_primary(self):
        # No legacy options: rejection must be the explicit-selection gate, not a conflict.
        options = json.loads(self.settings.options_path.read_text())
        del options['styx_litellm_openai_model'], options['styx_litellm_ollama_model']
        self.settings.options_path.write_text(json.dumps(options))
        async with TestClient(TestServer(self.app())) as restarted:
            view = await (await restarted.get(SETTINGS, headers=APP_HEADER)).json()
            self.assertEqual(view['default_local_model'], SMALL)
            self.calls.clear()
            response = await self.turn(client=restarted)
            self.assertEqual(response.status, 409)
            self.assertEqual((await response.json())['error']['code'], 'assist_selection_required')
            self.assertEqual(self.calls, [])
            response = await restarted.put(SETTINGS, headers=APP_HEADER, json={
                'primary': {'provider': 'ollama_local', 'model': LOCAL}, 'fallback': None,
                'settings_revision': view['revision'],
            })
            self.assertEqual(response.status, 200, await response.text())
            await self.assert_answer(await self.turn(client=restarted), 'Lokale Antwort.')
            self.assertEqual(self.local_model, LOCAL)

    async def test_assist_rejects_local_primary_with_any_configured_fallback(self):
        response = await self.client.put(CONNECTIONS, headers=APP_HEADER,
                                         json={'key': self.cloud_key, 'models': [CLOUD]})
        self.assertEqual(response.status, 200)
        for fallback in ({'provider': 'ollama_local', 'model': SMALL},
                         {'provider': 'ollama_cloud', 'model': CLOUD}):
            with self.subTest(provider=fallback['provider']):
                await self.save_local(fallback)
                self.calls.clear()
                response = await self.turn()
                self.assertEqual(response.status, 409)
                self.assertEqual((await response.json())['error']['code'], 'assist_selection_required')
                self.assertEqual(self.calls, [])

    async def test_offline_primary_never_substitutes_for_stopped_or_missing_model(self):
        await self.save_local()
        self.calls.clear()
        self.running = False
        response = await self.turn()
        self.assertEqual(response.status, 503)
        self.assertEqual((await response.json())['error']['code'], 'provider_unavailable')
        self.assertEqual(self.calls, [])
        self.running = True
        self.tags = [{'name': LOCAL}, {'name': PREFERRED, 'remote_host': 'fixture.invalid'}]
        response = await self.turn()
        self.assertEqual(response.status, 409)
        self.assertEqual((await response.json())['error']['code'], 'model_unavailable')
        self.assertEqual(self.calls, [('catalog', None)])

    async def test_old_options_do_not_replace_app_selection_and_one_save_controls_both_paths(self):
        path = self.settings.data_dir / 'styx-chat-preferences.json'
        self.assertFalse(path.exists())
        view = await (await self.client.get(SETTINGS, headers=APP_HEADER)).json()
        self.assertEqual(view.get('assist_text'), 'legacy_conflict')
        self.assertIsNone(view['primary'])
        self.assertFalse(path.exists())
        response = await self.turn()
        self.assertEqual((await response.json())['error']['code'], 'assist_legacy_conflict')
        self.assertEqual(self.calls, [('catalog', None)])
        view = await self.save(SMALL)
        self.assertEqual(view['assist_text'], 'configured_selection')
        denied = await self.app_turn(view, False)
        self.assertEqual(denied.status, 400)
        self.assertEqual((await denied.json())['code'], 'cloud_consent_required')
        self.assertFalse(any(kind == 'openai' for kind, _ in self.calls))
        self.assertEqual((await self.app_turn(view)).status, 200)
        self.assertEqual(self.used_key, 'Bearer ' + self.app_key)
        await self.assert_answer(await self.turn(), 'Primäre Antwort.')
        self.assertEqual(self.used_key, 'Bearer ' + self.provider_key)
        await self.openai.close()
        await self.assert_answer(await self.turn(),
                                 'Ollama-Fallback (lokal, OpenAI nicht erreichbar): Lokale Antwort.')
        self.assertEqual(self.local_model, SMALL)
        response = await self.app_turn(view)
        self.assertEqual(response.status, 200)
        self.assertEqual((await response.json())['model'], SMALL)
        self.assertEqual(self.local_model, SMALL)
        before = path.read_bytes()
        async with TestClient(TestServer(self.app())) as restarted:
            self.assertEqual((await (await restarted.get(SETTINGS, headers=APP_HEADER)).json())['assist_text'], 'configured_selection')
        self.assertEqual(path.read_bytes(), before)

    async def test_saved_local_app_choice_survives_conflicting_assist_options(self):
        path = self.settings.data_dir / 'styx-chat-preferences.json'
        self.addCleanup(path.unlink, missing_ok=True)
        path.write_text(json.dumps({'generation': '0' * 32, 'primary': {
            'provider': 'ollama_local', 'model': SMALL}, 'fallback': None}))
        path.chmod(0o600)
        before = path.read_bytes()
        view = await (await self.client.get(SETTINGS, headers=APP_HEADER)).json()
        self.assertEqual(view['assist_text'], 'legacy_conflict')
        self.assertEqual(view['primary']['model'], SMALL)
        self.assertEqual((await self.turn()).status, 409)
        app = await self.app_turn(view, False)
        self.assertEqual((await app.json())['model'], SMALL)
        for extra in ({}, {'settings_revision': 'stale'}):
            response = await self.client.put(SETTINGS, headers=APP_HEADER, json={
                'primary': {'provider': 'openai', 'model': PRIMARY},
                'fallback': {'provider': 'ollama_local', 'model': LOCAL}} | extra)
            self.assertEqual(response.status, 409)
            self.assertEqual(path.read_bytes(), before)

    async def test_shared_model_does_not_extend_assist_allowlist(self):
        await self.save()
        self.binding.write_text(json.dumps({'openai': {'key': self.provider_key, 'models': ['other-model']}}))
        self.calls.clear()
        response = await self.turn()
        self.assertEqual((await response.json())['error']['code'], 'model_unavailable')
        self.assertEqual(self.calls, [])

    async def test_product_chat_has_no_second_visible_picker(self):
        page = await self.client.get('/chat', headers=APP_HEADER)
        html = await page.text()
        self.assertIn('id="chat-model-picker" hidden', html)
        self.assertNotIn('id="chat-model" required', html)
        self.assertIn('id="styx-primary-model"', html)
        self.assertIn('id="styx-fallback-model"', html)
        self.assertIn('https://ollama.com/library/' + PREFERRED, html)
        self.assertIn('Bereits mitgeliefert', html)

    async def test_unconfigured_chat_uses_the_bundled_default_on_the_shared_transport(self):
        view = await (await self.client.get(SETTINGS, headers=APP_HEADER)).json()
        self.assertEqual(view['default_local_model'], SMALL)
        selection = {'messages': [{'role': 'user', 'content': 'Was ist Primzahl?'}],
                     'settings_revision': view['revision'], 'cloud_consent': False}
        response = await self.client.post(CHAT, headers=APP_HEADER,
                                          json=selection | {'default_local_model': LOCAL})
        self.assertEqual((await response.json())['code'], 'preferences_changed')
        self.assertFalse(any(kind == 'ollama' for kind, _ in self.calls))
        response = await self.client.post(CHAT, headers=APP_HEADER,
                                          json=selection | {'default_local_model': SMALL})
        self.assertEqual(response.status, 200)
        self.assertEqual((await response.json())['model'], SMALL)
        self.assertEqual([kind for kind, _ in self.calls if kind != 'catalog'], ['ollama'])

    async def start_primary(self, port=None):
        async def infer(request):
            body = await request.json()
            self.calls.append(('openai', body['input']))
            self.assertTrue(request.headers.get('Authorization') in ('Bearer ' + self.provider_key, 'Bearer ' + self.app_key))
            self.used_key = request.headers.get('Authorization')
            self.assertEqual(set(body), {'model', 'input', 'instructions', 'store', 'max_output_tokens'})
            self.assertIs(body['store'], False)
            self.assertEqual(body['model'], self.primary_model)
            if type(self.failure) is int:
                return web.Response(status=self.failure)
            if self.failure == 'withdraw':
                self.binding.unlink()
            if self.failure == 'incomplete':
                response = web.StreamResponse(headers={'Content-Type': 'application/json', 'Content-Length': '4096'})
                await response.prepare(request)
                await response.write(b'{')
                request.transport.close()
                return response
            return web.json_response({'model': self.primary_model, 'status': 'completed', 'output': [
                {'type': 'message', 'role': 'assistant', 'content': [
                    {'type': 'output_text', 'text': 'Primäre Antwort.'}]}]})

        app = web.Application()
        app.router.add_post('/v1/responses', infer)
        server = TestServer(app, port=port)
        await server.start_server()
        self.addAsyncCleanup(server.close)
        return server

    async def turn(self, text='Synthetische Frage.', *, client=None, headers=None, **extra: object):
        return await (self.client if client is None else client).post(BASE + '/chat/completions',
            headers=self.headers if headers is None else headers,
            json={'model': MODEL, 'user': 'fixture-agent', 'messages': [
                {'role': 'system', 'content': 'Nicht weitergeben.'},
                {'role': 'user', 'content': text}], **extra})

    async def assert_answer(self, response, text):
        self.assertEqual(response.status, 200, await response.text())
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        result = await response.json()
        self.assertEqual(result['model'], MODEL)
        self.assertEqual(result['choices'][0]['message'], {'role': 'assistant', 'content': text})

    async def test_same_client_and_alias_primary_fallback_then_primary_without_zone(self):
        self.app_grant.unlink()
        self.primary_model = 'fixture-model-2026-12-07'
        self.binding.write_text(json.dumps({'openai': {'key': self.provider_key, 'models': [self.primary_model]}}))
        grant_before = self.binding.read_bytes()
        initial = await self.client.get(SETTINGS, headers=APP_HEADER)
        self.assertEqual(initial.status, 200)
        view = await initial.json()
        self.assertEqual(view['assist_text'], 'legacy_conflict')
        saved = await self.save()  # Explicitly resolve the legacy selection with only the Assist grant.
        self.assertEqual(self.binding.read_bytes(), grant_before)
        self.assertFalse(self.app_grant.exists())
        self.assertIn(self.primary_model, view['providers']['openai']['models'])
        question = 'Warum erscheint der Himmel blau?'
        async with TestClient(TestServer(self.app())) as restarted:
            response = await restarted.get(SETTINGS, headers=APP_HEADER)
            self.assertEqual(response.status, 200)
            loaded = await response.json()
            for slot in ('primary', 'fallback', 'assist_text'):
                self.assertEqual(loaded[slot], saved[slot])
            self.assertEqual(loaded['providers']['openai']['app_models'], [])
            self.assertEqual(loaded['providers']['openai']['assist_models'], [self.primary_model])
            for key in (self.key, self.provider_key, self.app_key):
                self.assertNotIn(key, await response.text())
            self.calls.clear()
            denied = await restarted.post(CHAT, headers=APP_HEADER, json={
                'messages': [{'role': 'user', 'content': 'Nicht freigegebener App-Turn.'}],
                'settings_revision': loaded['revision'], 'cloud_consent': True})
            self.assertEqual(denied.status, 503)
            self.assertEqual((await denied.json())['code'], 'provider_not_configured')
            self.assertEqual(self.calls, [])
            self.assertEqual((await restarted.get(BASE + '/models', headers=self.headers)).status, 200)
            await self.assert_answer(await self.turn(question, client=restarted), 'Primäre Antwort.')
            self.assertEqual(self.used_key, 'Bearer ' + self.provider_key)
            port = self.openai.port
            await self.openai.close()
            await self.assert_answer(await self.turn('Zweiter Test.', client=restarted),
                                     'Ollama-Fallback (lokal, OpenAI nicht erreichbar): Lokale Antwort.')
            await self.start_primary(port)
            await self.assert_answer(await self.turn('Dritter Test.', client=restarted), 'Primäre Antwort.')
        self.assertEqual(self.calls, [('openai', question), ('catalog', None),
                                      ('ollama', 'Zweiter Test.'), ('openai', 'Dritter Test.')])

    async def test_app_only_selection_survives_reload_but_does_not_authorize_assist(self):
        self.binding.unlink()
        saved = await self.save()
        async with TestClient(TestServer(self.app())) as restarted:
            loaded = await (await restarted.get(SETTINGS, headers=APP_HEADER)).json()
            for slot in ('primary', 'fallback', 'assist_text'):
                self.assertEqual(loaded[slot], saved[slot])
            self.assertEqual(loaded['providers']['openai']['app_models'], [PRIMARY])
            self.assertEqual(loaded['providers']['openai']['assist_models'], [])
            self.calls.clear()
            allowed = await restarted.post(CHAT, headers=APP_HEADER, json={
                'messages': [{'role': 'user', 'content': 'Freigegebener App-Turn.'}],
                'settings_revision': loaded['revision'], 'cloud_consent': True})
            self.assertEqual(allowed.status, 200)
            self.assertEqual((await allowed.json())['answer'], 'Primäre Antwort.')
            self.assertEqual(self.used_key, 'Bearer ' + self.app_key)
            denied = await restarted.post(BASE + '/chat/completions', headers=self.headers,
                json={'model': MODEL, 'messages': [{'role': 'user', 'content': 'Assist ohne Freigabe.'}]})
            self.assertEqual(denied.status, 503)
            self.assertEqual((await denied.json())['error']['code'], 'provider_not_configured')
            self.assertEqual(self.calls, [('openai', 'Freigegebener App-Turn.')])

    async def test_shared_catalog_withholds_credential_like_ids_and_rejects_stale_assist_selection(self):
        self.app_grant.unlink()
        self.binding.write_text(json.dumps({'openai': {'key': self.provider_key,
            'models': [PRIMARY, self.key, self.provider_key, 'x' * 16, 'sk-project-2026-12-07',
                       'fixture-model-2026-13-07']}}))
        response = await self.client.get(SETTINGS, headers=APP_HEADER)
        self.assertEqual(response.status, 200)
        view = await response.json()
        self.assertEqual(view['providers']['openai']['models'], [PRIMARY])
        for secret in (self.key, self.provider_key):
            self.assertNotIn(secret, await response.text())
        self.binding.unlink()
        self.calls.clear()
        response = await self.client.put(SETTINGS, headers=APP_HEADER, json={
            'primary': {'provider': 'openai', 'model': PRIMARY},
            'fallback': {'provider': 'ollama_local', 'model': LOCAL},
            'settings_revision': view['revision'],
        })
        self.assertEqual(response.status, 409)
        self.assertEqual((await response.json())['code'], 'preferences_changed')
        self.assertFalse((self.settings.data_dir / 'styx-chat-preferences.json').exists())
        self.assertEqual(self.calls, [])

    async def test_dated_model_metadata_does_not_override_secret_redaction_or_app_owner_policy(self):
        candidate = 'sample-private-2026-12-07'
        another = 'fixture-other-2026-12-07'
        self.app_grant.write_text(json.dumps({'openai': {'key': self.app_key, 'models': [PRIMARY, another]}}))
        saved = await self.client.put(CONNECTIONS, headers=APP_HEADER, json={'key': candidate, 'models': [CLOUD]})
        self.assertEqual(saved.status, 200)
        self.binding.write_text(json.dumps({'openai': {'key': self.provider_key, 'models': [PRIMARY, candidate]}}))
        view = await (await self.client.get(SETTINGS, headers=APP_HEADER)).json()
        self.assertEqual(view['providers']['openai']['models'], [PRIMARY])
        self.assertEqual((await self.client.delete(CONNECTIONS, headers=APP_HEADER)).status, 200)
        async with TestClient(TestServer(self.app())) as restarted:
            response = await restarted.get(SETTINGS, headers=APP_HEADER)
            self.assertTrue(candidate not in await response.text())
            self.assertEqual((await response.json())['providers']['openai']['models'], [PRIMARY])

    async def test_openai_scope_collision_revokes_outbound_access_without_fallback(self):
        view = await self.save()
        self.assertEqual((await self.app_turn(view)).status, 200)
        self.assertTrue(self.used_key == 'Bearer ' + self.app_key)
        await self.assert_answer(await self.turn(), 'Primäre Antwort.')
        self.assertTrue(self.used_key == 'Bearer ' + self.provider_key)
        for side, collision in (('app', self.key), ('app', self.provider_key),
                                ('assist', self.app_key), ('assist', self.key)):
            with self.subTest(side=side, machine=collision == self.key):
                app_key = collision if side == 'app' else self.app_key
                assist_key = collision if side == 'assist' else self.provider_key
                self.app_grant.write_text(json.dumps({'openai': {'key': app_key, 'models': [PRIMARY]}}))
                self.binding.write_text(json.dumps({'openai': {'key': assist_key, 'models': [PRIMARY]}}))
                stale = await self.app_turn(view)
                self.assertEqual((await stale.json())['code'], 'preferences_changed')
                async with TestClient(TestServer(self.app())) as restarted:
                    for client in (self.client, restarted):
                        current = await (await client.get(SETTINGS, headers=APP_HEADER)).json()
                        same_egress = app_key == assist_key
                        self.calls.clear()
                        if side == 'app' or same_egress:
                            denied = await self.app_turn(current, client=client)
                            self.assertEqual(self.calls, [])
                            self.assertEqual((await denied.json()).get('code'), 'provider_not_configured')
                            self.assertEqual(current['providers']['openai']['app_models'], [])
                            connections = await client.get(CONNECTIONS, headers=APP_HEADER)
                            self.assertEqual((await connections.json())['openai']['status'], 'binding_conflict')
                        if side == 'assist' or same_egress:
                            denied = await self.turn(client=client)
                            self.assertEqual((await denied.json()).get('error', {}).get('code'), 'provider_not_configured')
                            self.assertEqual(current['providers']['openai']['assist_models'], [])
                        self.assertEqual(self.calls, [])
                        if side == 'app' and not same_egress:
                            await self.assert_answer(await self.turn(client=client), 'Primäre Antwort.')
                        if side == 'assist' and not same_egress:
                            self.assertEqual((await self.app_turn(current, client=client)).status, 200)

    async def test_managed_ollama_cloud_grant_collision_blocks_write_and_rotated_assist_scope(self):
        for bad in (self.key, self.provider_key):
            response = await self.client.put(CONNECTIONS, headers=APP_HEADER, json={'key': bad, 'models': [CLOUD]})
            self.assertEqual(response.status, 400)
            self.assertEqual((await response.json())['code'], 'invalid_request')
        response = await self.client.put(CONNECTIONS, headers=APP_HEADER, json={'key': self.cloud_key, 'models': [CLOUD]})
        self.assertEqual(response.status, 200)
        view = await (await self.client.get(SETTINGS, headers=APP_HEADER)).json()
        saved = await self.client.put(SETTINGS, headers=APP_HEADER, json={
            'primary': {'provider': 'ollama_cloud', 'model': CLOUD}, 'fallback': {'provider': 'ollama_local', 'model': LOCAL},
            'settings_revision': view['revision']})
        self.assertEqual(saved.status, 200)
        self.assertEqual((await self.app_turn(await saved.json())).status, 200)
        self.assertIn(('cloud', None), self.calls)
        self.binding.write_text(json.dumps({'openai': {'key': self.cloud_key, 'models': [PRIMARY]}}))
        async with TestClient(TestServer(self.app())) as restarted:
            for client in (self.client, restarted):
                view = await (await client.get(SETTINGS, headers=APP_HEADER)).json()
                self.assertEqual(view['providers']['ollama_cloud']['models'], [])
                self.assertEqual(view['providers']['openai']['assist_models'], [])
                credentials = await (await client.get(CONNECTIONS, headers=APP_HEADER)).json()
                self.assertEqual(credentials['ollama_cloud']['status'], 'binding_conflict')
                self.assertTrue(credentials['ollama_cloud']['removable'])
                self.calls.clear()
                denied = await self.app_turn(view, client=client)
                self.assertEqual((await denied.json())['code'], 'provider_not_configured')
                self.assertEqual(self.calls, [])

    async def test_auth_budget_and_uncertain_processing_never_fall_back_or_invite_retry(self):
        await self.save()
        self.calls.clear()
        for failure, code in ((401, 'auth_failed'), (403, 'auth_failed'), (429, 'budget_or_rate'),
                              (503, 'invalid_response'), ('incomplete', 'invalid_response')):
            with self.subTest(failure=failure):
                self.failure = failure
                response = await self.turn()
                self.assertNotEqual(response.status, 200)
                self.assertEqual((await response.json())['error']['code'], code)
                self.assertEqual(response.headers['x-should-retry'], 'false')
        self.assertEqual(self.calls, [('openai', 'Synthetische Frage.')] * 5)

    async def test_missing_or_revoked_assist_binding_does_not_authorize_ollama_or_app_grant(self):
        await self.save()
        self.calls.clear()
        self.failure = 'withdraw'
        response = await self.turn()
        self.assertEqual((await response.json())['error']['code'], 'preferences_changed')
        response = await self.turn()
        self.assertEqual((await response.json())['error']['code'], 'provider_not_configured')
        self.assertEqual(self.calls, [('openai', 'Synthetische Frage.')])

    async def test_unavailable_embedded_runtime_or_failed_local_model_is_terminal(self):
        await self.save()
        self.calls.clear()
        await self.openai.close()
        self.running = False
        response = await self.turn()
        self.assertEqual((await response.json())['error']['code'], 'fallback_failed')
        self.assertEqual(response.headers['x-should-retry'], 'false')
        self.assertEqual(self.calls, [])
        self.running = True
        self.ollama_failure = True
        response = await self.turn()
        self.assertEqual((await response.json())['error']['code'], 'fallback_failed')
        self.assertEqual(self.calls, [('catalog', None), ('ollama', 'Synthetische Frage.')])

    async def test_text_route_keeps_the_existing_peer_key_and_tool_guards(self):
        await self.save()
        self.calls.clear()
        for headers in ({}, self.headers | {'X-Forwarded-For': '127.0.0.1'}):
            self.assertEqual((await self.turn(headers=headers)).status, 403)
        for extra in ({'tools': []}, {'stream': True}, {'model': 'ollama'}):
            self.assertEqual((await self.turn(**extra)).status, 400)
        response = await self.turn('Nicht senden: ' + self.key)
        self.assertEqual(response.status, 400)
        self.assertEqual(self.calls, [])

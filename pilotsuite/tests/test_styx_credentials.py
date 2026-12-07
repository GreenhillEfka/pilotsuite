import json
import logging
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings

API = '/api/v1/chat/connections'
SETTINGS = '/api/v1/chat/settings'
KEY = 'synthetic-ollama-key-1405781'
MODELS = ['fixture-cloud:b']
PREF = {'primary':{'provider':'ollama_cloud','model':MODELS[0]},'fallback':None}
HEADERS = {'X-PilotSuite-Chat':'1'}


class CloudCredentialsTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.data = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.options = self.data/'options.json'
        self.owner = self.data/'owner'/'connections.json'
        self.owner.parent.mkdir()
        self.file = self.data/'styx-provider-secrets'/'ollama-cloud.json'
        self.settings = Settings(self.data, self.options, canonical_build=True,
                                ingress_allowed_peers=('127.0.0.1',))
        access_log = logging.getLogger('aiohttp.access')
        self.addCleanup(access_log.setLevel, access_log.level)
        access_log.setLevel(logging.INFO)
        self.enterContext(patch('pilotsuite.core.styx_settings.CONNECTIONS_FILE', self.owner))
        # Any attempted provider I/O in these tests is a failure, even a catalog request.
        self.egress = self.enterContext(patch('pilotsuite.core.styx_settings.StyxSettings._json',
                                              side_effect=AssertionError('unexpected egress')))
        self.client = await self.start(self.settings)

    async def start(self, settings):
        server = TestServer(create_app(settings))
        await server.start_server(access_log=logging.getLogger('aiohttp.access'))
        client = TestClient(server)
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    async def status(self, method='GET', expected=200, **kwargs):
        response = await self.client.request(method, API, **kwargs)
        self.assertEqual(response.status, expected)
        body = await response.text()
        self.assertNotIn(KEY, body)
        if expected == 200:
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            return json.loads(body)
        return {}

    async def save(self):
        return await self.status('PUT', headers=HEADERS, json={'key':KEY,'models':MODELS})

    async def test_store_restart_delete_and_keep_provider_preferences(self):
        self.assertEqual((await self.status())['ollama_cloud']['status'], 'not_configured')
        with self.assertLogs('aiohttp.access', level=logging.INFO) as logs:
            result = await self.save()
        self.assertEqual(result['ollama_cloud'], {'status':'saved','models':MODELS,'removable':True})
        self.assertNotIn(KEY, '\n'.join(logs.output))
        self.assertEqual(self.file.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.file.parent.stat().st_mode & 0o777, 0o700)
        self.assertEqual(json.loads(self.file.read_bytes())['key'], KEY)
        result = await self.client.put(SETTINGS, headers=HEADERS, json=PREF)
        self.assertEqual(result.status, 200)
        await self.client.close()
        self.client = await self.start(self.settings)
        self.assertEqual((await self.status())['ollama_cloud']['status'], 'saved')
        self.assertEqual((await self.status('DELETE', headers=HEADERS))['ollama_cloud']['status'], 'not_configured')
        self.assertFalse(self.file.exists())
        self.assertEqual((await self.status('DELETE', headers=HEADERS))['ollama_cloud']['status'], 'not_configured')
        current = await (await self.client.get(SETTINGS)).json()
        self.assertIsNone(current['primary'])
        self.assertTrue(current['withheld']['primary'])
        self.assertEqual(json.loads((self.data/'styx-chat-preferences.json').read_bytes())['primary'], PREF['primary'])
        self.assertEqual(current['providers']['ollama_cloud']['status'], 'not_configured')
        self.egress.assert_not_awaited()

    async def test_owner_binding_status_does_not_allow_ui_override(self):
        self.owner.write_text(json.dumps({'openai':{'key':'synthetic-project-key-976','models':['fixture']},
                                         'ollama_cloud':{'key':'owner-cloud-reader-5','models':MODELS}}))
        self.owner.chmod(0o600)
        result = await self.status()
        self.assertEqual(result['openai'], {'status':'owner_managed'})
        self.assertEqual(result['ollama_cloud']['status'], 'owner_managed')
        await self.status('PUT', expected=409, headers=HEADERS, json={'key':KEY,'models':MODELS})
        await self.status('DELETE', expected=409, headers=HEADERS)
        self.assertFalse(self.file.exists())
        self.egress.assert_not_awaited()

    async def test_unauthorized_mutation_alias_secret_and_unknown_fields_refused(self):
        await self.status('PUT', expected=403, json={'key':KEY,'models':MODELS})
        await self.status('DELETE', expected=403, headers=HEADERS | {'Sec-Fetch-Site':'cross-site'})
        for fields in ({'key':KEY, 'models':[KEY]}, {'key':KEY,'models':MODELS,'openai':True},
                       {'key':'a\nb','models':MODELS}):
            await self.status('PUT', expected=400, headers=HEADERS, json=fields)
        self.assertFalse(self.file.exists())
        self.egress.assert_not_awaited()

    async def test_foreign_ingress_and_nonproduct_are_not_credentials_surfaces(self):
        self.client = await self.start(Settings(self.data, self.options, canonical_build=True,
                                               ingress_allowed_peers=('127.0.0.2',)))
        await self.status(expected=403)
        self.client = await self.start(Settings(self.data, self.options, chat_enabled=True,
                                               ingress_allowed_peers=('127.0.0.1',)))
        await self.status(expected=404)
        self.egress.assert_not_awaited()

    async def test_symlink_directory_not_followed(self):
        outside = self.data/'outside'
        outside.mkdir(mode=0o700)
        self.file.parent.symlink_to(outside, target_is_directory=True)
        self.assertEqual((await self.status())['ollama_cloud']['status'], 'storage_unavailable')
        await self.status('PUT', expected=503, headers=HEADERS, json={'key':KEY,'models':MODELS})
        await self.status('DELETE', expected=503, headers=HEADERS)
        self.assertEqual(list(outside.iterdir()), [])

    async def test_new_binding_requires_consent_and_revokes_old_response_route(self):
        await self.save()
        saved = await self.client.put(SETTINGS, headers=HEADERS, json=PREF)
        self.assertEqual(saved.status, 200)
        revision = (await saved.json())['revision']
        body = {'messages':[{'role':'user','content':'Guten Tag'}], 'cloud_consent':False,
                'settings_revision':revision}
        denied = await self.client.post('/api/v1/chat', headers=HEADERS, json=body)
        self.assertEqual(denied.status, 400)
        self.egress.assert_not_awaited()
        self.egress.side_effect = None
        self.egress.return_value = {'model':MODELS[0], 'done':True,
                                    'message':{'role':'assistant','content':'Hallo'}}
        body['cloud_consent'] = True
        accepted = await self.client.post('/api/v1/chat', headers=HEADERS, json=body)
        self.assertEqual(accepted.status, 200)
        self.assertEqual((await accepted.json())['model'], MODELS[0])
        sent = self.egress.await_args
        assert sent is not None
        self.assertEqual(sent.kwargs['key'], KEY)
        await self.status('DELETE', headers=HEADERS)
        stale = await self.client.post('/api/v1/chat', headers=HEADERS, json=body)
        self.assertEqual(stale.status, 409)
        self.assertEqual(self.egress.await_count, 1)

    async def test_owner_overlay_can_remove_dormant_key_and_never_resurrects_consent(self):
        await self.save()
        response = await self.client.put(SETTINGS, headers=HEADERS, json=PREF)
        revision = (await response.json())['revision']
        self.owner.write_text(json.dumps({'ollama_cloud':{'key':'owner-cloud-reader-5','models':MODELS}}))
        self.owner.chmod(0o600)
        self.assertTrue((await self.status())['ollama_cloud']['removable'])
        after = await self.status('DELETE', headers=HEADERS)
        self.assertEqual(after['ollama_cloud']['status'], 'owner_managed')
        self.assertFalse(after['ollama_cloud']['removable'])
        self.assertFalse(self.file.exists())
        self.owner.unlink()
        stale = await self.client.post('/api/v1/chat', headers=HEADERS,
            json={'messages':[{'role':'user','content':'Hallo'}],'cloud_consent':True,'settings_revision':revision})
        self.assertEqual(stale.status, 409)
        self.egress.assert_not_awaited()

    async def test_unobserved_owner_overlay_invalidates_consent_after_removal(self):
        await self.save()
        response = await self.client.put(SETTINGS, headers=HEADERS, json=PREF)
        revision = (await response.json())['revision']
        self.owner.write_text(json.dumps({'ollama_cloud':{'key':'owner-cloud-reader-5','models':MODELS}}))
        self.owner.chmod(0o600)
        self.owner.unlink()
        state = await (await self.client.get(SETTINGS)).json()
        self.assertNotEqual(state['revision'], revision)

    async def test_owner_directory_created_and_removed_cannot_restore_old_consent(self):
        self.owner.parent.rmdir()
        await self.save()
        response = await self.client.put(SETTINGS, headers=HEADERS, json=PREF)
        revision = (await response.json())['revision']
        self.owner.parent.mkdir()
        self.owner.write_text(json.dumps({'ollama_cloud':{'key':'owner-cloud-reader-5','models':MODELS}}))
        self.owner.chmod(0o600)
        self.owner.unlink()
        self.owner.parent.rmdir()
        state = await (await self.client.get(SETTINGS)).json()
        self.assertNotEqual(state['revision'], revision)

    async def test_owner_file_becoming_invalid_in_place_does_not_restore_cloud_consent(self):
        await self.save()
        valid = json.dumps({'ollama_cloud':{'key':'owner-cloud-reader-5','models':MODELS}})
        for invalid in ('file-mode', 'malformed-json'):
            with self.subTest(invalid=invalid):
                self.owner.write_text(valid if invalid == 'file-mode' else '{')
                self.owner.chmod(0o640 if invalid == 'file-mode' else 0o600)
                response = await self.client.put(SETTINGS, headers=HEADERS, json=PREF)
                self.assertEqual(response.status, 200)
                revision = (await response.json())['revision']
                if invalid == 'file-mode':
                    self.owner.chmod(0o600)
                else:
                    self.owner.write_text(valid)
                self.assertEqual((await self.status())['ollama_cloud']['status'], 'owner_managed')
                if invalid == 'file-mode':
                    self.owner.chmod(0o640)
                else:
                    self.owner.write_text('{')
                self.egress.reset_mock()
                stale = await self.client.post('/api/v1/chat', headers=HEADERS, json={
                    'messages':[{'role':'user','content':'Hallo'}], 'cloud_consent':True, 'settings_revision':revision})
                self.assertEqual(stale.status, 409)
                self.egress.assert_not_awaited()

    async def test_owner_model_metadata_cannot_echo_app_managed_key(self):
        await self.save()
        for provider in ('openai', 'ollama_cloud'):
            with self.subTest(provider=provider):
                self.owner.write_text(json.dumps({provider:{'key':'owner-cloud-reader-5','models':[KEY, *MODELS]}}))
                self.owner.chmod(0o600)
                settings = await self.client.get(SETTINGS)
                self.assertEqual(settings.status, 200)
                self.assertNotIn(KEY, await settings.text())
                self.assertEqual((await settings.json())['providers'][provider]['models'], MODELS)
                view = await self.status()
                self.assertEqual(view['ollama_cloud']['models'], MODELS)
        self.egress.assert_not_awaited()

    async def test_replacement_does_not_publish_outgoing_key_in_models(self):
        await self.save()
        await self.status('PUT', expected=400, headers=HEADERS,
                          json={'key':'synthetic-replacement-01987','models':[KEY]})
        self.assertEqual(json.loads(self.file.read_bytes())['key'], KEY)

    async def test_invalid_regular_credential_is_deletable_without_reading(self):
        await self.save()
        self.file.chmod(0o640)
        current = await self.status()
        self.assertEqual(current['ollama_cloud']['status'], 'storage_unavailable')
        self.assertTrue(current['ollama_cloud']['removable'])
        self.assertEqual((await self.status('DELETE', headers=HEADERS))['ollama_cloud']['status'], 'not_configured')
        self.assertFalse(self.file.exists())

    async def assert_public_model_views_safe(self, provider, extra_secret=None):
        response = await self.client.get(SETTINGS)
        self.assertEqual(response.status, 200)
        raw = await response.text()
        self.assertFalse(KEY in raw or (extra_secret is not None and extra_secret in raw))
        self.assertEqual(json.loads(raw)['providers'][provider]['models'], MODELS)
        result = await self.status()
        self.assertEqual(result['ollama_cloud']['models'], MODELS)
        if extra_secret is not None:
            self.assertFalse(extra_secret in json.dumps(result))

    async def test_delete_redacts_retired_key_in_unchanged_owner_metadata_across_restart(self):
        await self.save()
        source = json.dumps({'ollama_cloud':{
            'key':'fixture-owner-970153', 'models': [*MODELS, f'prefix-{KEY}:latest']}})
        self.owner.write_text(source)
        self.owner.chmod(0o600)
        await self.assert_public_model_views_safe('ollama_cloud')
        result = await self.status('DELETE', headers=HEADERS)
        self.assertEqual(result['ollama_cloud'], {'status':'owner_managed','models':MODELS,'removable':False})
        self.assertFalse(self.file.exists())
        await self.assert_public_model_views_safe('ollama_cloud')
        await self.client.close()
        self.client = await self.start(self.settings)
        await self.assert_public_model_views_safe('ollama_cloud')
        self.assertEqual(self.owner.read_text(), source)
        self.assertFalse(any(KEY.encode() in p.read_bytes() for p in self.file.parent.iterdir()))
        self.egress.assert_not_awaited()

    async def test_rotation_redacts_old_key_in_unchanged_owner_metadata_across_restart(self):
        await self.save()
        replacement = 'synthetic-replacement-01987'
        source = json.dumps({'openai':{
            'key':'fixture-owner-970153', 'models':[KEY, *MODELS]}})
        self.owner.write_text(source)
        self.owner.chmod(0o600)
        await self.assert_public_model_views_safe('openai')
        result = await self.status('PUT', headers=HEADERS, json={'key':replacement,'models':MODELS})
        self.assertEqual(result['ollama_cloud'], {'status':'saved','models':MODELS,'removable':True})
        self.assertFalse(replacement in json.dumps(result))
        await self.assert_public_model_views_safe('openai', replacement)
        await self.client.close()
        self.client = await self.start(self.settings)
        await self.assert_public_model_views_safe('openai', replacement)
        self.assertEqual(self.owner.read_text(), source)
        self.assertEqual(json.loads(self.file.read_bytes())['key'], replacement)
        self.assertFalse(any(KEY.encode() in p.read_bytes() for p in self.file.parent.iterdir()))
        self.egress.assert_not_awaited()

    async def test_missing_model_safety_after_delete_withholds_owner_metadata_after_restart(self):
        await self.save()
        self.owner.write_text(json.dumps({'ollama_cloud':{
            'key':'fixture-owner-970153', 'models':[KEY, *MODELS]}}))
        self.owner.chmod(0o600)
        await self.status('DELETE', headers=HEADERS)
        journal = self.file.parent/'model-safety.json'
        self.assertEqual(journal.stat().st_mode & 0o777, 0o600)
        journal.unlink()
        await self.client.close()
        self.client = await self.start(self.settings)
        self.assertEqual((await self.status())['ollama_cloud']['models'], [])
        response = await self.client.get(SETTINGS)
        self.assertEqual(response.status, 200)
        self.assertFalse(KEY in await response.text())
        self.assertEqual((await response.json())['providers']['ollama_cloud']['models'], [])
        self.egress.assert_not_awaited()

    async def test_model_safety_commit_failure_does_not_replace_active_key(self):
        await self.save()
        with patch('pilotsuite.core.styx_settings.StyxSettings._remember_models_to_withhold',
                   side_effect=OSError('synthetic safety write failure')):
            await self.status('PUT', expected=503, headers=HEADERS,
                              json={'key':'synthetic-replacement-01987','models':MODELS})
        self.assertEqual(json.loads(self.file.read_bytes())['key'], KEY)
        self.assertEqual((await self.status())['ollama_cloud']['status'], 'saved')
        self.egress.assert_not_awaited()

    async def test_post_mutation_sync_failure_is_uncertain_not_aborted(self):
        await self.save()
        replacement = 'synthetic-replacement-01987'
        original_sync = os.fsync

        def fail_after_publication(fd):
            if not self.file.exists() or json.loads(self.file.read_bytes())['key'] == replacement:
                raise OSError('synthetic final directory sync failure')
            return original_sync(fd)

        with patch('pilotsuite.core.styx_settings.os.fsync', side_effect=fail_after_publication):
            changed = await self.client.put(API, headers=HEADERS, json={'key':replacement,'models':MODELS})
            self.assertEqual(changed.status, 503)
            self.assertEqual((await changed.json())['code'], 'credentials_commit_uncertain')
            self.assertEqual(json.loads(self.file.read_bytes())['key'], replacement)
            self.assertEqual((await self.status())['ollama_cloud']['status'], 'saved')
            removed = await self.client.delete(API, headers=HEADERS)
            self.assertEqual(removed.status, 503)
            self.assertEqual((await removed.json())['code'], 'credentials_commit_uncertain')
            self.assertEqual((await self.status())['ollama_cloud']['status'], 'not_configured')
        self.egress.assert_not_awaited()

    async def test_restore_before_first_key_never_admits_unverifiable_owner_ids(self):
        # A restore predating all App-private state must still be safe with the
        # unchanged, independently provisioned owner connection.
        older = self.data/'older-backup'
        older.mkdir()
        (older/'styx-chat-preferences.json').write_text(json.dumps({
            'primary':{'provider':'ollama_cloud','model':f'group-{KEY}:latest'},
            'fallback':None, 'generation':'a' * 32}))
        (older/'styx-chat-preferences.json').chmod(0o600)
        await self.save()
        source = json.dumps({'ollama_cloud':{'key':'fixture-owner-970153',
            'models':[MODELS[0], 'fixture-cloud:8b', f'group-{KEY}:latest']}})
        self.owner.write_text(source)
        self.owner.chmod(0o600)
        await self.status('DELETE', headers=HEADERS)
        await self.client.close()
        self.client = await self.start(Settings(older, self.options, canonical_build=True,
                                                ingress_allowed_peers=('127.0.0.1',)))
        await self.assert_public_model_views_safe('ollama_cloud')
        self.assertEqual(self.owner.read_text(), source)
        self.assertFalse((older/'styx-provider-secrets').exists())
        view = await (await self.client.get(SETTINGS)).json()
        self.assertIsNone(view['primary'])
        reply = await self.client.post('/api/v1/chat', headers=HEADERS, json={
            'messages':[{'role':'user','content':'Hallo'}], 'cloud_consent':True, 'settings_revision':view['revision']})
        self.assertEqual(reply.status, 400)
        request = {'primary':{'provider':'ollama_cloud','model':'fixture-cloud:8b'},'fallback':None}
        rejected = await self.client.put(SETTINGS, headers=HEADERS, json=request)
        self.assertEqual(rejected.status, 409)
        self.egress.assert_not_awaited()

    async def test_publication_failure_restores_effective_state_after_guard_write(self):
        from pilotsuite.core.styx_settings import StyxSettings

        await self.save()
        old_guard = (self.file.parent/'model-safety.json').read_bytes()
        original_write = StyxSettings._write_private_json
        before = await (await self.client.get(SETTINGS)).json()

        def fail_credential_publish(storage, directory, name, payload):
            if name == storage.CLOUD_FILE:
                raise OSError('synthetic credential rename failure')
            return original_write(storage, directory, name, payload)

        with patch.object(StyxSettings, '_write_private_json', fail_credential_publish):
            await self.status('PUT', expected=503, headers=HEADERS,
                              json={'key':'synthetic-replacement-01987','models':MODELS})
        self.assertEqual(json.loads(self.file.read_bytes())['key'], KEY)
        self.assertEqual((self.file.parent/'model-safety.json').read_bytes(), old_guard)
        self.assertEqual(await (await self.client.get(SETTINGS)).json(), before)
        self.egress.assert_not_awaited()

    async def test_initial_publication_failure_leaves_no_key_fingerprint_or_restore_marker(self):
        from pilotsuite.core.styx_settings import StyxSettings

        marker = self.data/StyxSettings.MODEL_SAFETY_REQUIRED
        ledger = self.file.parent/StyxSettings.MODEL_SAFETY_FILE
        original_write = StyxSettings._write_private_json
        before = await (await self.client.get(SETTINGS)).json()

        def fail_only_after_safety_is_durable(storage, directory, name, payload):
            if name == storage.CLOUD_FILE:
                self.assertTrue(marker.exists() and ledger.exists())
                raise OSError('synthetic initial publication failure')
            return original_write(storage, directory, name, payload)

        with patch.object(StyxSettings, '_write_private_json', fail_only_after_safety_is_durable):
            await self.status('PUT', expected=503, headers=HEADERS, json={'key':KEY,'models':MODELS})
        self.assertFalse(any(path.exists() for path in (self.file, marker, ledger)))
        self.assertEqual(await (await self.client.get(SETTINGS)).json(), before)
        self.assertEqual((await self.status())['ollama_cloud']['status'], 'not_configured')
        self.egress.assert_not_awaited()

    async def test_restored_unproven_preference_is_not_metadata_or_a_valid_repost(self):
        model = f'old/{KEY}:latest'
        preference = {'primary':{'provider':'ollama_cloud','model':model}, 'fallback':None}
        stored = self.data/'styx-chat-preferences.json'
        stored.write_text(json.dumps(preference | {'generation':'a' * 32}))
        stored.chmod(0o600)
        before = stored.read_bytes()
        valid = {'ollama_cloud':{'key':'fixture-owner-970153', 'models':[model, *MODELS]}}
        invalid_duplicate = valid | {'openai':{'key':'fixture-owner-970153','models':MODELS}}

        for owner_state in ('missing','malformed','permission-invalid','duplicate','valid'):
            with self.subTest(owner_state=owner_state):
                if owner_state != 'missing':
                    self.owner.write_text('{' if owner_state == 'malformed' else json.dumps(
                        invalid_duplicate if owner_state == 'duplicate' else valid))
                    self.owner.chmod(0o640 if owner_state == 'permission-invalid' else 0o600)
                res = await self.client.get(SETTINGS)
                self.assertEqual(res.status, 200)
                self.assertFalse(KEY in await res.text())
                view = await res.json()
                self.assertIsNone(view['primary'])
                self.assertEqual(view['withheld'], {'primary':True,'fallback':False})
                changed = await self.client.put(SETTINGS, headers=HEADERS, json=preference)
                self.assertEqual(changed.status, 409)
                self.assertFalse(KEY in await changed.text())
                self.assertEqual(stored.read_bytes(), before)
                self.assertEqual((await (await self.client.get(SETTINGS)).json())['revision'], view['revision'])

        cleared = await self.client.put(SETTINGS, headers=HEADERS, json={'primary':None,'fallback':None})
        self.assertEqual(cleared.status, 200)
        self.assertEqual((await cleared.json())['withheld'], {'primary':False,'fallback':False})
        self.egress.assert_not_awaited()

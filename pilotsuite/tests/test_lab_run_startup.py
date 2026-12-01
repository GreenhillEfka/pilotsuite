"""Exercise standard main wiring with the real options file and a loopback test peer."""
from dataclasses import asdict, replace
from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer
from pilotsuite import app as pilot
from pilotsuite.core.lab_run_source import AREA, AUTOMATION, ROWS, SIGNAL
from pilotsuite.core.organization import SCHEMA
from pilotsuite.core.settings import Settings


class LabRunStartup(unittest.IsolatedAsyncioTestCase):
    async def test_standard_lab_offers_a_bound_window_and_rejects_stale_context(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            options = root / 'options.json'
            source = root / 'ha-lab-run.json'
            env = dict(PILOTSUITE_DATA_DIR=tmp, PILOTSUITE_OPTIONS=str(options),
                       PILOTSUITE_HA_WS_URL='ws://127.0.0.1:1', PILOTSUITE_LOCAL_TEST_BUILD='1')
            with patch.dict('os.environ', env, clear=True):
                seed = pilot.create_app(Settings.load())[pilot.SERVICE_KEY]
                await seed.start()
                try:
                    zone = await seed.zones.save(dict(name='Lab', area_ids=[AREA], extra_entity_ids=[],
                                                      enabled=True, profile='observe'))
                    zone_id = zone['zone_id']
                    profile = dict(schema=SCHEMA, timing='observe', assignments={
                        'presence_sources': [asdict(SIGNAL)], 'presence_automations': [asdict(AUTOMATION)]})
                    revision = (await seed.context.save_organization(zone_id, zone['revision'], profile))['revision']
                finally:
                    await seed.close()
                raw = json.dumps(dict(schema='pilotsuite-native-synthetic-runs-v1', zone=zone_id,
                                      zone_revision=revision, traces={row: dict(rule_revision=None,
                                      binding_revision=None) for row in ROWS})).encode()
                pin = sha256(raw).hexdigest()
                source.write_bytes(raw)
                options.write_text(json.dumps({'ha_lab_run_sha256': pin}))
                settings = replace(Settings.load(), ingress_allowed_peers=('127.0.0.1',))
                with patch.object(Settings, 'load', return_value=settings), patch.object(pilot.web, 'run_app') as run:
                    pilot.main()
            app, = run.call_args.args
            async with TestClient(TestServer(app)) as client:
                async def catalog():
                    return await (await client.get('/api/v1/chat/brain')).json()

                async def ask(view_pin=pin):
                    response = await client.post('/api/v1/chat', headers={'X-PilotSuite-Chat': '1'}, json=dict(
                        mode='local', model='', messages=[dict(role='user', content='Welches Fenster ist belegt?')],
                        scoped_evidence=dict(view='native-lab-history', revision=view_pin)))
                    return response.status, (await response.json())['evidence_view']

                views = (await catalog())['evidence_views']
                self.assertEqual([v['kind'] for v in views], ['why', 'history_30m'])
                window = views[1]['window']
                self.assertEqual(window, dict(start='2026-11-20T10:00:00Z', end='2026-11-20T10:30:00Z',
                                              display_timezone='Europe/Berlin'))
                self.assertEqual((views[1]['scope']['zone_id'], views[1]['scope']['zone_revision'],
                                  views[1]['times']), (zone_id, revision, []))
                code, view = await ask()
                self.assertEqual((code, view['status'], view['synapse']), (200, 'partial', 'static'))
                self.assertEqual(view['history']['coverage']['status'], 'partial')
                self.assertEqual(view['history']['start_state']['value'], 'off')
                self.assertEqual([row['id'] for row in view['history']['changes']], ['native-history-change'])
                self.assertEqual({row['kind'] for row in view['evidence']}, {'start_state', 'state_change', 'coverage'})
                self.assertNotIn('run_id', view)
                self.assertNotIn('historical_binding', view)

                async def denied(status, view_pin=pin, code=200):
                    actual, result = await ask(view_pin)
                    self.assertEqual((actual, result['status'], result['evidence']), (code, status, []))
                    self.assertNotIn('history', result)

                await denied('stale_context', 'f' * 64)
                source.write_bytes(raw + b' ')
                await denied('unavailable', code=503)
                self.assertEqual((await catalog())['evidence_views'], [])
                source.unlink()
                await denied('unavailable', code=503)
                source.write_bytes(raw)
                self.assertEqual((await ask())[1], view)

                archive = app[pilot.SERVICE_KEY].context
                await archive.save_organization(zone_id, revision, dict(schema=SCHEMA, timing='observe',
                    assignments={'presence_automations': [asdict(AUTOMATION)]}))
                self.assertEqual((await catalog())['evidence_views'], [])
                await denied('stale_context')

    async def test_options_enable_only_model_free_lab_routes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            options = root / 'options.json'
            options.write_text(json.dumps({'ha_lab_run_sha256': 'a' * 64}))
            env = dict(PILOTSUITE_DATA_DIR=tmp, PILOTSUITE_OPTIONS=str(options),
                       PILOTSUITE_HA_WS_URL='ws://127.0.0.1:1', PILOTSUITE_LOCAL_TEST_BUILD='1')
            with patch.dict('os.environ', env, clear=True):
                settings = replace(Settings.load(), ingress_allowed_peers=('127.0.0.1',))
                with patch.object(Settings, 'load', return_value=settings), patch.object(pilot.web, 'run_app') as run:
                    pilot.main()
            app, = run.call_args.args
            async with TestClient(TestServer(app)) as client:
                route = '/api/v1/zones/hz_' + '1'*32 + '/organization/run-evidence'
                response = await client.get(route)
                self.assertEqual(response.status, 503, await response.text())
                self.assertEqual((await response.json())['source_status'], 'unavailable')
                self.assertEqual((await client.get('/chat')).status, 200)
                self.assertEqual((await (await client.get('/api/v1/chat/models')).json())['local'], [])
                self.assertEqual((await client.post('/api/v1/chat/brain/recorder')).status, 404)
                body = {'mode': 'local', 'model': 'qwen3:0.6b', 'messages': [{'role':'user','content':'Test?'}]}
                response = await client.post('/api/v1/chat', json=body, headers={'X-PilotSuite-Chat':'1'})
                self.assertEqual(response.status, 400)

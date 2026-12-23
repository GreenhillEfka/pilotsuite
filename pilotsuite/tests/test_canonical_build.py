"""One HA Ingress workspace with no synthetic or unreviewed live lanes."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.ha.client import HomeAssistantError


class CanonicalBuild(IsolatedAsyncioTestCase):
    async def test_old_options_do_not_enable_fixtures_or_writers(self):
        with TemporaryDirectory() as temp:
            path = Path(temp, 'options.json')
            path.write_text(json.dumps({
                'atlas_editorial_sha256': 'a' * 64, 'atlas_editorial_transport': 'unix',
                'ha_lab_inventory_sha256': 'b' * 64, 'ha_lab_run_sha256': 'c' * 64,
                'ha_lab_audio_sha256': 'd' * 64,
                'product_run_instance_id': 'verified-local-ha',
            }))
            with patch.dict(os.environ, {
                'PILOTSUITE_CANONICAL_BUILD': '1', 'PILOTSUITE_LOCAL_TEST_BUILD': '1',
                'PILOTSUITE_LOCAL_KNOWLEDGE_MODE': 'rw', 'PILOTSUITE_CHAT_ENABLED': '1',
                'PILOTSUITE_DATA_DIR': temp, 'PILOTSUITE_OPTIONS': str(path),
            }, clear=True):
                settings = Settings.load()
            self.assertTrue(settings.canonical_build)
            self.assertEqual(settings.product_run_instance_id, 'verified-local-ha')
            self.assertFalse(settings.local_test_build)
            self.assertFalse(settings.chat_enabled)
            self.assertIsNone(settings.local_knowledge)
            for key in ('atlas_editorial_sha256', 'atlas_editorial_transport', 'ha_lab_inventory_sha256',
                        'ha_lab_run_sha256', 'ha_lab_audio_sha256'):
                self.assertEqual(getattr(settings, key), '')
            app = create_app(settings)
            async with TestClient(TestServer(app)) as client:
                response = await client.get('/', headers={'X-Forwarded-For': '172.30.32.2'})
                self.assertEqual(response.status, 403)
            from dataclasses import replace
            app = create_app(replace(settings, ingress_allowed_peers=('127.0.0.1',)))
            async with TestClient(TestServer(app)) as client:
                page = await client.get('/')
                self.assertEqual(page.status, 200)
                html = await page.text()
                self.assertIn('Keine automatische Steuerung', html)
                self.assertNotIn('Lauf verbunden', html)
                self.assertNotIn('verified-local-ha', html)
                self.assertNotIn('Lokale Testfassung', html)
                self.assertIn('assets/workspace.js?', html)
                self.assertNotIn('Mit Styx chatten<', html)
                self.assertEqual((await client.get('/api/v1/chat/brain')).status, 404)
                self.assertNotIn('0d79c5e8_pilotsuite', html)
                maintenance = await client.get('/maintenance')
                self.assertEqual(maintenance.status, 200)
                maintenance_markup=await maintenance.text()
                self.assertNotIn('0d79c5e8_pilotsuite', maintenance_markup)
                self.assertIn('target="_top" href="/config/apps/installed"',maintenance_markup)
                status = await (await client.get('/api/v1/status')).json()
                self.assertEqual(status['app_update']['source'], 'home_assistant_apps')
                self.assertEqual(status['app_update']['app_path'], '/config/apps/installed')
                self.assertFalse(status['app_update']['install_available'])
                response = await client.get('/api/v1/habitus-guidance')
                self.assertEqual(response.status, 200)
                guidance = await response.json()
                self.assertEqual(guidance['source'], 'local')
                self.assertEqual(guidance['atlas_status'], 'disabled')
                ha = app[SERVICE_KEY].client
                with patch.object(ha, 'start', new_callable=AsyncMock) as transport:
                    with self.assertRaises(HomeAssistantError):
                        await ha.call_bounded_service('timer', 'cancel', 'timer.fixture')
                    transport.assert_not_awaited()

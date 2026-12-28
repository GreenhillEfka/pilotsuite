"""Actual app shell and asset coverage; no household data or credentials."""
import tempfile
import unittest
from pathlib import Path
from dataclasses import replace
from unittest.mock import AsyncMock, patch
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import create_app, SERVICE_KEY
from pilotsuite import VERSION
from pilotsuite.core.settings import Settings

class WorkspaceTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp=tempfile.TemporaryDirectory();root=Path(self.tmp.name)
        self.app=create_app(Settings(data_dir=root,options_path=root/'options.json',
            supervisor_token='',refresh_interval_seconds=3600,ingress_allowed_peers=('127.0.0.1',)))
        self.client=TestClient(TestServer(self.app));await self.client.start_server()
    async def asyncTearDown(self):
        await self.client.close();self.tmp.cleanup()
    async def test_workspace_enhances_one_document_and_keeps_existing_forms(self):
        response=await self.client.get('/');self.assertEqual(200,response.status)
        html=await response.text()
        for name in ('workspace-model.js','workspace.js','workspace.css'):
            self.assertEqual(1,html.count('assets/'+name))
            response=await self.client.get('/assets/'+name)
            self.assertEqual(200,response.status);self.assertIn('no-cache',response.headers['Cache-Control'])
        self.assertIn(f'assets/app.js?v={VERSION}', html)
        response=await self.client.get('/assets/app.js')
        self.assertEqual(200,response.status)
        self.assertIn('no-cache', response.headers['Cache-Control'])
        for identity in ('context-form','zone-form','routine-form','selection-save','history-section'):
            self.assertEqual(1,html.count('id="'+identity+'"'))
        self.assertIn("script-src 'self'",response.headers['Content-Security-Policy'])
        self.assertEqual(404,(await self.client.get('/assets/workspace-unlisted.js')).status)
    async def test_local_camera_blob_is_image_only_on_successful_workspace_html(self):
        baseline="default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'"
        workspace=baseline.replace("img-src 'self' data:;", "img-src 'self' data: blob:;")
        for path in ('/', '/?habitus_zone=binary_sensor.fixture'):
            response=await self.client.get(path)
            self.assertEqual(200,response.status);self.assertEqual('text/html',response.content_type)
            self.assertEqual(workspace,response.headers['Content-Security-Policy'])
            self.assertEqual('nosniff',response.headers['X-Content-Type-Options'])
            self.assertEqual('no-referrer',response.headers['Referrer-Policy'])
        for path in ('/assets/workspace.js','/api/v1/status','/dokumentation','/maintenance','/health'):
            response=await self.client.get(path)
            self.assertEqual(200,response.status,path)
            self.assertEqual(baseline,response.headers['Content-Security-Policy'],path)
        self.app[SERVICE_KEY]._rescue_error='synthetic_database_failure'
        response=await self.client.get('/')
        self.assertEqual(200,response.status);self.assertEqual(baseline,response.headers['Content-Security-Policy'])

    async def test_store_bundle_companion_assets_are_exact_and_read_only(self):
        from pilotsuite.panel_assets import PANEL_ASSETS
        ingress='/assets/app-panel/'  # Supervisor removes its prefix before forwarding.
        for name in PANEL_ASSETS:
            response=await self.client.get(ingress+name)
            self.assertEqual(200,response.status,name)
            self.assertEqual("no-cache",response.headers["Cache-Control"])
            module=await response.text()
            self.assertNotIn("import('/pilotsuite-single-action/",module)
        from hashlib import sha256
        from pilotsuite.panel_assets import PANEL_DATA_ASSETS, PANEL_DATA_SHA256
        for name in PANEL_DATA_ASSETS:
            response=await self.client.get(ingress+name)
            self.assertEqual(200,response.status,name)
            self.assertEqual("no-cache",response.headers["Cache-Control"])
            expected_type={".bin":"application/octet-stream",".json":"application/json",".txt":"text/plain"}[Path(name).suffix]
            self.assertEqual(expected_type,response.content_type)
            self.assertEqual(PANEL_DATA_SHA256[name],sha256(await response.read()).hexdigest())
            self.assertEqual(405,(await self.client.post(ingress+name)).status)
        for name in ('not-listed.bin','brain-anatomy-vertices-v2.bin','not-listed.json','not-listed.txt'):
            self.assertEqual(404,(await self.client.get(ingress+name)).status)
        self.assertEqual(404,(await self.client.get(ingress+'not-listed.js')).status)
        self.assertEqual(405,(await self.client.post(ingress+'zone-v27.js')).status)
        js=await (await self.client.get('/assets/workspace.js')).text()
        self.assertIn("new URL('assets/app-panel/zone-v27.js', nativeBase).href",js)
        self.assertNotIn("import('/pilotsuite-single-action/zone-v27.js')",js)
    async def test_stock_inventory_module_is_served_by_the_app(self):
        path='/assets/stock-habitus-inventory.js'
        response=await self.client.get(path)
        self.assertEqual(200,response.status)
        self.assertIn('export function mountStockHabitusInventory', await response.text())
        self.assertEqual(405,(await self.client.post(path)).status)
        response=await self.client.get('/assets/stock-brain.js')
        self.assertEqual(200,response.status)
        self.assertIn('export function mountStockBrain',await response.text())
        css=await (await self.client.get('/assets/workspace.css')).text()
        self.assertIn('.stock-brain .brain-figure',css)
        html=await self.client.get('/')
        self.assertIn("style-src 'self';",html.headers['Content-Security-Policy'])
        self.assertEqual(405,(await self.client.post('/assets/stock-brain.js')).status)
    async def test_direct_brain_projection_assets_are_exact_and_read_only(self):
        from pilotsuite.workspace_api import ASSETS
        web_dir = Path(__file__).resolve().parents[1] / "pilotsuite" / "web"
        for name in ("stock-brain-rule-projection.js", "stock-brain-trace-projection.js"):
            self.assertEqual(1, ASSETS.count(name))
            path = "/assets/" + name
            response = await self.client.get(path)
            self.assertEqual(200, response.status, name)
            self.assertEqual("no-cache", response.headers["Cache-Control"])
            self.assertIn(response.content_type, ("text/javascript", "application/javascript"))
            self.assertEqual((web_dir / name).read_bytes(), await response.read())
            self.assertEqual(405, (await self.client.post(path)).status)
            self.assertEqual(404, (await self.client.get('/assets/app-panel/' + name)).status)
        for name in ("stock-brain-unlisted.js", "stock-brain-rule-projection-v2.js",
                     "stock-brain-trace-projection-v2.js"):
            self.assertEqual(404, (await self.client.get("/assets/" + name)).status)

    async def test_habitus_inventory_without_source_is_not_an_empty_house(self):
        path = '/api/v1/habitus-inventory'
        response = await self.client.get(path)
        self.assertEqual(response.status, 503)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        result = await response.json()
        self.assertEqual((result['source_status'], result['total'], result['items']), ('unavailable', None, []))
        self.assertEqual((await self.client.post(path)).status, 405)
        service = self.app[SERVICE_KEY]
        service.settings = replace(service.settings, ingress_allowed_peers=('172.30.32.2',))
        self.assertEqual((await self.client.get(path, headers={'X-Forwarded-For':'172.30.32.2'})).status, 403)

    async def test_stock_zone_favorite_uses_read_only_unknown_template(self):
        service = self.app[SERVICE_KEY]
        marker = '<template id="ps-zone-sonos-favorite">'
        self.assertNotIn(marker, await (await self.client.get('/')).text())
        service.settings = replace(service.settings, canonical_build=True)
        with patch.object(service.client, 'snapshot', AsyncMock()) as snapshot:
            response = await self.client.get('/?habitus_zone=binary_sensor.fixture')
            self.assertEqual(response.status, 200)
            html = await response.text()
            snapshot.assert_not_awaited()
        self.assertEqual(html.count(marker), 1)
        template = html.split(marker, 1)[1].split('</template>', 1)[0]
        for text in ('Sonos-Favorit', 'Welcher Favorit gilt hier?', 'Raumwahl', 'Gespeicherter Raumwert',
                     'Zentralstandard', 'Wirksame Auswahl', 'kein aktueller gebundener Nachweis'):
            self.assertIn(text, template)
        self.assertEqual(template.count('Unbekannt'), 5)
        for text in ('Arbeitsbereich', 'Synthetische Favoritendaten', 'Fokus &amp; Ruhe', '<input',
                     '<button', '<form', '<a ', ' id='):
            self.assertNotIn(text, template)
        self.assertEqual((await self.client.post('/api/v1/habitus-inventory')).status, 405)

    async def test_habitus_endpoint_rejects_repeated_area_label_projection(self):
        service = self.app[SERVICE_KEY]
        service.settings = replace(service.settings, canonical_build=True)
        label_ids = [f'zone_{i}' for i in range(300)]
        ids = [f'binary_sensor.anchor_{i}' for i in range(300)]
        snapshot = {
            'areas': [{'area_id':'shared', 'labels':label_ids}], 'devices':[],
            'entities': [{'entity_id':eid, 'area_id':'shared', 'platform':'template', 'unique_id':eid,
                          'labels':['habitus_zone', label_id]} for eid, label_id in zip(ids, label_ids)],
            'states': [{'entity_id':eid, 'state':'off', 'attributes':{'device_class':'occupancy'}} for eid in ids],
            'labels': [{'label_id':'habitus_zone'}] + [{'label_id':label_id, 'description':'a' * 240}
                                                      for label_id in label_ids],
        }
        from pilotsuite import hermes_catalog_api as authority
        path = '/api/v1/habitus-inventory'
        actor = 'a' * 32
        headers = {'X-Remote-User-Id': actor, 'X-Remote-User-Groups': 'system-admin', 'Sec-Fetch-Site': 'same-origin'}
        # A local TestClient is the simulated trusted proxy only for this
        # fixture. Exercise the real transport/header admission, and mock the
        # independent fresh Supervisor admin verification (no external IO).
        with patch.object(authority, 'PEER', '127.0.0.1'), patch.object(
                authority, 'verify_admin', AsyncMock(return_value=True)) as verify, patch.object(
                service.client, 'snapshot', AsyncMock(return_value=snapshot)) as read:
            self.assertEqual((await self.client.get(path, headers=headers)).status, 403)
            verify.assert_not_awaited()
            read.assert_not_awaited()
            service.settings = replace(service.settings, supervisor_token='fixture-only-token',
                                       ingress_allowed_peers=('127.0.0.1',), ha_ws_url='ws://supervisor/core/websocket')
            self.assertEqual((await self.client.get(path)).status, 403)
            self.assertEqual((await self.client.get(path, headers={**headers, 'X-Remote-User-Groups':'system-users'})).status, 403)
            verify.assert_not_awaited()
            read.assert_not_awaited()
            response = await self.client.get(path, headers=headers)
            self.assertEqual(verify.await_count, 2)
            self.assertEqual([call.args for call in verify.await_args_list], [('fixture-only-token', actor)] * 2)
            read.assert_awaited_once()
            self.assertLess(len(await response.read()), 4096)
            self.assertEqual(response.status, 503)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            result = await response.json()
            self.assertEqual((result['source_status'], result['total'], result['items']), ('limit_exceeded', None, []))
        self.assertEqual(await service.zones.list(), [])

    async def test_workspace_does_not_add_configuration_endpoints_or_weaken_ingress(self):
        service=self.app[SERVICE_KEY]
        before=await service.zones.list()
        await self.client.get('/');await self.client.get('/assets/workspace.js')
        self.assertEqual(before,await service.zones.list())
        self.assertEqual(405,(await self.client.post('/assets/workspace.js',json={})).status)
        service.settings=replace(service.settings,ingress_allowed_peers=('172.30.32.2',))
        for path in ('/','/assets/workspace.js','/assets/workspace-model.js','/assets/workspace.css','/assets/appearance.js'):
            self.assertEqual(403,(await self.client.get(path)).status)
    async def test_rescue_keeps_minimal_maintenance_page_and_does_not_load_workspace(self):
        self.app[SERVICE_KEY]._rescue_error='synthetic_database_failure'
        html=await (await self.client.get('/')).text()
        self.assertNotIn('assets/workspace.js',html)
        self.assertIn('maintenance',html)
        self.assertEqual(503,(await self.client.get('/assets/workspace.js')).status)
    async def test_maintenance_reuses_themes_and_never_claims_verified_native_backup(self):
        response=await self.client.get('/maintenance')
        self.assertEqual(response.status,200)
        html=await response.text()
        for asset in ('workspace-model.js','workspace.css','appearance.js'):
            self.assertEqual(html.count('assets/'+asset),1)
            result=await self.client.get('/assets/'+asset)
            self.assertEqual(result.status,200)
            self.assertIn("script-src 'self'",result.headers['Content-Security-Policy'])
        self.assertIn('id="maintenance-native-backup-card">Nicht direkt geprüft',html)
        self.assertEqual((await self.client.post('/assets/appearance.js')).status,405)
    async def test_rescue_theme_assets_do_not_open_write_or_workspace_routes(self):
        self.app[SERVICE_KEY]._rescue_error='synthetic_database_failure'
        for asset in ('workspace-model.js','workspace.css','appearance.js'):
            self.assertEqual((await self.client.get('/assets/'+asset)).status,200)
        self.assertEqual((await self.client.post('/api/v1/maintenance/savepoints',json={'label':'x'})).status,503)
        self.assertEqual((await self.client.get('/assets/organization.js')).status,503)
        self.assertEqual((await self.client.get('/assets/workspace.js')).status,503)
if __name__=='__main__':unittest.main()

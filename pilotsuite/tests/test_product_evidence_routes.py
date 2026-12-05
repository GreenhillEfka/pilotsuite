"""Product evidence must use the existing HA Ingress and fail closed by default."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings


class ProductEvidenceRoutes(IsolatedAsyncioTestCase):
    async def test_canonical_evidence_page_is_reachable_without_another_login(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            settings = Settings(root, root / 'options.json', canonical_build=True,
                                ingress_allowed_peers=('127.0.0.1',))
            async with TestClient(TestServer(create_app(settings))) as client:
                self.assertIn('href="belege"', await (await client.get('/')).text())
                page = await client.get('/belege')
                self.assertEqual(page.status, 200)
                content = await page.text()
                for name in ('Laufinspektor', 'Styx', 'Wissensatlas'):
                    self.assertIn(name, content)
                self.assertNotIn('type="password"', content)
                self.assertEqual(page.headers.get('Cache-Control'), 'no-store')

    async def test_canonical_styx_page_and_assets_use_ingress_only(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            for peers, code in ((('127.0.0.1',), 200), ((), 403)):
                settings = Settings(root, root / 'options.json', canonical_build=True,
                                    ingress_allowed_peers=peers)
                async with TestClient(TestServer(create_app(settings))) as client:
                    for route in ('/styx', '/assets/styx-run.css', '/assets/styx-run.mjs'):
                        response = await client.get(route)
                        self.assertEqual(response.status, code, route)
                    # The existing evidence surface stays independent of text chat.
                    self.assertEqual((await client.post('/api/v1/chat', json={})).status, 403)
                    self.assertEqual((await client.get('/api/v1/chat/models')).status,
                                     503 if code == 200 else 403)

    async def test_inspector_assets_are_mounted_only_in_product_profile(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            for canonical, code in ((True, 200), (False, 404)):
                settings = Settings(root, root / 'options.json', canonical_build=canonical,
                                    ingress_allowed_peers=('127.0.0.1',))
                async with TestClient(TestServer(create_app(settings))) as client:
                    for route in ('/laufinspektor', '/assets/product-run-inspector.js',
                                  '/assets/product-run-inspector.css'):
                        response = await client.get(route)
                        self.assertEqual(response.status, code, route)

    async def test_saved_zone_links_share_an_explicit_disabled_source_without_a_pin(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            settings = Settings(root, root / 'options.json', canonical_build=True,
                                ingress_allowed_peers=('127.0.0.1',))
            app = create_app(settings)
            async with TestClient(TestServer(app)) as client:
                zone = await app[SERVICE_KEY].zones.save({'name':'<fixture>', 'area_ids':['fixture'],
                    'extra_entity_ids':[], 'enabled':False, 'profile':'observe'})
                page = await (await client.get('/belege')).text()
                self.assertIn('&lt;fixture&gt;', page)
                self.assertIn(f'href="styx?zone_id={zone["zone_id"]}&amp;zone_revision={zone["revision"]}"', page)
                path = f'/api/v1/zones/{zone["zone_id"]}/product-runs'
                result = await client.get(path, params={'zone_revision':zone['revision']})
                self.assertEqual(result.status, 200)
                self.assertEqual((await result.json())['source_status'], 'disabled')
                result = await client.post(path + '/resolve', headers={'X-PilotSuite-Read':'1'}, json={
                    'zone_revision':zone['revision'], 'automation_id':'automation.fixture',
                    'selection':{'run_id':'r','source':'reviewed-fixture','revision':'001'},
                })
                self.assertEqual(result.status, 503)
                self.assertEqual((await result.json())['evidence_view']['reason'], 'source_disabled')

    async def test_product_page_is_not_public_or_a_laboratory_shortcut(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            for canonical, peers, expected in ((True, (), 403), (False, ('127.0.0.1',), 404)):
                with self.subTest(canonical=canonical):
                    settings = Settings(root, root / 'options.json', canonical_build=canonical,
                                        ingress_allowed_peers=peers)
                    async with TestClient(TestServer(create_app(settings))) as client:
                        response = await client.get('/belege', headers={'X-Forwarded-For': '172.30.32.2'})
                        self.assertEqual(response.status, expected)

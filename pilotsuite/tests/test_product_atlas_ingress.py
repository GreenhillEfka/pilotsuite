import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings
from test_product_atlas import PublicationFixture


class ProductAtlasIngress(IsolatedAsyncioTestCase):
    async def test_real_canonical_atlas_page_never_retains_revoked_original(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            fixture = PublicationFixture(root)
            settings = Settings(root, root / 'options.json', canonical_build=True,
                                ingress_allowed_peers=('127.0.0.1',),
                                product_atlas_manifest_sha256=fixture.pin)
            async with TestClient(TestServer(create_app(settings))) as client:
                self.assertEqual((await client.get('/belege/atlas')).status, 200)
                route = '/belege/atlas/catalog'
                denied = await client.get(route, headers={'Sec-Fetch-Site': 'cross-site'})
                self.assertEqual(denied.status, 403)
                good = await client.get(route)
                self.assertEqual(good.status, 200)
                records = (await good.json())['records']
                self.assertEqual([record['reference'] for record in records], [fixture.ref])
                self.assertEqual(records[0]['revision_text'], '001')
                self.assertEqual(bytes.fromhex(records[0]['original_bytes_hex']), fixture.original)
                original = fixture.manifest.read_bytes()
                fixture.manifest.unlink()
                lost = await client.get(route)
                self.assertEqual(lost.status, 503)
                self.assertNotIn('records', await lost.json())
                self.assertEqual((await client.get('/')).status, 200)
                fixture.manifest.write_bytes(original)
                fixture.manifest.chmod(0o600)
                restored = await client.get(route)
                self.assertEqual((await restored.json())['records'], records)

    async def test_unconfigured_publication_has_offline_help_and_unknown_count(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            async with TestClient(TestServer(create_app(Settings(
                    root, root / 'options.json', canonical_build=True,
                    ingress_allowed_peers=('127.0.0.1',))))) as client:
                response = await client.get('/api/v1/product-atlas')
                self.assertEqual(response.status, 200)
                result = await response.json()
                self.assertEqual(result['direction'], 'atlas_reads_pilotsuite')
                self.assertEqual(result['status'], 'disabled')
                self.assertIsNone(result['count'])
                self.assertEqual(result['references'], [])
                self.assertEqual(result['fallback']['source'], 'local')
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                denied = await client.post('/api/v1/product-atlas/detail', json={'reference': {}})
                self.assertEqual(denied.status, 403)
                self.assertEqual((await client.post('/api/v1/local-knowledge/catalog', json={})).status, 404)

    async def test_release_setting_is_explicit_and_never_uses_lab_pin(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / 'options.json'
            pin = hashlib.sha256(b'missing publication').hexdigest()
            path.write_text(json.dumps({'product_atlas_manifest_sha256': pin, 'atlas_editorial_sha256': pin}))
            from unittest.mock import patch
            with patch.dict('os.environ', {'PILOTSUITE_CANONICAL_BUILD':'1', 'PILOTSUITE_OPTIONS':str(path),
                            'PILOTSUITE_DATA_DIR':temp}, clear=True):
                settings = Settings.load()
            self.assertEqual(settings.product_atlas_manifest_sha256, pin)
            self.assertEqual(settings.atlas_editorial_sha256, '')
            from dataclasses import replace
            settings = replace(settings, ingress_allowed_peers=('127.0.0.1',))
            async with TestClient(TestServer(create_app(settings))) as client:
                response = await client.get('/api/v1/product-atlas')
                self.assertEqual(response.status, 503)
                result = await response.json()
                self.assertIsNone(result['count'])
                self.assertEqual(result['status'], 'unavailable')
                self.assertEqual(result['fallback']['source'], 'local')

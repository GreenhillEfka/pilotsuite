"""Regression for the opt-in optical link in the combined local reader."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings

scripts = str(Path(__file__).resolve().parents[2] / 'scripts')
sys.path.insert(0, scripts)
try:
    from operator_inventory import prepare_inventory
    from operator_optical_evidence import prepare_optical
    from operator_room_evidence import prepare_rooms
    from serve_incident_demo import demo_app
finally:
    sys.path.remove(scripts)

PREFIX = '/synthetic-a'
ROOMS = PREFIX + '/chat/room-evidence'
OPTICAL = ROOMS + '/optical'
ENTRY = 'Optischen Lichtbeleg öffnen'


class OperatorOpticalTest(IsolatedAsyncioTestCase):
    async def start(self, *, enabled=False):
        root = Path(self.enterContext(TemporaryDirectory()))
        rooms = await prepare_rooms(root / 'rooms')
        options = {}
        if enabled:
            self.optical = options['optical_evidence'] = await prepare_optical(root / 'optical')
        app = demo_app(root, 'operator', soundcloud=True, prefix=PREFIX,
                       inventory=await prepare_inventory(root), room_evidence=rooms,
                       soundcloud_inspector=True, coffee_inspector=True, **options)
        client = TestClient(TestServer(app))
        await self.enterAsyncContext(client)
        return client

    async def test_positive_case_is_reachable_from_the_existing_room_index(self):
        client = await self.start(enabled=True)
        index = await client.get(ROOMS)
        self.assertEqual(index.status, 200)
        body = await index.text()
        for old in ('Küche · Handvorrang', 'Küche · Lichtmeldung ohne Regelspur', 'Bad · Lüfternachlauf'):
            self.assertIn(old, body)
        self.assertIn('href="room-evidence/optical">' + ENTRY, body)
        page = await client.get(OPTICAL)
        self.assertEqual(page.status, 200)
        self.assertEqual(page.headers['Cache-Control'], 'no-store')
        text = await page.text()
        for token in ('187,5 lx', 'fixture.optics.room-meter-1', '2026-11-20T10:05:02Z', 'optical-valid',
                      '42 %', 'Das Licht meldete „an“', 'Schaltauftrag nicht belegt', 'Physische Wirkung ist nicht belegt'):
            self.assertIn(token, text)

    async def test_optical_gaps_keep_exactly_the_same_device_report(self):
        client = await self.start(enabled=True)
        positive = await (await client.get(OPTICAL)).text()
        report = positive.split('<dt>Gerätemeldung</dt>', 1)[1].split('</dd>', 1)[0]
        self.assertIn('reported-run-1', report)
        for slug in ('missing', 'foreign-source', 'wrong-unit'):
            with self.subTest(slug=slug):
                response = await client.get(f'{OPTICAL}/{slug}')
                self.assertEqual(response.status, 200)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                body = await response.text()
                self.assertIn('<dt>Gerätemeldung</dt>' + report + '</dd>', body)
                self.assertIn('Optische Messlücke offen', body)
                self.assertNotIn('187,5 lx', body)
                self.assertNotIn('Fundstelle: Lux-Messung', body)

    async def test_lux_fundstelle_matches_the_positive_projection(self):
        client = await self.start(enabled=True)
        response = await client.get(OPTICAL + '/source')
        self.assertEqual(response.status, 200)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        text = await response.text()
        for token in ('187,5 lx', 'fixture.optics.room-meter-1', '2026-11-20T10:05:02Z', 'optical-valid', 'lux-valid'):
            self.assertIn(token, text)
        self.assertNotIn('42 %', text)

    async def test_fixed_get_only_scope_and_opt_out(self):
        client = await self.start(enabled=True)
        for path in (OPTICAL, *(OPTICAL + '/' + slug for slug in ('missing', 'foreign-source', 'wrong-unit', 'source'))):
            for method in ('POST', 'HEAD', 'PUT', 'PATCH', 'DELETE'):
                self.assertEqual((await client.request(method, path)).status, 405, (method, path))
        for path in (OPTICAL + '?case=valid', OPTICAL + '/source?case=missing', OPTICAL + '/unknown',
                     OPTICAL + '/missing/source', OPTICAL + '/foreign-run', OPTICAL + '/', '/chat/room-evidence/optical',
                     PREFIX + '/api/v1/chat/brain'):
            self.assertEqual((await client.get(path)).status, 404, path)
        for headers in ({'Host': 'example.invalid'}, {'Sec-Fetch-Site': 'cross-site'}):
            self.assertEqual((await client.get(OPTICAL, headers=headers)).status, 404)
        self.assertEqual((await client.get(OPTICAL, json={'case': 'missing'})).status, 404)
        for path in ('/api/v1/chat', '/api/v1/zones/synthetic/organization/run-evidence'):
            self.assertEqual((await client.post(PREFIX + path)).status, 405)
        separate = await self.start()
        self.assertNotIn(ENTRY, await (await separate.get(ROOMS)).text())
        self.assertEqual((await separate.get(OPTICAL)).status, 404)

    async def test_direct_source_read_rechecks_the_fixed_binding(self):
        client = await self.start(enabled=True)
        self.assertIn('Fundstelle: Lux-Messung', await (await client.get(OPTICAL)).text())
        _, cases = self.optical
        source, _, _ = cases['valid']
        source.select_case('missing')  # changed catalog revision after the link was shown
        for target in (OPTICAL, OPTICAL + '/source'):
            response = await client.get(target)
            self.assertEqual(response.status, 404)
            self.assertNotIn('lux-valid', await response.text())

    async def test_standard_foundation_and_bare_incident_keep_the_previous_profile(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        foundation = root / 'foundation'
        foundation.mkdir()
        settings = Settings(foundation, foundation / 'no-options.json', chat_enabled=True, supervisor_token='',
                            ingress_allowed_peers=('127.0.0.1',), ollama_port=1)
        async with TestClient(TestServer(create_app(settings))) as client:
            self.assertNotIn(ENTRY, await (await client.get('/')).text())
            self.assertEqual((await client.get('/chat/room-evidence/optical')).status, 404)
        async with TestClient(TestServer(demo_app(root, 'operator', soundcloud=True, prefix=PREFIX))) as client:
            self.assertEqual((await client.get(OPTICAL)).status, 404)
        with self.assertRaisesRegex(ValueError, 'isolated operator room profile'):
            demo_app(root, 'operator', soundcloud=True, optical_evidence=object())

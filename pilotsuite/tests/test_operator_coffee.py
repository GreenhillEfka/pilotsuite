"""HTTP contract for the fixed synthetic coffee incident (real loopback)."""
from html import unescape
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from urllib.parse import urljoin

from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import create_app
from pilotsuite.core.incident_evidence import Snapshot
from pilotsuite.core.settings import Settings

scripts = str(Path(__file__).resolve().parents[2] / 'scripts')
sys.path.insert(0, scripts)
try:
    from operator_coffee_evidence import PIN
    from operator_inventory import prepare_inventory
    from serve_incident_demo import demo_app
finally:
    sys.path.remove(scripts)

PREFIX = '/api/hassio_ingress/coffee-read'
INSPECTOR = '/inspector/coffee'
FULL = 'ca000000000000000000000000000001'
PARTIAL = 'ca000000000000000000000000000002'
FOREIGN = 'ca000000000000000000000000000003'
FOREIGN_EVENT = 'ca700000000000000000000000000007'


def window(prefix, case):
    return f'{prefix}{INSPECTOR}?window={case}'


class OperatorCoffeeTest(IsolatedAsyncioTestCase):
    async def app(self, root, prefix=PREFIX, enabled=True, **options):
        return demo_app(root, 'operator', soundcloud=True, prefix=prefix,
                        inventory=await prepare_inventory(root), coffee_inspector=enabled, **options)

    async def test_full_window_preserves_independent_sources_without_inferred_effect(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        for index, prefix in enumerate((PREFIX, '/other-prefix')):
            branch = root / str(index)
            branch.mkdir()
            async with TestClient(TestServer(await self.app(branch, prefix))) as client:
                preview = await (await client.get(prefix + '/inventory-preview')).text()
                self.assertIn(f'href="inspector/coffee?window={FULL}"', preview)
                target = window(prefix, FULL)
                response = await client.get(target)
                self.assertEqual(response.status, 200)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                body = await response.text()
                self.assertIn('Keine Live-Alarmanzeige', body)
                self.assertIn('Geräterückmeldung meldet „Aus“', body)
                self.assertIn('Versand ausdrücklich protokolliert', body)
                self.assertIn('Empfang am Handy nicht belegt', body)
                self.assertIn('Quittierung protokolliert', body)
                self.assertIn('keine Freigabe', body)
                refs = re.findall(r'href="([^"]+)"[^>]*>Fundstelle:', body)
                self.assertEqual(len(set(refs)), 6)
                for ref, source in zip(refs, ('Sensorspur', 'Entscheidungsspur', 'Befehlsprotokoll',
                                             'Geräterückmeldung', 'Versandprotokoll', 'Quittierungsprotokoll'), strict=True):
                    href = urljoin(target, unescape(ref))
                    self.assertTrue(href.startswith(prefix + INSPECTOR + '/sources/'))
                    receipt = await client.get(href)
                    self.assertEqual(receipt.status, 200)
                    self.assertEqual(receipt.headers['Cache-Control'], 'no-store')
                    text = await receipt.text()
                    self.assertIn(source, text)
                    for field in ('Quellrevision', 'Beleg-ID', 'Snapshot SHA-256'):
                        self.assertIn(field, text)
                    back = re.findall(r'href="([^"]+)"[^>]*>Zurück zum Belegfenster', text)
                    self.assertEqual([urljoin(href, unescape(link)) for link in back], [target])
                self.assertEqual((await client.head(target)).status, 200)

    async def test_incomplete_window_reports_unknowns_without_borrowing_receipts(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        async with TestClient(TestServer(await self.app(root))) as client:
            full_target = window(PREFIX, FULL)
            target = window(PREFIX, PARTIAL)
            full = await (await client.get(full_target)).text()
            response = await client.get(target)
            self.assertEqual(response.status, 200)
            body = await response.text()
            self.assertIn('Schutzabschaltung angefordert', body)
            self.assertIn('Abschaltbefehl aufgerufen', body)
            self.assertIn('Kein Gerätebericht in diesem Belegfenster', body)
            self.assertIn('Kein Versandprotokoll in diesem Belegfenster', body)
            self.assertIn('Empfang am Handy nicht belegt', body)
            self.assertIn('Kein Quittierungsbeleg in diesem Belegfenster', body)
            for assertion in ('Geräterückmeldung meldet „Aus“', 'Versand ausdrücklich protokolliert',
                              'Quittierung protokolliert', 'fehlgeschlagen', 'nicht gesendet'):
                self.assertNotIn(assertion, body)
            refs = re.findall(r'href="([^"]+)"[^>]*>Fundstelle:', body)
            self.assertEqual(len(set(refs)), 3)
            full_refs = re.findall(r'href="([^"]+)"[^>]*>Fundstelle:', full)
            partial_query = f'?window={PARTIAL}'
            for full_ref in full_refs[-3:]:
                canonical = urljoin(full_target, unescape(full_ref))
                self.assertEqual((await client.get(canonical.split('?')[0] + partial_query)).status, 404)

    async def test_foreign_window_proof_and_writes_are_denied(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        capture = Snapshot.load((Path(scripts) / 'coffee_incident_fixture.json').read_bytes(), PIN)
        bound, foreign = [next(item for item in capture.windows if item.id == key) for key in (FULL, FOREIGN)]
        self.assertEqual(bound.incident.scope, foreign.incident.scope)
        self.assertNotEqual(bound.incident.id, foreign.incident.id)
        self.assertEqual(foreign.incident.events[0].id, FOREIGN_EVENT)
        async with TestClient(TestServer(await self.app(root))) as client:
            route = PREFIX + INSPECTOR
            target = window(PREFIX, FULL)
            full = await (await client.get(target)).text()
            ref = urljoin(target, unescape(re.findall(r'href="([^"]+)"[^>]*>Fundstelle:', full)[0]))
            base_ref = ref.split('?')[0]
            for path in (route, route + '/', route + '?window=', window(PREFIX, FOREIGN),
                         target + '&window=' + FULL, target + '&revision=1', target + '&verify=1',
                         window('/outside', FULL), base_ref, base_ref + '?window=' + FOREIGN,
                         base_ref.rsplit('/', 1)[0] + '/' + FOREIGN_EVENT + '?window=' + FULL,
                         base_ref.rsplit('/', 1)[0] + '/' + FOREIGN_EVENT + '?window=' + FOREIGN,
                         base_ref.rsplit('/', 2)[0] + '/' + '0' * 64 + '/' + base_ref.rsplit('/', 1)[1]
                         + '?window=' + FULL):
                response = await client.get(path)
                self.assertEqual(response.status, 404, path)
                self.assertNotIn('Quittierung protokolliert', await response.text())
            for headers in ({'Host': 'example.invalid'}, {'Sec-Fetch-Site': 'cross-site'}):
                self.assertEqual((await client.get(target, headers=headers)).status, 404)
                self.assertEqual((await client.get(ref, headers=headers)).status, 404)
            for method in ('POST', 'PUT', 'PATCH', 'DELETE'):
                self.assertEqual((await client.request(method, target)).status, 405)
                self.assertEqual((await client.request(method, ref)).status, 405)

    async def test_no_coffee_without_operator_opt_in(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        with self.assertRaisesRegex(ValueError, 'isolated operator inventory'):
            demo_app(root, 'observer', soundcloud=True, coffee_inspector=True)
        async with TestClient(TestServer(await self.app(root, enabled=False))) as client:
            self.assertEqual((await client.get(window(PREFIX, FULL))).status, 404)
            self.assertNotIn(INSPECTOR, await (await client.get(PREFIX + '/inventory-preview')).text())

    async def test_normal_foundation_has_no_coffee_route(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        settings = Settings(root, root / 'no-options.json', chat_enabled=True, supervisor_token='',
                            ingress_allowed_peers=('127.0.0.1',), ollama_cloud_key='', ollama_port=1)
        async with TestClient(TestServer(create_app(settings))) as client:
            root_page = await client.get('/')
            self.assertEqual(root_page.status, 200)
            self.assertNotIn(INSPECTOR, await root_page.text())
            self.assertEqual((await client.get(window('', FULL))).status, 404)

    def test_fixed_capture_bytes_and_source_types_cannot_substitute_for_a_receipt(self):
        data = (Path(scripts) / 'coffee_incident_fixture.json').read_bytes()
        with self.assertRaisesRegex(ValueError, 'pinned manifest'):
            Snapshot.load(data + b' ', PIN)
        for index in (2, 4, 5):  # command, sender and acknowledgement are independent kinds
            raw = json.loads(data)
            raw['incidents'][0]['events'][index]['source'] = raw['sources'][0]['id']
            altered = json.dumps(raw).encode()
            with self.assertRaisesRegex(ValueError, 'Source cannot attest this event type'):
                Snapshot.load(altered, sha256(altered).hexdigest())

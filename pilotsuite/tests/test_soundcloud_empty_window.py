"""T05-a: a complete, empty capture is not a missing observation source."""
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.incident_evidence import Grant, Scope
from pilotsuite.core.settings import Settings
from pilotsuite.incident_api import SyntheticAccess
from pilotsuite.soundcloud_lab import PIN as HISTORY_PIN, bundled_fixture, load_soundcloud

FIXTURE = Path(__file__).resolve().parents[1] / 'pilotsuite' / 'soundcloud_empty_window.json'
WINDOW = '20c994aad2374324a08bc43bacaeb844'
MESSAGE = 'Keine Beobachtung im freigegebenen Zeitraum'
API = f'/api/v1/chat/incidents/{WINDOW}'
UNAVAILABLE = 'Beobachtungsquelle nicht prüfbar'
HISTORICAL_EVENT = '00000000000000000000000000000064'
HISTORY_RECEIPT = f'/chat/incident-sources/{HISTORY_PIN}/{HISTORICAL_EVENT}'
PAGES = ('/chat/soundcloud', f'/chat/incidents?window={WINDOW}')


class SoundCloudEmptyWindowTest(IsolatedAsyncioTestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.source = self.root / 'capture.json'
        self.data = FIXTURE.read_bytes()
        self.lab = load_soundcloud(self.data, self.source)

    def client(self, grant: Grant | str | None = 'operator'):
        access = None
        if grant is not None:
            access = SyntheticAccess(self.lab.snapshot, self.lab.grant(grant) if isinstance(grant, str) else grant,
                                     self.lab)
        settings = Settings(self.root, self.root / 'no-options.json', supervisor_token='', chat_enabled=True,
                            ingress_allowed_peers=('127.0.0.1',), ollama_cloud_key='')
        return TestClient(TestServer(create_app(settings, synthetic_incidents=access)))

    async def test_successfully_read_empty_window_has_no_observation_or_receipt(self):
        self.source.write_bytes(self.data)
        async with self.client() as client:
            for route in PAGES:
                response = await client.get(route)
                self.assertEqual(response.status, 200)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                html = await response.text()
                self.assertIn(MESSAGE, html)
                self.assertNotIn('<time', html)
                self.assertNotIn('Fundstelle:', html)
                self.assertNotIn('Letztes relevantes Ereignis', html)
                self.assertNotIn('nie passiert', html)
            response = await client.get(API)
            self.assertEqual(response.status, 200)
            result = await response.json()
            self.assertEqual(result['last_observation_at'], None)
            self.assertEqual(result['events'], [])
            self.assertEqual(result['gaps'], [])
            self.assertEqual(result['source_status'], {'state': 'available'})
            self.assertEqual(result['observation_state'], 'empty_window')
            self.assertEqual(result['snapshot'], sha256(self.data).hexdigest())
            self.assertEqual(result['window'], {'id': WINDOW, 'start': '2026-11-20T12:20:00Z',
                                                'end': '2026-11-20T12:25:00Z'})
            self.assertEqual(result['scope'], json.loads(self.data)['scope'])

    async def test_missing_or_changed_source_never_attests_emptiness_even_after_success(self):
        async with self.client() as client:
            for state in (None, self.data, None, b'', b'{"observations":[]}', bundled_fixture(), self.data):
                with self.subTest(source=None if state is None else sha256(state).hexdigest()):
                    if state is None:
                        self.source.unlink(missing_ok=True)
                    else:
                        self.source.write_bytes(state)
                    status = 200 if state == self.data else 503
                    for route in PAGES:
                        response = await client.get(route)
                        self.assertEqual(response.status, status)
                        self.assertEqual(response.headers['Cache-Control'], 'no-store')
                        html = await response.text()
                        self.assertEqual(MESSAGE in html, status == 200)
                        self.assertEqual(UNAVAILABLE in html, status == 503)
                        if status == 503:
                            self.assertNotIn('2026-11-20', html)
                    response = await client.get(API)
                    self.assertEqual(response.status, status)
                    reply = await response.json()
                    if status == 503:
                        self.assertEqual(set(reply), {'source_status', 'message'})
                        self.assertEqual(reply['source_status'], {'state': 'unavailable'})
                    else:
                        self.assertEqual(reply['observation_state'], 'empty_window')

    async def test_denials_do_not_read_source_or_disclose_window(self):
        self.source.write_bytes(self.data)
        grant = self.lab.grant('operator')
        foreign = replace(grant, scope=Scope(grant.scope.customer, 'd' * 32))
        old = load_soundcloud(bundled_fixture(), self.source).grant('operator')
        old_window = '0000000000000000000000000000006f'
        nonexistent = f'/chat/incident-sources/{sha256(self.data).hexdigest()}/{HISTORICAL_EVENT}'
        # A probe for attempted source access, not a substitute for the file or for a successful read.
        with patch.object(type(self.lab), 'readable', side_effect=AssertionError('read before admission')):
            async with self.client() as client:
                negatives = [(route, {'Sec-Fetch-Site': 'cross-site'}) for route in (*PAGES, API, nonexistent)]
                negatives += [(route, {}) for route in (HISTORY_RECEIPT, nonexistent,
                                                        f'/chat/soundcloud?window={old_window}',
                                                        f'/api/v1/chat/incidents/{old_window}',
                                                        API + '?scope=foreign')]
                for route, headers in negatives:
                    response = await client.get(route, headers=headers)
                    self.assertEqual(response.status, 404)
                    self.assertNotIn(MESSAGE, await response.text())
            for rejected in ('observer', foreign, old, None):
                async with self.client(rejected) as client:
                    for route in (*PAGES, API, HISTORY_RECEIPT, nonexistent):
                        response = await client.get(route)
                        self.assertEqual(response.status, 404)
                        self.assertNotIn(MESSAGE, await response.text())


class EmptyWindowBindingTest(TestCase):
    def test_empty_source_is_not_admitted_by_shape_alone(self):
        data = FIXTURE.read_bytes()
        for variant in (data + b' ', b'', b'{"observations":[]}'):
            with self.assertRaisesRegex(ValueError, 'Unreviewed'):
                load_soundcloud(variant, FIXTURE)

    def test_repinning_does_not_make_nonempty_or_foreign_source_valid(self):
        def mutated(**updates):
            return json.dumps({**json.loads(FIXTURE.read_bytes()), **updates}).encode()

        for data in (mutated(observations=[{}]), mutated(observations={}), mutated(end='2026-11-20T12:19:00Z'),
                     mutated(scope={'customer': 'f' * 32, 'instance': 'a' * 32})):
            with patch('pilotsuite.soundcloud_lab.EMPTY_WINDOW_PIN', sha256(data).hexdigest()):
                with self.assertRaisesRegex(ValueError, 'Invalid empty SoundCloud observation window'):
                    load_soundcloud(data, FIXTURE)

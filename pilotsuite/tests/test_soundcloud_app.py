"""Real loopback app reads, with source loss and grant changes separated."""
from dataclasses import replace
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings
from pilotsuite.incident_api import SyntheticAccess, synthetic_access
from pilotsuite.soundcloud_lab import bundled_fixture, load_soundcloud

SPEC = spec_from_file_location('serve_incident_demo',
                              Path(__file__).resolve().parents[2] / 'scripts' / 'serve_incident_demo.py')
if SPEC is None or SPEC.loader is None:
    raise ImportError('Cannot load the repository incident lab launcher')
DEMO = module_from_spec(SPEC)
SPEC.loader.exec_module(DEMO)
demo_app = DEMO.demo_app

PREFIX = '/incident-lab'
OPERATOR = PREFIX + '/chat/soundcloud'
STYX = PREFIX + '/chat/incidents'
API = PREFIX + '/api/v1/chat/incidents/'
EXPECTED = '0000000000000000000000000000006f'
REJECTED = '00000000000000000000000000000137'
MISSING = '000000000000000000000000000000d3'
ASSIGNMENT_EXPECTED = '00000000000000000000000000000064'
NO_DATA = 'Kein Beleg im freigegebenen Fenster.'


class SoundCloudAppTest(IsolatedAsyncioTestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.source = self.root / 'soundcloud-fixture-source.json'

    async def test_latest_with_no_player_report_does_not_look_up_the_previous_report(self):
        async with TestClient(TestServer(demo_app(self.root, 'operator', soundcloud=True))) as client:
            home = await client.get(PREFIX + '/', allow_redirects=False)
            self.assertEqual(home.headers['Location'], OPERATOR)
            page = await (await client.get(OPERATOR)).text()
            self.assertIn('Letztes relevantes Ereignis · 2026-11-20T12:10:02Z', page)
            self.assertIn('Keine Rückmeldung für diese Umschaltung', page)
            self.assertNotIn('meldete „pausiert“', page)
            good = await (await client.get(API + EXPECTED)).json()
            gap = await (await client.get(API + MISSING)).json()
            self.assertEqual([r['kind'] for r in good['events']], [
                'media_assignment', 'media_branch', 'media_call', 'media_report'])
            self.assertEqual([r['kind'] for r in gap['events']], [
                'media_assignment', 'media_branch', 'media_call'])
            self.assertEqual([g['kind'] for g in gap['gaps']], ['player_report_missing'])
            assignment, branch, call, player = good['events']
            self.assertEqual(assignment['time_basis'], 'window_start_not_observation')
            self.assertEqual(assignment['source']['rule_revision'], branch['source']['rule_revision'])
            self.assertEqual(branch['details']['Lauf-ID'], call['details']['Lauf-ID'])
            self.assertNotEqual(branch['details']['Lauf-ID'], gap['events'][1]['details']['Lauf-ID'])
            self.assertEqual(call['id'], player['details']['Zuordnungsreferenz zum Aufruf'])
            self.assertIsNone(player['source']['rule_revision'])
            self.assertEqual(good['scope'], gap['scope'])
            for req in (OPERATOR, STYX):
                visible = await (await client.get(req, params={'window': EXPECTED})).text()
                for event in good['events']:
                    self.assertIn(event['href'], visible)
                    receipt = await (await client.get(event['href'])).text()
                    self.assertIn(event['source']['revision'], receipt)
                    self.assertIn(good['scope']['instance'], receipt)
            self.assertIn('SoundCloud-Diagnose öffnen', await (await client.get(PREFIX + '/chat')).text())

    async def test_loss_corruption_and_recovery_change_freshness_only_on_same_listener(self):
        async with TestClient(TestServer(demo_app(self.root, 'operator', soundcloud=True))) as client:
            previous = [await (await client.get(API + window)).json() for window in (EXPECTED, REJECTED, MISSING)]
            links = [event['href'] for reply in previous for event in reply['events']]
            direct = {href: await (await client.get(href)).read() for href in links}
            async def projected_html(path, window):
                response = await client.get(path, params={'window': window} if window else None)
                self.assertEqual(response.status, 200)
                body = await response.text()
                return re.sub(r'<p role="status">.*?</p>', '', body, count=1)

            pages = {(surface, window): await projected_html(surface, window)
                     for surface in (OPERATOR, STYX) for window in (None, EXPECTED, REJECTED, MISSING)}
            original = self.source.read_bytes()
            self.source.unlink()
            for fault in ('missing', 'wrong bytes', 'recovered'):
                if fault == 'wrong bytes':
                    self.source.write_bytes(b'{"alternative":"not the previous stand"}')
                if fault == 'recovered':
                    self.source.write_bytes(original)
                for old in previous:
                    actual = await (await client.get(API + old['window']['id'])).json()
                    expected = {**old, 'source_status': {
                        'state': 'available' if fault == 'recovered' else 'stale',
                        'captured_at': '2026-11-20T12:15:00Z'}}
                    self.assertEqual(actual, expected)
                for page in (OPERATOR, STYX):
                    text = await (await client.get(page)).text()
                    self.assertIn('Quelle verfügbar' if fault == 'recovered' else
                                  'Quelle nicht erreichbar · Stand 2026-11-20T12:15:00Z', text)
                    self.assertIn('2026-11-20T12:10:02Z', text)
                    self.assertNotIn('meldete „pausiert“', text)
                self.assertEqual({href: await (await client.get(href)).read() for href in links}, direct)
                self.assertEqual({key: await projected_html(*key) for key in pages}, pages)

    async def test_removing_only_the_player_row_is_not_a_failure_on_any_surface(self):
        fixture = json.loads(bundled_fixture())
        rows = fixture['cases'][0]['observations']
        original = rows.pop()
        snapshots = {}
        for report, title, last_event in (
                (None, 'Umschaltung nicht bestätigt – keine Player-Rückmeldung', 'media_call'),
                (original, 'Erwartete Umschaltung · Player meldet „pausiert“', 'media_report'),
                ({**original, 'kind': 'media_report_rejected', 'state': 'pause_rejected'},
                 'Fehlgeschlagene Umschaltung · Player meldet Ablehnung', 'media_report_rejected')):
            with self.subTest(last_event=last_event):
                fixture['cases'][0]['observations'] = rows + ([report] if report else [])
                data = json.dumps(fixture).encode()
                self.source.write_bytes(data)
                with patch('pilotsuite.soundcloud_lab.PIN', sha256(data).hexdigest()):
                    lab = load_soundcloud(data, self.source)
                async with self.product(SyntheticAccess(lab.snapshot, lab.grant('operator'), lab)) as client:
                    response = await client.get(API + EXPECTED)
                    self.assertEqual(response.status, 200)
                    reply = await response.json()
                    heading = f'SoundCloud · {title}'
                    self.assertEqual(reply['title'], heading)
                    self.assertEqual(reply['events'][-1]['kind'], last_event)
                    self.assertEqual([g['kind'] for g in reply['gaps']],
                                     [] if report else ['player_report_missing'])
                    for path, prefix in ((OPERATOR, ''), (STYX, 'Styx · ')):
                        response = await client.get(path, params={'window': EXPECTED})
                        self.assertEqual(response.status, 200)
                        article = (await response.text()).split('<article>', 1)[1].split('</article>', 1)[0]
                        self.assertIn(f'<h2>{prefix}{heading}</h2>', article)
                        self.assertIn('Hörbarer Ton und eine Ursache', article)
                        self.assertEqual('Fehlgeschlagene Umschaltung' in article,
                                         last_event == 'media_report_rejected')
                        for row in reply['events']:
                            self.assertIn(row['href'], article)
                            direct = await client.get(row['href'])
                            self.assertEqual(direct.status, 200)
                            self.assertIn(row['source']['revision'], await direct.text())
                    snapshots[last_event] = [{k: v for k, v in r.items() if k != 'href'}
                                             for r in reply['events'][:3]]
        self.assertEqual(snapshots['media_call'], snapshots['media_report'])
        self.assertEqual(snapshots['media_call'], snapshots['media_report_rejected'])

    async def test_later_sample_needs_more_than_a_routine_trace_to_be_the_latest_incident(self):
        fixture = json.loads(bundled_fixture())
        later_case = fixture['cases'][-1]
        earlier_case = fixture['cases'][-2]
        later_case['start'], later_case['end'] = '2026-11-20T12:14:00Z', '2026-11-20T12:14:09Z'
        branch, call = later_case['observations']
        branch['at'], call['at'] = '2026-11-20T12:14:01Z', '2026-11-20T12:14:02Z'

        # Model a later routine invocation with no recorded call. Even after
        # pinning its bytes for this test, it is not a valid incident capture.
        later_case['observations'] = [branch]
        routine_bytes = json.dumps(fixture).encode()
        with patch('pilotsuite.soundcloud_lab.PIN', sha256(routine_bytes).hexdigest()):
            with self.assertRaisesRegex(ValueError, 'Expected a branch and a recorded call'):
                load_soundcloud(routine_bytes, self.source)

        async with TestClient(TestServer(demo_app(self.root, 'operator', soundcloud=True))) as client:
            reply = await (await client.get(API + MISSING)).json()
            href = reply['events'][-1]['href']
            receipt = await (await client.get(href)).read()
            self.source.write_bytes(routine_bytes)
            for path in (OPERATOR, STYX):
                page = await (await client.get(path)).text()
                self.assertIn(f'Letztes relevantes Ereignis · {reply["last_observation_at"]}', page)
                self.assertIn('Letzter bekannter Stand, nicht aktuell bestätigt', page)
                self.assertNotIn(branch['at'], page)
            self.assertEqual(await (await client.get(href)).read(), receipt)

        # Positive control: at the same later time a bound call is relevant,
        # even without a player report. Earlier evidence stays addressable.
        later_case['observations'].append(call)
        data = json.dumps(fixture).encode()
        self.source.write_bytes(data)
        with patch('pilotsuite.soundcloud_lab.PIN', sha256(data).hexdigest()):
            lab = load_soundcloud(data, self.source)
        async with self.product(SyntheticAccess(lab.snapshot, lab.grant('operator'), lab)) as client:
            for path in (OPERATOR, STYX):
                response = await client.get(path)
                self.assertEqual(response.status, 200)
                text = await response.text()
                self.assertIn(f'Letztes relevantes Ereignis · {call["at"]}', text)
                self.assertIn('Keine Rückmeldung für diese Umschaltung', text)
            previous = await client.get(API + earlier_case['window'])
            self.assertEqual(previous.status, 200)
            self.assertEqual((await previous.json())['events'][-1]['kind'], 'media_report_rejected')

    async def test_only_admitted_windows_are_listed_or_citable(self):
        lab = load_soundcloud(bundled_fixture(), self.source)
        grant = lab.grant('operator')
        short = replace(grant, end='2026-11-20T12:00:09Z')
        href = f'{PREFIX}/chat/incident-sources/{lab.snapshot.digest}/{ASSIGNMENT_EXPECTED}'
        async with self.product(SyntheticAccess(lab.snapshot, short, lab)) as client:
            homepage = await (await client.get(OPERATOR)).text()
            self.assertIn('Letztes relevantes Ereignis · 2026-11-20T12:00:03Z', homepage)
            self.assertNotIn('Fehlgeschlagene', homepage)
            self.assertNotIn('Player meldet Ablehnung', homepage)
            self.assertEqual((await client.get(API + REJECTED)).status, 404)
            self.assertEqual((await client.get(API + MISSING)).status, 404)
            self.assertEqual((await client.get(href)).status, 200)
        for denied in (replace(grant, role='observer'),
                       replace(grant, scope=replace(grant.scope, customer='a' * 32)),
                       replace(grant, scope=replace(grant.scope, instance='b' * 32)),
                       replace(short, end='2026-11-20T12:00:08Z')):
            async with self.product(SyntheticAccess(lab.snapshot, denied, lab)) as client:
                self.assertNotIn('SoundCloud-Diagnose öffnen', await (await client.get(PREFIX + '/chat')).text())
                for path in (OPERATOR, STYX, API + EXPECTED, href):
                    result = await client.get(path, headers={'X-Role': 'operator'})
                    self.assertEqual((result.status, await result.text()), (404, NO_DATA))

    async def test_operator_separates_function_from_unverified_native_write_paths(self):
        async with TestClient(TestServer(demo_app(self.root, 'operator', soundcloud=True))) as client:
            for choice in (EXPECTED, MISSING, REJECTED):
                path = f'{OPERATOR}?window={choice}'
                response = await client.get(path)
                self.assertEqual(response.status, 200)
                page = await response.text()
                for heading in ('Funktionsdarstellung', 'Bedienung', 'Konfiguration'):
                    self.assertIn(f'>{heading}</h2>', page)
                self.assertIn('Native Controllerdefinition nicht nachgewiesen', page)
                self.assertIn('Keine Schaltaktion verfügbar', page)
                self.assertIn('Keine Einstellungsänderung verfügbar', page)
                self.assertEqual(re.findall(r'<form[^>]*method="([^"]+)"', page), ['get'])
                self.assertEqual((await client.post(path)).status, 405)
                self.assertNotIn('Native Controllerdefinition nicht nachgewiesen',
                                 await (await client.get(f'{STYX}?window={choice}')).text())

    async def test_demo_denies_writes_default_apps_have_no_soundcloud_entry(self):
        async with TestClient(TestServer(demo_app(self.root, 'operator', soundcloud=True))) as client:
            for target in (OPERATOR, STYX, API + EXPECTED, PREFIX + '/api/v1/chat', PREFIX + '/api/v1/refresh'):
                self.assertEqual((await client.post(target)).status, 405)
            for headers in ({'Host': 'foreign.invalid'}, {'Sec-Fetch-Site': 'cross-site'}):
                result = await client.get(OPERATOR, headers=headers)
                self.assertEqual((result.status, await result.text()), (404, NO_DATA))
            for query in ('?window=' + EXPECTED + '&window=' + MISSING, '?window=invalid', '?source=offline'):
                self.assertEqual((await client.get(OPERATOR + query)).status, 404)
        for access in (None, synthetic_access('operator')):
            async with self.product(access) as client:
                self.assertEqual((await client.get(OPERATOR)).status, 404)
                self.assertNotIn('SoundCloud-Diagnose öffnen', await (await client.get(PREFIX + '/chat')).text())

    def product(self, access):
        root = Path(self.enterContext(TemporaryDirectory()))
        settings = Settings(root, root / 'absent.json', supervisor_token='', ha_ws_url='ws://127.0.0.1:1',
                            golden_zone_area_ids=(), ingress_allowed_peers=('127.0.0.1',),
                            refresh_interval_seconds=3600, chat_enabled=True, ollama_port=1)
        entrance = web.Application()
        entrance.add_subapp(PREFIX, create_app(settings, synthetic_incidents=access))
        return TestClient(TestServer(entrance))


class SoundCloudBindingTest(TestCase):
    def test_unpinned_bytes_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Unreviewed'):
            load_soundcloud(bundled_fixture() + b' ', Path('unused'))

    def test_capture_must_attest_the_reviewed_zone_and_instance(self):
        for field, value in (('zone_revision', 2), ('registry_instance', 'other-ha'), ('customer', 'f' * 32)):
            with self.subTest(field=field):
                fixture = json.loads(bundled_fixture())
                fixture['cases'][0]['scope'][field] = value
                data = json.dumps(fixture).encode()
                with patch('pilotsuite.soundcloud_lab.PIN', sha256(data).hexdigest()):
                    with self.assertRaisesRegex(ValueError, 'reviewed zone and lab scope'):
                        load_soundcloud(data, Path('unused'))

    def test_pinned_but_misbound_captures_are_rejected(self):
        for row, fields, message in (
                (0, {'rule_revision': '0' * 64}, 'selected run, branch and rule revision'),
                (1, {'branch': 'a' * 32}, 'selected run, branch and rule revision'),
                (1, {'script_revision': 'a' * 64}, 'pinned script and target'),
                (1, {'service': 'media_player.media_play'}, 'pinned script and target'),
                (2, {'call': 'b' * 32}, 'recorded call and target'),
                (2, {'kind': 'media_report_rejected'}, 'declared outcome'),
                (2, {'kind': 'media_report_rejected', 'state': 'pause_rejected', 'call': 'b' * 32},
                 'recorded call and target'),
                (2, {'at': '2026-11-20T12:00:09Z'}, 'out-of-window')):
            with self.subTest(row=row, fields=fields):
                fixture = json.loads(bundled_fixture())
                fixture['cases'][0]['observations'][row].update(fields)
                data = json.dumps(fixture).encode()
                # Independently repin the deliberately bad fixture to test the binding, not the hash gate.
                with patch('pilotsuite.soundcloud_lab.PIN', sha256(data).hexdigest()):
                    with self.assertRaisesRegex(ValueError, message):
                        load_soundcloud(data, Path('unused'))

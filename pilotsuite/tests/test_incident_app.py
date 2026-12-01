"""The new feature is a read projection of real PilotSuite app HTTP."""
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.incident_evidence import Snapshot
from pilotsuite.core.settings import Settings
from pilotsuite.incident_api import synthetic_access

FULL = 'eb511b50173844b79074ab5c370289a0'
NARROW = '69e12474588749518eb358944c409b6a'
CONTRAST = '53545db0cda2489fb5856d49b0429d2b'
API = '/prefix/api/v1/chat/incidents/'
PAGE = '/prefix/chat/incidents'


class IncidentAppTest(IsolatedAsyncioTestCase):
    async def test_complete_branch_is_citable_in_full_and_overlapping_windows(self):
        async with self.client(synthetic_access('operator')) as client:
            full = await (await client.get(API + FULL)).json()
            narrow = await (await client.get(API + NARROW)).json()
            skipped = next(row for row in full['events'] if row['kind'] == 'push_not_called')
            called = next(row for row in full['events'] if row['kind'] == 'push_called')
            self.assertEqual(next(row for row in narrow['events'] if row['id'] == skipped['id']), skipped)
            proof = skipped['branch_attestation']
            self.assertEqual((proof['incident'], proof['event']), (full['incident'], skipped['id']))
            self.assertEqual((proof['coverage'], proof['outcome'], proof['expected_call']),
                             ('complete', 'not_called', 'notify.push'))
            self.assertNotEqual(proof['branch'], called['branch_attestation']['branch'])
            self.assertEqual(called['branch_attestation']['coverage'], 'call_observed')
            body = await (await client.get(skipped['href'])).text()
            for field in ('run', 'branch', 'expected_step', 'expected_call', 'start', 'end'):
                self.assertIn(proof[field], body)
            self.assertIn(skipped['source']['rule_revision'], body)

    async def test_one_second_window_cannot_disclose_an_attestation_extending_outside_it(self):
        access = synthetic_access('operator')
        manifest_path = Path(__file__).resolve().parents[1] / 'pilotsuite' / 'incident_demo.json'
        manifest = json.loads(manifest_path.read_bytes())
        water = manifest['incidents'][0]
        skipped = next(row for row in water['events'] if row['kind'] == 'push_not_called')
        source = next(row for row in manifest['sources'] if row['id'] == skipped['source'])
        source['label'] = 'Neutrale Testquelle'
        start, end = skipped['at'], source['branch_attestation']['end']
        boundary = 'c' * 32
        water['windows'].append({'id': boundary, 'label': 'Randfenster', 'start': start, 'end': end})
        pinned = json.dumps(manifest).encode()
        access = replace(access, snapshot=Snapshot.load(pinned, sha256(pinned).hexdigest()))

        async with self.client(access) as client:
            full = await (await client.get(API + FULL)).json()
            event = next(row for row in full['events'] if row['id'] == skipped['id'])
            self.assertEqual((await client.get(event['href'])).status, 200)
            # An otherwise wider operator explicitly asking for the one second gets no proof in that reply.
            boundary_reply = await (await client.get(API + boundary)).json()
            self.assertEqual(boundary_reply['events'], [])
            self.assertIn('push_unknown', [gap['kind'] for gap in boundary_reply['gaps']])

        clipped_grant = replace(access.grant, start=start, end=end)
        async with self.client(replace(access, grant=clipped_grant)) as client:
            response = await client.get(API + boundary)
            self.assertEqual(response.status, 200)
            self.assertEqual(await response.json(), boundary_reply)
            self.assertEqual((await client.get(API + FULL)).status, 404)
            direct = await client.get(event['href'])
            self.assertEqual(direct.status, 404)
            self.assertEqual(await direct.text(), 'Kein Beleg im freigegebenen Fenster.')

    async def test_styx_offers_incident_explanation_without_a_model(self):
        async with self.client(synthetic_access('operator')) as client:
            response = await client.get(API + FULL)
            self.assertEqual(response.status, 200)
            page = await client.get('/prefix/chat')
            self.assertIn('href="chat/incidents"', await page.text())
            reply = await response.json()
            self.assertEqual(reply['verdict'], 'supported')
            self.assertIn('Feuchtigkeit gemeldet', reply['answer'])
            self.assertEqual(reply['mode'], 'deterministic')
            sensor = next(item for item in reply['events'] if item['kind'] == 'sensor_wet')
            receipt = await client.get(sensor['href'])
            self.assertEqual(receipt.status, 200)
            self.assertIn(sensor['source']['revision'], await receipt.text())

    async def test_water_explanation_separates_outcomes_and_cites_each_fact(self):
        async with self.client(synthetic_access('operator')) as client:
            result = await (await client.get(API + FULL)).json()
            events = {row['kind']: row for row in result['events']}
            self.assertEqual(list(events), ['sensor_wet', 'protection_requested', 'device_off', 'internal_notice',
                'push_not_called', 'ack_wait', 'push_called', 'ha_latch_cleared', 'vendor_unobservable'])
            self.assertIn('kein Handy-Push', events['internal_notice']['text'])
            self.assertIn('Push nicht aufgerufen', events['push_not_called']['text'])
            self.assertIn('Push-Dienst aufgerufen', events['push_called']['text'])
            self.assertEqual(len(result['gaps']), 1, 'one unobserved delivery for the recorded call')
            gap, = result['gaps']
            self.assertEqual(gap['kind'], 'push_delivery_unknown')
            self.assertEqual(gap['event'], events['push_called']['id'])
            self.assertEqual(gap['href'], events['push_called']['href'])
            self.assertIn('Zustellung am Handy ist nicht belegt', result['answer'])
            self.assertIn('Wartebedingung', events['ack_wait']['text'])
            self.assertIn('laut Rücklesung aufgehoben', events['ha_latch_cleared']['text'])
            self.assertIn('nicht beobachtbar', events['vendor_unobservable']['text'])
            self.assertIn('noch keine Wirkung', events['protection_requested']['text'])
            self.assertIn('allein nicht ableitbar', events['device_off']['text'])
            self.assertEqual(len(result['causes']), 1)
            link, = result['causes']
            trace = events['protection_requested']
            self.assertEqual((link['from'], link['to'], link['href']),
                             (events['sensor_wet']['id'], trace['id'], trace['href']))
            body = await (await client.get(trace['href'])).text()
            for value in (trace['id'], trace['source']['id'], trace['source']['revision'],
                          trace['source']['rule_revision'], result['snapshot']):
                self.assertIn(value, body)

    async def test_missing_trace_does_not_become_an_attested_non_call(self):
        async with self.client(synthetic_access('operator')) as client:
            result = await (await client.get(API + CONTRAST)).json()
            self.assertEqual(result['verdict'], 'cause_unknown')
            self.assertEqual(result['causes'], [])
            self.assertEqual([row['kind'] for row in result['events']], ['signal_reported', 'device_off'])
            self.assertEqual([gap['kind'] for gap in result['gaps']], ['cause_unknown', 'push_unknown'])

    async def test_narrow_window_keeps_identical_citations_but_drops_edges_and_end_boundary(self):
        async with self.client(synthetic_access('operator')) as client:
            full = await (await client.get(API + FULL)).json()
            narrow = await (await client.get(API + NARROW)).json()
            self.assertEqual(narrow['verdict'], 'cause_unknown')
            self.assertEqual(narrow['causes'], [])
            self.assertEqual(narrow['events'][0]['at'], narrow['window']['start'])
            admitted = {row['kind']: row for row in narrow['events']}
            self.assertNotIn('sensor_wet', admitted)
            self.assertNotIn('push_called', admitted)  # Exactly at the exclusive end.
            self.assertNotIn('vendor_unobservable', admitted)
            for row in full['events']:
                if row['kind'] in admitted:
                    self.assertEqual(row['href'], admitted[row['kind']]['href'])

    async def test_link_readback_rechecks_scope_and_does_not_widen_time(self):
        access = synthetic_access('operator')
        async with self.client(access) as client:
            full = await (await client.get(API + FULL)).json()
            before, trace, *_ = [row['href'] for row in full['events']]
            denied = (await client.get(API + '0' * 32))
            self.assertEqual(denied.status, 404)
            hidden_body = await denied.text()
            self.assertEqual((await client.get(API + FULL + '?role=operator')).status, 404)
            self.assertEqual((await client.get(PAGE + '?window=' + FULL + '&window=' + NARROW)).status, 404)
            self.assertEqual((await client.get(trace, headers={'Host': 'foreign.invalid'})).status, 404)
            self.assertEqual((await client.get(trace.replace(full['snapshot'], '0' * 64))).status, 404)
            self.assertEqual((await client.get(trace, headers={'Sec-Fetch-Site': 'cross-site'})).status, 404)
            self.assertEqual((await client.post(trace)).status, 405)
        for grant in (replace(access.grant, role='observer'),
                      replace(access.grant, scope=replace(access.grant.scope, customer='1' * 32)),
                      replace(access.grant, scope=replace(access.grant.scope, instance='2' * 32)),
                      replace(access.grant, start='2026-11-20T10:00:01Z', end='2026-11-20T10:03:00Z')):
            async with self.client(replace(access, grant=grant)) as client:
                for path in (before, API + FULL, PAGE + '?window=' + FULL):
                    result = await client.get(path, headers={'X-Role': 'operator', 'X-Forwarded-For': '127.0.0.1'})
                    self.assertEqual(result.status, 404)
                    self.assertEqual(await result.text(), hidden_body)
                if grant.start == access.grant.start:
                    self.assertNotIn('href="chat/incidents"', await (await client.get('/prefix/chat')).text())
                    self.assertEqual((await client.get(trace)).status, 404)
                else:
                    self.assertEqual((await client.get(trace)).status, 200)
                    self.assertEqual((await client.get(API + NARROW)).status, 200)

    async def test_default_app_does_not_register_incident_surface(self):
        async with self.client() as client:
            self.assertNotIn('href="chat/incidents"', await (await client.get('/prefix/chat')).text())
            self.assertEqual((await client.get(API + FULL)).status, 404)
            self.assertEqual((await client.get(PAGE)).status, 404)

    def client(self, access=None):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        path = Path(temp.name)
        settings = Settings(path, path / 'absent.json', supervisor_token='', ha_ws_url='ws://127.0.0.1:1',
                            golden_zone_area_ids=(), ingress_allowed_peers=('127.0.0.1',),
                            refresh_interval_seconds=3600, chat_enabled=True, ollama_port=1)
        kwargs = {'synthetic_incidents': access} if access is not None else {}
        entrance = web.Application()
        entrance.add_subapp('/prefix', create_app(settings, **kwargs))
        return TestClient(TestServer(entrance))

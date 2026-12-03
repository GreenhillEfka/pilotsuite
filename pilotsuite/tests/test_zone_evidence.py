import unittest
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.core.zone_evidence import Observation, Optical, Change, Readback, project_optical, project_change
from test_presence_shadow import MOTION, NOW, SOURCE, seed_shadow, state


class ZoneEvidenceProjectionTests(unittest.TestCase):
    now = '2026-11-20T10:16:10Z'
    at = '2026-11-20T10:16:02Z'
    zone = 'kitchen'
    revision = 2

    def optics(self, profile):
        return project_optical(profile, self.zone, self.revision, self.now)

    def test_prepared_and_confirmed_zero_are_distinct(self):
        draft = Optical('illumination', 'prepared', 0)
        self.assertEqual(self.optics(draft)['assessment'], 'target_open')
        zero = self.optics(replace(draft, target_status='confirmed'))
        self.assertEqual(zero['assessment'], 'zero_percent')
        self.assertIsNone(zero['quotient'])
        self.assertEqual(self.optics(Optical('illuminance', 'prepared', 0))['assessment'], 'target_open')

    def test_positive_percentage_with_open_reference_keeps_exact_raw_source(self):
        sample = Observation(self.zone, self.revision, 'fixture.kitchen_meter', self.at, 202)
        view = self.optics(Optical('illumination', 'confirmed', 60, sample, calibration='draft', own_light=True))
        self.assertEqual(view['assessment'], 'reference_missing')
        self.assertEqual(view['measurement']['age_seconds'], 8)
        self.assertEqual(view['measurement']['value'], 202)
        self.assertEqual(view['measurement']['source'], sample.source)
        self.assertIsNone(view['quotient'])
        self.assertTrue(view['own_light'])
        self.assertIsNone(self.optics(Optical('illumination', 'confirmed', 60,
            replace(sample, zone='other')))['measurement'])
        self.assertIsNone(project_optical(Optical('illumination', 'confirmed', 60, sample),
            self.zone, self.revision, '2026-11-20T10:18:03Z')['measurement'])

    def test_zero_lux_is_a_measurement_and_valid_for_a_positive_lux_target(self):
        sample = Observation(self.zone, self.revision, 'fixture.pantry_meter', self.at, 0)
        view = self.optics(Optical('illuminance', 'confirmed', 315, sample))
        self.assertEqual(view['unit'], 'lx')
        self.assertEqual(view['measurement']['value'], 0)
        self.assertEqual(view['quotient'], 0)

    def test_requested_change_is_not_confirmed_by_matching_state_alone(self):
        change = Change(self.zone, self.revision, 'fixture-hold', 'fixture.presence', 'off', 'on', '2026-11-20T10:16:01Z')
        current = Observation(self.zone, self.revision, change.source, self.at, 'on')
        cases = [(None, 'unconfirmed'), (Readback(current, 'another-request'), 'unconfirmed'),
                 (Readback(replace(current, revision=1), change.key), 'unconfirmed'),
                 (Readback(replace(current, value='off'), change.key), 'unconfirmed'),
                 (Readback(replace(current, at=change.requested_at), change.key), 'unconfirmed'),
                 (Readback(current, change.key), 'confirmed')]
        for receipt, status in cases:
            with self.subTest(receipt=receipt):
                view = project_change(change, receipt, self.zone, self.revision, self.now)
                self.assertEqual(view['status'], status)
                self.assertEqual(view['preview'], 'off')
                self.assertEqual(view['requested'], 'on')
                self.assertEqual(view['confirmed'] is not None, status == 'confirmed')
        self.assertIsNone(project_change(change, Readback(current, change.key), self.zone, 3, self.now))


class SessionEvidenceHTTPTests(unittest.IsolatedAsyncioTestCase):
    async def test_observed_motion_and_end_use_original_times_and_expire_on_source_loss(self):
        now = NOW
        with TemporaryDirectory() as tmp, patch('time.time', side_effect=lambda: now):
            root = Path(tmp)
            app = create_app(Settings(root, root / 'missing.json', supervisor_token='',
                golden_zone_area_ids=('room',), ingress_allowed_peers=('127.0.0.1',)))
            service = app[SERVICE_KEY]
            service.start = AsyncMock()
            await service.selections.initialize()
            await service.zones.bootstrap(('room',))
            world = await seed_shadow(service, now)
            spec = dict(grace_seconds=5, clear_seconds=0, support_limit_seconds=0, comparison_entity=None,
                sources=[dict(entity_id=eid, kind=kind, required=True, max_age=120, group=eid,
                              can_start=True, active_states=['on']) for eid, kind in [(SOURCE, 'continuous'), (MOTION, 'pulse')]])
            initial = (await service.selections.get('room'))['revision']
            await service.zone_presence_configure('room', dict(revision=initial, mode='compare', spec=spec))
            rows = {row['entity_id']: row for row in world['states']}

            async def edge(eid, value):
                nonlocal now
                now += 1
                old = rows[eid]
                new = rows[eid] = state(eid, value, now, old['attributes'])
                await service._on_state_change({'entity_id':eid, 'old_state':old, 'new_state':new})
                return new['last_changed']

            async with TestClient(TestServer(app)) as http:
                revision = (await service.selections.get('room'))['revision']
                scope = '/api/v1/zones/room/zone-evidence?zone_revision='
                self.assertEqual((await http.get(scope + '00')).status, 400)
                self.assertEqual((await http.get(scope + str(revision - 1))).status, 409)

                async def evidence():
                    before = service.context.path.read_bytes()
                    response = await http.get(scope + str(revision))
                    self.assertEqual(response.status, 200)
                    self.assertEqual(response.headers['Cache-Control'], 'no-store')
                    result = await response.json()
                    self.assertEqual(result['basis'], 'process_snapshot')
                    self.assertEqual(service.context.path.read_bytes(), before)
                    return result['event']

                await edge(SOURCE, 'on')
                motion = await edge(MOTION, 'on')
                await edge(MOTION, 'off')
                event = await evidence()
                self.assertEqual((event['kind'], event['at'], event['age_seconds']), ('motion', motion, 1))
                await edge(SOURCE, 'off')
                now += 6
                async with service._projection_lock:
                    await service._zone_presence_tick_locked()
                end = datetime.fromtimestamp(now, UTC).isoformat()
                now += 1
                async with service._projection_lock:
                    await service._zone_presence_tick_locked()
                event = await evidence()
                self.assertEqual((event['kind'], event['at'], event['age_seconds']), ('zone_end', end, 1))
                service._stream_connected = False
                self.assertIsNone(await evidence())
                service.client.history.assert_not_awaited()
                service.client.automation_config.assert_not_awaited()
                service.client.call_bounded_service.assert_not_awaited()

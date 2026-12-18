from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from pilotsuite.core.context import ContextStore
from pilotsuite.core.routine_discovery import Opportunity, RoutineScope
from pilotsuite.core.routine_observations import RoutineObservationStore
from pilotsuite.core.selections import SelectionStore
from pilotsuite.core.zones import ZoneStore


class RoutineObservationTests(IsolatedAsyncioTestCase):
    async def test_daily_bound_revision_and_native_veto(self):
        with TemporaryDirectory() as root:
            selections = SelectionStore(Path(root))
            await selections.initialize()
            zones = ZoneStore(selections)
            zone = await zones.save(dict(name='Example',area_ids=['example'],extra_entity_ids=[],
                                         enabled=True,profile='observe'))
            scope = RoutineScope(zone['zone_id'],zone['revision'],'binary_sensor.example','light.example','a'*64)
            store = RoutineObservationStore(ContextStore(selections))
            async def post(day,status):
                return await store.record(Opportunity(scope,date(2026,1,day),'morning',status))
            for day in (1,2,3,4,7,8):
                self.assertTrue(await post(day,'manual_on'))
            self.assertTrue(await post(5,'observed_no_action'))
            async def review():
                return await store.review(scope,'morning',date(2026,1,6),'reviewed_uncovered')
            self.assertEqual((await review())['status'],'reviewable')
            await post(8,'native_action')
            self.assertEqual((await review())['status'],'already_covered')
            stale = RoutineScope(scope.zone_id,scope.zone_revision+1,scope.input_id,scope.output_id,scope.native_revision)
            self.assertFalse(await store.record(Opportunity(stale,date(2026,1,9),'morning','manual_on')))

    async def test_native_ingestion_uses_event_envelope_and_rechecks_after_window(self):
        import asyncio
        from datetime import UTC, datetime
        from unittest.mock import AsyncMock
        from pilotsuite.core.routine_capture_runtime import RoutineBinding, RoutineCaptureRuntime
        scope = RoutineScope('scope',3,'binary_sensor.example','light.example','b'*64)
        binding = RoutineBinding('binary_sensor.example',scope,'UTC','morning',date(2026,1,6))
        auth = ('scope',3,'b'*64,{scope.input_id,scope.output_id})
        context = AsyncMock()
        authority = AsyncMock(return_value=auth)
        runtime = RoutineCaptureRuntime(context,[binding],authority)
        runtime.store = AsyncMock()
        await runtime.connected(AsyncMock(return_value={scope.output_id:'off'}))
        start = datetime(2026,1,7,9,tzinfo=UTC)
        now = start.timestamp()
        ctx = {'id':'manually-bound-id','user_id':'fixture-user'}
        def change(entity, source=None):
            return dict(entity_id=entity,old_state={'state':'off'},new_state={'state':'on',
                        'context':source or {}, 'last_changed':start.isoformat()})
        await runtime.state(change(scope.input_id),now)
        await runtime.service({'context':ctx,'data':{'domain':'light','service':'turn_on',
                              'service_data':{'entity_id':scope.output_id}}},now)
        await runtime.state(change(scope.output_id,ctx),now)
        await runtime.expire(now+31)
        await asyncio.gather(*runtime.pending)
        record = runtime.store.record.call_args.args[0]
        self.assertEqual((record.day,record.status),(start.date(),'manual_on'))
        self.assertNotIn('fixture-user', repr(record))
        self.assertEqual(authority.await_count,2)
        runtime.store.reset_mock()
        runtime.observers[scope][1].seed_output('off')
        await runtime.state(change(scope.input_id),now)
        authority.return_value = None
        await runtime.expire(now+31)
        await asyncio.gather(*runtime.pending)
        runtime.store.record.assert_not_awaited()

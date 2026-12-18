from datetime import UTC, datetime
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock
import asyncio

from pilotsuite.core.native_capture import CaptureBinding, NativeCapture

SENSOR = 'binary_sensor.fixture'
BINDING = CaptureBinding('zone',1,'area',SENSOR,'template','fixture',
                         'automation.fixture','foo','a'*64,'action/0')

class CaptureTests(IsolatedAsyncioTestCase):
    async def test_only_exact_candidate_and_no_device_claim(self):
        client, archive = AsyncMock(), AsyncMock()
        now = datetime.now(UTC)
        async def attest(link, origin):
            if link.run_id == 'a'*32 and origin.event_context == 'a'*26:
                return 'attested', now
            return 'incomplete_trace', None
        client._reviewed_trace_snapshot.side_effect = attest
        client._reviewed_trace_candidates.return_value = ('b'*32,'a'*32)
        capture = NativeCapture(client, archive,[BINDING],settle=0)
        old = dict(entity_id=SENSOR,state='off')
        new = dict(entity_id=SENSOR,state='on',last_changed=now.isoformat(),context={'id':'a'*26})
        data = dict(entity_id=SENSOR,old_state=old,new_state=new)
        capture.offer(dict(data,entity_id='binary_sensor.unscoped'))
        self.assertEqual(len(capture.tasks),0)
        capture.offer(data)
        await asyncio.gather(*capture.tasks)
        archive.replace_brain_replay.assert_awaited_once()
        scope, receipts = archive.replace_brain_replay.call_args.args
        self.assertEqual(scope['signal'], SENSOR)
        self.assertEqual([x['kind'] for x in receipts], ['sensor','trace'])
        self.assertNotIn('a'*26, repr(receipts))

    async def test_disconnect_and_ambiguity_admit_nothing(self):
        client, archive = AsyncMock(), AsyncMock()
        now = datetime.now(UTC)
        client._reviewed_trace_snapshot.return_value = ('attested', now)
        client._reviewed_trace_candidates.return_value = ('b'*32,'a'*32)
        capture = NativeCapture(client,archive,[BINDING],settle=0)
        data = dict(entity_id=SENSOR,old_state=dict(entity_id=SENSOR,state='off'),
                    new_state=dict(entity_id=SENSOR,state='on',last_changed=now.isoformat(),
                                   context={'id':'a'*26}))
        capture.offer(data)
        await asyncio.gather(*capture.tasks)
        archive.replace_brain_replay.assert_not_awaited()
        capture.offer(data)
        pending = list(capture.tasks)
        capture.disconnect()
        await asyncio.gather(*pending,return_exceptions=True)
        archive.replace_brain_replay.assert_not_awaited()

    async def test_offer_reaches_verified_playback_through_locally_persisted_receipt(self):
        from dataclasses import replace
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from pilotsuite.core.brain_reviewed_playback import playback
        from pilotsuite.core.context import ContextStore
        from pilotsuite.core.native_capture_catalog import ScopedCaptureArchive
        from pilotsuite.core.selections import SelectionStore
        from pilotsuite.core.zones import ZoneStore
        with TemporaryDirectory() as root:
            selections = SelectionStore(Path(root))
            await selections.initialize()
            zone = await ZoneStore(selections).save(dict(name='Example',area_ids=['area'],
                extra_entity_ids=[], enabled=True, profile='observe'))
            binding = replace(BINDING, zone_id=zone['zone_id'], zone_revision=zone['revision'])
            client = AsyncMock()
            now = datetime.now(UTC)
            client._reviewed_trace_snapshot.return_value = ('attested', now)
            client._reviewed_trace_candidates.return_value = ('a'*32,)
            store = ContextStore(selections)
            admitted = AsyncMock(return_value=True)
            sink = ScopedCaptureArchive(store,[binding],admitted)
            capture = NativeCapture(client,sink,[binding],settle=0,admitted=admitted)
            capture.offer(dict(entity_id=SENSOR,old_state=dict(entity_id=SENSOR,state='off'),
                    new_state=dict(entity_id=SENSOR,state='on',last_changed=now.isoformat(),
                                   context={'id':'a'*26})))
            await asyncio.gather(*capture.tasks)
            self.assertEqual(admitted.await_count, 2)
            scope, = (await store.brain_catalog())[0]['signals']
            result = await playback(store, scope, None)
            self.assertEqual(result['edges'][0]['kind'], 'trace_attested_branch')
            self.assertEqual(result['output_effect'], 'unconfirmed')
            self.assertNotIn('a'*26, repr(result))
            original = (await store.brain_replay_lookup(scope))[1]
            await store.replace_brain_replay(scope,original)
            self.assertEqual((await playback(store, scope, None))['edges'], [])

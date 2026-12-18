import unittest
from datetime import datetime

from pilotsuite.core.brain_live_signals import LiveSignals


class LiveSignalTest(unittest.IsolatedAsyncioTestCase):
    async def test_only_fresh_valid_pulses_reach_matching_scope(self):
        source = LiveSignals()
        selected = source.open({'binary_sensor.example': 'stable'})
        other = source.open({'binary_sensor.other': 'elsewhere'})
        now = datetime.now().astimezone()
        event = {'entity_id': 'binary_sensor.example', 'old_state': {'state': 'off'},
                 'new_state': {'state': 'on', 'last_changed': now.isoformat()}}
        source.publish(event, now.timestamp() + 6)
        self.assertFalse(selected.done())
        source.publish({**event, 'old_state': {'state': 'unknown'}}, now.timestamp())
        self.assertFalse(selected.done())
        source.publish(event, now.timestamp())
        self.assertEqual(await selected, ('binary_sensor.example', 'stable', now.timestamp()))
        self.assertFalse(other.done())
        source.disconnect()
        self.assertIsNone(await other)
        self.assertEqual(source.generation, 1)
        source.close(selected)
        source.close(other)
        self.assertFalse(source.listeners)

    async def test_only_recent_attested_selection_in_exact_zone_revision(self):
        stream = LiveSignals()
        base = dict(zone_id='one', zone_revision=3, area_id='a',
                     signal='binary_sensor.a', mode='recording', rule_revision='x',
                     timestamp='2026-01-01T10:00:00Z')
        binding = ('one',3,{'a'},{'binary_sensor.a'})
        stream.recorded(base, 100)
        older = stream.last_trace(binding,101)
        ticket = stream.open({'binary_sensor.a':'opaque'})
        stream.recorded(dict(base,timestamp='2026-01-01T10:00:01Z'),102)
        self.assertEqual(await ticket, ('trace_ready',))
        newest = stream.last_trace(binding,103)
        self.assertNotEqual(older,newest)
        self.assertIsNone(stream.last_trace(binding,103,newest))
        self.assertIsNone(stream.last_trace(('one',4,{'a'},{'binary_sensor.a'}),103))
        self.assertIsNone(stream.last_trace(binding,123))
        stream.disconnect()
        self.assertIsNone(stream.last_trace(binding,103))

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

from datetime import datetime, timedelta, timezone
import importlib
import unittest

from test_afterrun_review import package

m = importlib.import_module(package.__name__ + '.native_afterrun_recorder_inputs')


class RecorderInputTest(unittest.TestCase):
    def test_scoped_projection_keeps_unknown_guard_and_breaks_cases(self):
        cap = 'input_number.cap'
        binding = m.ReviewedRecorderScope(
            ('binary_sensor.zone', 'automation.rule', cap, 'action/0/choose/6/sequence/0'),
            'binary_sensor.presence', 'timer.afterrun', 'input_boolean.latch', 'timer.usage',
            ('input_boolean.override', 'input_boolean.hold'),
            (cap, 'input_number.base', 'input_number.step', 'input_number.extra'),
        )
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        now = start.timestamp()
        end = start + timedelta(minutes=30)
        rows = dict.fromkeys(binding.ids(), ())

        def row(entity, delta, state, duration=None, *, user=False, seed=False):
            return m.NativeRecorderRow(entity, now + delta, state, duration, user, seed)

        override, hold = binding.guard_entities
        rows[override] = (row(override, -5, 'off', seed=True),)
        rows[hold] = (row(hold, 10, 'off'), row(hold, 70, 'on'), row(hold, 85, 'off'))
        rows[binding.source] = (row(binding.source, -3, 'off', seed=True),
                                row(binding.source, 15, 'on'), row(binding.source, 50, 'off', user=True))
        rows[binding.timer] = (row(binding.timer, -3, 'idle', seed=True),
                               row(binding.timer, 51, 'active', 300))
        rows[cap] = (row(cap, 100, '11'),)
        result = m.recorder_inputs(binding, (start, end, rows), known_discontinuities=(now + 120,))
        self.assertEqual([(x.at - now, x.state) for x in result['guard']],
                         [(0, 'unknown'), (10, 'clear'), (70, 'blocked'), (85, 'clear')])
        self.assertEqual(result['timer'][-1].duration_seconds, 300)
        self.assertEqual(result['discontinuities'], (now + 50, now + 100, now + 120))
        self.assertIsNone(m.recorder_inputs(binding, (start, end, rows), known_discontinuities=None))
        self.assertIsNone(m.recorder_inputs(binding, (start, end, dict(rows, unscoped=())),
                                            known_discontinuities=()))

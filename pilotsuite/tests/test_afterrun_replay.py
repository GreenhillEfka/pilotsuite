from pathlib import Path
from runpy import run_path
import unittest

replay = run_path(str(Path(__file__).resolve().parents[2] /
                      'custom_components/pilotsuite_single_action/afterrun_replay.py'))['replay']
BOUND = ('zone', 'automation.demo', 'rev', 'input_number.demo', 'timer.demo')


def case(n=0, **extra):
    start = n * 1800
    return dict(dict(id=str(n), binding=BOUND, independent=True, complete=True,
                     clear_at_start=True, external_effect=False, start=start,
                     covered_until=start + 900, trace_duration=620, return_at=None), **extra)


class AfterrunReplayTests(unittest.TestCase):
    def compare(self, *rows, candidate=5, minimum=1):
        return replay(rows, binding=BOUND, baseline=10, candidate=candidate, minimum=minimum)

    def test_paired_coverage_and_dedup(self):
        result = self.compare(case(), case(), case(1, return_at=2200), minimum=3)
        self.assertEqual(result['counts'], {'shorter_empty_timer': 1, 'return_coverage_changed': 1})
        self.assertEqual(result['eligible'], 2)
        self.assertFalse(result['sufficient_coverage'])
        self.assertTrue(result['pairs'][1]['baseline_return_covered'])
        self.assertFalse(result['pairs'][1]['candidate_return_covered'])

    def test_uncertainty_propagates(self):
        result = self.compare(case(0, external_effect=True),
                              case(1, binding=BOUND[:-1] + ('timer.foreign',)),
                              case(2, covered_until=4200), case(3, return_at=5720))
        self.assertEqual(result['counts'], {'indeterminate': 4})

    def test_observed_bonus_carried_and_neutral(self):
        self.assertEqual(self.compare(case(), candidate=10)['counts'], {'unchanged': 1})
        self.assertEqual(self.compare(case(), candidate=11)['counts'], {'longer_empty_timer': 1})

    def test_validate_minutes(self):
        with self.assertRaises(ValueError):
            self.compare(case(), candidate=True)

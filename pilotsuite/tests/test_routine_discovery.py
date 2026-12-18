import unittest
from dataclasses import replace
from datetime import date

from pilotsuite.core.routine_discovery import Opportunity, RoutineScope, discover_routine


class DiscoveryTest(unittest.TestCase):
    def setUp(self):
        self.scope = RoutineScope('zone_a', 1, 'binary_sensor.entry', 'light.desk', 'a' * 64)
        self.rows = [Opportunity(self.scope, date(2026, 12, day), 'morning',
                                 'observed_no_action' if day == 5 else 'manual_on')
                     for day in (1, 2, 3, 4, 5, 6, 7)]

    def review(self, coverage='reviewed_uncovered'):
        return discover_routine(self.scope, self.rows, period='morning',
                                split_day=date(2026, 12, 6), native_coverage=coverage)

    def test_out_of_sample_pattern_yields_question_only(self):
        result = self.review()
        self.assertEqual(result['status'], 'reviewable')
        self.assertEqual(result['execution'], {'allowed': False, 'actions': []})
        self.assertEqual(result['cohorts']['later']['manual_on'], 2)

    def test_native_coverage_unknown_or_covered_does_not_suggest(self):
        self.assertEqual(self.review('unknown')['status'], 'unknown')
        self.assertEqual(self.review('covered')['status'], 'already_covered')
        self.rows[0] = replace(self.rows[0], status='native_action')
        self.assertEqual(self.review()['status'], 'already_covered')

    def test_same_day_is_not_independent_and_other_scope_ignored(self):
        self.rows.append(self.rows[0])
        self.rows.append(replace(self.rows[0], day=date(2026, 12, 8),
                                 scope=replace(self.scope, zone_revision=0)))
        self.assertEqual(self.review()['status'], 'insufficient_evidence')
        self.assertEqual(self.review()['cohorts']['earlier']['excluded'], 1)
        self.assertEqual(self.review()['cohorts']['later']['manual_on'], 2)

    def test_unknown_does_not_become_a_negative(self):
        self.rows[4] = replace(self.rows[4], status='unknown')
        result = self.review()
        self.assertEqual(result['status'], 'insufficient_evidence')
        self.assertEqual(result['cohorts']['earlier']['observed_no_action'], 0)

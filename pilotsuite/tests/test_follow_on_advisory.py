from dataclasses import replace
from datetime import UTC, datetime, timedelta
from unittest import TestCase

from pilotsuite.core.follow_on_advisory import Episode, Scope, follow_on_advisory


class TestFollowOnAdvisory(TestCase):
    def setUp(self):
        self.scope = Scope('sample_zone', 1, 'sample_rule', 'rule_rev')
        self.rows = []
        for i in range(6):
            departure = datetime(2026, 1, 1, tzinfo=UTC) + timedelta(days=i)
            off = departure + timedelta(minutes=10)
            self.rows.append(Episode(self.scope, str(i), departure, off, off, off,
                                     True, True, False))

    def status(self, rows=None, **extra):
        return follow_on_advisory(self.scope, self.rows if rows is None else rows,
                                  **({'current_seconds': 600, 'candidate_seconds': 300} | extra))

    def test_only_advisory_with_later_holdout(self):
        report = self.status()
        self.assertEqual(report['status'], 'review_candidate')
        self.assertFalse(report['executable'])
        self.assertEqual(report['holdout_count'], 2)
        self.assertEqual(report['holdout_dispatch_delta_seconds'], 300)

    def test_fail_closed_on_unconfirmed_overlap_and_unsafe_return(self):
        for mutation, status in (
            ({'scope': replace(self.scope, zone_revision=2)}, 'insufficient_evidence'),
            ({'exact_native_trace': False}, 'insufficient_evidence'),
            ({'independent_occupancy': False}, 'insufficient_evidence'),
            ({'protected_or_manual': True}, 'insufficient_evidence'),
            ({'trace_id': '0'}, 'insufficient_evidence'),
            ({'native_off': self.rows[-1].native_off + timedelta(seconds=1)}, 'baseline_unverified'),
            ({'first_return': self.rows[-1].departure + timedelta(minutes=6)}, 'return_observed'),
        ):
            with self.subTest(mutation=mutation):
                self.assertEqual(self.status(self.rows[:-1]+[replace(self.rows[-1], **mutation)])['status'], status)
        self.assertEqual(self.status(self.rows[::-1])['status'], 'baseline_unverified')
        self.assertEqual(self.status(self.rows[:5])['status'], 'invalid_basis')
        self.assertEqual(self.status(candidate_seconds=True)['status'], 'invalid_basis')

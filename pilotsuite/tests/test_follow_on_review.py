"""Reviewed typed inputs require a pin, an exact scope and independent occupancy."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from unittest import TestCase
from unittest.mock import patch

from pilotsuite.follow_on_review import SCHEMA, read_review
from pilotsuite.core.follow_on_advisory import Scope


class ReviewedFollowOnTests(TestCase):
    def test_scoped_review_and_missing_evidence(self):
        scope = Scope('sample_zone', 1, 'sample_automation', 'revision-1')
        base = datetime(2026, 1, 1, tzinfo=timezone.utc)
        rows = []
        for i in range(6):
            def at(s):
                return (base+timedelta(days=i,seconds=s)).strftime('%Y-%m-%dT%H:%M:%SZ')
            rows.append(dict(trace_id=f'run-{i}', departure=at(0), native_off=at(300),
                output_off=at(301), coverage_until=at(500), first_return=None,
                exact_native_trace=True, independent_occupancy=True, protected_or_manual=False))
        review = dict(scope=scope.__dict__, current_seconds=300, candidate_seconds=180, episodes=rows)

        def evaluate(s=scope, current=300, pin_mismatch=False):
            data = json.dumps(dict(schema=SCHEMA,reviews=[review])).encode()
            with patch('pilotsuite.follow_on_review._read_bytes', return_value=data):
                return read_review('/unused', '0'*64 if pin_mismatch else sha256(data).hexdigest(), s, current)
        self.assertEqual(evaluate()['status'], 'review_candidate')
        self.assertFalse(evaluate()['executable'])
        self.assertNotIn('episodes', evaluate())
        self.assertEqual(evaluate(current=301)['status'], 'scope_unreviewed')
        self.assertEqual(evaluate(pin_mismatch=True)['status'], 'invalid')
        self.assertEqual(evaluate(Scope('sample_zone', 2, 'sample_automation','revision-1'))['status'], 'scope_unreviewed')
        rows[-1]['independent_occupancy'] = False
        self.assertEqual(evaluate()['status'], 'insufficient_evidence')
        del rows[-1]['output_off']
        self.assertEqual(evaluate()['status'], 'invalid')
        with patch('pilotsuite.follow_on_review._read_bytes') as reader:
            self.assertEqual(read_review('/unused','',scope,300)['status'],'disabled')
            reader.assert_not_called()

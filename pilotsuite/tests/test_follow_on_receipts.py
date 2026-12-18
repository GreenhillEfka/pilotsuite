from dataclasses import replace
from datetime import UTC, datetime, timedelta
from unittest import TestCase

from pilotsuite.core.follow_on_advisory import Scope, follow_on_advisory
from pilotsuite.core.follow_on_receipts import Coverage, DeviceOff, NativeOff, compile_episode


class ReviewedReceiptTests(TestCase):
    def setUp(self):
        scope = Scope('sample_zone', 1, 'registry-key', 'rule-config')
        self.base = datetime(2026, 1, 1, tzinfo=UTC)
        self.args = dict(scope=scope, anchor='binary_sensor.anchor',
                         independent_signal='binary_sensor.witness', output='light.example',
                         current_seconds=300)

    def inputs(self, cohort=0):
        scope = self.args['scope']
        start = self.base + timedelta(days=cohort)
        return dict(native=NativeOff(scope, f'run-{cohort}', start, start + timedelta(seconds=300),
                                     'action/0', 'light.example', f'action-{cohort}'),
                    device=DeviceOff(scope, 'light.example', start + timedelta(seconds=301), f'action-{cohort}', True),
                    coverage=Coverage(scope, start, start+timedelta(seconds=400),
                                      'binary_sensor.witness', True, True, False))

    def test_exact_context_and_coverage_enable_review(self):
        rows = [compile_episode(**self.args, **self.inputs(i)) for i in range(6)]
        result = follow_on_advisory(self.args['scope'], rows, current_seconds=300, candidate_seconds=180)
        self.assertEqual(result['status'], 'review_candidate')
        self.assertEqual(result['holdout_dispatch_delta_seconds'], 120)
        self.assertFalse(result['executable'])

    def test_temporal_proximity_cannot_replace_matching_context(self):
        values = self.inputs()
        values['device'] = replace(values['device'], parent_action_context='wrong')
        self.assertIsNone(compile_episode(**self.args, **values))

    def test_duplicate_witness_stale_revision_gap_return_and_manual_fail_closed(self):
        for changed in ({'signal':'binary_sensor.anchor'}, {'uninterrupted':False},
                        {'manual_or_protected':True}, {'first_return':self.base+timedelta(seconds=150)},
                        {'scope':replace(self.args['scope'], zone_revision=2)}):
            with self.subTest(changed=changed):
                values = self.inputs()
                values['coverage'] = replace(values['coverage'], **changed)
                self.assertIsNone(compile_episode(**self.args, **values))

    def test_scoped_pinned_receipts_enter_product_reader(self):
        from dataclasses import asdict
        from hashlib import sha256
        import json
        from tempfile import TemporaryDirectory
        from pathlib import Path
        from pilotsuite.follow_on_review import FILE, RECEIPT_SCHEMA, read_review

        episodes = []
        for i in range(6):
            row = {tag: asdict(value) for tag, value in self.inputs(i).items()}
            for value in row.values():
                del value['scope']
            episodes.append(row)
        review = dict(self.args, episodes=episodes, candidate_seconds=180)
        for break_link in (False, True):
            if break_link:
                episodes[-1]['device']['parent_action_context'] = 'other-run'
            payload = json.dumps(dict(schema=RECEIPT_SCHEMA, reviews=[review]),
                default=lambda d: d.strftime('%Y-%m-%dT%H:%M:%SZ') if isinstance(d, datetime) else asdict(d)).encode()
            with TemporaryDirectory() as root:
                (Path(root)/FILE).write_bytes(payload)
                authority = ('binary_sensor.anchor', 'light.example', {'binary_sensor.witness'})
                result = read_review(root, sha256(payload).hexdigest(), self.args['scope'], 300, authority)
                excluded = (authority[0], authority[1], frozenset())
                self.assertEqual(read_review(root, sha256(payload).hexdigest(),
                    self.args['scope'], 300, excluded)['status'], 'binding_unverified')
                self.assertEqual(result['status'], 'insufficient_evidence' if break_link else 'review_candidate')
                if not break_link:
                    self.assertEqual(result['source'], 'operator_reviewed_receipts')

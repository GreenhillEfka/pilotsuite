"""Calibrate the PS-020 receipt checker; these are not product observations."""
import json
from pathlib import Path
import subprocess
import sys
import unittest


ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / 'pilotsuite/tests/fixtures/ps020_zone_binding.json'
CHECKER = ROOT / 'scripts/check_ps020_zone_binding.py'


class PS020ReceiptCheckerTests(unittest.TestCase):
    def setUp(self):
        self.fixture = json.loads(FIXTURE.read_text(encoding='utf-8'))
        self.receipt = {
            case: [self.fixture['expected_observations'][step['expected']] for step in steps]
            for case, steps in self.fixture['cases'].items()
        }
        # Materialize independent rows even when cases share the same expected observation.
        self.receipt = json.loads(json.dumps(self.receipt))

    def run_checker(self):
        return subprocess.run([sys.executable, str(CHECKER)], input=json.dumps(self.receipt),
                              text=True, capture_output=True, check=False)

    def test_matching_calibration_receipt_is_accepted(self):
        result = self.run_checker()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn('6 Fälle, 11 Einlesevorgänge', result.stdout)

    def test_open_candidate_must_be_visible_and_never_persisted_or_sent(self):
        mutants = {'shown_candidates': [], 'stored_candidates': ['area'],
                   'candidate_store_write_attempts': ['area'], 'ha_write_attempts': ['registry/update']}
        for case in ('replacement_same_name', 'missing_source', 'conflicting_assignments'):
            row = self.receipt[case][-1]
            for field, bad_value in mutants.items():
                with self.subTest(case=case, field=field):
                    original = row[field]
                    row[field] = bad_value
                    result = self.run_checker()
                    row[field] = original
                    self.assertEqual(1, result.returncode, result.stderr)
                    self.assertIn(f'{case}[{len(self.receipt[case])}].{field}', result.stderr)

    def test_replacement_cannot_inherit_grant(self):
        self.receipt['replacement_same_name'][-1]['allowed'] = ['new']
        result = self.run_checker()
        self.assertEqual(1, result.returncode, result.stderr)
        self.assertIn('replacement_same_name[2].allowed', result.stderr)

    def test_replay_must_not_hide_duplicates_or_omit_second_step(self):
        steps = self.receipt['identical_replay']
        steps[1]['active_bindings'] *= 2
        result = self.run_checker()
        self.assertEqual(1, result.returncode, result.stderr)
        self.assertIn('identical_replay[2].active_bindings', result.stderr)
        steps.pop()
        result = self.run_checker()
        self.assertEqual(1, result.returncode, result.stderr)
        self.assertIn('identical_replay: erwartet 2', result.stderr)

    def test_missing_write_instrumentation_is_not_zero_writes(self):
        del self.receipt['missing_source'][-1]['ha_write_attempts']
        result = self.run_checker()
        self.assertEqual(1, result.returncode, result.stderr)
        self.assertIn('missing_source[2].ha_write_attempts', result.stderr)

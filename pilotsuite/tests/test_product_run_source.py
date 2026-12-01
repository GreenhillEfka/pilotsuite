"""Synthetic, standalone catalog tests; no HA, Atlas, app, or existing data."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from typing import Any
import unittest


class ProductRunSourceTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        # macOS temp roots can legitimately be reached through /var -> /private/var.
        self.root = Path(folder.name).resolve()
        self.path = self.root / 'product-runs.json'
        self.fixture_run = {
            'run_id': '0001', 'source': 'synthetic_local', 'revision': 'Rev-01',
            'zone_id': 'hz_0123456789abcdef0123456789abcdef',
            'automation': {'entity_id': 'automation.test_presence', 'platform': 'automation',
                           'unique_id': 'auto-01'},
            'evidence': [
                {'ref': 'E-01', 'kind': 'sensor', 'at': '2026-11-20T08:00:00Z'},
                {'ref': 'E-02', 'kind': 'trace', 'at': '2026-11-20T08:00:01Z'},
                {'ref': 'E-03', 'kind': 'device_report', 'at': '2026-11-20T08:00:02Z'},
            ],
        }

    def write(self, *runs):
        return self.write_bytes(json.dumps({'schema': 'pilotsuite-product-runs-v1', 'runs': list(runs)}).encode())

    def write_bytes(self, raw):
        self.path.write_bytes(raw)
        return sha256(raw).hexdigest()

    def test_exact_pinned_catalog_preserves_identifiers(self):
        from pilotsuite.core.product_run_source import read_catalog

        gap = dict(self.fixture_run, run_id='0002', evidence=[])
        pin = self.write(self.fixture_run, gap)
        before = self.path.read_bytes()
        self.assertEqual(read_catalog(self.root, pin), {'status': 'verified', 'runs': [self.fixture_run, gap]})
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.root.iterdir()), [self.path])

    def test_exact_selection_never_uses_shared_time_or_a_different_revision(self):
        from pilotsuite.core.product_run_source import select_run

        alternate = dict(self.fixture_run, revision='1')
        original = dict(self.fixture_run, revision='01')
        pin = self.write(original, alternate)
        selection = {'run_id': '0001', 'source': 'synthetic_local', 'revision': '01'}
        self.assertEqual(select_run(self.root, pin, **selection), original)
        self.assertEqual(select_run(self.root, pin, **dict(selection, revision='1')), alternate)
        changes: tuple[dict[str, Any], ...] = ({'revision': 1}, {'revision': True}, {'revision': '001'},
                                              {'run_id': '0002'}, {'source': 'private_history'})
        for changed in changes:
            with self.subTest(changed=changed):
                self.assertIsNone(select_run(self.root, pin, **(selection | changed)))

    def test_re_pinned_catalog_rejects_non_string_revisions(self):
        from pilotsuite.core.product_run_source import read_catalog

        for revision in (1, True, 1.0, None, [], {}, '', ' Rev-01'):
            with self.subTest(revision=revision):
                pin = self.write(self.fixture_run, dict(self.fixture_run, run_id='0002', revision=revision))
                self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})

    def test_re_pinned_catalog_with_invalid_provenance_or_evidence_is_withheld(self):
        from pilotsuite.core.product_run_source import read_catalog

        first = self.fixture_run['evidence'][0]
        for changed in ({'source': 'private_history'}, {'raw_trace': 'private'}, {'zone_id': ''},
                        {'automation': {}}, {'automation': dict(self.fixture_run['automation'],
                         entity_id='sensor.outside')}, {'evidence': [dict(first, at='2026-02-31T08:00:00Z')]},
                        {'evidence': [dict(first, at='2026-11-20T08:00:00+00:00')]},
                        {'evidence': [dict(first, raw='private')]}, {'evidence': [dict(first, kind='private')]},
                        {'evidence': [first, first]}):
            with self.subTest(changed=changed):
                pin = self.write(self.fixture_run, dict(self.fixture_run, run_id='0002', **changed))
                self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})

    def test_duplicate_tuple_or_json_keys_reject_whole_catalog(self):
        from pilotsuite.core.product_run_source import read_catalog

        pin = self.write(self.fixture_run, self.fixture_run)
        self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})
        raw = b'{"schema":"private","schema":"pilotsuite-product-runs-v1","runs":[]}'
        pin = self.write_bytes(raw)
        self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})

    def test_verified_empty_is_distinct_from_unavailable(self):
        from pilotsuite.core.product_run_source import read_catalog

        pin = self.write()
        self.assertEqual(read_catalog(self.root, pin), {'status': 'verified', 'runs': []})

    def test_repeat_reads_revoke_on_loss_and_same_revision_replacement(self):
        from pilotsuite.core.product_run_source import read_catalog, select_run

        pin = self.write(self.fixture_run)
        raw = self.path.read_bytes()
        selection = {key: self.fixture_run[key] for key in ('run_id', 'source', 'revision')}
        first = select_run(self.root, pin, **selection)
        self.assertEqual(first, self.fixture_run)
        assert first is not None
        first['evidence'].clear()
        self.assertEqual(select_run(self.root, pin, **selection), self.fixture_run)
        self.path.unlink()
        self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})
        self.assertIsNone(select_run(self.root, pin, **selection))
        replacement = dict(self.fixture_run, evidence=[])
        new_pin = self.write(replacement)
        self.assertNotEqual(new_pin, pin)
        self.assertIsNone(select_run(self.root, pin, **selection))
        self.assertEqual(select_run(self.root, new_pin, **selection), replacement)
        self.write_bytes(raw)
        self.assertEqual(select_run(self.root, pin, **selection), self.fixture_run)

    def test_validly_pinned_internal_and_external_symlinks_are_rejected(self):
        from pilotsuite.core.product_run_source import read_catalog

        pin = self.write(self.fixture_run)
        original_dir = self.root / 'original'
        original_dir.mkdir()
        original = self.path.rename(original_dir / self.path.name)
        self.path.symlink_to(original)
        self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})
        alias = self.root / 'alias'
        alias.symlink_to(original_dir, target_is_directory=True)
        self.assertEqual(read_catalog(alias, pin), {'status': 'unavailable', 'runs': []})
        child = original_dir / 'child'
        child.mkdir()
        original.rename(child / original.name)
        self.assertEqual(read_catalog(alias / 'child', pin), {'status': 'unavailable', 'runs': []})

    def test_hardlinked_catalog_is_rejected(self):
        from pilotsuite.core.product_run_source import read_catalog

        pin = self.write(self.fixture_run)
        os.link(self.path, self.root / 'private.json')
        self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})

    def test_fifo_returns_without_waiting_for_a_writer(self):
        os.mkfifo(self.path)
        result = subprocess.run(
            [sys.executable, '-c',
             'from pathlib import Path; import sys; '
             'from pilotsuite.core.product_run_source import read_catalog; '
             'print(read_catalog(Path(sys.argv[1]), "0" * 64))', str(self.root)],
            cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, timeout=3, check=True,
        )
        self.assertEqual(result.stdout.strip(), "{'status': 'unavailable', 'runs': []}")

    def test_validly_pinned_oversize_file_is_rejected(self):
        from pilotsuite.core.product_run_source import read_catalog

        self.write(self.fixture_run)
        pin = self.write_bytes(self.path.read_bytes() + b' ' * 1024 * 1024)
        self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})

    def test_invalid_or_missing_pin_never_grants_reads(self):
        from pilotsuite.core.product_run_source import read_catalog

        valid = self.write(self.fixture_run)
        invalid: tuple[Any, ...] = ('', None, True, 123, valid.upper(), valid + '\n', '0' * 64)
        for pin in invalid:
            with self.subTest(pin=pin):
                self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})

    def test_sensor_only_run_does_not_inherit_same_time_trace_or_recorder_claims(self):
        from pilotsuite.core.product_run_source import read_catalog, select_run

        observation = self.fixture_run['evidence'][0]
        gap = dict(self.fixture_run, run_id='0002', evidence=[observation])
        pin = self.write(self.fixture_run, gap)
        self.assertEqual(select_run(self.root, pin, run_id='0002', source='synthetic_local',
                                    revision='Rev-01'), gap)
        for run in (dict(gap, source='native_recorder'),
                    dict(gap, evidence=[dict(observation, kind='recorder_timestamp_match')]),
                    dict(gap, historical_binding='claimed_from_current_registry')):
            pin = self.write(self.fixture_run, run)
            self.assertEqual(read_catalog(self.root, pin), {'status': 'unavailable', 'runs': []})

"""Reader tests use only fabricated operator-reviewed records in temporary storage."""
from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from pilotsuite.core.reviewed_product_runs import read_reviewed_runs


SCHEMA = 'pilotsuite-reviewed-product-runs-v1'
WHEN = '2026-11-29T08:00:00Z'


class ReviewedProductRunsTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()  # /var can be an alias on macOS.
        self.path = self.root / 'reviewed-product-runs.json'
        self.run_record = {
            'run_id': 'run-fake-01', 'source': 'reviewed-demo', 'revision': '001',
            'zone_id': 'hz_0123456789abcdef0123456789abcdef', 'zone_revision': 7,
            'automation': {'entity_id': 'automation.example', 'platform': 'automation',
                           'unique_id': 'auto-fake-01'},
            'observed_at': WHEN, 'answer': 'Fake reviewed note; device effect not observed.',
            'evidence': [{'ref': 'trace-fake-01', 'observed_at': WHEN, 'text': 'Fake trace note.'}],
            'attestation': {'kind': 'exact_trace_review', 'review_id': 'review-fake-01',
                            'instance_id': 'instance-fake-01', 'trace_run_id': 'trace-run-fake-01',
                            'automation_revision': 'cfg-fake-01', 'trace_ref': 'trace-fake-01'},
        }

    def write_bytes(self, raw):
        self.path.write_bytes(raw)
        return sha256(raw).hexdigest()

    def write(self, *runs):
        return self.write_bytes(json.dumps({'schema': SCHEMA, 'runs': runs}).encode())

    def check_status(self, pin, status, root=None):
        self.assertEqual(read_reviewed_runs(self.root if root is None else root, pin),
                         {'status': status, 'runs': []})

    def test_exact_pinned_writer_records_return_no_mutation_or_normalization(self):
        original = self.run_record
        alternate = dict(original, revision='1', zone_revision=0, evidence=[])
        pin = self.write(original, alternate)
        raw = self.path.read_bytes()
        result = read_reviewed_runs(self.root, pin)
        self.assertEqual(result, {'status': 'verified', 'runs': [original, alternate]})
        result['runs'][0]['evidence'].clear()
        self.assertEqual(read_reviewed_runs(self.root, pin)['runs'], [original, alternate])
        self.assertEqual(self.path.read_bytes(), raw)
        self.assertEqual(list(self.root.iterdir()), [self.path])

    def test_disabled_and_bad_pin_never_open_any_file(self):
        pin = self.write(self.run_record)
        with patch('os.open', side_effect=AssertionError('unexpected open')):
            for null in (None, ''):
                self.check_status(null, 'disabled')
            for bad in (False, 1, [], pin.upper(), pin + '\n'):
                self.check_status(bad, 'invalid')

    def test_empty_is_verified_and_other_filenames_never_work(self):
        pin = self.write()
        self.check_status(pin, 'verified')
        raw = self.path.read_bytes()
        self.path.unlink()
        for name in ('product-runs.json', 'ha-lab-inventory.json'):
            (self.root / name).write_bytes(raw)
        self.check_status(pin, 'unavailable')

    def test_fresh_read_rejects_replaced_bytes_under_same_selection(self):
        pin = self.write(self.run_record)
        raw = self.path.read_bytes()
        self.assertEqual(read_reviewed_runs(self.root, pin)['runs'], [self.run_record])
        self.path.unlink()
        self.check_status(pin, 'unavailable')
        replacement = dict(self.run_record, answer='Fake redacted note; device effect not observed.')
        new_pin = self.write(replacement)
        self.assertEqual(self.path.stat().st_size, len(raw))
        self.check_status(pin, 'invalid')
        self.assertEqual(read_reviewed_runs(self.root, new_pin)['runs'], [replacement])
        self.write_bytes(raw)
        self.assertEqual(read_reviewed_runs(self.root, pin)['runs'], [self.run_record])

    def test_writer_replacement_during_read_cannot_return_old_verified_bytes(self):
        pin = self.write(self.run_record)
        staged = self.root / 'staged.json'
        staged.write_bytes(b'{}')
        real_fstat = os.fstat
        calls = 0

        def replace_after_descriptor_check(fd):
            nonlocal calls
            meta = real_fstat(fd)
            if meta.st_ino == original_inode:
                calls += 1
                if calls == 2:
                    staged.replace(self.path)
            return meta

        original_inode = self.path.stat().st_ino
        with patch('os.fstat', side_effect=replace_after_descriptor_check):
            self.check_status(pin, 'invalid')
        self.assertEqual(self.path.read_bytes(), b'{}')

    def test_re_pinned_record_with_invalid_selector_or_scope_withholds_all_runs(self):
        base = self.run_record
        for change in (
            {'run_id': 1}, {'revision': 1}, {'revision': True}, {'revision': ' 001'},
            {'source': 'synthetic_local'}, {'source': 'live'}, {'source': 'native_recorder'},
            {'source': 'reviewed-'}, {'zone_revision': True}, {'zone_revision': -1},
            {'zone_revision': 1.0}, {'zone_revision': 2**53}, {'zone_id': ''},
            {'automation': dict(base['automation'], entity_id='sensor.example')},
            {'automation': dict(base['automation'], platform='')},
            {'automation': dict(base['automation'], unique_id=1.0)},
        ):
            with self.subTest(change=change):
                self.check_status(self.write(base, dict(base, **({'run_id': 'run-other'} | change))), 'invalid')
        self.check_status(self.write(base, dict(base, zone_revision=8)), 'invalid')  # duplicate selector

    def test_re_pinned_recorder_only_or_unbound_trace_never_qualifies(self):
        base = self.run_record
        attestation = base['attestation']
        missing = dict(base)
        missing.pop('attestation')
        for record in (
            missing,
            dict(base, attestation=dict(attestation, kind='recorder_only')),
            dict(base, attestation=dict(attestation, trace_run_id='')),
            dict(base, attestation=dict(attestation, automation_revision='')),
            dict(base, attestation=dict(attestation, instance_id='')),
            dict(base, attestation=dict(attestation, trace_ref='different-ref')),
            dict(base, attestation=dict(attestation, raw_trace={'private': True})),
        ):
            with self.subTest(record=record):
                self.check_status(self.write(record), 'invalid')

    def test_re_pinned_invalid_evidence_is_never_partially_returned(self):
        base = self.run_record
        evidence = base['evidence'][0]
        for change in (
            {'answer': ''}, {'answer': '\ud800'}, {'observed_at': '2026-02-31T08:00:00Z'},
            {'observed_at': '2026-11-29T08:00:00+00:00'}, {'raw_history': {}},
            {'evidence': [evidence, evidence]}, {'evidence': [dict(evidence, text='\x00')]},
            {'evidence': [dict(evidence, observed_at='2026-11-29T24:00:00Z')]},
            {'evidence': [dict(evidence, kind='private')]},
        ):
            with self.subTest(change=change):
                self.check_status(self.write(base, dict(base, run_id='run-other', **change)), 'invalid')

    def test_re_pinned_malformed_or_ambiguous_json_is_invalid(self):
        full = json.dumps(self.run_record).encode()
        for raw in (
            b'\xff', b'[]', b'{' + b'"schema":"' + SCHEMA.encode() + b'","runs":NaN}',
            b'{"schema":"private","schema":"' + SCHEMA.encode() + b'","runs":[]}',
            b'{"schema":"' + SCHEMA.encode() + b'","runs":[{"run_id":"duplicate",' + full[1:] + b']}',
            b'[' * 4000 + b']' * 4000,
        ):
            with self.subTest(raw=raw[:90]):
                self.check_status(self.write_bytes(raw), 'invalid')

    def test_re_pinned_oversize_file_or_catalog_is_invalid(self):
        self.write()
        self.check_status(self.write_bytes(self.path.read_bytes() + b' ' * 1024**2), 'invalid')
        self.check_status(self.write(*(dict(self.run_record, run_id=f'r-{n}') for n in range(257))), 'invalid')
        too_many = deepcopy(self.run_record)
        too_many['evidence'] += [dict(too_many['evidence'][0], ref=f'e-{n}') for n in range(32)]
        self.check_status(self.write(too_many), 'invalid')

    def test_symlinks_hardlinks_and_parent_traversal_are_rejected(self):
        pin = self.write(self.run_record)
        original_dir = self.root / 'original'
        original_dir.mkdir()
        original = self.path.rename(original_dir / self.path.name)
        self.path.symlink_to(original)
        self.check_status(pin, 'invalid')
        self.path.unlink()
        os.link(original, self.path)
        self.check_status(pin, 'invalid')
        self.path.unlink()
        alias = self.root / 'alias'
        alias.symlink_to(original_dir, target_is_directory=True)
        self.check_status(pin, 'invalid', alias)
        self.check_status(pin, 'invalid', original_dir / '..' / 'original')

    def test_fifo_returns_without_waiting_for_a_writer(self):
        os.mkfifo(self.path)
        result = subprocess.run(
            [sys.executable, '-c',
             'import sys; from pilotsuite.core.reviewed_product_runs import read_reviewed_runs; '
             'print(read_reviewed_runs(sys.argv[1], "0" * 64))', str(self.root)],
            cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, timeout=3, check=True,
        )
        self.assertEqual(result.stdout.strip(), "{'status': 'invalid', 'runs': []}")

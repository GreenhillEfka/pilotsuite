"""Snapshot admission and the absence/attestation distinction below HTTP."""
from dataclasses import FrozenInstanceError
from hashlib import sha256
import json
from pathlib import Path
from unittest import TestCase

from pilotsuite.core.incident_evidence import Snapshot, diagnose, visible_events
from pilotsuite.incident_api import PIN


class ManifestTest(TestCase):
    def setUp(self):
        self.data = (Path(__file__).resolve().parents[1] / 'pilotsuite' / 'incident_demo.json').read_bytes()
        self.manifest = json.loads(self.data)

    def load_changed(self):
        changed = json.dumps(self.manifest, ensure_ascii=False).encode('utf-8')
        return Snapshot.load(changed, sha256(changed).hexdigest())

    def test_pinned_bytes_and_loaded_events_are_immutable(self):
        snapshot = Snapshot.load(self.data, PIN)
        with self.assertRaisesRegex(ValueError, 'pinned'):
            Snapshot.load(self.data + b'\n', PIN)
        first = snapshot.windows[0].incident.events[0]
        with self.assertRaises(FrozenInstanceError):
            setattr(first, 'at', '2026-11-21T10:00:00Z')

    def test_push_non_call_cannot_use_incomplete_run_source(self):
        water = self.manifest['incidents'][0]['events']
        skipped, called = (next(row for row in water if row['kind'] == key)
                           for key in ('push_not_called', 'push_called'))
        skipped['source'] = called['source']
        with self.assertRaisesRegex(ValueError, 'cannot attest this event type'):
            self.load_changed()

    def test_revisioned_complete_source_without_branch_attestation_cannot_prove_non_call(self):
        skipped = next(row for row in self.manifest['incidents'][0]['events'] if row['kind'] == 'push_not_called')
        source = next(row for row in self.manifest['sources'] if row['id'] == skipped['source'])
        source['label'] = 'Synthetische Ereignisquelle'
        source.pop('branch_attestation', None)
        with self.assertRaisesRegex(ValueError, 'branch attestation'):
            self.load_changed()

    def test_partial_wrong_or_unbound_proof_cannot_be_admitted(self):
        source = next(row for row in self.manifest['sources'] if row['kind'] == 'complete_branch')
        original = source['branch_attestation']
        for field, invalid in (
            ('run', None), ('branch', ''), ('incident', 'f' * 32), ('event', 'e' * 32),
            ('expected_call', 'notify.email'), ('expected_step', None),
            ('coverage', 'partial'), ('outcome', 'called'),
            ('start', '2026-11-20T09:59:59Z'), ('end', '2026-11-20T10:00:04Z'),
        ):
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, 'branch attestation|opaque IDs'):
                source['branch_attestation'] = {**original, field: invalid}
                self.load_changed()

    def test_same_run_branch_and_step_cannot_have_both_outcomes(self):
        proofs = [row['branch_attestation'] for row in self.manifest['sources'] if 'branch_attestation' in row]
        skipped, called = proofs
        called.update({key: skipped[key] for key in ('run', 'branch', 'expected_step')})
        with self.assertRaisesRegex(ValueError, 'conflicting attestation'):
            self.load_changed()

    def test_plain_device_readback_cannot_supply_a_cause(self):
        water = self.manifest['incidents'][0]['events']
        sensor = next(row for row in water if row['kind'] == 'sensor_wet')
        device = next(row for row in water if row['kind'] == 'device_off')
        device['cause'] = sensor['id']
        with self.assertRaisesRegex(ValueError, 'Unattested causal edge'):
            self.load_changed()

    def test_source_revision_cannot_be_reused_across_instances(self):
        water, contrast = self.manifest['incidents']
        contrast['instance'] = 'a' * 32
        contrast['events'][0]['source'] = water['events'][0]['source']
        with self.assertRaisesRegex(ValueError, 'crosses tenant or instance'):
            self.load_changed()

    def test_rule_trace_requires_a_rule_revision(self):
        next(row for row in self.manifest['sources'] if row['kind'] == 'run')['rule_revision'] = None
        with self.assertRaisesRegex(ValueError, 'opaque IDs'):
            self.load_changed()

    def test_changing_only_the_attestation_removes_the_causal_link(self):
        supported = visible_events(Snapshot.load(self.data, PIN).windows[0])
        self.assertEqual(len(diagnose(supported)[0]), 1)
        delinked = next(row for row in self.manifest['incidents'][0]['events'] if row['cause'] is not None)
        delinked['cause'] = None
        replay = visible_events(self.load_changed().windows[0])
        self.assertEqual([(e.id, e.at, e.kind, e.source) for e in replay],
                         [(e.id, e.at, e.kind, e.source) for e in supported])
        edges, gaps = diagnose(replay)
        self.assertEqual(edges, ())
        self.assertEqual([gap.kind for gap in gaps], ['cause_unknown', 'push_delivery_unknown'])

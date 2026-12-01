from copy import deepcopy
from hashlib import sha256
import sqlite3
import unittest

from test_evidence_bundle import PAYLOAD, SCOPE, reference
from pilotsuite.core.evidence_bundle import EvidenceInvalid
from pilotsuite.core.evidence_store import EvidenceStore, SourceFacts


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.store = EvidenceStore(self.db)
        self.store.initialize()
        self.allowed = True
        self.first = reference()
        self.second = dict(reference("opaque-r2"), known_at="2026-01-02T11:00:00Z")
        self.store.append(self.first, PAYLOAD)
        self.store.append(self.second, PAYLOAD)

    def authorized(self, ref):
        return self.allowed and ref["access"]["policy_ref"] == "policy1"

    def read(self, ref, **kwargs):
        return self.store.read_revision(ref, request_scope=SCOPE, authorize=self.authorized, **kwargs)

    def test_exact_old_revision_retains_original_envelope_and_bytes(self):
        self.assertEqual(self.read(self.first), (self.first, PAYLOAD))
        self.assertEqual(self.read(self.second), (self.second, PAYLOAD))
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.append(dict(self.first, known_at="2026-01-03T11:00:00Z"), PAYLOAD)
        self.assertEqual(self.read(self.first), (self.first, PAYLOAD))

    def test_missing_and_damaged_old_revision_never_fall_forward(self):
        self.assertIsNone(self.read(dict(self.first, revision=99)))
        self.db.execute("UPDATE evidence_revisions SET payload=? WHERE envelope LIKE ?",
                        (b'{"note":"synthetic"}', '%"revision":1,%'))
        self.assertIsNone(self.read(self.first))
        self.assertEqual(self.read(self.second), (self.second, PAYLOAD))

    def test_denied_invalid_or_foreign_never_dispatch(self):
        statements = []
        self.db.set_trace_callback(statements.append)
        self.allowed = False
        self.assertIsNone(self.read(self.first))
        self.allowed = True
        self.assertIsNone(self.read(dict(self.first, schema_version=999)))
        self.assertIsNone(self.read(dict(self.first, scope=dict(SCOPE, knowledge_area_id="other"))))
        self.assertEqual(statements, [])

    def test_forged_self_consistent_hash_or_policy_cannot_replace_metadata(self):
        other_payload = b"self-consistent but not authoritative"
        forged = deepcopy(self.first)
        forged["hash"]["digest"] = sha256(other_payload).hexdigest()
        self.assertIsNone(self.read(forged))
        self.assertIsNone(self.read(dict(self.first, known_at="2026-01-03T11:00:00Z")))
        with self.assertRaisesRegex(EvidenceInvalid, "hash_mismatch"):
            self.store.append(dict(self.first, revision=77), other_payload)

    def test_archive_detail_and_bitemporal_answer_are_different(self):
        item = dict(self.first, revision=3, valid_to="2026-01-02T00:00:00Z")
        self.store.append(item, PAYLOAD)
        self.assertEqual(self.read(item), (item, PAYLOAD))
        cutoffs = {"effective_at": "2026-01-01T01:00:00+01:00", "as_known_at": item["known_at"]}
        self.assertEqual(self.read(item, **cutoffs), (item, PAYLOAD))
        self.assertIsNone(self.read(self.second, **cutoffs))
        self.assertIsNone(self.read(item, **dict(cutoffs, effective_at=item["valid_to"])))
        self.assertIsNone(self.read(item, effective_at=cutoffs["effective_at"]))

    def test_line_bounds_require_authoritative_source_extent(self):
        loc = {"document_id": "notes", "line_start": 2, "line_end": 6}
        item = dict(self.first, locator=loc, coverage={"locator": loc, "status": "complete"})
        for facts in (SourceFacts(), SourceFacts(line_count=5)):
            with self.assertRaisesRegex(EvidenceInvalid, "invalid_locator"):
                self.store.append(item, PAYLOAD, facts=facts)
        self.store.append(item, PAYLOAD, facts=SourceFacts(line_count=6))
        self.assertEqual(self.read(item), (item, PAYLOAD))

    def test_event_time_not_observed_time_controls_authorized_window(self):
        scope = {"project_id": "lab", "instance_id": "local", "zone_id": "zone", "binding_id": "stable.sensor"}
        loc = {"binding_id": "stable.sensor", "event_id": "event1"}
        item = dict(self.first, source_kind="recorder", source_id="recorder", scope=scope,
                    locator=loc, coverage={"status": "complete", "locator": loc})
        self.store.append(item, PAYLOAD, facts=SourceFacts(event_at="2026-01-01T09:00:00Z"))
        def read(start, end):
            return self.store.read_revision(item, request_scope=scope, authorize=self.authorized,
                                            recorder_window={"start": start, "end": end})
        self.assertEqual(read("2026-01-01T09:00:00Z", "2026-01-01T09:01:00Z"), (item, PAYLOAD))
        self.assertIsNone(read("2026-01-01T08:00:00Z", "2026-01-01T09:00:00Z"))

    def test_bundle_preflights_all_references_before_any_lookup(self):
        statements = []
        self.db.set_trace_callback(statements.append)
        def read(items):
            return self.store.read_bundle(items, request_scopes=[SCOPE], authorize=self.authorized)
        self.assertIsNone(read([]))
        self.assertIsNone(read([self.first, dict(self.second, schema_version=2)]))
        self.assertEqual(statements, [])
        self.assertEqual(read([self.first, self.second]), ((self.first, PAYLOAD), (self.second, PAYLOAD)))

    def test_revocation_during_lookup_withholds_result(self):
        self.db.set_trace_callback(lambda _: setattr(self, "allowed", False))
        self.assertIsNone(self.read(self.first))

    def test_recorder_projection_outside_authorized_window_never_dispatches(self):
        scope = {"project_id": "lab", "instance_id": "local", "zone_id": "zone", "binding_id": "stable"}
        window = {"start": "2026-01-01T09:00:00Z", "end": "2026-01-01T10:00:00Z"}
        loc = {"binding_id": "stable", "window": window, "projection": "transition"}
        item = dict(self.first, source_kind="recorder", scope=scope, locator=loc,
                    coverage={"status": "complete", "locator": loc, "covered": [window]})
        self.store.append(item, PAYLOAD)
        statements = []
        self.db.set_trace_callback(statements.append)
        self.assertIsNone(self.store.read_revision(item, request_scope=scope, authorize=self.authorized,
                                                 recorder_window=dict(window, end="2026-01-01T09:30:00Z")))
        self.assertEqual(statements, [])
        self.assertEqual(self.store.read_revision(item, request_scope=scope, authorize=self.authorized,
                                                  recorder_window=window), (item, PAYLOAD))

    def test_external_origin_has_no_local_dispatch_path(self):
        item = deepcopy(self.first)
        item["provenance"]["kind"] = "external"
        statements = []
        self.db.set_trace_callback(statements.append)
        self.assertIsNone(self.read(item))
        with self.assertRaisesRegex(EvidenceInvalid, "unsupported_origin"):
            self.store.append(item, PAYLOAD)
        self.assertEqual(statements, [])

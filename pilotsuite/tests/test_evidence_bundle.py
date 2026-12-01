from copy import deepcopy
from hashlib import sha256
import unittest

from pilotsuite.core.evidence_bundle import EvidenceInvalid, validate_reference


PAYLOAD = b'{ "note": "synthetic" }\n'
SCOPE = {"project_id": "lab", "instance_id": "local", "knowledge_area_id": "notebook"}


def reference(revision: int | str = 1):
    return {
        "schema_version": 1, "source_kind": "knowledge", "source_id": "notes",
        "revision": revision, "locator": {"document_id": "notes", "passage_id": "p1"},
        "scope": SCOPE.copy(), "access": {"policy_ref": "policy1", "operation": "detail_read"},
        "provenance": {"kind": "synthetic", "instance_id": "local", "reader": "lab-store",
                       "reader_version": 1},
        "observed_at": "2026-01-01T10:00:00Z", "known_at": "2026-01-01T11:00:00Z",
        "valid_from": "2026-01-01T00:00:00Z", "coverage": {"status": "complete", "passage_id": "p1"},
        "hash": {"algorithm": "sha256", "byte_profile": "stored-bytes-v1", "digest": sha256(PAYLOAD).hexdigest()},
    }


class ReferenceTests(unittest.TestCase):
    def test_schema_one_reference(self):
        validate_reference(reference(), request_scope=SCOPE)

    def test_independent_invalid_fields(self):
        for field, value, reason in [
            ("schema_version", 999, "wrong_schema"),
            ("schema_version", True, "wrong_schema"),
            ("scope", dict(SCOPE, knowledge_area_id="foreign"), "foreign_scope"),
            ("hash", None, "missing_hash"),
            ("locator", {"document_id": "notes", "passage_id": ""}, "invalid_locator"),
            ("locator", {"document_id": "notes", "passage_id": "latest"}, "invalid_locator"),
            ("locator", {"document_id": "notes", "passage_id": "https://foreign"}, "invalid_locator"),
            ("locator", {"document_id": "other", "passage_id": "p1"}, "invalid_locator"),
            ("source_kind", "review", "invalid_source"),
            ("access", {"policy_ref": "policy1", "operation": "list"}, "invalid_access"),
            ("known_at", "2026-01-01T10:59:00+01:00", "invalid_time"),
            ("observed_at", "2026-01-01T10:00:00", "invalid_time"),
            ("valid_to", "2026-01-01T00:00:00Z", "invalid_time"),
            ("coverage", {"status": "partial", "passage_id": "p1"}, "invalid_coverage"),
        ]:
            with self.subTest(field=field, value=value):
                item = reference()
                if value is None:
                    del item[field]
                else:
                    item[field] = value
                with self.assertRaisesRegex(EvidenceInvalid, f"^{reason}$"):
                    validate_reference(item, request_scope=SCOPE)

    def test_hash_profile_cannot_be_replaced(self):
        for field, value in [("algorithm", "sha512"), ("byte_profile", "json"), ("digest", "A" * 64)]:
            with self.subTest(field=field):
                item = deepcopy(reference())
                item["hash"][field] = value
                with self.assertRaisesRegex(EvidenceInvalid, "^invalid_hash$"):
                    validate_reference(item, request_scope=SCOPE)

    def test_coverage_locator_uses_same_types_as_reference(self):
        loc = {"document_id": "notes", "line_start": 1, "line_end": 1}
        item = dict(reference(), locator=loc,
                    coverage={"status": "complete", "locator": dict(loc, line_end=True)})
        with self.assertRaisesRegex(EvidenceInvalid, "invalid_coverage"):
            validate_reference(item, request_scope=SCOPE)

    def test_source_specific_locators_and_window_coverage(self):
        prefix = {"project_id": "lab", "instance_id": "local", "zone_id": "zone"}
        for kind, target, loc in [
            ("state", "binding_id", {"binding_id": "stable", "snapshot_id": "snap-1"}),
            ("config", "rule_id", {"rule_id": "stable", "structure_anchor": "root"}),
            ("trace", "rule_id", {"rule_id": "stable", "run_id": "run-1", "step_anchor": "step-1"}),
        ]:
            with self.subTest(kind=kind):
                scope = dict(prefix, **{target: "stable"})
                item = dict(reference(), source_kind=kind, scope=scope, locator=loc,
                            coverage={"status": "complete", "locator": loc})
                validate_reference(item, request_scope=scope)
                item["locator"] = dict(loc, **{target: "replacement"})
                with self.assertRaisesRegex(EvidenceInvalid, "invalid_locator"):
                    validate_reference(item, request_scope=scope)
        scope = dict(prefix, binding_id="stable")
        window = {"start": "2026-01-01T09:00:00Z", "end": "2026-01-01T10:00:00Z"}
        loc = {"binding_id": "stable", "window": window, "projection": "transition"}
        coverage = {"status": "complete", "locator": loc, "covered": [window]}
        item = dict(reference(), source_kind="recorder", scope=scope, locator=loc, coverage=coverage)
        validate_reference(item, request_scope=scope)
        coverage["covered"] = [dict(window, end="2026-01-01T09:30:00Z")]
        with self.assertRaisesRegex(EvidenceInvalid, "invalid_coverage"):
            validate_reference(item, request_scope=scope)
        coverage.update(status="partial", reason="purged")
        validate_reference(item, request_scope=scope)

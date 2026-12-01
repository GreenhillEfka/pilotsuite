"""Local, exact-row storage for trusted PS-010 evidence projections.

No source is contacted by the store. The caller owns the SQLite connection,
transactions, authenticated context and current policy, not the envelope.
"""
from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from hashlib import sha256
from hmac import compare_digest
import json
import sqlite3

from .evidence_bundle import EvidenceInvalid, _positive, _time, _window, validate_reference


MAX_PAYLOAD_BYTES = 1 << 20
MAX_REFERENCES = 16
_HASHERS = {1: sha256}  # Decode and verify under the row's original schema, never "latest".


@dataclass(frozen=True)
class SourceFacts:
    """Facts attested by the trusted local source, never by the read request."""

    line_count: int | None = None
    event_at: str | None = None


def _encode(value):
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True)


def _identity(item):
    return _encode([item["scope"]["project_id"], item["provenance"]["instance_id"], item["source_kind"],
                    item["source_id"], item["revision"], item["locator"]])


def _event_selector(item):
    return item["source_kind"] == "recorder" and "event_id" in item["locator"]


def _event_key(value):
    # Fixed-width UTC representation, so SQL can restrict event reads before fetching bytes.
    return value.isoformat(timespec="microseconds")


def _source_constraints(item, facts):
    locator = item["locator"]
    if "line_end" in locator:
        if not _positive(facts.line_count) or locator["line_end"] > facts.line_count:
            raise EvidenceInvalid("invalid_locator")
    elif facts.line_count is not None:
        raise EvidenceInvalid("invalid_locator")
    if _event_selector(item):
        return _event_key(_time(facts.event_at))
    if facts.event_at is not None:
        raise EvidenceInvalid("invalid_time")
    return None


def _verify_bytes(item, payload):
    if type(payload) is not bytes or len(payload) > MAX_PAYLOAD_BYTES:
        raise EvidenceInvalid("invalid_payload")
    actual = _HASHERS[item["schema_version"]](payload).hexdigest()
    if not compare_digest(actual, item["hash"]["digest"]):
        raise EvidenceInvalid("hash_mismatch")


def _eligible_time(item, effective_at, as_known_at):
    if as_known_at is None:  # Explicit archive detail; do not reinterpret valid time.
        return True
    if _time(item["known_at"]) > as_known_at:
        return False
    if "valid_from" not in item:
        return item["source_kind"] != "knowledge"
    return (_time(item["valid_from"]) <= effective_at
            and ("valid_to" not in item or effective_at < _time(item["valid_to"])))


class EvidenceStore:
    """Append-only application API over a caller-owned local SQLite database."""

    def __init__(self, db: sqlite3.Connection):
        self._db = db

    def initialize(self) -> None:
        """Explicit setup for the local slice; reads never initialize the DB."""
        self._db.execute("""CREATE TABLE IF NOT EXISTS evidence_revisions (
            identity TEXT PRIMARY KEY NOT NULL,
            envelope TEXT NOT NULL,
            payload BLOB NOT NULL,
            line_count INTEGER,
            event_at TEXT
        )""")

    def append(self, item: dict, payload: bytes, *, facts: SourceFacts = SourceFacts()) -> None:
        """Trusted ingestion only: caller vouches for origin, unique resolution and coverage.

        The contract requires the expected digest already attested by that caller.
        This checks, but never supplies or repairs, it. A duplicate cannot overwrite.
        """
        validate_reference(item, request_scope=item.get("scope") if type(item) is dict else None)
        if item["provenance"]["kind"] == "external":
            raise EvidenceInvalid("unsupported_origin")
        event_at = _source_constraints(item, facts)
        _verify_bytes(item, payload)
        self._db.execute("""INSERT INTO evidence_revisions
            (identity, envelope, payload, line_count, event_at) VALUES (?, ?, ?, ?, ?)""",
            (_identity(item), _encode(item), payload, facts.line_count, event_at))

    def _lookup(self, item, window):
        parameters = (_identity(item), _encode(item), MAX_PAYLOAD_BYTES)
        if _event_selector(item):
            row = self._db.execute("""SELECT payload, line_count, event_at FROM evidence_revisions
                WHERE identity=? AND envelope=? AND length(payload)<=? AND event_at>=? AND event_at<?""",
                (*parameters, *map(_event_key, window))).fetchone()
        else:
            row = self._db.execute("""SELECT payload, line_count, event_at FROM evidence_revisions
                WHERE identity=? AND envelope=? AND length(payload)<=? AND event_at IS NULL""",
                parameters).fetchone()
        if row is None:
            return None
        payload, line_count, event_at = row
        if _source_constraints(item, SourceFacts(line_count, event_at)) != event_at:
            return None
        _verify_bytes(item, payload)
        return item, payload

    def read_revision(self, item: dict, *, request_scope: dict, authorize,
                      effective_at=None, as_known_at=None, recorder_window=None):
        """Return the exact reference and bytes, or None (including denial and missing)."""
        result = self.read_bundle([item], request_scopes=[request_scope], authorize=authorize,
                                  effective_at=effective_at, as_known_at=as_known_at,
                                  recorder_window=recorder_window)
        return result[0] if result else None

    def read_bundle(self, items, *, request_scopes, authorize,
                    effective_at=None, as_known_at=None, recorder_window=None):
        """All-or-none detail read. Scopes, window and callback come from trusted context.

        authorize(ref) must check current origin/binding, field, time and detail
        grants for the exact projection and historical policy reference. It gets
        an isolated copy and must return True explicitly. Its failures propagate
        without data; callers must not expose an exception as an existence signal.
        """
        if type(items) not in (list, tuple) or not 1 <= len(items) <= MAX_REFERENCES:
            return None
        if (effective_at is None) != (as_known_at is None):
            return None
        refs = []
        try:
            if effective_at is not None:
                effective_at, as_known_at = _time(effective_at), _time(as_known_at)
            window = _window(recorder_window) if recorder_window is not None else None
            for item in items:
                scope = item.get("scope") if type(item) is dict else None
                # Shape and bound before making a deep copy of a request object.
                validate_reference(item, request_scope=scope)
                if (scope not in request_scopes or item["provenance"]["kind"] == "external"
                        or not _eligible_time(item, effective_at, as_known_at)):
                    return None
                if item["source_kind"] == "recorder":
                    if window is None:
                        return None
                    if "window" in item["locator"]:
                        start, end = _window(item["locator"]["window"])
                        if not window[0] <= start < end <= window[1]:
                            return None
                refs.append(deepcopy(item))
        except EvidenceInvalid:
            return None

        def granted():
            return all(authorize(deepcopy(ref)) is True for ref in refs)

        if not granted():
            return None
        records = []
        try:
            for ref in refs:
                record = self._lookup(ref, window)
                if record is None:
                    return None
                records.append(record)
        except (sqlite3.Error, EvidenceInvalid):
            return None
        return tuple(records) if granted() else None

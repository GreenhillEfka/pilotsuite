"""Versioned EvidenceBundle references for the bounded local PS-010 profile.

This is not a public wire decoder, HA reader or authorization provider.
"""
from __future__ import annotations

from datetime import datetime, timezone
import re


class EvidenceInvalid(ValueError):
    """Local validation failure; do not expose it as a lookup result."""


_TOKEN = re.compile(r"[A-Za-z0-9_-]+(?:[.:][A-Za-z0-9_-]+)*")
_TIMESTAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}"
                        r"(?:\.[0-9]{1,6})?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])")
_DIGEST = re.compile(r"[0-9a-f]{64}")
_ENVELOPE = ("schema_version source_kind source_id revision locator provenance scope access "
             "observed_at known_at coverage hash")
_TARGET = {"state": "binding_id", "recorder": "binding_id", "config": "rule_id",
           "trace": "rule_id", "knowledge": "knowledge_area_id"}


def _token(value):
    return (type(value) is str and len(value) <= 128 and _TOKEN.fullmatch(value) is not None
            and value.lower() != "latest")


def _positive(value):
    return type(value) is int and 0 < value <= (1 << 63) - 1


def _shape(obj, required, optional=""):
    required = set(required.split())
    allowed = required | set(optional.split())
    return type(obj) is dict and len(obj) <= len(allowed) and required <= obj.keys() <= allowed


def _time(value):
    if type(value) is str and len(value) <= 32 and _TIMESTAMP.fullmatch(value):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)
        except (ValueError, OverflowError):
            pass
    raise EvidenceInvalid("invalid_time")


def _interval(start, end):
    left, right = _time(start), _time(end)
    if left >= right:
        raise EvidenceInvalid("invalid_time")
    return left, right


def _window(window):
    if not _shape(window, "start end"):
        raise EvidenceInvalid("invalid_time")
    return _interval(window["start"], window["end"])


def _selector(kind, source_id, loc, scope):
    if kind == "knowledge":
        return (type(loc) is dict and loc.get("document_id") == source_id and (
            (_shape(loc, "document_id passage_id") and _token(loc["passage_id"])) or
            (_shape(loc, "document_id line_start line_end") and _positive(loc["line_start"])
             and _positive(loc["line_end"]) and loc["line_start"] <= loc["line_end"])
        ))
    if kind == "config":
        fields = "rule_id structure_anchor"
    elif kind == "trace":
        fields = "rule_id run_id step_anchor"
    elif kind == "state":
        fields = "binding_id snapshot_id"
    elif _shape(loc, "binding_id window projection"):
        if loc["binding_id"] != scope["binding_id"] or loc["projection"] not in (
            "start_state", "transition", "aggregate"
        ):
            return False
        try:
            _window(loc["window"])
        except EvidenceInvalid:
            return False
        return True
    else:
        fields = "binding_id event_id"
    target = _TARGET[kind]
    return (_shape(loc, fields) and all(_token(value) for value in loc.values())
            and loc[target] == scope[target])


def _coverage(item):
    coverage, loc = item["coverage"], item["locator"]
    if type(coverage) is not dict or coverage.get("status") not in (
        "complete", "partial", "unknown", "unavailable"
    ):
        return False
    complete = coverage["status"] == "complete"
    reason = "" if complete else " reason"
    if not complete and not _token(coverage.get("reason")):
        return False
    if "passage_id" in loc:  # The Schema-1 PS-010 passage projection.
        return _shape(coverage, "status passage_id" + reason) and coverage["passage_id"] == loc["passage_id"]
    windowed = "window" in loc
    fields = "status locator covered" if windowed else "status locator"
    if (not _shape(coverage, fields + reason) or coverage["locator"] != loc
            or not _selector(item["source_kind"], item["source_id"], coverage["locator"], item["scope"])):
        return False
    if not windowed:
        return True
    covered = coverage["covered"]
    if type(covered) is not list or len(covered) > 64:
        return False
    start, end = _window(loc["window"])
    previous = start
    gap = False
    try:
        for span in covered:
            left, right = _window(span)
            if not previous <= left < right <= end:
                return False
            gap |= left != previous
            previous = right
    except EvidenceInvalid:
        return False
    return complete == (not gap and previous == end)


def _schema_1(item, request_scope):
    if "hash" not in item:
        raise EvidenceInvalid("missing_hash")
    if not _shape(item, _ENVELOPE, "valid_from valid_to"):
        raise EvidenceInvalid("invalid_envelope")
    kind, source_id, revision = item["source_kind"], item["source_id"], item["revision"]
    if type(kind) is not str or kind not in _TARGET or not _token(source_id):
        raise EvidenceInvalid("invalid_source")
    if not (_positive(revision) or _token(revision)):
        raise EvidenceInvalid("invalid_revision")
    scope = item["scope"]
    fields = "project_id instance_id " + _TARGET[kind]
    if kind != "knowledge":
        fields += " zone_id"
    if not _shape(scope, fields) or not all(_token(value) for value in scope.values()):
        raise EvidenceInvalid("invalid_scope")
    if scope != request_scope:
        raise EvidenceInvalid("foreign_scope")
    if not _selector(kind, source_id, item["locator"], scope):
        raise EvidenceInvalid("invalid_locator")
    prov = item["provenance"]
    if (not _shape(prov, "kind instance_id reader reader_version")
            or prov["kind"] not in ("synthetic", "local", "external")
            or prov["instance_id"] != scope["instance_id"] or not _token(prov["reader"])
            or not _positive(prov["reader_version"])):
        raise EvidenceInvalid("invalid_provenance")
    access = item["access"]
    if (not _shape(access, "policy_ref operation") or not _token(access["policy_ref"])
            or access["operation"] != "detail_read"):
        raise EvidenceInvalid("invalid_access")
    if _time(item["observed_at"]) > _time(item["known_at"]):
        raise EvidenceInvalid("invalid_time")
    if "valid_from" in item:
        _time(item["valid_from"])
        if "valid_to" in item:
            _interval(item["valid_from"], item["valid_to"])
    elif "valid_to" in item or kind == "config":
        raise EvidenceInvalid("invalid_time")
    if not _coverage(item):
        raise EvidenceInvalid("invalid_coverage")
    digest = item["hash"]
    if (not _shape(digest, "algorithm byte_profile digest") or digest["algorithm"] != "sha256"
            or digest["byte_profile"] != "stored-bytes-v1" or type(digest["digest"]) is not str
            or len(digest["digest"]) != 64 or not _DIGEST.fullmatch(digest["digest"])):
        raise EvidenceInvalid("invalid_hash")


_DECODERS = {1: _schema_1}


def validate_reference(item: object, *, request_scope: dict | None) -> None:
    """Validate the envelope without I/O. Not proof of access, origin or integrity."""
    if type(item) is not dict:
        raise EvidenceInvalid("wrong_schema")
    version = item.get("schema_version")
    if type(version) is not int or version not in _DECODERS:
        raise EvidenceInvalid("wrong_schema")
    _DECODERS[version](item, request_scope)

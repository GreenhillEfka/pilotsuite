"""Passive W08 learning-context domain adapter.

Consumes the existing projected common Zone DTO and already-normalized caller
records. It performs identity/time/record-shape checks, delegates observation
and statistical mathematics to the existing W08 reference modules, and
returns JSON-serializable facts/absence. It acquires no data, establishes no
coverage or statistical suitability, proposes no rule, and executes no action.
"""
from dataclasses import asdict

from .w08_window_reference import Window, Coverage, compare_windows
from .w08_window_wilson_composition import BinomialBasis, compare_with_optional_wilson
from .w08_window_display_reference import describe_comparison


_SCOPE_KEYS = (
    "zone_id", "revision", "module_id", "presence_reference_id", "observed_role",
    "observed_reference_id", "observed_member_id", "source_id", "time_basis",
)
_PROPOSAL_KEYS = (
    "scope", "proposal_id", "formulated_tick", "start_tick", "end_tick", "expected",
)
_LIMIT = (
    "Nur vorgelegte, normalisierte Beobachtungen und ausdrückliche Zuordnungen. "
    "Eignung und Herkunft werden nicht ermittelt; keine Vorhersage, Wirkung, "
    "Regelübernahme oder Ausführung. Spätere Beobachtung und freiwillige "
    "Rückmeldung sind getrennte Befunde."
)
_ROLES = ("presence", "light", "lux")
_MAX_SAFE_INT = (1 << 53) - 1


class ContractError(ValueError):
    """Finite neutral reason; never echo an unvalidated caller value."""


def _fail(reason):
    raise ContractError(reason)


def _mapping(value, keys, reason):
    if type(value) is not dict or set(value) != set(keys):
        _fail(reason)
    return value


# Same ECMAScript trim character set as the common JSON DTO producer.
# No conversion/normalization: compare the original opaque string exactly.
_JS_TRIM = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def _id(value):
    return type(value) is str and bool(value) and value.strip(_JS_TRIM) == value


def _uint(value):
    return type(value) is int and 0 <= value <= _MAX_SAFE_INT


def _revision(value):
    return _id(value) or _uint(value)


def _scope(value):
    d = _mapping(value, _SCOPE_KEYS, "scope_invalid")
    if (not _revision(d["revision"])
        or any(not _id(d[k]) for k in _SCOPE_KEYS if k != "revision")
        or d["observed_role"] not in _ROLES):
        _fail("scope_invalid")
    return {k: d[k] for k in _SCOPE_KEYS}


def _same_scope(value, expected):
    s = _scope(value)
    # Strictly typed revision: integer 7 is not opaque string "7".
    if type(s["revision"]) is not type(expected["revision"]) or s != expected:
        _fail("scope_mismatch")


def _one(rows, key, wanted, reason):
    if type(rows) is not list or any(type(r) is not dict for r in rows):
        _fail(reason)
    found = [r for r in rows if r.get(key) == wanted]
    if len(found) != 1:
        _fail(reason)
    return found[0]


def _member_ids(zone):
    rows = zone.get("memberships")
    if type(rows) is not list or any(type(r) is not dict or not _id(r.get("id")) for r in rows):
        _fail("membership_unverified")
    ids = [r["id"] for r in rows]
    if len(ids) != len(set(ids)):
        _fail("membership_unverified")
    return set(ids)


def _bound_reference(zone, binding, role, requested, memberships):
    # Reuse the common core's explicit binding, never resolve by name or
    # infer availability, samples, report value, or eligibility ourselves.
    if (type(binding) is not dict
        or not {"role", "status", "reference_id", "reference_ids", "report_member_id"} <= set(binding)
        or binding.get("role") != role
        or binding.get("status") not in ("known", "unavailable")
        or binding.get("reference_id") != requested
        or binding.get("reference_ids") != [requested]):
        _fail("reference_unverified")
    ref = _one(zone.get("references"), "reference_id", requested, "reference_unverified")
    if not {"member_ids", "report_member_id"} <= set(ref):
        _fail("reference_unverified")
    ids = ref["member_ids"]
    report = ref["report_member_id"]
    if (type(ids) is not list or any(not _id(i) or i not in memberships for i in ids)
        or len(ids) != len(set(ids))
        or (report is not None and (not _id(report) or report not in memberships))
        or binding.get("report_member_id") != report):
        _fail("reference_unverified")
    allowed = set(ids)
    if report is not None:
        allowed.add(report)
    if not allowed:
        _fail("reference_unverified")
    return allowed


def _bind(zone, requested):
    s = _scope(requested)
    if (type(zone) is not dict or zone.get("zone_id") != s["zone_id"]
        or not _revision(zone.get("revision"))
        or type(zone.get("revision")) is not type(s["revision"])
        or zone["revision"] != s["revision"] or not _id(zone.get("snapshot_id"))):
        _fail("zone_revision_unverified")
    memberships = _member_ids(zone)
    module = _one(zone.get("modules"), "module_id", s["module_id"], "module_unverified")
    roles = module.get("roles")
    presence = zone.get("presence")
    if type(roles) is not dict or type(presence) is not dict or roles.get("presence") != presence:
        _fail("module_unverified")
    _bound_reference(zone, presence, "presence", s["presence_reference_id"], memberships)
    observed = _bound_reference(
        zone, roles.get(s["observed_role"]), s["observed_role"],
        s["observed_reference_id"], memberships)
    if s["observed_member_id"] not in observed:
        _fail("member_reference_mismatch")
    # snapshot_id describes the binding snapshot only; it is not asserted
    # to be the source, timestamp or coverage of any historical record.
    return s, zone["snapshot_id"]


def _window(row, scope):
    d = _mapping(row, ("scope", "window_id", "start_tick", "end_tick", "coverage"),
                 "window_invalid")
    _same_scope(d["scope"], scope)
    if (not _id(d["window_id"]) or not _uint(d["start_tick"])
        or not _uint(d["end_tick"]) or d["start_tick"] >= d["end_tick"]
        or type(d["coverage"]) is not str):
        _fail("window_invalid")
    try:
        cov = Coverage(d["coverage"])
        return d["window_id"], Window(d["start_tick"], d["end_tick"], cov)
    except ValueError:
        _fail("window_invalid")


def _windows(rows, scope):
    if type(rows) is not list:
        _fail("window_invalid")
    return [_window(r, scope) for r in rows]


def _events(rows, scope, recorded_tick, window=None):
    if type(rows) is not list:
        _fail("observation_invalid")
    by_id = {}
    for row in rows:
        d = _mapping(row, ("scope", "event_id", "tick"), "observation_invalid")
        _same_scope(d["scope"], scope)
        eid, tick = d["event_id"], d["tick"]
        if not _id(eid) or not _uint(tick) or tick > recorded_tick:
            _fail("observation_invalid")
        if window is not None and not window.start_tick < tick <= window.end_tick:
            _fail("observation_outside_requested_window")
        if eid in by_id and by_id[eid] != tick:
            _fail("observation_identity_conflict")
        # A duplicate normalized record with the exact same event ID and
        # tick is one record; the original W08 math counts occupied windows.
        by_id[eid] = tick
    return by_id


def _basis(value):
    if type(value) is not str:
        _fail("basis_invalid")
    try:
        return BinomialBasis(value)
    except ValueError:
        _fail("basis_invalid")


def _rational(value):
    return None if value is None else {
        "numerator": value.numerator, "denominator": value.denominator,
    }


def _counts(counts):
    return {
        "hits": counts.hits, "misses": counts.misses,
        "unknown_with_b": counts.unknown_with_b,
        "unknown_without_b": counts.unknown_without_b,
        "eligible": counts.eligible, "observed_share": _rational(counts.proportion),
    }


def _marginal(counts, wilson):
    interval = wilson.interval
    return {
        "counts": _counts(counts),
        "binomial_basis": wilson.basis.value,
        "interval_status": wilson.status.value,
        "interval": None if interval is None else {
            "lower": str(interval.lower), "upper": str(interval.upper),
            "nominal_confidence": str(interval.nominal_confidence),
        },
    }


def _proposal(record, scope):
    d = _mapping(record, _PROPOSAL_KEYS, "proposal_invalid")
    _same_scope(d["scope"], scope)
    if (not _id(d["proposal_id"]) or not _uint(d["formulated_tick"])
        or not _uint(d["start_tick"]) or not _uint(d["end_tick"])
        or not d["formulated_tick"] <= d["start_tick"] < d["end_tick"]
        or type(d["expected"]) is not str or d["expected"] not in ("observed","not_observed")):
        _fail("proposal_invalid")
    out = {k: d[k] for k in _PROPOSAL_KEYS}
    out["scope"] = dict(scope)
    return out


def _same_proposal(record, scope, expected):
    if expected is None:
        _fail("proposal_unverified")
    # Do not accept the same ID with altered formulation, window, or expected
    # result. The caller must echo the original explicit request record.
    supplied = _proposal(record, scope)
    if supplied != expected:
        _fail("proposal_scope_mismatch")


def _history(record, scope, proposal):
    d = _mapping(record, ("scope", "as_of_tick", "episode_basis", "reference_basis",
                          "episodes", "reference", "observations"), "history_invalid")
    _same_scope(d["scope"], scope)
    t = d["as_of_tick"]
    if not _uint(t):
        _fail("history_invalid")
    ep = _windows(d["episodes"], scope)
    ref = _windows(d["reference"], scope)
    ids = [i for i, _ in ep + ref]
    if len(ids) != len(set(ids)) or any(w.end_tick > t for _, w in ep + ref):
        _fail("history_window_conflict")
    if proposal is not None:
        duration = proposal["end_tick"] - proposal["start_tick"]
        if t > proposal["formulated_tick"] or any(
            w.end_tick - w.start_tick != duration for _, w in ep + ref):
            _fail("history_not_prior_comparable")
    events = _events(d["observations"], scope, t)
    eb, rb = _basis(d["episode_basis"]), _basis(d["reference_basis"])
    try:
        result = compare_with_optional_wilson(
            tuple(w for _, w in ep), tuple(w for _, w in ref), tuple(events.values()),
            episode_basis=eb, reference_basis=rb)
        display = describe_comparison(result)
    except (TypeError, ValueError):
        _fail("history_window_conflict")
    return {
        "status": "provided", "reason": "declared_history",
        "as_of_tick": t,
        "episodes": _marginal(result.comparison.episodes, result.episode_wilson),
        "reference": _marginal(result.comparison.reference, result.reference_wilson),
        "display": asdict(display),
    }, set(events), set(ids)


def _later(record, scope, proposal, prior_event_ids, prior_window_ids):
    d = _mapping(record, ("scope", "proposal", "recorded_tick", "window", "observations"),
                 "later_invalid")
    _same_scope(d["scope"], scope)
    _same_proposal(d["proposal"], scope, proposal)
    t = d["recorded_tick"]
    window_id, win = _window(d["window"], scope)
    if window_id in prior_window_ids:
        _fail("observation_window_identity_conflict")
    if (not _uint(t) or (win.start_tick, win.end_tick) != (proposal["start_tick"], proposal["end_tick"])
        or t < win.start_tick or (win.coverage is Coverage.COMPLETE and t < win.end_tick)):
        _fail("later_window_invalid")
    events = _events(d["observations"], scope, t, win)
    if set(events) & prior_event_ids:
        _fail("observation_identity_conflict")
    counts = compare_windows((win,), (), tuple(events.values())).episodes
    out = {"recorded_tick": t, "counts": _counts(counts)}
    if not counts.eligible:
        return {
            **out, "status": "unknown", "reason": "coverage_unknown",
            "text": ("Spätere Beobachtung nicht bestimmbar; B beobachtet, Eignung unbekannt."
                     if counts.unknown_with_b else
                     "Spätere Beobachtung nicht bestimmbar; kein B beobachtet, Eignung unbekannt."),
        }
    matches = bool(counts.hits) == (proposal["expected"] == "observed")
    return {
        **out, "status": "corresponds" if matches else "differs",
        "reason": "declared_expectation_comparison",
        "text": ("Geeignete spätere Beobachtung entspricht der zuvor erklärten Erwartung."
                 if matches else "Geeignete spätere Beobachtung weicht von der zuvor erklärten Erwartung ab.")
                + " Kein Nachweis einer Ursache oder Wirkung.",
    }


def _feedback(record, scope, proposal):
    d = _mapping(record, ("scope", "proposal", "feedback_id", "recorded_tick", "choice", "voluntary"),
                 "feedback_invalid")
    _same_scope(d["scope"], scope)
    _same_proposal(d["proposal"], scope, proposal)
    if (not _id(d["feedback_id"]) or not _uint(d["recorded_tick"])
        or d["recorded_tick"] < proposal["formulated_tick"] or d["voluntary"] is not True
        or type(d["choice"]) is not str or d["choice"] not in ("helpful","not_helpful","unsure")):
        _fail("feedback_invalid")
    labels = {"helpful":"hilfreich","not_helpful":"nicht hilfreich","unsure":"unsicher"}
    return {
        "status": "provided", "reason": "voluntary_feedback",
        "feedback_id": d["feedback_id"], "recorded_tick": d["recorded_tick"], "choice": d["choice"],
        "text": "Ausdrückliche freiwillige Rückmeldung: " + labels[d["choice"]] + ".",
    }


def _neutral(status, reason):
    # Deliberately omit measurements, counts, IDs, and results when
    # unverified; consumers must render absence, not synthesize zero.
    return {"status": status, "reason": reason}


def _optional(record, producer, *, missing_reason):
    if record is None:
        return _neutral("not_provided", missing_reason)
    try:
        return producer()
    except ContractError as exc:
        return _neutral("unknown", str(exc))


def project_learning_context(zone, requested, *, history=None, proposal=None, later=None, feedback=None):
    """Return one passive same-context W08 JSON record, without querying anything."""
    try:
        scope, snapshot_id = _bind(zone, requested)
    except ContractError as exc:
        return {
            "status": "unknown", "reason": str(exc), "context": None, "binding_snapshot_id": None,
            "history": _neutral("unknown", "context_unverified"),
            "proposal": _neutral("unknown", "context_unverified"),
            "later": _neutral("unknown", "context_unverified"),
            "feedback": _neutral("unknown", "context_unverified"),
            "statement_limit": _LIMIT,
        }

    p = None
    if proposal is None:
        pp = _neutral("not_provided", "proposal_not_provided")
    else:
        try:
            p = _proposal(proposal, scope)
            pp = {"status": "provided", "reason": "explicit_observation_question", "request": p}
        except ContractError as exc:
            pp = _neutral("unknown", str(exc))

    prior_event_ids, prior_window_ids = set(), set()
    if history is None:
        hh = _neutral("not_provided", "history_not_provided")
    elif proposal is not None and p is None:
        # A purported historical basis cannot be displayed as prior to an
        # unverified requested question.
        hh = _neutral("unknown", "proposal_unverified")
    else:
        try:
            hh, prior_event_ids, prior_window_ids = _history(history, scope, p)
        except ContractError as exc:
            hh = _neutral("unknown", str(exc))
    if p is not None:
        pp["historical_record_link"] = ("same_scope_records_provided" if hh["status"] == "provided"
                                        else "not_established")

    ll = _optional(later, lambda: _later(later, scope, p, prior_event_ids, prior_window_ids),
                   missing_reason="later_not_provided")
    ff = _optional(feedback, lambda: _feedback(feedback, scope, p),
                   missing_reason="feedback_not_provided")
    return {
        "status": "linked", "reason": "declared_same_context", "context": scope,
        "binding_snapshot_id": snapshot_id,
        "history": hh, "proposal": pp, "later": ll, "feedback": ff,
        "statement_limit": _LIMIT,
    }

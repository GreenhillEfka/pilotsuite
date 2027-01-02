"""Passive owner-snapshot health projection.

Only already admitted layout members and narrowed HA state reports are inputs.
A reported HA state is not a hardware heartbeat, intention or causal proof.
This module has no HA/network, persistence, clock, command or permission path.
"""
from collections import Counter, defaultdict
from collections.abc import Mapping
from datetime import datetime, timezone
import hashlib
import hmac
import re


SCHEMA = 1
MAX_MEMBERSHIPS = 20000
MAX_ZONES = 128
MAX_STATES = 24000
MAX_INCIDENTS = 64
MAX_INCIDENT_ZONE_REFS = 256
MAX_EPISODES = 256
_COUNTS = ("reported", "unavailable", "unknown", "conflict")
_MEMBER = re.compile(r"registry:[a-f0-9]{32}\Z")
_ZONE = re.compile(r"ha-zone-[a-f0-9]{32}\Z")
_ENTITY = re.compile(r"[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}\Z")
_EPISODE = re.compile(r"[a-f0-9]{32}\Z")
_ISO = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})\Z")
_KINDS = {
    "unavailable": ("report_unavailable", "reported_unavailable"),
    "unknown": ("report_unknown", "report_unknown"),
    "conflict": ("report_conflict", "report_conflict"),
}
_STAGE_SOURCES = {"ha_event", "driver_application", "native_trace", "user_observation", "unknown"}
_CAPTURE_SOURCES = {"ha_event", "driver_application", "native_trace"}
_STAGE_STATUSES = {"observed", "not_observed", "unknown", "absent_in_capture"}
_COVERAGE = {"qualified", "partial", "unknown"}
# Relevance means a *configured* role supported by the caller's current
# inspected scope, not observed use, sole control, severity or a failure.
_ROLE_PRIORITY = {"configured_reference": 0, "configured_path": 1, "inventory_only": 2}
_KIND_PRIORITY = {"report_unavailable": 0, "signal_path_review": 1, "report_conflict": 2, "report_unknown": 3}


def _matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _instant(value):
    """No naive clocks, free text, unbounded fields or guessed timezones."""
    if not _matches(_ISO, value):
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None


def _iso(dt):
    return None if dt is None else dt.isoformat().replace("+00:00", "Z")


def _safe_key(value, limit=192):
    return isinstance(value, str) and 0 < len(value) <= limit and value.isprintable()


def _empty():
    return dict(schema=SCHEMA, scope_valid=False, stream_valid=False, as_of=None,
                summary=None, zones=[], incidents=[], incident_total=0, truncated=False)


def _counts(counter):
    return {"total": sum(counter.get(k, 0) for k in _COUNTS),
            **{k: counter.get(k, 0) for k in _COUNTS}}


def _roster(members, zones):
    """Strictly bind existing one-to-many member identities; do not infer membership.

    The caller owns zone admission. Any identity conflict invalidates the whole
    projection (instead of selectively displaying someone else's member).
    Device count is only a de-duplicated inventory count, not device liveness.
    """
    if not isinstance(members, Mapping) or len(members) > MAX_MEMBERSHIPS:
        return None
    if not isinstance(zones, (Mapping, list, tuple, set, frozenset)) or len(zones) > MAX_ZONES:
        return None
    by_zone, by_tag = {}, {}
    for pair in zones:
        if not isinstance(pair, tuple) or len(pair) != 2:
            return None
        zid, tag = pair
        if not _matches(_ZONE, zid) or not _safe_key(tag) or zid in by_zone or tag in by_tag:
            return None
        by_zone[zid] = tag
        by_tag[tag] = zid
    by_member, by_entity = {}, {}
    for key, binding in members.items():
        if not isinstance(key, tuple) or len(key) != 4 or not isinstance(binding, tuple) or len(binding) != 3:
            return None
        zid, tag, mid, eid = key
        if (not _matches(_ZONE, zid) or not _safe_key(tag) or by_zone.get(zid) != tag
                or not _matches(_MEMBER, mid) or not _matches(_ENTITY, eid)):
            return None
        device, platform, unit = binding
        if any(v is not None and not _safe_key(v) for v in (device, platform, unit)):
            return None
        identity = (eid, device, platform, unit)
        prior = by_member.get(mid)
        if ((prior is not None and prior[0] != identity)
                or by_entity.get(eid, mid) != mid):
            return None
        by_entity[eid] = mid
        if prior is None:
            by_member[mid] = (identity, {zid})
        else:
            prior[1].add(zid)
    return by_zone, by_member, by_entity


def _sample(row, as_of):
    # A recorded HA write may be cached; last_updated is an explicit fallback,
    # never a device heartbeat. Ignore invalid/future timestamps.
    if row is not None:
        for field in ("last_reported", "last_updated"):
            when = _instant(row.get(field))
            if when is not None and when <= as_of:
                return _iso(when), "ha_" + field
    return None, "unknown"


def _report(row, conflict):
    if conflict:
        return "conflict"
    if row is None:
        return "unknown"
    attrs = row.get("attributes")
    if (not isinstance(attrs, dict)
            or any(attrs.get(flag, False) is not False for flag in ("restored", "assumed_state"))):
        return "unknown"
    state = row.get("state")
    if not isinstance(state, str) or not 1 <= len(state) <= 255 or state.strip() != state or not state.isprintable():
        return "unknown"
    if state == "unavailable":
        return "unavailable"
    if state == "unknown":
        return "unknown"
    return "reported"


def _handle(key, kind, member, episode=""):
    """Read-side owner/scope HMAC. No free text, raw entity/device ID or time in the wire handle."""
    token = b"pilot-health-v1\0" + b"\0".join(v.encode("ascii") for v in (kind, member, episode))
    return "health:" + hmac.new(key, token, hashlib.sha256).hexdigest()[:32]


def _incident(key, mid, zone_ids, kind, status, sample=None):
    stamp, basis = sample or (None, "unknown")
    return dict(incident_id=_handle(key, kind, mid), member_id=mid, zone_ids=sorted(zone_ids),
                kind=kind, sample_at=stamp, sample_basis=basis, intent="unknown",
                expectation="none", evidence="ha_report", stages=[], status=status)


def _choice(value, choices):
    return isinstance(value, str) and value in choices


def _signal_episode(episode, by_member, key):
    """Private, qualified input contract for a future deliberate incident review.

    The live H01 adapter supplies NO episodes. Only server-owned qualified
    records or synthetic tests use this code. An ordinary state transition,
    including an off report, can never create a physical-signal expectation.
    The capture boundary says where something was (not) seen, never why.
    """
    fields = {"episode_id", "member_id", "intent", "intent_evidence", "expectation",
              "expectation_evidence", "stages"}
    if not isinstance(episode, dict) or set(episode) != fields:
        return None
    run, member = episode["episode_id"], episode["member_id"]
    if not _matches(_EPISODE, run) or not _matches(_MEMBER, member) or member not in by_member:
        return None
    # This is specifically a physical-input signal path. HA/manual/automatic
    # paths are different expectations and are not diagnosed as absent scenes.
    if (episode["intent"] != "physical"
            or not _choice(episode["intent_evidence"], {"user_confirmed", "native_context"})
            or episode["expectation"] != "signal_then_effect"
            or not _choice(episode["expectation_evidence"], {"configured_rule", "user_declared"})):
        return None
    stages = episode["stages"]
    if not isinstance(stages, list) or len(stages) != 2:
        return None
    normalized = {}
    for row in stages:
        if not isinstance(row, dict) or set(row) != {"stage", "status", "coverage", "source"}:
            return None
        stage, status, coverage, source = (row["stage"], row["status"], row["coverage"], row["source"])
        if (not _choice(stage, {"signal", "effect"}) or stage in normalized
                or not _choice(status, _STAGE_STATUSES) or not _choice(coverage, _COVERAGE)
                or not _choice(source, _STAGE_SOURCES)):
            return None
        # A supplied local screenshot/excerpt is not a qualified capture.
        # Positive observations remain their own limited evidence; unknown
        # source cannot claim observed or completely captured absence.
        if source not in _CAPTURE_SOURCES and coverage == "qualified":
            coverage = "unknown"
        if status == "absent_in_capture" and (coverage != "qualified" or source not in _CAPTURE_SOURCES):
            status = "not_observed"
        if status == "observed" and source == "unknown":
            status = "unknown"
        normalized[stage] = dict(stage=stage, status=status, coverage=coverage, source=source)
    if set(normalized) != {"signal", "effect"}:
        return None
    if all(v["status"] == "observed" for v in normalized.values()):
        return None
    incident = _incident(key, member, by_member[member][1], "signal_path_review", "path_not_observed")
    incident.update(incident_id=_handle(key, "signal_path_review", member, run),
                    intent="physical", expectation="signal_then_effect", evidence="supplied_observation",
                    stages=[normalized[k] for k in ("signal", "effect")])
    return incident


def _functional_roles(members, functional_refs):
    """Only explicit role evidence on an exact admitted tuple is usable.

    An omitted, unqualified or out-of-scope role is NOT known to be irrelevant.
    inventory_only is the limited evidence class, not an assertion of no use.
    """
    if not isinstance(functional_refs, Mapping) or len(functional_refs) > MAX_MEMBERSHIPS:
        return {}
    result = {}
    for key, role in functional_refs.items():
        if (key in members and _choice(role, {"configured_reference", "configured_path"})):
            zid, _, mid, _ = key
            result[mid, zid] = role
    return result


def _notice_counts(total, functional, detail):
    return dict(incident_count=total, functional_notice_count=functional,
                inventory_notice_count=total-functional, detail_count=detail,
                detail_truncated=detail < total)


def _qualify_notice(issue, roles):
    # A shared member may be an explicit reference in one zone and merely
    # inventory in another. Never propagate the strongest house role into
    # a zone whose own exact tuple wasn't evidenced.
    local = {zid: roles.get((issue["member_id"], zid), "inventory_only")
             for zid in issue["zone_ids"]}
    issue["zone_relevance"] = local
    issue["relevance"] = min(local.values(), key=_ROLE_PRIORITY.__getitem__)


def _notice_order(issue, zid=None):
    role = issue["relevance"] if zid is None else issue["zone_relevance"][zid]
    return (_ROLE_PRIORITY[role], _KIND_PRIORITY[issue["kind"]], issue["member_id"], issue["incident_id"])


def _bounded_details(issues, roles):
    """Reserve each affected zone's best detail, then fill by global relevance.

    Only a full shared notice can be selected. A reservation/fill that
    doesn't fit either budget is omitted; local summary explicitly reports
    its detail coverage even if the zone has no returned detail.
    """
    zone_total, zone_functional, zone_detail = Counter(), Counter(), Counter()
    best_by_zone = {}
    functional = 0
    for issue in issues:
        _qualify_notice(issue, roles)
        functional += issue["relevance"] != "inventory_only"
        for zid, role in issue["zone_relevance"].items():
            zone_total[zid] += 1
            zone_functional[zid] += role != "inventory_only"
            if zid not in best_by_zone or _notice_order(issue, zid) < _notice_order(best_by_zone[zid], zid):
                best_by_zone[zid] = issue
    limited, selected = [], set()
    remaining_refs = MAX_INCIDENT_ZONE_REFS

    def add(issue):
        nonlocal remaining_refs
        iid, refs = issue["incident_id"], issue["zone_ids"]
        if iid in selected:
            return
        if len(limited) < MAX_INCIDENTS and len(refs) <= remaining_refs:
            limited.append(issue)
            selected.add(iid)
            remaining_refs -= len(refs)
            zone_detail.update(refs)

    # In a 13-zone roster each zone's best result fits the 64-detail/256-ref
    # budget even if every reserved result is shared in all 13 zones. In
    # larger houses, reserve strongest local roles first and expose gaps.
    for zid, issue in sorted(best_by_zone.items(), key=lambda pair: (_notice_order(pair[1], pair[0]), pair[0])):
        add(issue)
    for issue in sorted(issues, key=_notice_order):
        add(issue)
    # Display ordering stays globally relevant, independent of reservation
    # order. A zone receives the exact same handle/data as the house list.
    limited.sort(key=_notice_order)
    return limited, functional, zone_total, zone_functional, zone_detail


def project_health(members, states, *, zones, scope_valid, stream_valid, as_of, incident_key,
                   episodes=(), functional_refs=None):
    """One bounded, side-effect-free read projection.

    members: exact current layout.members Mapping, not raw HA devices or a
      browser request; zones: existing layout.allowed pair keys.
    states: already narrowed state rows (entity_id, state, attributes,
      last_reported/last_updated); no commands, new reads or report subscriptions.
    scope_valid: caller has checked current owner/scope/registry structure;
      stream_valid: caller has a current completed read, no unresolved gap.
    as_of: explicit timezone-qualified current sample instant from caller;
      incident_key: at least 32 bytes, server-owned scope-specific stable key.
    episodes: optional private server evidence records (NOT supplied by the
      live H01 adapter), strictly typed and bounded; no raw events or logs.
    functional_refs: optional server-owned Mapping of exact admitted member
      tuple -> configured_reference / configured_path. Omission means lack
      of a proved configured role here, NOT absence of a possible use.
      Membership, state, intention and causal effect are not inferred by role.

    Counts describe only HA report availability in the admitted roster, never
    hardware/device availability, whole-home uptime, intention or cause.
    """
    stamp = _instant(as_of)
    if (scope_valid is not True or type(stream_valid) is not bool or stamp is None
            or not isinstance(incident_key, bytes) or len(incident_key) < 32):
        return _empty()
    roster = _roster(members, zones)
    if roster is None:
        return _empty()
    by_zone, by_member, by_entity = roster
    # Structural validity is independent of whether the HA stream or its
    # state inventory is credible. Invalid/missing inventory isn't "healthy".
    live = stream_valid and isinstance(states, list) and len(states) <= MAX_STATES
    observed, conflicts = {}, set()
    if live:
        for s in states:
            if not isinstance(s, dict) or not isinstance(s.get("entity_id"), str):
                continue
            eid = s["entity_id"]
            if eid not in by_entity:
                continue
            if eid in observed:
                conflicts.add(eid)
            else:
                observed[eid] = s

    total_counts = Counter()
    zone_counts = defaultdict(Counter)
    devices = set()
    zone_devices = defaultdict(set)
    issues = []
    for mid, ((eid, device, _, _), zone_ids) in by_member.items():
        row = observed.get(eid) if live else None
        status = _report(row, eid in conflicts) if live else "unknown"
        total_counts[status] += 1
        if device is not None:
            devices.add(device)
        for zid in zone_ids:
            zone_counts[zid][status] += 1
            if device is not None:
                zone_devices[zid].add(device)
        # When the whole stream is invalid, report its uncertainty once.
        # Never invent a flood of individual current device incidents.
        if live and status in _KINDS:
            kind, incident_status = _KINDS[status]
            sample = _sample(row, stamp) if status != "conflict" else (None, "unknown")
            issues.append(_incident(incident_key, mid, zone_ids, kind, incident_status, sample))
    if live and isinstance(episodes, (list, tuple)) and len(episodes) <= MAX_EPISODES:
        # Repeated identical occurrence records are one notice, not two.
        # Conflicting same-ID records (including an inadmissible version)
        # cannot establish one unique observation; withhold that ID.
        unique, contradictory = {}, set()
        for episode in episodes:
            if not isinstance(episode, dict) or not _matches(_EPISODE, episode.get("episode_id")):
                continue
            eid = episode["episode_id"]
            if eid in unique and unique[eid] != episode:
                contradictory.add(eid)
            else:
                unique[eid] = episode
        for eid, episode in unique.items():
            if eid in contradictory:
                continue
            notice = _signal_episode(episode, by_member, incident_key)
            if notice is not None:
                issues.append(notice)
    roles = _functional_roles(members, functional_refs)
    limited, functional, zone_incidents, zone_functional, zone_detail = _bounded_details(issues, roles)
    result_zones = [
        dict(zone_id=zid, counts=_counts(zone_counts[zid]), device_count=len(zone_devices[zid]),
             **_notice_counts(zone_incidents[zid], zone_functional[zid], zone_detail[zid]))
        for zid in sorted(by_zone)
    ]
    notices = _notice_counts(len(issues), functional, len(limited))
    return dict(schema=SCHEMA, scope_valid=True, stream_valid=bool(live), as_of=_iso(stamp),
                summary=dict(counts=_counts(total_counts), device_count=len(devices), **notices),
                zones=result_zones, incidents=limited, incident_total=len(issues),
                truncated=notices["detail_truncated"])

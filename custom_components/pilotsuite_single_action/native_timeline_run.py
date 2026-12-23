"""Join already attested, read-scoped inputs; never infer a trigger from time."""
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
import re
from secrets import token_urlsafe
from time import monotonic


_ENTITY = re.compile(r"[a-z0-9_]{1,48}\.[a-z0-9_]{1,128}")
_ID = re.compile(r"[A-Za-z0-9_-]{1,96}")
_PATH = re.compile(r"action(?:/[a-zA-Z0-9_]{1,26}){1,12}")
_LIGHT_TRANSITIONS = {("off", "on"), ("on", "off")}


@dataclass(frozen=True, slots=True)
class TimelineLightEvent:
    event_id: str
    zone: str
    entity: str
    at: datetime
    context: str
    before: str
    after: str
    user_initiated: bool


@dataclass(frozen=True, slots=True)
class AttestedLightStep:
    """Only build from a native action trace, not from configured targets."""
    zone: str
    entity: str
    context: str
    expected: str
    rule: str
    run: str
    path: str
    started: datetime
    ended: datetime
    rule_revision: str | None = None
    scope_proof: str | None = None


def project_completed_light_steps(raw, binding, run, *, can_read, project_trace, resolved_targets,
                                  rule_revision=None, scope_proof=None):
    """Translate recorded, explicitly rendered singleton light steps only.

    A rendered step is not a device state. The matcher still requires a
    separate, same-context Recorder transition before issuing any receipt.
    """
    if not isinstance(raw, Mapping) or not project_trace(raw, binding, run, can_read):
        return ()
    context = raw.get("context")
    bounds = raw.get("timestamp")
    steps = raw.get("trace")
    if not isinstance(bounds, Mapping) or not isinstance(steps, Mapping):
        return ()
    # Live Core traces carry a Context object; restored traces may use a map.
    field = context.get if isinstance(context, Mapping) else lambda key: getattr(context, key, None)
    causal_id = field("id")
    if not isinstance(causal_id, str) or not _ID.fullmatch(causal_id) or field("user_id") is not None:
        return ()
    try:
        start, end = (datetime.fromisoformat(bounds[key]) if isinstance(bounds[key], str) else bounds[key]
                      for key in ("start", "finish"))
    except (ValueError, KeyError):
        return ()
    if any(not isinstance(point, datetime) or point.utcoffset() is None for point in (start, end)) or end < start:
        return ()
    result = []
    for path, entries in steps.items():
        if (not isinstance(path, str) or not _PATH.fullmatch(path)
                or not isinstance(entries, (tuple, list)) or len(entries) != 1
                or not isinstance(entries[0], Mapping) or entries[0].get("path") != path):
            continue
        outcome = entries[0].get("result")
        params = outcome.get("params") if isinstance(outcome, Mapping) else None
        if not isinstance(params, Mapping) or params.get("domain") != "light":
            continue
        expected = {"turn_on": "on", "turn_off": "off"}.get(params.get("service"))
        targets = resolved_targets(entries, can_read)
        if expected and len(targets) == 1:
            result.append(AttestedLightStep(binding.anchor, targets[0], causal_id, expected,
                                            binding.rule, run, path, start, end, rule_revision, scope_proof))
        if len(result) > 24:
            return ()
    return tuple(result)


def exact_run_step(event, steps, *, zone, readable_entities, readable_rules):
    """Return one exact match or none. Private context must remain server-side."""
    if (not isinstance(event, TimelineLightEvent) or event.zone != zone
            or event.user_initiated is not False or len(steps) > 24
            or event.entity not in readable_entities or not event.entity.startswith("light.")
            or not _ENTITY.fullmatch(event.entity)
            or not isinstance(event.event_id, str) or not _ID.fullmatch(event.event_id)
            or not isinstance(event.context, str) or not _ID.fullmatch(event.context)
            or (event.before, event.after) not in _LIGHT_TRANSITIONS
            or not isinstance(event.at, datetime) or event.at.utcoffset() is None):
        return None
    matches = []
    for step in steps:
        if (not isinstance(step, AttestedLightStep) or step.zone != zone
                or step.entity != event.entity or step.context != event.context
                or step.expected != event.after or step.rule not in readable_rules
                or not step.rule.startswith("automation.") or not _ENTITY.fullmatch(step.rule)
                or not _ID.fullmatch(step.run) or not _PATH.fullmatch(step.path)):
            continue
        if (not isinstance(step.started, datetime) or step.started.utcoffset() is None
                or not isinstance(step.ended, datetime) or step.ended.utcoffset() is None
                or not step.started <= event.at <= step.ended):
            continue
        matches.append(step)
    return matches[0] if len(matches) == 1 else None


@dataclass(frozen=True, slots=True)
class _Receipt:
    connection: object
    actor: str
    event: TimelineLightEvent
    step: AttestedLightStep
    expires: float


class TimelineReceipts:
    """Short-lived server-only references; no proof without a current recheck."""

    def __init__(self, *, clock=monotonic):
        self._clock = clock
        self._entries = {}

    def issue(self, connection, actor, event, steps, *, zone, readable_entities, readable_rules):
        if connection is None or not isinstance(actor, str) or not actor:
            return None
        step = exact_run_step(event, steps, zone=zone, readable_entities=readable_entities,
                              readable_rules=readable_rules)
        if step is None:
            return None
        now = self._clock()
        for token, row in tuple(self._entries.items()):
            if row.expires <= now:
                del self._entries[token]
        if len(self._entries) >= 128:
            return None
        token = token_urlsafe(24)
        self._entries[token] = _Receipt(connection, actor, event, step, now + 90)
        return token

    async def open(self, token, connection, actor, recheck):
        """Only for an authorized WS caller; callback must re-read source and scope.

        The callback returns an exact event/step pair, not presentation data.
        No field from the stored context or raw trace is emitted here.
        """
        if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_-]{32}", token):
            return None
        row = self._entries.get(token)
        if (row is None or row.connection is not connection or row.actor != actor
                or row.expires <= self._clock()):
            return None
        latest = await recheck(row.event, row.step)
        if (latest != (row.event, row.step) or row.expires <= self._clock()
                or self._entries.get(token) is not row):
            return None
        return {"status": "verified",
                "action": "turn_on" if row.event.after == "on" else "turn_off"}


def attach_timeline_receipts(report, verified_events, steps, *, receipts, connection, actor,
                             anchor, readable_entities, readable_rules):
    """Attach tokens to existing rows only, after trusted native verification.

    The presentation tuple is only an association to an already verified
    server row. It cannot establish causation or cause an out-of-scope read.
    """
    rows = report.get("timeline") if isinstance(report, Mapping) and report.get("zone") == anchor else None
    if not isinstance(rows, (list, tuple)) or len(rows) > 200 or len(verified_events) > 24:
        return report

    def row_key(row):
        if not isinstance(row, Mapping) or row.get("kind") != "Zustand":
            return None
        at, label = row.get("at"), row.get("label")
        return (at, label) if isinstance(at, str) and isinstance(label, str) else None

    index = {}
    for i, row in enumerate(rows):
        key = row_key(row)
        if key is not None:
            index.setdefault(key, []).append(i)
    candidates = {}
    for event in verified_events:
        if not isinstance(event, TimelineLightEvent) or not isinstance(event.at, datetime):
            continue
        key = (event.at.isoformat(), f"{event.entity}: {event.before} → {event.after}")
        if len(index.get(key, ())) == 1:
            candidates.setdefault(index[key][0], []).append(event)
    result = list(rows)
    for i, events in candidates.items():
        if len(events) != 1:
            continue
        token = receipts.issue(connection, actor, events[0], steps, zone=anchor,
                               readable_entities=readable_entities, readable_rules=readable_rules)
        if token is not None:
            result[i] = {**rows[i], "run_receipt": token}
    return {**report, "timeline": result}


def plan_timeline_probes(report, steps, *, anchor, readable_entities, readable_rules):
    """Use report rows to bound lookups; a planned probe is not a proof."""
    rows = report.get("timeline") if isinstance(report, Mapping) and report.get("zone") == anchor else None
    if not isinstance(rows, (tuple, list)) or len(rows) > 200 or len(steps) > 24:
        return ()
    planned = []
    for i, row in enumerate(rows):
        if not isinstance(row, Mapping) or row.get("kind") != "Zustand":
            continue
        at = row.get("at")
        try:
            at = datetime.fromisoformat(at) if isinstance(at, str) else None
        except ValueError:
            continue
        if at is None or at.utcoffset() is None:
            continue
        for step in steps:
            if (not isinstance(step, AttestedLightStep) or step.zone != anchor
                    or step.entity not in readable_entities or step.rule not in readable_rules
                    or step.expected not in ("on", "off") or not step.started <= at <= step.ended):
                continue
            before = "off" if step.expected == "on" else "on"
            if row.get("label") != f"{step.entity}: {before} → {step.expected}":
                continue
            planned.append(TimelineLightEvent(f"row_{i}_{len(planned)}", anchor, step.entity, at,
                                              step.context, before, step.expected, False))
            if len(planned) > 24:
                return ()
    return tuple(planned)

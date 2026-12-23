"""Normalize scoped Home Assistant state_changed records without inferring causes."""
from collections.abc import Mapping, Sequence, Set
from dataclasses import dataclass
from datetime import datetime
import re

from .zone_undo import Action, Snapshot


_SWITCH = {"light", "switch", "fan", "media_player", "input_boolean"}
_DISPLAY = _SWITCH | {"sensor", "binary_sensor", "timer", "automation", "script", "scene"}
_ID = re.compile(r"[a-z0-9_]+\.[a-z0-9_]+")


@dataclass(frozen=True)
class Evidence:
    timeline: tuple[dict, ...]
    actions: tuple[Action, ...]


def _time(value):
    try:
        if not isinstance(value, str):
            return None
        dt = datetime.fromisoformat(value)
        return dt if dt.utcoffset() is not None else None
    except ValueError:
        return None


def _state(row, entity):
    """Reject restore/reconnect placeholders or records without matching identity."""
    if not isinstance(row, Mapping) or row.get("entity_id") != entity:
        return None
    value, attrs = row.get("state"), row.get("attributes")
    if not isinstance(value, str) or not value or not isinstance(attrs, Mapping):
        return None
    if attrs.get("restored") or attrs.get("assumed_state"):
        return None
    return value


def _snapshot(row, entity, trusted_revisions):
    value = _state(row, entity)
    if value not in {"on", "off"}:
        return None
    # last_updated/context are evidence, not an atomic revision. The guarded
    # adapter must opt in with independently verified ordered-source tokens.
    stamp = row.get("last_updated")
    context = row.get("context")
    if not _time(stamp) or not isinstance(context, Mapping):
        return None
    key = context.get("id")
    if not isinstance(key, str) or not key or len(key) > 160:
        return None
    revision = trusted_revisions.get((entity, stamp, key))
    if not isinstance(revision, str) or not revision:
        return None
    result = Snapshot(revision, value, row["attributes"].get("brightness") if value == "on" else None)
    return result if result.valid() else None


def normalize_zone_events(
    zone: str,
    records: Sequence[Mapping],
    readable_entities: Set[str],
    *,
    undo_lights: Set[str] = frozenset(),
    trusted_revisions: Mapping[tuple[str, str, str], str] | None = None,
) -> Evidence:
    """Bounded adapter for native state_changed records; feed a scoped window.

    Actions reflect observed off/on transitions, not a command, user identity,
    or causal relationship. Undo snapshots are absent by default. Configuration
    or label-based guesses never grant scope. Input should be server-authorized.
    """
    revisions = trusted_revisions or {}
    timeline, actions = [], []
    seen = set()
    for event in records[:4000]:
        if not isinstance(event, Mapping) or event.get("event_type") != "state_changed":
            continue
        data = event.get("data")
        at = _time(event.get("time_fired"))
        if not isinstance(data, Mapping) or not at:
            continue
        entity = data.get("entity_id")
        if not isinstance(entity, str) or not _ID.fullmatch(entity) or entity not in readable_entities:
            continue
        domain = entity.partition(".")[0]
        if domain not in _DISPLAY:
            continue
        old, new = data.get("old_state"), data.get("new_state")
        before, after = _state(old, entity), _state(new, entity)
        if not after or before == after:
            continue
        identity = (entity, at, before, after)
        if identity in seen:
            continue
        seen.add(identity)
        kind = {"sensor": "Sensor", "binary_sensor": "Sensor", "timer": "Zeitgeber"}.get(domain, "Zustand")
        timeline.append((at, {"at": at.isoformat(), "kind": kind, "label": f"{entity}: {before or '—'} → {after}"}))
        if domain not in _SWITCH or {before, after} != {"on", "off"}:
            continue
        old_snap = new_snap = None
        if domain == "light" and entity in undo_lights and revisions:
            old_stamp, new_stamp = _time(old.get("last_updated")), _time(new.get("last_updated"))
            if old_stamp and new_stamp and old_stamp < new_stamp <= at:
                old_snap = _snapshot(old, entity, revisions)
                new_snap = _snapshot(new, entity, revisions)
            if not old_snap or not new_snap or old_snap.revision == new_snap.revision:
                old_snap = new_snap = None
        action_id = f"{entity}|{at.isoformat()}|{before}>{after}"
        actions.append(Action(action_id, zone, entity, at, old_snap, new_snap))
    timeline.sort(key=lambda pair: pair[0], reverse=True)
    actions.sort(key=lambda row: row.at, reverse=True)
    # A same-device event tie is presentation-only; it must never be treated
    # as a reliable reversible sequence.
    event_times = set()
    ambiguous = set()
    for row in actions:
        identity = (row.entity, row.at)
        if identity in event_times:
            ambiguous.add(identity)
        event_times.add(identity)
    actions = [Action(row.id,row.zone,row.entity,row.at,None,None)
               if (row.entity,row.at) in ambiguous else row for row in actions]
    return Evidence(tuple(item for _, item in timeline[:200]), tuple(actions[:5]))


def observed_habitus_summary(zone, history, readable_entities, start, end, include_patterns=False):
    """Observed state transitions from the same authorized Recorder window.

    Never treats an enabled rule, missing event, or temporal proximity as
    action provenance. A beginning sample is not an observed transition;
    unknown/assumed/restored values and ambiguous timestamps break continuity.
    Counts are light *entity* transitions, not physical lights (groups may
    appear in the existing read scope). No raw state or context is emitted.
    Entity IDs appear only in the explicitly identity-bound pattern extension.
    """
    if (not isinstance(zone, str) or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,128}', zone)
            or zone not in readable_entities or start.utcoffset() is None
            or end.utcoffset() is None or end <= start):
        return None
    lights = sorted(entity for entity in readable_entities
                    if isinstance(entity, str) and re.fullmatch(r'light\.[a-z0-9_]{1,128}', entity))
    if not lights or len(lights) > 127:
        return None
    edges = {}
    incomplete = 0
    gaps = {}
    total = 0
    for entity in [zone, *lights]:
        series = history.get(entity, ())
        total += len(series)
        if total > 4000:
            raise ValueError('Zone history exceeded bound')
        # Ties are ambiguous even when the displayed state is identical.
        by_time = {}
        for row in series:
            when = row.last_changed
            if when.utcoffset() is None:
                raise ValueError('Invalid Recorder timestamp')
            if when >= end:
                continue
            attrs = row.attributes
            value = row.state if (getattr(row, 'entity_id', entity) == entity
                                  and isinstance(attrs, Mapping)
                                  and not (attrs.get('restored') or attrs.get('assumed_state'))
                                  and row.state in {'on', 'off'}) else None
            by_time[when] = value if when not in by_time else None
        prior = None
        seeded = False
        gap = False
        transitions = []
        for when, value in sorted(by_time.items()):
            if when <= start:
                seeded = value is not None
            elif value is None:
                gap = True
            elif prior is not None and prior != value:
                transitions.append((when, value))
            # Keep invalidation times to close any open presence interval.
            if when > start and value is None:
                transitions.append((when, None))
            prior = value
        gaps[entity] = not seeded or gap
        if gaps[entity]:
            incomplete += 1
        edges[entity] = transitions
    starts = []
    active = None
    for when, value in edges[zone]:
        if active is not None:
            starts.append((active, when))
            active = None
        if value == 'on':
            active = when
    if active is not None:
        starts.append((active, end))
    hits = set()
    light_ons = 0
    near = 0
    patterns = []
    for entity in lights:
        entity_hits = set()
        entity_ons = entity_near = 0
        for when, value in edges[entity]:
            if value != 'on':
                continue
            light_ons += 1
            entity_ons += 1
            for index, (arrival, stop) in enumerate(starts):
                if arrival < when < stop and (when - arrival).total_seconds() <= 120:
                    hits.add(index)
                    entity_hits.add(index)
                    near += 1
                    entity_near += 1
                    break
        if include_patterns is True and len(lights) <= 31:
            patterns.append({'entity': entity, 'light_ons': entity_ons,
                             'near_light_ons': entity_near,
                             'arrival_starts_with_near_light_on': len(entity_hits),
                             'light_series_known_gap': gaps[entity]})
    summary = {'schema': 'pilotsuite/habitus-observed-recorder/1',
            'source': 'ha_recorder', 'start': start.isoformat(), 'end': end.isoformat(),
            'light_entities': len(lights), 'series_with_known_gaps': incomplete,
            'presence_starts': len(starts), 'light_ons': light_ons,
            'starts_with_near_light_on': len(hits), 'near_light_ons': near,
            'coverage_confirmed': False, 'origin': 'unknown'}
    if include_patterns is True and len(lights) <= 31:
        summary['light_patterns'] = {'schema': 'pilotsuite/habitus-arrival-light-patterns/1',
                                     'arrival_series_known_gap': gaps[zone],
                                     'lights': patterns}
    return summary


def recorder_zone_activity(zone, history, readable_entities, start, end):
    """Adapt snapshots into scoped observed transitions; never infer Undo safety."""
    records = []
    count = 0

    def snapshot(row, entity):
        return {'entity_id': entity, 'state': row.state, 'attributes': row.attributes}

    for entity in sorted(readable_entities):
        prior = None
        for row in sorted(history.get(entity, ()), key=lambda row: row.last_changed):
            count += 1
            if count > 4000:
                raise ValueError('Zone history exceeded bound')
            when = row.last_changed
            if when >= end:
                continue
            current = snapshot(row,entity)
            if prior is not None and when > start:
                records.append({'event_type':'state_changed','time_fired':when.isoformat(),
                                'data':{'entity_id':entity,'old_state':prior,'new_state':current}})
            prior = current
    evidence = normalize_zone_events(zone,records,readable_entities)
    return {
        'zone':zone,'revision':end.isoformat(),'timeline':list(evidence.timeline),
        'habitus_observed':observed_habitus_summary(zone,history,readable_entities,start,end),
        'actions':[{'id':row.id,'at':row.at.isoformat(),
                    'label':row.entity+' · '+('Aus → Ein' if row.id.endswith('off>on') else 'Ein → Aus'),
                    'reversible':False,'reason':'Recorder-Eintrag ohne sicheren Rückgängig-Nachweis'}
                   for row in evidence.actions],
    }

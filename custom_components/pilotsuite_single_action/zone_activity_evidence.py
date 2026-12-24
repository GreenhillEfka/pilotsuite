"""Normalize scoped Home Assistant state_changed records without inferring causes."""
from collections import Counter
from collections.abc import Mapping, Sequence, Set
from dataclasses import dataclass
from datetime import datetime, timezone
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


_SENSOR_REPORT_ID = re.compile(r"(?:sensor|binary_sensor)\.[a-z0-9_]{1,128}")
_SENSOR_REPORT_STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}"
                                  r"(?:\.[0-9]{1,6})?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])")
_SENSOR_REPORT_FIELDS = ("last_changed", "last_updated", "last_reported")


def project_sensor_report_times(entity, row, readable_entities, *, evaluated_at):
    """Pure projection of exact scoped *HA state-machine* timestamps.

    A read-scope caller supplies the current serialized State (no history).
    State changes, attribute updates and repeated reports are independent;
    none proves a fresh physical measurement, sensor health or coverage.
    Missing/invalid/conflicting fields stay null and are never substituted.
    """
    if (not isinstance(entity, str) or not _SENSOR_REPORT_ID.fullmatch(entity)
            or not isinstance(readable_entities, Set) or entity not in readable_entities
            or not isinstance(evaluated_at, datetime)):
        return None
    try:
        if evaluated_at.utcoffset() is None:
            return None
        evaluation = evaluated_at.isoformat()
    except (ValueError, TypeError, OverflowError):
        return None
    result = {"schema": "pilotsuite/sensor-report-times/1",
              "basis": "ha_state_machine_timestamps_only",
              "entity": entity, "evaluated_at": evaluation,
              "state_status": "unknown", "time_status": "unknown",
              **dict.fromkeys(_SENSOR_REPORT_FIELDS)}
    value = _state(row, entity)
    if (not value or not value.strip() or value != value.strip() or value == "unknown"
            or (entity.startswith("binary_sensor.") and value not in ("on", "off", "unavailable"))):
        return result
    # Malformed restore/assumption flags are not affirmative stock evidence.
    attrs = row["attributes"]
    if any(key in attrs and attrs[key] is not False for key in ("restored", "assumed_state")):
        return result
    result["state_status"] = "unavailable" if value == "unavailable" else "reported"
    times = {}
    for key in _SENSOR_REPORT_FIELDS:
        raw = row.get(key)
        if not isinstance(raw, str) or len(raw) > 64 or not _SENSOR_REPORT_STAMP.fullmatch(raw):
            continue
        try:
            stamp = _time(raw)
            if stamp is not None and stamp <= evaluated_at:
                times[key] = stamp
        except (ValueError, TypeError, OverflowError):
            continue
    # Check every ordered pair against the original parsed set, even if the
    # intermediate field is missing. Both sides of any conflict are withheld.
    conflicts = set()
    for i, left in enumerate(_SENSOR_REPORT_FIELDS):
        for right in _SENSOR_REPORT_FIELDS[i + 1:]:
            if left in times and right in times and times[left] > times[right]:
                conflicts.update((left, right))
    kept = {key: stamp.isoformat() for key, stamp in times.items() if key not in conflicts}
    result.update(kept)
    result["time_status"] = "observed" if len(kept) == 3 else ("partial" if kept else "unknown")
    return result



def project_zone_sensor_report_times(anchor, listing, sources, *, registry_lookup, can_read, evaluated_at):
    """Snapshot exact assigned sensor reports already captured by the final workspace read.

    The caller supplies the existing registry counts and State objects; this
    function performs no HA State lookup, history read or service. Coverage
    describes only the admitted roster, never the number of healthy sensors.
    """
    if (not isinstance(anchor,str) or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}",anchor)
            or not isinstance(listing,Mapping) or not isinstance(sources,Mapping)
            or not isinstance(evaluated_at,datetime) or not can_read(anchor)):
        return None
    try:
        if evaluated_at.utcoffset() is None:return None
        evaluation=evaluated_at.astimezone(timezone.utc).isoformat(timespec="microseconds")
    except (ValueError,TypeError,OverflowError):
        return None
    ids,entities=sources.get("ids"),sources.get("entities")
    owner=registry_lookup(anchor)
    def exact_row(row,entity):
        identity=getattr(row,"id",None)
        return (isinstance(identity,str) and re.fullmatch(r"[a-f0-9]{32}",identity)
                and isinstance(ids,Mapping) and ids.get(identity)==1
                and isinstance(entities,Mapping) and entities.get(entity)==1
                and getattr(row,"entity_id",None)==entity and registry_lookup(entity) is row
                and not getattr(row,"disabled",True) and not getattr(row,"hidden_by",True))
    if (not exact_row(owner,anchor) or getattr(owner,"domain",None)!="binary_sensor"
            or "habitus_zone" not in getattr(owner,"labels",())
            or listing.get("visual_id")!="registry:"+owner.id):
        return None
    sensors,membership=listing.get("sensors"),listing.get("label_membership")
    if not isinstance(sensors,Mapping) or not isinstance(membership,Mapping):
        return None
    rows,members,captured=sensors.get("items"),membership.get("items"),sources.get("rows")
    result={"schema":"pilotsuite/zone-sensor-report-times/1","basis":"ha_state_machine_timestamps_only",
            "anchor":anchor,"owner_registry_id":owner.id,"evaluated_at":evaluation,
            "coverage":"partial_authorized_roster","truncated":False,"items":[]}
    result["truncated"]=(sensors.get("truncated") is True or membership.get("truncated") is True
                         or any(isinstance(value,list) and len(value)>512 for value in (rows,members,captured)))
    if (result["truncated"] or sensors.get("truncated") is not False or membership.get("truncated") is not False
            or not isinstance(rows,list) or not isinstance(members,list) or not isinstance(captured,list)):
        return result
    if any(not isinstance(row,Mapping) or not isinstance(row.get("entity"),str) for row in rows+members):
        return result
    if any(not isinstance(item,tuple) or len(item)!=2 for item in captured):return result
    roster=Counter(row["entity"] for row in rows)
    roster_by_id={row["entity"]:row for row in rows}
    member_counts=Counter(row["entity"] for row in members)
    member_by_id={row["entity"]:row for row in members}
    captured_counts=Counter(entity for row,_ in captured
                            if isinstance((entity:=getattr(row,"entity_id",None)),str))
    scope=set(roster)
    for row,state in captured:
        entity=getattr(row,"entity_id",None)
        if (not isinstance(entity,str) or not _SENSOR_REPORT_ID.fullmatch(entity) or entity==anchor
                or roster[entity]!=1 or member_counts[entity]!=1 or captured_counts[entity]!=1
                or not exact_row(row,entity) or getattr(row,"domain",None)!=entity.split(".",1)[0]
                or not can_read(entity)):
            continue
        member=member_by_id[entity];tags=member.get("label_ids")
        if (member.get("relation") not in ("assignment","shared_assignment")
                or not isinstance(tags,list) or len(tags)!=1 or not isinstance(tags[0],str)
                or tags[0] not in getattr(owner,"labels",()) or tags[0] not in getattr(row,"labels",())):
            continue
        payload=None
        if state is None and roster_by_id[entity].get("state")!="unknown":continue
        if state is not None:
            if getattr(state,"entity_id",None)!=entity:continue
            attrs=getattr(state,"attributes",None)
            if isinstance(attrs,Mapping):
                value=getattr(state,"state",None) if not attrs.get("restored") and not attrs.get("assumed_state") else "unknown"
                if roster_by_id[entity].get("state")!=(value[:96] if isinstance(value,str) else "unknown"):continue
                # The projector consumes only the existing state validity
                # markers and times. Never emit state value or attributes.
                payload={"entity_id":entity,"state":getattr(state,"state",None),
                         "attributes":{key:attrs[key] for key in ("restored","assumed_state") if key in attrs}}
                for field in _SENSOR_REPORT_FIELDS:
                    value=getattr(state,field,None)
                    if isinstance(value,datetime):
                        try:payload[field]=value.isoformat()
                        except (TypeError,ValueError,OverflowError):pass
        projection=project_sensor_report_times(entity,payload,scope,evaluated_at=evaluated_at)
        if projection is None:continue
        item={"entity":entity,"registry_id":row.id,"state_status":projection["state_status"],
              "time_status":projection["time_status"],**dict.fromkeys(_SENSOR_REPORT_FIELDS)}
        count=0
        for field in _SENSOR_REPORT_FIELDS:
            if projection[field] is not None:
                try:
                    item[field]=datetime.fromisoformat(projection[field]).astimezone(timezone.utc).isoformat(timespec="microseconds")
                    count+=1
                except (TypeError,ValueError,OverflowError):pass
        item["time_status"]="observed" if count==3 else "partial" if count else "unknown"
        result["items"].append(item)
    result["items"].sort(key=lambda row:row["entity"])
    if len(result["items"])==len(rows):result["coverage"]="complete_authorized_roster"
    return result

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

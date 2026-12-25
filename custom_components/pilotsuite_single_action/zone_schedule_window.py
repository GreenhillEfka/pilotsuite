"""Read-only, bounded stock Schedule state-window projection."""
from datetime import datetime, time, timedelta, timezone
import re

DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
RESERVED = {"next_event", "editable", "restored", "assumed_state", "friendly_name", "icon",
            "device_class", "entity_picture", "supported_features", "state", "entity_id", "unique_id"}
UTC = timezone.utc

def schedule_window(config, now, state, next_event):
    """Distinguish a stock boundary from a binary state transition.

    Ambiguous wall-clock arithmetic is deliberately unavailable, including
    any offset transition before the proposed binary change.
    """
    if not isinstance(config, dict) or set(config) != set(DAYS) or state not in ("on", "off"):
        return None
    if not isinstance(now, datetime) or now.utcoffset() is None:
        return None
    def safe(dt):
        return (dt.replace(fold=0).utcoffset() == dt.replace(fold=1).utcoffset()
                and dt.utcoffset() == now.utcoffset()
                and dt.astimezone(UTC).astimezone(now.tzinfo).replace(tzinfo=None) == dt.replace(tzinfo=None))
    if not safe(now):
        return None
    days = {}
    count = 0
    for day, entries in config.items():
        if not isinstance(entries, list):
            return None
        intervals = []
        for entry in entries:
            count += 1
            if count > 128 or not isinstance(entry, dict) or not {"from", "to"} <= entry.keys() or set(entry) - {"from", "to", "data"}:
                return None
            a, b = entry["from"], entry["to"]
            data = entry.get("data", {})
            if (not isinstance(a, time) or not isinstance(b, time) or a.tzinfo is not None or b.tzinfo is not None
                    or a.fold or b.fold or not a < b or not isinstance(data, dict) or RESERVED & data.keys()):
                return None
            intervals.append((a, b))
        intervals.sort()
        if any(a < old_b for (_, old_b), (a, _) in zip(intervals, intervals[1:])):
            return None
        days[day] = intervals
    if not count:
        return {"state": state, "next_state": None, "next_change": None, "valid_until": (now + timedelta(minutes=5)).astimezone(UTC)} if state == "off" and next_event is None else None
    intervals = []
    boundaries = []
    for day in range(9):
        date = now.date() + timedelta(days=day)
        for a,b in days[DAYS[date.weekday()]]:
            start = datetime.combine(date,a,now.tzinfo)
            end = (datetime.combine(date+timedelta(days=1),time.min,now.tzinfo) if b == time.max
                   else datetime.combine(date,b,now.tzinfo))
            intervals.append((start,end))
            boundaries.extend(x for x in (start,end) if x > now)
    if not boundaries or not isinstance(next_event, datetime) or next_event.utcoffset() is None:
        return None
    first = min(boundaries)
    if not safe(first) or first.astimezone(UTC) != next_event.astimezone(UTC):
        return None
    merged = []
    for a,b in intervals:
        if merged and a == merged[-1][1]:
            merged[-1] = (merged[-1][0],b)
        else:
            merged.append((a,b))
    active = next((b for a,b in merged if a <= now < b),None)
    if (active is not None) != (state == "on"):
        return None
    change = active if active else next((a for a,_ in merged if a > now),None)
    # Continuous full-week schedule, or outside proven interval horizon:
    # omit prediction rather than inventing a change at the generated horizon.
    if change is not None and change > now+timedelta(days=7):
        change = None
    if change is None:
        return None
    # Check every local hour plus all configured boundaries up to the change.
    probe = now
    while probe < change:
        if not safe(probe):
            return None
        probe += timedelta(hours=1)
    if not safe(change) or any(not safe(boundary) for boundary in boundaries if boundary <= change):
        return None
    return {"state": state,"next_state":"off" if state=="on" else "on","next_change":change.astimezone(UTC),
            "valid_until":min(first,now+timedelta(minutes=5)).astimezone(UTC)}


def project_zone_schedule_windows(hass, anchor, context, *, user, registry, policy_read, now, stock_component, stock_type):
    """Use only the final existing registry pass; no service or async read."""
    rows, owners, tags, entity_counts, registry_counts, owner = context
    if (not owner or not owner.area_id or len(rows)>16 or len(tags)!=1 or not isinstance(owner.id,str)
            or not re.fullmatch(r"[a-f0-9]{32}",owner.id) or registry_counts.get(owner.id)!=1 or entity_counts.get(anchor)!=1):
        return None
    tag=next(iter(tags))
    if owners.get(tag)!={owner.id}:
        return None
    items=[]
    for row in rows:
        claimed=set(row.labels)&owners.keys()
        if (claimed!={tag} or row.disabled or row.hidden_by or row.platform!="schedule" or row.device_id
                or row.area_id and row.area_id!=owner.area_id or not isinstance(row.id,str)
                or not re.fullmatch(r"[a-f0-9]{32}",row.id) or registry_counts.get(row.id)!=1
                or entity_counts.get(row.entity_id)!=1 or registry.async_get(row.entity_id) is not row
                or not user.permissions.check_entity(row.entity_id,policy_read)):
            continue
        entity=stock_component.get_entity(row.entity_id)
        if (type(entity) is not stock_type or entity.hass is not hass or entity.entity_id!=row.entity_id
                or entity.unique_id!=row.unique_id or entity.registry_entry is not row or not row.unique_id):
            continue
        state=hass.states.get(row.entity_id)
        if (not state or state.entity_id!=row.entity_id or "next_event" not in state.attributes
                or any(key in state.attributes and state.attributes[key] is not False for key in ("restored","assumed_state"))):
            continue
        w=schedule_window(entity.get_schedule(),now,state.state,state.attributes.get("next_event"))
        if w is None:
            continue
        items.append({"entity":row.entity_id,"registry_id":row.id,"tag":tag,"name":state.name[:160],
                      "state":w["state"],"next_state":w["next_state"],
                      "next_change":w["next_change"].isoformat() if w["next_change"] else None,
                      "valid_until":w["valid_until"].isoformat(),"stock_boundary":
                      state.attributes["next_event"].astimezone(UTC).isoformat() if state.attributes.get("next_event") else None})
    return {"schema":"pilotsuite/zone-schedule-windows/1","anchor":anchor,"owner_registry_id":owner.id,
            "evaluated_at":now.astimezone(UTC).isoformat(),"items":sorted(items,key=lambda row:row["entity"])} if items else None

"""One selected, currently visible direct HA member. No inferred device actions."""
from collections import Counter
from datetime import datetime, timezone
from decimal import Decimal
import math
import re
import time

from brain_layout import valid_anchors


def anchor_labels(rows, marker):
    """A second label may just be a tag. Use the existing HA area assignment to tell."""
    labels = {row["label_id"] for row in rows["labels"]}
    areas = {row["area_id"]: row for row in rows["areas"]}
    devices = {row["id"]: row for row in rows["devices"]}
    roots = [r for r in rows["entities"] if r["entity_id"].startswith("binary_sensor.")
             and isinstance(r.get("labels"), list) and marker in r["labels"]]
    claims = Counter(tag for r in roots for tag in set(r["labels"]) - {marker})
    admitted = {}
    for r in roots:
        tags = set(r["labels"]) - {marker}
        if len(tags)+1 != len(r["labels"]):
            continue
        area_id = r.get("area_id") or devices.get(r.get("device_id"), {}).get("area_id")
        area = areas.get(area_id)
        if area is not None and "labels" in area:
            if not isinstance(area["labels"], list):
                continue
            tags &= set(area["labels"]) & labels
            # Physical subareas can share one zone label. Require a single
            # match on the anchor's own area and a unique anchor below.
            if len(tags) != 1:
                continue
        elif any("labels" in a for a in areas.values()):
            continue
        # Older snapshots without area-label metadata can only name one direct label.
        if len(tags) == 1 and claims[next(iter(tags))] == 1 and tags <= labels:
            admitted[r["entity_id"]] = next(iter(tags))
    return admitted, len(roots) != len(admitted)


def candidates(rows, marker):
    anchors = valid_anchors(rows, marker)
    states = {s["entity_id"]: s for s in rows["states"]}
    result = {}
    for r in rows["entities"]:
        rid = r.get("id")
        eid = r["entity_id"]
        if (marker in r["labels"] or not isinstance(rid, str) or not re.fullmatch(r"[a-f0-9]{32}",rid)
                or not re.fullmatch(r"[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}",eid)):
            continue
        attrs = states[eid].get("attributes", {})
        unit = attrs.get("unit_of_measurement")
        if not (isinstance(unit,str) and 0 < len(unit) <= 64 and unit == unit.strip()):
            unit = None
        for z, tag in anchors:
            if tag in r["labels"]:
                result[z, tag, "registry:"+rid, eid] = (r.get("device_id"), r.get("platform"), unit)
    return result


def selection(request, layout):
    keys = ("zone_id", "label_id", "member_id", "entity_id")
    if (layout is None or time.monotonic() >= layout.until or not isinstance(request,dict)
            or set(request) != {"ref", *keys} or request["ref"] != layout.ref
            or not all(isinstance(request[k],str) for k in keys)):
        return None
    key = tuple(request[k] for k in keys)
    return (key, layout.members[key]) if key in layout.members else None


def period(eid):
    end = time.time_ns() // 1000
    start = end - 7200 * 1000000

    def stamp(us):
        sec, micro = divmod(us, 1000000)
        return datetime.fromtimestamp(sec, timezone.utc).replace(microsecond=micro).isoformat()

    return (dict(start_us=start, end_us=end),
            dict(start_time=stamp(start),end_time=stamp(end),entity_ids=[eid],
                 include_start_time_state=False, minimal_response=False,
                 no_attributes=False, significant_changes_only=False))


def reading(row, unit):
    state = row.get("s")
    attrs = row.get("a")
    if state in ("unknown","unavailable"):
        return state, None
    if (not isinstance(attrs, dict) or attrs.get("unit_of_measurement") != unit
            or any(attrs.get(k, False) is not False for k in ("restored","assumed_state"))
            or not isinstance(state, str) or len(state) > 96
            or not re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?",state)):
        return "missing", None
    value = float(state)
    if not math.isfinite(value) or (value == 0 and any(x in "123456789" for x in state.lower().split("e")[0])):
        return "missing", None
    return "recorded", value


def series(data, eid, unit, window):
    if not isinstance(data, dict) or not data.keys() <= {eid}:
        raise ValueError
    rows = data.get(eid, [])
    if not isinstance(rows, list) or len(rows) > 1500:
        raise ValueError
    stamps = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError
        lu = row.get("lu")
        if (type(lu) not in (int,float) or not 0 <= lu <= 9007199254
                or row.get("entity_id",eid) != eid):
            raise ValueError
        stamp = int(round(Decimal(str(lu)) * 1000000))
        if not window["start_us"] <= stamp <= window["end_us"]:
            raise ValueError
        point = reading(row, unit)
        if stamp in stamps and stamps[stamp] != point:
            point = ("missing", None)
        stamps[stamp] = point
    samples = [dict(timestamp_us=t,status=status,value=value,unit=unit if status=="recorded" else None)
               for t,(status,value) in sorted(stamps.items())]
    return dict(status="history",entity_id=eid,unit=unit,window=window,samples=samples)

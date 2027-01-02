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


# A house comparison is a deliberately selected aggregate in the owner's
# short-lived read layout. The leaves are derived on the server, not from
# arbitrary submitted entity IDs. This is a comparison of TODAY's selection.
def comparison_binding(context, request):
    if (not isinstance(request, dict) or set(request) != {"entity_id","member_id","revision"}
            or not all(isinstance(v,str) for v in request.values())
            or not isinstance(context, dict) or context.get("schema") != 1):
        return None
    pool = context.get("lux_candidates")
    if not isinstance(pool,list) or len(pool)>96:
        return None
    by_id={r.get("entity_id"):r for r in pool if isinstance(r,dict)}
    if len(by_id)!=len(pool):
        return None
    group=by_id.get(request["entity_id"],{})
    keys=("entity_id","member_id","revision")
    def valid(row):
        return (isinstance(row,dict)
                and isinstance(row.get("entity_id"),str) and re.fullmatch(r"sensor\.[a-z0-9_]{1,192}",row["entity_id"])
                and isinstance(row.get("member_id"),str) and re.fullmatch(r"registry:[a-f0-9]{32}",row["member_id"])
                and isinstance(row.get("revision"),str) and re.fullmatch(r"[a-f0-9]{64}",row["revision"]))
    if (not valid(group) or any(group[k]!=request[k] for k in keys)
            or group.get("kind")!="aggregate" or group.get("sources_complete") is not True):
        return None
    refs=group.get("source_ids")
    if (not isinstance(refs,list) or not 2<=len(refs)<=8 or not all(isinstance(x,str) for x in refs)
            or len(set(refs))!=len(refs) or request["entity_id"] in refs):
        return None
    leaves=[by_id.get(eid,{}) for eid in sorted(refs)]
    if not all(valid(row) and row.get("kind")=="sensor" for row in leaves):
        return None
    rows=[group,*leaves]
    if len({r["member_id"] for r in rows})!=len(rows):
        return None
    return tuple(tuple(r[k] for k in keys) for r in rows)


def _source_comparison_series(raw,ids,aggregate,unit,window,names):
    if not isinstance(raw,dict) or not raw.keys()<=set(ids):
        raise ValueError
    bounds={"lx":(0,1e100),"°C":(-273.15,1e6),"°F":(-459.67,1e6),"%":(0,100)}
    if unit not in bounds:
        raise ValueError
    low,high=bounds[unit]
    readings={}
    for eid in ids:
        result=series({eid:raw.get(eid,[])},eid,unit,window)
        for point in result["samples"]:
            if point["status"]=="recorded" and not low<=point["value"]<=high:
                point.update(status="missing",value=None,unit=None)
        readings[eid]=dict(entity_id=eid,name=names[eid],samples=result["samples"])
    return dict(status="history_comparison",unit=unit,window=window,basis="today_sources",
                aggregate=aggregate,native=readings[ids[0]],sources=[readings[eid] for eid in ids[1:]])


def comparison_series(raw,binding,window,context):
    ids=[row[0] for row in binding]
    names={row["entity_id"]:row["name"] for row in context["lux_candidates"]}
    return _source_comparison_series(raw,ids,dict(zip(("entity_id","member_id","revision"),binding[0])),
                                     "lx",window,names)


def zone_climate_comparison_series(raw,record,window):
    ids=[record["entity_id"],*record["source_ids"]]
    if (record.get("unit") not in ("°C","°F","%") or len(set(ids))!=len(ids) or not 3<=len(ids)<=9):
        raise ValueError
    return _source_comparison_series(raw,ids,{k:record[k] for k in ("entity_id","member_id","revision")},
                                     record["unit"],window,{eid:eid for eid in ids})


# A climate record's State is its HVAC mode, never a temperature. Both
# native attributes must come from the selected recorder row and its unit.
def climate_unit(rows,eid):
    if not eid.startswith("climate."):
        return None
    matching=[r for r in rows["states"] if r.get("entity_id")==eid]
    if len(matching)!=1:
        return None
    a=matching[0].get("attributes")
    if not isinstance(a,dict):
        return None
    unit=a.get("temperature_unit")
    return unit if unit in ("°C","°F") and a.get("unit_of_measurement",unit)==unit else None


def climate_series(data,eid,unit,window):
    if unit not in ("°C","°F") or not isinstance(data,dict) or not data.keys() <= {eid}:
        raise ValueError
    rows=data.get(eid,[])
    if not isinstance(rows,list) or len(rows)>1500:
        raise ValueError
    def number(x):
        return x if type(x) in (int,float) and (-273.15 if unit=="°C" else -459.67)<=x<=1e6 and math.isfinite(x) else None
    def empty(status="missing"):
        return dict(status=status,mode=None,actual=None,target=None,target_low=None,target_high=None)
    def values(row):
        mode=row.get("s")
        if mode in ("unknown","unavailable"):
            return empty(mode)
        a=row.get("a")
        if (mode not in ("heat","cool","auto","off","dry","fan_only","heat_cool")
                or not isinstance(a,dict) or a.get("temperature_unit")!=unit or
                a.get("unit_of_measurement",unit)!=unit or any(a.get(k,False) is not False for k in ("restored","assumed_state"))):
            return empty()
        actual=number(a.get("current_temperature"))
        target=number(a.get("temperature"))
        low=high=None
        if a.get("target_temp_low") is not None or a.get("target_temp_high") is not None:
            target=None
            lo,hi=number(a.get("target_temp_low")),number(a.get("target_temp_high"))
            if lo is not None and hi is not None and lo<=hi:
                low,high=lo,hi
        if all(v is None for v in (actual,target,low,high)):
            return empty()
        return dict(status="recorded",mode=mode,actual=actual,target=target,target_low=low,target_high=high)
    stamps={}
    for row in rows:
        if not isinstance(row,dict):
            raise ValueError
        lu=row.get("lu")
        if (type(lu) not in (int,float) or not 0<=lu<=9007199254 or row.get("entity_id",eid)!=eid):
            raise ValueError
        stamp=int(round(Decimal(str(lu))*1000000))
        if not window["start_us"]<=stamp<=window["end_us"]:
            raise ValueError
        point=values(row)
        if stamp in stamps and stamps[stamp]!=point:
            point=empty()
        stamps[stamp]=point
    return dict(status="history_climate",entity_id=eid,unit=unit,window=window,
                samples=[dict(timestamp_us=t,**point) for t,point in sorted(stamps.items())])

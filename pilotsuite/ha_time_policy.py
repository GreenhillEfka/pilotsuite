"""One read-only native time-source census and a wall-clock draft resolver.

No scheduler, no persisted settings, no inferred phase names or HA writes.
Observed dated ToD intervals are not the recurring configuration.
"""
from datetime import datetime, date, time, timedelta, timezone
from hashlib import sha256
import json
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

PHASES=frozenset(("morgen","vormittag","mittag","nachmittag","tag","abend","nacht"))
MODULES=frozenset(("presence","light","lux","time","mood","climate","soundcloud","heating","plan"))
DAY=86400
MAX_SOURCES=96

def digest(value):
    return sha256(json.dumps(value,sort_keys=True,allow_nan=False).encode()).hexdigest()

def clock(value):
    if not isinstance(value,str) or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?",value):
        raise ValueError("invalid clock")
    t=time.fromisoformat(value)
    return t.hour*3600+t.minute*60+t.second

def display(n):
    n%=DAY
    return f"{n//3600:02}:{n%3600//60:02}:{n%60:02}"

def observed_iso(value):
    if not isinstance(value,str) or len(value)>64:
        return None
    try:
        dt=datetime.fromisoformat(value)
        return dt if dt.tzinfo is not None and dt.utcoffset() is not None else None
    except (ValueError,TypeError,OverflowError):
        return None

def time_sources(raw):
    """Use only the already-authorized owner inventory, no extra query on open."""
    entities=raw["entities"]
    states={s["entity_id"]:s for s in raw["states"]}
    areas={a["area_id"]:a for a in raw["areas"]}
    devices={d["id"]:d for d in raw["devices"]}
    out=[]
    for row in entities:
        eid=row["entity_id"]
        platform=row.get("platform")
        if not ((platform=="tod" and eid.startswith("binary_sensor.")) or
                (platform=="input_datetime" and eid.startswith("input_datetime."))):
            continue
        if not re.fullmatch(r"(?:binary_sensor|input_datetime)\.[a-z0-9_]{1,192}",eid):
            continue
        rid=row.get("id")
        if (not isinstance(rid,str) or not re.fullmatch(r"[a-f0-9]{32}",rid)
                or row.get("hidden_by",True) is not None or row.get("disabled_by",True) is not None
                or len(out)>=MAX_SOURCES):
            continue
        state=states.get(eid,{})
        attrs=state.get("attributes") or {}
        if not isinstance(attrs,dict):
            attrs={}
        available=not any(attrs.get(k,False) is not False for k in ("restored","assumed_state"))
        area=row.get("area_id") or devices.get(row.get("device_id"),{}).get("area_id")
        if area not in areas:area=None
        name=next((x for x in (attrs.get("friendly_name"),row.get("name"),row.get("original_name"))
                    if isinstance(x,str) and 0<len(x)<=160 and x.isprintable()),eid)
        a,b,v=None,None,None
        if platform=="tod":
            kind="tod";origin="reported-interval"
            start,end=observed_iso(attrs.get("after")),observed_iso(attrs.get("before"))
            report=state.get("state")
            # A reported multi-day interval is not a recurring daily window.
            # Nominal civil span must be within one day, independent of DST.
            if (available and report in ("on","off") and start and end
                and 0<(end.replace(tzinfo=None)-start.replace(tzinfo=None)).total_seconds()<DAY
                and 0<(end.astimezone(timezone.utc)-start.astimezone(timezone.utc)).total_seconds()<2*DAY):
                a,b=start.isoformat(),end.isoformat()
            else:report=None
        else:
            kind="clock";origin="native-clock"
            report=None
            try:
                if available and attrs.get("has_time") is True and attrs.get("has_date") is False:
                    v=display(clock(state.get("state")))
            except ValueError:
                pass
        entry=row.get("config_entry_id")
        entry=entry if isinstance(entry,str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,128}",entry) else None
        dto=dict(entity_id=eid,member_id="registry:"+rid,area_id=area,
                 name=name,kind=kind,state=report,after=a,before=b,value=v,
                 source=origin,config_entry_id=entry)
        # Bind the actual reported interval or time-only state and native registry,
        # not names, and never cache a claimed recurring setting.
        dto["revision"]=digest([row.get("id"),eid,platform,row.get("unique_id"),entry,area,row.get("labels"),
                                dto["source"],a,b,v])
        out.append(dto)
    return sorted(out,key=lambda r:(r["kind"],r["area_id"] or "",r["entity_id"]))

def interval(after,before):
    a,b=clock(after),clock(before)
    if a==b:raise ValueError("empty window")
    return (a,b)

def pieces(w):
    a,b=w
    return [(a,b)] if a<b else ([(0,b)] if b else [])+[(a,DAY)]

def duration(w):
    return sum(b-a for a,b in pieces(w))

def intersect(a,b):
    ranges=[]
    for x,y in a:
        for i,j in b:
            if max(x,i)<min(y,j):
                ranges.append((max(x,i),min(y,j)))
    return sorted(ranges)

def merge(ranges):
    out=[]
    for a,b in sorted(ranges):
        if out and a<=out[-1][1]:
            out[-1]=(out[-1][0],max(out[-1][1],b))
        else:out.append((a,b))
    return out

def circular(ranges):
    joined=merge(ranges)
    if len(joined)>1 and joined[0][0]==0 and joined[-1][1]==DAY:
        return [(joined[-1][0],joined[0][1]),*joined[1:-1]]
    return [(a,b%DAY) for a,b in joined]

def endpoint(day,seconds,tz):
    naive=datetime.combine(day,time())+timedelta(seconds=seconds)
    offsets=set()
    for fold in (0,1):
        instant=naive.replace(tzinfo=tz,fold=fold)
        if instant.astimezone(timezone.utc).astimezone(tz).replace(tzinfo=None)==naive:
            offsets.add(instant.utcoffset())
    return "nonexistent" if not offsets else "repeated" if len(offsets)>1 else "normal"

def _source(ref,by_member):
    if not isinstance(ref,dict) or set(ref)!={"member_id","revision"} or not all(isinstance(v,str) for v in ref.values()):
        raise ValueError("invalid source reference")
    source=by_member.get(ref["member_id"])
    if not source or source["revision"]!=ref["revision"]:
        raise ValueError("source changed or missing")
    return source

def _phase(spec,by_member):
    if not isinstance(spec,dict) or spec.get("phase") not in PHASES:
        raise ValueError("invalid phase")
    if set(spec)=={"phase","member_id","revision"}:
        source=_source({k:spec[k] for k in ("member_id","revision")},by_member)
        if source["kind"]!="tod" or not source["after"] or not source["before"]:
            raise ValueError("native interval missing")
        a,b=observed_iso(source["after"]),observed_iso(source["before"])
        if (not a or not b or not 0<(b.replace(tzinfo=None)-a.replace(tzinfo=None)).total_seconds()<DAY
            or not 0<(b.astimezone(timezone.utc)-a.astimezone(timezone.utc)).total_seconds()<2*DAY):
            raise ValueError("native interval missing")
        w=interval(a.time().isoformat(),b.time().isoformat())
        refs=[source["member_id"]]
        basis="reported-interval"
    elif set(spec)=={"phase","after","before"}:
        a,b=(_source(spec[k],by_member) for k in ("after","before"))
        if a["kind"]!="clock" or b["kind"]!="clock" or not a["value"] or not b["value"]:
            raise ValueError("native clock missing")
        w=interval(a["value"],b["value"])
        refs=[a["member_id"],b["member_id"]]
        basis="native-clock"
    else:raise ValueError("invalid phase reference")
    return spec["phase"],w,refs,basis

def _zone_policy(zone,base):
    if not isinstance(zone,dict):raise ValueError("invalid zone policy")
    mode=zone.get("mode")
    if mode=="inherit" and set(zone)=={"mode"}:
        return dict(base)
    if mode=="shift" and set(zone)=={"mode","minutes"} and type(zone["minutes"]) is int and -720<=zone["minutes"]<=720:
        n=zone["minutes"]*60
        return {p:((w[0]+n)%DAY,(w[1]+n)%DAY) for p,w in base.items()}
    if mode=="bounds" and set(zone)=={"mode","windows"} and isinstance(zone["windows"],dict) and zone["windows"].keys()<=base.keys() and zone["windows"]:
        out=dict(base)
        for p,w in zone["windows"].items():
            if not isinstance(w,dict) or set(w)!={"after","before"}:
                raise ValueError("invalid zone bounds")
            out[p]=interval(w["after"],w["before"])
        return out
    raise ValueError("invalid zone policy")

def resolve_time_policy(sources,draft,*,timezone_name=None,empty_inspection=False):
    """Pure hypothetical plan. HA's reported sensor, not this function, owns now.

    A source is expressly selected, never assigned by a guessed name. Module
    restriction can only narrow its inherited/zone intervals, not alter
    another module or the original HA schedule.
    """
    if (not isinstance(draft,dict) or not {"phases","module"}<=draft.keys()
            or draft.keys()-{"phases","zone","module","sample_date","exception","house_bounds"}):
        raise ValueError("invalid draft")
    phases=draft["phases"]
    if not isinstance(phases,list) or not (1<=len(phases)<=len(PHASES) or empty_inspection and not phases):
        raise ValueError("select native phases")
    if not phases and (draft.get("zone",{"mode":"inherit"})!={"mode":"inherit"} or
            draft["module"] not in ({"mode":"inherit"},{"mode":"inherit","base":"house"}) or
            "exception" in draft or draft.get("house_bounds")):
        raise ValueError("inspection without phase")
    by_member={r["member_id"]:r for r in sources}
    if len(by_member)!=len(sources):raise ValueError("duplicate native source")
    base,refs,bases={}, {}, {}
    for spec in phases:
        p,w,r,basis=_phase(spec,by_member)
        if p in base:raise ValueError("duplicate phase")
        base[p],refs[p],bases[p]=w,r,basis
    if len({tuple(r) for r in refs.values()})!=len(refs):
        raise ValueError("duplicate source assignment")
    # The original house source is immutable. A house change can be
    # previewed only as an explicit draft, never as a purported native write.
    native_house=dict(base)
    proposed=draft.get("house_bounds",{})
    if not isinstance(proposed,dict) or not proposed.keys()<=base.keys():
        raise ValueError("invalid house draft")
    for p,w in proposed.items():
        if not isinstance(w,dict) or set(w)!={"after","before"}:
            raise ValueError("invalid house draft")
        base[p]=interval(w["after"],w["before"])
    z=draft.get("zone",{"mode":"inherit"})
    zone=_zone_policy(z,base)
    module=draft["module"]
    if not isinstance(module,dict):raise ValueError("invalid module policy")
    mode=module.get("mode")
    # New callers explicitly choose house (the default if zone is omitted).
    # Existing draft clients with a deliberate zone layer retain old behavior.
    inherited=module.get("base","zone" if "zone" in draft else "house")
    if inherited not in ("house","zone"):raise ValueError("invalid module inheritance")
    source_map=base if inherited=="house" else zone
    guard=[(0,DAY)];allowed=set(base);limited=False
    shift=0
    def restriction(spec):
        if (not isinstance(spec,dict) or not {"after","before"}<=spec.keys()
                or not spec.keys()<={"after","before","phases"}):
            raise ValueError("invalid module exception")
        wanted=spec.get("phases",list(base))
        if (not isinstance(wanted,list) or not all(isinstance(p,str) for p in wanted)
                or not wanted or len(set(wanted))!=len(wanted) or not set(wanted)<=base.keys()):
            raise ValueError("invalid module phases")
        return pieces(interval(spec["after"],spec["before"])),set(wanted)
    if mode=="inherit" and module.keys()<={"mode","base"}:
        selected=dict(source_map)
    elif mode=="shift" and set(module)=={"mode","base","minutes"} and inherited=="house" and type(module["minutes"]) is int and -720<=module["minutes"]<=720:
        # Never apply this to the optional zone layer or a previous result.
        # All module boundaries use the same signed offset from the same
        # original (or explicit hypothesized) house source exactly once.
        shift=module["minutes"]
        offset=shift*60
        selected={p:((w[0]+offset)%DAY,(w[1]+offset)%DAY) for p,w in base.items()}
    elif mode=="restrict" and {"mode","after","before"}<=module.keys() and module.keys()<={"mode","base","after","before","phases"}:
        selected=dict(source_map)
        guard,allowed=restriction({k:v for k,v in module.items() if k not in ("mode","base")})
        limited=True
    else:raise ValueError("invalid module policy")
    if "exception" in draft:
        # A separate optional *proposed* narrower window. The actual native
        # quiet/safety/special branches remain unchanged; do not infer them.
        cut,allowed2=restriction(draft["exception"])
        guard=intersect(guard,cut);allowed &= allowed2;limited=True
    effective=[];active_ranges={};empty=[];overlap=[]
    for p,w in selected.items():
        local=intersect(pieces(w),guard) if p in allowed else []
        active_ranges[p]=local
        if not local:empty.append(p)
        zone_mode=z["mode"]
        explicit_zone=inherited=="zone" and ((zone_mode=="bounds" and p in z["windows"]) or zone_mode=="shift")
        origin="module" if limited or mode=="shift" else "zone" if explicit_zone else "house"
        applied_shift=shift if mode=="shift" else z["minutes"] if explicit_zone and zone_mode=="shift" else 0
        for a,b in circular(local):
            effective.append(dict(phase=p,after=display(a),before=display(b),origin=origin,
                                  source_refs=refs[p],basis=bases[p],base=inherited,
                                  shift_minutes=applied_shift,house_proposed=p in proposed,
                                  exception_applied=limited))
    for i,p in enumerate(active_ranges):
        for q in list(active_ranges)[i+1:]:
            hit=intersect(active_ranges[p],active_ranges[q])
            if hit:overlap.append(dict(phases=[p,q],seconds=sum(b-a for a,b in hit)))
    covered=sum(b-a for a,b in merge([r for ranges in active_ranges.values() for r in ranges]))
    dst=[]
    if "sample_date" in draft:
        if not isinstance(draft["sample_date"],str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}",draft["sample_date"]):
            raise ValueError("invalid sample date")
        if not isinstance(timezone_name,str):
            raise ValueError("HA timezone unavailable")
        day=date.fromisoformat(draft["sample_date"])
        if not 1970<=day.year<=2100:raise ValueError("invalid sample date")
        try:tz=ZoneInfo(timezone_name)
        except (ValueError,ZoneInfoNotFoundError):raise ValueError("HA timezone unavailable") from None
        for item in effective:
            a,b=clock(item["after"]),clock(item["before"])
            before_date=day+timedelta(days=int(a>b))
            for bound,n,when in (("after",a,day),("before",b,before_date)):
                mark=endpoint(when,n,tz)
                if mark!="normal":
                    dst.append(dict(phase=item["phase"],bound=bound,date=when.isoformat(),kind=mark))
    return dict(status="time_policy",mode="draft",effective=effective,issues=dict(overlap=overlap,
            empty=empty,gap_seconds=DAY-covered,dst=dst,exclusive_phase=not overlap and covered==DAY),
        native_house=[dict(phase=p,after=display(w[0]),before=display(w[1]),basis=bases[p],
                           source_refs=refs[p]) for p,w in native_house.items()],
        house=[dict(phase=p,after=display(w[0]),before=display(w[1]),basis=bases[p],
                    source_refs=refs[p],proposed=p in proposed) for p,w in base.items()],
        zone=[dict(phase=p,after=display(w[0]),before=display(w[1]),
                   origin="zone" if z["mode"]=="shift" or z["mode"]=="bounds" and p in z["windows"] else "house") for p,w in zone.items()],
        base=inherited,shift_minutes=shift,exception_applied=limited,
        timezone=timezone_name if "sample_date" in draft else None,
        write_supported=False,configured_inheritance=False)

def native_rule_evidence(configs,programs,view,marker,sources,solar_fields=None):
    """Literal time clauses from already verified loaded native configurations.

    Paths preserve branch ancestry; no flattening into a single global gate,
    no evaluation of script/template internals or implicit profile binding.
    """
    sources_by_id={r["entity_id"]:r for r in sources}
    rows={r["entity_id"]:r for r in view["entities"]}
    from brain_layout import valid_anchors
    anchors={tag:(zone,tag) for zone,tag in valid_anchors(view,marker)}
    result=[]
    for eid,config in configs.items():
        p=programs.get(eid)
        row=rows.get(eid,{})
        tags=[t for t in row.get("labels",()) if t in anchors]
        if not p or p.get("revision")!=digest(config) or not tags:
            continue
        paths=[];partial=False;count=0
        def walk(v,path,depth=0,logic=()):
            nonlocal count,partial
            count+=1
            if count>4096 or depth>24 or len(paths)>=96:
                partial=True;return
            if isinstance(v,list):
                for i,item in enumerate(v):walk(item,[*path,str(i)],depth+1,logic)
                return
            if not isinstance(v,dict) or v.get("enabled",True) is not True:
                return
            condition=v.get("condition")
            trigger=v.get("trigger",v.get("platform"))
            if condition in ("and","or","not"):
                logic=(*logic,dict(operator=condition,path="/".join(path)))
            prior_paths=len(paths)
            if condition=="time":
                bounds={}
                for direction in ("after","before"):
                    value=v.get(direction)
                    if value is None:continue
                    try:
                        bounds[direction]={"clock":display(clock(value))}
                    except ValueError:
                        source=sources_by_id.get(value) if isinstance(value,str) else None
                        if source and source["kind"]=="clock":
                            bounds[direction]={"member_id":source["member_id"],"entity_id":source["entity_id"],
                                               "revision":source["revision"]}
                        else:partial=True
                if bounds:
                    paths.append(dict(path="/".join(path),kind="time-condition",bounds=bounds,
                                      weekdays_restricted="weekday" in v))
            elif condition is None and trigger=="time":
                row=dict(path="/".join(path),kind="time-trigger")
                times=v.get("at")
                if not isinstance(times,list):times=[times]
                known=[]
                if 1<=len(times)<=32 and v.keys()<={"trigger","platform","at","id","alias","enabled","weekday"} and not ("trigger" in v and "platform" in v):
                    for value in times:
                        try:
                            known.append({"clock":display(clock(value))})
                        except ValueError:
                            source=sources_by_id.get(value) if isinstance(value,str) else None
                            if source and source["kind"]=="clock":
                                known.append({k:source[k] for k in ("entity_id","member_id","revision")})
                    if len(known)==len(times) and len({digest(t) for t in known})==len(known):
                        row["times"]=known
                        if "weekday" in v:row["weekdays_restricted"]=True
                    else:partial=True
                else:partial=True
                if "times" not in row:row["qualified"]=False
                paths.append(row)
            elif condition=="state" or trigger=="state":
                # Only a qualified literal TOD selector bears a time reference.
                source=sources_by_id.get(v["entity_id"]) if isinstance(v.get("entity_id"),str) else None
                if source and source["kind"]=="tod":
                    state=v.get("state" if condition=="state" else "to")
                    if state in ("on","off"):
                        paths.append(dict(path="/".join(path),kind="tod-condition" if condition=="state" else "tod-trigger",
                           entity_id=source["entity_id"],member_id=source["member_id"],revision=source["revision"],
                           state=state,for_present="for" in v))
            elif condition is None and trigger in ("sun.sunrise","sun.sunset","sun.dawn","sun.dusk","sun.elevation_crossed_threshold"):
                # Domain-native trigger names are distinct from the classic
                # platform form. Dawn/dusk/elevation options require a separate
                # semantic contract, never translate them to sunrise/sunset.
                record=dict(path="/".join(path),kind="solar",source="native-solar",
                            native_trigger=trigger,offset_scope="native-branch-only")
                options=v.get("options",{})
                if (trigger in ("sun.sunrise","sun.sunset") and isinstance(options,dict)
                    and options.keys()<={"offset"} and v.keys()<={"trigger","options","id","alias","enabled"}
                    and callable(solar_fields)):
                    spec={"condition":"sun","after":trigger.split(".")[1]}
                    if "offset" in options:
                        offset=options["offset"]
                        if isinstance(offset,dict) and offset.keys()<={"hours","minutes","seconds"} and offset and all(type(n) is int and abs(n)<86400 for n in offset.values()):
                            offset=sum(offset.get(k,0)*secs for k,secs in (("hours",3600),("minutes",60),("seconds",1)))
                        spec["after_offset"]=offset
                    native=solar_fields(spec)
                    if native:
                        record["solar_kind"]="trigger"
                        record["solar_event"]=native["after"]
                        record["solar_offset"]=native.get("after_offset")
                    else:partial=True
                else:partial=True
                paths.append(record)
            elif condition=="sun" or trigger=="sun":
                # Reuse the stock graph's strict native sun-offset grammar.
                # This is configuration evidence, never a wall-clock phase
                # or a second computation of an astronomical event time.
                record=dict(path="/".join(path),kind="solar",source="native-solar",
                            offset_scope="native-branch-only")
                if callable(solar_fields):
                    if condition=="sun":
                        native=solar_fields(v)
                        if native:
                            record["solar_kind"]="condition"
                            record["solar_bounds"]={d:dict(event=native[d],offset=native.get(d+"_offset"))
                                for d in ("after","before") if d in native}
                        else:partial=True
                    elif (v.get("event") in ("sunrise","sunset") and v.keys()<={"trigger","platform","event","offset","id","alias","enabled"}
                            and not ("trigger" in v and "platform" in v)):
                        spec={"condition":"sun","after":v["event"]}
                        if "offset" in v:spec["after_offset"]=v["offset"]
                        native=solar_fields(spec)
                        if native:
                            record["solar_kind"]="trigger"
                            record["solar_event"]=native["after"]
                            record["solar_offset"]=native.get("after_offset")
                        else:partial=True
                    else:partial=True
                paths.append(record)
            elif condition=="template":
                # Only receipt-backed, exactly projected PilotSuite clock conditions.
                from ha_rules import clock_shift_options
                steps=p.get("steps",[])
                i=int(path[1])+1 if len(path)==2 and path[0]=="conditions" and path[1].isdigit() else -1
                if p.get("managed") is not True or not 0<i<len(steps):
                    partial=True
                elif (steps[i].get("color_guard") is True and p.get("recipe_version") in (2,3) and i==len(steps)-2):
                    # The verified hand/colour gate is not a time clause.
                    # Its own constraints remain on the rule and in Brain.
                    pass
                elif steps[i].get("clock_guard") is True and i<len(steps)-1 and steps[i+1].get("clock_link") is True:
                    pass
                elif i>1 and steps[i-1].get("clock_guard") is True and steps[i].get("clock_link") is True:
                    option=clock_shift_options(v)
                    if not option or steps[i].get("clock_offset_minutes")!=option["time_offset_minutes"]:
                        partial=True
                    else:
                        bounds={}
                        for direction,key in option["time_helpers"].items():
                            source=sources_by_id.get(key)
                            if source and source["kind"]=="clock":
                                bounds[direction]={k:source[k] for k in ("entity_id","member_id","revision")}
                            else:partial=True
                        if len(bounds)==2:
                            paths.append(dict(path="/".join(path),kind="time-condition",bounds=bounds,
                                clock_offset_minutes=option["time_offset_minutes"],weekdays_restricted=False))
                else:partial=True
            if len(paths)>prior_paths and logic:
                paths[-1]["logic"]=list(logic)
            if len(paths)>=96:
                partial=True;return
            for key in ("conditions","condition","actions","action","trigger","triggers","choose","sequence",
                        "default","if","then","else","parallel","repeat"):
                item=v.get(key)
                if isinstance(item,(dict,list)):
                    walk(item,[*path,key],depth+1,logic)
        walk(config,[])
        if paths:
            for tag in tags:
                zone,_=anchors[tag]
                result.append(dict(zone_id=zone,label_id=tag,rule_id=eid,revision=p["revision"],
                    paths=paths,partial=partial or p.get("partial") is True,status="snapshot"))
    return result


def temperature_profile(policy, spec, control, valid_value, *, sample_date=None):
    """One read-only nominal-day scalar heat target drawing, not a scheduler.

    Overlaps, uncovered periods and absolute protections never acquire a guessed
    value. A hypothetical manual interval is a separate series, not native state.
    """
    if (not isinstance(spec,dict) or not {"member_id","entity_id","unit","targets"}<=spec.keys()
            or not spec.keys()<={"member_id","entity_id","unit","targets","manual","protection"}
            or spec["unit"]!=control["unit"] or control["mode"]!="heat"
            or not isinstance(spec["targets"],dict) or not spec["targets"].keys()<=
                {r["phase"] for r in policy["house"]}
            or not all(valid_value(v,control) for v in spec["targets"].values())):
        raise ValueError("invalid temperature draft")
    targets=spec["targets"]
    manual=spec.get("manual")
    protection=spec.get("protection")
    def checked_window(value,keys):
        if not isinstance(value,dict) or set(value)!=keys:raise ValueError("invalid absolute window")
        return pieces(interval(value["after"],value["before"]))
    if "manual" in spec:
        manual_pieces=checked_window(manual,{"after","before","temperature"})
        if not valid_value(manual["temperature"],control):raise ValueError("invalid manual setpoint")
    else:manual_pieces=[]
    protected=checked_window(protection,{"after","before"}) if "protection" in spec else []
    phase_pieces=[(r["phase"],pieces(interval(r["after"],r["before"]))) for r in policy["effective"]]
    breaks=sorted({0,DAY,*[b for _,parts in phase_pieces for pair in parts for b in pair],
                   *[b for pair in manual_pieces+protected for b in pair]})
    inside=lambda v,p:any(a<=v<b for a,b in p)
    timeline=[]
    for a,b in zip(breaks,breaks[1:]):
        phases=sorted({p for p,windows in phase_pieces if inside(a,windows)})
        base=("overlap" if len(phases)>1 else "gap" if not phases else
              "unset" if phases[0] not in targets else "target")
        is_protected=inside(a,protected)
        manual_active=inside(a,manual_pieces)
        value=targets[phases[0]] if base=="target" else None
        # No profile writes during an absolute protection or manual takeover.
        # The manual line describes only the explicit hypothetical value.
        timeline.append(dict(start_second=a,end_second=b,phases=phases,base_status=base,
            profile_target=value,protected=is_protected,manual_target=manual["temperature"] if manual_active else None,
            hypothetical_target=(None if is_protected else manual["temperature"] if manual_active else value)))
    dst=[]
    if sample_date is not None:
        day=date.fromisoformat(sample_date);tz=ZoneInfo(policy["timezone"])
        for name,value in (("manual",manual),("protection",protection)):
            if value is not None:
                a,b=clock(value["after"]),clock(value["before"])
                for bound,n,when in (("after",a,day),("before",b,day+timedelta(days=int(a>b)))):
                    mark=endpoint(when,n,tz)
                    if mark!="normal":dst.append(dict(kind=mark,window=name,bound=bound,date=when.isoformat()))
    return dict(member_id=spec["member_id"],entity_id=spec["entity_id"],control=dict(control),
        timeline=timeline,absolute_dst=dst,nominal_day_seconds=DAY,
        hypothetical=True,persistent=False,write_supported=False)


def climate_rule_evidence(scanned, configs, programs, view, thermostats, marker, sources):
    """Bounded snapshot evidence only, never a proof of absence of a controller.

    Expose recognized literal set-temperature actions only for the selected local
    device and an exact scoped original. Indirect/group/template targets remain
    unproven. Simple top-level native time triggers are evidence of commands, not
    ownership of a weekly schedule, duration, heating or last execution.
    """
    if not thermostats:return {}
    from brain_layout import valid_anchors
    tags={tag:zone for zone,tag in valid_anchors(view,marker)}
    rows={r["entity_id"]:r for r in view["entities"]}
    result={eid:dict(direct=[],other_literal_count=0,unresolved_target_count=0,
                    status="snapshot_partial",all_writers_proven=False) for eid in thermostats}
    clock_sources={r["entity_id"]:r for r in sources if r["kind"]=="clock"}
    for rid,cfg in (scanned or {}).items():
        if not isinstance(cfg,dict):continue
        stack=[cfg];actions=[];count=0
        while stack and len(actions)<64 and count<4096:
            count+=1;v=stack.pop()
            if isinstance(v,list):stack.extend(v);continue
            if not isinstance(v,dict):continue
            if v.get("enabled",True) is not True:continue
            if v.get("action",v.get("service"))=="climate.set_temperature":actions.append(v)
            for k in ("actions","action","sequence","choose","default","if","then","else","parallel","repeat"):
                if isinstance(v.get(k),(dict,list)):stack.append(v[k])
        if stack:
            for e in result.values():e["unresolved_target_count"]+=1
        for action in actions:
            target=action.get("target")
            value=target.get("entity_id") if isinstance(target,dict) and set(target)=={"entity_id"} else None
            ids=[value] if isinstance(value,str) else value if isinstance(value,list) and all(isinstance(s,str) for s in value) else []
            if not ids or any(not re.fullmatch(r"climate\.[a-z0-9_]{1,192}",eid) for eid in ids):
                for e in result.values():e["unresolved_target_count"]+=1
                continue
            for eid in set(ids).intersection(result):
                row=rows.get(eid,{})
                local_tags=[t for t in row.get("labels",()) if t in tags]
                native=programs.get(rid)
                rule=rows.get(rid,{})
                if (len(local_tags)!=1 or rule.get("labels") is None or local_tags[0] not in rule["labels"]
                        or rid not in configs or not native or native.get("revision")!=digest(cfg)):
                    result[eid]["other_literal_count"]+=1;continue
                if any(r["rule_id"]==rid for r in result[eid]["direct"]):continue
                direct=dict(rule_id=rid,revision=native["revision"],status="literal_reference",commands=[],guard=None)
                result[eid]["direct"].append(direct)
                if len(result[eid]["direct"])>64:result[eid]["direct"].pop();continue
                triggers=cfg.get("triggers",cfg.get("trigger"));top=cfg.get("actions",cfg.get("action"));conds=cfg.get("conditions",cfg.get("condition",[]))
                params=action.get("data")
                if (ids!=[eid] or top!=[action] or not isinstance(triggers,list) or not 1<=len(triggers)<=16 or
                        not isinstance(params,dict) or set(params)!={"temperature"} or type(params["temperature"]) not in (int,float)
                        or not -273.15<=params["temperature"]<=1e6 or not isinstance(conds,list) or len(conds)>1):continue
                # Only a single literal off-guard is characterized; arbitrary
                # logical branches and additional actions stay original-only.
                guard=conds[0] if conds else None
                if guard is not None:
                    g=guard.get("entity_id") if isinstance(guard,dict) else None
                    if (not isinstance(g,str) or not g.startswith("input_boolean.") or local_tags[0] not in rows.get(g,{}).get("labels",()) or
                            guard!={"condition":"state","entity_id":g,"state":"off"}):continue
                    direct["guard"]=g
                commands=[]
                for t in triggers:
                    if (not isinstance(t,dict) or t.get("trigger",t.get("platform"))!="time" or
                            {"trigger","platform"}<=t.keys() or not t.keys()<={"trigger","platform","at","id","alias"}):break
                    at=t.get("at");at=at if isinstance(at,list) else [at]
                    if not 1<=len(at)<=16:break
                    command=[]
                    for v in at:
                        try:command.append({"clock":display(clock(v))})
                        except ValueError:
                            source=clock_sources.get(v) if isinstance(v,str) else None
                            if not source or not source.get("value"):break
                            command.append({k:source[k] for k in ("entity_id","member_id","revision","value")})
                    if len(command)!=len(at):break
                    commands+=command
                else:
                    if len(commands)<=32:
                        direct.update(status="literal_time_command",commands=[dict(at=c,temperature=params["temperature"]) for c in commands])
    return result

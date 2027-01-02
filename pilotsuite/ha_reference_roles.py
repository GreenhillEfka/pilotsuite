"""Read-only selection of one existing reference, not a zone/automation mutation.

The existing native anchor remains the occupancy semantics of the zone. An
alternative display/inspection reference is a neutral draft; a runtime linkage,
rename, tag, group edit, replacement or new helper is a different HA proposal.
"""
from collections import Counter
import re
from ha_time_policy import digest
from brain_layout import valid_anchors

ROLES=frozenset(("house-lux","house-lux-mean","zone-presence"))
REF_FIELDS=("entity_id","member_id","revision")
MAX_CANDIDATES=257


def identity_index(raw):
    entities={r["entity_id"]:r for r in raw["entities"]}
    states={r["entity_id"]:r for r in raw["states"]}
    devices={r["id"]:r for r in raw["devices"]}
    areas={r["area_id"]:r for r in raw["areas"]}
    def uid(r):
        return r["entity_id"].partition(".")[0],r.get("platform"),r.get("unique_id")
    counts=Counter(uid(r) for r in entities.values() if all(isinstance(v,str) and v for v in uid(r)))
    def bare(eid):
        row=entities.get(eid)
        state=states.get(eid,{})
        attrs=state.get("attributes")
        if (row is None or not isinstance(attrs,dict)
            or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,192}",eid)
            or not isinstance(row.get("id"),str) or not re.fullmatch(r"[a-f0-9]{32}",row["id"])
            or row.get("hidden_by",True) is not None or row.get("disabled_by",True) is not None):
            return None
        # Older native anchor fixtures may not expose platform/unique_id;
        # the real registry ID still must be exact. Alternative candidates
        # require actual platform and unique identity from the reuse census.
        k=uid(row)
        if all(isinstance(v,str) and v for v in k) and counts[k]!=1:return None
        cls=attrs.get("device_class") or row.get("device_class") or row.get("original_device_class")
        if cls not in ("motion","occupancy","presence") or attrs.get("unit_of_measurement") is not None:
            return None
        device=devices.get(row.get("device_id"),{})
        if device and (device.get("hidden_by") is not None or device.get("disabled_by") is not None):
            return None
        area=areas.get(row.get("area_id") or device.get("area_id"),{})
        # Only safe registry metadata, not reports, values or friendly names.
        return [eid,row["id"],k,row.get("config_entry_id"),row.get("device_id"),row.get("area_id"),
                row.get("labels"),device.get("labels"),area.get("area_id"),area.get("labels"),cls]
    def identity(eid):
        core=bare(eid)
        if core is None:return None
        row=entities[eid]
        attrs=states[eid]["attributes"]
        raw_members=attrs.get("entity_id") if row.get("platform")=="group" else None
        members=None
        if isinstance(raw_members,list) and len(raw_members)<=128 and all(isinstance(x,str) for x in raw_members):
            # Incomplete/duplicate/cross-zone roster stays a candidate, not an
            # adoption proof; exact member identity included when available.
            members=[[x,bare(x)] for x in sorted(raw_members)]
        report=state_ok(states[eid])
        return dict(entity_id=eid,member_id="registry:"+row["id"],
                    revision=digest(["reference-role-v1",core,members]),
                    name=next((v for v in (attrs.get("friendly_name"),row.get("name"),row.get("original_name"))
                               if isinstance(v,str) and 0<len(v)<=160 and v.isprintable()),eid),
                    reported=report,group=row.get("platform")=="group",
                    retired="delete" in (row.get("labels") or []))
    return identity


def state_ok(state):
    attrs=state.get("attributes",{})
    return state.get("state") in ("on","off") and all(attrs.get(k,False) is False for k in ("restored","assumed_state"))


def zone_presence(before,raw,view,marker,reviews):
    """Reuse the already verified zone roster, preserving current native anchor."""
    previous,current=identity_index(before),identity_index(raw)
    anchors=valid_anchors(view,marker)
    out=[]
    for review in reviews:
        pair=review["zone_id"],review["label_id"]
        if pair not in anchors:continue
        row=next((r for r in view["entities"] if "ha-zone-"+str(r.get("id"))==pair[0]),None)
        if row is None:continue
        anchor=row["entity_id"]
        configured=current(anchor); old=previous(anchor)
        if not configured or not old or ref(configured)!=ref(old):continue
        configured.update(basis="native-anchor",direct=True,local=True,shared=False,
                          source_ids=review["anchorSources"],rules=[],roleCertain=True)
        choices=[configured]
        complete=review["complete"]
        for candidate in review["candidates"]:
            # Display-selection role is a typed binary sensor, never a generic
            # switch/latch, nor a membership or replacement of the public anchor.
            if candidate["kind"]!="presence" or not candidate["roleCertain"]:continue
            eid=candidate["entity_id"]
            found,before_id=current(eid),previous(eid)
            if (not found or not before_id or ref(found)!=ref(before_id)
                or found["member_id"]!=candidate["member_id"]):
                complete=False;continue
            if eid==anchor or found["retired"]:continue
            found.update({k:candidate[k] for k in ("basis","direct","local","shared","roleCertain","rules")})
            found["source_ids"]=candidate["sources"]
            if len(choices)>=MAX_CANDIDATES:complete=False;break
            choices.append(found)
        if len({r["member_id"] for r in choices})!=len(choices):
            choices=[configured];complete=False
        out.append(dict(zone_id=pair[0],label_id=pair[1],role="zone-presence",
                        configured_reference=configured,candidates=choices,complete=complete,
                        consumer_status="snapshot-not-rechecked"))
    return out


def ref(row):
    return {k:row[k] for k in REF_FIELDS} if row is not None else None


def identity_now(raw,eid):
    return identity_index(raw)(eid)


def house_role(ctx,role):
    key={"house-lux":"lux","house-lux-mean":"lux_mean"}[role]
    # Time-statistics role cannot be inferred from a plain sensor or the
    # state attribute of min_max. Existing explicit valid marker is retained.
    choices=[r for r in ctx.get("lux_candidates",())
             if (key!="lux_mean" or r["kind"]=="statistics")]
    configured=[r for r in choices if r.get("role")==key]
    return dict(candidates=choices,configured_reference=configured[0] if len(configured)==1 else None,
                complete=ctx.get("lux_candidates_complete") is True)


def resolve(prior,current,role,selection):
    """Selection is validated across the owner snapshot and current registry.

    No command, no write ticket and no persisted role or inferred controller.
    """
    if selection is not None and (not isinstance(selection,dict) or set(selection)!=set(REF_FIELDS)
        or not all(isinstance(v,str) and 0<len(v)<=255 for v in selection.values())
        or not re.fullmatch(r"registry:[a-f0-9]{32}",selection["member_id"])
        or not re.fullmatch(r"[a-f0-9]{64}",selection["revision"])):
        raise ValueError("invalid_reference")
    configured=current.get("configured_reference") if current else None
    prior_configured=prior.get("configured_reference") if prior else None
    if not prior or not current or ref(configured)!=ref(prior_configured):
        raise ValueError("source_changed")
    selected=None
    if selection is not None:
        a=[r for r in prior["candidates"] if ref(r)==selection]
        b=[r for r in current["candidates"] if ref(r)==selection]
        if len(a)!=1 or len(b)!=1:raise ValueError("source_changed")
        selected=b[0]
    # None resets the inspection choice to native default, without any native
    # role write. It must not choose a fallback in an ambiguous/missing role.
    alternative=selected is not None and ref(selected)!=ref(configured)
    native_review=["native_reference_binding","affected_rules"] if alternative else []
    if alternative and role=="zone-presence":
        # Templates can implement composite/availability logic not available
        # as group attrs. Every alternative requires explicit anchor review.
        native_review.append("anchor_semantics_review")
        if configured and configured.get("group") and not selected.get("group"):
            native_review.append("anchor_aggregate_replacement")
        if selected.get("direct") is not True:native_review.append("zone_label")
        if selected.get("group") and selected.get("source_ids") is None:native_review.append("group_members")
    if alternative and role.startswith("house-"):
        native_review.append("outdoor_source")
        if selected.get("kind") in ("aggregate","statistics","derived"):native_review.append("source_configuration")
    return dict(status="reference_role",role=role,mode="draft",effect="none",write_supported=False,
                configured_reference=ref(configured),selection=ref(selected),
                display_reference=ref(selected or configured),complete=current.get("complete") is True,
                runtime_review_required=native_review,consumer_status="snapshot-not-rechecked",
                configured_runtime_change=False)

HOUSE_LUX_MARKER = "pilotsuite_aussenhelligkeit"
HOUSE_LUX_NAME = "PilotSuite Außenhelligkeit"


def station_evidence(station):
    # The registry can expose the same weather station under two IDs.
    # Keep identifiers private, never treat a matching name as evidence.
    # Missing optional evidence is distinct from malformed evidence.
    evidence = set()
    for key in ("identifiers", "connections"):
        entries = station.get(key, [])
        if not isinstance(entries, list) or len(entries) > 128:
            return None
        for pair in entries:
            if (not isinstance(pair, list) or len(pair) != 2 or
                    not all(isinstance(v, str) and 0 < len(v) <= 512 and v == v.strip() for v in pair)):
                return None
            kind, value = pair
            if kind.lower() == "mac":
                kind = "mac"
                value = re.sub(r"[-:.]", "", value).lower()
                if not re.fullmatch(r"[a-f0-9]{12}", value):
                    return None
            evidence.add((kind, value))
    return evidence


def initial_house_lux(raw, context, selection):
    """First native role claim only. No replacement, group edit or name inference.

    An owner explicitly chooses an existing, qualified weather sensor. The
    initial UI offer is not an entitlement to alter any existing rule.
    """
    if context.get("sources", {}).get("lux", {}).get("status") != "unbound":
        raise ValueError("source_changed")
    matching = [r for r in context.get("lux_candidates", ()) if ref(r)==selection]
    if (len(matching)!=1 or matching[0].get("kind")!="sensor"
            or matching[0].get("role") is not None or matching[0].get("status")!="observed"):
        raise ValueError("source_changed")
    labels = {row["label_id"]:row for row in raw["labels"]}
    tags = {HOUSE_LUX_MARKER:HOUSE_LUX_NAME, "wetter":"Wetter", "haushalt":"Haushalt"}
    if any(labels.get(k,{}).get("name")!=v for k,v in tags.items()):
        raise ValueError("source_changed")
    rows = [r for r in raw["entities"] if r["entity_id"]==selection["entity_id"]]
    if len(rows)!=1:raise ValueError("source_changed")
    entry=rows[0]
    if (not {"wetter","haushalt"}.issubset(entry["labels"])
            or "delete" in entry["labels"] or "habitus_zone" in entry["labels"]
            or not all(k in labels for k in entry["labels"])):
        raise ValueError("source_changed")
    devices = [d for d in raw["devices"] if d["id"]==entry.get("device_id")]
    if (len(devices)!=1 or any(devices[0].get(k) is not None for k in ("hidden_by","disabled_by","entry_type"))
            or not (devices[0].get("identifiers") or devices[0].get("connections"))):
        raise ValueError("source_changed")
    device = devices[0]
    evidence=station_evidence(device)
    if not evidence:raise ValueError("source_changed")
    for item in raw["devices"]:
        if item["id"]==device["id"]:continue
        other=station_evidence(item)
        if other is None or evidence & other:raise ValueError("source_changed")
    for item in [*raw["entities"],*raw["devices"],*raw["areas"]]:
        names = item.get("labels", [])
        if (not isinstance(names,list) or not all(isinstance(k,str) for k in names)
                or HOUSE_LUX_MARKER in names):
            raise ValueError("source_changed")
    areas = [a for a in raw["areas"] if a["area_id"]==(entry.get("area_id") or device.get("area_id"))]
    if len(areas)!=1:raise ValueError("source_changed")
    # Identity and native role, not the current Lux measurement, identify the
    # prospective claim. A change to this definition or its peer invalidates.
    return (entry, device, areas[0], labels[HOUSE_LUX_MARKER], digest([selection, entry, device, areas[0], labels[HOUSE_LUX_MARKER]]))


def source_selection_review(prior, raw, anchor, selections, other_zones):
    """Compare the actual native anchor with a proposed *set*, not a new anchor.

    One request resolves exact identities and the previous roster. Group
    logic is never inferred from the current Boolean or a group name. The two
    possible simple group truth tables are conditional examples, NOT the
    configured state or a writable options flow.
    """
    def valid_ref(row):
        return (isinstance(row,dict) and set(row)==set(REF_FIELDS)
                and isinstance(row.get("entity_id"),str) and re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,192}",row["entity_id"])
                and isinstance(row.get("member_id"),str) and re.fullmatch(r"registry:[a-f0-9]{32}",row["member_id"])
                and isinstance(row.get("revision"),str) and re.fullmatch(r"[a-f0-9]{64}",row["revision"]))
    if (not valid_ref(anchor) or not isinstance(selections,list) or len(selections)>128
            or not all(valid_ref(s) for s in selections)
            or len({s["entity_id"] for s in selections})!=len(selections)
            or len({s["member_id"] for s in selections})!=len(selections)):
        raise ValueError("invalid_reference")
    configured=prior.get("configured_reference") if prior else None
    if not configured or ref(configured)!=anchor:
        raise ValueError("source_changed")
    identity=identity_index(raw)
    native=identity(anchor["entity_id"])
    if native is None or ref(native)!=anchor:
        raise ValueError("source_changed")
    states={r["entity_id"]:r for r in raw["states"]}
    rows={r["entity_id"]:r for r in raw["entities"]}

    def report(r, local):
        s=states.get(r["entity_id"],{})
        # "local" means admitted in this zone; it does not prove exclusivity.
        # Other zone identities come only from the caller's current admitted
        # registry projection, intersected with its opened owner layout.
        related=sorted(other_zones.get((r["member_id"],r["entity_id"]),()))
        shared=bool(related) or any(ref(item)==ref(r) and item.get("shared") is True
                                    for item in prior["candidates"])
        # If detailed attribution exceeds the bounded display, preserve the
        # shared warning without presenting a truncated list as complete.
        return dict(**ref(r),state=s["state"] if state_ok(s) else None,local=local,
                    shared=shared,other_zones=[dict(zone_id=z,label_id=t) for z,t in related]
                    if len(related)<=128 else [])

    known_baseline={r["member_id"] for r in configured.get("source_ids") or []}
    chosen=[]
    for selected in selections:
        matches=[r for r in prior["candidates"] if ref(r)==selected]
        current=identity(selected["entity_id"])
        if (len(matches)!=1 or current is None or ref(current)!=selected
                or selected==anchor or matches[0]["roleCertain"] is not True
                or matches[0]["group"] or matches[0]["shared"] or current["retired"]
                or not (matches[0]["local"] and (matches[0]["direct"] or selected["member_id"] in known_baseline)
                        or matches[0]["basis"]=="trigger")):
            raise ValueError("source_changed")
        chosen.append(report(current,matches[0]["local"] is True and
                             (matches[0]["direct"] is True or selected["member_id"] in known_baseline)))
    chosen.sort(key=lambda r:r["entity_id"])
    old=configured.get("source_ids")
    baseline=None
    group=rows[anchor["entity_id"]].get("platform")=="group"
    native_roster=states[anchor["entity_id"]].get("attributes",{}).get("entity_id") if group else None
    if group and isinstance(old,list) and isinstance(native_roster,list):
        if (not old or len(old)>128 or len(native_roster)!=len(old)
                or not all(isinstance(eid,str) for eid in native_roster)
                or set(native_roster)!={r["entity_id"] for r in old}):
            raise ValueError("source_changed")
        baseline=[]
        for r in old:
            current=identity(r["entity_id"])
            if not current or current["member_id"]!=r["member_id"]:
                raise ValueError("source_changed")
            baseline.append(report(current,True))
        baseline.sort(key=lambda r:r["entity_id"])
    original={r["member_id"] for r in baseline} if baseline is not None else set()
    proposed={r["member_id"] for r in chosen}

    def possible(seq):
        if not seq or any(s["state"] is None or not s["local"] for s in seq):
            return None
        values=[s["state"]=="on" for s in seq]
        return dict(any="on" if any(values) else "off",all="on" if all(values) else "off")

    return dict(status="presence_source_review",mode="draft",effect="none",write_supported=False,
                anchor=report(native,True),native_group=group,
                existing=baseline,selection=chosen,added=[r for r in chosen if r["member_id"] not in original] if baseline is not None else None,
                omitted=[r for r in baseline if r["member_id"] not in proposed] if baseline is not None else None,
                examples=dict(existing=possible(baseline),selection=possible(chosen)) if baseline is not None else None,
                dependency_review="required",configured_group_operator=None)


# Native Home Assistant areas already store these two sensor references.
# A free reference here is an explicitly null field, never an omitted field.
CLIMATE_AREA_FIELDS={"temperature":"temperature_entity_id","humidity":"humidity_entity_id"}
_CLIMATE_DERIVED=frozenset(("group","min_max","template","integration","utility_meter",
                            "derivative","filter","statistics","trend","average"))


def climate_area_references(raw, view, marker, *, at=None, history=False, alternatives=False):
    """Offer one native area reference at a time; no edits to a group or anchor.

    Only the explicitly assigned anchor area is eligible, not a guessed area
    or a zone's other physical subareas. Reports qualify availability and units;
    no measurement value is used as the durable identity of a choice.
    """
    from datetime import datetime, timedelta, timezone
    from math import isfinite
    from member_view import anchor_labels, candidates
    at=at or datetime.now(timezone.utc)
    out,proofs=[],{}
    def index(rows,k):
        items={r[k]:r for r in rows}
        if len(items)!=len(rows): raise ValueError("ambiguous_native_inventory")
        return items
    try:
        er=index(raw["entities"],"entity_id")
        ds=index(raw["devices"],"id")
        subjects=index(raw["states"],"entity_id")
        areas=index(raw["areas"],"area_id")
        labels=index(raw["labels"],"label_id")
        accepted,_=anchor_labels(raw,marker)
        allowed=valid_anchors(view,marker)
        members=candidates(view,marker)
    except (ValueError,TypeError,KeyError,AttributeError):
        return out,proofs
    def uid(r):
        return r["entity_id"].partition(".")[0],r.get("platform"),r.get("unique_id")
    counts=Counter(uid(r) for r in er.values() if all(isinstance(v,str) and v for v in uid(r)))
    registry_counts=Counter(r["id"] for r in er.values() if isinstance(r.get("id"),str))
    def place(r):
        key=r.get("device_id")
        aid=r.get("area_id") or (ds.get(key,{}).get("area_id") if isinstance(key,str) else None)
        return aid if isinstance(aid,str) else None
    anchor_areas=Counter(place(er[eid]) for eid in accepted)
    tags=set(accepted.values())
    stations={key:station_evidence(dev) for key,dev in ds.items()}
    duplicates=Counter(pair for pairs in stations.values() if pairs for pair in pairs)

    # Existing HA display scope already admits a child via its explicitly
    # labelled device. A shared physical station cannot be treated as an
    # exclusive inherited reference merely because one child has no labels.
    children={}
    for entry in er.values():
        did=entry.get("device_id")
        if isinstance(did,str):
            children.setdefault(did,[]).append(entry)
    def inherited_scope(did,tag,dtags):
        claims=set(dtags)&tags
        evidence=[]
        for entry in children.get(did,[]):
            labels_here=entry.get("labels")
            if (not isinstance(labels_here,list)
                    or not all(isinstance(t,str) and t in labels for t in labels_here)
                    or len(set(labels_here))!=len(labels_here)):
                return None
            claims.update(set(labels_here)&tags)
            # Direct child assignments and identity are bound independently
            # of the name of the area, the station, or the effective scope.
            evidence.append([entry["entity_id"],entry.get("id"),entry.get("device_id"),
                             entry.get("area_id"),sorted(labels_here)])
        return sorted(evidence) if claims=={tag} else None

    def entity_core(eid,aid,tag,*,allow_device_label=False):
        r=er.get(eid,{})
        if (not r or not isinstance(r.get("id"),str) or not re.fullmatch(r"[a-f0-9]{32}",r["id"])
                or registry_counts[r["id"]]!=1 or not all(isinstance(s,str) and s for s in uid(r))
                or counts[uid(r)]!=1 or place(r)!=aid
                or r.get("hidden_by",True) is not None or r.get("disabled_by",True) is not None
                or not isinstance(r.get("labels"),list) or any(not isinstance(t,str) or t not in labels for t in r["labels"])
                or len(set(r["labels"]))!=len(r["labels"])
                or "delete" in r["labels"]):
            return None
        did=r.get("device_id")
        device=ds.get(did) if isinstance(did,str) else None
        if did is not None and (not device or device.get("hidden_by") is not None
                or device.get("disabled_by") is not None or not stations[did]
                or any(duplicates[x]!=1 for x in stations[did])):
            return None
        dtags=[]
        if device:
            dtags=device.get("labels",[])
            if (not isinstance(dtags,list) or not all(isinstance(t,str) and t in labels for t in dtags)
                    or len(set(dtags))!=len(dtags) or "delete" in dtags
                    or set(dtags)&(tags-{tag})):
                return None
        direct=set(r["labels"])&tags
        inherited=None
        if direct!={tag}:
            # Only a sensor's real and unique physical device can provide
            # its missing direct zone tag. No anchor migration, area-only
            # co-location, guessed name, or conflicting child-zone labels.
            if (not allow_device_label or not eid.startswith("sensor.") or not device
                    or (set(r["labels"])|set(dtags))&tags!={tag}
                    or not (tag in dtags and not direct)):
                return None
            inherited=inherited_scope(did,tag,dtags)
            if inherited is None:return None
        entity_fields=("id","entity_id","platform","unique_id","config_entry_id","device_id","area_id","hidden_by","disabled_by")
        device_fields=("id","identifiers","connections","area_id","hidden_by","disabled_by","labels")
        return [{k:r.get(k) for k in entity_fields},sorted(r["labels"]),
                {k:device.get(k) for k in device_fields} if device else None,
                inherited]
    def report(eid,kind,unit=None):
        s=subjects.get(eid,{})
        a=s.get("attributes")
        r=er[eid]
        if (not isinstance(a,dict) or a.get("device_class")!=kind
                or any(r.get(k) not in (None,kind) for k in ("device_class","original_device_class"))
                or any(a.get(k,False) is not False for k in ("restored","assumed_state"))):
            return None
        u=a.get("unit_of_measurement")
        if (u not in (("°C","°F") if kind=="temperature" else ("%",))
                or unit is not None and u!=unit):
            return None
        # Recorder comparison is a separate read-only contract. A current
        # missing value cannot erase an otherwise explicit roster and unit;
        # historical samples/gaps are judged individually by the series.
        if history:
            return u,a
        value=s.get("state")
        if (not isinstance(value,str) or len(value)>40
                or not re.fullmatch(r"[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d{1,3})?",value,re.ASCII)):
            return None
        x=float(value)
        if not isfinite(x) or (kind=="temperature" and x<(-273.15 if u=="°C" else -459.67)) or (kind=="humidity" and not 0<=x<=100):
            return None
        # The same freshness bound as the zone's numerical comparison;
        # never fill a missing report timestamp with 'now'.
        stamp=s.get("last_reported",s.get("last_updated"))
        if not isinstance(stamp,str) or len(stamp)>64: return None
        try:
            t=datetime.fromisoformat(stamp)
            if t.tzinfo is None or not at-timedelta(hours=3)<=t<=at: return None
        except (ValueError,TypeError,OverflowError):
            return None
        return u,a
    for anchor,tag in sorted(accepted.items()):
        r=er[anchor]
        rid=r.get("id")
        scope=("ha-zone-"+str(rid),tag)
        aid=place(r)
        area=areas.get(aid)
        if (scope not in allowed or not area or not isinstance(aid,str) or not aid or len(aid)>255
                or anchor_areas[aid]!=1 or not isinstance(area.get("labels"),list)
                or not all(isinstance(t,str) and t in labels for t in area["labels"])
                or set(area["labels"]) & tags != {tag}):
            continue
        anchor_core=entity_core(anchor,aid,tag)
        if (not anchor_core or not isinstance(subjects.get(anchor,{}).get("attributes"),dict)
                or not history and not state_ok(subjects.get(anchor,{}))):
            continue
        item=dict(zone_id=scope[0],label_id=tag,area_id=aid)
        local={key[-1]:key[-2] for key in members if key[:2]==scope}
        for role,field in CLIMATE_AREA_FIELDS.items():
            status="unknown" if field not in area else "unbound" if area[field] is None else "configured"
            choices=[]
            if alternatives:
                # A separate read-only comparison. Neither candidate nor
                # revision can acquire a first-assignment or write ticket.
                if status!="configured":continue
                old_id=area[field]
                if not isinstance(old_id,str) or old_id not in local or not old_id.startswith("sensor."):continue
                def group_claim(attrs,*,report_attrs=False):
                    return ((report_attrs and "entity_id" in attrs)
                            or any(k in attrs for k in ("group_entities","group_members","source_entity_id","members"))
                            or any(attrs.get(k,False) is not False for k in ("is_group","is_hue_group")))
                def point(eid,unit=None):
                    if eid not in local or not eid.startswith("sensor."):return None
                    identity=entity_core(eid,aid,tag,allow_device_label=True)
                    rep=report(eid,role,unit) if identity else None
                    row=er[eid]; device=ds.get(row.get("device_id"),{})
                    # This is a claimed physical measurement point, not just
                    # an arbitrary native sensor string or named derived value.
                    if (not rep or row["platform"] in _CLIMATE_DERIVED
                        or not device or device.get("entry_type") is not None
                        or not stations.get(row.get("device_id"))
                        or group_claim(rep[1],report_attrs=True) or group_claim(row) or group_claim(device)):return None
                    return [identity,rep[0]]
                def record(eid,kind,unit,identity,sources,inputs):
                    return dict(entity_id=eid,member_id=local[eid],kind=kind,unit=unit,source_ids=sources,
                        revision=digest(["area-climate-alternative-v1",scope,role,area,anchor_core,identity,unit,sources,inputs]))
                old_identity=entity_core(old_id,aid,tag,allow_device_label=True)
                old_report=report(old_id,role) if old_identity else None
                if not old_report:continue
                unit,attrs=old_report
                old_platform=er[old_id]["platform"]
                if old_platform in ("group","min_max"):
                    ids=attrs.get("entity_id")
                    if (not isinstance(ids,list) or not 2<=len(ids)<=8
                        or not all(isinstance(v,str) for v in ids) or len(set(ids))!=len(ids)
                        or old_id in ids or any(attrs.get(k,ids)!=ids for k in ("group_entities","group_members","members"))
                        or "source_entity_id" in attrs or attrs.get("is_hue_group",False) is not False):continue
                    sources=sorted(ids);inputs=[point(eid,unit) for eid in sources]
                    if any(x is None for x in inputs):continue
                    old=record(old_id,"group",unit,old_identity,sources,inputs)
                elif point(old_id,unit):
                    old=record(old_id,"sensor",unit,old_identity,[],[])
                else:continue
                for eid in sorted(local):
                    if eid==old_id:continue
                    found=point(eid,unit)
                    if not found:continue
                    if old["kind"]=="sensor" and er[eid].get("device_id")==er[old_id].get("device_id"):continue
                    choices.append(record(eid,"sensor",unit,found[0],[],[]))
                    if len(choices)>MAX_CANDIDATES:break
                if not choices or len(choices)>MAX_CANDIDATES:continue
                out.append(dict(zone_id=scope[0],label_id=tag,area_id=aid,role=role,
                    configured_reference=old,candidates=choices,effect="draft-only",
                    consumer_status="unknown",write_supported=False))
                continue
            if (not history and status=="unbound") or (history and status=="configured"):
                configured=area[field] if history else None
                def leaf(eid,unit=None):
                    if eid not in local or not eid.startswith("sensor."):
                        return None
                    identity=entity_core(eid,aid,tag,allow_device_label=True)
                    rep=report(eid,role,unit) if identity else None
                    if (not rep or er[eid]["platform"] in _CLIMATE_DERIVED
                            or any(k in rep[1] for k in ("entity_id","group_entities"))):
                        return None
                    return [identity,rep[0]]
                for eid in sorted(local):
                    if (not eid.startswith("sensor.") or eid==anchor
                            or history and eid!=configured):
                        continue
                    identity=entity_core(eid,aid,tag,allow_device_label=True)
                    rep=report(eid,role) if identity else None
                    if not rep: continue
                    u,a=rep
                    platform=er[eid]["platform"]
                    # A native min_max reporter exposes the configured
                    # entity_id roster too (HA Core 2026.12.3). Only the
                    # read-only existing-reference comparison accepts it;
                    # never infer its algorithm or widen first binding.
                    if platform=="group" or history and platform=="min_max":
                        ids=a.get("entity_id")
                        if (not isinstance(ids,list) or not 2<=len(ids)<=(8 if history else 128)
                                or not all(isinstance(v,str) for v in ids)
                                or len(set(ids))!=len(ids) or eid in ids
                                or a.get("group_entities",ids)!=ids):
                            continue
                        sources=sorted(ids)
                        inputs=[leaf(x,u) for x in sources]
                        if any(v is None for v in inputs):continue
                        kind="group"
                    elif not history and leaf(eid):
                        kind,sources,inputs="sensor",[],[]
                    else:
                        continue
                    rev=digest(["area-climate-history-v1" if history else "area-climate-v1",
                                scope,role,area,anchor_core,identity,u,sources,inputs])
                    record=dict(entity_id=eid,member_id=local[eid],revision=rev,kind=kind,source_ids=sources,unit=u)
                    choices.append(record)
                    proofs[(*scope,aid,role,local[eid])]=(record,area)
                    if len(choices)>MAX_CANDIDATES:
                        # Do not silently drop valid alternatives.
                        for record in choices:
                            proofs.pop((*scope,aid,role,record["member_id"]),None)
                        choices=[];status="unknown";break
            item[role]=dict(status=status,candidates=choices)
        if not alternatives:out.append(item)
    return out,proofs


def stable_climate_alternatives(before,raw,initial_view,view,marker):
    """Same scope and exact identity across the already loaded two snapshots."""
    prior,_=climate_area_references(before,initial_view,marker,alternatives=True)
    latest,_=climate_area_references(raw,view,marker,alternatives=True)
    old={(r["zone_id"],r["label_id"],r["area_id"],r["role"]):r for r in prior}
    out=[]
    for row in latest:
        previous=old.get(tuple(row[k] for k in ("zone_id","label_id","area_id","role")))
        if not previous or previous["configured_reference"]!=row["configured_reference"]:continue
        row["candidates"]=[c for c in row["candidates"] if c in previous["candidates"]]
        if row["candidates"]:out.append(row)
    return out


def stable_climate_area_references(before, raw, initial_view, view, marker):
    previous, first=climate_area_references(before,initial_view,marker)
    current, last=climate_area_references(raw,view,marker)
    old={(r["zone_id"],r["label_id"],r["area_id"]):r for r in previous}
    offers={}
    for row in current:
        scope=tuple(row[k] for k in ("zone_id","label_id","area_id"))
        for role in CLIMATE_AREA_FIELDS:
            decl=row[role]
            if old.get(scope,{}).get(role,{}).get("status")!=decl["status"]:
                row[role]=dict(status="unknown",candidates=[])
                continue
            stable=[]
            for record in decl["candidates"]:
                key=(*scope,role,record["member_id"])
                if first.get(key)==last.get(key):
                    stable.append(record);offers[key]=record["revision"]
            decl["candidates"]=stable
    return current,offers


def climate_history_rows(raw,view,marker):
    """Today’s admitted group of an already configured native area role.

    Do not create a group, assume an averaging method, or reinterpret a
    user-chosen candidate as the configured reference. Limit Recorder reads
    to one group and at most eight explicitly verified local leaf sources.
    """
    profiles,_=climate_area_references(raw,view,marker,history=True)
    records=[]
    for p in profiles:
        for role in CLIMATE_AREA_FIELDS:
            decl=p[role]
            if decl["status"]!="configured" or len(decl["candidates"])!=1:
                continue
            candidate=decl["candidates"][0]
            if candidate["kind"]!="group":
                continue
            records.append(dict(candidate,kind="aggregate",sources_complete=True,
                                role=role,**{k:p[k] for k in ("zone_id","label_id","area_id")}))
    return records


def stable_climate_history_rows(before,raw,initial_view,view,marker):
    prior=climate_history_rows(before,initial_view,marker)
    return [r for r in climate_history_rows(raw,view,marker) if r in prior]

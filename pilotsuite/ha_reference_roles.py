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


def source_selection_review(prior, raw, anchor, selections):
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
        return dict(**ref(r),state=s["state"] if state_ok(s) else None,local=local)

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

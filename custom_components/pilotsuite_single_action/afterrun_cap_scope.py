"""Attest a progressive maximum timer step for read-only comparison."""
from collections.abc import Mapping
from copy import deepcopy
import re

from .afterrun_nearby import compare_nearby_caps
from .afterrun_recorder_projection import project_recorder_caps

MODEL="pilotsuite/afterrun-progressive-cap/1"
_ROLES=("baseline","maximum","occupied_step_minutes","extra_per_step")
_ID=re.compile(r"[a-z_]+\.[a-z0-9_]{1,128}\Z")


def _progressive_leave(config,path,review):
    if path!="action/0/choose/6/sequence/0":
        return False
    source,latch,usage,timer=(review.get(k) for k in ("source","latch","usage_timer","timer"))
    for entity,domain in zip((source,latch,usage,timer),("binary_sensor","input_boolean","timer","timer"),strict=True):
        if not isinstance(entity,str) or not _ID.fullmatch(entity) or not entity.startswith(domain+"."):
            return False
    if timer==usage:
        return False
    try:
        triggers=config["triggers"]
        branch=config["actions"][0]["choose"][6]
        wanted={"trigger":"state","entity_id":source,"to":"off","id":"ruhe"}
        if not isinstance(triggers,list) or [tr for tr in triggers if isinstance(tr,Mapping) and tr.get("id")=="ruhe"]!=[wanted]:
            return False
        conditions=branch["conditions"]
        if not isinstance(conditions,list) or len(conditions)!=5:
            return False
        gate=conditions[0]
        if (not isinstance(gate,Mapping) or set(gate)!={"condition","id"} or gate["condition"]!="trigger"
                or not isinstance(gate["id"],list) or sorted(gate["id"])!=["manuell_gesetzt","neustart","nutzung_ende","ruhe"]):
            return False
        for row,(entity,states) in zip(conditions[1:],((source,["off"]),(latch,["on"]),
                (usage,["idle","paused"]),(timer,["idle"])),strict=True):
            if (not isinstance(row,Mapping) or set(row)!={"condition","entity_id","state"}
                    or row["condition"]!="state" or row["entity_id"]!=entity):
                return False
            value=row["state"]
            values=[value] if isinstance(value,str) else value
            if not isinstance(values,list) or sorted(values)!=states:
                return False
        return True
    except (KeyError,IndexError,TypeError):
        return False


def project_cap_scope(scope,review,current,*,readable):
    """Require the independently reviewed loaded route, macro and helper bindings."""
    if (type(scope) is not tuple or len(scope)!=4 or not all(isinstance(s,str) for s in scope)
            or not isinstance(review,Mapping) or not isinstance(current,Mapping) or review.get("model")!=MODEL
            or review.get("scope")!=scope or current.get("scope")!=scope):
        return None
    anchor,rule,helper,path=scope
    if any(not _ID.fullmatch(item) or item.partition(".")[0]!=domain
           for item,domain in zip((anchor,rule,helper),("binary_sensor","automation","input_number"),strict=True)):
        return None
    timer=current.get("timer")
    if (timer!=review.get("timer") or not isinstance(timer,str) or not _ID.fullmatch(timer) or not timer.startswith("timer.")
            or current.get("native_rule_id")!=review.get("native_rule_id")
            or not isinstance(current.get("native_rule_id"),str) or not current["native_rule_id"]):
        return None
    config=current.get("config")
    if (not isinstance(config,Mapping) or config!=review.get("config") or config.get("id")!=current["native_rule_id"]
            or not isinstance(current.get("revision"),str) or not current["revision"]
            or not _progressive_leave(config,path,review)):
        return None
    macro=current.get("verified_macro")
    if (not isinstance(macro,Mapping) or macro.get("profile")!="fp2_occupancy_steps_v1"
            or not isinstance(macro.get("revision"),str) or not re.fullmatch(r"[a-f0-9]{64}",macro["revision"])
            or macro["revision"]!=review.get("macro_sha256") or macro.get("axis_helpers")!=review.get("helpers")):
        return None
    try:
        step=config["actions"][0]["choose"][6]["sequence"][0]
    except (KeyError,TypeError,IndexError):
        return None
    if (not isinstance(step,Mapping) or step.get("action")!="timer.start" or step.get("target")!={"entity_id":timer}
            or step.get("data")!=review.get("duration_data") or not isinstance(step.get("data"),Mapping)):
        return None
    roles,records=review.get("helpers"),current.get("helpers")
    if (not isinstance(roles,Mapping) or set(roles)!=set(_ROLES) or roles["maximum"]!=helper
            or not isinstance(records,Mapping) or set(records)!=set(_ROLES)):
        return None
    used={anchor,rule,timer,review["source"],review["latch"],review["usage_timer"]}
    values={}
    for role in _ROLES:
        entity,row=roles[role],records[role]
        if (not isinstance(entity,str) or not _ID.fullmatch(entity) or not entity.startswith("input_number.")
                or entity in used or not isinstance(row,Mapping) or row.get("entity")!=entity
                or row.get("available") is not True
                or row.get("authority")!=("reviewed_global_macro" if role=="extra_per_step" else "native_zone")
                or not isinstance(row.get("revision"),str) or not row["revision"] or type(row.get("value")) is not int):
            return None
        values[role]=row["value"]
        used.add(entity)
    owned=current.get("scoped_entities")
    if not isinstance(owned,frozenset) or not (used-{roles["extra_per_step"]})<=owned or any(readable(e) is not True for e in used):
        return None
    grid=records["maximum"].get("grid")
    if type(grid) is not tuple or len(grid)!=3 or any(type(n) is not int for n in grid) or grid[2]!=1:
        return None
    values.update(configurable_min=grid[0],configurable_max=grid[1])
    if not (1<=grid[0]<=values["baseline"]<=values["maximum"]<=grid[1]<=120
            and 1<=values["occupied_step_minutes"]<=120 and 0<=values["extra_per_step"]<=60):
        return None
    return dict(model=MODEL,scope=scope,rule_revision=current["revision"],macro_revision=macro["revision"],
                helper_revisions=tuple(records[k]["revision"] for k in _ROLES),values=values)


async def read_cap_comparison(scope,*,resolve,read_eligible,read_recorder_inputs=None):
    proof=await resolve(scope)
    if not isinstance(proof,Mapping) or proof.get("scope")!=scope or proof.get("model")!=MODEL:
        return None
    proof=deepcopy(dict(proof))
    try:
        cases=await read_eligible(deepcopy(proof))
    except (TimeoutError,KeyError,OSError,ValueError):
        cases=None
    if await resolve(scope)!=proof:
        return None
    result=compare_nearby_caps(cases,**proof["values"]) if cases is not None else None
    if not result and callable(read_recorder_inputs):
        try:
            rows=await read_recorder_inputs(deepcopy(proof))
        except (TimeoutError,KeyError,OSError,ValueError):
            rows=None
        if await resolve(scope)!=proof:
            return None
        keys={"start","end","source","timer","guard","discontinuities"}
        if type(rows) is dict and set(rows) in (keys, keys | {"leave_gate"}):
            model=project_recorder_caps(**rows,values=proof["values"])
            if model and model["status"]=="indicative_preview":
                result=model
    anchor,rule,helper,path=scope
    return dict(anchor=anchor,rule=rule,helper=helper,path=path,
                status=result["status"] if result else "insufficient_evidence",comparison=result,execution_available=False)

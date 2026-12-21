"""Attest a future timer run using an independent observed anchor and Core trace."""
from collections.abc import Mapping
from copy import deepcopy
from dataclasses import dataclass
import re

from .afterrun_evidence import context, field, stamp

_ID=re.compile(r"[A-Za-z0-9_-]{1,128}")
_RUN=re.compile(r"[0-9a-f]{32}")


@dataclass(frozen=True,slots=True)
class PendingNativeRun:
    binding: tuple
    native_rule_id: str
    run_id: str
    context_id: str
    anchor_context: str
    event_time: float


def candidate(*,proof,data,event_context,time_fired,anchor_before,anchor_after):
    """Match one Core-local exact automation_triggered event and observed anchor edge."""
    if not isinstance(proof,Mapping) or not isinstance(data,Mapping):
        return None
    binding,native=proof.get("binding"),proof.get("native_rule_id")
    if type(binding) is not tuple or len(binding)!=5 or not isinstance(native,str) or not _ID.fullmatch(native):
        return None
    anchor,rule,_,_,_=binding
    run_id,ctx,anchor_ctx=data.get("run_id"),field(event_context,"id"),context(anchor_after)
    at,edge=stamp(time_fired),stamp(field(anchor_after,"last_updated"))
    if (data.get("entity_id")!=rule or data.get("item_id")!=native
            or not isinstance(run_id,str) or not _RUN.fullmatch(run_id)
            or not all(isinstance(value,str) and _ID.fullmatch(value) for value in (ctx,anchor_ctx))
            or ctx==anchor_ctx or field(event_context,"parent_id")!=anchor_ctx or field(event_context,"user_id") is not None
            or field(anchor_before,"entity_id")!=anchor or field(anchor_after,"entity_id")!=anchor
            or (field(anchor_before,"state"),field(anchor_after,"state"))!=("on","off")
            or at is None or edge is None or not 0<=at-edge<=5):
        return None
    for row in (anchor_before,anchor_after):
        attrs=field(row,"attributes")
        if not isinstance(attrs,Mapping) or attrs.get("restored") or attrs.get("assumed_state"):
            return None
    return PendingNativeRun(binding,native,run_id,ctx,anchor_ctx,at)


async def finish_candidate(pending,*,resolve,read_trace):
    """Return one verified internal trace, without making a coverage claim."""
    if not isinstance(pending,PendingNativeRun):
        return None
    try:
        proof=await resolve()
        if (not isinstance(proof,Mapping) or not isinstance(proof.get("config"),Mapping)
                or (proof.get("binding"),proof.get("native_rule_id"))!=(pending.binding,pending.native_rule_id)):
            return None
        proof=deepcopy(dict(proof))
        raw=await read_trace("automation."+pending.native_rule_id,pending.run_id)
        if await resolve()!=proof or not isinstance(raw,Mapping):
            return None
    except (TimeoutError,KeyError,ValueError,OSError,TypeError):
        return None
    ctx=raw.get("context")
    if (raw.get("domain")!="automation" or raw.get("item_id")!=pending.native_rule_id or raw.get("run_id")!=pending.run_id
            or raw.get("config")!=proof["config"] or raw.get("state")!="stopped" or raw.get("script_execution")!="finished"
            or raw.get("error") or raw.get("not_triggered")
            or field(ctx,"id")!=pending.context_id or field(ctx,"parent_id")!=pending.anchor_context):
        return None
    trace=raw.get("trace")
    if not isinstance(trace,Mapping) or len(trace)>160:
        return None
    trigger_rows=[value for key,value in trace.items() if isinstance(key,str) and re.fullmatch(r"trigger/\d+",key)]
    if len(trigger_rows)!=1 or not isinstance(trigger_rows[0],(list,tuple)) or len(trigger_rows[0])!=1:
        return None
    trigger=field(field(trigger_rows[0][0],"changed_variables"),"trigger")
    before,after=field(trigger,"from_state"),field(trigger,"to_state")
    if (field(trigger,"platform")!="state" or field(trigger,"entity_id")!=pending.binding[0]
            or field(before,"entity_id")!=pending.binding[0] or field(after,"entity_id")!=pending.binding[0]
            or (field(before,"state"),field(after,"state"))!=("on","off") or context(after)!=pending.anchor_context):
        return None
    return raw

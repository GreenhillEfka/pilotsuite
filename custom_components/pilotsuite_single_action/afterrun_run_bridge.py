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


@dataclass(frozen=True,slots=True)
class CompletionContract:
    trigger_id:str
    stop:str


def declared_completion(proof):
    """Only the native reviewed three-trigger, literal stop completion shape."""
    if not isinstance(proof,Mapping):return None
    binding,config=proof.get('binding'),proof.get('config')
    if type(binding) is not tuple or len(binding)!=5 or not isinstance(config,Mapping):return None
    anchor,_,_,_,timer=binding
    try:
        away,pulse,done=config['triggers']
        ids=(away['id'],pulse['id'],done['id'])
        if len(set(ids))!=3 or not all(type(value) is str and value for value in ids):return None
        motion=pulse['entity_id']
        if (type(motion) is not str or not motion.startswith('binary_sensor.') or motion==anchor
                or away!={'trigger':'state','entity_id':anchor,'to':'off','id':ids[0]}
                or pulse!={'trigger':'state','entity_id':motion,'to':'on','id':ids[1]}
                or done!={'trigger':'event','event_type':'timer.finished','event_data':{'entity_id':timer},'id':ids[2]}):
            return None
        choose,follow=config['actions']
        first,completion=choose['choose']
        start,=first['sequence']
        stop=completion['sequence'][0]['stop']
        if (type(stop) is not str or type(start) is not dict or set(start)!={'action','target','data'}
                or start['action']!='timer.start' or start['target']!={'entity_id':timer}
                or type(start['data']) is not dict or set(start['data'])!={'duration'}):
            return None
        def when(key):return [{'condition':'trigger','id':key}]
        expected=[{'choose':[{'conditions':when(ids[0]),'sequence':[start]},
                             {'conditions':when(ids[2]),'sequence':[{'stop':stop}]}]},
                  {'if':when(ids[1]),'then':[start]}]
        return CompletionContract(ids[2],stop) if config['actions']==expected else None
    except (AttributeError,IndexError,KeyError,TypeError,ValueError):
        return None


@dataclass(frozen=True,slots=True)
class PendingCompletion:
    binding:tuple
    native_rule_id:str
    contract:CompletionContract
    run_id:str
    context_id:str
    finish_context:str
    finish_time:float
    deadline:float


def completion_candidate(*,proof,data,event_context,time_fired,finish_context,finish_time,deadline):
    """A same-rule automation run is provisional only on exact finished event."""
    contract=declared_completion(proof)
    if contract is None or not isinstance(data,Mapping):return None
    binding,native=proof.get('binding'),proof.get('native_rule_id')
    run_id,ctx,at=data.get('run_id'),field(event_context,'id'),stamp(time_fired)
    if (not isinstance(native,str) or not _ID.fullmatch(native)
            or data.get('entity_id')!=binding[1] or data.get('item_id')!=native
            or not isinstance(run_id,str) or not _RUN.fullmatch(run_id)
            or not all(isinstance(value,str) and _ID.fullmatch(value) for value in (ctx,finish_context))
            or ctx==finish_context or field(event_context,'parent_id')!=finish_context
            or field(event_context,'user_id') is not None
            or not isinstance(finish_time,(int,float)) or not isinstance(deadline,(int,float))
            or at is None or not 0<=at-finish_time<=5):
        return None
    return PendingCompletion(binding,native,contract,run_id,ctx,finish_context,finish_time,deadline)


async def finish_completion_candidate(pending,*,resolve,read_trace):
    """Attest the exact literal stop branch, never ignore a broad rule run."""
    if not isinstance(pending,PendingCompletion):return False
    try:
        proof=await resolve()
        if (not isinstance(proof,Mapping) or declared_completion(proof)!=pending.contract
                or (proof.get('binding'),proof.get('native_rule_id'))!=(pending.binding,pending.native_rule_id)):
            return False
        proof=deepcopy(dict(proof))
        raw=await read_trace('automation.'+pending.native_rule_id,pending.run_id)
        if await resolve()!=proof or not isinstance(raw,Mapping):return False
        ctx=raw.get('context')
        if (raw.get('domain')!='automation' or raw.get('item_id')!=pending.native_rule_id
                or raw.get('run_id')!=pending.run_id or raw.get('config')!=proof['config']
                or raw.get('state')!='stopped' or raw.get('script_execution')!='finished'
                or raw.get('error') or raw.get('not_triggered')
                or field(ctx,'id')!=pending.context_id or field(ctx,'parent_id')!=pending.finish_context
                or field(ctx,'user_id') is not None):return False
        trace=raw.get('trace')
        paths={'trigger/2','action/0','action/0/choose/0','action/0/choose/0/conditions/0',
               'action/0/choose/1','action/0/choose/1/conditions/0','action/0/choose/1/sequence/0'}
        if not isinstance(trace,Mapping) or set(trace)!=paths:return False
        for path,rows in trace.items():
            if not isinstance(rows,(list,tuple)) or len(rows)!=1:return False
            row=rows[0];result=field(row,'result')
            if field(row,'error') or field(row,'path')!=path or field(result,'params') is not None:return False
        trigger=field(field(trace['trigger/2'][0],'changed_variables'),'trigger')
        event=field(trigger,'event');data=field(event,'data')
        if (field(trigger,'id')!=pending.contract.trigger_id or field(trigger,'platform')!='event'
                or field(event,'event_type')!='timer.finished' or context(event)!=pending.finish_context
                or stamp(field(event,'time_fired'))!=pending.finish_time
                or not isinstance(data,Mapping) or data.get('entity_id')!=pending.binding[4]
                or stamp(data.get('finished_at'))!=pending.deadline):return False
        stop=field(trace['action/0/choose/1/sequence/0'][0],'result')
        return isinstance(stop,Mapping) and dict(stop)=={'stop':pending.contract.stop,'error':False}
    except (AttributeError,KeyError,TypeError,ValueError,TimeoutError,OSError):
        return False

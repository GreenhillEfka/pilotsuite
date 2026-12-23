"""Attest one bounded timer opportunity before including it in a replay."""
from collections.abc import Mapping
from datetime import datetime
import re


def stamp(value):
    try:
        if isinstance(value,str):
            value=datetime.fromisoformat(value)
        return value.timestamp() if isinstance(value,datetime) and value.utcoffset() is not None else None
    except (ValueError,OverflowError,OSError):
        return None


def field(obj,key):
    return obj.get(key) if isinstance(obj,Mapping) else getattr(obj,key,None)


def context(obj):
    return field(field(obj,'context'),'id')


def exact_timer_start(raw, *, timer, baseline, expected_path):
    """Project only a positive exact timer.start action, not an outcome."""
    if (not isinstance(raw,Mapping) or type(baseline) is not int or not 5<=baseline<=30
            or expected_path not in ('action/0/choose/0/sequence/0','action/1/then/0')):
        return None
    steps=raw.get('trace')
    if not isinstance(steps,Mapping) or len(steps)>160:return None
    starts=[]
    for path,rows in steps.items():
        if isinstance(path,str) and path.startswith('action/') and isinstance(rows,(list,tuple)):
            for row in rows:
                result=field(row,'result')
                params=field(result,'params')
                if (field(params,'domain'),field(params,'service'))==('timer','start'):
                    starts.append((path,row,result,params))
    if len(starts)!=1:
        return None
    path,row,result,params=starts[0]
    target,data=field(params,'target'),field(params,'service_data')
    # Pinned Core's genuine script trace duplicates its exact resolved target
    # in service_data. Accept that same single timer only, never a conflicting
    # target, additional service fields or broad entity selector.
    duration=(data.get('duration') if isinstance(data,Mapping) and
              (set(data)=={'duration'} or set(data)=={'duration','entity_id'} and
               data['entity_id'] in (timer,[timer])) else None)
    seconds=duration.get('seconds') if isinstance(duration,Mapping) and set(duration)=={'seconds'} else duration
    if (path!=expected_path or field(row,'error') or field(row,'path')!=path
            or field(result,'running_script') is not False
            or target not in ({'entity_id':timer},{'entity_id':[timer]})
            or type(seconds) is not int or not 0<=seconds-baseline*60<=9999):
        return None
    start=stamp(field(row,'timestamp'))
    return (start,seconds) if start is not None else None


def normalize(raw, *, binding, native_rule_id, config, baseline, anchor_rows, timer_rows,
              coverage, nominal_at, guard_clear, completion_at, trace_checked):
    """Match exact native trace, initial timer, attested finish and recorder history.

    Caller must verify authorization, uninterrupted coverage and an independent
    timer.finished event; ignore missing/non-finite or mismatched evidence.
    """
    if (trace_checked is not True or not isinstance(raw,Mapping) or type(baseline) is not int
            or not 5<=baseline<=30 or len(binding)!=5):
        return None
    anchor,_,_,helper,timer=binding
    run_id=raw.get('run_id')
    if (raw.get('domain')!='automation' or raw.get('item_id')!=native_rule_id or raw.get('config')!=config
            or raw.get('script_execution')!='finished' or raw.get('state')!='stopped'
            or raw.get('error') or raw.get('not_triggered')
            or not isinstance(run_id,str) or not re.fullmatch(r'[0-9a-f]{32}',run_id)):
        return None
    steps=raw.get('trace')
    if not isinstance(steps,Mapping) or len(steps)>160:
        return None
    triggers=[rows for key,rows in steps.items() if isinstance(key,str) and re.fullmatch(r'trigger/\d+',key)]
    if len(triggers)!=1 or not isinstance(triggers[0],(list,tuple)) or len(triggers[0])!=1:
        return None
    trigger=field(field(triggers[0][0],'changed_variables'),'trigger')
    before,after=field(trigger,'from_state'),field(trigger,'to_state')
    cause,run=context(after),context(raw)
    if (field(trigger,'platform')!='state' or field(trigger,'entity_id')!=anchor or
        tuple(field(x,'entity_id') for x in (before,after))!=(anchor,anchor) or
        (field(before,'state'),field(after,'state'))!=('on','off') or
        not isinstance(cause,str) or not cause or not isinstance(run,str) or not run or
        field(field(raw,'context'),'parent_id')!=cause):
        return None
    started=exact_timer_start(raw,timer=timer,baseline=baseline,expected_path='action/0/choose/0/sequence/0')
    if started is None:return None
    start,seconds=started
    off_at=stamp(field(after,'last_updated'))
    lo,end=coverage
    if (off_at is None or start is None or lo is None or end is None or not lo<=off_at<=start<=end
            or start-off_at>5 or nominal_at(helper,start)!=baseline):
        return None
    deadline=start+seconds
    if completion_at is None or completion_at>end or guard_clear(start,end) is not True:
        return None

    def rows_in(rows,entity,begin):
        accepted=[]
        for item in rows:
            at=stamp(field(item,'last_updated'))
            attrs=field(item,'attributes')
            if field(item,'entity_id')!=entity or at is None or not isinstance(attrs,Mapping):
                return None
            if begin<=at<=end:
                if attrs.get('restored') or attrs.get('assumed_state'):
                    return None
                accepted.append((at,item))
        return sorted(accepted,key=lambda pair:pair[0])

    occupancy=rows_in(anchor_rows,anchor,off_at)
    timers=rows_in(timer_rows,timer,start)
    if not occupancy or timers is None or len(timers)!=2:
        return None
    actual_off,off=occupancy[0]
    active_at,active=timers[0]
    idle_at,idle=timers[1]
    finish=stamp(field(field(active,'attributes'),'finishes_at'))
    if (actual_off!=off_at or field(off,'state')!='off' or context(off)!=cause
            or field(active,'state')!='active' or context(active)!=run or active_at-start>5
            or finish is None or abs(finish-deadline)>5
            or not finish<=idle_at<=completion_at<=min(end,finish+5)
            or field(idle,'state')!='idle' or any(field(item,'state') not in ('on','off') for _,item in occupancy)):
        return None
    returned=next((at for at,item in occupancy[1:] if field(item,'state')=='on'),None)
    if returned is not None and returned<=start:
        return None
    return dict(id=run_id,binding=binding,independent=True,complete=True,clear_at_start=True,
                external_effect=False,start=start,covered_until=end,trace_duration=seconds,return_at=returned)

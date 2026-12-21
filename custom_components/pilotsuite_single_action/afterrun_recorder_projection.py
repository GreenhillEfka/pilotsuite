"""Indicative progressive-cap replay; Recorder is never a continuity warrant."""
from bisect import bisect_left,bisect_right
from dataclasses import dataclass
from math import floor,isfinite

from .afterrun_nearby import EligibleInterval,compare_nearby_caps

_MAX_ROWS=20000
_WINDOW=14*86400


@dataclass(frozen=True,slots=True)
class RecorderPoint:
    at: float
    state: str
    duration_seconds: int | None=None


def _time(value):
    return type(value) in (float,int) and isfinite(value) and 0<=value<=1e15


def _series(rows,start,end,allowed,*,timer=False):
    if type(rows) not in (tuple,list) or len(rows)>_MAX_ROWS:
        return None
    stamps=[]
    for row in rows:
        if (type(row) is not RecorderPoint or not _time(row.at) or not start<=row.at<=end
                or stamps and row.at<=stamps[-1] or type(row.state) is not str or row.state not in allowed
                or (timer and row.state=="active" and
                    (type(row.duration_seconds) is not int or not 1<=row.duration_seconds<=7200))
                or (not timer or row.state!="active") and row.duration_seconds is not None):
            return None
        stamps.append(row.at)
    return stamps


def project_recorder_caps(*,start,end,source,timer,guard,discontinuities,values,leave_gate=None):
    """Only for scoped reviewed rows, explicit guard state, and known gaps."""
    axes=("baseline","maximum","occupied_step_minutes","extra_per_step","configurable_min","configurable_max")
    if (type(values) is not dict or set(values)!=set(axes) or any(type(values[k]) is not int for k in axes)
            or not _time(start) or not _time(end) or not 0<end-start<=_WINDOW):
        return None
    base,cap,step,extra,lo,hi=(values[k] for k in axes)
    if not (1<=lo<=base<=cap<=hi<=120 and 1<=step<=120 and 0<=extra<=60):
        return None
    horizon=min(hi,cap+2)*60
    a=_series(source,start,end,{"on","off","unknown"})
    t=_series(timer,start,end,{"idle","active","paused","unknown"},timer=True)
    g=_series(guard,start,end,{"clear","blocked","unknown"})
    gate = None if leave_gate is None else _series(leave_gate,start,end,{"clear","blocked","unknown"})
    if (a is None or t is None or g is None or (leave_gate is not None and gate is None) or type(discontinuities) not in (list,tuple)
            or len(discontinuities)>_MAX_ROWS or any(not _time(ts) or not start<=ts<=end for ts in discontinuities)
            or any(before>=after for before,after in zip(discontinuities,discontinuities[1:]))):
        return None
    cases=[]
    considered=0
    for i in range(2,len(source)):
        pre,on,off=source[i-2:i+1]
        if (pre.state,on.state,off.state)!=("off","on","off"):
            continue
        considered+=1
        if gate is not None:
            gate_index=bisect_right(gate,off.at)-1
            if gate_index<0 or leave_gate[gate_index].state!="clear":
                continue
        limit=off.at+horizon
        following=source[i+1] if i+1<len(source) else None
        returned=following.at if following and following.at<=limit and following.state=="on" else None
        if following and following.at<=limit and returned is None:
            continue
        until=returned if returned is not None else limit
        if until>end:
            continue
        j=bisect_left(t,off.at)
        k=bisect_right(g,on.at)-1
        break_i=bisect_left(discontinuities,on.at)
        if (j==0 or j>=len(t) or k<0 or guard[k].state!="clear"
                or any(guard[idx].state!="clear" for idx in range(k+1,bisect_right(g,until)))
                or (break_i<len(discontinuities) and discontinuities[break_i]<=until)):
            continue
        armed=timer[j]
        occupied=off.at-on.at
        expected=min(cap,base+floor(occupied/(step*60))*extra)*60
        if (timer[j-1].state!="idle" or armed.state!="active" or armed.at>min(off.at+2,until)
                or armed.duration_seconds!=expected):
            continue
        later=timer[j+1:bisect_left(t,until) if returned is not None else bisect_right(t,until)]
        deadline=armed.at+expected
        if later:
            if len(later)!=1 or later[0].state!="idle" or abs(later[0].at-deadline)>2:
                continue
        elif deadline+2<until:
            continue
        cases.append(EligibleInterval(occupied,expected,None if returned is None else returned-off.at,until-off.at))
        if len(cases)>10000:
            return None
    report=compare_nearby_caps(cases,**values)
    if not report:
        return dict(status="insufficient_evidence",basis="recorder_indicative",cases=0,
                    excluded=considered,execution_available=False)
    report.update(basis="recorder_indicative",status="indicative_preview",excluded=considered-report["cases"],
                  suggested_minutes=None,execution_available=False)
    return report

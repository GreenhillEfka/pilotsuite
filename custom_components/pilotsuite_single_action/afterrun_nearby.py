"""Review nearby Nachlauf caps on identical attested cases; never apply."""
from dataclasses import dataclass
from math import floor, isfinite

_SCORE_POLICY="short_return_80_unoccupied_hold_20_v1"


@dataclass(frozen=True, slots=True)
class EligibleInterval:
    occupied_seconds: float
    recorded_timer_seconds: int
    returned_after_seconds: float | None
    covered_until_seconds: float


def _seconds(value):
    return type(value) in (float,int) and isfinite(value) and 0<=value<=14*86400


def compare_nearby_caps(intervals,*,baseline,maximum,occupied_step_minutes,extra_per_step,
                        configurable_min=5,configurable_max=120):
    """Inputs must already exclude gaps, manual holds and unclear starts.

    Calibrate each case against the actual recorded timer duration before it
    enters every variant. A score describes presence hold, not light or energy.
    """
    values=(baseline,maximum,occupied_step_minutes,extra_per_step,configurable_min,configurable_max)
    if (any(type(value) is not int for value in values)
            or not 1<=configurable_min<=baseline<=maximum<=configurable_max<=120
            or not 1<=occupied_step_minutes<=120 or not 0<=extra_per_step<=60
            or type(intervals) not in (list,tuple) or len(intervals)>10000):
        return None
    caps=range(max(baseline,maximum-2),min(configurable_max,maximum+2)+1)
    horizon=max(caps)*60
    matched=[]
    exemplars=[]
    for case in intervals:
        if (type(case) is not EligibleInterval or not _seconds(case.occupied_seconds)
                or not _seconds(case.covered_until_seconds) or type(case.recorded_timer_seconds) is not int
                or case.returned_after_seconds is not None and
                    (not _seconds(case.returned_after_seconds) or case.returned_after_seconds<=0
                     or case.returned_after_seconds>case.covered_until_seconds)):
            continue
        if case.covered_until_seconds<horizon and case.returned_after_seconds is None:
            continue
        raw=baseline+floor(case.occupied_seconds/(occupied_step_minutes*60))*extra_per_step
        if min(raw,maximum)*60!=case.recorded_timer_seconds:
            continue
        returned=case.returned_after_seconds
        gap=returned if returned is not None and returned<=horizon else None
        matched.append((raw,gap))
        if min(raw,min(caps))!=min(raw,max(caps)):
            changes_return=(gap is not None and min(raw,min(caps))*60<gap<=min(raw,max(caps))*60)
            exemplar=dict(occupied_seconds=round(case.occupied_seconds),
                          return_within_window_seconds=None if gap is None else round(gap),
                          recorded_timer_seconds=case.recorded_timer_seconds)
            exemplars.append((changes_return,exemplar))
    n=len(matched)
    if n==0:
        return None
    returning=sum(gap is not None for _,gap in matched)
    variants=[]
    for cap in caps:
        holds,misses=0.0,0
        for raw,gap in matched:
            time=min(raw,cap)*60
            misses+=gap is not None and gap>time
            holds+=min(time,gap) if gap is not None else time
        variants.append(dict(minutes=cap,missed_returns=misses,covered_returns=returning-misses,
                             mean_unoccupied_seconds=round(holds/n,3),
                             score=round(100-80*misses/n-20*holds/(n*horizon),2)))
    current=next(row for row in variants if row["minutes"]==maximum)
    recommendations=[row for row in variants if (n>=20 and returning>=5 and
        row["missed_returns"]<=current["missed_returns"] and row["score"]-current["score"]>=1)]
    candidate=max(recommendations,key=lambda row:(row["score"],-abs(row["minutes"]-maximum)),default=None)
    return dict(status="preview",score_policy=_SCORE_POLICY,baseline=baseline,maximum=maximum,
                cases=n,excluded=len(intervals)-n,returns=returning,horizon_seconds=horizon,
                variants=variants,suggested_minutes=candidate["minutes"] if candidate else None,
                example=max(exemplars,key=lambda item:item[0],default=(False,None))[1],
                execution_available=False)

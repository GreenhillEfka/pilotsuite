"""Private denominator-first paired horizon accounting.

An exact departure ledger observes the anchor, timer, helper, and guards, not
every possible affected action writer. This projection can prove whether *all*
declared departures have a comparable fixed horizon. It deliberately cannot
create QualityAttestation, QualityCohortAttestation, score or advice.
"""
from dataclasses import dataclass

from .afterrun_departure_ledger import DepartureLedger
from .afterrun_observer_lifecycle import MAX_WINDOW_SECONDS


def paired_horizon_accounting(ledger):
    """Return bounded aggregate evidence from a sealed private ledger only.

    The end was fixed before any events. If any declared departure cannot be
    assigned an independently observed, non-overlapping horizon, discard the
    comparison instead of quietly filtering the denominator by outcome.
    """
    if type(ledger) is not DepartureLedger:
        return None
    cases=ledger.cases
    result=dict(status='window_unconfirmed',departures=len(cases),resolved=0,
                returns=0,no_observed_return_within_horizon=0,ambiguous=0,incomplete=0,
                action_scope_complete=False,quality_available=False)
    if not ledger.valid or not ledger.sealed or ledger.sealed_end is None:
        return result
    end=ledger.planned_end
    # Finite plan is optional in the private ledger; production caller has
    # not supplied one yet. An outcome-selected stop is not a valid cohort.
    if end is None:
        result['status']='window_not_predeclared';return result
    if end!=ledger.boundary.starts_wall+ledger._window_seconds:
        return result
    if not end<=ledger.sealed_end<=end+5 or ledger.last>end:
        result['status']='fixed_window_not_completed';return result
    prior_end=None
    for case in cases:
        if (case.unresolved or not case.trace_verified or case.finished is None
                or case.trace_start is None or case.trace_seconds is None or case.finished>end):
            result['incomplete']+=1;continue
        start=case.trace_start
        a=case.trace_seconds
        b=a+(ledger.variant-ledger.baseline)*60
        horizon_end=start+max(a,b)+120
        # Both hypothetical delays share the same end; an adjacent departure
        # inside that horizon would confound the independent opportunity.
        if (not ledger.boundary.starts_wall<=case.at<=start<horizon_end<=end
                or prior_end is not None and case.at<prior_end):
            result['incomplete']+=1;continue
        prior_end=horizon_end
        returned=case.returned
        if returned is not None and (returned<=start or returned in (start+a,start+b)):
            result['ambiguous']+=1;continue
        result['resolved']+=1
        if returned is not None and returned<=horizon_end:
            result['returns']+=1
        else:
            result['no_observed_return_within_horizon']+=1
    result['status']='paired_horizons_complete_action_scope_unproven' if cases and result['resolved']==len(cases) else 'incomplete_paired_horizons'
    return result

@dataclass(frozen=True,slots=True)
class PairedTimingCase:
    """Private timing input; no claim about action effects or authority."""
    baseline_seconds:int
    candidate_seconds:int
    horizon_seconds:int
    return_gap:float | None


def paired_timing_inputs(ledger):
    """Provide timings only with a complete predeclared denominator.

    This is not a quality cohort attestation; a separate exact action-writer
    and effect coverage proof remains required before these timings may score.
    No run identifiers, traces or raw Recorder rows are returned.
    """
    report=paired_horizon_accounting(ledger)
    if report is None or report['status']!='paired_horizons_complete_action_scope_unproven':
        return None
    rows=[]
    for case in ledger.cases:
        a=case.trace_seconds
        b=a+(ledger.variant-ledger.baseline)*60
        horizon=max(a,b)+120
        returned=case.returned
        gap=returned-case.trace_start if returned is not None and returned<=case.trace_start+horizon else None
        rows.append(PairedTimingCase(a,b,horizon,gap))
    return tuple(rows)


# Server-owned private observation; no client duration or per-candidate
# sampling. Longer actual timer traces may remain unresolved in this window.
SERVER_WINDOW_SECONDS = 3600


@dataclass(frozen=True,slots=True)
class FixedHorizonPlan:
    binding:tuple
    baseline:int
    grid:tuple
    variants:tuple
    seconds:int


def fixed_horizon_plan(proof):
    """One same-scope plan for every legal +/-1/2 minute variant."""
    if type(proof) is not dict:return None
    binding,baseline,grid=(proof.get(key) for key in ('binding','baseline','grid'))
    if (type(binding) is not tuple or len(binding)!=5 or any(type(value) is not str or not value for value in binding)
            or type(baseline) is not int or type(grid) is not tuple or len(grid)!=3
            or any(type(value) is not int for value in grid)
            or type(SERVER_WINDOW_SECONDS) is not int or not 1<=SERVER_WINDOW_SECONDS<MAX_WINDOW_SECONDS-5):
        return None
    low,high,step=grid
    def legal(value):
        return step>0 and max(5,low)<=value<=min(30,high) and (value-low)%step==0
    if not legal(baseline):return None
    variants=tuple(value for value in (baseline-2,baseline-1,baseline+1,baseline+2) if legal(value))
    if not variants:return None
    return FixedHorizonPlan(binding,baseline,grid,variants,SERVER_WINDOW_SECONDS)


def common_horizon_accounting(ledger,plan):
    """One fixed denominator and common horizon for all legal variants.

    Every exact departure must satisfy the same coverage, timer, trace,
    overlap, and tie requirements. Variant counts are withheld if any
    departure is unresolved; this describes timing only, never effects,
    energy, recommendations or quality.
    """
    if type(ledger) is not DepartureLedger or type(plan) is not FixedHorizonPlan:return None
    cases=ledger.cases
    result=dict(status='window_unconfirmed',baseline=plan.baseline,variants=list(plan.variants),
        window_seconds=plan.seconds,departures=len(cases),resolved=0,returns=0,
        no_observed_return_within_horizon=0,ambiguous=0,incomplete=0,counts=None,
        action_scope_complete=False,quality_available=False)
    if (fixed_horizon_plan(ledger.proof)!=plan or ledger.enrollment.binding!=plan.binding
            or ledger.baseline!=plan.baseline or ledger.variant not in plan.variants
            or ledger._window_seconds!=plan.seconds or not ledger.valid or not ledger.sealed
            or ledger.sealed_end is None or ledger.boundary is None):
        return result
    end=ledger.planned_end
    if end!=ledger.boundary.starts_wall+plan.seconds or not end<=ledger.sealed_end<=end+5 or ledger.last>end:
        result['status']='fixed_window_not_completed';return result
    minutes=tuple(sorted((plan.baseline,*plan.variants)))
    covered=dict.fromkeys(minutes,0)
    previous_end=None
    for case in cases:
        if (case.unresolved or not case.trace_verified or case.finished is None
                or case.trace_start is None or case.trace_seconds is None or case.finished>end):
            result['incomplete']+=1;continue
        start=case.trace_start
        durations={value:case.trace_seconds+(value-plan.baseline)*60 for value in minutes}
        common_end=start+max(durations.values())+120
        if (min(durations.values())<=0 or not ledger.boundary.starts_wall<=case.at<=start<common_end<=end
                or previous_end is not None and case.at<previous_end):
            result['incomplete']+=1;continue
        previous_end=common_end
        returned=case.returned
        if returned is not None and (returned<=start or any(returned==start+duration for duration in durations.values())):
            result['ambiguous']+=1;continue
        result['resolved']+=1
        if returned is not None and returned<=common_end:
            result['returns']+=1
            for value,duration in durations.items():
                if returned<start+duration:covered[value]+=1
        else:result['no_observed_return_within_horizon']+=1
    if cases and result['resolved']==len(cases):
        result['status']='common_horizons_complete_action_scope_unproven'
        result['counts']=[dict(minutes=value,observed_returns_before_delay=covered[value],
            observed_returns_after_delay=result['returns']-covered[value]) for value in minutes]
    else:result['status']='incomplete_common_horizons'
    return result

"""Deterministic paired timer-quality assessment; no historical-gap scoring.

This is a private projection of independently reconciled finite observations.
A completed trace alone, a Recorder interval, or a timer.finished event alone
cannot create an attestation. The production evidence adapter is not yet
available, so the public review must remain unscored.
"""
from dataclasses import dataclass
from math import isfinite

QUALITY_EVIDENCE_READY=False
SCHEMA='pilotsuite/afterrun-quality/1'
POLICY='return_80_empty_hold_20_v1'
MIN_CASES=8
MIN_RETURNS=3
MIN_NO_ACTION=3

@dataclass(frozen=True,slots=True)
class QualityAttestation:
    """Trusted adapter's exact per-episode reconciliation result, not wire data.

    The cohort owner must independently attest continuous complete observation
    of all relevant rule, helper, timer, occupancy, guard and scoped action
    writers; match Recorder to native observation; exclude unknown/manual
    timer completion, unaccounted external effects and stale authority.
    """
    binding:tuple
    run_id:str
    baseline:int
    coverage:tuple
    continuous:bool
    recorder_reconciled:bool
    natural_completion:bool
    helper_constant:bool
    action_scope_complete:bool
    no_external_action:bool


@dataclass(frozen=True,slots=True)
class QualityCohortAttestation:
    """Independent finite-source accounting of every scoped departure.

    The one-run gate rejects return/restart/follow-on events; a producer may
    not silently omit those opportunities and score only natural finishes.
    Outcome-independent eligibility and fully resolved timer restarts/follow-on
    semantics must be demonstrated for the complete declared cohort.
    """
    binding:tuple
    baseline:int
    candidate:int
    departures:int
    all_departures_accounted:bool
    outcome_independent:bool
    all_timer_runs_resolved:bool

def _finite(value):
    return type(value) in (float,int) and isfinite(value) and abs(value)<=1e15


def _score(returns,covered,empty_hold_permille):
    # 80% short-return coverage and 20% empty hold efficiency, rounded to
    # nearest integer on a 1..10 scale with ties rounded upward.
    denominator=100000*returns
    numer=denominator+9*(80000*covered+20*(1000-empty_hold_permille)*returns)
    return max(1,min(10,(2*numer+denominator)//(2*denominator)))


def unavailable(reason='evidence_source_unavailable',*,qualified=0,returns=0,no_action=0,excluded=0):
    return {'schema':SCHEMA,'policy':POLICY,'status':reason,'qualified':qualified,'returns':returns,
            'no_action':no_action,'excluded':excluded,'baseline':None,'candidate':None,
            'execution_available':False}


def qualify(episodes,*,binding,baseline,candidate,cohort=None):
    """Assess identical independent cases, each with a common paired horizon.

    For a returning case reward coverage of the actual first return. For an
    independently attested no-action/no-return case penalize empty hold as a
    fraction of its common observation horizon. No energy or light effect is
    inferred. The horizon is max(both timer variants)+120 seconds; equality
    with a timer deadline is ambiguous and excluded.
    """
    if (type(episodes) not in (tuple,list) or len(episodes)>256 or type(binding) is not tuple
            or len(binding)!=5 or any(not isinstance(part,str) or not part for part in binding)
            or any(type(n) is not int or not 5<=n<=30 for n in (baseline,candidate))
            or abs(candidate-baseline) not in (1,2)):
        return unavailable('insufficient_evidence')
    qualified=[];seen=set();excluded=0;last_end=None
    for pair in episodes:
        if type(pair) not in (tuple,list) or len(pair)!=2:
            excluded+=1;continue
        episode,attest=pair
        if not isinstance(episode,dict) or type(attest) is not QualityAttestation:
            excluded+=1;continue
        run=episode.get('id');start=episode.get('start');end=episode.get('covered_until')
        duration=episode.get('trace_duration');returned=episode.get('return_at')
        if (not isinstance(run,str) or not run or run in seen or episode.get('binding')!=binding
                or attest.binding!=binding or attest.run_id!=run or attest.baseline!=baseline
                or type(attest.baseline) is not int or type(attest.coverage) is not tuple
                or len(attest.coverage)!=2 or not all(_finite(x) for x in attest.coverage)
                or any(x is not True for x in (attest.continuous,attest.recorder_reconciled,
                    attest.natural_completion,attest.helper_constant,attest.action_scope_complete,attest.no_external_action,
                    episode.get('independent'),episode.get('complete'),episode.get('clear_at_start')))
                or episode.get('external_effect') is not False
                or not _finite(start) or not _finite(end)
                or not attest.coverage[0]<=start<end==attest.coverage[1]
                or last_end is not None and attest.coverage[0]<last_end
                or type(duration) is not int or not 0<=duration-baseline*60<=9999
                or returned is not None and (not _finite(returned) or not start<returned<=end)):
            excluded+=1;continue
        seen.add(run)
        a,b=duration,duration+(candidate-baseline)*60
        horizon=max(a,b)+120
        if end<start+horizon or returned in (start+a,start+b):
            excluded+=1;continue
        last_end=end
        # A late return is outside the common, explicitly bounded horizon.
        gap=returned-start if returned is not None and returned<=start+horizon else None
        qualified.append((a,b,horizon,gap))
    n=len(qualified);returns=sum(gap is not None for _,_,_,gap in qualified);empty=n-returns
    if (type(cohort) is not QualityCohortAttestation or cohort.binding!=binding
            or type(cohort.baseline) is not int or cohort.baseline!=baseline
            or type(cohort.candidate) is not int or cohort.candidate!=candidate
            or type(cohort.departures) is not int or cohort.departures!=len(episodes)
            or any(value is not True for value in (cohort.all_departures_accounted,cohort.outcome_independent,
                                                   cohort.all_timer_runs_resolved))
            or excluded!=0 or n!=len(episodes)
            or n<MIN_CASES or returns<MIN_RETURNS or empty<MIN_NO_ACTION):
        return unavailable('insufficient_evidence',qualified=n,returns=returns,no_action=empty,excluded=excluded)
    def variant(index,minutes):
        covered=sum(row[3] is not None and row[3]<row[index] for row in qualified)
        fraction=sum(row[index]/row[2] for row in qualified if row[3] is None)/empty
        permille=round(fraction*1000)
        return {'minutes':minutes,'score':_score(returns,covered,permille),
                'covered_returns':covered,'missed_returns':returns-covered,
                'empty_hold_permille':permille}
    return {'schema':SCHEMA,'policy':POLICY,'status':'qualified_preview','qualified':n,'returns':returns,
            'no_action':empty,'excluded':excluded,'baseline':variant(0,baseline),'candidate':variant(1,candidate),
            'execution_available':False}

"""Sufficient statistics for the canonical review threshold; no raw events."""
from datetime import date, timezone

from .habitus_light_decision import recommend_added_light


def review_stats():
    return {"days":{},"latest_day":None,"latest_manual":None,"blocked":True}


def day_key(value):
    try:return isinstance(value,str) and date.fromisoformat(value).isoformat()==value
    except ValueError:return False


def valid_stats(profile):
    stats=profile.get("review")
    if not isinstance(stats,dict) or set(stats)!={"days","latest_day","latest_manual","blocked"} or type(stats["blocked"]) is not bool:return False
    days=stats["days"];latest=stats["latest_day"];manual=stats["latest_manual"]
    lights=profile["lights"]
    if not isinstance(days,dict) or len(days)>64:return False
    if not all(day_key(key) for key in days):return False
    if latest is not None and (not day_key(latest) or latest not in days or latest!=max(days)):return False
    if manual is not None and (not isinstance(manual,list) or len(manual)!=len(set(manual))
            or any(key not in lights for key in manual)):return False
    if latest is not None and manual is None:return False
    if manual is not None and (not profile["episodes"] or any(lights[key]<1 for key in manual)):return False
    observed=0;counts=dict.fromkeys(lights,0)
    for row in days.values():
        if (not isinstance(row,dict) or set(row)!={"episodes","manual"}
                or type(row["episodes"]) is not int or row["episodes"]<=0
                or not isinstance(row["manual"],dict) or set(row["manual"])!=set(lights)
                or any(type(n) is not int or not 0<=n<=row["episodes"] for n in row["manual"].values())):return False
        observed+=row["episodes"]
        for key,n in row["manual"].items():counts[key]+=n
    if observed>profile["episodes"] or any(n>lights[key] for key,n in counts.items()):return False
    # Unallocated legacy/cross-day cases remain in total and manual totals,
    # never silently become training days or inflate eligible hit counts.
    if any(lights[key]-n>profile["episodes"]-observed for key,n in counts.items()):return False
    if latest is not None and any(days[latest]["manual"][key]<1 for key in manual):return False
    return True


def extend_stats(profile,episodes,started,ended):
    """Count only independently complete finite cohorts, with UTC-day precision."""
    old=profile["review"]
    days={key:{"episodes":row["episodes"],"manual":dict(row["manual"])} for key,row in old["days"].items()}
    if not episodes:return old
    # No per-arrival timestamp is kept. A cross-midnight window can
    # contribute to the denominator but cannot fabricate a day or holdout date.
    first=started.astimezone(timezone.utc).date().isoformat()
    last=ended.astimezone(timezone.utc).date().isoformat()
    latest=first if first==last else None
    if latest is not None:
        row=days.setdefault(latest,{"episodes":0,"manual":dict.fromkeys(profile["lights"],0)})
        row["episodes"]+=len(episodes)
        for episode in episodes:
            for light in episode.manual_targets:row["manual"][light]+=1
    return {"days":days,"latest_day":latest,"latest_manual":list(episodes[-1].manual_targets),"blocked":False}


def pattern_quality(profile,scope_eligible,entity):
    """Explainable recurrence index, not rule accuracy or causal attribution.

    Use only the independently complete cohorts with UTC-day provenance.
    Two training days and the latest distinct held-out day keep one afternoon
    of repeated observations from looking like established behavior. Old or
    cross-midnight samples with no allocated date do not get a score. A fully
    observed negative latest day is allowed to lower the recurrence index.
    """
    stats=profile["review"];latest=stats["latest_day"]
    total=profile["episodes"]
    training_days=sum(day!=latest and row["episodes"]>0 for day,row in stats["days"].items())
    score=None
    if not scope_eligible:status="unresolved_scope"
    elif stats["blocked"] or latest is None:status="incomplete_holdout"
    elif sum(row["episodes"] for row in stats["days"].values())!=total:status="incomplete_day_evidence"
    elif training_days<2 or total<3:status="insufficient_evidence"
    else:
        status="evaluated"
        # Half-up rounding of 1 + 9 * observed manual-arrival share. Integer
        # arithmetic is stable across Python/JavaScript and independent of AI.
        score=1+(18*profile["lights"][entity]+total)//(2*total)
    return {"status":status,"score":score,"training_days":training_days,"basis":"manual_arrival_share"}


def _review_scope_available(profile,scope):
    candidates=scope.review_lights
    return (profile["enrolled"] is True and type(scope.lights) is tuple
            and all(type(key) is str for key in scope.lights)
            and len(set(scope.lights))==len(scope.lights)
            and set(profile["lights"])==set(scope.lights)
            and type(candidates) is tuple and all(type(key) is str for key in candidates)
            and len(set(candidates))==len(candidates) and set(candidates)<=set(scope.lights))


def qualified_review(profile,scope):
    """Use exactly the canonical threshold; do not score unresolved rule coverage."""
    stats=profile["review"];latest=stats["latest_day"];last=stats["latest_manual"]
    evaluated=[]
    candidates=scope.review_lights
    available=_review_scope_available(profile,scope)
    for entity in scope.lights:
        counts=profile["lights"][entity]
        dates={day for day,row in stats["days"].items() if row["manual"][entity]-
               int(day==latest and last is not None and entity in last)>0}
        eligible=available and entity in candidates
        positive=latest is not None and last is not None and entity in last
        evaluated.append({"entity":entity,"eligible_for_review":bool(eligible),
                          "qualified_observations":profile["episodes"],
                          "manual":counts,"no_action":profile["episodes"]-counts,
                          "training_hit_days":len(dates),
                          "positive_holdout":bool(positive),
                          "pattern_quality":pattern_quality(profile,eligible,entity),
                          "recommend":bool(eligible and not stats["blocked"] and recommend_added_light(training_hit_days=dates,
                              holdout_manual=positive,qualified_manual=counts,
                              total=profile["episodes"],holdout_is_latest=latest is not None))})
    status=("unresolved_rule_scope" if not available else
            "awaiting_complete_holdout" if stats["blocked"] or latest is None else "evaluated")
    return {"status":status,"day_basis":"UTC","lights":evaluated}

def native_readiness_reason(profile,scope,row):
    """Report one bounded evidence gap; never certify an operational proposal."""
    stats=profile["review"];latest=stats["latest_day"]
    candidates=scope.review_lights
    resolved=_review_scope_available(profile,scope)
    if not resolved:return "unresolved_rule_scope"
    if row["entity"] not in candidates:return "not_candidate"
    if stats["blocked"] or latest is None:return "incomplete_holdout"
    try:
        complete=(valid_stats(profile) and
                  sum(day["episodes"] for day in stats["days"].values())==profile["episodes"])
    except (TypeError,ValueError,KeyError,OverflowError):
        complete=False
    if not complete:return "incomplete_day_evidence"
    if row["training_hit_days"]<2:return "insufficient_prior_hit_days"
    if not row["positive_holdout"]:return "negative_holdout"
    if 4*row["manual"]<3*row["qualified_observations"]:return "insufficient_manual_share"
    return "verification_pending"


def native_observed_review(profile,scope):
    """Runtime observation only; genuine multi-day holdout remains unverified.

    Keep the pure deterministic comparison above intact for further proof.
    A complete 15-minute window is not a validated operational suggestion
    or numeric quality index, even if a stored aggregate meets pure thresholds.
    """
    result=qualified_review(profile,scope)
    if result["status"]=="evaluated":
        result["status"]="observed_only"
    # Runtime review presents only dates distinct from (and preceding)
    # the latest known held-out day, not the canonical per-episode holdout.
    # Earlier episodes on that same day are not independent training days.
    stats=profile["review"];latest=stats["latest_day"]
    prior=[day for day in stats["days"] if latest is not None and day<latest]
    result["training_hit_days_basis"]="distinct_prior_utc_days"
    for row in result["lights"]:
        row["training_hit_days"]=sum(stats["days"][day]["manual"][row["entity"]]>0 for day in prior)
        row["readiness_reason"]=native_readiness_reason(profile,scope,row)
        row["recommend"]=False
        quality=row["pattern_quality"]
        quality["training_days"]=len(prior)
        if quality["status"]=="evaluated":
            quality["status"]="verification_pending"
        quality["score"]=None
    return result

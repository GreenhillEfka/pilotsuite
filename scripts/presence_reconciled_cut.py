"""Research/test-only bridge at the existing finite arrival comparison seam.

The live source already owns independent bus/Recorder continuity, exact
on/off boundary snapshots, explicit consent, clock/role/connection/identity
checks and cancellation. This helper must run synchronously inside that
source's existing authorized comparison with its independent duration
comparator; it neither establishes continuity/authority nor reads Recorder.
Untrusted historical rows, sampled data or an affirmative flag alone are
not an attestation. No product import or storage; no raw intervals returned.
"""
from datetime import timedelta

from presence_civil_hours import project_presence_civil_hours


def project_reconciled_fixture_cut(keys, start, end, baseline, final, journal, rows, *,
                                   scope, opted_in, lease, compare_duration, timezone_name):
    """Project one exact complete finite cut, not multiple stored observations.

    The caller supplies the existing trusted reconciled_anchor_duration at
    the live seam and its exact current scope lease. Source and authorization
    tokens are ephemeral within this single call, never a cross-cut identity.
    Present/absent describe the configured binary anchor's reported state.
    Unknown/restored/missing/censored rows invalidate the existing whole cut;
    they cannot become explicit unknown duration or prove physical absence.
    """
    try:
        # Scope type is owned by the originating source. Demand its complete
        # exact anchor/leaf roster and all actor/session/revision fields, not
        # a separately selected raw entity or a name-based association.
        anchor=scope.anchor
        if (opted_in is not True or type(keys) is not tuple or
                keys!=(anchor,*scope.lights) or
                any(type(x) is not str or not x or len(x)>128
                    for x in (scope.actor,scope.session,scope.revision,anchor)) or
                not callable(lease) or not callable(compare_duration) or lease(scope) is not True):
            return None
        fact=compare_duration(keys,start,end,baseline,final,journal,rows,anchor=anchor)
        if fact is None or lease(scope) is not True:return None
        # No raw record is persisted or returned. Use temporary exact edge
        # spans only, and independently compare total and on duration to
        # the already verified finite-cut aggregate before releasing summary.
        intervals=[];previous=fact.start_utc;state=baseline[anchor]
        source_token,authority_token="single-cut-anchor","single-cut-lease"
        def add(a,b,value):
            intervals.append({"start":a,"end":b,"state":{"on":"present","off":"absent"}[value],
                              "source":source_token,"authority":authority_token})
        for edge in journal:
            if edge.entity!=anchor:continue
            add(previous,edge.at,state);previous=edge.at;state=edge.after
        add(previous,fact.end_utc,state)
        result=project_presence_civil_hours(intervals,source=source_token,authority=authority_token,
                                           timezone_name=timezone_name)
        if result["status"]!="projected" or lease(scope) is not True:return None
        totals={key:sum(row[key] for row in result["hours"]) for key in
                ("present_microseconds","absent_microseconds","unknown_microseconds")}
        if (totals["present_microseconds"]!=fact.on_microseconds or
                totals["unknown_microseconds"]!=0 or
                totals["present_microseconds"]+totals["absent_microseconds"]!=fact.known_microseconds or
                fact.end_utc-fact.start_utc!=timedelta(microseconds=fact.known_microseconds)):
            return None
        return result
    except (AttributeError,TypeError,ValueError,KeyError,OverflowError,RuntimeError):
        return None

"""Conservative, read-only route analysis proposals.

A Recorder report alone cannot prove that recording was continuous (e.g. it
could have been disabled then re-enabled). Positive proposals require a
separately collected, exactly reconciled observation window. No location
tracking, causal inference, recommendation to change a setting, or action.
"""
from collections import Counter
from datetime import timedelta

from .arrival_recorder_reconciliation import reconciled_arrival_window

SCHEMA = 'pilotsuite-motion-proposals/1'
MIN_FOLLOWS = 3
MAX_GAP = 45
MIN_WINDOW = timedelta(minutes=5)
MAX_WINDOW = timedelta(minutes=15)


def unavailable_motion_proposals(reason='coverage_unverified'):
    return {'schema': SCHEMA, 'status': reason, 'proposals': []}


def reconciled_motion_proposals(assignments, start, end, baseline, final, journal, rows):
    """Analyze independent bus+Recorder evidence for one exact scoped pair.

    Each rising impulse is one opportunity, classified by the next observed
    rising impulse in the pair within 45 seconds. Repeated same-side impulses
    and complete timeouts are explicit counterexamples. Right-censored final
    opportunities are not counterexamples. Both directions must independently
    repeat, in at least two temporal bins per direction. No raw times or
    individual observation records are emitted.
    """
    try:
        if (len(assignments) != 2 or not MIN_WINDOW <= end-start <= MAX_WINDOW or
                len({place.zone for place in assignments.values()}) != 2):
            return unavailable_motion_proposals('scope_or_window_insufficient')
        keys = tuple(sorted(assignments))
        if not reconciled_arrival_window(keys, start,end,baseline,final,journal,rows):
            return unavailable_motion_proposals()
        rises = [edge for edge in journal if edge.before=='off' and edge.after=='on']
        follows, misses, censored = Counter(), Counter(), Counter()
        bins = {key:set() for key in keys}
        for index, edge in enumerate(rises):
            key = edge.entity
            next_edge = rises[index+1] if index+1<len(rises) else None
            if end-edge.at < timedelta(seconds=MAX_GAP):
                censored[key]+=1
                continue
            if (next_edge and next_edge.entity!=key and
                    timedelta(0)<next_edge.at-edge.at<=timedelta(seconds=MAX_GAP)):
                follows[key]+=1
                bins[key].add(int((edge.at-start).total_seconds()//60))
            else:
                misses[key]+=1
        if any(follows[key]<MIN_FOLLOWS or len(bins[key])<2 for key in keys):
            return unavailable_motion_proposals('repetition_insufficient')
        return {'schema':SCHEMA,'status':'reconciled_observation','proposals':[
            {'from':assignments[key].zone,'to':assignments[other].zone,
             'observed_follows':follows[key],'counterexamples':misses[key],
             'censored':censored[key],'distinct_minute_bins':len(bins[key]),
             'next_analysis':'review_existing_zone_rules'}
            for key,other in (keys,keys[::-1])
        ],'observed_minutes':int((end-start).total_seconds()//60),'max_gap_seconds':MAX_GAP}
    except (AttributeError,TypeError,ValueError,KeyError):
        return unavailable_motion_proposals()

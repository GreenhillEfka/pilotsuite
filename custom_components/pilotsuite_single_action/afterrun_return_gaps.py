"""Observed closed presence gaps, not completed timers or causal simulation."""
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
import re


def recorded_return_gaps(anchor, history, start, end, *, baseline, grid, candidate):
    if (not isinstance(anchor,str) or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,128}',anchor)
            or not isinstance(history,Mapping) or set(history)-{anchor}
            or not all(isinstance(t,datetime) and t.utcoffset() is not None for t in (start,end))
            or end-start!=timedelta(hours=2) or type(grid) is not tuple or len(grid)!=3
            or any(type(n) is not int for n in grid) or type(baseline) is not int or type(candidate) is not int):
        return None
    low,high,step=grid
    def eligible(n):return step>0 and max(5,low)<=n<=min(30,high) and (n-low)%step==0
    if not eligible(baseline) or not eligible(candidate):return None
    rows=history.get(anchor,())
    if not isinstance(rows,Sequence) or len(rows)>1500:return None
    prior=None;left=None;gaps=0;seeded=False;observations=[];points=[];previous_stamp=None
    for row in rows:
        attrs=getattr(row,'attributes',None);stamp=getattr(row,'last_updated',None);changed=getattr(row,'last_changed',None)
        state=getattr(row,'state',None)
        if (getattr(row,'entity_id',None)!=anchor or not isinstance(stamp,datetime) or stamp.utcoffset() is None
                or not isinstance(changed,datetime) or changed.utcoffset() is None or changed>stamp
                or stamp>end or previous_stamp is not None and stamp<previous_stamp):return None
        previous_stamp=stamp
        if (not isinstance(attrs,Mapping) or attrs.get('restored') or attrs.get('assumed_state')
                or attrs.get('device_class') not in ('occupancy','presence') or state not in ('on','off')):state=None
        # Any duplicate timestamp that disagrees is an observed interruption.
        if points and points[-1][0]==stamp:
            if points[-1][1:]!=(changed,state):points[-1]=(stamp,changed,None)
            continue
        points.append((stamp,changed,state))
    prior_changed=None
    for stamp,changed,state in points:
        if stamp<=start:
            prior=state;prior_changed=changed if state is not None else None;seeded=state is not None;left=None;continue
        if stamp>=end:break
        if state is None:
            gaps+=1;prior=None;prior_changed=None;left=None;continue
        if state==prior:
            # A new last_changed for the same State is not an attributes-only
            # update. The intervening state history was not fully observed.
            if changed!=prior_changed:
                gaps+=1;left=None;prior_changed=changed
            continue
        if prior is not None and changed!=stamp:
            gaps+=1;prior=state;prior_changed=changed;left=None;continue
        if state=='off':left=changed if prior=='on' else None
        elif prior=='off' and left is not None:
            if changed>left:observations.append((changed-left).total_seconds())
            else:gaps+=1
            left=None
        prior=state;prior_changed=changed
    def row(minutes):
        valid=eligible(minutes)
        return {'minutes':minutes,'eligible':valid,'covered':sum(seconds<=minutes*60 for seconds in observations) if valid and observations else None}
    return {'schema':'pilotsuite/afterrun-observed-gaps/1','source':'ha_recorder','start':start.isoformat(),'end':end.isoformat(),
            'observed':len(observations),'gaps':gaps,'initial_sample':seeded,'baseline':baseline,'grid':list(grid),
            'variants':[{'offset':offset,**row(baseline+offset)} for offset in range(-2,3)],'selected':row(candidate)}

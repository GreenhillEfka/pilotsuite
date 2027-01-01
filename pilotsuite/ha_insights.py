"""One deliberately selected Recorder window. Pure local summaries, no event store."""
from bisect import bisect_left
from collections import Counter
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
from itertools import groupby
import json
import re
import time

from brain_layout import valid_anchors
from pilotsuite.core.w08_window_reference import Window, Coverage, compare_windows

SECOND = 1_000_000
LIMIT = 1500
MAX_INPUT = 32


def clock_us():
    return time.time_ns() // 1000


def _tick(value):
    if type(value) not in (int, float) or not 0 <= value <= 9007199254:
        raise ValueError
    return int(round(Decimal(str(value))*SECOND))


def _ordinary(text):
    return isinstance(text, str) and text and text == text.strip()


def bindings(raw, view, marker):
    """Keep provenance private. One direct sensor, one current area-backed zone."""
    anchors = valid_anchors(view, marker)
    tags = {tag:zone for zone, tag in anchors}
    by_id = {r['entity_id']:r for r in raw['entities']}
    reports = {r['entity_id']:r for r in raw['states']}

    def identity(r):
        return r['entity_id'].partition('.')[0], r.get('platform'), r.get('unique_id')

    counts = Counter(identity(r) for r in raw['entities'] if all(map(_ordinary, identity(r))))
    result = {}
    for entry in view['entities']:
        eid = entry['entity_id']
        domain = eid.partition('.')[0]
        if domain not in ('binary_sensor','light') or not re.fullmatch(r'[a-z_]+\.[a-z0-9_]{1,192}',eid):
            continue
        r = by_id[eid]
        rid = r.get('id')
        areas = set(entry['labels']).intersection(tags)
        attrs = reports[eid].get('attributes')
        if (len(areas)!=1 or not isinstance(rid,str) or not re.fullmatch('[a-f0-9]{32}',rid)
                or not all(map(_ordinary, identity(r))) or counts[identity(r)]!=1
                or not isinstance(attrs,dict) or 'entity_id' in attrs or r['platform']=='group'):
            continue
        zone = tags[next(iter(areas))]
        kind = 'light' if domain=='light' else attrs.get('device_class')
        if marker in entry['labels']:
            if kind not in ('occupancy','presence') or zone!='ha-zone-'+rid:
                continue
        elif kind not in ('motion','light'):
            continue
        try:
            since = max(_tick(r['created_at']), _tick(r['modified_at']))
        except (KeyError,ValueError):
            continue
        # The registry describes the present. It cannot prove a historical
        # placement. Never count records before this identifier/revision.
        proof = hashlib.sha256(json.dumps([identity(r),r.get('device_id'),r.get('area_id'),
                                          sorted(r['labels']),r['created_at'],r['modified_at']],
                                         allow_nan=False).encode()).hexdigest()
        result['registry:'+rid] = (eid,zone,kind,since,proof)
    return result


def selection(table, mode, members):
    if (not isinstance(members,list) or not 1<=len(members)<=MAX_INPUT
            or not all(isinstance(k,str) and k in table for k in members)
            or len(set(members))!=len(members)):
        raise ValueError
    selected = {k:table[k] for k in members}
    zones = {r[1] for r in selected.values()}
    if mode=='motion':
        if len(zones)<2 or any(r[2]!='motion' for r in selected.values()):
            raise ValueError
    elif mode=='habitus':
        if len(selected)!=1 or next(iter(selected.values()))[2]!='light':
            raise ValueError
        roots = {k:v for k,v in table.items() if v[1] in zones and v[2] in ('presence','occupancy')}
        if len(roots)!=1:
            raise ValueError
        selected.update(roots)
    else:
        raise ValueError
    return selected


def _marks(eid,rows,kind,start,end,since):
    if not isinstance(rows,list) or len(rows)>LIMIT:
        raise ValueError
    points = {}
    previous = start
    for row in rows:
        if not isinstance(row,dict) or any(row.get(k,eid)!=eid for k in ('ei','entity_id')):
            raise ValueError
        at = _tick(row.get('lu'))
        if not previous<=at<=end:
            raise ValueError
        previous = at
        if at<since:
            continue
        changed = _tick(row.get('lc',row.get('lu')))
        state, attrs = row.get('s'), row.get('a')
        ok = (state in ('on','off') and isinstance(attrs,dict) and 'entity_id' not in attrs
              and (kind=='light' or attrs.get('device_class')==kind)
              and all(attrs.get(k,False) is False for k in ('restored','assumed_state'))
              and changed<=at)
        value = (state,changed) if ok else None
        points[at] = value if points.get(at,value)==value else None
    return points


def _habitus(events,end,intervals):
    # A minute before and a minute after each explicitly observed entry.
    # Recorder cannot certify completeness. Feed unknown windows to W08:
    # even a positive sample is evidence of sequence only.
    before, after, seen, gaps = [], [], [], []
    left, filled = None, 0
    stops = [stop for _,stop in intervals]
    for at,role,state in events:
        if state is None:
            left = None
        elif role=='light':
            if state=='on':
                seen.append(at)
        elif state=='off':
            left = at
        else:
            if left is not None:
                gaps.append((at-left)/SECOND)
                left = None
            # Require both sources continuously assessable on both sides.
            left_edge, right_edge = at-60*SECOND, at+60*SECOND
            idx = bisect_left(stops, right_edge)
            if (left_edge>=filled and right_edge<=end and idx<len(intervals)
                    and intervals[idx][0]<=left_edge):
                before.append(Window(at-60*SECOND,at,Coverage.UNKNOWN))
                after.append(Window(at,at+60*SECOND,Coverage.UNKNOWN))
                filled = at+60*SECOND
    compared = compare_windows(tuple(after),tuple(before),tuple(seen))
    report = dict(starts=len(after),with_light=compared.episodes.unknown_with_b,
                  reference=compared.reference.unknown_with_b,eligible=compared.episodes.eligible,
                  return_seconds=gaps,timeline=[[t,role,state] for t,role,state in events[-60:]],
                  omitted=max(0,len(events)-60))
    # Use consecutive changes in the full, single-light stream. A gap
    # (including simultaneous changes) breaks adjacency. No causal inference.
    pattern = [('presence','off'), ('light','off'), ('presence','on'), ('light','on')]
    for i in range(len(events)-4, -1, -1):
        if [event[1:] for event in events[i:i+4]] == pattern:
            report['last_light_return_us'] = [event[0] for event in events[i:i+4]]
            break
    return report


def project(raw,sensors,start,end,mode):
    if (not isinstance(raw,dict) or not raw.keys()<=sensors.keys()
            or not sensors or len(sensors)>MAX_INPUT
            or mode not in ('motion','habitus') or end-start!=(21600 if mode=='motion' else 900)*SECOND):
        raise ValueError
    marks,counts,known,events = [],Counter(),{},[]
    gaps = False
    for eid,(zone,kind,since) in sensors.items():
        points = _marks(eid,raw.get(eid,[]),kind,start,end,since)
        if not points or since>start:
            gaps = True
        marks.extend((t,eid,value) for t,value in points.items())
    if len(marks)>12000:
        raise ValueError
    previous, first = None, None
    intervals, common = [], None
    pairs = Counter()
    for at,group in groupby(sorted(marks), key=lambda x:x[0]):
        rises = set()
        changes = []
        broken = False
        for _,eid,value in group:
            zone,kind,_ = sensors[eid]
            prior = known.get(eid)
            if value is None or (prior and (prior[0]==value[0] and prior[1]!=value[1]
                                            or prior[0]!=value[0] and at!=value[1])):
                # An unexplained changed clock breaks the evidence even for
                # equal values. A later fresh baseline is required.
                known.pop(eid,None)
                broken = True
                continue
            known[eid] = value
            if prior and prior[0]!=value[0]:
                if value[0]=='on':
                    rises.add(zone)
                if mode=='habitus':
                    changes.append((at,'light' if kind=='light' else 'presence',value[0]))
        ambiguous = broken or len(rises)>1 or len(changes)>1
        if ambiguous or len(known)!=len(sensors):
            previous = None
            if common is not None:
                intervals.append((common,at-1))
                common = None
            if ambiguous:
                gaps = True
                if mode=='habitus':
                    events.append((at,'gap',None))
            if len(known)!=len(sensors):
                continue
        if common is None:
            common = at
            if first is None:
                first = at
            # This tick establishes the shared baseline. Never claim a
            # transition at a simultaneous acquisition or recovery tick.
            if changes or rises:
                gaps = True
            continue
        events.extend(changes)
        if mode=='motion' and rises:
            zone = next(iter(rises))
            counts[zone] += 1
            if previous and previous[0]!=zone and at-previous[1]<=45*SECOND:
                pairs[previous[0],zone] += 1
            previous = (zone,at)
    if first is None:
        gaps = True
    out = dict(status='insights',mode=mode,start_us=start,end_us=end,
               coverage='gaps' if gaps else 'limited',complete=False,
               first_common_us=first,streams=len(sensors))
    if mode=='motion':
        out.update(pairs=[[a,b,v] for (a,b),v in pairs.items()],rises=dict(counts))
    else:
        # A discontinuity must never count as a paired event.
        if common is not None:
            intervals.append((common,end))
        out.update(_habitus(events,end,intervals))
    return out


def query(link,chosen,mode):
    end = clock_us()
    start = end-(21600 if mode=='motion' else 900)*SECOND
    sensors = {eid:(zone,kind,since) for eid,zone,kind,since,_ in chosen.values()}
    def stamp(t):
        sec,micro = divmod(t,SECOND)
        return datetime.fromtimestamp(sec,timezone.utc).replace(microsecond=micro).isoformat()
    raw = link.ask('history/history_during_period', start_time=stamp(start),end_time=stamp(end),
                   entity_ids=list(sensors),include_start_time_state=False, minimal_response=False,
                   no_attributes=False,significant_changes_only=False)
    return project(raw,sensors,start,end,mode)

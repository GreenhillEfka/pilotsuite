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


# The revision is the Direct app's digest of HA's loaded config. A stored
# blueprint, template text or step position cannot substitute for a result.
_TRACE_OPS = frozenset(('light.turn_on', 'light.turn_off', 'timer.start',
                        'timer.cancel', 'switch.turn_on', 'switch.turn_off'))
_TRACE_INDEX = r'(?:0|[1-9][0-9]{0,2})'
_TRACE_ACTION = re.compile(rf'action/{_TRACE_INDEX}(?:/(?:(?:choose|parallel)/{_TRACE_INDEX}/sequence'
                           rf'|then|else|default|repeat/sequence|sequence)/{_TRACE_INDEX}){{0,8}}')
_TRACE_SELECTORS = frozenset(('entity_id', 'area_id', 'device_id', 'floor_id', 'label_id', 'exclude'))


def _bounded_config(config):
    # Check the shape before serializing. JSON type distinctions (true vs 1)
    # matter here, even when Python equality would erase them.
    stack = [(config, 0)]
    nodes, chars = 16384, 512 * 1024
    while stack:
        item, depth = stack.pop()
        nodes -= 1
        if nodes < 0 or depth > 32:
            return False
        if type(item) is str:
            chars -= len(item)
            if chars < 0:
                return False
        elif type(item) is dict:
            if 2*len(item) > nodes or any(type(k) is not str for k in item):
                return False
            for key, value in item.items():
                stack.extend(((key, depth+1), (value, depth+1)))
        elif type(item) is list:
            if len(item) > nodes:
                return False
            stack.extend((v, depth+1) for v in item)
        elif item is not None and type(item) not in (bool, int, float):
            return False
    return True


def _trace_config_at(config, name, index):
    if (name in config) == (name+'s' in config):
        return None
    rows = config.get(name, config.get(name+'s'))
    if type(rows) is dict:
        rows = [rows]
    if type(rows) is list and index < len(rows) and type(rows[index]) is dict:
        return rows[index]
    return None


def _trace_single(value, domains, allowed):
    if type(value) is list and len(value) == 1:
        value = value[0]
    if (type(value) is str and re.fullmatch(r'[a-z_]+\.[a-z0-9_]{1,192}', value)
            and value.partition('.')[0] in domains and value in allowed):
        return value
    return None


def _trace_check(config, path, result, allowed, trace):
    # A false arm of choose/if or an inverted condition is not a stop reason.
    if (not re.fullmatch(rf'(?:action|condition)/{_TRACE_INDEX}(?:/conditions/{_TRACE_INDEX}){{0,8}}/entity_id/0', path)
            or result.get('result') is not False):
        return None
    # A sibling in an OR may have allowed the whole condition. Never
    # present its failed neighbour as a terminal check in that case.
    parts = path.split('/')
    step = _trace_config_at(config, parts[0], int(parts[1]))
    for end in range(2, len(parts), 2):
        parent = '/'.join(parts[:end])
        if parent in trace:
            rows = trace[parent]
            if type(rows) is not list or len(rows) != 1 or type(rows[0]) is not dict:
                return None
            previous = rows[0].get('result', {})
            if (rows[0].get('error') or rows[0].get('path', parent) != parent or
                    type(previous) is not dict or previous.get('result', False) is not False):
                return None
        if parts[end] == 'entity_id':
            break
        index = int(parts[end+1])
        if not step or step.get('condition') not in ('or', 'and') or step.get('enabled', True) is not True:
            return None
        children = step.get('conditions')
        if type(children) is not list or index >= len(children):
            return None
        step = children[index]
        if type(step) is not dict:
            return None
    if (not step or step.get('condition') != 'state' or 'attribute' in step or 'for' in step
            or step.get('enabled', True) is not True):
        return None
    entity = _trace_single(step.get('entity_id'), ('binary_sensor','input_boolean'), allowed)
    state, wanted = result.get('state'), step.get('state')
    if (entity and state in ('on','off') and wanted in ('on','off') and state != wanted
            and result.get('wanted_state', wanted) == wanted and result.get('entity_id', entity) == entity):
        return dict(entity=entity, state=state, wanted=wanted)
    return None


def _trace_command(result, allowed):
    # Only an explicitly recorded service call. No inference from a definition,
    # a subsequent state update or an area/group expansion.
    params = result.get('params')
    if type(params) is not dict or result.get('running_script', False) is not False:
        return None
    domain, service = params.get('domain'), params.get('service')
    if type(domain) is not str or type(service) is not str or domain+'.'+service not in _TRACE_OPS:
        return None
    target, data = params.get('target', {}), params.get('service_data', {})
    if (type(target) is not dict or type(data) is not dict or _TRACE_SELECTORS.intersection(params)
            or target.keys()-{'entity_id'} or (_TRACE_SELECTORS.intersection(data)-{'entity_id'})
            or not ('entity_id' in data or 'entity_id' in target)):
        return None
    # Core can mirror a timer's resolved one-element target in service_data.
    # Do not combine distinct selectors, shapes, entities or groups.
    if 'entity_id' in data and 'entity_id' in target:
        if type(target['entity_id']) is not list or target['entity_id'] != data['entity_id']:
            return None
    entity = _trace_single(target.get('entity_id', data.get('entity_id')), (domain,), allowed)
    return dict(entity=entity, operation=domain+'.'+service) if entity else None


def trace_observation(raw, uid, run_id, revision, allowed, digest):
    """Reduce one stopped HA automation trace to local, revision-bound evidence."""
    if (type(uid) is not str or not re.fullmatch(r'[a-zA-Z0-9_-]{1,128}', uid)
            or type(run_id) is not str or not re.fullmatch(r'[A-Za-z0-9_.-]{1,128}', run_id)
            or type(revision) is not str or not re.fullmatch(r'[a-f0-9]{64}', revision)
            or type(allowed) is not frozenset or type(raw) is not dict
            or raw.get('domain') != 'automation' or raw.get('item_id') != uid
            or raw.get('run_id') != run_id or raw.get('state') != 'stopped' or raw.get('not_triggered')):
        return None
    config, trace, stamp = raw.get('config'), raw.get('trace'), raw.get('timestamp')
    if (type(config) is not dict or config.get('id') != uid or not _bounded_config(config)
            or type(trace) is not dict or not 1 <= len(trace) <= 1024
            or type(stamp) is not dict or type(stamp.get('start')) is not str
            or not re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)', stamp['start'])):
        return None
    try:
        if digest(config) != revision:
            return None
        start = datetime.fromisoformat(stamp['start']).astimezone(timezone.utc)
    except (OverflowError, TypeError, ValueError, RecursionError):
        return None
    status = raw.get('script_execution')
    if raw.get('error') or status == 'error':
        outcome = 'error'
    elif status in ('aborted', 'failed_conditions'):
        outcome = 'aborted'
    else:
        outcome = 'finished' if status == 'finished' else 'stopped'
    check, actions, triggers = None, [], []
    for path, rows in trace.items():
        if type(path) is not str or len(path) > 256 or type(rows) is not list:
            return None
        row = rows[0] if len(rows) == 1 and type(rows[0]) is dict else None
        valid = row is not None and row.get('path', path) == path and not row.get('error')
        if path.startswith('trigger/'):
            match = re.fullmatch(rf'trigger/({_TRACE_INDEX})', path)
            index = int(match[1]) if match else 192
            changes = row.get('changed_variables') if valid else None
            trigger = changes.get('trigger') if type(changes) is dict else None
            if type(trigger) is dict and 'idx' in trigger and trigger['idx'] != str(index):
                valid = False
            triggers.append(index+1 if valid and index < 192 and _trace_config_at(config, 'trigger', index) else None)
            continue
        if not valid or type(row.get('result')) is not dict:
            continue
        # Failed automation preconditions are evaluated before any action.
        # A later action-level 'aborted' can still follow a valid earlier call.
        if status == 'failed_conditions' and path.startswith('action/'):
            continue
        if outcome == 'aborted' and path == raw.get('last_step'):
            check = _trace_check(config, path, row['result'], allowed, trace)
        if len(actions) < 6 and _TRACE_ACTION.fullmatch(path):
            command = _trace_command(row['result'], allowed)
            if command:
                actions.append(command)
    trigger = triggers[0] if len(triggers) == 1 else None
    return dict(start=start.isoformat().replace('+00:00', 'Z'), outcome=outcome,
                trigger=trigger, check=check, actions=actions)

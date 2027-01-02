"""One deliberately selected Recorder window. Pure local summaries, no event store."""
from bisect import bisect_left
from collections import Counter, deque
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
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

# A derived motion state may already include a hold/filter or other sources.
# Its platform or a group marker cannot establish an independent upstream
# motion report. The timing model remains a native state model, not an
# assertion that the device observes unprocessed physical motion impulses.
_DERIVED_MOTION_ORIGINS = frozenset((
    'template','integration','utility_meter','derivative','filter','statistics',
    'group','min_max','trend','average','threshold','times_of_day','tod','bayesian',
    'binary_sensor','combine','history_stats',
))



def clock_us():
    return time.time_ns() // 1000


def _tick(value):
    if type(value) not in (int, float) or not 0 <= value <= 9007199254:
        raise ValueError
    return int(round(Decimal(str(value))*SECOND))


def _ordinary(text):
    return isinstance(text, str) and text and text == text.strip()


def bindings(raw, view, marker, *, timing=False):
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
        if domain not in (('binary_sensor','light','input_boolean','input_number','automation') if timing else ('binary_sensor','light')) or not re.fullmatch(r'[a-z_]+\.[a-z0-9_]{1,192}',eid):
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
        kind = domain if domain!='binary_sensor' else attrs.get('device_class')
        if marker in entry['labels']:
            if kind not in ('occupancy','presence') or zone!='ha-zone-'+rid:
                continue
        elif kind not in (('motion','light','input_boolean','input_number','automation') if timing else ('motion','light')):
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


def _undivided_motion(attrs):
    # The same positive derived/group markers disqualify a current source
    # and any historical report. False is not the same as absent metadata.
    return (isinstance(attrs,dict)
            and not any(k in attrs for k in ('entity_id','group_entities','source_entity_id'))
            and attrs.get('is_group',False) is False)


def timing_rule_scope(raw,view,marker,zone_id):
    """Private, bounded roster of directly admitted local automations.

    Only the same zone's already projected native rules are in scope. A
    hidden/untagged or complex external producer is not an absence proof.
    A newly active admitted local rule invalidates the old model before its
    definition is read. A definitively disabled rule is not an active stage;
    activating it will join the roster on the next read. An incomplete active census
    cannot establish that the literal chain has no second eligible stage.
    """
    tags=[tag for zone,tag in valid_anchors(view,marker) if zone==zone_id]
    if len(tags)!=1:return None
    ids=sorted(r['entity_id'] for r in view['entities']
               if tags[0] in r['labels'] and r['entity_id'].startswith('automation.'))
    if not ids:return None
    registry={r['entity_id']:r for r in raw['entities']}
    states={r['entity_id']:r for r in raw['states']}
    result={};native_ids=set()
    for eid in ids:
        r=registry[eid];state=states[eid];attrs=state.get('attributes',{})
        rid=r.get('id');uid=attrs.get('id') if isinstance(attrs,dict) else None
        enabled=state.get('state')
        if (enabled not in ('on','off') or not isinstance(attrs,dict)
                or any(attrs.get(flag,False) is not False for flag in ('restored','assumed_state'))):
            return None
        if enabled=='off':
            continue
        if (not isinstance(rid,str) or not re.fullmatch('[a-f0-9]{32}',rid)
                or r.get('platform')!='automation' or not _ordinary(r.get('unique_id'))
                or not _ordinary(uid) or uid in native_ids or len(result)>=64):
            return None
        native_ids.add(uid)
        result[eid]=dict(identity=(rid,r['platform'],r['unique_id'],r.get('device_id'),
            r.get('area_id'),tuple(sorted(r['labels'])),r.get('hidden_by'),r.get('disabled_by')),
            native_id=uid,state=enabled)
    return result



def _fixed_timer_declaration(config):
    """One exact native restart rule. Literal branch semantics only."""
    if (type(config) is not dict or config.get('mode')!='restart' or not _ordinary(config.get('id'))
            or config['id'].startswith('pilotsuite_v1_') or not _bounded_config(config)
            or config.keys()-{'id','alias','description','mode','trigger','triggers',
                              'condition','conditions','action','actions'}):
        return None
    if len(config.keys()&{'condition','conditions'})>1 or config.get('condition',config.get('conditions',[]))!=[]:
        return None
    def rows(name,n):
        if len(config.keys()&{name,name+'s'})!=1:return None
        value=config.get(name,config.get(name+'s'))
        if n==1 and type(value) is dict:value=[value]
        return value if type(value) is list and len(value)==n and all(type(x) is dict for x in value) else None
    def literal(value,domain):
        if type(value) is list and len(value)==1:value=value[0]
        return value if type(value) is str and re.fullmatch(domain+r'\.[a-z0-9_]{1,192}',value) else None
    def trigger_id(value):
        if type(value) is list and len(value)==1:value=value[0]
        return value if type(value) is str and re.fullmatch(r'[A-Za-z0-9_-]{1,128}',value) else None
    triggers,actions=rows('trigger',2),rows('action',1)
    if not triggers or not actions:return None
    ids={};sources=set()
    for t in triggers:
        if (len(t.keys()&{'trigger','platform'})!=1 or t.get('trigger',t.get('platform'))!='state'
                or t.keys()-{'trigger','platform','entity_id','to','id','alias','enabled'}
                or t.get('enabled',True) is not True or t.get('to') not in ('on','off')
                or type(t.get('id')) is not str):return None
        source,tid=literal(t.get('entity_id'),'binary_sensor'),trigger_id(t['id'])
        if not source or not tid or tid in ids or t['to'] in ids.values():return None
        ids[tid]=t['to'];sources.add(source)
    if len(sources)!=1 or set(ids.values())!={'on','off'}:return None
    action=actions[0];branches=action.get('choose')
    if (action.keys()-{'choose','alias','enabled'} or action.get('enabled',True) is not True
            or type(branches) is not list or len(branches)!=2):return None
    mapping={};timers=set()
    for b in branches:
        if (type(b) is not dict or b.keys()-{'conditions','sequence','alias','enabled'}
                or b.get('enabled',True) is not True):return None
        cond,seq=b.get('conditions'),b.get('sequence')
        if (type(cond) is not list or len(cond)!=1 or type(cond[0]) is not dict
                or type(seq) is not list or len(seq)!=1 or type(seq[0]) is not dict):return None
        c,step=cond[0],seq[0]
        if (c.keys()-{'condition','id','alias','enabled'} or c.get('condition')!='trigger'
                or c.get('enabled',True) is not True):return None
        tid=trigger_id(c.get('id'))
        if tid not in ids or ids[tid] in mapping:return None
        state=ids[tid]
        expected='timer.cancel' if state=='on' else 'timer.start'
        if (len(step.keys()&{'action','service'})!=1 or step.get('action',step.get('service'))!=expected
                or step.keys()-{'action','service','target','alias','enabled'}
                or step.get('enabled',True) is not True):return None
        target=step.get('target')
        if type(target) is not dict or set(target)!={'entity_id'}:return None
        timer=literal(target['entity_id'],'timer')
        if not timer:return None
        timers.add(timer);mapping[state]=expected
    if len(timers)!=1 or set(mapping)!={'on','off'}:return None
    return next(iter(sources)),next(iter(timers))


def _fixed_timer_rival(config,timer):
    """Reject an explicit or ambiguous direct competing timer command.

    This is not a census of all HA writers: script bodies, unassigned/hidden or
    cross-zone rules and opaque external producers are outside this review.
    """
    if (type(config) is not dict or not _bounded_config(config)
            or len(config.keys()&{'action','actions'})!=1):return True
    stack=[config.get('action'), config.get('actions')]
    while stack:
        item=stack.pop()
        if type(item) is list:
            stack.extend(item);continue
        if type(item) is not dict or item.get('enabled',True) is False:continue
        maybe=item.get('action',item.get('service'))
        if ('service_template' in item or len(item.keys()&{'action','service'})>1
                or (item.keys()&{'action','service'} and type(maybe) is not str)):return True
        if type(maybe) is str:
            if '{{' in maybe or '{%' in maybe:return True
            if maybe.startswith('timer.'):
                target=item.get('target',{})
                data=item.get('data',{})
                # No selector expansion or dynamic service_data interpretation.
                # A literal single *other* timer is the only safe exclusion.
                if (type(target) is not dict or set(target)!={'entity_id'}
                        or type(data) is not dict or _TRACE_SELECTORS.intersection(data)
                        or 'data_template' in item):return True
                ids=target['entity_id'];ids=[ids] if type(ids) is str else ids
                if (type(ids) is not list or not ids or not all(type(e) is str and re.fullmatch(r'timer\.[a-z0-9_]{1,192}',e) for e in ids)
                        or timer in ids):return True
        # Branches/loop bodies only; do not interpret a condition/read as a writer.
        for key in ('choose','sequence','then','else','default','repeat','parallel'):
            if key in item:stack.append(item[key])
    return False


def _fixed_timer_inventory(raw,view,marker):
    """Build the same current direct native identity check for both reads."""
    from member_view import candidates
    table=candidates(view,marker)
    anchors=valid_anchors(view,marker)
    tags={tag for _,tag in anchors}
    entries={r['entity_id']:r for r in raw['entities']}
    states={r['entity_id']:r for r in raw['states']}
    devices={r['id']:r for r in raw['devices']}
    native_ids=Counter(r.get('id') for r in raw['entities'] if type(r.get('id')) is str)
    eids=Counter(r['entity_id'] for r in raw['entities'])
    state_ids=Counter(r['entity_id'] for r in raw['states'])
    device_ids=Counter(r['id'] for r in raw['devices'])
    def tokens(r):
        own=set();valid=True
        for field in ('identifiers','connections'):
            values=r.get(field)
            if values is None:continue
            if not isinstance(values,(list,tuple)):
                valid=False;continue
            if len(values)>128:valid=False
            for x in values:
                if not isinstance(x,(list,tuple)) or len(x)!=2 or not all(_ordinary(v) for v in x):
                    valid=False;continue
                own.add((field,*x))
        return own,valid
    device_tokens={}; token_counts=Counter()
    for r in raw['devices']:
        observed,valid=tokens(r)
        # A known conflicting token still matters if that other registry
        # row has malformed additional metadata. The admitted row itself
        # must have a positive, unambiguous and well-formed identity.
        token_counts.update(observed)
        if observed and valid:device_tokens[r['id']]=observed
    def origin(r):return r['entity_id'].split('.')[0],r.get('platform'),r.get('unique_id')
    unique=Counter(origin(r) for r in raw['entities'] if all(map(_ordinary,origin(r))))
    memberships={}
    for key in table:memberships.setdefault(key[-1],[]).append(key)
    def member(eid,pair):
        keys=memberships.get(eid,[])
        labels=entries.get(eid,{}).get('labels')
        # A device or area label alone does not establish a direct native member.
        if (len(keys)!=1 or keys[0][:2]!=pair or type(labels) is not list
                or set(labels).intersection(tags)!={pair[1]} or marker in labels):return None
        return keys[0]
    def identity(eid):
        r=entries.get(eid,{})
        rid=r.get('id')
        if (eids[eid]!=1 or state_ids[eid]!=1 or not isinstance(rid,str) or not re.fullmatch('[a-f0-9]{32}',rid)
                or native_ids[rid]!=1 or not all(map(_ordinary,origin(r))) or unique[origin(r)]!=1
                or r.get('disabled_by') is not None or r.get('hidden_by') is not None):return None
        return {k:r.get(k) for k in ('id','platform','unique_id','device_id','area_id','labels',
                                     'modified_at','created_at','config_entry_id','disabled_by','hidden_by')}
    def ungrouped(row):
        return (type(row) is dict
                and not any(k in row for k in ('group_entities','group_members','group_membership','group_id',
                                               'members','entity_ids','source_entity_id'))
                and all(row.get(k,False) is False for k in ('is_group','is_hue_group','is_virtual')))
    def bind(key,source,timer,uid):
        pair=key[:2];eid=key[3]
        if (pair not in anchors or member(eid,pair)!=key[:4] or not eid.startswith('automation.')):return None
        skey,tkey=member(source,pair),member(timer,pair)
        if not skey or not tkey or table[tkey]!=(None,'timer',None):return None
        ident=[identity(e) for e in (eid,source,timer)]
        if any(x is None for x in ident):return None
        rule,sensor,clock=ident
        if (not _ordinary(uid) or rule['platform']!='automation' or rule['unique_id']!=uid
                or sum(r.get('attributes',{}).get('id')==uid for r in raw['states']
                       if r['entity_id'].startswith('automation.') and isinstance(r.get('attributes'),dict))!=1):
            return None
        did=sensor['device_id']
        device=devices.get(did) if isinstance(did,str) else None
        attrs=states[source].get('attributes')
        if (not isinstance(did,str) or not re.fullmatch('[a-f0-9]{32}',did)
                or device_ids[did]!=1 or not device or device.get('disabled_by') is not None or device.get('hidden_by') is not None
                or did not in device_tokens or any(token_counts[t]!=1 for t in device_tokens[did])
                or sensor['platform'] in _DERIVED_MOTION_ORIGINS or not _undivided_motion(attrs)
                or not all(ungrouped(r) for r in (entries[source],entries[timer],device,attrs,states[timer].get('attributes')))
                or states[source].get('state') not in ('on','off')
                or any(attrs.get(flag,False) is not False for flag in ('restored','assumed_state'))
                or clock['platform']!='timer' or clock['device_id'] is not None
                or not _undivided_motion(states[timer].get('attributes'))):return None
        anchor_rows=[r for r in view['entities'] if 'ha-zone-'+str(r.get('id'))==pair[0] and marker in r['labels']]
        if len(anchor_rows)!=1:return None
        anchor=identity(anchor_rows[0]['entity_id'])
        if anchor is None:return None
        dev={k:device.get(k) for k in ('id','identifiers','connections','area_id','labels',
                'disabled_by','hidden_by','config_entries','modified_at','created_at')}
        return (_fixed_timer_digest([anchor,ident,dev,skey,tkey]),skey,tkey)
    def fact(timer):
        s=states[timer];a=s.get('attributes')
        state=s.get('state')
        if (type(a) is not dict or any(a.get(k,False) is not False for k in ('restored','assumed_state'))
                or state not in ('idle','active','paused','unknown','unavailable')):
            return 'unknown',None
        n=None
        if state=='idle' and a.get('finishes_at') is None and a.get('remaining') is None:
            duration=a.get('duration')
            # Native display interval, not a current remaining-time sample.
            n=_timer_seconds(duration,delta=False) if isinstance(duration,str) else None
            if n is not None and n<=0:n=None
        return state,n
    return memberships,bind,fact


def _fixed_timer_digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,allow_nan=False).encode()).hexdigest()


def fixed_timer_identity(raw,view,marker,key,source,timer,uid):
    """Recheck the prior exact configuration's endpoints before reading it."""
    try:
        _,bind,_=_fixed_timer_inventory(raw,view,marker)
        result=bind(key,source,timer,uid)
        return result[0] if result else None
    except (ArithmeticError,KeyError,TypeError,ValueError,RecursionError):
        return None


def fixed_timer_paths(raw,view,marker,configs,*,only=None):
    """Private native binding plus current owner-display fact for exact paths.

    Not a presence model, not an actual timer run, not writer completeness.
    Only the existing local snapshot configurations are used.
    """
    declared={eid:decl for eid,cfg in configs.items() if (only is None or eid==only)
              and (decl:=_fixed_timer_declaration(cfg))}
    if not declared:return {}
    memberships,bind,fact=_fixed_timer_inventory(raw,view,marker)
    scopes={};out={}
    for eid,decl in declared.items():
        cfg=configs[eid]
        try:
            pair_keys=memberships.get(eid,[])
            if len(pair_keys)!=1 or not eid.startswith('automation.'):continue
            key=pair_keys[0];pair=key[:2]
            source,timer=decl;uid=cfg.get('id')
            identity=bind(key,source,timer,uid)
            if not identity:continue
            provenance,skey,tkey=identity
            if pair[0] not in scopes:scopes[pair[0]]=timing_rule_scope(raw,view,marker,pair[0])
            roster=scopes[pair[0]]
            if not roster or eid not in roster or roster[eid]['native_id']!=uid:continue
            revisions={}
            for other,row in roster.items():
                loaded=configs.get(other)
                if (type(loaded) is not dict or not _bounded_config(loaded) or loaded.get('id')!=row['native_id']
                        or (other!=eid and _fixed_timer_rival(loaded,timer))):break
                revisions[other]=_fixed_timer_digest(loaded)
            else:
                revision=revisions[eid]
                state,duration=fact(timer)
                public=dict(zone_id=pair[0],label_id=pair[1],revision=revision,
                    source=dict(entity_id=source,member_id=skey[2]),timer=dict(entity_id=timer,member_id=tkey[2]),
                    branches={'on':'timer.cancel','off':'timer.start'},timer_state=state,idle_duration_seconds=duration,
                    status='configured_partial',all_writers_proven=False,write_supported=False)
                # Compare the native scope/identity and admitted config revisions,
                # not a transient timer state. This is not historical identity.
                proof=dict(roster=roster,revisions=revisions,identity=provenance,source=source,timer=timer)
                out[(*key,revision)]=(public,proof)
        except (ArithmeticError,KeyError,TypeError,ValueError,RecursionError):
            continue
    return out


def timing_models(raw, view, marker, configs):
    """Strict literal two-stage *model*, never a generic rule interpreter.

    This is based on the already read native configurations. No extra reads at
    snapshot, no inferred template relation between a boolean and a sensor.
    Parallel raw motion sources need a proven joint release rule, not sums of
    independently measured gaps. Defer those configurations to standard review.
    """
    from ha_rules import _helper_template, NUMBER_ID
    table = bindings(raw, view, marker, timing=True)
    members = {value[0]: (key, value) for key, value in table.items()}
    states = {r['entity_id']:r for r in raw['states']}
    registry = {r['entity_id']:r for r in raw['entities']}
    devices = {r['id']:r for r in raw['devices']}
    # Even a shared or otherwise unqualified additional motion source must
    # suppress the single-input model: omission cannot prove a common gap.
    tags = {tag:zone for zone,tag in valid_anchors(view,marker)}
    motions = Counter(tags[tag] for r in view['entities'] if marker not in r['labels']
                      and r['entity_id'].startswith('binary_sensor.')
                      and states[r['entity_id']].get('attributes',{}).get('device_class') in ('motion','presence','occupancy')
                      for tag in set(r['labels']).intersection(tags))

    def parameter(eid):
        if eid not in members or members[eid][1][2]!='input_number':
            return None
        state = states[eid]
        attrs = state.get('attributes', {})
        if attrs.get('unit_of_measurement')!='min' or any(attrs.get(k,False) is not False for k in ('restored','assumed_state')):
            return None
        try:
            value = Decimal(str(state.get('state')))
            if not all(type(attrs.get(k)) in (int,float) for k in ('min','max','step')):
                return None
            low, high, step = (Decimal(str(attrs[k])) for k in ('min','max','step'))
            if (not all(x.is_finite() for x in (value,low,high,step)) or low>=high or step<=0 or
                    not 0<=value<=1440 or value!=int(value) or not low<=value<=high or (value-low)%step):
                return None
            variants = [n for n in range(int(value)-2,int(value)+3) if
                        0<=n<=1440 and low<=n<=high and not (Decimal(n)-low)%step]
        except (ArithmeticError,ValueError,TypeError):
            return None
        return dict(member_id=members[eid][0], entity_id=eid, minutes=int(value), unit='min',
                    min=attrs['min'],max=attrs['max'],step=attrs['step'],variants=variants)

    def singleton(cfg,key):
        if len(cfg.keys() & {key,key+'s'})!=1:
            return None
        value = cfg.get(key,cfg.get(key+'s'))
        if type(value) is list and len(value)==1:
            value = value[0]
        return value if type(value) is dict else None

    def stage(eid,cfg):
        if (eid not in members or members[eid][1][2]!='automation' or states[eid].get('state')!='on' or
                any(k in cfg for k in ('use_blueprint','variables','trigger_variables','max_exceeded')) or
                cfg.get('mode','single') not in ('single','restart') or
                cfg.get('condition',[])!=[] or cfg.get('conditions',[])!=[]):
            return None
        t,a = singleton(cfg,'trigger'),singleton(cfg,'action')
        if (not t or not a or t.get('enabled',True) is not True or a.get('enabled',True) is not True or
                len(t.keys() & {'platform','trigger'})!=1 or t.get('trigger',t.get('platform'))!='state' or
                t.keys()-{'platform','trigger','entity_id','from','to','for','enabled','alias','id'} or
                (t.get('from'),t.get('to'))!=('on','off')):
            return None
        duration=t.get('for')
        if type(duration) is not dict or set(duration)!={'minutes'} or type(duration['minutes']) is not str:
            return None
        match=NUMBER_ID.search(duration['minutes'])
        if not match or duration['minutes']!=_helper_template('duration',match[0]):
            return None
        p=parameter(match[0])
        if not p or len(a.keys() & {'action','service'})!=1 or a.keys()-{'action','service','target','data','enabled','alias'} or a.get('data',{})!={}:
            return None
        operation=a.get('action',a.get('service'))
        target=a.get('target')
        if type(target) is not dict or set(target)!={'entity_id'}:
            return None
        source,end=t.get('entity_id'),target['entity_id']
        if (type(source) is not str or type(end) is not str or source not in members or end not in members or
                operation not in ('input_boolean.turn_off','light.turn_off') or end.split('.')[0]!=operation.split('.')[0]):
            return None
        zone=members[eid][1][1]
        if any(members[key][1][1]!=zone for key in (source,end,match[0])):
            return None
        source_kind=members[source][1][2]
        if source_kind=='motion':
            origin=registry[source].get('platform')
            did=registry[source].get('device_id')
            device=devices.get(did) if isinstance(did,str) else None
            attrs=states[source].get('attributes',{})
            if (not isinstance(did,str) or not re.fullmatch('[a-f0-9]{32}',did)
                    or not device or device.get('disabled_by') is not None or device.get('hidden_by') is not None
                    or not _ordinary(origin) or origin in _DERIVED_MOTION_ORIGINS
                    or not _undivided_motion(attrs)
                    or any(attrs.get(k,False) is not False for k in ('restored','assumed_state'))):
                return None
        if not ((source_kind=='motion' and operation=='input_boolean.turn_off') or
                (source_kind=='input_boolean' and operation=='light.turn_off')):
            return None
        attrs=states[eid].get('attributes',{})
        if (attrs.get('id')!=cfg.get('id') or not isinstance(cfg.get('id'),str) or
                any(attrs.get(k,False) is not False for k in ('restored','assumed_state'))):
            return None
        revision=hashlib.sha256(json.dumps(cfg,sort_keys=True,allow_nan=False).encode()).hexdigest()
        return dict(rule_id=eid,rule_member_id=members[eid][0],revision=revision,
                    source=members[source][0],target=members[end][0],parameter=p,
                    role='presence' if source_kind=='motion' else 'afterrun',zone_id=zone)

    stages=[]
    for eid,cfg in configs.items():
        try:
            candidate=stage(eid,cfg)
        except (ArithmeticError,KeyError,TypeError,ValueError):
            candidate=None
        if candidate:
            stages.append(candidate)
    models=[]
    scopes={}
    for first in stages:
        if (first['role']!='presence' or motions[first['zone_id']]!=1 or
                sum(s['target']==first['target'] or s['parameter']['member_id']==first['parameter']['member_id'] for s in stages)!=1):
            continue
        zone=first['zone_id']
        if zone not in scopes:
            scopes[zone]=timing_rule_scope(raw,view,marker,zone)
        scope=scopes[zone]
        # The snapshot's ordinary, already admitted reads may be incomplete.
        # Do not publish a lone timing stage if an active local definition
        # could have been omitted by the existing snapshot budget.
        if not scope or any(not isinstance(configs.get(eid),dict)
                            or configs[eid].get('id')!=row['native_id']
                            for eid,row in scope.items() if row['state']=='on'):
            continue
        following=[s for s in stages if s['role']=='afterrun' and s['source']==first['target'] and
                   sum(k['target']==s['target'] or k['parameter']['member_id']==s['parameter']['member_id'] for k in stages)==1]
        for chain in ([first], *([first,s] for s in following)):
            streams=[first['source'],*(s['target'] for s in chain)]
            public=dict(zone_id=first['zone_id'],members=streams,stages=chain)
            # Select by the exact proven source/target chain, not a rule name.
            proof={k:table[k] for k in streams+ [p for s in chain for p in (s['rule_member_id'],s['parameter']['member_id'])]}
            proof['_rule_scope']=scope
            models.append((public,proof))
    return models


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


def _marks(eid,rows,kind,start,end,since,*,independent_motion=False):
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
              and (kind in ('light','input_boolean') or attrs.get('device_class')==kind)
              and all(attrs.get(k,False) is False for k in ('restored','assumed_state'))
              and (not independent_motion or _undivided_motion(attrs))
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


def project(raw,sensors,start,end,mode,model=None,*,adaptive_example=False):
    if (not isinstance(raw,dict) or not raw.keys()<=sensors.keys()
            or not sensors or len(sensors)>MAX_INPUT
            or mode not in ('motion','habitus','timing') or end-start!=(21600 if mode=='motion' else 900)*SECOND):
        raise ValueError
    if mode=='timing':
        return _timing(raw,sensors,start,end,model,adaptive_example=adaptive_example)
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


def _timing(raw,sensors,start,end,model,*,adaptive_example=False):
    """One common source-off window, explicitly censored on each broken interval.

    Historical helper/actuator changes are observations, not proof of rule
    execution. Early off is separately counted and never used as a model row.
    The selected *current* configuration is applied hypothetically.
    """
    if not isinstance(model,dict) or not 1<=len(model['stages'])<=2:
        raise ValueError
    kind={k:v[1] for k,v in sensors.items()}
    if set(kind.values())!=({'motion','input_boolean','light'} if len(model['stages'])==2 else {'motion','input_boolean'}) or len(set(kind.values()))!=len(kind):
        raise ValueError
    order={role:eid for eid,role in kind.items()}
    marks=[]; gaps=False
    for eid,(zone,role,since) in sensors.items():
        points=_marks(eid,raw.get(eid,[]),role,start,end,since,
                      independent_motion=role=='motion')
        if not points or since>start:
            gaps=True
        marks.extend((t,eid,value) for t,value in points.items())
    if len(marks)>12000:
        raise ValueError
    known={}; first=None; left=None; common=None
    rows=[]; excluded=Counter(); covered=0; early=False
    # Count only directly recorded motion off→on changes in a preceding,
    # continuously known common 5-minute interval. No inferred motion pulses,
    # occupancy duration or adaptive macro reconstruction.
    lookback=300*SECOND; rises=deque(); impulse_context=[]; left_count=None
    targets=[order['input_boolean']]+([order['light']] if 'light' in order else [])
    thresholds=[]; budget=0
    for stage in model['stages']:
        budget+=stage['parameter']['minutes']*60*SECOND
        thresholds.append(budget)
    for at,group in groupby(sorted(marks), key=lambda x:x[0]):
        changed={}; broken=False
        for _,eid,value in group:
            prior=known.get(eid)
            if value is None or (prior and (prior[0]==value[0] and prior[1]!=value[1] or prior[0]!=value[0] and at!=value[1])):
                known.pop(eid,None); broken=True; continue
            known[eid]=value
            if prior and prior[0]!=value[0]:
                changed[eid]=value[0]
        if broken or len(known)!=len(sensors):
            if common is not None:
                covered+=at-common
            common=None;rises.clear()
            if left is not None:
                excluded['broken']+=1
            left=None;left_count=None
            if broken:gaps=True
            continue
        source=order['motion']
        if common is None:
            common=at
            if first is None:first=at
            if known[source][0]=='off':excluded['left_edge']+=1
            continue
        if adaptive_example:
            if changed.get(source)=='on':rises.append(at)
            while rises and rises[0]<=at-lookback:rises.popleft()
        if left is not None:
            for i,target in enumerate(targets):
                if changed.get(target)=='off' and at-left<thresholds[i]:early=True
            if changed.get(source)=='on':
                if early:excluded['early_end']+=1
                else:
                    rows.append([left,at])
                    if adaptive_example:impulse_context.append(left_count)
                left=None;left_count=None
        if changed.get(source)=='off':
            # When the rest of the chain is already off, a duration extension
            # cannot be tested as a hold. Same-tick target changes give no order.
            if any(known[t][0]!='on' or t in changed for t in targets):
                excluded['unset_target']+=1
            else:
                left=at; early=False
                if adaptive_example:
                    left_count=len(rises) if common<=left-lookback else None
    if common is not None:covered+=end-common
    if left is not None:excluded['right_edge']+=1
    if first is None:gaps=True
    out=dict(status='insights',mode='timing',start_us=start,end_us=end,streams=len(sensors),
                coverage='gaps' if gaps else 'limited',complete=False,first_common_us=first,
                common_us=covered,windows=rows,excluded={k:excluded[k] for k in ('left_edge','right_edge','broken','early_end','unset_target')},model=model)
    if adaptive_example:
        out['adaptive_example']=dict(basis='observed_motion_rises_only',lookback_seconds=300,
            rises=impulse_context,actual_rule_evidence=False,write_supported=False)
    return out


def timing_phase_context(sources,draft,timezone_name):
    """Use the already admitted owner source references and house plan.

    The time draft is current/hypothetical. It does NOT certify the phase of
    a past motion report and it does not read any additional historical
    entity. Only the same source-off windows, classified by departure time.
    """
    from ha_time_policy import resolve_time_policy, observed_iso
    if (type(draft) is not dict or not {'phases','module'}<=draft.keys()
            or draft.keys()-{'phases','zone','module','house_bounds'}
            or draft.get('zone',{'mode':'inherit'})!={'mode':'inherit'}
            or type(draft['module']) is not dict
            or draft['module'].get('mode') not in ('inherit','shift')
            or draft['module'].get('base','house')!='house'
            or not isinstance(timezone_name,str)):
        raise ValueError('invalid phase draft')
    try:
        tz=ZoneInfo(timezone_name)
    except (ValueError,ZoneInfoNotFoundError):
        raise ValueError('HA timezone unavailable') from None
    policy=resolve_time_policy(sources,draft,timezone_name=timezone_name)
    # A currently reported ToD interval must itself use the HA-local civil
    # clock on its reported date. Otherwise a foreign wall-clock offset would
    # shift the hypothetical historic classification by an unknown amount.
    selected={key for r in policy['native_house'] if r['basis']=='reported-interval'
              for key in r['source_refs']}
    for row in sources:
        if row['member_id'] not in selected:continue
        for key in ('after','before'):
            stamp=observed_iso(row[key])
            if not stamp or stamp.astimezone(tz).utcoffset()!=stamp.utcoffset():
                raise ValueError('native clock basis unavailable')
    # No date supplied by the browser. The history supplies UTC instants;
    # phase membership is evaluated in HA's current timezone.
    return dict(draft=draft,timezone=timezone_name,effective=policy['effective'],
                basis='current_phase_draft',historical_phase_evidence='not_read',
                write_supported=False)


def classify_timing_phases(windows,context):
    """One phase at departure; never split or count one gap twice.

    A repeated local departure (or a UTC-offset change over the gap) is
    explicitly withheld. Gaps and simultaneous phases have no automatic
    priority. The fixed comparison remains available on all original rows.
    """
    from ha_time_policy import interval, pieces, endpoint
    tz=ZoneInfo(context['timezone'])
    ranges=[(r['phase'],pieces(interval(r['after'],r['before']))) for r in context['effective']]
    assignments=[]
    def convert(us):
        whole,micro=divmod(us,SECOND)
        return datetime.fromtimestamp(whole,timezone.utc).replace(microsecond=micro).astimezone(tz)
    for start,end in windows:
        a,b=convert(start),convert(end)
        n=a.hour*3600+a.minute*60+a.second
        if a.utcoffset()!=b.utcoffset() or endpoint(a.date(),n,tz)!='normal':
            assignments.append(dict(phase=None,status='dst'))
            continue
        matches={phase for phase,segments in ranges if any(lo<=n<hi for lo,hi in segments)}
        if len(matches)==1:
            assignments.append(dict(phase=next(iter(matches)),status='assigned'))
        else:
            assignments.append(dict(phase=None,status='overlap' if matches else 'gap'))
    return dict(context,assignments=assignments)


def query(link,chosen,mode,model=None,*,adaptive_example=False):
    end = clock_us()
    start = end-(21600 if mode=='motion' else 900)*SECOND
    sensors = {eid:(zone,kind,since) for eid,zone,kind,since,_ in chosen.values()}
    def stamp(t):
        sec,micro = divmod(t,SECOND)
        return datetime.fromtimestamp(sec,timezone.utc).replace(microsecond=micro).isoformat()
    raw = link.ask('history/history_during_period', start_time=stamp(start),end_time=stamp(end),
                   entity_ids=list(sensors),include_start_time_state=False, minimal_response=False,
                   no_attributes=False,significant_changes_only=False)
    return project(raw,sensors,start,end,mode,model,adaptive_example=adaptive_example)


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



def _trace_timer_step(config, path):
    """Only a literal reachable action address; never evaluate Jinja or join repeats.

    This is an address in a stopped native trace, not a reconstruction of order.
    Parallel/repeat branches remain opaque for this extended evidence.
    """
    if not _TRACE_ACTION.fullmatch(path):return None
    parts=path.split('/')
    step=_trace_config_at(config,'action',int(parts[1]))
    i=2
    while step and i<len(parts):
        if step.get('enabled',True) is not True:return None
        key=parts[i];i+=1
        if key=='choose':
            if i+2>=len(parts) or parts[i+1]!='sequence':return None
            branches=step.get('choose');n=int(parts[i]);i+=2
            if type(branches) is not list or n>=len(branches) or type(branches[n]) is not dict:return None
            branch=branches[n]
            if branch.get('enabled',True) is not True:return None
            rows=branch.get('sequence')
        elif key in ('then','else','default','sequence'):
            rows=step.get(key)
        else:return None
        if type(rows) is not list or i>=len(parts):return None
        n=int(parts[i]);i+=1
        if n>=len(rows) or type(rows[n]) is not dict:return None
        step=rows[n]
    return step if type(step) is dict and step.get('enabled',True) is True else None


def _timer_seconds(value, *, delta):
    """Only native literal seconds or HH:MM:SS; signed changes are deltas.

    The evidence number is the recorded command parameter, never elapsed or
    remaining time. Zero remains zero, not a default timer duration inference.
    """
    if type(value) is int:n=value
    elif type(value) is str and (m:=re.fullmatch(r'(-?)([0-9]{1,7}):([0-5][0-9]):([0-5][0-9])',value)):
        sign,h,mn,s=m.groups();n=(int(h)*3600+int(mn)*60+int(s))*(-1 if sign else 1)
    else:return None
    return n if -2147483647<=n<=2147483647 and (delta or n>=0) else None


def _trace_timer_call(config,path,result,allowed):
    """Same literal timer action and current local entity; resolved trace value only."""
    step=_trace_timer_step(config,path)
    params=result.get('params')
    if (not step or type(params) is not dict or result.get('running_script',False) is not False
            or len(step.keys() & {'action','service'})!=1
            or step.keys()-{'action','service','target','data','alias','enabled'}
            or step.get('action',step.get('service')) not in ('timer.start','timer.change')
            or params.get('domain')!='timer' or params.get('service') not in ('start','change')
            or step.get('action',step.get('service'))!='timer.'+params['service']
            or _TRACE_SELECTORS.intersection(params)):return None
    target,data=step.get('target'),step.get('data',{})
    if type(target) is not dict or set(target)!={'entity_id'} or type(data) is not dict or data.keys()-{'duration'}:
        return None
    timer=_trace_single(target['entity_id'],('timer',),allowed)
    if not timer:return None
    resolved,values=params.get('target',{}),params.get('service_data',{})
    if (type(resolved) is not dict or resolved.keys()-{'entity_id'} or type(values) is not dict
            or values.keys()-{'entity_id','duration'} or not ('entity_id' in resolved or 'entity_id' in values)):
        return None
    targets=[_trace_single(v['entity_id'],('timer',),allowed) for v in (resolved,values) if 'entity_id' in v]
    if not targets or any(e!=timer for e in targets):return None
    delta=params['service']=='change'
    explicit='duration' in data
    if delta and not explicit:return None
    n=_timer_seconds(values.get('duration'),delta=delta) if explicit else None
    literal=_timer_seconds(data.get('duration'),delta=delta)
    if literal is not None:
        if n!=literal:n=None
    elif explicit:
        source=data["duration"]
        if not (type(source) is str and (("{{" in source and "}}" in source)
                                        or ("{%" in source and "%}" in source))):
            n=None
    return dict(entity=timer,operation='timer.'+params['service'],
                argument='recorded' if n is not None else 'unresolved' if explicit else 'not_explicit',seconds=n)


def trace_observation(raw, uid, run_id, revision, allowed, digest, *, timer_entities=None):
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
    timer_calls=[]
    if timer_entities is not None and (type(timer_entities) is not frozenset or not timer_entities<=allowed):
        return None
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
        if timer_entities is not None and len(timer_calls)<8:
            call=_trace_timer_call(config,path,row['result'],timer_entities)
            if call:timer_calls.append(call)
    trigger = triggers[0] if len(triggers) == 1 else None
    out=dict(start=start.isoformat().replace('+00:00', 'Z'), outcome=outcome,
             trigger=trigger, check=check, actions=actions)
    if timer_entities is not None:
        # Bounded excerpt, never claim the absence of other starts or changes.
        out['timer_calls']=timer_calls
    return out

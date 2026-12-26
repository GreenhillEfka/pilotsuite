"""Read-only inventory of literal topology. Configured links do not prove execution."""
import re
import math
from unicodedata import category
from datetime import datetime, time, timedelta, timezone
from collections.abc import Mapping
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

SENSOR=re.compile(r'(?:binary_sensor|sensor|input_boolean|input_number|input_select|timer)\.[a-z0-9_]{1,128}')
TARGET=re.compile(r'(?:light|switch|climate|media_player|fan|vacuum|scene|cover|humidifier|lock|script)\.[a-z0-9_]{1,128}')
TIMER=re.compile(r'timer\.[a-z0-9_]{1,128}')
CALL=re.compile(r'[a-z_]+\.[a-z_0-9]+')
VIRTUAL=frozenset({'time','time_pattern','sun','event','device','template','webhook','calendar','tag','zone','homeassistant'})


def blueprint_reference_path(value):
    """Display one exact bounded relative YAML path, never resolve/read it."""
    if type(value) is not str or len(value)>240 or not value.endswith('.yaml'):
        return None
    parts=value.split('/')
    if not 1<=len(parts)<=8 or any(not re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}',part) for part in parts):
        return None
    return value


def loaded_automation_identity(runtime, entry, state, *, hass, automation_type):
    """The already admitted exact current stock AutomationEntity."""
    return (type(runtime) is automation_type and runtime.hass is hass
            and runtime.entity_id==entry.entity_id and runtime.registry_entry is entry
            and entry.domain=='automation' and entry.platform=='automation' and not entry.hidden_by and not entry.disabled
            and bool(entry.unique_id) and runtime.unique_id==entry.unique_id and state.entity_id==entry.entity_id
            and state.attributes.get('id')==entry.unique_id and state.state in ('on','off')
            and runtime.is_on is (state.state=='on')
            and all(key not in state.attributes or state.attributes[key] is False for key in ('restored','assumed_state')))


def loaded_blueprint_reference(runtime, entry, state, *, hass, automation_type):
    """Caller has already admitted the exact existing rule in its read scope.

    Trust only stock loaded AutomationEntity, never unavailable/invalid
    automation subclasses, raw configuration fields, or other references.
    """
    if not loaded_automation_identity(runtime,entry,state,hass=hass,automation_type=automation_type):
        return None
    try:
        return blueprint_reference_path(runtime.referenced_blueprint)
    except (AttributeError,TypeError,KeyError,ValueError):
        return None


_FEEDBACK_ENTITY=re.compile(r'(?:light|switch)\.[a-z0-9_]{1,128}')
_FEEDBACK_RULE=re.compile(r'automation\.[a-z0-9_]{1,128}')
_FEEDBACK_LIMIT=8


def _feedback_trigger(row,index,admit):
    """One direct explicit to-state trigger; no attributes/wildcards/for."""
    if set(row)-{'trigger','platform','entity_id','from','to','enabled','alias','id'} or ('trigger' in row and 'platform' in row):
        return None
    entity=row.get('entity_id');value=row.get('to')
    if (row.get('trigger',row.get('platform'))!='state' or row.get('enabled',True) is not True
            or type(entity) is not str or not _FEEDBACK_ENTITY.fullmatch(entity)
            or type(value) is not str or value not in ('on','off')
            or ('from' in row and (type(row['from']) is not str or row['from'] not in ('on','off') or row['from']==value))
            or not admit(entity)):
        return None
    return {'entity':entity,'to':value,'index':index}


def _feedback_action(row,path,admit):
    """One direct top-level turn_on/off with no service data or expansion."""
    if (set(row)-{'action','service','target','data','alias','enabled'} or ('action' in row and 'service' in row)
            or row.get('enabled',True) is not True or row.get('data',{})!={}):
        return None
    service=row.get('action',row.get('service'));target=row.get('target')
    if type(service) is not str or service not in ('light.turn_on','light.turn_off','switch.turn_on','switch.turn_off'):
        return None
    if type(target) is not dict or set(target)!={'entity_id'}:return None
    entity=target['entity_id'];domain,direction=service.split('.')
    if type(entity) is not str or not _FEEDBACK_ENTITY.fullmatch(entity) or not entity.startswith(domain+'.') or not admit(entity):
        return None
    return {'entity':entity,'to':'on' if direction=='turn_on' else 'off','path':path}


def configured_feedback_review(facts, *, scope_incomplete=False):
    """Bounded exact syntactic cycles, never prove a state transition or execution.

    Facts come only from the same authorized loaded enabled rule projection.
    An edge means a direct action proposes the same state that another
    literal trigger names, not that it changes state or that guards pass.
    """
    valid=type(facts) is dict and len(facts)<=64
    result={'schema':'pilotsuite/configured-feedback/1','coverage':'loaded_enabled_direct_subset',
            'reviewed_rules':0,'incomplete':True,'truncated':False,'cycles':[]}
    if not valid:return result
    result['reviewed_rules']=len(facts)
    result['incomplete']=bool(scope_incomplete or not facts or any(fact['incomplete'] for fact in facts.values()))
    incoming={}
    for rule in sorted(facts):
        if not _FEEDBACK_RULE.fullmatch(rule):return result
        for row in facts[rule]['inputs']:
            incoming.setdefault((row['entity'],row['to']),[]).append((rule,row['index']))
    edges={rule:[] for rule in facts};edge_count=0
    for rule in sorted(facts):
        for row in facts[rule]['outputs']:
            for dest,index in incoming.get((row['entity'],row['to']),()):
                edge_count+=1
                if edge_count>256:result['truncated']=True;return result
                edges[rule].append((rule,dest,row['entity'],row['to'],row['path'],index))
    found=set();budget=4096
    for start in sorted(edges):
        stack=[(start,(start,),())]
        while stack:
            node,visited,chain=stack.pop();budget-=1
            if budget<0:result['truncated']=True;return result
            for edge in sorted(edges[node],reverse=True):
                target=edge[1];path=chain+(edge,)
                if target==start:
                    # Equivalent rotations of one directed cycle share a key.
                    canonical=min(path[i:]+path[:i] for i in range(len(path)))
                    if canonical in found:continue
                    found.add(canonical)
                    if len(found)>12:result['truncated']=True;return result
                    states={}
                    for source,dest,entity,value,step,index in canonical:states.setdefault(entity,set()).add(value)
                    result['cycles'].append({'opposing_states':any(len(values)==2 for values in states.values()),
                        'edges':[{'from_rule':source,'to_rule':dest,'entity':entity,'to':value,'action_path':step,'trigger_index':index}
                                 for source,dest,entity,value,step,index in canonical]})
                elif target not in visited:
                    if len(path)<4:stack.append((target,visited+(target,),path))
                    elif edges.get(target):result['truncated']=True
    result['cycles'].sort(key=lambda row:tuple((edge['from_rule'],edge['to_rule'],edge['entity'],edge['to'],edge['action_path'],edge['trigger_index']) for edge in row['edges']))
    return result


def literal_ids(value, pattern):
    values=[value] if type(value) is str else value
    if type(values) not in (list,tuple) or not values or len(values)>32:
        return None
    if any(type(entity) is not str or not pattern.fullmatch(entity) for entity in values):
        return None
    return tuple(sorted(set(values)))



_DISCOVERY_LITERAL_TARGETS=frozenset({'light.turn_on','light.turn_off','light.toggle','switch.turn_on','switch.turn_off','switch.toggle','fan.turn_on','fan.turn_off','humidifier.turn_on','humidifier.turn_off','scene.turn_on'})
_DISCOVERY_LITERAL_ENTITY=re.compile(r'[a-z_]{1,64}\.[a-z0-9_]{1,248}')
_DISCOVERY_LITERAL_LIMIT=128


def literal_discovery_refs(config):
    """Positive syntactic direct subset only; no evaluation or authority.

    Callers must separately attest current stock loaded identities and READ.
    Unknown/disabled/nested/dynamic clauses never become positive evidence.
    No values, paths or service names leave this projector.
    """
    def empty():return {'refs':(),'incomplete':True}
    if type(config) is not dict:return empty()
    def section(plural,singular,required=False):
        if plural in config and singular in config:return None
        value=config.get(plural,config.get(singular,() if not required else None))
        if not required and type(value) is dict:value=[value]
        if type(value) not in (list,tuple) or len(value)>(64 if required else 32):return None
        return value
    triggers=section('triggers','trigger',True);conditions=section('conditions','condition');actions=section('actions','action',True)
    if triggers is None or conditions is None or actions is None:return empty()
    refs=set();incomplete=any(key in config for key in ('variables','trigger_variables','use_blueprint'))
    def literal_value(value):
        values=(value,) if type(value) is str else value
        return (type(values) in (tuple,list) and 1<=len(values)<=32 and all(type(v) is str and 0<len(v)<=128
                and '{' not in v and '}' not in v for v in values))
    def leaf(row,role):
        if type(row) is not dict or len(row)>12 or row.get('enabled',True) is not True:return None
        common={'alias','enabled'}
        if role=='target':
            if set(row)-common-{'action','service','target','data'} or ('action' in row)==('service' in row):return None
            service=row.get('action',row.get('service'));target=row.get('target');data=row.get('data',{})
            if type(service) is not str or service not in _DISCOVERY_LITERAL_TARGETS or type(target) is not dict or len(target)!=1 or set(target)!={'entity_id'} or type(data) is not dict or data:return None
            domain=service.split('.',1)[0]
            return literal_ids(target['entity_id'],re.compile(re.escape(domain)+r'\.[a-z0-9_]{1,128}'))
        if role=='trigger':
            if ('trigger' in row)==('platform' in row):return None
            kind=row.get('trigger',row.get('platform'));base=common|{'trigger','platform','id','entity_id'}
        else:
            kind=row.get('condition');base=common|{'condition','entity_id'}
        if type(kind) is not str:return None
        if kind=='state':
            keys={'from','to'} if role=='trigger' else {'state'}
            if set(row)-base-keys or role=='condition' and 'state' not in row:return None
            if any(not literal_value(row[key]) for key in keys if key in row):return None
        elif kind=='numeric_state':
            keys={'above','below'}
            if set(row)-base-keys or not keys.intersection(row):return None
            if any(type(row[key]) not in (int,float) or not -1e12<=row[key]<=1e12 for key in keys if key in row):return None
        else:return None
        return literal_ids(row.get('entity_id'),SENSOR)
    roles=('trigger','condition','target')
    for role,rows in zip(roles,(triggers,conditions,actions)):
        for row in rows:
            ids=leaf(row,role)
            if ids is None:incomplete=True;continue
            refs.update((role,entity) for entity in ids)
            if len(refs)>_DISCOVERY_LITERAL_LIMIT:return empty()
    return {'refs':tuple(sorted(refs,key=lambda pair:(roles.index(pair[0]),pair[1]))),'incomplete':incomplete}


def literal_discovery_scene_members(saved_ids,reported_ids):
    """IDs only, after the caller validates loaded static scene identity.

    Never accept scene configuration values or expand groups/scenes.
    """
    def checked(values):
        if type(values) not in (tuple,list) or not 1<=len(values)<=_DISCOVERY_LITERAL_LIMIT:return None
        if any(type(value) is not str or not _DISCOVERY_LITERAL_ENTITY.fullmatch(value) for value in values):return None
        if len(set(values))!=len(values):return None
        return set(values)
    saved=checked(saved_ids);reported=checked(reported_ids)
    if saved is None or reported is None or saved!=reported:return {'refs':(),'incomplete':True}
    return {'refs':tuple(('scene_member',entity) for entity in sorted(saved)),'incomplete':False}


def loaded_discovery_reference_facts(snapshot,readable,device,*,hass,registry_get,state_get,automation_get,scene_get,automation_type,scene_type,state_type):
    """Synchronous internal join over the caller's admitted registry snapshot.

    Callers own current native admin/session/READ; no external queries,
    service, raw configuration export or automatic membership. Inject only
    pinned stock classes and their current in-memory component lookups.
    """
    if (type(snapshot) is not tuple or len(snapshot)>20000 or hass is None
            or not all(callable(value) for value in (readable,device,registry_get,state_get,automation_get,scene_get))
            or not all(isinstance(value,type) for value in (automation_type,scene_type,state_type))):return None
    try:
        index={};duplicates=set()
        for row in snapshot:
            entity=row.entity_id
            if type(entity) is not str or not _DISCOVERY_LITERAL_ENTITY.fullmatch(entity):continue
            if entity in index:duplicates.add(entity)
            index[entity]=row
        admitted={};samples={}
        def current(entity):
            if entity not in admitted:
                row=index.get(entity);valid=False
                if (row is not None and entity not in duplicates and row.domain==entity.split('.',1)[0]
                        and type(row.id) is str and re.fullmatch(r'[a-f0-9]{32}',row.id)
                        and type(row.unique_id) is str and 0<len(row.unique_id)<=4096
                        and type(row.platform) is str and row.platform and not row.disabled and not row.hidden_by
                        and readable(entity) and registry_get(entity) is row):
                    parent=device(row.device_id) if row.device_id else None
                    valid=not row.device_id or (parent is not None and parent.id==row.device_id and not parent.disabled_by)
                admitted[entity]=row if valid else None
            return admitted[entity]
        def sample(entity):
            if entity not in samples:
                if current(entity) is None:return None
                if len(samples)>=4096:raise ValueError('configured State read budget')
                value=state_get(entity)
                samples[entity]=value if (type(value) is state_type and value.entity_id==entity and type(value.state) is str
                    and isinstance(value.attributes,Mapping)
                    and all(key not in value.attributes or value.attributes[key] is False for key in ('restored','assumed_state'))) else None
            return samples[entity]
        sources=[]
        for entity,row in index.items():
            if (row.domain in ('automation','scene') and 'habitus_zone' not in row.labels and current(entity) is row):
                sources.append((entity,row))
                if len(sources)>512:return None
        budget=4096;clause_budget=4096;result={}
        def literal_clause_cost(config):
            # Count only shallow sections the existing pure parser can
            # traverse. Invalid/oversize sections fail before its leaf loop.
            if type(config) is not dict:return 0
            total=0
            for plural,singular,maximum,required in (('triggers','trigger',64,True),('conditions','condition',32,False),('actions','action',64,True)):
                if plural in config and singular in config:return 0
                rows=config.get(plural,config.get(singular,() if not required else None))
                if not required and type(rows) is dict:total+=1;continue
                if type(rows) not in (list,tuple) or len(rows)>maximum:return 0
                total+=len(rows)
            return total
        for entity,row in sorted(sources,key=lambda item:item[0]):
            value=sample(entity)
            if value is None:continue
            if row.domain=='automation':
                obj=automation_get(entity)
                if value.state!='on' or not loaded_automation_identity(obj,row,value,hass=hass,automation_type=automation_type):continue
                config=obj.raw_config;cost=literal_clause_cost(config)
                if cost>clause_budget:return None
                clause_budget-=cost
                facts=literal_discovery_refs(config)
            else:
                obj=scene_get(entity)
                if (row.platform!='homeassistant' or type(obj) is not scene_type or obj.hass is not hass
                        or obj.entity_id!=entity or obj.registry_entry is not row or obj.from_service is not False
                        or obj.unique_id!=row.unique_id or value.attributes.get('id')!=row.unique_id
                        or value.state=='unavailable' or obj.scene_config.id!=row.unique_id):continue
                # The stock never-activated scene may be 'unknown'. Its
                # timestamp is not used as membership/execution proof.
                saved=obj.scene_config.states
                if type(saved) is not dict or not 1<=len(saved)<=_DISCOVERY_LITERAL_LIMIT:continue
                if len(saved)>clause_budget:return None
                clause_budget-=len(saved)
                if any(type(key) is not str or not _DISCOVERY_LITERAL_ENTITY.fullmatch(key) or type(member) is not state_type
                        or type(member.entity_id) is not str or member.entity_id!=key for key,member in saved.items()):continue
                facts=literal_discovery_scene_members(tuple(saved),value.attributes.get('entity_id'))
                if not facts['refs']:continue
            if len(facts['refs'])>budget:return None
            budget-=len(facts['refs']);pairs=[];incomplete=facts['incomplete']
            for role,subject in facts['refs']:
                target=current(subject);state=sample(subject) if target is not None else None
                if (subject==entity or target is None or state is None or state.state in ('unknown','unavailable')
                        or target.domain in ('group','scene','script') or target.platform in ('group','template','mqtt_template','switch_as_x','universal')
                        or any(key in state.attributes for key in ('entity_id','group','group_members'))
                        or 'is_hue_group' in state.attributes and state.attributes['is_hue_group'] is not False):
                    incomplete=True;continue
                pairs.append((role,subject))
            result[entity]={'refs':tuple(pairs),'incomplete':incomplete}
        return result
    except (AttributeError,KeyError,TypeError,ValueError,OverflowError,RecursionError):return None


def verified_target_zone(entity_labels, location_labels, known_zone_tags, owners):
    # Be conservative about competing labels even if the other zone cannot be shown.
    candidates=known_zone_tags & (entity_labels | location_labels)
    if len(candidates)!=1:
        return None
    tag,=candidates
    if tag not in entity_labels or tag not in location_labels:
        return None
    eligible=owners.get(tag,())
    return eligible[0] if len(eligible)==1 else None



def project_rule_operation(state, attributes):
    """Normalize an admitted current stock automation State, never run proof.

    The caller first validates current exact entity/loaded stock identity and
    read scope. Home Assistant reports Script.runs, including waits in queued
    mode; this cannot distinguish executing, queued, or physical effects.
    Disabled triggers can coexist with runs when stop_actions=False.
    This pure projection returns None for unknown, never an invented zero.
    """
    if type(state) is not str or state not in ('on','off') or type(attributes) is not dict:
        return None
    if any(key in attributes and attributes[key] is not False for key in ('restored','assumed_state')):
        return None
    mode=attributes.get('mode')
    current=attributes.get('current')
    max_safe_integer=2**53-1
    if type(mode) is not str or mode not in ('single','restart','parallel','queued'):
        return None
    if type(current) is not int or not 0<=current<=max_safe_integer:
        return None
    result={'mode':mode,'reported_runs':current}
    if mode in ('parallel','queued'):
        maximum=attributes.get('max')
        if type(maximum) is not int or not 1<=maximum<=max_safe_integer or current>maximum:
            return None
        result['configured_max']=maximum
    elif 'max' in attributes or (mode=='single' and current>1):
        # Stock exposes MAX only for parallel/queued. Restart appends a new
        # run before stopping others; transient counts are not parallel proof.
        return None
    return result


def loaded_rule_operation(runtime, entry, state, *, hass, automation_type, script_type, editor_id):
    """At-read stock HA count, corroborated against the same loaded Script.

    The caller has already admitted the rule and existing editor ID. No new
    State, registry, trace or execution read. The count is HA Script.runs,
    including queued waits; it is not a running-path or effect receipt.
    """
    try:
        if (type(editor_id) is not str or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}',editor_id)
                or editor_id!=entry.unique_id or not isinstance(state.attributes,Mapping)
                or not loaded_automation_identity(runtime,entry,state,hass=hass,automation_type=automation_type)):
            return None
        operation=project_rule_operation(state.state,dict(state.attributes))
        if operation is None:return None
        script=runtime.action_script
        if type(script) is not script_type:return None
        mode,runs,supports_max=script.script_mode,script.runs,script.supports_max
        if (type(mode) is not str or mode!=operation['mode'] or type(runs) is not int
                or runs!=operation['reported_runs'] or type(supports_max) is not bool
                or supports_max!=('configured_max' in operation)):
            return None
        if supports_max:
            maximum=script.max_runs
            if type(maximum) is not int or maximum!=operation['configured_max']:return None
        updated=state.last_updated
        if type(updated) is not datetime or updated.utcoffset() is None:return None
        utc_updated=updated.astimezone(timezone.utc)
        result={**operation,'state_updated_at':utc_updated.isoformat()}
        # Stock subscribe_entities exposes this original numeric timestamp,
        # not datetime.timestamp() reconstructed after microsecond rounding.
        # Native frontend Date TimeClip keeps only milliseconds. This is a
        # presentation witness, never an exact generation or freshness proof.
        try:
            raw=getattr(state,'last_updated_timestamp',None)
            if (type(raw) in (int,float) and math.isfinite(raw) and 0<raw<=8640000000000
                    and datetime.fromtimestamp(raw,timezone.utc)==utc_updated):
                clipped=int(raw*1000)
                if 0<clipped<=8640000000000000:result['native_state_updated_ms']=clipped
        except (AttributeError,TypeError,ValueError,RuntimeError,OverflowError,OSError):
            pass  # exact ISO result remains independently valid for App.
        return result
    except (AttributeError,TypeError,KeyError,ValueError,RuntimeError,OverflowError):
        return None


def project_fixed_daily(config, now, zone):
    """One literal daily wall-clock trigger, never an execution forecast."""
    if type(config) is not dict or type(now) is not datetime or now.tzinfo is None:
        return None
    if now.utcoffset() != timedelta(0) or type(zone) is not str or len(zone)>128:
        return None
    if ('trigger' in config)==('triggers' in config):
        return None
    if 'use_blueprint' in config or config.get('enabled',True) is not True:
        return None
    triggers=config.get('triggers',config.get('trigger'))
    if type(triggers) not in (list,tuple) or len(triggers)!=1:
        return None
    row=triggers[0]
    if type(row) is not dict or ('trigger' in row)==('platform' in row):
        return None
    if set(row)-{'trigger','platform','at','id','alias','enabled'}:
        return None
    if row.get('trigger',row.get('platform'))!='time' or row.get('enabled',True) is not True:
        return None
    if any(type(row[key]) is not str or len(row[key])>256 or '{{' in row[key] or '{%' in row[key]
           for key in ('id','alias') if key in row):
        return None
    at=row.get('at')
    if type(at) is not str or not re.fullmatch(r'(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?',at):
        return None
    try:
        tz=ZoneInfo(zone)
        local=now.astimezone(tz)
        clock=time.fromisoformat(at)
        wall=datetime.combine(local.date(),clock)
        if wall <= local.replace(tzinfo=None):
            # A repeated wall time later today is still ambiguous. Do not silently
            # select tomorrow if an occurrence of today's time could be future.
            possible={wall.replace(tzinfo=tz,fold=fold).astimezone(timezone.utc)
                      for fold in (0,1)}
            if len(possible)>1 and any(value>now for value in possible):
                return None
            wall+=timedelta(days=1)
        candidates={value for fold in (0,1)
                    if (value:=wall.replace(tzinfo=tz,fold=fold).astimezone(timezone.utc))
                    .astimezone(tz).replace(tzinfo=None)==wall}
        if len(candidates)!=1:
            return None
        candidate,=candidates
        if candidate<=now:
            return None
        return {'at':candidate.isoformat(),'zone':zone,'evaluated_at':now.isoformat()}
    except (ValueError,TypeError,OverflowError,ZoneInfoNotFoundError):
        return None


def _configured_literal_delay(row):
    """Recognize a bounded, enabled, targetless step without interpreting it.

    HA owns delay validation/execution. Admit only the common literal time
    forms of a loaded rule, not templates or other action types. Never return
    a duration, annotation, target, timer state, proof or permission.
    """
    if (type(row) is not dict or not 1<=len(row)<=5 or 'delay' not in row
            or set(row)-{'delay','alias','note','enabled','continue_on_error'}
            or row.get('enabled',True) is not True
            or ('continue_on_error' in row and type(row['continue_on_error']) is not bool)
            or any(key in row and (type(row[key]) is not str or len(row[key])>4096) for key in ('alias','note'))):
        return False
    return _configured_literal_duration(row['delay'])


def _configured_literal_duration(value):
    def number(value):
        # Bounded nonnegative literal, not a coerced bool or template. No
        # duration arithmetic: the stock loaded configuration is authoritative.
        return (type(value) in (int,float) and 0<=value<=1e9 or
                type(value) is str and len(value)<=16 and re.fullmatch(r'[0-9]{1,9}(?:\.[0-9]{1,6})?',value) is not None)
    if number(value):return True
    if type(value) is str:
        return (len(value)<=24 and re.fullmatch(r'[0-9]{1,4}:[0-5]?[0-9](?::[0-5]?[0-9](?:\.[0-9]{1,6})?)?',value) is not None)
    return (type(value) is dict and 1<=len(value)<=5 and
            not set(value)-{'days','hours','minutes','seconds','milliseconds'} and
            all(number(part) for part in value.values()))


def _configured_conditional_wait(row):
    # Only the operation and literal timeout may be projected. Trigger and
    # template bodies are opaque: no validation/evaluation, subject expansion,
    # label, condition, source, effect, or permission derived from them.
    if type(row) is not dict or not 1<=len(row)<=7 or ('wait_template' in row)==('wait_for_trigger' in row):
        return None
    kind='wait_template' if 'wait_template' in row else 'wait_for_trigger'
    if (set(row)-{kind,'timeout','continue_on_timeout','alias','note','enabled','continue_on_error'}
            or row.get('enabled',True) is not True
            or any(key in row and type(row[key]) is not bool for key in ('continue_on_timeout','continue_on_error'))
            or any(key in row and (type(row[key]) is not str or len(row[key])>4096) for key in ('alias','note'))):
        return None
    body=row[kind]
    if kind=='wait_template':
        return kind if type(body) is str and 0<len(body)<=4096 and body.strip() else None
    # Match the shape of the stock one-level trigger list; do not invoke its
    # validators, traverse arbitrary trigger payloads or disclose their values.
    def rows(value):
        if type(value) is dict:return (value,)
        return value if type(value) in (list,tuple) and 1<=len(value)<=32 else ()
    top=rows(body)
    if not top:return None
    count=0
    for entry in top:
        if type(entry) is not dict:return None
        if len(entry)==1 and 'triggers' in entry:
            leaves=rows(entry['triggers'])
            if not leaves:return None
        else:leaves=(entry,)
        for leaf in leaves:
            count+=1
            if (count>32 or type(leaf) is not dict or not 1<=len(leaf)<=32
                    or any(type(key) is not str or not 1<=len(key)<=128 for key in leaf)
                    or ('trigger' in leaf)==('platform' in leaf) or 'triggers' in leaf):
                return None
            name=leaf.get('trigger',leaf.get('platform'))
            if type(name) is not str or not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}',name):
                return None
    return kind


def _configured_delay_ms(value, duration_parser):
    """Use only stock validation, with exact integer milliseconds or no value."""
    if not callable(duration_parser):return None
    try:duration=duration_parser(value)
    except (ValueError,TypeError,OverflowError,AttributeError):return None
    if (type(duration) is not timedelta or duration<timedelta(0) or duration>timedelta(days=365)
            or duration.microseconds%1000):return None
    return (duration.days*86400+duration.seconds)*1000+duration.microseconds//1000


def _configured_step_alias(row):
    # A user-authored display label only, never raw action data, condition
    # notes, template output, evidence, an entity identifier or permission.
    if type(row) is not dict or row.get('enabled',True) is not True:return None
    value=row.get('alias')
    if (type(value) is not str or not 1<=len(value)<=96
            or any(category(char) in ('Cc','Cf','Cs','Zl','Zp') for char in value)
            or any(token in value for token in ('{{','{%','{#','}}','%}','#}'))):
        return None
    return value.strip() or None


def configured_topology(config, readable, scoped_timer=lambda _entity:False, *, feedback_admit=None, delay_duration=None, configured_aliases=False, wait_classifier=None):
    """Do not evaluate templates, recurse through scripts, or expand indirect targets."""
    if type(config) is not dict:
        return None
    triggers=config.get('triggers',config.get('trigger'))
    actions=config.get('actions',config.get('action'))
    if type(triggers) not in (list,tuple) or len(triggers)>64 or type(actions) not in (list,tuple):
        return None
    sources=set();targets=set();steps={};step_operations={};delay_paths={};delay_milliseconds={};conditional_waits={};wait_timeouts={};alias_rows={};timers=set();unresolved=False
    trigger_comparisons=[]
    feedback={'inputs':[],'outputs':[],'incomplete':bool(config.get('conditions',config.get('condition')) or config.get('variables') or config.get('trigger_variables'))} if feedback_admit else None
    def add_feedback(key,value):
        if value is None or len(feedback[key])>=_FEEDBACK_LIMIT:feedback['incomplete']=True
        else:feedback[key].append(value)
    conditions=[]; condition_budget=64; incomplete_conditions=False
    def add_conditions(rows,path):
        nonlocal condition_budget,incomplete_conditions
        # The map is a bounded projection, not a YAML viewer or evaluator.
        def one(row,depth):
            nonlocal condition_budget,incomplete_conditions
            condition_budget-=1
            if condition_budget<0 or depth>6 or type(row) is not dict:
                incomplete_conditions=True
                return None
            if row.get('enabled') is False:return {'kind':'disabled'}
            kind=row.get('condition')
            if type(kind) is not str:return None
            if kind in ('and','or','not'):
                children=row.get('conditions')
                if type(children) not in (list,tuple) or len(children)>32:
                    incomplete_conditions=True
                    return {'kind':kind,'children':[]}
                converted=[one(child,depth+1) for child in children if condition_budget>0]
                if len(converted)!=len(children) or any(child is None for child in converted):
                    incomplete_conditions=True
                return {'kind':kind,'children':[child for child in converted if child is not None]}
            if kind in ('state','numeric_state'):
                ids=literal_ids(row.get('entity_id'),SENSOR)
                if not ids:
                    incomplete_conditions=True
                    return {'kind':kind}
                allowed=[entity for entity in ids if readable(entity)]
                if len(allowed)!=len(ids):
                    incomplete_conditions=True
                    # Omit the entire compound comparison if any subject is private.
                    return {'kind':kind}
                result={'kind':kind,'entities':allowed}
                if 'attribute' in row or 'value_template' in row:
                    incomplete_conditions=True
                    return result
                value=row.get('state')
                if kind=='state':
                    if type(value) is str and value in ('on','off','home','not_home','active','idle','paused'):
                        result['state']=value
                    else:
                        incomplete_conditions=True
                if 'for' in row or 'match' in row:
                    incomplete_conditions=True
                if kind=='numeric_state':
                    for key in ('above','below'):
                        value=row.get(key)
                        if type(value) in (float,int) and -1e12<=value<=1e12:result[key]=value
                        elif type(value) is str and SENSOR.fullmatch(value) and readable(value):result[key]=value
                        elif key in row:incomplete_conditions=True
                return result
            if kind in ('time','sun','zone','device','template','trigger'):
                incomplete_conditions=True
                return {'kind':kind}
            incomplete_conditions=True
            return {'kind':'other'}
        if type(rows) is not list and type(rows) is not tuple:rows=[rows]
        if len(rows)>32 or len(conditions)>=16:
            incomplete_conditions=True
            return
        converted=[]
        for row in rows:
            if condition_budget<=0:
                incomplete_conditions=True
                break
            value=one(row,0)
            if value is not None:converted.append(value)
            else:incomplete_conditions=True
        if converted:conditions.append({'scope':path,'items':converted})
    if 'conditions' in config or 'condition' in config:
        add_conditions(config.get('conditions',config.get('condition')),'global')

    for index,row in enumerate(triggers):
        if type(row) is not dict:return None
        if row.get('enabled') is False:continue
        if feedback is not None and row.get('enabled') is not False:
            add_feedback('inputs',_feedback_trigger(row,index,feedback_admit))
        kind=row.get('trigger',row.get('platform'))
        if type(kind) is not str:
            unresolved=True
            continue
        if kind in ('state','numeric_state'):
            ids=literal_ids(row.get('entity_id'),SENSOR)
            if not ids:unresolved=True
            for entity in ids or ():
                if readable(entity):
                    sources.add((kind,entity))
                    # Metadata only: remember the original clause ordinal, not
                    # another source node or a new interpretation of the trigger.
                    raw=row.get('entity_id')
                    if (kind=='numeric_state' and entity.startswith('sensor.') and
                            (raw==entity or type(raw) in (tuple,list) and len(raw)==1 and raw[0]==entity) and
                            ('trigger' in row)!=('platform' in row) and row.get('enabled',True) is True and
                            not set(row)-{'trigger','platform','entity_id','above','below','enabled','alias','id'}):
                        bounds={key:row[key] for key in ('above','below') if key in row}
                        if (bounds and all(type(value) in (int,float) and -1e12<=value<=1e12 for value in bounds.values()) and
                                not ('above' in bounds and 'below' in bounds and bounds['above']>=bounds['below'])):
                            trigger_comparisons.append({'index':index,'entity':entity,**bounds})
                else:unresolved=True
        elif kind in VIRTUAL:
            sources.add((kind,None))
        else:
            unresolved=True
    stack=[(node,0,f'action/{index}') for index,node in reversed(list(enumerate(actions)))]; budget=512
    while stack:
        row,depth,path=stack.pop();budget-=1
        if budget<0 or depth>12:return None
        if type(row) is not dict:
            unresolved=True
            if feedback is not None:feedback['incomplete']=True
            continue
        if row.get('enabled') is False:continue
        if feedback is not None and depth==0 and row.get('enabled') is not False:
            add_feedback('outputs',_feedback_action(row,path,feedback_admit))
        if 'condition' in row:add_conditions(row,path)
        if 'if' in row:add_conditions(row['if'],path+'/if')
        service=row.get('action',row.get('service'))
        if service is not None:
            step=set()
            target=row.get('target',{})
            if (type(service) is not str or not CALL.fullmatch(service) or type(target) is not dict
                    or any(key!='entity_id' for key in target)):
                unresolved=True
            else:
                is_timer=service=='timer.start'
                ids=literal_ids(target.get('entity_id'),TIMER if is_timer else TARGET)
                if not ids:unresolved=True
                for entity in ids or ():
                    if readable(entity) and (not is_timer or scoped_timer(entity)):
                        targets.add(entity);step.add(entity)
                        if is_timer:timers.add(entity)
                    else:unresolved=True
                # Do not let an author label disclose an unresolved/hidden
                # direct target, opaque service data or another action form.
                # Reuse the already completed READ admission; no new lookup.
                if (configured_aliases is True and ids and len(step)==len(ids)
                        and ('action' in row)!=('service' in row)
                        and row.get('enabled',True) is True
                        and not set(row)-{'action','service','target','data','alias','enabled','continue_on_error','metadata','note'}
                        and type(row.get('data',{})) is dict and not row.get('data',{})
                        # Stock UI can add empty metadata and a display note.
                        # Neither becomes an output field or an inferred step.
                        and type(row.get('metadata',{})) is dict and not row.get('metadata',{})
                        and ('note' not in row or type(row['note']) is str and len(row['note'])<=4096)
                        and ('continue_on_error' not in row or type(row['continue_on_error']) is bool)):
                    alias_rows[path]=row
            steps[path]=sorted(step)
            # Reuse the exact literal one-target binary action parser. Its
            # admission is the already projected READ target, not a second
            # registry check, control permission, or inferred physical state.
            configured=_feedback_action(row,path,step.__contains__) if type(row.get('data',{})) is dict else None
            if configured is not None:
                step_operations[path]='turn_on' if configured['to']=='on' else 'turn_off'
        elif type(row.get('event')) is str and '{{' not in row['event']:
            steps[path]=[]
        elif 'delay' in row:
            # Existing literal delay path is configured information only.
            # A retained trace reaching this ordinal establishes neither a
            # current wait nor duration, dispatch or resulting device state.
            if _configured_literal_delay(row):delay_paths[path]=row
            else:unresolved=True
        elif 'wait_template' in row or 'wait_for_trigger' in row:
            # An opaque wait is incomplete by design. Only the exact loaded
            # stock caller may claim its static operation after budget selection.
            unresolved=True
            if callable(wait_classifier) and (kind:=_configured_conditional_wait(row)) is not None:
                conditional_waits[path]=(kind,row)
        for key in ('then','else','sequence','parallel','default'):
            if key not in row:continue
            children=row[key]
            if type(children) not in (list,tuple) or len(children)>128:return None
            stack.extend((child,depth+1,f'{path}/{key}/{index}') for index,child in reversed(list(enumerate(children))))
        for key in ('choose','repeat'):
            if key not in row:continue
            branches=row[key] if key=='choose' else [row[key]]
            if type(branches) not in (list,tuple) or len(branches)>64:return None
            if any(type(branch) is not dict for branch in branches):return None
            for index,branch in enumerate(branches):
                if key=='choose' and 'conditions' in branch:
                    add_conditions(branch['conditions'],f'{path}/choose/{index}')
                if key=='repeat':
                    for guard in ('while','until'):
                        if guard in branch:add_conditions(branch[guard],f'{path}/repeat/{guard}')
            stack.extend(({'sequence':branch.get('sequence',[])},depth+1,
                          f'{path}/{key}/{index}' if key=='choose' else f'{path}/{key}')
                         for index,branch in reversed(list(enumerate(branches))))
        if len(targets)>64 or len(sources)>64:return None
    if len(steps)>64:return None
    if feedback is not None and (not feedback['inputs'] or not feedback['outputs']):feedback['incomplete']=True
    # These are literal configuration paths, not runtime order. Keep the
    # existing keyword ordering but compare generated ordinal segments numerically.
    def path_order(item):
        return tuple((0,int(segment)) if segment.isdecimal() else (1,segment) for segment in item[0].split('/'))
    # The existing 64-step bound must not displace configured service/event
    # steps and their target edges merely to show zero-target delay paths.
    remaining=64-len(steps)
    if len(delay_paths)>remaining:unresolved=True
    for path,row in sorted(delay_paths.items(),key=path_order)[:remaining]:
        steps[path]=[];step_operations[path]='delay'
        milliseconds=_configured_delay_ms(row['delay'],delay_duration)
        if milliseconds is not None:delay_milliseconds[path]=milliseconds
        if configured_aliases is True:alias_rows[path]=row
    # Service/event and previously supported literal delays retain priority.
    # No stock classifier/timeout parser call for a discarded conditional step.
    for path,(kind,row) in sorted(conditional_waits.items(),key=path_order)[:64-len(steps)]:
        try:qualified=wait_classifier(row)
        except (ValueError,TypeError,OverflowError,AttributeError):continue
        if type(qualified) is not str or qualified!=kind:continue
        steps[path]=[];step_operations[path]=kind
        if 'timeout' in row:
            value=row['timeout']
            milliseconds=_configured_delay_ms(value,delay_duration) if _configured_literal_duration(value) else None
            wait_timeouts[path]=({'configured_timeout_ms':milliseconds} if milliseconds is not None
                                 else {'configured_timeout_unresolved':True})
            # Stock Core3 _async_handle_timeout uses
            # _action.get(CONF_CONTINUE_ON_TIMEOUT, True). The admitted row
            # already guarantees an exact bool if present; omit policy with
            # no timeout. This is configured behavior, never a run outcome.
            wait_timeouts[path]['configured_timeout_policy']=(
                'default_continue' if 'continue_on_timeout' not in row
                else 'continue' if row['continue_on_timeout'] is True else 'abort')
        # Deliberately omit the alias; the conditional body is not admitted
        # as a disclosed list of exact readable target/trigger dependencies.
    # Extract only admitted steps retained within the same 64-step budget.
    # An invalid/absent optional alias never changes topology completeness.
    aliases={path:alias for path in steps if (alias:=_configured_step_alias(alias_rows.get(path))) is not None}
    return {**({'_feedback_facts':feedback} if feedback is not None else {}),
            **({'conditions':conditions} if conditions else {}),
            **({'trigger_comparisons':trigger_comparisons} if trigger_comparisons else {}),
            **({'conditions_incomplete':True} if incomplete_conditions else {}),
            **({'timer_targets':sorted(timers)} if timers else {}),'steps':[{'path':path,'targets':members,
                **({'configured_operation':step_operations[path]} if path in step_operations else {}),
                **({'configured_delay_ms':delay_milliseconds[path]} if path in delay_milliseconds else {}),
                **wait_timeouts.get(path,{}),
                **({'configured_alias':aliases[path]} if path in aliases else {})}
                for path,members in sorted(steps.items(),key=path_order)],
            'sources':[{'kind':kind,**({'entity':entity} if entity else {})}
                       for kind,entity in sorted(sources,key=lambda item:(item[0],item[1] or ''))],
            'targets':sorted(targets),'incomplete':unresolved}

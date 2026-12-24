"""Read-only inventory of literal topology. Configured links do not prove execution."""
import re
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

SENSOR=re.compile(r'(?:binary_sensor|sensor|input_boolean|input_number|input_select|timer)\.[a-z0-9_]{1,128}')
TARGET=re.compile(r'(?:light|switch|climate|media_player|fan|vacuum|scene|cover|humidifier|lock|script)\.[a-z0-9_]{1,128}')
TIMER=re.compile(r'timer\.[a-z0-9_]{1,128}')
CALL=re.compile(r'[a-z_]+\.[a-z_0-9]+')
VIRTUAL=frozenset({'time','time_pattern','sun','event','device','template','webhook','calendar','tag','zone','homeassistant'})


def literal_ids(value, pattern):
    values=[value] if type(value) is str else value
    if type(values) not in (list,tuple) or not values or len(values)>32:
        return None
    if any(type(entity) is not str or not pattern.fullmatch(entity) for entity in values):
        return None
    return tuple(sorted(set(values)))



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


def configured_topology(config, readable, scoped_timer=lambda _entity:False):
    """Do not evaluate templates, recurse through scripts, or expand indirect targets."""
    if type(config) is not dict:
        return None
    triggers=config.get('triggers',config.get('trigger'))
    actions=config.get('actions',config.get('action'))
    if type(triggers) not in (list,tuple) or len(triggers)>64 or type(actions) not in (list,tuple):
        return None
    sources=set();targets=set();steps={};timers=set();unresolved=False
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

    for row in triggers:
        if type(row) is not dict:return None
        kind=row.get('trigger',row.get('platform'))
        if type(kind) is not str:
            unresolved=True
            continue
        if kind in ('state','numeric_state'):
            ids=literal_ids(row.get('entity_id'),SENSOR)
            if not ids:unresolved=True
            for entity in ids or ():
                if readable(entity):sources.add((kind,entity))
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
            continue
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
            steps[path]=sorted(step)
        elif type(row.get('event')) is str and '{{' not in row['event']:
            steps[path]=[]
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
    return {**({'conditions':conditions} if conditions else {}),
            **({'conditions_incomplete':True} if incomplete_conditions else {}),
            **({'timer_targets':sorted(timers)} if timers else {}),'steps':[{'path':path,'targets':members} for path,members in sorted(steps.items())],
            'sources':[{'kind':kind,**({'entity':entity} if entity else {})}
                       for kind,entity in sorted(sources,key=lambda item:(item[0],item[1] or ''))],
            'targets':sorted(targets),'incomplete':unresolved}

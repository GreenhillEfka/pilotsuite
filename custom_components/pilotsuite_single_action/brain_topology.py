"""Read-only inventory of literal topology. Configured links do not prove execution."""
import re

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


def configured_topology(config, readable, scoped_timer=lambda _entity:False):
    """Do not evaluate templates, recurse through scripts, or expand indirect targets."""
    if type(config) is not dict:
        return None
    triggers=config.get('triggers',config.get('trigger'))
    actions=config.get('actions',config.get('action'))
    if type(triggers) not in (list,tuple) or len(triggers)>64 or type(actions) not in (list,tuple):
        return None
    sources=set();targets=set();steps={};timers=set();unresolved=False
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
            stack.extend(({'sequence':branch.get('sequence',[])},depth+1,
                          f'{path}/{key}/{index}' if key=='choose' else f'{path}/{key}')
                         for index,branch in reversed(list(enumerate(branches))))
        if len(targets)>64 or len(sources)>64:return None
    if len(steps)>64:return None
    return {**({'timer_targets':sorted(timers)} if timers else {}),'steps':[{'path':path,'targets':members} for path,members in sorted(steps.items())],
            'sources':[{'kind':kind,**({'entity':entity} if entity else {})}
                       for kind,entity in sorted(sources,key=lambda item:(item[0],item[1] or ''))],
            'targets':sorted(targets),'incomplete':unresolved}

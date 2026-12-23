"""Bound numeric actions. Native Core only; do not evaluate templates here."""
import re
from homeassistant.components import automation, input_number, timer, light
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_component import DATA_INSTANCES
from homeassistant.auth.permissions.const import POLICY_READ
from .lux_proof import declared_bound, grid
from .percent_proof import ROLE as PERCENT_ROLE, consumer_proof, grid as percent_grid

DIM = 'set_brightness'
MINUTES = 'set_minutes'
LUX = 'set_lux'
PERCENT = 'set_percent'


def whole(value):
    if isinstance(value,str) and re.fullmatch(r'[0-9]{1,6}(?:\.0+)?',value):
        value=float(value)
    if type(value) in (float,int) and 0<=value<=999999 and value==int(value):
        return int(value)
    return None


def brightness(state):
    if state.domain!='light' or state.state!='on':return None
    attrs=state.attributes
    if 'entity_id' in attrs:return None
    modes=attrs.get('supported_color_modes')
    level=attrs.get('brightness')
    if (isinstance(modes,(list,tuple,set,frozenset)) and modes and
            all(isinstance(m,str) for m in modes) and light.brightness_supported(set(modes))
            and type(level) is int and 0<=level<=255):return level
    return None


def limits(state):
    if state.domain!='input_number' or state.attributes.get('unit_of_measurement')!='min':return None
    lo,hi,step=[whole(state.attributes.get(k)) for k in ('min','max','step')]
    value=whole(state.state)
    if (None in (lo,hi,step,value) or not lo<=value<=hi or not 0<step<=hi-lo or (value-lo)%step):return None
    return [lo,hi,step]


def native_component(hass, domain):
    # Input Number and Timer both use Core's registered EntityComponent. They
    # do not publish their own DATA_INPUT_NUMBER/DATA_TIMER keys in Core.
    return hass.data.get(DATA_INSTANCES,{}).get(domain)


def minutes_source(hass, tag, anchor, helper):
    # Only the loaded, unambiguous three-trigger form. No discovery by name.
    reg=er.async_get(hass)
    def member(eid):
        row=reg.async_get(eid)
        state=hass.states.get(eid)
        if (row and not row.disabled and not row.hidden_by and row.unique_id and
                row.labels=={tag} and state and state.state not in ('unknown','unavailable')
                and not state.attributes.get('restored')):
            return [eid,row.id,row.platform,row.unique_id,row.area_id]
        return None
    source=hass.data.get(automation.DATA_COMPONENT)
    numbers=native_component(hass,input_number.DOMAIN)
    clocks=native_component(hass,timer.DOMAIN)
    if not source or not clocks or not numbers or not isinstance(numbers.get_entity(helper),input_number.InputNumber):return None
    rows=[row for row in reg.entities.values() if row.domain=='automation' and tag in row.labels]
    matches=[]
    for row in rows:
        obj=source.get_entity(row.entity_id)
        doc=getattr(obj,'raw_config',None)
        if not isinstance(doc,dict):return None
        if helper in str(doc):matches.append((row,doc))
    if len(matches)!=1:return None
    row,doc=matches[0]
    if (doc.get('id')!=row.unique_id or row.platform!='automation' or hass.states.get(row.entity_id) is None
            or hass.states.get(row.entity_id).state!='on' or set(doc)-{'id','alias','description','mode','variables','triggers','actions'}
            or doc.get('mode','single') not in ('single','restart')):return None
    try:
        away,pulse,done=doc['triggers']
        motion=pulse['entity_id'];clock=done['event_data']['entity_id']
        if (not motion.startswith('binary_sensor.') or motion==anchor or not clock.startswith('timer.')
                or not isinstance(clocks.get_entity(clock),timer.Timer) or not reg.async_get(clock) or reg.async_get(clock).platform!='timer'):return None
        ids=[t['id'] for t in (away,pulse,done)]
        if len(set(ids))!=3 or not all(isinstance(i,str) and i for i in ids):return None
        if (away!=dict(trigger='state',entity_id=anchor,to='off',id=ids[0]) or
                pulse!=dict(trigger='state',entity_id=motion,to='on',id=ids[1]) or
                done!=dict(trigger='event',event_type='timer.finished',event_data={'entity_id':clock},id=ids[2])):return None
        variables=doc['variables']
        if not isinstance(variables,dict) or len(variables)!=2:return None
        base,seconds=variables
        if not all(re.fullmatch('[a-zA-Z_][a-zA-Z0-9_]{0,62}',v) and v not in ('states','trigger','this','is_state') for v in variables):return None
        if variables[base]!="{{ states('"+helper+"') | int }}":return None
        pattern=r"\{\{ "+re.escape(base)+r" \* 60 \+ \([0-9]{1,4} if is_state\('"+re.escape(motion)+r"', 'on'\) else 0\) \}\}"
        if not re.fullmatch(pattern,variables[seconds]):return None
        start={'action':'timer.start','target':{'entity_id':clock},'data':{'duration':{'seconds':'{{ '+seconds+' }}'}}}
        def when(i):return [{'condition':'trigger','id':ids[i]}]
        stop=doc['actions'][0]['choose'][1]['sequence'][0]['stop']
        if not isinstance(stop,str) or doc['actions']!=[{'choose':[{'conditions':when(0),'sequence':[start]},{'conditions':when(2),'sequence':[{'stop':stop}]}]},{'if':when(1),'then':[start]}]:return None
        linked=[member(e) for e in (row.entity_id,motion,clock,helper)]
        if all(linked):return [doc,linked]
    except (AttributeError,TypeError,KeyError,ValueError,IndexError):return None
    return None


def allowed_source(hass,user,binding):
    return linked_rule(hass,user,binding) is not None


def linked_rule(hass,user,binding):
    """Use the same native, permission-checked proof for display and execution."""
    reg=er.async_get(hass)
    row=reg.async_get(binding.member_id)
    if not row or row.domain!='input_number':return None
    state=hass.states.get(binding.member_id)
    if state is not None and percent_limits(state):
        evidence=linked_percent_rule(hass,user,binding)
        return evidence['owner'] if evidence else None
    if state is not None and lux_limits(state):
        evidence=linked_lux_rule(hass,user,binding)
        return evidence[0] if evidence else None
    if len(row.labels)!=1:return None
    result=minutes_source(hass,next(iter(row.labels)),binding.zone_id,binding.member_id)
    if not result or not all(user.permissions.check_entity(link[0],POLICY_READ) for link in result[1]):return None
    rule=result[1][0][0]
    return rule if rule.startswith('automation.') else None


def linked_percent_rule(hass,user,binding):
    evidence=percent_source(hass,binding.zone_id,binding.member_id)
    return evidence if evidence and all(user.permissions.check_entity(entity,POLICY_READ)
                                         for entity in evidence['consumers']) else None

def linked_lux_rule(hass,user,binding):
    # Same loaded authority as linked_rule; return evidence only to the scoped projection.
    evidence=lux_source(hass,binding.zone_id,binding.member_id)
    return evidence if evidence and all(user.permissions.check_entity(entity,POLICY_READ)
                                         for entity in (evidence[0],evidence[1])) else None

def lux_limits(state):
    if state.domain!='input_number':return None
    found=grid(dict(state.attributes),state.state)
    return list(found[:3]) if found else None


def percent_limits(state):
    return percent_grid(state.attributes,state.state) if state.domain=='input_number' else None


def percent_source(hass, anchor, helper):
    from homeassistant.helpers import area_registry as ar, label_registry as lr
    registry=er.async_get(hass); areas=ar.async_get(hass); labels=lr.async_get(hass)
    a,row=registry.async_get(anchor),registry.async_get(helper)
    state=hass.states.get(helper)
    numbers=native_component(hass,input_number.DOMAIN)
    if (not a or not row or not state or not numbers or not isinstance(numbers.get_entity(helper),input_number.InputNumber)
            or a.domain!='binary_sensor' or 'habitus_zone' not in a.labels or not a.area_id
            or not row.area_id or row.area_id==a.area_id or row.platform!='input_number'
            or row.disabled or row.hidden_by or not row.unique_id or not percent_limits(state)
            or not {PERCENT_ROLE,'pilotsuite_control'}<=row.labels
            or not all(labels.async_get_label(key) for key in (PERCENT_ROLE,'pilotsuite_control'))):return None
    parent,room=areas.async_get_area(a.area_id),areas.async_get_area(row.area_id)
    if not parent or not room:return None
    tags={tag for tag in a.labels & parent.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    if len(tags)!=1 or not tags<=room.labels or not tags<=row.labels:return None
    anchors=[r for r in registry.entities.values() if 'habitus_zone' in r.labels]
    if any(r.id!=a.id and (tags&r.labels or r.area_id==room.id or (r.labels&room.labels)-{'habitus_zone'})
           for r in anchors):return None
    if sum(r.domain=='input_number' and r.area_id==room.id and PERCENT_ROLE in r.labels
           for r in registry.entities.values())!=1:return None
    sources=[]
    for domain in ('automation','script'):
        component=native_component(hass,domain)
        if not component:
            if domain in hass.config.components:return None
            continue
        for item in component.entities:
            entity=item.entity_id
            entry=registry.async_get(entity)
            actual=hass.states.get(entity)
            owns=bool(entry and domain=='automation' and entry.area_id==room.id and tags<=entry.labels
                      and not entry.hidden_by and not entry.disabled and actual and actual.state=='on')
            identity=entry.id if entry and not entry.hidden_by and entry.platform==domain else None
            sources.append((entity,identity,getattr(item,'unique_id',None),getattr(item,'raw_config',None),owns))
            if len(sources)>2048:return None
    evidence=consumer_proof(helper,sources)
    if evidence:
        evidence['scope']=[a.id,parent.id,row.id,room.id,sorted(room.labels),sorted(row.labels)]
    return evidence


def lux_source(hass, anchor, helper):
    """One direct existing rule within the explicit zone; no creation or evaluation."""
    from homeassistant.helpers import area_registry as ar, label_registry as lr
    erq=er.async_get(hass)
    a,row=erq.async_get(anchor),erq.async_get(helper)
    numbers=native_component(hass,input_number.DOMAIN)
    source=hass.data.get(automation.DATA_COMPONENT)
    if not a or not row or not source or not numbers or not isinstance(numbers.get_entity(helper),input_number.InputNumber):return None
    if row.platform!='input_number' or 'pilotsuite_control' not in row.labels or not a.area_id:return None
    area=ar.async_get(hass).async_get_area(a.area_id)
    labels=lr.async_get(hass)
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
    if len(tags)!=1 or not tags<=row.labels or not labels.async_get_label('pilotsuite_control'):return None
    tag=next(iter(tags))
    candidates={}
    for e in erq.entities.values():
        if e.domain!='sensor' or tag not in e.labels or e.disabled or e.hidden_by or not e.unique_id:continue
        state=hass.states.get(e.entity_id)
        if (state and state.attributes.get('device_class')=='illuminance' and state.attributes.get('unit_of_measurement')=='lx'
                and state.state not in ('unknown','unavailable') and not state.attributes.get('restored')):
            candidates[e.entity_id]=e.id
    matches=[]
    for e in erq.entities.values():
        if e.domain!='automation':continue
        item=source.get_entity(e.entity_id)
        doc=getattr(item,'raw_config',None)
        if not isinstance(doc,dict) or helper not in str(doc):continue
        state=hass.states.get(e.entity_id)
        if (tag not in e.labels or not state or state.state!='on' or e.disabled or e.hidden_by
                or e.platform!='automation' or not e.unique_id):return None
        proof=declared_bound(doc,config_key=e.unique_id,helper=helper,sensors=set(candidates))
        if not proof:return None
        matches.append((e.entity_id,proof[3],e.id,candidates[proof[3]],*proof))
    return matches[0] if len(matches)==1 else None


def command(hass,state,action,amount):
    if type(amount) is not int:return None
    if action==DIM and 1<=amount<=100 and hass.services.has_service('light','turn_on'):
        before=brightness(state)
        raw=(amount*255+50)//100
        if before is not None and before!=raw:return 'turn_on',{'brightness':raw}
    if action in (MINUTES,LUX,PERCENT) and hass.services.has_service('input_number','set_value'):
        bounds={MINUTES:limits,LUX:lux_limits,PERCENT:percent_limits}[action](state)
        if bounds and bounds[0]<=amount<=bounds[1] and (amount-bounds[0])%bounds[2]==0 and amount!=whole(state.state):
            return 'set_value',{'value':amount}
    return None

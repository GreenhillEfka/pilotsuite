"""Bound numeric actions. Native Core only; do not evaluate templates here."""
import re
from homeassistant.components import automation, input_number, timer, light
from homeassistant.helpers import entity_registry as er
from homeassistant.auth.permissions.const import POLICY_READ

DIM = 'set_brightness'
MINUTES = 'set_minutes'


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
    numbers=hass.data.get(input_number.DATA_INPUT_NUMBER)
    clocks=hass.data.get(timer.DATA_TIMER)
    if not source or not clocks or not numbers or not numbers.component.get_entity(helper):return None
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
                or not clocks.component.get_entity(clock) or not reg.async_get(clock) or reg.async_get(clock).platform!='timer'):return None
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
    if not row or row.domain!='input_number' or len(row.labels)!=1:return None
    result=minutes_source(hass,next(iter(row.labels)),binding.zone_id,binding.member_id)
    if not result or not all(user.permissions.check_entity(link[0],POLICY_READ) for link in result[1]):return None
    rule=result[1][0][0]
    return rule if rule.startswith('automation.') else None


def command(hass,state,action,amount):
    if type(amount) is not int:return None
    if action==DIM and 1<=amount<=100 and hass.services.has_service('light','turn_on'):
        before=brightness(state)
        raw=(amount*255+50)//100
        if before is not None and before!=raw:return 'turn_on',{'brightness':raw}
    if action==MINUTES and hass.services.has_service('input_number','set_value'):
        bounds=limits(state)
        if bounds and bounds[0]<=amount<=bounds[1] and (amount-bounds[0])%bounds[2]==0 and amount!=whole(state.state):
            return 'set_value',{'value':amount}
    return None

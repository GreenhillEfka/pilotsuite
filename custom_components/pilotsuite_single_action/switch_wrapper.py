"""Private live proof for direct, non-inverted Z-Wave light wrappers."""
from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
from homeassistant.components.light import const as light_const
from homeassistant.components.switch import const as switch_const
from homeassistant.components.switch_as_x.light import LightSwitch
from homeassistant.config_entries import ConfigEntryState
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er


# Older Core releases lack typed keys. Leave this optional wrapper capability
# unavailable there rather than preventing the entire companion from starting.
LIGHT_DATA=getattr(light_const,'DATA_COMPONENT',None)
SWITCH_DATA=getattr(switch_const,'DATA_COMPONENT',None)


def wrapper_proof(hass, row, tag, user=None):
    """Match effective config, loaded object and registry before forwarding to HA."""
    try:
        if row.domain!='light' or row.platform!='switch_as_x' or tag not in row.labels:
            return None
        entry=hass.config_entries.async_get_entry(row.config_entry_id)
        if (not entry or entry.domain!='switch_as_x' or entry.state is not ConfigEntryState.LOADED
                or row.unique_id!=entry.entry_id or entry.options.get('target_domain')!='light'
                or entry.options.get('invert',False) is not False):
            return None
        registry=er.async_get(hass)
        target=er.async_validate_entity_id(registry,entry.options['entity_id'])
        effective=row.options.get('switch_as_x',{})
        if effective.get('entity_id')!=target or effective.get('invert') is not False:
            return None
        backing=registry.async_get(target)
        if (not backing or backing.entity_id!=target or backing.domain!='switch'
                or backing.platform!='zwave_js' or not backing.unique_id or backing.disabled
                or backing.hidden_by not in (None,'integration') or backing.entity_category is not None
                or not backing.device_id or backing.device_id!=row.device_id or backing.id==row.id):
            return None
        wrappers=[r for r in registry.entities.values() if r.platform=='switch_as_x']
        if len(wrappers)>128:return None
        for other in wrappers:
            if other.id==row.id:continue
            alias=hass.config_entries.async_get_entry(other.config_entry_id)
            if not alias or alias.domain!='switch_as_x':return None
            if er.async_validate_entity_id(registry,alias.options['entity_id'])==target:return None
        dev=dr.async_get(hass).async_get(backing.device_id)
        if not dev or dev.disabled_by:return None
        room_id=row.area_id or dev.area_id
        if not room_id or room_id!=(backing.area_id or dev.area_id):return None
        room=ar.async_get(hass).async_get_area(room_id)
        if not room or tag not in room.labels:return None
        flags=backing.labels | dev.labels | room.labels
        if any('habitus_zone' in a.labels and (a.labels & flags)-{'habitus_zone',tag}
               for a in registry.entities.values()):return None
        if LIGHT_DATA is None or SWITCH_DATA is None:return None
        light=hass.data[LIGHT_DATA].get_entity(row.entity_id)
        switch=hass.data[SWITCH_DATA].get_entity(target)
        wrapper_state=hass.states.get(row.entity_id)
        state=hass.states.get(target)
        if (type(light) is not LightSwitch or light._switch_entity_id!=target or not switch
                or switch.unique_id!=backing.unique_id or not wrapper_state or not state
                or state.state not in ('on','off') or wrapper_state.state!=state.state
                or state.attributes.get('assumed_state') or state.attributes.get('restored')):
            return None
        if user is not None and not all(user.permissions.check_entity(target,p) for p in (POLICY_READ,POLICY_CONTROL)):
            return None
        return [entry.entry_id,target,backing.id,backing.unique_id,dev.id,room.id,sorted(room.labels)]
    except Exception:
        return None

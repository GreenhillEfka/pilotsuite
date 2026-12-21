"""Registry and ACL checks shared by the Core-neutral original editor."""
from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr

def native_automation_identity(hass,actor,anchor,entity):
    from .automation_yaml import RULE_ID
    reg=er.async_get(hass)
    a,entry=reg.async_get(anchor),reg.async_get(entity)
    presence,state=hass.states.get(anchor),hass.states.get(entity)
    area=ar.async_get(hass).async_get_area(a.area_id) if a and a.area_id else None
    if (not actor or not a or not entry or not area or not presence or not state
            or a.domain!='binary_sensor' or 'habitus_zone' not in a.labels or a.disabled or a.hidden_by
            or presence.attributes.get('device_class') not in ('presence','occupancy')
            or entry.domain!='automation' or entry.platform!='automation' or entry.disabled or entry.hidden_by
            or not isinstance(entry.unique_id,str) or not RULE_ID.fullmatch(entry.unique_id)
            or state.attributes.get('id')!=entry.unique_id or state.attributes.get('restored')
            or not actor.permissions.check_entity(anchor,POLICY_READ)
            or not all(actor.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))):
        return None
    labels=lr.async_get(hass)
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    foreign=set().union(*(row.labels for row in reg.entities.values()
        if row.entity_id!=anchor and 'habitus_zone' in row.labels))-{'habitus_zone'}
    if len(tags)!=1 or tags & foreign or not tags<=entry.labels or foreign & entry.labels:return None
    return (actor.id,a.id,area.id,entry.id,entry.unique_id)

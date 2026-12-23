"""Conservative group exclusion for the paired native scene action.

Hue v1 and v2 have materially different loaded light classes. Their ordinary
registry platform is identical, and group membership need not be a state
attribute. Never let a Hue room/zone qualify as a reversible individual light.
"""


def single_leaf(hass, entry, state):
    attrs=state.attributes
    if ('entity_id' in attrs or 'group' in attrs or attrs.get('is_hue_group') not in (None,False)
            or attrs.get('hue_type') in ('room','zone')):
        return False
    if entry.platform!='hue':
        return True
    try:
        from .parameters import native_component
        component=native_component(hass,'light')
        light=component.get_entity(entry.entity_id) if component else None
        if light is None or light.entity_id!=entry.entity_id:return False
        kind=(type(light).__module__,type(light).__qualname__)
        if kind==('homeassistant.components.hue.v1.light','HueLight'):
            return light.is_group is False and getattr(light,'group',None) is None
        if kind==('homeassistant.components.hue.v2.light','HueLight'):
            return getattr(light,'group',None) is None and not hasattr(light,'hue_group')
        return False
    except (ImportError,AttributeError,TypeError,RuntimeError):
        return False

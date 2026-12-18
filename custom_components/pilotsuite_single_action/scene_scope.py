"""Private scene admission for exact, static native Home Assistant scenes."""
from hashlib import sha256
import json

MAX_TARGETS=32
SCENE_LABEL='pilotsuite_zone_scene'


def scene_targets(configured, reported, resolve_leaf):
    """Match native config and state membership, and verify every direct leaf."""
    if not isinstance(configured,(tuple,list)) or not isinstance(reported,(tuple,list)):
        return None
    if not 1<=len(configured)<=MAX_TARGETS or len(reported)!=len(configured):
        return None
    if not all(isinstance(e,str) and e.startswith('light.') for e in (*configured,*reported)):
        return None
    if len(set(configured))!=len(configured) or sorted(configured)!=sorted(reported):
        return None
    targets=[]
    for entity in sorted(configured):
        leaf=resolve_leaf(entity)
        if not leaf:
            return None
        targets.append((entity,*leaf))
    if len({row[1] for row in targets})!=len(targets):
        return None
    return tuple(targets)


def native_scene(hass, anchor, entity, user=None):
    """Return exact binding, scene state and leaf entities; never discover or call a scene.

    `entity` is an explicit, reviewed native choice. The native role label and
    binding are not a grant. Native executor still needs the ordinary actor
    grant plus independent read/control checks and must recheck inside its fence.
    """
    from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
    from homeassistant.components.homeassistant.scene import entities_in_scene
    from homeassistant.helpers import area_registry as ar, device_registry as dr
    from homeassistant.helpers import entity_registry as er, label_registry as lr
    from . import Binding
    from .native import CONTROL_LABEL, current

    def permitted(e,access=POLICY_READ):
        return user is None or all(user.permissions.check_entity(e,p) for p in (POLICY_READ,access))

    if not permitted(anchor) or not permitted(entity,POLICY_CONTROL):
        return None
    registry=er.async_get(hass)
    labels=lr.async_get(hass)
    a,e=registry.async_get(anchor),registry.async_get(entity)
    if (not a or a.entity_id!=anchor or a.domain!='binary_sensor' or a.disabled or a.hidden_by
            or not a.unique_id or 'habitus_zone' not in a.labels or not e or e.entity_id!=entity
            or e.domain!='scene' or e.platform!='homeassistant' or e.disabled or e.hidden_by
            or not e.unique_id or e.entity_category is not None or e.device_id is not None
            or not {SCENE_LABEL,CONTROL_LABEL}<=e.labels
            or not all(labels.async_get_label(k) for k in ('habitus_zone',SCENE_LABEL,CONTROL_LABEL))):
        return None
    ast,state=hass.states.get(anchor),hass.states.get(entity)
    if (not ast or not state or ast.state not in ('on','off')
            or ast.attributes.get('device_class') not in ('occupancy','presence')
            or state.state=='unavailable' or any(s.attributes.get('assumed_state') or s.attributes.get('restored') for s in (ast,state))
            or not hass.services.has_service('scene','turn_on')):
        return None
    device=dr.async_get(hass).async_get(a.device_id) if a.device_id else None
    if a.device_id and (not device or device.disabled_by):
        return None
    area=ar.async_get(hass).async_get_area(a.area_id or getattr(device,'area_id',None))
    if not area or e.area_id not in (None,area.id):
        return None
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    if len(tags)!=1:
        return None
    tag,=tags
    anchors=[r for r in registry.entities.values() if 'habitus_zone' in r.labels]
    if (tag not in e.labels or 'habitus_zone' in e.labels
            or any(r.id!=a.id and tag in r.labels for r in anchors)
            or any((r.labels & e.labels)-{'habitus_zone',tag} for r in anchors)):
        return None

    def leaf(member):
        if not permitted(member,POLICY_CONTROL):
            return None
        row=registry.async_get(member)
        if not row or row.platform=='group':
            return None
        result=current(hass,anchor,member)
        return (result[0].registry_id,result[0].revision) if result else None

    members=scene_targets(entities_in_scene(hass,entity),state.attributes.get('entity_id'),leaf)
    if not members:
        return None
    evidence=[area.id,sorted(area.labels),tag,SCENE_LABEL,
              [[r.id,r.entity_id,r.unique_id,r.platform,r.device_id,r.area_id,sorted(r.labels)] for r in (a,e)],
              members]
    revision=sha256(json.dumps(evidence,separators=(',',':')).encode()).hexdigest()
    return Binding(anchor,e.id,revision,entity),state,tuple(row[0] for row in members)

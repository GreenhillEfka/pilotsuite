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


def native_scene(hass, anchor, entity, user=None, *, _departure=None):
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
    anchors=(_departure['anchors'] if _departure is not None else
             [r for r in registry.entities.values() if 'habitus_zone' in r.labels])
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
        result=(current(hass,anchor,member,_anchor_index=_departure['index']) if _departure is not None
                else current(hass,anchor,member))
        if _departure is not None and result:_departure['samples'][member]=(row,result[1])
        return (result[0].registry_id,result[0].revision) if result else None

    members=scene_targets(entities_in_scene(hass,entity),state.attributes.get('entity_id'),leaf)
    if not members:
        return None
    evidence=[area.id,sorted(area.labels),tag,SCENE_LABEL,
              [[r.id,r.entity_id,r.unique_id,r.platform,r.device_id,r.area_id,sorted(r.labels)] for r in (a,e)],
              members]
    revision=sha256(json.dumps(evidence,separators=(',',':')).encode()).hexdigest()
    return Binding(anchor,e.id,revision,entity),state,tuple(row[0] for row in members)


def mixed_scene_dry(hass, anchor, entity, user, *, _departure=None):
    """Independent static light/switch comparison; never an execution Binding."""
    from homeassistant.auth.permissions.const import POLICY_READ
    from homeassistant.components.homeassistant.scene import DATA_PLATFORM, HomeAssistantScene
    from homeassistant.helpers import area_registry as ar, device_registry as dr
    from homeassistant.helpers import entity_registry as er, label_registry as lr
    from .parameters import native_component
    from .zone_scene_snapshot import compare_loaded_light_scene

    if not user or not user.permissions.check_entity(anchor,POLICY_READ) or not user.permissions.check_entity(entity,POLICY_READ):
        return None
    registry,labels=er.async_get(hass),lr.async_get(hass)
    a,e=registry.async_get(anchor),registry.async_get(entity)
    if (not a or a.domain!='binary_sensor' or 'habitus_zone' not in a.labels or not e
            or e.domain!='scene' or e.platform!='homeassistant' or e.device_id is not None
            or SCENE_LABEL not in e.labels or not all(labels.async_get_label(k) for k in ('habitus_zone',SCENE_LABEL))):
        return None
    devices=dr.async_get(hass)
    def device(row):return devices.async_get(row.device_id) if row.device_id else None
    def valid(row):
        return row and row.id and row.unique_id and not row.disabled and not row.hidden_by and row.entity_category is None and (
            not row.device_id or (device(row) is not None and not device(row).disabled_by))
    def identity(row):
        return [row.id,row.entity_id,row.platform,row.unique_id,row.device_id,row.area_id,sorted(row.labels),
                getattr(device(row),'area_id',None),sorted(getattr(device(row),'labels',()))]
    if not valid(a) or not valid(e) or a.entity_id!=anchor or e.entity_id!=entity:return None
    area=ar.async_get(hass).async_get_area(a.area_id or getattr(device(a),'area_id',None))
    if not area:return None
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    if len(tags)!=1:return None
    tag,=tags
    anchors=(_departure['anchors'] if _departure is not None else
             [r for r in registry.entities.values() if 'habitus_zone' in r.labels])
    if any(r.id!=a.id and tag in r.labels for r in anchors):return None
    foreign=set().union(*(r.labels for r in anchors if r.id!=a.id))-{'habitus_zone',tag}
    def direct(row):
        return (tag in row.labels and not (row.labels|set(getattr(device(row),'labels',()))) & (foreign|{'habitus_zone'})
                and (row.area_id or getattr(device(row),'area_id',None)) in (None,area.id))
    if not direct(e):return None
    ast,state=hass.states.get(anchor),hass.states.get(entity)
    if (not ast or ast.state not in ('on','off') or ast.attributes.get('device_class') not in ('occupancy','presence')
            or not state or state.state=='unavailable' or any(s.attributes.get('restored') or s.attributes.get('assumed_state') for s in (ast,state))):
        return None
    platform=hass.data.get(DATA_PLATFORM);obj=platform.entities.get(entity) if platform else None
    if type(obj) is not HomeAssistantScene or obj.from_service or obj.unique_id!=e.unique_id or state.attributes.get('id')!=e.unique_id:return None
    saved=obj.scene_config.states;reported=state.attributes.get('entity_id')
    if not isinstance(saved,dict) or not isinstance(reported,(list,tuple)) or not 1<=len(saved)<=MAX_TARGETS:
        return None
    if (not all(isinstance(k,str) for k in reported) or len(reported)!=len(saved) or set(reported)!=set(saved)
            or not all(k.startswith(('light.','switch.')) for k in saved) or not any(k.startswith('switch.') for k in saved)
            or not any(k.startswith('light.') for k in saved)):
        return None
    proof=[area.id,sorted(area.labels),tag,identity(a),identity(e)]
    live={};rows=[];ids={a.id,e.id}
    for key in sorted(saved):
        row=registry.async_get(key)
        if (not valid(row) or row.entity_id!=key or row.id in ids or row.platform in ('group','template','switch_as_x')
                or not direct(row) or not user.permissions.check_entity(key,POLICY_READ)):
            return None
        ids.add(row.id)
        component=native_component(hass,row.domain);leaf=component.get_entity(key) if component else None
        sample=hass.states.get(key);target=saved[key]
        if (not leaf or leaf.unique_id!=row.unique_id or hasattr(leaf,'hue_group') or not sample
                or 'entity_id' in sample.attributes or sample.attributes.get('is_hue_group') is True
                or target.entity_id!=key or target.state not in ('on','off')
                or 'entity_id' in target.attributes or target.attributes.get('is_hue_group') is True):
            return None
        proof.append([identity(row),target.state,dict(target.attributes)])
        live[key]=sample
        if _departure is not None:_departure['samples'][key]=(row,sample)
        if row.domain=='switch':
            value=sample.state if sample.state in ('on','off') and not sample.attributes.get('restored') and not sample.attributes.get('assumed_state') else None
            rows.append({'entity':key,'name':sample.name[:160],'status':'unknown' if value is None else 'unchanged' if value==target.state else 'changed',
                         'current':{'state':value} if value is not None else None,'target':{'state':target.state}})
    lights={k:saved[k] for k in saved if k.startswith('light.')}
    if lights:
        changes=compare_loaded_light_scene(lights,live,lights)
        if not changes:return None
        rows.extend({'entity':r.entity,'name':live[r.entity].name[:160],'status':r.status,'current':r.current,'target':r.target} for r in changes)
    try:
        encoded=json.dumps(proof,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
    except (ValueError,TypeError,OverflowError):
        return None
    if len(encoded)>65536:return None
    return {'entity':entity,'name':state.name[:160],'revision':sha256(encoded).hexdigest(),
            'targets':len(saved),'dry_only':True}, sorted(rows,key=lambda row:row['entity'])

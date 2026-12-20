"""Core-owned direct memberships only. No app RPCs, credentials or grants inferred from labels."""
from contextlib import asynccontextmanager
import asyncio
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
from secrets import token_urlsafe
from time import monotonic
import probatio as vol
from homeassistant.core import Context, SupportsResponse
from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
from inspect import signature
from homeassistant.components import websocket_api as ws, frontend
from homeassistant.components.vacuum.const import VacuumEntityFeature
from homeassistant.components.http import StaticPathConfig
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr, device_registry as dr
from . import Binding, DOMAIN
from .executor import Executor
from .dashboard_thresholds import boolean_grid, bounded_grid, reference_kind, requested_value
from .light_closure import LightNode, verify_light_closure
from .habitus_views import dashboard_zone_actions, existing_numeric_settings, existing_scene_calls, existing_zone_end, structured_dashboard, subrooms, zone_summary_refs
from .scene_scope import SCENE_LABEL, native_scene
from .switch_wrapper import wrapper_proof

PANEL = 'pilotsuite-zone'
DOMAINS = ('light','switch','media_player','fan','input_number','input_boolean')
CONTROL_LABEL = 'pilotsuite_control'
VACUUM_ACTIONS = {'start':VacuumEntityFeature.START,'pause':VacuumEntityFeature.PAUSE,
                  'return_to_base':VacuumEntityFeature.RETURN_HOME}
from .parameters import (DIM, MINUTES, LUX, PERCENT, brightness, limits, linked_rule,
                         lux_limits, lux_source, minutes_source, percent_limits, percent_source, whole, command)


def current(hass, anchor, entity, *, _shallow=False, _stock_climate=False, _stock_vacuum=False, _inventory=False):
    climate = _stock_climate and entity.startswith('climate.')
    vacuum = _stock_vacuum and entity.startswith('vacuum.')
    stock = climate or vacuum
    registry = er.async_get(hass)
    a, e = registry.async_get(anchor), registry.async_get(entity)
    if (not a or not e or a.entity_id != anchor or e.entity_id != entity or a.disabled or e.disabled
            or a.domain != 'binary_sensor' or 'habitus_zone' not in a.labels or not a.unique_id
            or not e.unique_id or (e.domain not in DOMAINS and not stock) or e.entity_category is not None
            or e.platform=='template' or e.hidden_by):
        return None
    astate, state = hass.states.get(anchor), hass.states.get(entity)
    # A directly assigned, unavailable device still belongs in its zone inventory.
    # This exception admits only ordinary light/outlet rows, never an action proof.
    unavailable = (_inventory and state is not None and state.state=='unavailable'
                   and e.domain in ('light','switch') and e.platform not in ('group','switch_as_x'))
    if (not astate or astate.state not in ('on','off') or
            astate.attributes.get('device_class') not in ('presence','occupancy') or not state
            or (not stock and not unavailable and e.domain!='input_number' and state.state not in ('on','off','playing','paused','idle'))
            or state.attributes.get('assumed_state') or state.attributes.get('restored')):
        return None
    if astate.attributes.get('restored') or astate.attributes.get('assumed_state') or a.hidden_by:
        return None
    if e.domain=='media_player' and state.attributes.get('group_members') not in (None,[],[entity]):
        return None
    if climate and state.state not in ('off','heat','cool','heat_cool','auto','dry','fan_only'):
        return None
    if vacuum and state.state not in ('docked','idle','cleaning','paused','returning','error'):return None
    if not stock and not unavailable and e.domain not in ('input_number','media_player') and state.state not in ('on','off'):
        return None
    if e.domain=='switch' and state.attributes.get('device_class')!='outlet':
        return None
    devices = dr.async_get(hass)
    def device(row):return devices.async_get(row.device_id) if row.device_id else None
    for row in (a,e):
        if row.device_id and (not device(row) or device(row).disabled_by):return None
    area = ar.async_get(hass).async_get_area(a.area_id or getattr(device(a),'area_id',None))
    if not area or not lr.async_get(hass).async_get_label('habitus_zone'):return None
    labels = lr.async_get(hass)
    tags = {t for t in a.labels & area.labels if t!='habitus_zone' and labels.async_get_label(t)}
    if len(tags)!=1:return None
    tag, = tags
    anchors = [x for x in registry.entities.values() if 'habitus_zone' in x.labels]
    target_labels = e.labels | set(getattr(device(e),'labels',()))
    if ('habitus_zone' in target_labels or tag not in target_labels or any(x.id!=a.id and tag in x.labels for x in anchors)
            or any((x.labels & target_labels)-{'habitus_zone',tag} for x in anchors)):
        return None
    if e.domain == 'input_boolean' and (e.platform != 'input_boolean' or tag not in e.labels
            or CONTROL_LABEL not in e.labels or not labels.async_get_label(CONTROL_LABEL)):
        return None
    if e.platform=='switch_as_x':
        wrapper=wrapper_proof(hass,e,tag)
        if wrapper is None:return None
        proofs=[wrapper]
    elif e.platform == 'group':
        if e.domain != 'light' or tag not in e.labels:
            return None
        proofs = []
        if not _shallow:
            closure = group_targets(hass,anchor,entity)
            if not closure:
                return None
            proofs.append(closure.revision)
    elif 'entity_id' in state.attributes:
        return None
    else:
        proofs = []
    if unavailable:
        return None,state
    features = state.attributes.get('supported_features',0)
    if not isinstance(features,int) or isinstance(features,bool) or features<0:return None
    features=int(features)
    data = [tag,area.id,sorted(area.labels),features,state.attributes.get('device_class'),state.name,astate.name]
    if e.domain=='input_number':
        bounds=limits(state) or lux_limits(state) or percent_limits(state)
        if e.platform!='input_number' or not bounds:return None
        proof=(minutes_source(hass,tag,anchor,entity) if limits(state) else
               lux_source(hass,anchor,entity) if lux_limits(state) else percent_source(hass,anchor,entity))
        if not proof:return None
        data.extend([proof,bounds])
    for row in (a,e):
        data.append([row.id,row.entity_id,row.platform,row.unique_id,row.device_id,row.area_id,sorted(row.labels),
                     getattr(device(row),'area_id',None), sorted(getattr(device(row),'labels',()))])
    data.append(proofs)
    revision = sha256(json.dumps(data,separators=(',',':')).encode()).hexdigest()
    return Binding(anchor,e.id,revision,entity),state


def group_targets(hass, anchor, entity, user=None):
    """Use exactly the existing zone tag and native group membership, never names."""
    registry = er.async_get(hass)
    a = registry.async_get(anchor)
    if not a:
        return None
    devices = dr.async_get(hass)
    device = devices.async_get(a.device_id) if a.device_id else None
    area = ar.async_get(hass).async_get_area(a.area_id or getattr(device,'area_id',None))
    labels = lr.async_get(hass)
    tags = frozenset(t for t in (a.labels & area.labels) if t != 'habitus_zone' and labels.async_get_label(t)) if area else frozenset()
    if len(tags) != 1:
        return None

    def resolve(member):
        if user is not None and not user.permissions.check_entity(member,POLICY_READ):
            return None
        row = registry.async_get(member)
        if not row or row.domain != 'light' or not tags <= row.labels:
            return None
        if row.platform=='switch_as_x' and wrapper_proof(hass,row,next(iter(tags)),user) is None:
            return None
        result = current(hass,anchor,member,_shallow=True)
        if not result:
            return None
        proof,state = result
        group = row.platform == 'group'
        members = state.attributes.get('entity_id') if group else ()
        if not isinstance(members,(list,tuple)):
            return None
        return LightNode(member,row.id,proof.revision,'group' if group else 'light',tags,state.state,tuple(members),row.device_id)

    return verify_light_closure(entity,tags,resolve,lambda _: True,
        lambda node: user is None or user.permissions.check_entity(node.entity_id,POLICY_CONTROL))


END_LABEL = 'pilotsuite_zone_end'


def shutdown(hass, anchor, *, review_user=None):
    """Native reviewed role; generic zone/control labels are not a shutdown role."""
    registry=er.async_get(hass)
    labels=lr.async_get(hass)
    a=registry.async_get(anchor)
    if (not a or a.entity_id!=anchor or a.domain!='binary_sensor' or a.disabled
            or a.hidden_by or not a.unique_id or 'habitus_zone' not in a.labels
            or not labels.async_get_label('habitus_zone')):
        return None
    ast=hass.states.get(anchor)
    if (not ast or ast.state not in ('on','off')
            or ast.attributes.get('device_class') not in ('occupancy','presence')
            or ast.attributes.get('restored') or ast.attributes.get('assumed_state')):
        return None
    devices=dr.async_get(hass)
    dev=devices.async_get(a.device_id) if a.device_id else None
    if a.device_id and (not dev or dev.disabled_by):return None
    area=ar.async_get(hass).async_get_area(a.area_id or getattr(dev,'area_id',None))
    if not area:return None
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    if len(tags)!=1:return None
    tag,=tags
    anchors=[r for r in registry.entities.values() if 'habitus_zone' in r.labels]
    if any(r.id!=a.id and tag in r.labels for r in anchors):return None
    if review_user is not None:
        candidates=[r for r in registry.entities.values()
                    if r.domain=='script' and r.platform=='script' and tag in r.labels
                    and bool({CONTROL_LABEL,'habitus_bedienung'} & r.labels) and not r.disabled and not r.hidden_by
                    and review_user.permissions.check_entity(r.entity_id,POLICY_READ)]
        if len(candidates)>32:return []
        return [{'entity':r.entity_id,'name':state.name,'role':END_LABEL in r.labels}
                for r in candidates if (state:=hass.states.get(r.entity_id))]
    if not all(labels.async_get_label(k) for k in (END_LABEL,CONTROL_LABEL)):return None
    candidates=[r for r in registry.entities.values()
                if r.domain=='script' and tag in r.labels and END_LABEL in r.labels]
    # Check ambiguity before access/availability filters; a hidden duplicate is still a conflict.
    if len(candidates)!=1:return None
    e,=candidates
    if (e.platform!='script' or e.disabled or e.hidden_by or e.entity_category is not None
            or e.device_id is not None or not e.unique_id or CONTROL_LABEL not in e.labels
            or 'habitus_zone' in e.labels or e.area_id not in (None,area.id)
            or any((r.labels & e.labels)-{'habitus_zone',tag} for r in anchors)):
        return None
    st=hass.states.get(e.entity_id)
    service=e.entity_id.partition('.')[2]
    # Reserved generic script services cannot ever be selected as a native entity action.
    if (not service or service in ('turn_on','turn_off','toggle','reload')
            or not st or st.state!='off' or st.attributes.get('restored')
            or st.attributes.get('assumed_state') or not hass.services.has_service('script',service)):
        return None
    evidence=[area.id,sorted(area.labels),tag,END_LABEL,[
        [r.id,r.entity_id,r.unique_id,r.platform,r.device_id,r.area_id,sorted(r.labels)] for r in (a,e)]]
    revision=sha256(json.dumps(evidence,separators=(',',':')).encode()).hexdigest()
    return Binding(anchor,e.id,revision,e.entity_id),st


def dashboard_end_scope(hass,registry,user,anchor,entity):
    """Reuse the existing dashboard action, without a second authorization ledger."""
    a,e=registry.async_get(anchor),registry.async_get(entity)
    if (not a or a.entity_id!=anchor or a.domain!='binary_sensor' or a.disabled or a.hidden_by
            or not a.unique_id or 'habitus_zone' not in a.labels or not a.area_id
            or not e or e.entity_id!=entity or e.domain!='script' or e.platform!='script'
            or e.disabled or e.hidden_by or not e.unique_id or e.entity_category is not None
            or e.device_id is not None or not {'habitus_bedienung',}<=e.labels
            or not user.permissions.check_entity(anchor,POLICY_READ)
            or not all(user.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))):
        return None
    labels=lr.async_get(hass)
    area=ar.async_get(hass).async_get_area(a.area_id)
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
    if len(tags)!=1 or not labels.async_get_label('habitus_bedienung'):return None
    tag,=tags
    anchors=[r for r in registry.entities.values() if 'habitus_zone' in r.labels]
    if (tag not in e.labels or e.area_id not in (None,area.id) or 'habitus_zone' in e.labels
            or any(r.id!=a.id and tag in r.labels for r in anchors)
            or any((r.labels & e.labels)-{'habitus_zone',tag} for r in anchors)):
        return None
    state=hass.states.get(entity)
    slug=entity.partition('.')[2]
    if (not state or state.state!='off' or state.attributes.get('assumed_state')
            or state.attributes.get('restored') or not slug or slug in ('turn_on','turn_off','toggle','reload')
            or not hass.services.has_service('script',slug)):
        return None
    evidence=[anchor,a.id,a.unique_id,area.id,tag,entity,e.id,e.unique_id,sorted(e.labels)]
    return tag,sha256(json.dumps(evidence,separators=(',',':')).encode()).hexdigest(),state


def capable(hass, state, action):
    domain = state.entity_id.split('.')[0]
    feature = {'media_player':(128,256),'fan':(32,16)}.get(domain)
    return (domain!='input_number' and action in ('turn_on','turn_off') and hass.services.has_service(domain,action)
            and (not feature or bool(state.attributes.get('supported_features',0) & feature[action=='turn_off'])))


def workspace_readings(hass, registry, user, anchor, only=None, *, references_only=False):
    a=registry.async_get(anchor)
    if not a or not a.area_id:return []
    area=ar.async_get(hass).async_get_area(a.area_id)
    labels=lr.async_get(hass)
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
    if len(tags)!=1:return []
    tag,=tags
    if any(row.entity_id!=anchor and 'habitus_zone' in row.labels and tag in row.labels
           for row in registry.entities.values()):return []
    units={'temperature':{'°C','°F'},'humidity':{'%'},'illuminance':{'lx','lux'},'coverage':{'%'}}
    readings={kind:[] for kind in units}
    for row in registry.entities.values():
        if (row.domain!='sensor' or row.disabled or row.hidden_by or tag not in row.labels
                or only is not None and row.entity_id not in only
                or not user.permissions.check_entity(row.entity_id,POLICY_READ)):continue
        state=hass.states.get(row.entity_id)
        if not state or not references_only and (state.attributes.get('assumed_state') or state.attributes.get('restored')):continue
        kind=state.attributes.get('device_class');unit=state.attributes.get('unit_of_measurement')
        if unit=='%' and kind in (None,'') and ('pilotsuite_light_coverage' in row.labels
                or row.entity_id.endswith('_raumausleuchtung')):
            kind='coverage'
        if kind not in units or not isinstance(unit,str) or unit not in units[kind]:continue
        if references_only:
            if kind in ('temperature','humidity'):
                readings[kind].append({'entity':row.entity_id,'kind':kind,'unit':unit})
            continue
        try:
            value=float(state.state)
        except (ValueError,TypeError,OverflowError):continue
        if not isfinite(value) or kind=='coverage' and not 0<=value<=100:continue
        readings[kind].append({'entity':row.entity_id,'kind':kind,'value':value,'unit':unit,'name':state.name})
    # Do not silently choose one reference sensor when several qualify.
    return [values[0] for values in readings.values() if len(values)==1]


def workspace_sensors(hass, registry, user, anchor, *, exclusive=False):
    """All readable, explicitly assigned zone sensors, without raw attributes."""
    a=registry.async_get(anchor)
    area=ar.async_get(hass).async_get_area(a.area_id) if a and a.area_id else None
    labels=lr.async_get(hass)
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
    if len(tags)!=1:return {'items':[],'truncated':False}
    tag,=tags
    if any(row.entity_id!=anchor and 'habitus_zone' in row.labels and tag in row.labels
           for row in registry.entities.values()):return {'items':[],'truncated':False}
    foreign=set().union(*(row.labels for row in registry.entities.values()
                         if row.entity_id!=anchor and 'habitus_zone' in row.labels))-{'habitus_zone'} if exclusive else set()
    items=[]
    for row in registry.entities.values():
        if (bool(foreign & row.labels) or row.entity_id==anchor or row.domain not in ('sensor','binary_sensor') or row.disabled or row.hidden_by
                or tag not in row.labels or not user.permissions.check_entity(row.entity_id,POLICY_READ)):
            continue
        state=hass.states.get(row.entity_id)
        attrs=state.attributes if state else {}
        value=state.state if state and not attrs.get('assumed_state') and not attrs.get('restored') else 'unknown'
        unit=attrs.get('unit_of_measurement')
        name=state.name if state else row.entity_id
        items.append({'entity':row.entity_id,'name':name[:120],'state':value[:96] if isinstance(value,str) else 'unknown',
                      'unit':unit[:16] if isinstance(unit,str) else None})
        if len(items)>512:return {'items':[],'truncated':True}
    return {'items':sorted(items,key=lambda item:item['name'].casefold()),'truncated':False}


async def existing_subrooms(hass,registry,anchor,listing,user, *, settings=False):
    """Use the existing local dashboard; never copy or execute its card actions."""
    from homeassistant.components.lovelace.const import LOVELACE_DATA
    dashboard_path='habitus-zonen'
    data=hass.data.get(LOVELACE_DATA)
    dashboard=data.dashboards.get(dashboard_path) if data else None
    a=registry.async_get(anchor)
    area=ar.async_get(hass).async_get_area(a.area_id) if a and a.area_id else None
    if not dashboard or not area:return [],None,[],()
    labels=lr.async_get(hass)
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    if len(tags)!=1:return [],None,[],()
    config=await structured_dashboard(dashboard,user)
    if config is None:return [],None,[],()
    entities={row['entity'] for key in ('members','thermostats','vacuums','scenes') for row in listing.get(key,[])}
    entities.update(row['entity'] for row in listing.get('sensors',{}).get('items',[]))
    path=next(iter(tags))
    scenes=[]
    for view,entity in existing_scene_calls(config,dashboard_path,path,actor=user.id):
        scoped=dashboard_scene(hass,registry,user,anchor,view,entity)
        if scoped:scenes.append(scoped)
    entities.update(row['entity'] for row in scenes)
    return ([{'path':room['path'],'name':room['name'],
             'entities':sorted(entities.intersection(room['references']))}
            for room in subrooms(config,dashboard_path,path)],zone_summary_refs(config,path),scenes,
        existing_numeric_settings(config,path,user.id,include_switches=True) if settings else ())


def dashboard_scene(hass,registry,user,anchor,view,entity):
    """Existing user-operated scene, scoped by actual native zone/area and HA rights."""
    a,row=registry.async_get(anchor),registry.async_get(entity)
    state=hass.states.get(entity)
    if (not a or not row or row.entity_id!=entity or row.domain!='scene' or row.disabled or row.hidden_by
            or not state or state.state=='unavailable' or not row.unique_id
            or not user.permissions.check_entity(anchor,POLICY_READ)
            or not all(user.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))):return None
    area_reg=ar.async_get(hass)
    zone=area_reg.async_get_area(a.area_id) if a.area_id else None
    dev=dr.async_get(hass).async_get(row.device_id) if row.device_id else None
    location=area_reg.async_get_area(row.area_id or getattr(dev,'area_id',None))
    tags=(a.labels & zone.labels)-{'habitus_zone'} if zone else set()
    if len(tags)!=1 or not location:return None
    tag=next(iter(tags))
    zone_tags=set().union(*(entry.labels-{'habitus_zone'} for entry in registry.entities.values()
                           if entry.domain=='binary_sensor' and 'habitus_zone' in entry.labels))
    if (tag not in location.labels or zone_tags.intersection(location.labels|row.labels)-{tag}):return None
    evidence=[anchor,a.id,zone.id,view,entity,row.id,row.unique_id,row.platform,location.id,sorted(location.labels)]
    revision=sha256(json.dumps(evidence,separators=(',',':')).encode()).hexdigest()
    return {'entity':entity,'name':state.name,'revision':revision,'from_dashboard':True,'view':view}


def workspace_listing(hass, registry, user, anchor):
    def readable(entity):
        return user.permissions.check_entity(entity,POLICY_READ)
    anchors={}
    for row in registry.entities.values():
        if (row.domain!='binary_sensor' or 'habitus_zone' not in row.labels or row.disabled
                or row.hidden_by or not readable(row.entity_id)):
            continue
        state=hass.states.get(row.entity_id)
        caps=state.attributes if state else {}
        if (caps.get('device_class') or getattr(row,'device_class',None)
                or getattr(row,'original_device_class',None)) not in ('occupancy','presence'):
            continue
        value=state.state if state and state.state in ('on','off') and not (
            caps.get('restored') or caps.get('assumed_state')) else 'unknown'
        anchors[row.entity_id]={'name':state.name if state else row.entity_id,'state':value}
    if len(anchors)>128 or (anchor is not None and anchor not in anchors):
        return None
    if anchor is None:
        # Overview state is offered only for one explicit zone label and a
        # matching HA area, not from names, switch state or group guesses.
        areas=ar.async_get(hass);devices=dr.async_get(hass);labels=lr.async_get(hass)
        tag_owners={}
        for row in registry.entities.values():
            if row.domain!='binary_sensor' or 'habitus_zone' not in row.labels:
                continue
            area=areas.async_get_area(row.area_id) if row.area_id else None
            if area:
                for tag in (row.labels & area.labels)-{'habitus_zone'}:
                    if labels.async_get_label(tag):
                        tag_owners.setdefault(tag,[]).append(row.entity_id)
        speakers={};windows={}
        for row in registry.entities.values():
            if row.domain not in ('media_player','binary_sensor') or row.disabled or row.hidden_by or not readable(row.entity_id):
                continue
            if row.domain=='media_player':
                if row.platform!='sonos':continue
                inventory=speakers
            else:
                state=hass.states.get(row.entity_id)
                attrs=state.attributes if state else {}
                if (row.platform in ('group','template') or 'entity_id' in attrs
                        or (attrs.get('device_class') or getattr(row,'device_class',None)
                            or getattr(row,'original_device_class',None))!='window'):continue
                inventory=windows
            dev=devices.async_get(row.device_id) if row.device_id else None
            area_id=row.area_id or getattr(dev,'area_id',None)
            area=areas.async_get_area(area_id) if area_id else None
            tags=(row.labels | area.labels) & tag_owners.keys() if area else set()
            if len(tags)!=1:
                continue
            tag=next(iter(tags))
            owners=tag_owners[tag]
            if tag in row.labels and tag in area.labels and len(owners)==1 and owners[0] in anchors:
                inventory.setdefault(owners[0],[]).append(row.entity_id)
        zones=[{'anchor':key,**state,'players':sorted(speakers.get(key,()))[:16],
                'windows':sorted(windows.get(key,()))[:32]} for key,state in anchors.items()]
        return {'zones':sorted(zones,key=lambda row:(row['name'].casefold(),row['anchor']))}
    members=[]
    thermostats=[]
    vacuums=[]
    scenes=[]
    for row in registry.entities.values() if anchors[anchor]['state']!='unknown' else ():
        if row.domain=='scene' and SCENE_LABEL in row.labels and (target:=native_scene(hass,anchor,row.entity_id,user)):
            binding,state,leaves=target
            scenes.append({'entity':row.entity_id,'name':state.name,'revision':binding.revision,'targets':len(leaves)})
            if len(scenes)>32:return None
        if (row.domain=='vacuum' and readable(row.entity_id)
                and user.permissions.check_entity(row.entity_id,POLICY_CONTROL)
                and (target:=current(hass,anchor,row.entity_id,_stock_vacuum=True))):
            binding,state=target
            features=state.attributes.get('supported_features',0)
            actions=[op for op,feature in VACUUM_ACTIONS.items() if features & feature and hass.services.has_service('vacuum',op)]
            vacuums.append({'entity':row.entity_id,'name':state.name,'state':state.state,'revision':binding.revision,'actions':actions})
            if len(vacuums)>32:return None
        if (row.domain=='climate' and readable(row.entity_id)
                and user.permissions.check_entity(row.entity_id,POLICY_CONTROL)
                and (target:=current(hass,anchor,row.entity_id,_stock_climate=True))
                and target[1].attributes.get('supported_features',0) & 3):
            thermostats.append({'entity':row.entity_id,'name':target[1].name,'revision':target[0].revision})
            if len(thermostats)>32:return None
        if row.domain in DOMAINS and readable(row.entity_id) and (result:=current(hass,anchor,row.entity_id,_inventory=True)):
            members.append({'entity':row.entity_id,'name':result[1].name})
            if len(members)>128:
                return None
    lighting=lighting_preferences(hass,registry,anchor,members)
    return {'zone':anchors[anchor]['name'],'presence':anchors[anchor]['state'],
            'readings':workspace_readings(hass,registry,user,anchor) if anchors[anchor]['state']!='unknown' else [],
            'sensors':workspace_sensors(hass,registry,user,anchor),
            'lighting_preferences':lighting,
            'thermostats':sorted(thermostats,key=lambda row:(row['name'].casefold(),row['entity'])),
            'vacuums':sorted(vacuums,key=lambda row:(row['name'].casefold(),row['entity'])),
            'scenes':sorted(scenes,key=lambda row:(row['name'].casefold(),row['entity'])),
            'members':sorted(members,key=lambda row:(row['name'].casefold(),row['entity']))}


def workspace_search_cards(hass, registry, user, zones):
    # Expose only explicitly assigned cards that the existing zone UI can open.
    # No groups/wrappers, extra state or inferred candidates.
    anchors = {zone['anchor']:zone for zone in zones if zone['state'] in ('on','off')}
    areas=ar.async_get(hass)
    labels=lr.async_get(hass)
    owners={}
    for anchor in anchors:
        row=registry.async_get(anchor)
        area=areas.async_get_area(row.area_id) if row and row.area_id else None
        tags={tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
        if len(tags)==1:
            tag,=tags
            owners.setdefault(tag,[]).append(anchor)
    devices=dr.async_get(hass)
    total=0
    for row in registry.entities.values():
        if (row.domain not in ('light','switch','scene','climate','vacuum') or row.disabled or row.hidden_by
                or row.platform in ('group','template','switch_as_x')
                or row.domain=='scene' and SCENE_LABEL not in row.labels):
            continue
        device=devices.async_get(row.device_id) if row.device_id else None
        tags=(row.labels | set(getattr(device,'labels',()))) & owners.keys()
        if len(tags)!=1:continue
        tag,=tags
        if len(owners[tag])!=1 or not all(user.permissions.check_entity(row.entity_id,p) for p in (POLICY_READ,POLICY_CONTROL)):
            continue
        anchor=owners[tag][0]
        kind={'light':'search_lights','switch':'search_outlets','scene':'search_scenes',
              'climate':'search_thermostats','vacuum':'search_vacuums'}[row.domain]
        entries=anchors[anchor].setdefault(kind,[])
        if len(entries)>=64 or total>=384:
            anchors[anchor]['search_cards_partial']=True
            continue
        if row.domain=='scene':
            if any(item['entity']==row.entity_id for item in entries):continue
            match=native_scene(hass,anchor,row.entity_id,user)
        elif row.domain=='climate':
            match=current(hass,anchor,row.entity_id,_stock_climate=True)
            if not match or not match[1].attributes.get('supported_features',0)&3:continue
        elif row.domain=='vacuum':
            match=current(hass,anchor,row.entity_id,_stock_vacuum=True)
            if not match:continue
            features=match[1].attributes.get('supported_features',0)
            if not any(features & flag and hass.services.has_service('vacuum',op)
                       for op,flag in VACUUM_ACTIONS.items()):continue
        else:
            match=current(hass,anchor,row.entity_id,_inventory=True)
        if not match:continue
        entries.append({'entity':row.entity_id,'name':match[1].name[:160]})
        total+=1
    for zone in anchors.values():
        for kind in ('search_lights','search_outlets','search_scenes','search_thermostats','search_vacuums'):
            if kind in zone:
                zone[kind].sort(key=lambda row:(row['name'].casefold(),row['entity']))


def lighting_preferences(hass,registry,anchor,members):
    """Role labels locate existing verified helpers, and never confer write access."""
    roles={'dynamic':'pilotsuite_light_dynamic','mood':'pilotsuite_light_mood'}
    role_ids=frozenset(roles.values())
    labels=lr.async_get(hass)
    candidates={key:[] for key in roles}
    a=registry.async_get(anchor)
    area=ar.async_get(hass).async_get_area(a.area_id) if a and a.area_id else None
    tags=(a.labels & area.labels)-{'habitus_zone'} if area else set()
    if len(tags)!=1:return {key:None for key in roles}
    allowed={item['entity']:item for item in members}
    for row in registry.entities.values():
        if row.domain!='input_boolean' or not tags <= row.labels:continue
        state=hass.states.get(row.entity_id)
        found=row.labels & role_ids
        for key,label in roles.items():
            if label in found and labels.async_get_label(label):
                member=allowed.get(row.entity_id)
                candidates[key].append(dict(member,state=state.state) if len(found)==1 and member and state
                                       and state.state in ('on','off') else None)
    return {key:group[0] if len(group)==1 else None
            for key,group in candidates.items()}


def dashboard_threshold_binding(hass,registry,user,anchor,entity):
    """Bind an exact existing helper; describe known consumers and admit incomplete effect evidence."""
    from homeassistant.components import input_boolean as input_booleans, input_number as input_numbers
    from .parameters import native_component
    if not user or not user.is_admin:return None
    a,row=registry.async_get(anchor),registry.async_get(entity)
    state=hass.states.get(entity)
    zone=ar.async_get(hass).async_get_area(a.area_id) if a and a.area_id else None
    is_switch=entity.startswith('input_boolean.')
    helper_domain='input_boolean' if is_switch else 'input_number'
    numbers=native_component(hass,helper_domain)
    expected_type=input_booleans.InputBoolean if is_switch else input_numbers.InputNumber
    services=('turn_on','turn_off') if is_switch else ('set_value',)
    automation=native_component(hass,'automation')
    if (not a or not zone or not row or not state or not numbers or not automation
            or row.platform!=helper_domain or row.disabled or row.hidden_by or not row.unique_id
            or not isinstance(numbers.get_entity(entity),expected_type)
            or state.attributes.get('assumed_state') or state.attributes.get('restored')
            or not user.permissions.check_entity(anchor,POLICY_READ)
            or not all(user.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))
            or not all(hass.services.has_service(helper_domain,action) for action in services)):
        return None
    labels=lr.async_get(hass)
    tags={tag for tag in a.labels & zone.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    foreign=set().union(*(entry.labels for entry in registry.entities.values()
                         if entry.entity_id!=anchor and 'habitus_zone' in entry.labels))-{'habitus_zone'}
    if len(tags)!=1 or tags & foreign or foreign & row.labels:return None
    # Without a registry area the exact dashboard review provides placement.
    if row.area_id and row.area_id!=zone.id:
        child=ar.async_get(hass).async_get_area(row.area_id)
        if not child or not tags<=child.labels or foreign & child.labels:return None
    grid=boolean_grid(state.state) if is_switch else bounded_grid(state.attributes,state.state)
    if grid is None:return None

    def sensor_ok(eid,scope_tag):
        item=registry.async_get(eid)
        value=hass.states.get(eid)
        return bool(item and value and not item.disabled and not item.hidden_by and scope_tag in item.labels
                    and not ((tags|foreign)-{scope_tag}) & item.labels and user.permissions.check_entity(eid,POLICY_READ)
                    and str(value.attributes.get('unit_of_measurement','')).casefold() in
                        ({'lx','lux'} if grid[0]=='lx' else {grid[0]}))

    found=[]
    uncertain=False
    limit=0
    tag_owners={}
    for entry in registry.entities.values():
        if (entry.domain!='binary_sensor' or 'habitus_zone' not in entry.labels or entry.disabled or entry.hidden_by):continue
        area=ar.async_get(hass).async_get_area(entry.area_id) if entry.area_id else None
        zone_state=hass.states.get(entry.entity_id)
        if not area or not zone_state or zone_state.attributes.get('device_class') not in ('presence','occupancy'):continue
        current_tags=(entry.labels & area.labels)-{'habitus_zone'}
        if len(current_tags)!=1:continue
        tag=next(iter(current_tags))
        if tag in tag_owners:tag_owners[tag]=None
        else:tag_owners[tag]=(entry.entity_id,zone_state.name) if user.permissions.check_entity(entry.entity_id,POLICY_READ) else None
    known_zone_tags=set(tag_owners)
    for domain in ('automation','script'):
        component=native_component(hass,domain)
        if not component:
            if domain in hass.config.components:uncertain=True
            continue
        for item in component.entities:
            limit+=1
            if limit>2048:return None
            doc=getattr(item,'raw_config',None)
            if domain=='script' and not isinstance(doc,dict):
                script=getattr(item,'script',None)
                sequence=getattr(script,'sequence',None)
                if isinstance(sequence,(tuple,list)):doc={'sequence':sequence}
            if not isinstance(doc,dict):
                uncertain=True
                continue
            rule=registry.async_get(item.entity_id)
            scopes=known_zone_tags & rule.labels if rule else set()
            scope=next(iter(scopes)) if len(scopes)==1 else None
            kind=reference_kind(doc,entity,grid[0],lambda member:sensor_ok(member,scope))
            if kind is None:continue
            runtime=hass.states.get(item.entity_id)
            if (kind=='unverified' or domain!='automation' or not rule or rule.disabled or rule.hidden_by
                    or not rule.unique_id or rule.platform!='automation' or not scope or not tag_owners.get(scope)
                    or not runtime or runtime.state not in ('on','off') or runtime.attributes.get('id')!=rule.unique_id
                    or not user.permissions.check_entity(rule.entity_id,POLICY_READ)):
                uncertain=True
                continue
            found.append((rule,runtime,kind,doc,tag_owners[scope]))
            if len(found)>32:return None
    found.sort(key=lambda item:(not tags<=item[0].labels,item[0].entity_id))
    owners=tuple((rule.entity_id,runtime.name,kind,*owner) for rule,runtime,kind,_,owner in found)
    fingerprints=tuple((rule.id,rule.unique_id,kind,owner,
                        sha256(json.dumps(doc,sort_keys=True,default=str).encode()).hexdigest())
                       for rule,_,kind,doc,owner in found)
    revision=(row.id,row.unique_id,a.id,zone.id,fingerprints,uncertain,state.last_updated.isoformat(),user.id)
    return revision,grid,owners,uncertain or not owners


class NativeBindings:
    domains = (*DOMAINS,'script','scene')
    def __init__(self,hass):self.hass=hass
    def valid(self,binding):
        if not binding.member_id:return False
        result=(shutdown(self.hass,binding.zone_id) if binding.member_id.startswith('script.')
                else native_scene(self.hass,binding.zone_id,binding.member_id) if binding.member_id.startswith('scene.')
                else current(self.hass,binding.zone_id,binding.member_id))
        return bool(result and result[0]==binding)
    async def matches(self,binding):return self.valid(binding)
    def allows(self,user,binding):
        if binding.member_id.startswith('scene.'):
            found=native_scene(self.hass,binding.zone_id,binding.member_id,user)
            return bool(found and found[0]==binding)
        state = self.hass.states.get(binding.member_id)
        entry = er.async_get(self.hass).async_get(binding.member_id)
        if not state or not entry:
            return False
        if entry.platform=='switch_as_x':
            registry=er.async_get(self.hass)
            a=registry.async_get(binding.zone_id)
            devices=dr.async_get(self.hass)
            dev=devices.async_get(a.device_id) if a and a.device_id else None
            area=ar.async_get(self.hass).async_get_area(a.area_id or getattr(dev,'area_id',None)) if a else None
            tags=(a.labels & area.labels)-{'habitus_zone'} if area else set()
            return len(tags)==1 and bool(wrapper_proof(self.hass,entry,next(iter(tags)),user))
        if entry.platform != 'group':
            return True
        return bool(group_targets(self.hass,binding.zone_id,binding.member_id,user))

    @asynccontextmanager
    async def fence(self,binding):
        # Registry, state and dispatch share Core's event loop. Recheck synchronously
        # in Executor after the last await; no remote lock or recoverable ticket.
        yield lambda: self.valid(binding)


def ordinary_grant_rows(hass, peer, user, anchors):
    """Return exact native candidates, never permission based on display labels."""
    registry=er.async_get(hass)
    overview=workspace_listing(hass,registry,user,None)
    indexed={row['anchor']:row for row in overview['zones']} if overview else {}
    if any(anchor not in indexed or indexed[anchor]['state']=='unknown' for anchor in anchors):
        return None
    rows={}
    for anchor in anchors:
        for entry in registry.entities.values():
            entity=entry.entity_id
            if (entry.domain not in ('light','switch') or
                    not all(user.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))):
                continue
            found=current(hass,anchor,entity)
            if not found:continue
            binding,state=found
            if not peer.allows(user,binding):continue
            actions=[op for op in ('turn_on','turn_off') if capable(hass,state,op)]
            if entry.domain=='light' and brightness(state) is not None and hass.services.has_service('light','turn_on'):
                actions.append(DIM)
            for action in actions:
                key=(user.id,anchor,binding.registry_id,action,binding.revision)
                rows[key]={'anchor':anchor,'zone':indexed[anchor]['name'],'entity':entity,
                           'name':state.name,'action':action}
                if len(rows)>512:return None
    return rows


async def register(hass,source,*,sidebar=False):
    peer=NativeBindings(hass)
    source.peer=peer
    executor=Executor(source,peer.fence)
    reversals={}
    grant_plans={}
    button_receipts={}
    threshold_receipts={}
    threshold_fence=asyncio.Lock()
    yaml_previews={}
    async def self_admin(connection):
        user=await source._principal(connection)
        return user if user and user.is_admin and source._active() else None
    schema={vol.Required('anchor'):str,vol.Required('entity'):str}
    async def load(connection,msg):
        user=await source._principal(connection)
        if not user or not source._active() or not all(user.permissions.check_entity(msg[k],POLICY_READ) for k in ('anchor','entity')):return None
        result=current(hass,msg['anchor'],msg['entity'])
        if not result:return None
        binding,state=result
        return user,binding,state

    @ws.websocket_command({'type':DOMAIN+'/workspace',vol.Optional('anchor'):str,vol.Optional('include_rule_parameters'):bool,vol.Optional('include_history_sources'):bool,vol.Optional('include_overview_context'):bool})
    @ws.async_response
    async def workspace(_hass,connection,msg):
        # Discovery is read-only. Each actual action still requires inspect,
        # current grants, a short-lived preview, and an explicit confirmation.
        user=await source._principal(connection)
        if not user or not source._active():
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        registry=er.async_get(hass)
        anchor=msg.get('anchor')
        listing=workspace_listing(hass,registry,user,anchor)
        if listing is None:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        if anchor:
            rooms,summary,scenes,settings=await existing_subrooms(
                hass,registry,anchor,listing,user,settings=bool(msg.get('include_rule_parameters')))
            latest=await source._principal(connection)
            if (not latest or latest.id!=user.id or latest.is_admin!=user.is_admin or not source._active()
                    or workspace_listing(hass,registry,latest,anchor)!=listing):
                connection.send_error(msg['id'],'changed','Refresh required');return
            listing['subrooms']=rooms
            native_entries={row['entity'] for row in listing['scenes']}
            listing['scenes'].extend(row for row in scenes if row['entity'] not in native_entries)
            if summary or rooms:
                listing['readings']=workspace_readings(hass,registry,latest,anchor,summary)
                listing['readings_origin']='existing_zone_summary'
            if msg.get('include_history_sources'):
                listing['history_sources']=workspace_sensors(hass,registry,latest,anchor,exclusive=True)['items']
            if msg.get('include_rule_parameters'):
                rows=[]
                for helper in listing['members']:
                    entity=helper['entity']
                    if not entity.startswith('input_number.') or not latest.permissions.check_entity(entity,POLICY_READ):
                        continue
                    target=current(hass,anchor,entity)
                    if not target:continue
                    binding,state=target
                    owner=linked_rule(hass,latest,binding)
                    if not owner or not latest.permissions.check_entity(owner,POLICY_READ):
                        continue
                    rule=hass.states.get(owner)
                    if not rule or rule.state!='on':continue
                    rows.append({'entity':entity,'name':state.name,'rule':owner,'rule_name':rule.name})
                listing['rule_parameters']=rows
                known={item['entity'] for item in rows}
                dashboard=[]
                a=registry.async_get(anchor)
                foreign=set().union(*(row.labels for row in registry.entities.values()
                    if row.entity_id!=anchor and 'habitus_zone' in row.labels))-{'habitus_zone'}
                for entity in settings:
                    entry=registry.async_get(entity)
                    state=hass.states.get(entity)
                    if (entity in known or not a or not entry or entry.disabled or entry.hidden_by
                            or bool(foreign & entry.labels) or not latest.permissions.check_entity(entity,POLICY_READ)
                            or not state or state.attributes.get('assumed_state') or state.attributes.get('restored')):
                        continue
                    if entry.area_id and entry.area_id!=a.area_id:
                        area=ar.async_get(hass).async_get_area(entry.area_id)
                        if not area or not (area.labels & a.labels)-{'habitus_zone'} or foreign & area.labels:continue
                    if entity.startswith('input_boolean.'):
                        if state.state not in ('on','off'):continue
                        value,unit=(state.state,'')
                    else:
                        try:value=float(state.state)
                        except (ValueError,TypeError,OverflowError):continue
                        if not isfinite(value):continue
                        unit=state.attributes.get('unit_of_measurement')
                    control=dashboard_threshold_binding(hass,registry,latest,anchor,entity)
                    owners=control[2] if control else ()
                    metadata={'editable':bool(control)}
                    if owners:metadata.update(rule=owners[0][0],rule_name=owners[0][1])
                    dashboard.append({'entity':entity,'name':state.name,'value':value,
                                      'unit':unit[:16] if isinstance(unit,str) else '',**metadata})
                listing['dashboard_parameters']=dashboard
        elif msg.get('include_overview_context') and len(listing['zones'])<=32:
            from homeassistant.components.lovelace.const import LOVELACE_DATA
            data=hass.data.get(LOVELACE_DATA)
            dashboard=data.dashboards.get('habitus-zonen') if data else None
            config=await structured_dashboard(dashboard,user)
            latest=await source._principal(connection)
            if not latest or latest.id!=user.id or latest.is_admin!=user.is_admin or not source._active():
                connection.send_error(msg['id'],'changed','Refresh required');return
            listing=workspace_listing(hass,registry,latest,None)
            if listing is None:
                connection.send_error(msg['id'],'unavailable','Not confirmed');return
            if config is not None and len(listing['zones'])<=32:
                areas=ar.async_get(hass)
                for zone_row in listing['zones']:
                    entry=registry.async_get(zone_row['anchor'])
                    area=areas.async_get_area(entry.area_id) if entry and entry.area_id else None
                    tags=(entry.labels & area.labels)-{'habitus_zone'} if area else set()
                    if len(tags)!=1:continue
                    tag=next(iter(tags))
                    refs=zone_summary_refs(config,tag)
                    if refs:
                        zone_row['climate_summary']=workspace_readings(hass,registry,latest,zone_row['anchor'],refs,
                                                                       references_only=True)
                        # Search only explicit zone-level climate references. The
                        # Brain revalidates read permission and source on opening.
                        zone_row['search_history']=[
                            {'entity':row['entity'],'unit':row['unit'],'name':sensor.name[:160]}
                            for row in zone_row['climate_summary'] if (sensor:=hass.states.get(row['entity']))
                        ]
                    scene_matches={}
                    for view,entity in existing_scene_calls(config,'habitus-zonen',tag,actor=latest.id):
                        if view!=tag:continue
                        if scoped:=dashboard_scene(hass,registry,latest,zone_row['anchor'],view,entity):
                            scene_matches[entity]={'entity':entity,'name':scoped['name'][:160]}
                    if scene_matches:
                        zone_row['search_scenes']=list(scene_matches.values())[:32]
                        if len(scene_matches)>32:zone_row['search_cards_partial']=True
                    def readable_member(entity):
                        member=registry.async_get(entity)
                        return bool(member and not member.disabled and not member.hidden_by and tag in member.labels
                                    and latest.permissions.check_entity(entity,POLICY_READ))
                    zone_row['search_rooms']=[{'path':room['path'],'name':room['name']}
                        for room in subrooms(config,'habitus-zonen',tag)
                        if any(readable_member(entity) for entity in room['references'])]
            if len(listing['zones'])<=32:
                workspace_search_cards(hass,registry,latest,listing['zones'])
        connection.send_result(msg['id'],listing)

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/brain_topology',vol.Required('anchor'):str})
    @ws.async_response
    async def brain_topology(_hass,connection,msg):
        from .brain_topology import configured_topology, verified_target_zone
        from .parameters import native_component
        user=await self_admin(connection)
        reg=er.async_get(hass)
        anchor=msg['anchor']
        row=reg.async_get(anchor)
        presence=hass.states.get(anchor)
        area=ar.async_get(hass).async_get_area(row.area_id) if row and row.area_id else None
        if (not user or not row or not area or not presence or row.domain!='binary_sensor'
                or row.disabled or row.hidden_by or 'habitus_zone' not in row.labels
                or presence.attributes.get('device_class') not in ('presence','occupancy')
                or not user.permissions.check_entity(anchor,POLICY_READ)):
            connection.send_error(msg['id'],'unavailable','No verified zone scope');return
        labels=lr.async_get(hass)
        tags={tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
        foreign=set().union(*(entry.labels for entry in reg.entities.values()
                               if entry.entity_id!=anchor and 'habitus_zone' in entry.labels))-{'habitus_zone'}
        component=native_component(hass,'automation')
        if len(tags)!=1 or tags & foreign or not component:
            connection.send_error(msg['id'],'unavailable','No verified zone scope');return

        def readable(entity):
            entry=reg.async_get(entity)
            return bool(entry and not entry.disabled and not entry.hidden_by and
                        hass.states.get(entity) and user.permissions.check_entity(entity,POLICY_READ))

        def scoped_timer(entity):
            entry=reg.async_get(entity)
            return bool(entry and entry.domain=='timer' and tags<=entry.labels and not (foreign & entry.labels))

        areas=ar.async_get(hass)
        device_registry=dr.async_get(hass)
        known_zone_tags=set(tags)
        zone_owners={}
        for candidate in reg.entities.values():
            if candidate.domain!='binary_sensor' or 'habitus_zone' not in candidate.labels:continue
            zone_area=areas.async_get_area(candidate.area_id) if candidate.area_id else None
            if not zone_area:continue
            zone_tags={tag for tag in candidate.labels & zone_area.labels
                       if tag!='habitus_zone' and labels.async_get_label(tag)}
            known_zone_tags.update(zone_tags)
            if len(zone_tags)!=1:continue
            zone_tag,=zone_tags
            state=hass.states.get(candidate.entity_id)
            eligible=(readable(candidate.entity_id) and state.attributes.get('device_class') in ('presence','occupancy'))
            # Retain collision evidence even for a hidden or unreadable zone.
            zone_owners.setdefault(zone_tag,[]).append(candidate.entity_id if eligible else None)

        def target_zone(entity):
            entry=reg.async_get(entity)
            if not entry or not readable(entity):return None
            device=device_registry.async_get(entry.device_id) if entry.device_id else None
            location_id=entry.area_id or getattr(device,'area_id',None)
            location=areas.async_get_area(location_id) if location_id else None
            if not location:return None
            resolved=verified_target_zone(entry.labels,location.labels,known_zone_tags,zone_owners)
            return resolved if resolved!=anchor else None

        out=[]
        for entry in reg.entities.values():
            if (entry.domain!='automation' or entry.platform!='automation' or not tags<=entry.labels
                    or foreign & entry.labels or not readable(entry.entity_id)):continue
            state=hass.states.get(entry.entity_id)
            runtime=component.get_entity(entry.entity_id)
            if not runtime or not entry.unique_id or state.attributes.get('id')!=entry.unique_id:continue
            model=configured_topology(getattr(runtime,'raw_config',None),readable,scoped_timer)
            editor={'editor_id':entry.unique_id} if user.permissions.check_entity(entry.entity_id,POLICY_CONTROL) else {}
            if model is not None:
                cross={entity:other for entity in model['targets'] if (other:=target_zone(entity))}
                if cross:model['target_zones']=cross
            out.append({'entity':entry.entity_id,'name':state.name,'state':state.state,**editor,
                        **(model if model is not None else {'sources':[],'targets':[],'incomplete':True})})
            if len(out)>64:
                connection.send_error(msg['id'],'unavailable','Zone exceeds topology review bound');return
        connection.send_result(msg['id'],{'rules':sorted(out,key=lambda item:(item['name'].casefold(),item['entity']))})

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/brain_runs',vol.Required('anchor'):str})
    @ws.async_response
    async def brain_runs(_hass,connection,msg):
        """Return recent run receipts and strictly scoped current HA-observed chains."""
        from datetime import timedelta
        from itertools import islice
        from homeassistant.components.trace.const import DATA_TRACE
        from homeassistant.components.trace.util import async_get_trace, async_restore_traces
        from homeassistant.util import dt as dt_util
        from .brain_provenance import bind_native_scope, configured_active_pairs, project_active_paths, read_brain_run
        from .parameters import native_component
        anchor=msg['anchor']
        registry=er.async_get(hass)
        owner=await source._principal(connection)

        async def bindings(*, with_user=False):
            user=await source._principal(connection)
            if (not user or not owner or user.id!=owner.id or not user.is_admin or not source._active()
                    or not user.permissions.check_entity(anchor,POLICY_READ)):
                return None
            row=registry.async_get(anchor)
            area=ar.async_get(hass).async_get_area(row.area_id) if row and row.area_id else None
            presence=hass.states.get(anchor)
            labels=lr.async_get(hass)
            if (not area or not presence or row.domain!='binary_sensor' or row.disabled or row.hidden_by
                    or 'habitus_zone' not in row.labels or presence.attributes.get('device_class') not in ('presence','occupancy')):
                return None
            tags={tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
            if len(tags)!=1:return None
            tag,=tags
            all_anchors=[e for e in registry.entities.values() if 'habitus_zone' in e.labels]
            if any(e.entity_id!=anchor and tag in e.labels for e in all_anchors):return None
            foreign=set().union(*(e.labels for e in all_anchors if e.entity_id!=anchor))-{'habitus_zone'}
            sensors={anchor}
            result={}
            for e in registry.entities.values():
                if tag not in e.labels or e.disabled or e.hidden_by or bool(foreign & e.labels):continue
                if e.domain in ('sensor','binary_sensor') and e.entity_id!=anchor:sensors.add(e.entity_id)
                if e.domain=='automation' and e.platform=='automation' and e.unique_id:
                    st=hass.states.get(e.entity_id)
                    if st and st.attributes.get('id')==e.unique_id:result[e.entity_id]=e.unique_id
            if len(result)>64 or len(sensors)>512:return None
            matched={key:binding for key,uid in result.items() if (binding:=bind_native_scope(
                user,anchor,key,uid,sensors,result,read_policy=POLICY_READ))}
            return (user,matched) if with_user else matched

        def readable_target(actor,entity):
            entry=registry.async_get(entity)
            return bool(actor and entry and not entry.disabled and not entry.hidden_by and
                        hass.states.get(entity) and actor.permissions.check_entity(entity,POLICY_READ))

        try:
            first=await bindings()
            if first is None:raise ValueError('scope')
            await async_restore_traces(hass)
            newest=dt_util.utcnow()
            earliest=newest-timedelta(minutes=15)

            def bounded_runs(binding):
                bucket=hass.data[DATA_TRACE].get('automation.'+binding.native_rule_id)
                # O(1) newest-first iterator; never traverse unbounded retained or
                # not-triggered trace history, even when stored_traces is large.
                return islice(reversed(bucket.runs.values()),24) if bucket else ()
            candidates=[]
            for name,binding in first.items():
                # Core's last_triggered is a budget hint only, never evidence of a match.
                state=hass.states.get(name)
                latest=state.attributes.get('last_triggered') if state else None
                if isinstance(latest,str):latest=dt_util.parse_datetime(latest)
                if not getattr(latest,'tzinfo',None) or not earliest<=latest<=newest:continue
                for candidate in bounded_runs(binding):
                    run=candidate.as_short_dict()
                    started=run.get('timestamp',{}).get('start')
                    if isinstance(started,str):started=dt_util.parse_datetime(started)
                    if (getattr(started,'tzinfo',None) and earliest<=started<=newest
                            and run.get('script_execution')=='finished'):
                        candidates.append((started,name,run.get('run_id')))
            proofs=[]
            for started,name,run_id in sorted(candidates,key=lambda row:row[0],reverse=True)[:12]:
                async def current_scope():
                    return (await bindings() or {}).get(name)
                async def trace(key,selected):
                    return await async_get_trace(hass,key,selected)
                proof=await read_brain_run(resolve_scope=current_scope,read_trace=trace,run_id=run_id,
                                          can_read=lambda entity:readable_target(owner,entity))
                if proof:
                    proofs.append(dict(proof,started=started.isoformat()))
                if len(proofs)==4:break
            final=await bindings(with_user=True)
            if final is None or final[1]!=first:raise ValueError('scope changed')
            latest=final[0]
            # Refresh anchor, permissions and exact target membership after all awaits.
            row=registry.async_get(anchor)
            areas=ar.async_get(hass)
            area=areas.async_get_area(row.area_id) if row and row.area_id else None
            labels=lr.async_get(hass)
            tags={tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
            others=[entry for entry in registry.entities.values()
                    if entry.entity_id!=anchor and 'habitus_zone' in entry.labels]
            foreign=set().union(*(entry.labels for entry in others))-{'habitus_zone'}
            devices=dr.async_get(hass)
            component=native_component(hass,'automation')
            light_component=native_component(hass,'light')
            active=[]
            seen=set()
            now=dt_util.utcnow()

            def active_target(entity):
                entry=registry.async_get(entity)
                state=hass.states.get(entity)
                if (not entry or not state or not readable_target(latest,entity)
                        or not latest.permissions.check_entity(entity,POLICY_CONTROL)
                        or len(tags)!=1 or tags & foreign or not tags<=entry.labels or foreign & entry.labels):
                    return False
                if entry.domain=='timer':
                    # Use native timers only; no timer-like template or proxy.
                    return entry.platform=='timer'
                if entry.domain not in ('light','switch') or entry.platform in ('group','template','mqtt_template'):
                    return False
                if ('entity_id' in state.attributes or 'group' in state.attributes
                        or state.attributes.get('is_hue_group') is True):
                    return False
                if entry.domain=='light' and entry.platform=='hue':
                    native_light=light_component.get_entity(entity) if light_component else None
                    if not native_light or hasattr(native_light,'hue_group'):return False
                device=devices.async_get(entry.device_id) if entry.device_id else None
                location_id=entry.area_id or getattr(device,'area_id',None)
                location=areas.async_get_area(location_id) if location_id else None
                return bool(location and tags<=location.labels and not foreign & location.labels)

            for binding in first.values():
                if not component or not all(latest.permissions.check_entity(entity,POLICY_READ)
                                            for entity in (anchor,binding.rule)):
                    continue
                runtime=component.get_entity(binding.rule)
                entry=registry.async_get(binding.rule)
                if (not runtime or not entry or entry.disabled or entry.hidden_by or entry.platform!='automation'
                        or entry.unique_id!=binding.native_rule_id or not tags<=entry.labels or foreign & entry.labels):
                    continue
                config=getattr(runtime,'raw_config',None)
                current_contexts={}
                for targets in configured_active_pairs(config):
                    if targets in seen or not all(active_target(entity) for entity in targets):
                        continue
                    timer,output=(hass.states.get(entity) for entity in targets)
                    context_id=timer.context.id
                    if timer.state!='active' or output.state!='on' or not context_id or output.context.id!=context_id:
                        continue
                    current_contexts.setdefault(context_id,set()).add(targets)
                if not current_contexts:
                    continue
                # One bounded scan per rule. Proof is selected by the outputs'
                # current context, not the age of the historical run list.
                for candidate in bounded_runs(binding):
                    targets=current_contexts.pop(candidate.context.id,None)
                    if targets:
                        for path in project_active_paths(candidate.as_extended_dict(),binding,candidate.run_id,current_config=config,
                                get_state=hass.states.get,can_use=active_target,now=now):
                            if (pair:=(path['timer'],path.get('light') or path.get('switch'))) in targets:
                                seen.add(pair)
                                active.append(path)
                    if not current_contexts:
                        break
            for proof in proofs:
                if not all(readable_target(latest,entity) for entity in proof.get('resolved_targets',[])):
                    proof.pop('resolved_targets',None)
        except (ValueError,TypeError,KeyError,AttributeError,TimeoutError):
            connection.send_error(msg['id'],'unavailable','No verified zone scope');return
        connection.send_result(msg['id'],{'runs':proofs,'active_paths':active})

    @ws.websocket_command({'type':DOMAIN+'/temperature',**schema,vol.Required('revision'):str,
                           vol.Optional('temperature'):vol.Any(float,int),vol.Optional('observed'):str})
    @ws.async_response
    async def temperature(_hass,connection,msg):
        user=await source._principal(connection)
        entity=msg['entity']
        if (not user or not source._active() or not entity.startswith('climate.')
                or not user.permissions.check_entity(msg['anchor'],POLICY_READ)
                or not user.permissions.check_entity(entity,POLICY_READ)
                or not user.permissions.check_entity(entity,POLICY_CONTROL)):
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        found=current(hass,msg['anchor'],entity,_stock_climate=True)
        if not found or found[0].revision!=msg['revision']:
            connection.send_error(msg['id'],'changed','Refresh required');return
        state=found[1]
        attrs=state.attributes
        minimum,maximum,value=(attrs.get(key) for key in ('min_temp','max_temp','temperature'))
        if (not attrs.get('supported_features',0)&1 or not hass.services.has_service('climate','set_temperature')
                or not all(type(v) in (float,int) and isfinite(v) for v in (minimum,maximum,value))
                or not minimum<=value<=maximum):
            connection.send_error(msg['id'],'unavailable','No single setpoint');return
        # Changing the measured temperature or the heating activity is normal;
        # only an edited setpoint, operating mode or bounds invalidates the draft.
        observed=sha256(json.dumps([state.state,minimum,maximum,value],
                                   separators=(',',':')).encode()).hexdigest()
        if 'temperature' not in msg:
            connection.send_result(msg['id'],{'min':minimum,'max':maximum,'value':value,'observed':observed});return
        if msg.get('observed')!=observed:
            connection.send_error(msg['id'],'changed','Refresh required');return
        target=msg['temperature']
        if type(target) not in (float,int) or not isfinite(target) or not minimum<=target<=maximum:
            connection.send_error(msg['id'],'unavailable','Outside current bounds');return
        try:
            await hass.services.async_call('climate','set_temperature',{'entity_id':entity,'temperature':target},
                                           blocking=True,context=Context(user_id=user.id))
        except Exception:
            connection.send_error(msg['id'],'unconfirmed','No automatic retry');return
        connection.send_result(msg['id'],{'status':'submitted'})

    @ws.websocket_command({'type':DOMAIN+'/review_grants',vol.Required('anchors'):[str]})
    @ws.require_admin
    @ws.async_response
    async def review_grants(_hass,connection,msg):
        anchors=msg['anchors']
        if (not 1<=len(anchors)<=13 or len(set(anchors))!=len(anchors)
                or any(not anchor.startswith('binary_sensor.') or len(anchor)>128 for anchor in anchors)):
            connection.send_error(msg['id'],'unavailable','Review unavailable');return
        async with source._guard:
            user=await self_admin(connection)
            if not user:
                connection.send_error(msg['id'],'unavailable','Review unavailable');return
            rows=ordinary_grant_rows(hass,peer,user,anchors)
            if not rows:
                connection.send_error(msg['id'],'unavailable','No complete eligible scope');return
            keys=tuple(sorted(rows))
            try:
                epoch,existing=await hass.async_add_executor_job(source._ledger.grant_snapshot,keys)
            except Exception:
                connection.send_error(msg['id'],'unavailable','Policy unavailable');return
            latest=await self_admin(connection)
            if not latest or latest.id!=user.id or ordinary_grant_rows(hass,peer,latest,anchors)!=rows:
                connection.send_error(msg['id'],'changed','Refresh required');return
            now=monotonic()
            for token,plan in tuple(grant_plans.items()):
                if plan[0]<=now or plan[1] is connection:grant_plans.pop(token)
            if len(grant_plans)>=32:
                connection.send_error(msg['id'],'unavailable','Review limit');return
            if len(existing)==len(rows):
                connection.send_result(msg['id'],{'rows':[{**rows[k],'existing':True} for k in keys]});return
            token=token_urlsafe(24)
            grant_plans[token]=(now+60,connection,connection.refresh_token_id,user.id,tuple(anchors),rows,epoch,existing)
            connection.send_result(msg['id'],{'proof':token,'seconds':60,
                'rows':[{**rows[k],'existing':k in existing} for k in keys]})

    @ws.websocket_command({'type':DOMAIN+'/confirm_grants',vol.Required('proof'):str})
    @ws.require_admin
    @ws.async_response
    async def confirm_grants(_hass,connection,msg):
        token=msg['proof']
        async with source._guard:
            plan=grant_plans.get(token) if len(token)==32 else None
            if not plan or plan[1] is not connection:
                connection.send_error(msg['id'],'unavailable','Refresh required');return
            expiry,_,refresh,actor,anchors,rows,epoch,existing=grant_plans.pop(token)
            user=await self_admin(connection)
            if (not user or user.id!=actor or connection.refresh_token_id!=refresh or expiry<=monotonic()
                    or ordinary_grant_rows(hass,peer,user,anchors)!=rows):
                connection.send_error(msg['id'],'changed','Refresh required');return
            keys=tuple(sorted(set(rows)-existing))
            try:
                written=await hass.async_add_executor_job(source._ledger.grant_batch,keys,epoch)
                if written is None:
                    connection.send_error(msg['id'],'changed','Policy changed; review again');return
                latest=await self_admin(connection)
                if (not latest or latest.id!=actor or connection.refresh_token_id!=refresh or expiry<=monotonic()
                        or ordinary_grant_rows(hass,peer,latest,anchors)!=rows):
                    if await hass.async_add_executor_job(source._ledger.discard_batch,keys,written) is None:
                        source._ready=source._reset_allowed=False
                    connection.send_error(msg['id'],'changed','Refresh required');return
            except asyncio.CancelledError:
                source._ready=source._reset_allowed=False
                raise
            except Exception:
                source._ready=source._reset_allowed=False
                connection.send_error(msg['id'],'unavailable','Policy write not confirmed');return
            connection.send_result(msg['id'],{'status':'granted','actions':len(keys),'epoch':written})

    async def load_end(connection,anchor):
        user=await source._principal(connection)
        if not user or not source._active() or not user.permissions.check_entity(anchor,POLICY_READ):
            return None
        found=shutdown(hass,anchor)
        if not found or not user.permissions.check_entity(found[0].member_id,POLICY_READ):return None
        return found

    @ws.websocket_command({'type':DOMAIN+'/vacuum',**schema,vol.Required('revision'):str,vol.Required('action'):str,
                           vol.Optional('expected_state'):vol.In(('docked','idle','cleaning','paused','returning','error'))})
    @ws.async_response
    async def vacuum(_hass,connection,msg):
        user=await source._principal(connection)
        entity,action=msg['entity'],msg['action']
        feature=VACUUM_ACTIONS.get(action)
        if (not user or not source._active() or not entity.startswith('vacuum.') or not feature
                or not user.permissions.check_entity(msg['anchor'],POLICY_READ)
                or not all(user.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))):
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        found=current(hass,msg['anchor'],entity,_stock_vacuum=True)
        if (not found or found[0].revision!=msg['revision']
                or ('expected_state' in msg and found[1].state!=msg['expected_state'])
                or not found[1].attributes.get('supported_features',0)&feature
                or not hass.services.has_service('vacuum',action)):
            connection.send_error(msg['id'],'changed','Refresh required');return
        try:
            await hass.services.async_call('vacuum',action,{'entity_id':entity},blocking=True,context=Context(user_id=user.id))
        except Exception:
            connection.send_error(msg['id'],'unconfirmed','No automatic retry');return
        connection.send_result(msg['id'],{'status':'submitted'})

    @ws.websocket_command({'type':DOMAIN+'/scene_preview',**schema,vol.Required('revision'):str})
    @ws.async_response
    async def scene_preview(_hass,connection,msg):
        user=await source._principal(connection)
        entity=msg['entity']
        if not user or not source._active() or not entity.startswith('scene.'):
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        found=native_scene(hass,msg['anchor'],entity,user)
        if not found or found[0].revision!=msg['revision']:
            connection.send_error(msg['id'],'changed','Refresh required');return
        proof=await executor.prepare(connection,found[0],'turn_on',observed=found[1])
        if not proof:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        connection.send_result(msg['id'],{'proof':proof,'targets':len(found[2]),'name':found[1].name})

    @ws.websocket_command({'type':DOMAIN+'/scene_existing',**schema,vol.Required('revision'):str,
                           vol.Required('view'):str,vol.Required('execute'):bool})
    @ws.async_response
    async def scene_existing(_hass,connection,msg):
        user=await source._principal(connection)
        anchor,entity,view=msg['anchor'],msg['entity'],msg['view']
        registry=er.async_get(hass)
        if not user or not source._active() or not entity.startswith('scene.'):
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        _,_,scenes,_=await existing_subrooms(hass,registry,anchor,{},user)
        confirmed=next((row for row in scenes if row['entity']==entity and row['view']==view
                        and row['revision']==msg['revision']),None)
        latest=await source._principal(connection)
        if (not confirmed or not latest or not source._active()
                or dashboard_scene(hass,registry,latest,anchor,view,entity)!=confirmed
                or not hass.services.has_service('scene','turn_on')):
            connection.send_error(msg['id'],'changed','Refresh required');return
        if not msg['execute']:
            connection.send_result(msg['id'],{'name':confirmed['name']});return
        try:
            await hass.services.async_call('scene','turn_on',{'entity_id':entity},blocking=True,context=Context(user_id=latest.id))
        except Exception:
            connection.send_error(msg['id'],'unconfirmed','No automatic retry');return
        connection.send_result(msg['id'],{'status':'submitted'})

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/automation_yaml',**schema,vol.Required('operation'):vol.In(('read','preview','save')),
                           vol.Optional('revision'):str,vol.Optional('yaml'):str,vol.Optional('proof'):str})
    @ws.async_response
    async def automation_yaml(_hass,connection,msg):
        from homeassistant.components.config.view import _write as native_write
        from homeassistant.exceptions import HomeAssistantError
        from .automation_yaml import (RULE_ID, TEXT_LIMIT, difference, native_edit_view, one_existing,
                                      parse_draft, plain_yaml, revision as hash_rule, save_rollback)
        anchor,entity,operation=msg['anchor'],msg['entity'],msg['operation']
        reg=er.async_get(hass)
        owner=await self_admin(connection)
        view=native_edit_view(hass)
        if not owner or not view or not hass.services.has_service('automation','reload'):
            connection.send_error(msg['id'],'unavailable','Der Originaleditor ist hier nicht verfügbar.');return

        async def identity():
            actor=await self_admin(connection)
            a,entry=reg.async_get(anchor),reg.async_get(entity)
            presence,state=hass.states.get(anchor),hass.states.get(entity)
            area=ar.async_get(hass).async_get_area(a.area_id) if a and a.area_id else None
            if (not actor or actor.id!=owner.id or not a or not entry or not area or not presence or not state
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

        scope=await identity()
        if not scope:
            connection.send_error(msg['id'],'unavailable','Originalregel nicht eindeutig zugeordnet.');return
        rule_id=scope[-1]
        ticket=msg.get('proof')
        previous=yaml_previews.pop(ticket,None) if ticket else None
        if operation=='save' and (not previous or previous[:4]!=(connection,anchor,entity,scope)
                                 or previous[6]<monotonic()):
            connection.send_error(msg['id'],'changed','Vorschau nicht mehr gültig.');return
        try:
            async with view.mutation_lock:
                if await identity()!=scope:
                    connection.send_error(msg['id'],'changed','Zuordnung hat sich geändert.');return
                rows=await view.read_config(hass)
                current=one_existing(rows,rule_id)
                if current is None or current.get('id')!=rule_id:
                    connection.send_error(msg['id'],'unavailable','Home Assistant führt diese Regel nicht im nativen Editor.');return
                original=plain_yaml(current)
                if len(original)>TEXT_LIMIT:
                    connection.send_error(msg['id'],'unavailable','Automation ist für diese Ansicht zu groß.');return
                current_hash=hash_rule(current)
                if operation=='read':
                    connection.send_result(msg['id'],{'yaml':original,'revision':current_hash});return
                expected=previous[4] if operation=='save' else msg.get('revision')
                if expected!=current_hash:
                    connection.send_error(msg['id'],'changed','Die Originalregel wurde inzwischen geändert. Neu laden.');return
                draft=previous[5] if operation=='save' else parse_draft(msg.get('yaml'),rule_id)
                try:
                    # Same validator as the native HA editor; never execute the automation for validation.
                    await view.data_validator(hass,rule_id,draft)
                except (vol.Invalid,HomeAssistantError):
                    connection.send_error(msg['id'],'invalid','Home Assistant lehnt die Automationsstruktur ab. Es wurde nichts gespeichert.');return
                if await identity()!=scope:
                    connection.send_error(msg['id'],'changed','Zuordnung oder Rechte haben sich geändert.');return
                if operation=='preview':
                    delta=difference(current,draft)
                    if not delta.strip() or len(delta)>2*TEXT_LIMIT:
                        connection.send_error(msg['id'],'invalid','Keine speicherbare Änderung erkannt.');return
                    stamp=monotonic()
                    for old,row in tuple(yaml_previews.items()):
                        if row[6]<stamp or row[0] is connection:yaml_previews.pop(old,None)
                    if len(yaml_previews)>=32:
                        connection.send_error(msg['id'],'unavailable','Bitte Vorschau neu laden.');return
                    token=token_urlsafe(24)
                    yaml_previews[token]=(connection,anchor,entity,scope,current_hash,draft,stamp+60)
                    connection.send_result(msg['id'],{'proof':token,'diff':delta});return
                await hass.async_add_executor_job(save_rollback,hass.config.config_dir,current)
                # Re-read the shared file under Core's own editor lock, preserving unrelated rules.
                rows=await view.read_config(hass)
                latest=one_existing(rows,rule_id)
                if (latest is None or hash_rule(latest)!=current_hash or await identity()!=scope or previous[6]<monotonic()):
                    connection.send_error(msg['id'],'changed','Vor dem Speichern hat sich die Originalregel geändert.');return
                view._write_value(hass,rows,rule_id,draft)
                await hass.async_add_executor_job(native_write,hass.config.path(view.path),rows)
                readback=one_existing(await view.read_config(hass),rule_id)
                if not readback or hash_rule(readback)!=hash_rule(draft):
                    connection.send_error(msg['id'],'unconfirmed','Speicherung nicht bestätigt. Kein automatischer Neuversuch.');return
            try:
                # The native editor invokes this same reload operation for this rule ID.
                await hass.services.async_call('automation','reload',{'id':rule_id},blocking=True,
                                               context=Context(user_id=owner.id))
            except Exception:
                connection.send_result(msg['id'],{'status':'saved_reload_unconfirmed','yaml':plain_yaml(readback),
                                                  'revision':hash_rule(readback)});return
            connection.send_result(msg['id'],{'status':'saved_reloaded','yaml':plain_yaml(readback),
                                              'revision':hash_rule(readback)})
        except ValueError as exc:
            # Only parser/rollback-specific user messages may leave the Core.
            allowed=('YAML','Der Entwurf','Die Kennung','Nicht unterstützter Wert','Automation ist')
            message=str(exc)
            connection.send_error(msg['id'],'invalid',message if message.startswith(allowed) else 'YAML konnte nicht verarbeitet werden.')
        except (OSError,HomeAssistantError,TypeError):
            connection.send_error(msg['id'],'unconfirmed','Vorgang nicht bestätigt. Zustand neu lesen.')

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/dashboard_threshold',**schema,
                           vol.Optional('value'):vol.Any(int,float),vol.Optional('proof'):str,
                           vol.Optional('reported'):str,vol.Optional('impact'):str})
    @ws.async_response
    async def dashboard_threshold(_hass,connection,msg):
        anchor,entity=msg['anchor'],msg['entity']
        owner=await self_admin(connection)
        reg=er.async_get(hass)
        ticket=msg.get('proof')
        previous=threshold_receipts.pop(ticket,None) if ticket else None
        if not owner or (ticket and (not previous or previous[:3]!=(connection,anchor,entity)
                                    or previous[5]<monotonic())):
            connection.send_error(msg['id'],'unavailable','Refresh required');return
        _,_,_,settings=await existing_subrooms(hass,reg,anchor,{},owner,settings=True)
        latest=await self_admin(connection)
        if not latest or latest.id!=owner.id or entity not in settings:
            connection.send_error(msg['id'],'changed','Refresh required');return
        binding=dashboard_threshold_binding(hass,reg,latest,anchor,entity)
        if not binding or (ticket and binding!=previous[3]):
            connection.send_error(msg['id'],'changed','Refresh required');return
        revision,grid,owners,uncertain=binding
        unit,lo,hi,step,value=grid
        if ticket:
            async with threshold_fence:
                actor=await self_admin(connection)
                if (previous[5]<monotonic() or not actor or actor.id!=latest.id
                        or dashboard_threshold_binding(hass,reg,actor,anchor,entity)!=binding):
                    connection.send_error(msg['id'],'changed','Refresh required');return
                selected=previous[4]
                context=Context(user_id=actor.id)
                try:
                    if unit=='switch':
                        await hass.services.async_call('input_boolean','turn_on' if selected==1 else 'turn_off',
                            {'entity_id':entity},blocking=True,context=context)
                    else:
                        await hass.services.async_call('input_number','set_value',
                            {'entity_id':entity,'value':float(selected)},blocking=True,context=context)
                except Exception:
                    connection.send_error(msg['id'],'unconfirmed','No automatic retry');return
                state=hass.states.get(entity)
                current=(boolean_grid(state.state) if unit=='switch' else bounded_grid(state.attributes,state.state)) if state else None
                if not current or current[-1]!=selected or state.context.id!=context.id:
                    connection.send_error(msg['id'],'unconfirmed','No automatic retry');return
                connection.send_result(msg['id'],{'status':'read_back','value':float(current[-1]),'unit':unit});return
        # Freeze the visible impact between opening the editor and requesting a
        # preview, not merely between preview issuance and confirmation.
        impact=sha256(json.dumps(binding,default=str,separators=(',',':')).encode()).hexdigest()
        if 'value' not in msg:
            connection.send_result(msg['id'],{'rule':owners[0][0] if owners else None,'unit':unit,'impact':impact,
                'consumers':[{'entity':item[0],'name':item[1],'kind':item[2],'zone':item[3],'zone_name':item[4]} for item in owners],
                'impact_incomplete':uncertain,'value':float(value),'min':float(lo),'max':float(hi),
                'step':float(step),'reported':revision[-2]});return
        selected=requested_value(grid,msg['value'])
        if selected is None or msg.get('reported')!=revision[-2] or msg.get('impact')!=impact:
            connection.send_error(msg['id'],'changed','Value not valid or stale');return
        stamp=monotonic()
        for nonce,row in tuple(threshold_receipts.items()):
            if row[5]<stamp or row[0] is connection:threshold_receipts.pop(nonce,None)
        if len(threshold_receipts)>=64:
            connection.send_error(msg['id'],'unavailable','Retry preview later');return
        nonce=token_urlsafe(24)
        threshold_receipts[nonce]=(connection,anchor,entity,binding,selected,stamp+10)
        connection.send_result(msg['id'],{'proof':nonce})

    async def zone_buttons(connection,anchor,room=None):
        from homeassistant.components.lovelace.const import LOVELACE_DATA
        owner=await source._principal(connection)
        reg=er.async_get(hass)
        labels=lr.async_get(hass)
        areas=ar.async_get(hass)

        def zone_scope(user):
            row=reg.async_get(anchor)
            state=hass.states.get(anchor)
            area=areas.async_get_area(row.area_id) if row and row.area_id else None
            if (not user or not source._active() or not row or not state or not area or row.domain!='binary_sensor'
                    or row.disabled or row.hidden_by or 'habitus_zone' not in row.labels
                    or state.state not in ('on','off') or state.attributes.get('assumed_state') or state.attributes.get('restored')
                    or state.attributes.get('device_class') not in ('presence','occupancy')
                    or not user.permissions.check_entity(anchor,POLICY_READ)):return None
            tags={tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
            if len(tags)!=1 or any(entry.entity_id!=anchor and 'habitus_zone' in entry.labels
                                  and tags & entry.labels for entry in reg.entities.values()):return None
            return next(iter(tags)),row.id,area.id

        def zone_scope_for_peer(row,user):
            state=hass.states.get(row.entity_id)
            area=areas.async_get_area(row.area_id) if row.area_id else None
            if (row.domain!='binary_sensor' or row.disabled or row.hidden_by or not area or not state
                    or state.attributes.get('device_class') not in ('presence','occupancy')
                    or not user.permissions.check_entity(row.entity_id,POLICY_READ)):return None
            tags={tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
            return next(iter(tags)) if len(tags)==1 else None

        scope=zone_scope(owner)
        if not scope:return None
        data=hass.data.get(LOVELACE_DATA)
        dashboard=data.dashboards.get('habitus-zonen') if data else None
        config=await structured_dashboard(dashboard,owner)
        latest=await source._principal(connection)
        if (not config or not latest or latest.id!=owner.id or latest.is_admin!=owner.is_admin
                or zone_scope(latest)!=scope):return None
        tag=scope[0]
        actions={}
        for kind,(entity,args) in dashboard_zone_actions(config,tag,latest.id,room=room).items():
            entry=reg.async_get(entity)
            state=hass.states.get(entity)
            domain,_,slug=entity.partition('.')
            if (not entry or entry.entity_id!=entity or entry.disabled or entry.hidden_by
                    or not entry.unique_id or not state or state.state in ('unknown','unavailable')
                    or state.attributes.get('restored') or state.attributes.get('assumed_state')
                    or not all(latest.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))):
                continue
            playback=None
            if kind=='soundcloud':
                if (domain!='switch' or 'sound_cloud' not in entry.labels or not labels.async_get_label('sound_cloud')
                        or state.state not in ('on','off')):continue
                command='turn_off' if state.state=='on' else 'turn_on'
                if not hass.services.has_service('switch',command):continue
                shared=any(peer.entity_id!=anchor and (peer_scope:=zone_scope_for_peer(peer,latest))
                    and dashboard_zone_actions(config,peer_scope,latest.id).get('soundcloud')==(entity,{})
                    for peer in reg.entities.values() if 'habitus_zone' in peer.labels)
                role=slug.removeprefix('sound_cloud_').removesuffix('_2')
                if role not in ('sound_cloud','habitus_zone') and role and labels.async_get_label(role):
                    candidates=[item for item in reg.entities.values()
                                if item.domain=='media_player' and item.platform=='sonos'
                                and not item.disabled and not item.hidden_by
                                and {'sound_cloud',role}<=item.labels]
                    if len(candidates)==1:
                        speaker=candidates[0]
                        owner_tags={tag}
                        if shared:
                            owner_tags.update(peer_scope for peer in reg.entities.values()
                                if 'habitus_zone' in peer.labels and (peer_scope:=zone_scope_for_peer(peer,latest))
                                and dashboard_zone_actions(config,peer_scope,latest.id).get('soundcloud')==(entity,{}))
                        if owner_tags & speaker.labels and latest.permissions.check_entity(speaker.entity_id,POLICY_READ):
                            playback=speaker.entity_id
                args={'entity_id':entity}
            elif kind=='accent' and domain=='scene':
                if entry.platform!='homeassistant' or not hass.services.has_service('scene','turn_on'):continue
                command='turn_on'
                shared=False
                args={'entity_id':entity}
            else:
                if (domain!='script' or entry.platform!='script' or state.state not in ('off','on')
                        or not hass.services.has_service('script',slug)):continue
                if kind=='restore_light':
                    location=areas.async_get_area(entry.area_id) if entry.area_id else None
                    if tag not in entry.labels and (not location or tag not in location.labels):continue
                command=slug
                shared=False
            actions[kind]=(entity,args,entry.id,entry.unique_id,scope,latest.id,domain,command,shared,playback)
        return actions

    def media_preview_context(player):
        state=hass.states.get(player) if player else None
        if (not state or state.state in ('unknown','unavailable')
                or state.attributes.get('assumed_state') or state.attributes.get('restored')):
            return (None,None,None)
        attrs=state.attributes
        raw=attrs.get('group_members')
        group=(tuple(raw) if isinstance(raw,(list,tuple)) and 1<=len(raw)<=32
               and all(isinstance(item,str) and item.startswith('media_player.') and len(item)<=128 for item in raw)
               and len(set(raw))==len(raw) and player in raw else None)
        source_name=attrs.get('source')
        return (state.state,source_name if isinstance(source_name,str) else None,group)

    @ws.websocket_command({'type':DOMAIN+'/zone_buttons',vol.Required('anchor'):str,
                           vol.Optional('kind'):str,vol.Optional('proof'):str,vol.Optional('room'):str,
                           vol.Optional('intent'):vol.In(('turn_on','turn_off'))})
    @ws.async_response
    async def native_zone_buttons(_hass,connection,msg):
        anchor=msg['anchor']
        kind=msg.get('kind')
        room=msg.get('room')
        ticket=msg.get('proof')
        previous=button_receipts.pop(ticket,None) if ticket else None
        if ticket and (not previous or previous[0] is not connection or previous[1]!=anchor or previous[2]!=kind
                       or previous[5]!=room or previous[4]<monotonic()):
            connection.send_error(msg['id'],'changed','Refresh required');return
        found=await zone_buttons(connection,anchor,room)
        if found is None:
            connection.send_error(msg['id'],'unavailable','No verified dashboard action');return
        if kind is None:
            media=found.get('soundcloud')
            connection.send_result(msg['id'],{'actions':list(found),'soundcloud':
                {'entity':media[0],'state':'on' if media[7]=='turn_off' else 'off','shared':media[8],'player':media[9]} if media else None});return
        item=found.get(kind)
        if (not item or (ticket and item!=previous[3])
                or (kind=='soundcloud' and item[7]!=msg.get('intent'))):
            connection.send_error(msg['id'],'changed','Refresh required');return
        media_context=media_preview_context(item[9]) if kind=='soundcloud' else None
        if ticket and media_context!=previous[6]:
            connection.send_error(msg['id'],'changed','Refresh required');return
        if not ticket:
            stamp=monotonic()
            for old,record in tuple(button_receipts.items()):
                if record[4]<stamp or record[0] is connection:button_receipts.pop(old,None)
            if len(button_receipts)>=64:
                connection.send_error(msg['id'],'unavailable','Retry preview later');return
            nonce=token_urlsafe(24)
            button_receipts[nonce]=(connection,anchor,kind,item,stamp+10,room,media_context)
            preview={'proof':nonce}
            if media_context is not None:
                state,_,group=media_context
                preview['media_scope']={'playing':state in ('playing','buffering'),
                                        'shared':item[8],'group_reported':len(group) if group else None}
            connection.send_result(msg['id'],preview);return
        entity,args,_,_,_,actor,domain,command,_,_=item
        try:
            if (kind=='accent' and domain=='script'
                    and hass.services.supports_response(domain,command) is not SupportsResponse.NONE):
                response=await hass.services.async_call(domain,command,args,blocking=True,return_response=True,
                                                        context=Context(user_id=actor))
                # Interpret only the native wrapper's closed response contract. A
                # successful service return never establishes physical light state.
                value=response.get('pilotsuite_accent') if type(response) is dict else None
                status={'timeout':'accent_timeout','scene_requested':'accent_scene_requested'}.get(value) if type(value) is str else None
                connection.send_result(msg['id'],{'status':status or 'unconfirmed'})
                return
            await hass.services.async_call(domain,command,args,blocking=False,
                                           context=Context(user_id=actor))
        except Exception:
            connection.send_error(msg['id'],'unconfirmed','No automatic retry');return
        connection.send_result(msg['id'],{'status':'submitted'})

    async def load_dashboard_end(connection,anchor):
        from homeassistant.components.lovelace.const import LOVELACE_DATA
        user=await source._principal(connection)
        registry=er.async_get(hass)
        a=registry.async_get(anchor)
        if (not user or not source._active() or not a or not a.area_id
                or not user.permissions.check_entity(anchor,POLICY_READ)):return None
        area=ar.async_get(hass).async_get_area(a.area_id)
        tags=(a.labels & area.labels)-{'habitus_zone'} if area else set()
        if len(tags)!=1:return None
        tag,=tags
        data=hass.data.get(LOVELACE_DATA)
        dashboard=data.dashboards.get('habitus-zonen') if data else None
        options=getattr(dashboard,'config',{}) or {}
        if not dashboard or (options.get('require_admin') and not user.is_admin):return None
        config=await structured_dashboard(dashboard,user)
        if config is None:return None
        user=await source._principal(connection)
        if not user or not source._active() or (options.get('require_admin') and not user.is_admin):return None
        entity=existing_zone_end(config,tag,user.id)
        found=dashboard_end_scope(hass,registry,user,anchor,entity) if entity else None
        if not found or found[0]!=tag:return None
        return found[2]

    @ws.websocket_command({'type':DOMAIN+'/review_end_adoption',vol.Required('anchors'):[str]})
    @ws.require_admin
    @ws.async_response
    async def review_end_adoption(_hass,connection,msg):
        """Review existing shutdown actions for the current administrator only; never grant."""
        actor=await source._principal(connection)
        anchors=msg['anchors']
        if (not actor or not actor.is_admin or not source._active() or not 1<=len(anchors)<=13
                or len(set(anchors))!=len(anchors)
                or any(not anchor.startswith('binary_sensor.') or len(anchor)>128 for anchor in anchors)):
            connection.send_error(msg['id'],'unavailable','Review unavailable');return
        rows=[]
        for anchor in anchors:
            existing=await load_dashboard_end(connection,anchor)
            latest=await source._principal(connection)
            if not latest or not latest.is_admin or latest.id!=actor.id or not source._active():
                connection.send_error(msg['id'],'unavailable','Review unavailable');return
            if not existing:
                rows.append({'anchor':anchor,'status':'dashboard_action_not_verified'});continue
            row={'anchor':anchor,'entity':existing.entity_id,'name':existing.name}
            matching=shutdown(hass,anchor)
            if not matching:
                row['status']='explicit_role_not_verified'
            elif matching[0].member_id!=existing.entity_id:
                row['status']='dashboard_and_native_role_differ'
            else:
                binding,state=matching
                granted=bool(await source.prepare(connection,binding,'end_zone'))
                latest=await source._principal(connection)
                if not latest or not latest.is_admin or latest.id!=actor.id or not source._active():
                    connection.send_error(msg['id'],'unavailable','Review unavailable');return
                if (shutdown(hass,anchor)!=matching or state is not existing
                        or not latest.permissions.check_entity(anchor,POLICY_READ)
                        or not all(latest.permissions.check_entity(existing.entity_id,p)
                                   for p in (POLICY_READ,POLICY_CONTROL))):
                    row['status']='review_stale'
                else:
                    row.update(status='grant_present' if granted else 'explicit_grant_required',
                               binding={'zone_id':binding.zone_id,'registry_id':binding.registry_id,
                                        'binding_revision':binding.revision,'member_id':binding.member_id})
            rows.append(row)
        connection.send_result(msg['id'],{'read_only':True,'rows':rows})

    @ws.websocket_command({'type':DOMAIN+'/end_status',vol.Required('anchor'):str})
    @ws.async_response
    async def end_status(_hass,connection,msg):
        found=await load_end(connection,msg['anchor'])
        if not found:
            reply={'available':False}
            existing=await load_dashboard_end(connection,msg['anchor'])
            if existing:
                # Dashboard ownership is evidence for review, not a way around
                # the same grant, revocation and stop as every native end action.
                reply['dashboard_candidate']={'entity':existing.entity_id,'name':existing.name}
            connection.send_result(msg['id'],reply);return
        binding,state=found
        granted=bool(await source.prepare(connection,binding,'end_zone'))
        if await load_end(connection,msg['anchor'])!=found:
            connection.send_result(msg['id'],{'available':False});return
        reply={'available':granted,'name':state.name,'entity':state.entity_id}
        user=await source._principal(connection)
        if user and user.is_admin and user.permissions.check_entity(binding.member_id,POLICY_READ):
            reply['grant_binding']={'zone':binding.zone_id,'registry':binding.registry_id,
                                    'revision':binding.revision,'entity':binding.member_id}
        connection.send_result(msg['id'],reply)

    @ws.websocket_command({'type':DOMAIN+'/end_preview',vol.Required('anchor'):str})
    @ws.async_response
    async def end_preview(_hass,connection,msg):
        found=await load_end(connection,msg['anchor'])
        if found:
            binding,state=found
            proof=await executor.prepare(connection,binding,'end_zone',observed=state)
            if proof:
                connection.send_result(msg['id'],{'proof':proof,'name':state.name,'entity':state.entity_id});return
        connection.send_error(msg['id'],'unavailable','Refresh required')

    @ws.websocket_command({'type':DOMAIN+'/inspect',**schema})
    @ws.async_response
    async def inspect(_hass,connection,msg):
        found=await load(connection,msg)
        if not found:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        user,binding,state=found
        action='turn_on' if state.state=='off' else 'turn_off'
        actions = []
        for candidate in ('turn_on', 'turn_off'):
            if capable(hass, state, candidate) and await source.prepare(connection, binding, candidate):
                actions.append(candidate)
        latest=await load(connection,msg)
        if not latest or latest[1]!=binding or latest[2].last_updated!=state.last_updated:
            connection.send_error(msg['id'],'changed','Refresh required');return
        reply={'revision':binding.revision,'entity':state.entity_id,'value':state.state,'context':state.context.id,
               'reported':state.last_updated.isoformat(),'action':action if action in actions else None,'actions':actions,
               'name':state.name,'zone':hass.states.get(binding.zone_id).name}
        unit = state.attributes.get('unit_of_measurement')
        if state.domain == 'input_number' and unit in ('min','lx','%'):
            reply['unit'] = unit
        if state.domain == 'light' and 'entity_id' in state.attributes:
            reply['aggregate'] = True
        if state.domain == 'light' and state.state == 'on':
            from homeassistant.components.light import brightness_supported
            modes = state.attributes.get('supported_color_modes')
            level = state.attributes.get('brightness')
            if (isinstance(modes, (list, tuple, set, frozenset)) and modes
                    and all(isinstance(m, str) for m in modes) and brightness_supported(set(modes))
                    and type(level) is int and 0 <= level <= 255):
                reply['brightness'] = level
        kind=MINUTES if limits(state) else LUX if lux_limits(state) else PERCENT if percent_limits(state) else DIM if 'entity_id' not in state.attributes and brightness(state) is not None else None
        if kind and hass.services.has_service(state.domain,'turn_on' if kind==DIM else 'set_value') and await source.prepare(connection,binding,kind):
            if not peer.valid(binding) or hass.states.get(state.entity_id) is not state:
                connection.send_error(msg['id'],'changed','Refresh required');return
            reply.update(parameter=kind,bounds=limits(state) or lux_limits(state) or percent_limits(state) or [1,100,1])
            if kind in (MINUTES,LUX,PERCENT):
                rule=linked_rule(hass,user,binding)
                rule_state=hass.states.get(rule) if rule else None
                if not rule_state:
                    connection.send_error(msg['id'],'changed','Refresh required');return
                reply['rule_parameter']={'entity':rule,'label':rule_state.name}
                record=reversals.get((user.id,binding))
                if record and record[0] is state:reply['undo']=record[1]
        if user.is_admin:reply['registry_id']=binding.registry_id
        if (user.is_admin and not reply.get('parameter') and kind in (MINUTES,LUX,PERCENT)
                and user.permissions.check_entity(state.entity_id,POLICY_CONTROL)
                and hass.services.has_service('input_number','set_value')):
            owner=linked_rule(hass,user,binding)
            rule_state=hass.states.get(owner) if owner else None
            if rule_state:
                reply['review_parameter']={'action':kind,'rule':rule_state.name}
        connection.send_result(msg['id'],reply)

    @ws.websocket_command({'type':DOMAIN+'/preview',**schema,vol.Required('revision'):str,vol.Required('reported'):str,vol.Required('action'):str})
    @ws.async_response
    async def preview(_hass,connection,msg):
        found=await load(connection,msg)
        if found:
            _,binding,state=found
            action=msg['action']
            if (binding.revision==msg['revision'] and state.last_updated.isoformat()==msg['reported']
                    and capable(hass,state,action)):
                proof=await executor.prepare(connection,binding,action,observed=state.last_updated)
                if proof:
                    connection.send_result(msg['id'],{'proof':proof});return
        connection.send_error(msg['id'],'unavailable','Refresh required')

    @ws.websocket_command({'type':DOMAIN+'/parameter',**schema,vol.Required('revision'):str,
                           vol.Required('reported'):str,vol.Required('action'):str,
                           vol.Required('amount'):int,vol.Required('undo'):bool})
    @ws.async_response
    async def parameter(_hass,connection,msg):
        found=await load(connection,msg)
        if found:
            user,binding,state=found
            op=msg['action'];amount=msg['amount'];record=reversals.get((user.id,binding))
            if (binding.revision==msg['revision'] and state.last_updated.isoformat()==msg['reported']
                    and command(hass,state,op,amount) and (not msg['undo'] or
                        (op==MINUTES and record and record[0] is state and record[1]==amount))):
                proof=await executor.prepare(connection,binding,op,observed=state,amount=amount,undo=msg['undo'])
                if proof:
                    connection.send_result(msg['id'],{'proof':proof});return
        connection.send_error(msg['id'],'unavailable','Refresh required')

    @ws.websocket_command({'type':DOMAIN+'/confirm',vol.Required('proof'):str})
    @ws.async_response
    async def confirm(_hass,connection,msg):
        receipt=await executor.confirm(connection,msg['proof'],msg)
        if receipt and 'minutes' in receipt:
            binding,original,undo=receipt.pop('minutes')
            state=hass.states.get(binding.member_id)
            key=connection.user.id,binding
            reversals.pop(key,None)
            if not undo and state and state.context.id==receipt['context'] and whole(state.state)==receipt['amount']:
                if len(reversals)>=256:reversals.pop(next(iter(reversals)))
                reversals[key]=(state,original)
        if receipt is None:connection.send_error(msg['id'],'refused','Refresh required')
        else:connection.send_result(msg['id'],receipt)

    @ws.websocket_command({'type':DOMAIN+'/dialog',vol.Required('question'):str,vol.Optional('selection'):str})
    @ws.async_response
    async def dialog(_hass,connection,msg):
        from .dialog import answer
        user=await source._principal(connection)
        selection=msg.get('selection')
        if (not user or not source._active() or not 1<=len(msg['question'])<=2500
                or (selection is not None and len(selection)!=64)):
            connection.send_error(msg['id'],'unavailable','No verified user scope');return
        connection.send_result(msg['id'],answer(hass,user,msg['question'],selection))

    for handler in (workspace,brain_topology,brain_runs,review_grants,confirm_grants,temperature,vacuum,scene_preview,scene_existing,automation_yaml,dashboard_threshold,native_zone_buttons,review_end_adoption,end_status,end_preview,inspect,preview,parameter,confirm,dialog):ws.async_register_command(hass,handler)
    url='/pilotsuite-single-action/zone-v27.js'
    await hass.http.async_register_static_paths([
        StaticPathConfig(url,str(Path(__file__).with_name('zone.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-v7.js',str(Path(__file__).with_name('native_brain.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-scene-v5.js',str(Path(__file__).with_name('shared_brain_scene.js')),False),
    ])
    # Default to the hidden compatibility URL. The opt-in Core entry uses
    # Home Assistant's existing browser session and matches the app admin gate.
    register_panel = frontend.async_register_built_in_panel
    visibility = {"show_in_sidebar": sidebar} if "show_in_sidebar" in signature(register_panel).parameters else {}
    register_panel(
        hass, component_name="custom", sidebar_title="PilotSuite" if sidebar else None,
        sidebar_icon="mdi:home-automation" if sidebar else None,
        sidebar_default_visible=sidebar, frontend_url_path=PANEL, require_admin=sidebar,
        config={
            "pilotsuite_control_protocol": 3,
            "_panel_custom": {
                "name": "ps-zone-action", "module_url": url, "embed_iframe": False,
                "trust_external": False, "handle_safe_area": False,
            },
        }, **visibility,
    )

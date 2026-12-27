"""Core-owned direct memberships only. No app RPCs, credentials or grants inferred from labels."""
from collections.abc import Mapping
from contextlib import asynccontextmanager
import asyncio
import re
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
from secrets import token_bytes, token_urlsafe
from time import monotonic
import probatio as vol
from homeassistant.core import Context, SupportsResponse
from homeassistant.const import __version__ as CORE_VERSION
from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
from inspect import signature
from homeassistant.components import websocket_api as ws, frontend
from homeassistant.components.vacuum.const import VacuumEntityFeature
from homeassistant.components.media_player.const import MediaPlayerEntityFeature
from homeassistant.components.http import StaticPathConfig
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr, device_registry as dr
try:
    from homeassistant.helpers import instance_id as ha_instance_id
except ImportError:  # Optional presentation field, not a startup requirement.
    ha_instance_id = None
from . import Binding, DOMAIN, native_panel_retirement
from .executor import Executor
from .dashboard_thresholds import boolean_grid, bounded_grid, reference_kind, requested_value
from .light_closure import LightNode, verify_light_closure
from .brain_device_scope import MANUAL_LIGHTING_LABEL, project_devices, project_manual_lighting, project_manual_control, project_players, project_player_domains, camera_membership_keys, project_direct_helper_original_identities, project_device_original_identities, restrict_device_original_identities
from .brain_device_scope import inherited_media_veto_tags
from .brain_entity_labels import project_entity_labels
from .zone_label_membership import project_zone_label_membership, project_workspace_originals, project_brain_search
from .zone_membership_review import project_zone_membership_review, admin_discovery_page
from .native_zone_label_edit import bind_membership, changed_labels, LabelPreviews
from .brain_motion_routes import Place, recorded_motion_routes
from .brain_motion_topology import read_confirmed_topology
from .habitus_views import dashboard_zone_actions, existing_numeric_settings, existing_scene_calls, existing_zone_end, structured_dashboard, subrooms, zone_summary_refs
from .scene_scope import SCENE_LABEL, native_scene, mixed_scene_dry
from .native_end_script_revision import loaded_end_script_revision
from .switch_wrapper import wrapper_proof
from .zone_activity_evidence import recorder_zone_activity
from .media_command import ANDROIDTV_KEYS, COMMANDS, allowed_media, androidtv_remote_command, direct_volume_step, direct_media_stop, matching_androidtv_remote, media_command, media_mute_state, sonos_singleton_group, MediaCommandWitnesses
from .zone_scene_snapshot import capture_scene, compare_loaded_light_scene, valid_draft_overlap_rows
from .lux_proof import condition_projection as project_lux_condition
from .percent_proof import ROLE as PERCENT_ROLE, trigger_projection as project_percent_trigger

PANEL = 'pilotsuite-zone'
NATIVE_CONTROL_PROTOCOL = 3
# Staged only. No ordinary capability or UI requests this mode; live withdrawal
# and workspace unload still require genuine acceptance before activation.
ADMIN_ZONE_DISCOVERY_READY = False
# Disabled until genuine native management UI role-loss acceptance.
NATIVE_MANAGEMENT_WATCH_READY = False
# Generated source build stamp, captured by the loaded module; not a runtime file scan.
NATIVE_BACKEND_BUILD = "ea927c2aacd8561640e5df0f8865853c18fd37809c4dd1cc52289c89794d58be"
DOMAINS = ('light','switch','media_player','fan','input_number','input_boolean')
READ_ONLY_COVER_CLASSES=frozenset(('blind','curtain','shade','shutter'))
READ_ONLY_COVER_STATES=frozenset(('open','closed','opening','closing'))
CONTROL_LABEL = 'pilotsuite_control'
VACUUM_ACTIONS = {'start':VacuumEntityFeature.START,'pause':VacuumEntityFeature.PAUSE,
                  'return_to_base':VacuumEntityFeature.RETURN_HOME}
from .parameters import (DIM, MINUTES, LUX, PERCENT, brightness, limits, linked_rule, linked_lux_rule, linked_percent_rule,
                         lux_limits, lux_source, minutes_source, percent_limits, percent_source, whole, command)


def native_discovery_configured_facts(hass,registry,snapshot,readable,device):
    """Existing deliberate discovery page only; no external query or grant.

    This is an in-memory stock join on the caller's admitted registry snapshot.
    Unsupported Core or missing components retains registry-only discovery.
    """
    if CORE_VERSION not in ('2026.12.2','2026.12.3'):return None
    try:
        from homeassistant.core import State
        from homeassistant.components.automation.entity import AutomationEntity
        from homeassistant.components.homeassistant.scene import DATA_PLATFORM,HomeAssistantScene
        from .parameters import native_component
        from .brain_topology import loaded_discovery_reference_facts
        automations=native_component(hass,'automation');scenes=hass.data.get(DATA_PLATFORM)
        if automations is None or scenes is None:return None
        return loaded_discovery_reference_facts(snapshot,readable,device,hass=hass,
            registry_get=registry.async_get,state_get=hass.states.get,automation_get=automations.get_entity,
            scene_get=scenes.entities.get,automation_type=AutomationEntity,scene_type=HomeAssistantScene,state_type=State)
    except (ImportError,AttributeError,KeyError,TypeError,ValueError,OverflowError,RecursionError):return None


def current(hass, anchor, entity, *, _shallow=False, _stock_climate=False, _stock_vacuum=False, _stock_cover=False, _inventory=False, _workspace_stock_switch=False, _anchor_index=None, _percent_evidence=None):
    climate = _stock_climate and entity.startswith('climate.')
    vacuum = _stock_vacuum and entity.startswith('vacuum.')
    cover = _stock_cover and entity.startswith('cover.')
    stock = climate or vacuum or cover
    registry = er.async_get(hass)
    a, e = registry.async_get(anchor), registry.async_get(entity)
    if (not a or not e or a.entity_id != anchor or e.entity_id != entity or a.disabled or e.disabled
            or a.domain != 'binary_sensor' or 'habitus_zone' not in a.labels or not a.unique_id
            or not isinstance(getattr(a,'id',None),str) or not a.id
            or not isinstance(getattr(e,'id',None),str) or not e.id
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
    if cover:
        kind=state.attributes.get('device_class')
        if (not isinstance(kind,str) or kind not in READ_ONLY_COVER_CLASSES or state.state not in READ_ONLY_COVER_STATES
                or e.platform in ('group','template','switch_as_x') or 'entity_id' in state.attributes
                or any(value is not None and value!=kind for value in (getattr(e,'device_class',None),getattr(e,'original_device_class',None)))):
            return None
    if not stock and not unavailable and e.domain not in ('input_number','media_player') and state.state not in ('on','off'):
        return None
    # The plain selected workspace may list an ordinary, explicitly reported
    # stock switch for HA's own control. This is not the outlet action scope:
    # _inventory also serves departure/search, so the extra flag is UI-only.
    ordinary_stock_switch = (_workspace_stock_switch is True and _inventory is True
        and e.domain=='switch' and state.entity_id==entity and state.state in ('on','off')
        and state.attributes.get('device_class')=='switch'
        and isinstance(e.platform,str) and bool(e.platform)
        and e.platform not in ('group','template','mqtt_template','switch_as_x','universal')
        and all(value in (None,'switch') for value in (getattr(e,'device_class',None),getattr(e,'original_device_class',None)))
        and all(key not in state.attributes or state.attributes[key] is False for key in ('restored','assumed_state'))
        and 'entity_id' not in state.attributes)
    if e.domain=='switch' and state.attributes.get('device_class')!='outlet' and not ordinary_stock_switch:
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
    # Device labels can veto a conflicting scope, but only the entity's
    # own zone tag can admit a control or its workspace card.
    target_labels = e.labels | set(getattr(device(e),'labels',()))
    if _anchor_index is not None and _anchor_index[0] is registry:
        # Only the synchronous workspace inventory uses this request-local
        # index. It includes every marked row (even hidden/disabled/non-zone
        # rows), exactly like the conservative scan used by action proofs.
        owners = _anchor_index[1]
        if ('habitus_zone' in target_labels or tag not in e.labels or
                owners.get(tag,set())-{a.id} or (target_labels-{'habitus_zone',tag}) & owners.keys()):
            return None
    else:
        anchors = [x for x in registry.entities.values() if 'habitus_zone' in x.labels]
        if ('habitus_zone' in target_labels or tag not in e.labels or any(getattr(x,'id',None)!=a.id and tag in x.labels for x in anchors)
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
    # Exact current membership, read-only State; never construct a new
    # PilotSuite Binding or grant for the ordinary stock switch class.
    if ordinary_stock_switch:return None,state
    data = [tag,area.id,sorted(area.labels),features,state.attributes.get('device_class'),state.name,astate.name]
    if e.domain=='input_number':
        bounds=limits(state) or lux_limits(state) or percent_limits(state)
        if e.platform!='input_number' or not bounds:return None
        proof=(minutes_source(hass,tag,anchor,entity) if limits(state) else
               lux_source(hass,anchor,entity) if lux_limits(state) else percent_source(hass,anchor,entity))
        if not proof:return None
        data.extend([proof,bounds])
        if (_inventory and _percent_evidence is not None and state.attributes.get('unit_of_measurement')=='%'
                and isinstance(proof,dict) and isinstance(proof.get('scope'),list)
                and proof['scope'][:4]==[a.id,area.id,e.id,e.area_id]):
            _percent_evidence.append((e,proof))
    for row in (a,e):
        data.append([row.id,row.entity_id,row.platform,row.unique_id,row.device_id,row.area_id,sorted(row.labels),
                     getattr(device(row),'area_id',None), sorted(getattr(device(row),'labels',()))])
    data.append(proofs)
    revision = sha256(json.dumps(data,separators=(',',':')).encode()).hexdigest()
    return Binding(anchor,e.id,revision,entity),state


def current_afterrun(hass,user,anchor,rule,helper,path):
    """One loaded native parameter resolver for both WS UI and read-only action."""
    from .afterrun_native_scope import resolve_native_afterrun
    return resolve_native_afterrun(user,anchor,rule,helper,path,
        entity_read=lambda actor,entity:actor.permissions.check_entity(entity,POLICY_READ),
        current=lambda scope,entity:current(hass,scope,entity),
        lookup=er.async_get(hass).async_get,state_for=hass.states.get,
        linked_rule=lambda actor,bound:linked_rule(hass,actor,bound),
        minutes_source=lambda tag,scope,entity:minutes_source(hass,tag,scope,entity),
        limits=limits,whole=whole)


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


def _end_cross_zone_labels_safe(hass, anchors, entity, tag, area_id):
    """An exact unique area tag, no foreign area tag, only proven metadata."""
    labels=lr.async_get(hass)
    try:
        areas=list(ar.async_get(hass).areas.values())
        # Even an unmarked area owns its labels. Hidden/disabled anchors
        # cannot remove that ambiguity or nominate a different winner.
        owners=[area.id for area in areas if tag in area.labels]
        if owners!=[area_id]:return False
        foreign=set().union(*(area.labels for area in areas))-{'habitus_zone',tag}
        if entity.labels & foreign:return False
        shared=set().union(*(row.labels & entity.labels for row in anchors))-{'habitus_zone',tag}
        return all(labels.async_get_label(label) for label in shared)
    except (AttributeError,TypeError):
        return False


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
            or not _end_cross_zone_labels_safe(hass,anchors,e,tag,area.id)):
        return None
    st=hass.states.get(e.entity_id)
    service=e.entity_id.partition('.')[2]
    # Reserved generic script services cannot ever be selected as a native entity action.
    if (not service or service in ('turn_on','turn_off','toggle','reload')
            or not st or st.state!='off' or st.attributes.get('restored')
            or st.attributes.get('assumed_state') or not hass.services.has_service('script',service)):
        return None
    script_revision=loaded_end_script_revision(hass,e)
    if script_revision is None:return None
    # The existing grant key and Executor's final synchronous binding fence
    # now include the *loaded* script content, not merely its labels/identity.
    evidence=['loaded-end-script/1',area.id,sorted(area.labels),tag,END_LABEL,script_revision,[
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
            or not _end_cross_zone_labels_safe(hass,anchors,e,tag,area.id)):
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


def workspace_readings(hass, registry, user, anchor, only=None, *, references_only=False, overview_rows=None, overview_owner_count=None, overview_witness=None):
    a=registry.async_get(anchor)
    if not a or not a.area_id:return []
    area=ar.async_get(hass).async_get_area(a.area_id)
    labels=lr.async_get(hass)
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
    if len(tags)!=1:return []
    tag,=tags
    overview=overview_rows is not None
    if overview:
        if not references_only or not isinstance(only,(set,frozenset)) or overview_owner_count!=1:return []
    elif any(row.entity_id!=anchor and 'habitus_zone' in row.labels and tag in row.labels
             for row in registry.entities.values()):return []
    units={'temperature':{'°C','°F'},'humidity':{'%'},'illuminance':{'lx','lux'},'coverage':{'%'}}
    readings={kind:[] for kind in units}
    candidates={kind:set() for kind in units}
    explicit_candidates={kind:set() for kind in units}
    explicit_readings={kind:[] for kind in units}

    def classified(row,kind,unit):
        if unit=='%' and kind in (None,'') and ('pilotsuite_light_coverage' in row.labels
                or row.entity_id.endswith('_raumausleuchtung')):
            kind='coverage'
        if isinstance(kind,str) and kind in units and isinstance(unit,str) and unit in units[kind]:
            return kind
        return None

    for row,captured in (overview_rows if overview else ((row,None) for row in registry.entities.values())):
        if (row.domain!='sensor' or row.disabled or row.hidden_by or tag not in row.labels
                or not overview and only is not None and row.entity_id not in only
                or not overview and not user.permissions.check_entity(row.entity_id,POLICY_READ)):continue
        state=captured if overview else hass.states.get(row.entity_id)
        valid_state=state is not None and getattr(state,'entity_id',None)==row.entity_id and isinstance(getattr(state,'attributes',None),Mapping)
        attrs=state.attributes if valid_state else {}
        unit=attrs.get('unit_of_measurement')
        kind=classified(row,attrs.get('device_class'),unit)
        # Registry metadata is independent of whether the current value is
        # available. An unavailable/restored/missing reading cannot silently
        # promote a second configured reference candidate. This is still only
        # the existing authorized, class/unit-confirmed roster: unclassified
        # sensors remain individual raw cards, not guessed candidates.
        registered_class=getattr(row,'device_class',None) or getattr(row,'original_device_class',None)
        registered=classified(row,registered_class,getattr(row,'unit_of_measurement',None))
        for candidate in {kind,registered}-{None}:
            candidates[candidate].add(row.entity_id)
            if overview and row.entity_id in only:explicit_candidates[candidate].add(row.entity_id)
        # An explicit effective registry class can contradict a live axis
        # even when its registry unit is missing/unsupported. Do not ignore
        # that contradiction; same-class live conversions remain valid.
        if (not valid_state or kind is None or registered is not None and registered!=kind
                or isinstance(registered_class,str) and registered_class and registered_class!=kind):continue
        if overview:
            descriptor={'entity':row.entity_id,'kind':kind,'unit':unit}
            if kind in ('illuminance','coverage'):
                if (kind=='coverage' and attrs.get('device_class') not in (None,'')
                        or any(k in attrs and attrs[k] is not False for k in ('assumed_state','restored'))):continue
            if overview_witness is not None:
                if (row.entity_id not in overview_witness
                        or any(k in attrs and attrs[k] is not False for k in ('assumed_state','restored'))):continue
                descriptor.update(registry_id=row.id,label_id=tag)
            readings[kind].append(descriptor)
            if row.entity_id in only:explicit_readings[kind].append(descriptor)
            continue
        if not references_only and any(k in attrs and attrs[k] is not False for k in ('assumed_state','restored')):continue
        if references_only:
            if kind in ('temperature','humidity'):
                readings[kind].append({'entity':row.entity_id,'kind':kind,'unit':unit})
            continue
        try:
            value=float(state.state)
        except (ValueError,TypeError,OverflowError):continue
        if (not isfinite(value) or kind=='illuminance' and value<0
                or kind=='temperature' and value<(-273.15 if unit=='°C' else -459.67)
                or kind in ('coverage','humidity') and not 0<=value<=100):continue
        readings[kind].append({'entity':row.entity_id,'kind':kind,'value':value,'unit':unit,'name':state.name})
    # Cardinality is independent of measurement availability. Existing
    # dashboard summary restrictions ('only') and ACLs remain authoritative.
    if overview:
        out=[]
        for kind in units:
            explicit=bool(explicit_candidates[kind]) or (
                kind=='temperature' and any(ref.endswith('_temperatur') for ref in only) or
                kind=='humidity' and any(ref.endswith('_luftfeuchtigkeit') for ref in only) or
                kind=='illuminance' and any(ref.endswith(('_helligkeit','_beleuchtungsstarke')) for ref in only) or
                kind=='coverage' and any(ref.endswith('_raumausleuchtung') for ref in only))
            claims=explicit_candidates[kind] if explicit else candidates[kind]
            values=explicit_readings[kind] if explicit else readings[kind]
            if len(claims)==len(values)==1:
                origin='unique_assigned_climate' if kind in ('temperature','humidity') else 'unique_assigned_light'
                out.append({**values[0],**({'reading_origin':origin} if not explicit else {})})
        return out
    return [values[0] for kind,values in readings.items() if len(candidates[kind])==len(values)==1]



def overview_sensor_capture(config):
    return {'rows':{},'reads':0,'overflow':False,'owners':{},'identity_ok':set()} if type(config) is dict and type(config.get('views')) is list and len(config['views'])<=256 else None


def workspace_overview_measurements(hass,registry,user,zone_row,tag,refs,capture,*,witness=False):
    # Same final authorized listing pass. Spill never selects an incomplete
    # optical singleton. Ordinary explicit climate/History retains old scope.
    captured=None if capture['overflow'] else capture['rows'].get(zone_row['anchor'],[])
    if captured is None:
        return workspace_readings(hass,registry,user,zone_row['anchor'],refs,references_only=True) if refs and not witness else []
    if witness and (not isinstance(zone_row.get('visual_id'),str) or not re.fullmatch(r'registry:[a-f0-9]{32}',zone_row['visual_id'])):return []
    return workspace_readings(hass,registry,user,zone_row['anchor'],refs,references_only=True,
        overview_rows=captured,overview_owner_count=capture['owners'].get(tag,0),
        overview_witness=capture['identity_ok'] if witness else None)


def merge_unique_assigned_light_readings(direct,chosen,summary):
    """Keep explicit dashboard axes; fill only absent measured axes from the authorized singleton projection."""
    if type(direct) is not list or type(chosen) is not list or not isinstance(summary,(set,frozenset)) or any(not isinstance(ref,str) for ref in summary):return chosen
    chosen_kinds={row.get('kind') for row in chosen if type(row) is dict}
    explicit={'temperature':any(ref.endswith('_temperatur') for ref in summary),
              'humidity':any(ref.endswith('_luftfeuchtigkeit') for ref in summary),
              'illuminance':any(ref.endswith(('_helligkeit','_beleuchtungsstarke')) for ref in summary),
              'coverage':any(ref.endswith('_raumausleuchtung') for ref in summary)}
    out=list(chosen)
    for kind,units in (('temperature',('°C','°F')),('humidity',('%',)),('illuminance',('lx','lux')),('coverage',('%',))):
        if explicit[kind] or kind in chosen_kinds:continue
        rows=[row for row in direct if type(row) is dict and row.get('kind')==kind]
        if len(rows)!=1:continue
        row=rows[0];entity,value,unit,name=(row.get(k) for k in ('entity','value','unit','name'))
        if (not isinstance(entity,str) or not re.fullmatch(r'sensor\.[a-z0-9_]{1,128}',entity)
                or unit not in units or type(value) not in (int,float) or not isfinite(value)
                or kind=='temperature' and value<(-273.15 if unit=='°C' else -459.67)
                or kind=='illuminance' and value<0 or kind in ('coverage','humidity') and not 0<=value<=100
                or not isinstance(name,str) or not name.strip()
                or any(type(old) is dict and old.get('entity')==entity for old in out)):continue
        out.append({**row,'reading_origin':'unique_assigned_climate' if kind in ('temperature','humidity') else 'unique_assigned_light'})
    return out


def workspace_sensors(hass, registry, user, anchor, *, exclusive=False, comparison_rows=None, original_claims=None, sensor_report_rows=None):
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
        measurement={'entity':row.entity_id,'name':name[:120],'state':value[:96] if isinstance(value,str) else 'unknown',
                     'unit':unit[:16] if isinstance(unit,str) else None}
        # Only closed, nonsecret measurement metadata from this already-read
        # authorized HA state. Units alone cannot establish cumulative energy.
        if row.domain=='sensor':
            # Retain registry-known candidate dimensions independently of
            # current State attributes; never replace the displayed live unit.
            dimensions={'W':'power','kW':'power','Wh':'energy','kWh':'energy'}
            registered_unit=getattr(row,'unit_of_measurement',None)
            registered_class=getattr(row,'device_class',None) or getattr(row,'original_device_class',None)
            registered_dimension=dimensions.get(registered_unit) if isinstance(registered_unit,str) else None
            live_dimension=dimensions.get(unit) if isinstance(unit,str) else None
            declared_dimension=registered_class if registered_class in ('power','energy') else None
            candidates={registered_dimension,declared_dimension}-{None}
            live_class=attrs.get('device_class')
            live_declared=live_class if live_class in ('power','energy') else None
            # A recognized energy/power unit cannot erase an explicitly
            # incompatible live device class into a genuinely classless value.
            # Keep the existing affected dimension(s) as ambiguous; export no
            # additional raw class metadata.
            live_conflict=live_dimension is not None and live_class not in (None,'',live_dimension)
            if candidates or live_conflict:
                # A known opposite live class is an additional conflicting
                # candidate, even without effective registry metadata.
                measurement['energy_candidate_dimensions']=sorted(candidates|({live_declared}-{None})|({live_dimension}-{None}))
            if (live_conflict or len(candidates)>1 or live_dimension is not None and candidates and live_dimension not in candidates
                    or candidates and live_declared is not None and candidates!={live_declared}
                    or isinstance(registered_class,str) and registered_class and
                        any(registered_class!=kind for kind in candidates|({live_dimension}-{None}))
                    or declared_dimension is not None and attrs.get('device_class') not in (None,'',declared_dimension)):
                measurement['energy_candidate_conflict']=True
        if row.domain=='sensor' and state is not None and getattr(state,'entity_id',None)==row.entity_id:
            kind=attrs.get('device_class');registered=getattr(row,'device_class',None) or getattr(row,'original_device_class',None)
            registered_unit=getattr(row,'unit_of_measurement',None);state_class=attrs.get('state_class')
            units={'water':('m³','L','ft³','CCF','MCF','gal'),'volume_flow_rate':('m³/h','m³/min','m³/s','ft³/min','L/h','L/min','L/s','gal/h','gal/min','gal/d','mL/s')}
            classes={'water':('total','total_increasing'),'volume_flow_rate':('measurement',)}
            if (isinstance(kind,str) and kind in units and registered in (None,'',kind)
                    and unit in units[kind] and registered_unit in (None,'',unit) and state_class in classes[kind]
                    and all(key not in attrs or attrs[key] is False for key in ('restored','assumed_state'))
                    and isinstance(state.state,str) and len(state.state)<=96
                    and re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?\d+)?',state.state)
                    and isfinite(float(state.state)) and (kind!='water' or float(state.state)>=0)):
                measurement['water_meter_observation']={'kind':kind,'unit':unit,'state_class':state_class}
        if row.domain=='sensor' and unit in ('W','kW','Wh','kWh'):
            for device_class in ('power','energy'):
                if attrs.get('device_class')==device_class:measurement['device_class']=device_class
            for state_class in ('measurement','total','total_increasing'):
                if attrs.get('state_class')==state_class:measurement['state_class']=state_class
        items.append(measurement)
        if (original_claims is not None and state is not None and state.entity_id==row.entity_id
                and isinstance(value,str) and value.strip() and value not in ('unknown','unavailable')
                and all(key not in attrs or attrs[key] is False for key in ('assumed_state','restored'))):
            original_claims.append((row.entity_id,row.id,row.device_id))
        if comparison_rows is not None and row.domain=='sensor':comparison_rows.append((row,state))
        if sensor_report_rows is not None:sensor_report_rows.append((row,state))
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


def visual_instance_metadata(hass, user, listing):
    """Optional browser-only scope, never initialize or expose Core's UUID."""
    # Exact reviewed Core contract: instance_id.DATA_KEY is the singleton
    # cache key and singleton replaces its in-progress Future with a string.
    # Unknown versions/layouts are neutral until separately reviewed.
    # https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/helpers/instance_id.py
    # https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/helpers/singleton.py
    # Both files are byte-identical in the genuine .12.3 package.
    if CORE_VERSION not in ('2026.12.2','2026.12.3') or getattr(ha_instance_id,'DATA_KEY',None)!='core.uuid':
        return {}
    if getattr(user,'is_admin',None) is not True or getattr(user,'is_active',None) is not True or getattr(user,'system_generated',None) is not False:
        return {}
    actor=getattr(user,'id',None)
    if not isinstance(actor,str) or not re.fullmatch(r'[a-zA-Z0-9._-]{1,128}',actor):
        return {}
    # Listing already contains only the principal's readable zone anchors.
    if not listing.get('visual_id') and not any(row.get('visual_id') for row in listing.get('zones',())):
        return {}
    try:
        cached=hass.data.get(ha_instance_id.DATA_KEY)
    except (AttributeError,TypeError):
        return {}
    if type(cached) is not str or not re.fullmatch(r'[0-9a-f]{32}',cached):
        return {}
    digest=sha256(('pilotsuite.brain-anatomy.instance.v1\0'+cached+'\0'+actor).encode()).hexdigest()
    return {'visual_instance_id':digest}


def workspace_listing(hass, registry, user, anchor, *, weather_claims=None, weather_candidates=None, atmosphere_claims=None, atmosphere_intent="rain_atmosphere", include_helper_identities=False, comparison_sources=None, include_device_original_identities=False, sensor_report_sources=None, scene_aftercheck_claims=None, schedule_sources=None, overview_sensor_rows=None, include_ordinary_stock_switches=False):
    if weather_claims is not None:
        from .house_weather_observation import WEATHER_LABEL
    def readable(entity):
        return user.permissions.check_entity(entity,POLICY_READ)
    anchors={}
    visual_claims={}
    entity_claims={}
    anchor_owners={}
    marked_binary_rows=[]
    for row in registry.entities.values():
        # Direct reserved reference claims collected during the same registry
        # pass, including inaccessible/disabled duplicates. No HA State read.
        if weather_claims is not None and len(weather_claims)<2 and WEATHER_LABEL in row.labels:
            weather_claims.append(row)
        # Deliberate admin Settings only; no candidate State reads.
        # Cap authorized registry choices, never count unreadable rows.
        if (weather_candidates is not None and len(weather_candidates)<129 and row.domain=='weather'
                and not row.disabled and not row.hidden_by and readable(row.entity_id)):
            weather_candidates.append(row)
        # Presentation identity only, from this already available registry
        # snapshot. An ambiguous/corrupt ID never chooses a winner.
        registry_id=getattr(row,'id',None)
        if overview_sensor_rows is not None and 'habitus_zone' in row.labels:
            for tag in row.labels-{'habitus_zone'}:
                overview_sensor_rows['owners'][tag]=overview_sensor_rows['owners'].get(tag,0)+1
        if anchor is not None and 'habitus_zone' in row.labels:
            # Unknown or unhashable owner identity must remain a conflicting
            # marking, not crash the inventory or disappear from ownership.
            owner=registry_id if isinstance(registry_id,str) and registry_id else object()
            for tag in row.labels-{'habitus_zone'}:
                anchor_owners.setdefault(tag,set()).add(owner)
        visual=registry_id if isinstance(registry_id,str) and re.fullmatch(r'[0-9a-f]{32}',registry_id) else None
        if visual:
            visual_claims[visual]=visual_claims.get(visual,0)+1
        entity_claims[row.entity_id]=entity_claims.get(row.entity_id,0)+1
        if row.domain!='binary_sensor' or 'habitus_zone' not in row.labels:continue
        # Preserve *all* marked binary rows, including hidden/disabled and
        # unreadable competing owners. Reuse only inside this synchronous
        # listing; later scope rechecks build a new list.
        marked_binary_rows.append(row)
        if row.disabled or row.hidden_by or not readable(row.entity_id):
            continue
        state=hass.states.get(row.entity_id)
        caps=state.attributes if state else {}
        if (caps.get('device_class') or getattr(row,'device_class',None)
                or getattr(row,'original_device_class',None)) not in ('occupancy','presence'):
            continue
        value=state.state if state and state.state in ('on','off') and not (
            caps.get('restored') or caps.get('assumed_state')) else 'unknown'
        anchors[row.entity_id]={'name':state.name if state else row.entity_id,'state':value,
                                **({'visual_id':'registry:'+visual} if visual else {})}
    for entity,entry in anchors.items():
        visual=entry.get('visual_id')
        if visual and (visual_claims[visual.removeprefix('registry:')]!=1 or entity_claims[entity]!=1):
            entry.pop('visual_id')
    if len(anchors)>128 or (anchor is not None and anchor not in anchors):
        return None
    if anchor is None:
        # Overview state is offered only for one explicit zone label and a
        # matching HA area, not from names, switch state or group guesses.
        areas=ar.async_get(hass);devices=dr.async_get(hass);labels=lr.async_get(hass)
        tag_owners={}
        media_veto=set()
        for row in marked_binary_rows:
            if not row.area_id and row.device_id:
                media_veto.update(inherited_media_veto_tags(row,areas.async_get_area,devices.async_get,labels.async_get_label))
            area=areas.async_get_area(row.area_id) if row.area_id else None
            if area:
                for tag in (row.labels & area.labels)-{'habitus_zone'}:
                    if labels.async_get_label(tag):
                        tag_owners.setdefault(tag,[]).append(row.entity_id)
        speakers={};windows={}
        contested=set()
        for row in registry.entities.values():
            if (overview_sensor_rows is not None and len(anchors)<=32 and row.domain=='sensor'
                    and not row.disabled and not row.hidden_by and readable(row.entity_id)):
                capture=overview_sensor_rows
                if capture['overflow']:continue
                tags=row.labels & tag_owners.keys()
                owners={tag_owners[tag][0] for tag in tags if len(tag_owners[tag])==1 and tag_owners[tag][0] in anchors and capture['owners'].get(tag)==1}
                groups=capture['rows']; active=[]
                for owner in owners:
                    group=groups.setdefault(owner,[])
                    if group is None:continue
                    if len(group)>=128:groups[owner]=None
                    else:active.append(group)
                if active:
                    if capture['reads']>=1024:
                        capture['overflow']=True;groups.clear();capture['identity_ok'].clear();continue
                    state=hass.states.get(row.entity_id);capture['reads']+=1
                    if (isinstance(getattr(row,'id',None),str) and re.fullmatch(r'[a-f0-9]{32}',row.id)
                            and visual_claims.get(row.id)==1 and entity_claims.get(row.entity_id)==1):
                        capture['identity_ok'].add(row.entity_id)
                    for group in active:group.append((row,state))
                continue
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
                if row.domain=='media_player' and media_veto and media_veto.intersection(row.labels | area.labels):
                    contested.add(row.entity_id)
        zones=[{'anchor':key,**state,'players':[eid for eid in sorted(speakers.get(key,()))[:16] if eid not in contested],
                'windows':sorted(windows.get(key,()))[:32]} for key,state in anchors.items()]
        return {'zones':sorted(zones,key=lambda row:(row['name'].casefold(),row['anchor']))}
    anchor_index=(registry,anchor_owners)
    members=[]
    helper_claims=[]
    device_original_claims=[]
    ordinary_device_members={}
    thermostats=[]
    vacuums=[]
    covers=[]
    scenes=[]
    dry_scenes=[]
    atmosphere_tag=None;atmosphere_marker=None
    if atmosphere_claims is not None:
        from .house_weather_observation import INTENT_SCENE_LABELS
        atmosphere_marker=INTENT_SCENE_LABELS.get(atmosphere_intent,(None,None))[0]
        owner=registry.async_get(anchor)
        device=dr.async_get(hass).async_get(owner.device_id) if owner and owner.device_id else None
        area=ar.async_get(hass).async_get_area(owner.area_id or getattr(device,'area_id',None)) if owner else None
        labels=lr.async_get(hass)
        tags={tag for tag in owner.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
        if len(tags)==1 and anchors[anchor].get('visual_id') and not getattr(device,'disabled_by',None):
            tag=next(iter(tags))
            if anchor_owners.get(tag)=={owner.id}:atmosphere_tag=tag
    # Count even unreadable competing marked helpers during this same final scan.
    target_candidates=0
    zone_id=anchors[anchor].get('visual_id','').removeprefix('registry:')
    schedule_rows=[]
    schedule_owner=registry.async_get(anchor) if schedule_sources is not None else None
    for row in registry.entities.values() if anchors[anchor]['state']!='unknown' else ():
        if schedule_sources is not None and row.domain=='schedule' and len(schedule_rows)<17 and schedule_owner and (row.labels & (schedule_owner.labels-{'habitus_zone'})) and readable(row.entity_id):
            schedule_rows.append(row)
        # Optional deliberate preview only: count direct claims including
        # denied/disabled/malformed selected-zone rows in the existing pass.
        if (atmosphere_tag is not None and atmosphere_marker is not None and len(atmosphere_claims)<2
                and {atmosphere_tag,atmosphere_marker}<=row.labels):
            atmosphere_claims.append(row)
        if row.domain=='scene' and SCENE_LABEL in row.labels and (target:=native_scene(hass,anchor,row.entity_id,user)):
            binding,state,leaves=target
            scenes.append({'entity':row.entity_id,'name':state.name,'revision':binding.revision,'targets':len(leaves)})
            if scene_aftercheck_claims is not None:scene_aftercheck_claims.append((row,binding,state,leaves))
            if len(scenes)>32:return None
        elif row.domain=='scene' and SCENE_LABEL in row.labels and row.platform=='homeassistant':
            if (dry:=mixed_scene_dry(hass,anchor,row.entity_id,user)):
                dry_scenes.append(dry[0])
                if len(dry_scenes)>32:return None
        if (row.domain=='vacuum' and readable(row.entity_id)
                and user.permissions.check_entity(row.entity_id,POLICY_CONTROL)
                and (target:=current(hass,anchor,row.entity_id,_stock_vacuum=True,_anchor_index=anchor_index))):
            binding,state=target
            features=state.attributes.get('supported_features',0)
            actions=[op for op,feature in VACUUM_ACTIONS.items() if features & feature and hass.services.has_service('vacuum',op)]
            vacuums.append({'entity':row.entity_id,'name':state.name,'state':state.state,'revision':binding.revision,'actions':actions})
            if len(vacuums)>32:return None
        if (row.domain=='climate' and readable(row.entity_id)
                and user.permissions.check_entity(row.entity_id,POLICY_CONTROL)
                and (target:=current(hass,anchor,row.entity_id,_stock_climate=True,_anchor_index=anchor_index))
                and target[1].attributes.get('supported_features',0) & 3):
            thermostats.append({'entity':row.entity_id,'name':target[1].name,'revision':target[0].revision})
            if sensor_report_sources is not None:sensor_report_sources.setdefault('climate_claims',[]).append((row,target[0],target[1]))
            if len(thermostats)>32:return None
        if (row.domain=='cover' and readable(row.entity_id)
                and (target:=current(hass,anchor,row.entity_id,_stock_cover=True,_anchor_index=anchor_index))):
            binding,state=target
            position=state.attributes.get('current_position')
            covers.append({'entity':row.entity_id,'name':state.name,'kind':state.attributes['device_class'],
                'state':state.state,'position':position if type(position) is int and 0<=position<=100 else None,
                'revision':binding.revision,'original':bool(user.permissions.check_entity(row.entity_id,POLICY_CONTROL))})
            if len(covers)>32:return None
        evidence=None
        if (sensor_report_sources is not None and row.domain=='input_number' and PERCENT_ROLE in row.labels
                and any(zone_id in anchor_owners.get(tag,()) for tag in row.labels)):
            target_candidates+=1
            if target_candidates==1:evidence=[]
        if row.domain in DOMAINS and readable(row.entity_id) and (result:=current(hass,anchor,row.entity_id,_inventory=True,_anchor_index=anchor_index,
                **({'_percent_evidence':evidence} if evidence is not None else {}),
                **({'_workspace_stock_switch':True} if include_ordinary_stock_switches is True else {}))):
            member={'entity':row.entity_id,'name':result[1].name}
            members.append(member)
            # Passive grouping hint for the already admitted plain admin
            # inventory only. Never include a wrapper/group, unreliable
            # State, or a guessed physical identity.
            if (include_ordinary_stock_switches is True and user.is_admin is True
                    and not include_helper_identities and not include_device_original_identities
                    and row.domain in ('light','switch') and isinstance(row.platform,str) and row.platform
                    and row.platform not in ('group','template','mqtt_template','switch_as_x','universal')
                    and row.disabled is False and row.hidden_by is None and row.entity_category is None
                    and type(row.id) is str and re.fullmatch(r'[0-9a-f]{32}',row.id)
                    and type(row.device_id) is str and re.fullmatch(r'[0-9a-f]{32}',row.device_id)
                    and result[1].entity_id==row.entity_id and result[1].state in ('on','off')
                    and 'entity_id' not in result[1].attributes
                    and all(key not in result[1].attributes or result[1].attributes[key] is False for key in ('restored','assumed_state'))
                    and (result[0] is None or result[0].zone_id==anchor and result[0].member_id==row.entity_id and result[0].registry_id==row.id)):
                ordinary_device_members[row.entity_id]=(member,row,row.id,row.device_id,result[1],row.platform)
            if evidence and evidence[0][0] is row:
                binding,sample=result
                proof=evidence[0][1]
                target=project_percent_trigger(proof,helper=row.entity_id,attrs=dict(sample.attributes),
                    observed=sample.state,binding_revision=binding.revision)
                # Same consumer ACL as linked_percent_rule, without resolving a second time.
                if (target and proof['scope'][0]==zone_id and binding.zone_id==anchor
                        and binding.member_id==getattr(sample,'entity_id',None)==row.entity_id
                        and binding.registry_id==row.id and all(readable(entity) for entity in proof['consumers'])
                        and all(k not in sample.attributes or sample.attributes[k] is False for k in ('restored','assumed_state'))):
                    sensor_report_sources['target_claim']=(row,binding,target['percent'])
            if (include_helper_identities and row.domain in ('input_boolean','input_number')
                    and row.platform==row.domain and MANUAL_LIGHTING_LABEL not in row.labels
                    and result[0].zone_id==anchor and result[0].member_id==row.entity_id
                    and result[0].registry_id==row.id and result[1].entity_id==row.entity_id):
                helper_claims.append((row.entity_id,row.id))
            if (include_device_original_identities and row.domain in ('light','switch','fan')
                    and result[0] is not None and result[0].zone_id==anchor and result[0].member_id==row.entity_id
                    and result[0].registry_id==row.id and result[1].entity_id==row.entity_id
                    and result[1].state not in ('unknown','unavailable')
                    and all(key not in result[1].attributes or result[1].attributes[key] is False for key in ('assumed_state','restored'))):
                device_original_claims.append((row.entity_id,row.id,row.device_id))
            if len(members)>128:
                return None
    # Label membership is separate from controls and physical location.
    areas=ar.async_get(hass);devices=dr.async_get(hass);labels=lr.async_get(hass)
    ownership={};eligible=set()
    if labels.async_get_label('habitus_zone'):
        for row in marked_binary_rows:
            device=devices.async_get(row.device_id) if row.device_id else None
            area_id=row.area_id or getattr(device,'area_id',None)
            area=areas.async_get_area(area_id) if area_id else None
            keys={key for key in row.labels & area.labels
                  if key!='habitus_zone' and labels.async_get_label(key)} if area else set()
            for key in keys:
                ownership.setdefault(key,set()).add(row.entity_id)
            if len(keys)==1 and row.entity_id in anchors and not getattr(device,'disabled_by',None):
                eligible.add(row.entity_id)
    if schedule_sources is not None:
        owner=registry.async_get(anchor)
        tags={key for key,claim in ownership.items() if claim=={anchor}} if anchor in eligible else set()
        schedule_sources['context']=(schedule_rows,anchor_owners,tags,entity_claims,visual_claims,owner)
    direct_membership=project_zone_label_membership(registry.entities.values(),anchor=anchor,
        tag_owners=ownership,readable_anchors=eligible,can_read=readable)
    # Reuse the exact existing passive Original projection's row, State and
    # parent lookups. Observation only; no new HA or registry read, no change
    # to the closed Original receipt or to the deep action/device roster.
    seen_rows={};seen_states={};seen_devices={}
    def observe_lookup(lookup,claims,seen):
        def read(key):
            value=lookup(key)
            if key in claims:
                if key in seen and seen[key] is not value:seen[key]=None
                else:seen.setdefault(key,value)
            return value
        return read
    if ordinary_device_members:
        device_keys={claim[3] for claim in ordinary_device_members.values()}
        original_registry=observe_lookup(registry.async_get,ordinary_device_members,seen_rows)
        original_state=observe_lookup(hass.states.get,ordinary_device_members,seen_states)
        original_device=observe_lookup(devices.async_get,device_keys,seen_devices)
    else:
        original_registry,original_state,original_device=registry.async_get,hass.states.get,devices.async_get
    original_inventory=project_workspace_originals(direct_membership,anchor=anchor,registry_get=original_registry,
        state_get=original_state,device_lookup=original_device,can_read=readable,
        entity_counts=entity_claims,registry_counts=visual_claims)
    if ordinary_device_members and original_inventory['truncated'] is False:
        assignments={item['entity']:item['label_ids'][0] for item in direct_membership['items']
                     if item['relation']=='assignment' and len(item['label_ids'])==1}
        for original in original_inventory['items']:
            entity=original['entity'];claim=ordinary_device_members.get(entity)
            if claim is None or original['relation']!='assignment':continue
            member,row,identity,device_id,sample,platform=claim
            parent=seen_devices.get(device_id);tag=assignments.get(entity)
            if (original['registry_id']==identity and entity_claims.get(entity)==1 and visual_claims.get(identity)==1
                    and seen_rows.get(entity) is row and seen_states.get(entity) is sample
                    and row.id==identity and row.entity_id==entity and row.device_id==device_id and row.platform==platform
                    and row.disabled is False and row.hidden_by is None and row.entity_category is None
                    and sample.entity_id==entity and sample.state in ('on','off') and 'entity_id' not in sample.attributes
                    and all(key not in sample.attributes or sample.attributes[key] is False for key in ('restored','assumed_state'))
                    and isinstance(row.labels,(set,frozenset)) and isinstance(tag,str) and tag in row.labels
                    and zone_id and anchor_owners.get(tag)=={zone_id}
                    and parent is not None and parent.id==device_id and parent.disabled_by is None
                    and getattr(parent,'entry_type',None) is None and isinstance(parent.labels,(set,frozenset))
                    and all(isinstance(label,str) for label in row.labels|parent.labels)
                    and 'habitus_zone' not in row.labels|parent.labels
                    and not ((row.labels|parent.labels)-{tag}) & anchor_owners.keys()):
                member['device_id']=device_id
    lighting=lighting_preferences(hass,registry,anchor,members)
    if comparison_sources is not None:comparison_sources.update(rows=[],ids=visual_claims,entities=entity_claims)
    sensor_kwargs={} if comparison_sources is None else {'comparison_rows':comparison_sources['rows']}
    if include_device_original_identities:sensor_kwargs['original_claims']=device_original_claims
    if sensor_report_sources is not None:
        sensor_report_sources.update(rows=[],ids=visual_claims,entities=entity_claims,program_owners=anchor_owners,
                                     target_candidates=target_candidates)
        sensor_report_sources.setdefault('climate_claims',[])
        sensor_kwargs['sensor_report_rows']=sensor_report_sources['rows']
    sensors=workspace_sensors(hass,registry,user,anchor,**sensor_kwargs)
    device_originals=project_device_original_identities(anchor,anchors[anchor].get('visual_id') if anchors[anchor]['state']!='unknown' else None,members,sensors,device_original_claims,
        registry_lookup=registry.async_get,device_lookup=devices.async_get,area_rows=areas.areas.values(),
        valid_label=labels.async_get_label,can_read=readable,anchor_owners=anchor_owners,
        entity_counts=entity_claims,registry_counts=visual_claims) if include_device_original_identities else None
    return {'zone':anchors[anchor]['name'],'presence':anchors[anchor]['state'],
            **({'visual_id':anchors[anchor]['visual_id']} if 'visual_id' in anchors[anchor] else {}),
            'readings':workspace_readings(hass,registry,user,anchor),
            'sensors':sensors,
            **({'device_original_identities':device_originals} if device_originals is not None else {}),
            'label_membership':direct_membership,
            'original_inventory':original_inventory,
            **({'helper_original_identities':project_direct_helper_original_identities(anchor,getattr(registry.async_get(anchor),'id',None),members,direct_membership,helper_claims)}
               if include_helper_identities else {}),
            'lighting_preferences':lighting,
            'thermostats':sorted(thermostats,key=lambda row:(row['name'].casefold(),row['entity'])),
            'vacuums':sorted(vacuums,key=lambda row:(row['name'].casefold(),row['entity'])),
            'covers':sorted(covers,key=lambda row:(row['name'].casefold(),row['entity'])),
            'scenes':sorted(scenes,key=lambda row:(row['name'].casefold(),row['entity'])),
            **({'dry_scenes':sorted(dry_scenes,key=lambda row:(row['name'].casefold(),row['entity']))} if dry_scenes else {}),
            'members':sorted(members,key=lambda row:(row['name'].casefold(),row['entity']))}


async def route_assignments(hass,user):
    registry=er.async_get(hass)
    overview=workspace_listing(hass,registry,user,None)
    if overview is None:return None
    zones=overview.get('zones',[])
    if len(zones)>24:return None
    assignments={}
    duplicates=set()
    for row in zones:
        anchor=row['anchor']
        inputs=workspace_sensors(hass,registry,user,anchor,exclusive=True)
        if inputs.get('truncated'):return None
        eligible=set()
        for item in inputs['items']:
            entity=item['entity']
            entry=registry.async_get(entity)
            state=hass.states.get(entity)
            if (entry and entry.domain=='binary_sensor' and
                    ((state.attributes.get('device_class') if state else None)
                     or entry.device_class or entry.original_device_class) in ('motion','occupancy','presence')):
                eligible.add(entity)
        if not eligible:continue
        rooms,_,_,_=await existing_subrooms(hass,registry,anchor,{'sensors':inputs},user)
        for entity in eligible:
            if entity in assignments:
                duplicates.add(entity);continue
            names={room['name'] for room in rooms if entity in room['entities']}
            assignments[entity]=Place(anchor,next(iter(names)) if len(names)==1 else '')
    return {k:v for k,v in assignments.items() if k not in duplicates} if len(assignments)<=48 else None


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
        if row.domain!='scene' and tag not in row.labels:continue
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


def native_passive_timer_helpers(hass,registry,registry_rows,anchor,user,*,captured_states=None,identities_out=None):
    """Exact loaded stock Timer identity on the two reviewed Core versions."""
    if (CORE_VERSION not in ('2026.12.2','2026.12.3') or not user
            or user.is_active is not True or user.system_generated is not False):
        return None
    from homeassistant.components.timer import TimerData
    from homeassistant.components.timer.const import DATA_TIMER
    from homeassistant.components.timer.entity import Timer
    from .parameters import native_component
    from .brain_device_scope import project_passive_timer_helpers
    component=native_component(hass,'timer')
    runtime_data=hass.data.get(DATA_TIMER)
    if component is None or type(runtime_data) is not TimerData or runtime_data.component is not component:
        return None
    def stock_timer_matches(row,sample):
        loaded=component.get_entity(row.entity_id)
        return (type(loaded) is Timer and loaded.hass is hass
                and loaded.entity_id==row.entity_id and loaded.unique_id==row.unique_id
                and loaded.registry_entry is row and registry.async_get(row.entity_id) is row
                and loaded.available is True and loaded.state==sample.state
                and (captured_states is not None or hass.states.get(row.entity_id) is sample))
    return project_passive_timer_helpers(anchor,registry_rows,ar.async_get(hass).areas.values(),
        registry_lookup=registry.async_get,valid_label=lr.async_get(hass).async_get_label,
        can_read=lambda entity:user.permissions.check_entity(entity,POLICY_READ),
        # The selected live proof supplies the very State it read in the
        # synchronous projector. No await or second State.get intervenes.
        state_lookup=hass.states.get if captured_states is None else captured_states.get,
        stock_timer_matches=stock_timer_matches,identities_out=identities_out)


def workspace_rule_parameters(hass,user,anchor,members,*,rule_filter=None):
    """Reuse the reviewed original-helper projection in UI and response actions."""
    rows=[]
    for helper in members:
        entity=helper['entity']
        if not entity.startswith('input_number.') or not user.permissions.check_entity(entity,POLICY_READ):
            continue
        target=current(hass,anchor,entity)
        if not target:continue
        binding,state=target
        lux_grid=lux_limits(state)
        percent_grid=percent_limits(state)
        lux=linked_lux_rule(hass,user,binding) if lux_grid else None
        percent=linked_percent_rule(hass,user,binding) if percent_grid else None
        owner=((lux[0] if lux else None) if lux_grid else
               (percent['owner'] if percent else None) if percent_grid else linked_rule(hass,user,binding))
        if not owner or (rule_filter is not None and owner!=rule_filter) or not user.permissions.check_entity(owner,POLICY_READ):
            continue
        rule=hass.states.get(owner)
        if not rule or rule.state!='on':continue
        item={'entity':entity,'name':state.name,'rule':owner,'rule_name':rule.name}
        if lux:
            detail=project_lux_condition(lux,helper=entity,attrs=dict(state.attributes),
                observed=state.state,binding_revision=binding.revision)
            if detail:item.update(detail)
        elif percent:
            detail=project_percent_trigger(percent,helper=entity,attrs=dict(state.attributes),
                observed=state.state,binding_revision=binding.revision)
            if detail:item.update(detail)
        elif limits(state) and not percent_grid:
            # linked_rule has proved the exact native minutes template and inputs.
            item.update(kind='afterrun_minutes',minutes=int(float(state.state)),
                        step_paths=['action/0/choose/0/sequence/0','action/1/then/0'])
        if rule_filter is not None:item['_selected_binding_revision']=binding.revision
        rows.append(item)
    return rows


def native_brain_trace_bindings(hass,registry,user,anchor,*,inventory=None,rule_states=None):
    """Resolve existing direct, read-scoped zone inputs and native rules."""
    from .brain_provenance import bind_native_scope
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
    all_anchors=inventory['anchors'] if inventory is not None else [e for e in registry.entities.values() if 'habitus_zone' in e.labels]
    if any(e.entity_id!=anchor and tag in e.labels for e in all_anchors):return None
    foreign=set().union(*(e.labels for e in all_anchors if e.entity_id!=anchor))-{'habitus_zone'}
    sensors={anchor}
    result={}
    for e in (inventory['by_tag'].get(tag,()) if inventory is not None else registry.entities.values()):
        if tag not in e.labels or e.disabled or e.hidden_by or bool(foreign & e.labels):continue
        if e.domain in ('sensor','binary_sensor') and e.entity_id!=anchor:sensors.add(e.entity_id)
        if e.domain=='automation' and e.platform=='automation' and e.unique_id:
            st=hass.states.get(e.entity_id)
            if st and st.attributes.get('id')==e.unique_id:
                result[e.entity_id]=e.unique_id
                # Preserve the already-read current state for synchronous live
                # projection only; historical bindings are deliberately unchanged.
                if rule_states is not None:rule_states[e.entity_id]=st
    if len(result)>64 or len(sensors)>512:return None
    matched={key:binding for key,uid in result.items() if (binding:=bind_native_scope(
        user,anchor,key,uid,sensors,result,read_policy=POLICY_READ))}
    return matched


def native_rule_context_snapshot(hass,user,anchor,rule):
    """Current exact loaded reviewed parameter facts, plus private revision evidence."""
    registry=er.async_get(hass)
    if len(registry.entities)>20000:return None
    listing=workspace_listing(hass,registry,user,anchor)
    if not listing or listing.get('presence') not in ('on','off') or not isinstance(listing.get('visual_id'),str):return None
    scoped=native_brain_trace_bindings(hass,registry,user,anchor)
    binding=scoped.get(rule) if scoped is not None else None
    rule_row=registry.async_get(rule);rule_state=hass.states.get(rule)
    if (binding is None or rule_row is None or rule_state is None or rule_state.state!='on'
            or rule_state.attributes.get('restored') or rule_state.attributes.get('assumed_state')
            or not isinstance(getattr(rule_row,'id',None),str) or not rule_row.id):return None
    rows=workspace_rule_parameters(hass,user,anchor,listing['members'],rule_filter=rule)
    out=[];revisions=[];seen=set()
    for row in rows:
        kind=row.get('kind')
        if kind not in ('afterrun_minutes','lux_condition','percent_trigger'):continue
        helper=row['entity'];revision=row['_selected_binding_revision']
        if (helper in seen or not isinstance(revision,str) or not re.fullmatch(r'[a-f0-9]{64}',revision)):return None
        seen.add(helper)
        if kind=='afterrun_minutes':
            value=row['minutes'];unit='min'
            relation={'timer_start_paths':row['step_paths']}
        elif kind=='lux_condition':
            value=row['lx'];unit='lx'
            relation={'condition_sensor':row['condition_sensor'],'condition_bound':row['condition_bound'],
                      'condition_index':row['condition_index'],'condition_scope':'global'}
        else:
            value=row['percent'];unit='%';relation={'role':'state_trigger'}
        if type(value) not in (int,float) or not isfinite(value):return None
        out.append({'helper':helper,'kind':kind,'value':value,'unit':unit,**relation})
        revisions.append((helper,revision,row.get('config_revision')))
    if not 1<=len(out)<=16:return None
    return ({'status':'configured','coverage':'reviewed_parameters_only','rule':rule,'enabled':True,
             'parameters':sorted(out,key=lambda item:item['helper'])},
            (listing.get('visual_id'),rule_row.id,binding,tuple(sorted(revisions))))


def native_rule_stop_scope(hass,user,session,anchor,rule,bindings=None):
    """Current literal rule and exact member identities for this authenticated session."""
    from .brain_provenance import literal_global_condition_parts
    from .automation_yaml import revision
    from .parameters import native_component
    from .native_automation_identity import native_automation_identity
    from homeassistant.components.automation.entity import AutomationEntity
    if CORE_VERSION not in ('2026.12.2','2026.12.3') or not user or not user.is_admin or not isinstance(session,str) or not session:return None
    registry=er.async_get(hass)
    if len(registry.entities)>20000:return None
    identity=native_automation_identity(hass,user,anchor,rule)
    if not identity:return None
    bindings=native_brain_trace_bindings(hass,registry,user,anchor) if bindings is None else bindings
    binding=bindings.get(rule) if bindings else None
    runtime=native_component(hass,'automation')
    loaded=runtime.get_entity(rule) if runtime else None
    state=hass.states.get(rule)
    if (binding is None or type(loaded) is not AutomationEntity or loaded.unique_id!=binding.native_rule_id
            or not state or state.state!='on' or state.attributes.get('restored') or state.attributes.get('assumed_state')):return None
    parts=literal_global_condition_parts(loaded.raw_config)
    if not parts:return None
    trigger,condition=parts
    inputs={trigger['entity_id'],condition['entity_id']}
    if not inputs<=binding.inputs:return None
    rows=[]
    for entity in sorted({anchor,rule,*inputs}):
        row=registry.async_get(entity)
        if (not row or row.entity_id!=entity or row.disabled or row.hidden_by or not row.id or not row.unique_id
                or not hass.states.get(entity) or not user.permissions.check_entity(entity,POLICY_READ)):return None
        device=dr.async_get(hass).async_get(row.device_id) if row.device_id else None
        if row.device_id and (not device or device.disabled_by):return None
        area=ar.async_get(hass).async_get_area(row.area_id or getattr(device,'area_id',None))
        rows.append((entity,row.id,row.unique_id,row.platform,row.area_id,row.device_id,sorted(row.labels),
                     getattr(device,'area_id',None),sorted(getattr(device,'labels',())),area.id if area else None,sorted(area.labels) if area else ()))
    try:proof=revision((identity,session,rows,revision(loaded.raw_config)))
    except (ValueError,TypeError):return None
    return proof,loaded,binding,condition['entity_id']


def bounded_native_trace_runs(hass,binding):
    """Newest 24 traces for an already resolved exact native rule binding."""
    from itertools import islice
    from homeassistant.components.trace.const import DATA_TRACE
    bucket=hass.data[DATA_TRACE].get('automation.'+binding.native_rule_id)
    # O(1) newest-first iterator; never traverse unbounded retained or
    # not-triggered trace history, even when stored_traces is large.
    return islice(reversed(bucket.runs.values()),24) if bucket else ()


def recent_native_trace_candidates(hass,bindings,earliest,newest):
    """Bound Core trace inspection; candidates alone never prove a device action."""
    from homeassistant.util import dt as dt_util
    candidates=[]
    for name,binding in bindings.items():
        # Core's last_triggered is a budget hint only, never evidence of a match.
        state=hass.states.get(name)
        latest=state.attributes.get('last_triggered') if state else None
        if isinstance(latest,str):latest=dt_util.parse_datetime(latest)
        if not getattr(latest,'tzinfo',None) or not earliest<=latest<=newest:continue
        for candidate in bounded_native_trace_runs(hass,binding):
            run=candidate.as_short_dict()
            started=run.get('timestamp',{}).get('start')
            if isinstance(started,str):started=dt_util.parse_datetime(started)
            if (getattr(started,'tzinfo',None) and earliest<=started<=newest
                    and run.get('script_execution')=='finished'):
                candidates.append((started,name,run.get('run_id')))
    return sorted(candidates,key=lambda row:row[0],reverse=True)[:12]


def native_active_paths(hass,registry,user,anchor,bindings,now,*,rule_states,inventory=None,budget=None,timer_witnesses=None,include_coarse=False):
    """Current paths; the existing redacted aggregate can keep coarse timer/output evidence."""
    from collections.abc import Mapping
    from homeassistant.components.automation.entity import AutomationEntity
    from .brain_provenance import configured_active_pairs, project_active_paths
    from .brain_topology import loaded_automation_identity
    from .parameters import native_component
    # Refresh anchor, permissions and exact target membership after all awaits.
    row=registry.async_get(anchor)
    areas=ar.async_get(hass)
    area=areas.async_get_area(row.area_id) if row and row.area_id else None
    labels=lr.async_get(hass)
    tags={tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
    others=[entry for entry in (inventory['anchors'] if inventory is not None else registry.entities.values())
            if entry.entity_id!=anchor and 'habitus_zone' in entry.labels]
    foreign=set().union(*(entry.labels for entry in others))-{'habitus_zone'}
    devices=dr.async_get(hass)
    component=native_component(hass,'automation')
    light_component=native_component(hass,'light')
    active_by_pair={}
    accepted_timer_samples={}
    ambiguous_pairs=set()

    def readable_target(actor,entity):
        entry=registry.async_get(entity)
        return bool(actor and entry and not entry.disabled and not entry.hidden_by and
                    hass.states.get(entity) and actor.permissions.check_entity(entity,POLICY_READ))

    def active_target(entity):
        entry=registry.async_get(entity)
        state=hass.states.get(entity)
        if (not entry or not state or not readable_target(user,entity)
                or not user.permissions.check_entity(entity,POLICY_CONTROL)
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

    for binding in bindings.values():
        if not component or not all(user.permissions.check_entity(entity,POLICY_READ)
                                    for entity in (anchor,binding.rule)):
            continue
        runtime=component.get_entity(binding.rule)
        entry=registry.async_get(binding.rule)
        rule_state=rule_states.get(binding.rule)
        rule_attrs=getattr(rule_state,'attributes',None)
        if (not runtime or not entry or entry.entity_id!=binding.rule or entry.unique_id!=binding.native_rule_id
                or len(tags)!=1 or tags & foreign or not tags<=entry.labels or foreign & entry.labels
                or getattr(rule_state,'state',None)!='on' or not isinstance(rule_attrs,Mapping)):
            continue
        try:
            if not loaded_automation_identity(runtime,entry,rule_state,hass=hass,automation_type=AutomationEntity):
                continue
        except (AttributeError,TypeError,KeyError,ValueError):
            continue
        config=getattr(runtime,'raw_config',None)
        current_contexts={}
        pairs=configured_active_pairs(config)
        if budget is not None:
            budget['pairs']-=len(pairs)
            if budget['pairs']<0:raise ValueError('overview pair budget')
        for targets in pairs:
            if not all(active_target(entity) for entity in targets):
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
        matches={}
        ambiguous=set()
        for candidate in bounded_native_trace_runs(hass,binding):
            context_id=candidate.context.id
            if context_id not in current_contexts:continue
            if context_id in matches:
                ambiguous.add(context_id)
            else:matches[context_id]=candidate
        for context_id,candidate in matches.items():
            if context_id in ambiguous:continue
            proof_samples={}
            def proof_state(entity):
                sample=hass.states.get(entity)
                if entity.startswith('timer.'):proof_samples[entity]=sample
                return sample
            for path in project_active_paths(candidate.as_extended_dict(),binding,candidate.run_id,current_config=config,
                    get_state=hass.states.get if timer_witnesses is None else proof_state,
                    can_use=active_target,now=now,rule_enabled_since=getattr(rule_state,'last_changed',None),include_coarse=True):
                if (pair:=(path['timer'],path.get('light') or path.get('switch'))) in current_contexts[context_id]:
                    if pair in active_by_pair:
                        ambiguous_pairs.add(pair)
                    else:
                        active_by_pair[pair]=path
                        if timer_witnesses is not None:accepted_timer_samples[pair]=proof_samples.get(path['timer'])
    # Keep coarse competitors in ambiguity detection, but never send one to
    # a consumer that draws a specific rule/input path.
    active=[path for pair,path in active_by_pair.items() if pair not in ambiguous_pairs
            and (include_coarse or 'rule' in path)]
    if timer_witnesses is not None:
        ambiguous_samples=set()
        for pair,sample in accepted_timer_samples.items():
            if pair in ambiguous_pairs or sample is None or 'rule' not in active_by_pair[pair]:continue
            timer=pair[0]
            if timer in timer_witnesses and timer_witnesses[timer] is not sample:ambiguous_samples.add(timer)
            else:timer_witnesses[timer]=sample
        for timer in ambiguous_samples:timer_witnesses.pop(timer,None)
    return active


# Default-off until the genuine pinned Core two-zone fixture and surface proof pass.
OVERVIEW_ACTIVE_PATHS_READY=False
HISTORICAL_PIN_READY=True


def native_overview_active_paths(hass,registry,user,anchors,now):
    """Bounded current-only aggregate; never retrieves historical trace receipts."""
    if len(registry.entities)>20000:raise ValueError('overview registry budget')
    listing=workspace_listing(hass,registry,user,None)
    if not listing or set(anchors)!={row['anchor'] for row in listing['zones']}:
        raise ValueError('overview roster changed')
    areas=ar.async_get(hass)
    labels=lr.async_get(hass)
    relevant=set()
    for anchor in anchors:
        row=registry.async_get(anchor)
        area=areas.async_get_area(row.area_id) if row and row.area_id else None
        if area:
            relevant.update(tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag))
    inventory={'anchors':[],'by_tag':{tag:[] for tag in relevant}}
    for row in registry.entities.values():
        if 'habitus_zone' in row.labels:inventory['anchors'].append(row)
        for tag in relevant & row.labels:inventory['by_tag'][tag].append(row)
    result=[]
    budget={'pairs':64}
    rules=64
    for anchor in anchors:
        rule_states={}
        bindings=native_brain_trace_bindings(hass,registry,user,anchor,inventory=inventory,rule_states=rule_states)
        if bindings is None:
            result.append({'anchor':anchor,'status':'unverified','paths':[]})
            continue
        rules-=len(bindings)
        if rules<0:raise ValueError('overview rule budget')
        paths=native_active_paths(hass,registry,user,anchor,bindings,now,rule_states=rule_states,inventory=inventory,budget=budget,include_coarse=True)
        witnesses=[]
        for path in paths:
            domain='light' if 'light' in path else 'switch'
            witnesses.append({'timer':path['timer'],'output':path[domain],
                'finishes_at':path['finishes_at'],'timer_updated':path['timer_updated'],
                'output_updated':path[domain+'_updated'],'timer_context':path['timer_context'],
                'output_context':path[domain+'_context']})
        result.append({'anchor':anchor,'status':'observed','paths':witnesses})
    return {'schema':'pilotsuite/overview-active-paths/1','zones':result}


async def register_styx_panel_preview(hass, authorize):
    """Mount only the optional authenticated experiment, never the default panel."""
    from .native_styx_text_ws import register_styx_text_routes

    package=Path(__file__).parent
    names=('styx_native_text_panel.js','styx_native_text_client.js',
           'styx_conversation_workspace.js','styx_provider_disclosure.js')
    await hass.http.async_register_static_paths([
        StaticPathConfig('/pilotsuite-single-action/'+name,str(package/name),False)
        for name in names
    ])
    register_styx_text_routes(hass,authorize)


class NativeManagementWatchLeases:
    """Bounded, one-shot notification slots, no authority or persisted data."""
    def __init__(self, clock, schedule, *, cap=16):
        self.clock,self.schedule,self.cap=clock,schedule,cap
        self.active={}

    def current(self, connection, anchor=None, *, require_registry=False):
        # A fresh check of the one existing acknowledged slot, not a new
        # subscription or an authority grant. A retired slot never revives.
        lease=self.active.get(id(connection))
        if lease is None or lease[0] is not connection:return None
        return lease[3](anchor,require_registry)

    def retire(self, connection):
        # Only the actual current connection can retire its own live slot.
        lease=self.active.get(id(connection))
        if lease is not None and lease[0] is connection:lease[4]()

    def open(self, connection, subscription, deadline, authority, observe, notify, acknowledge, *, registry_enabled=False):
        key=id(connection);now=self.clock()
        if (type(subscription) is not int or subscription<=0 or key in self.active
                or len(self.active)>=self.cap or subscription in connection.subscriptions
                or type(deadline) not in (int,float) or not isfinite(deadline) or not 0<deadline-now<=600):
            return False
        removers=[];live=True;armed=False;registry_anchor=None

        def allowed():
            try:return live and self.clock()<deadline and authority() is True
            except Exception:return False

        def finish(*,message=False,owned_slot=True):
            nonlocal live
            if not live:return
            live=False
            if self.active.get(key) is lease:self.active.pop(key,None)
            if owned_slot and connection.subscriptions.get(subscription) is closed:
                connection.subscriptions.pop(subscription,None)
            if message and armed:
                try:notify(subscription,{'invalidated':True})
                except Exception:pass
            for remove in removers:
                try:remove()
                except Exception:pass
            removers.clear()

        def closed():finish(owned_slot=False) # Stock close/unsubscribe owns slot removal.
        def invalidate(*_):finish(message=True)
        witness=object()

        def registry_changed(*_):
            # Discovery includes the whole readable registry, so any of the
            # four stock registry events can invalidate its selected scope.
            # Ordinary unbound management has no discovery data to retire.
            if registry_anchor is not None:invalidate()

        def current(anchor=None,require_registry=False):
            nonlocal registry_anchor
            if not armed:return None
            if (self.active.get(key) is not lease or connection.subscriptions.get(subscription) is not closed
                    or not allowed()):
                invalidate();return None
            if (require_registry or anchor is not None) and registry_enabled is not True:return None
            if anchor is not None:
                # The caller binds only after exact current server admission.
                if type(anchor) is not str or not anchor:return None
                if registry_anchor is not None and registry_anchor!=anchor:
                    invalidate();return None
                registry_anchor=anchor
            return witness

        lease=(connection,subscription,closed,current,invalidate)
        if not allowed():return False
        connection.subscriptions[subscription]=closed;self.active[key]=lease
        try:
            for remove in observe(invalidate,registry_changed):
                if not live:remove();return False
                removers.append(remove)
            remove=self.schedule(max(0,deadline-self.clock()),invalidate)
            if not live:remove();return False
            removers.append(remove)
            if not allowed():finish();return False
            acknowledge(subscription)
            armed=True
            return True
        except Exception:
            finish();return False


def register_native_management_watch(hass,source,self_admin):
    """Disabled, native-management-only UI invalidation prototype.

    Request type identifies the narrow intent, not the browser route. The
    future native UI owns route lifetime; the ACK is not a permission grant.
    """
    if NATIVE_MANAGEMENT_WATCH_READY is not True or CORE_VERSION not in ('2026.12.2','2026.12.3'):
        return
    from homeassistant.auth import EVENT_USER_UPDATED,EVENT_USER_REMOVED
    from homeassistant.auth.const import GROUP_ID_ADMIN
    from homeassistant.auth.models import TOKEN_TYPE_NORMAL,User
    from homeassistant.auth.permissions.const import CAT_ENTITIES
    from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED
    from homeassistant.const import EVENT_HOMEASSISTANT_STOP
    from homeassistant.core import callback
    from homeassistant.helpers.dispatcher import async_dispatcher_connect
    from .native_workspace_entry import is_workspace_entry,YAML_OWNER
    from time import time
    leases=NativeManagementWatchLeases(monotonic,lambda delay,fire:hass.loop.call_later(delay,fire).cancel)

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/native_management_watch'})
    @ws.async_response
    async def native_management_watch(_hass,connection,msg):
        unavailable=lambda:connection.send_error(msg['id'],'unavailable','Management watch unavailable')
        if (NATIVE_MANAGEMENT_WATCH_READY is not True or _hass is not hass
                or set(msg)!={'id','type'} or msg['type']!=DOMAIN+'/native_management_watch'):
            unavailable();return
        session=connection.refresh_token_id
        auth_close=connection.subscriptions.get('auth')
        attached=connection.user;actor=getattr(attached,'id',None)
        if not session or not callable(auth_close) or type(actor) is not str or not actor:
            unavailable();return
        try:
            user=await self_admin(connection)
            if user is not attached or type(user) is not User or user.id!=actor:
                unavailable();return
            groups=user.groups
            group_ids=tuple(group.id for group in groups)
            workspace_id=source.workspace_entry_id
            yaml_owned=hass.data.get(YAML_OWNER)
            workspace=hass.config_entries.async_get_entry(workspace_id) if workspace_id else None
            token=hass.auth.async_get_refresh_token(session)
            initial_expiry=getattr(token,'expire_at',None)
            if type(initial_expiry) not in (int,float) or not isfinite(initial_expiry):
                unavailable();return
            # Conservative monotonic deadline captured before the final synchronous
            # admission pass; the setup work cannot extend the token/route bound.
            now=monotonic();duration=min(600,initial_expiry-time());deadline=now+duration
            if not 0<duration<=600:
                unavailable();return

            def authority():
                # Match the existing stock human/sole-system-admin witness.
                # Silent private policy changes are not a supported event.
                if (NATIVE_MANAGEMENT_WATCH_READY is not True or not source._active()
                        or connection.user is not user or user.id!=actor or user.is_active is not True or user.system_generated or user.is_admin is not True
                        or user.groups is not groups or tuple(group.id for group in user.groups)!=group_ids
                        or not (user.is_owner is True or len(groups)==1 and groups[0].id==GROUP_ID_ADMIN
                                and groups[0].system_generated is True and type(groups[0].policy) is dict
                                and set(groups[0].policy)=={CAT_ENTITIES} and groups[0].policy[CAT_ENTITIES] is True)
                        or connection.refresh_token_id!=session or connection.subscriptions.get('auth') is not auth_close
                        or token is None or token.user is not user or token.token_type!=TOKEN_TYPE_NORMAL
                        or hass.auth.async_get_refresh_token(session) is not token or type(token.expire_at) not in (int,float)
                        or not isfinite(token.expire_at) or token.expire_at<initial_expiry or token.expire_at<=time()
                        or source.workspace_entry_id!=workspace_id or hass.data.get(YAML_OWNER) is not yaml_owned
                        or not (yaml_owned is True and workspace_id is None or yaml_owned is False and workspace_id
                                and hass.config_entries.async_get_entry(workspace_id) is workspace and is_workspace_entry(workspace))):
                    return False
                hass.auth.async_validate_refresh_token(token,connection.remote)
                return True

            registry_enabled=ADMIN_ZONE_DISCOVERY_READY is True

            def observe(invalidate,registry_changed):
                @callback
                def changed(_):invalidate()
                @callback
                def registry_update(_):registry_changed()
                @callback
                def own_actor(data):return data.get('user_id')==actor
                @callback
                def workspace_changed(_change,entry):
                    if entry.entry_id==workspace_id or entry.domain==DOMAIN:invalidate()
                for event in (EVENT_USER_UPDATED,EVENT_USER_REMOVED):
                    yield hass.bus.async_listen(event,changed,event_filter=own_actor)
                yield hass.bus.async_listen(EVENT_HOMEASSISTANT_STOP,changed)
                yield async_dispatcher_connect(hass,SIGNAL_CONFIG_ENTRY_CHANGED,workspace_changed)
                # Same one bounded management subscription; only the staged
                # discovery bridge observes this fixed set of local events.
                # No event payload, additional WS subscription or data read.
                if registry_enabled:
                    for event in (er.EVENT_ENTITY_REGISTRY_UPDATED,dr.EVENT_DEVICE_REGISTRY_UPDATED,
                                  ar.EVENT_AREA_REGISTRY_UPDATED,lr.EVENT_LABEL_REGISTRY_UPDATED):
                        yield hass.bus.async_listen(event,registry_update)

            if not leases.open(connection,msg['id'],deadline,authority,observe,connection.send_event,connection.send_result,registry_enabled=registry_enabled):
                unavailable()
        except Exception:
            unavailable()

    ws.async_register_command(hass,native_management_watch)
    return leases


def admin_discovery_watch_witness(leases,connection,user,source,anchor=None):
    """No capability or page authority without both staged gates and live ACK."""
    if (ADMIN_ZONE_DISCOVERY_READY is not True or NATIVE_MANAGEMENT_WATCH_READY is not True
            or CORE_VERSION not in ('2026.12.2','2026.12.3') or leases is None):return None
    # The fresh principal and existing watch can independently observe loss.
    # Retire an observed denial even if no corresponding stock event arrived.
    if (not source._active() or user is None or connection.user is not user
            or user.is_admin is not True or user.is_active is not True or user.system_generated):
        leases.retire(connection);return None
    return leases.current(connection,anchor,require_registry=True)


def admin_discovery_capability(leases,connection,user,source,msg,review):
    """Reuse the already-authorized exact editor review, no new registry read."""
    if ADMIN_ZONE_DISCOVERY_READY is not True or NATIVE_MANAGEMENT_WATCH_READY is not True:return None
    anchor=msg.get('anchor')
    if (not anchor or set(msg)!={'id','type','anchor','include_zone_membership_review'}
            or msg.get('include_zone_membership_review') is not True
            or not isinstance(review,dict) or review.get('schema')!='pilotsuite/zone-membership-review/1'
            or review.get('anchor')!=anchor or not user.permissions.check_entity(anchor,POLICY_READ)
            or admin_discovery_watch_witness(leases,connection,user,source,anchor) is None):
        return None
    return {'schema':'pilotsuite/admin-zone-discovery/1','anchor':anchor,'page_size':50}


async def register(hass,source,*,sidebar=False,http_origin=None,manual_light_evidence=False,undo_range_preview=False,undo_range_execute=False,afterrun_cap_source=None,styx_text_preview=False,timeline_run_preview=False):
    # Capture metadata of the loaded integration during native registration,
    # never from an available release file or a later App package manifest.
    from homeassistant import loader
    from .store_version_observation import APP_SLUG,VERSION_RE,observe_store_version
    try:
        integration=await loader.async_get_integration(hass,DOMAIN)
        running_version=str(integration.version) if integration.version else None
        if not running_version or not VERSION_RE.fullmatch(running_version):running_version=None
    except (loader.IntegrationNotFound,AttributeError,RuntimeError,ValueError):
        running_version=None
    peer=NativeBindings(hass)
    source.peer=peer
    if http_origin is not None:
        from .http_light_views import register_native_http_light_views
        register_native_http_light_views(hass,source,peer,origin=http_origin,
            registry=er.async_get(hass),workspace_listing=workspace_listing,
            current=current,capable=capable,policy_read=POLICY_READ,policy_control=POLICY_CONTROL)
    from .native_global_zone_status import register_global_zone_status
    global_zone_status=register_global_zone_status(hass,source)
    from .native_presentation_layout import register_layout,selectable as selectable_presentation
    register_layout(hass,source)
    from .native_turnon_undo import NativeTurnOnUndo
    turn_on_undo=NativeTurnOnUndo()
    from .manual_light_witnesses import ManualLightWitnesses
    from .native_finite_learning import finite_learning_supported,FiniteWitnesses,register_finite_learning
    witness_buffer=ManualLightWitnesses() if manual_light_evidence is True else None
    finite_witnesses=FiniteWitnesses(ManualLightWitnesses()) if witness_buffer is None and finite_learning_supported(hass,source) else None
    finite_learning=register_finite_learning(hass,source,finite_witnesses,registry=er.async_get(hass),
        workspace_listing=workspace_listing,current=current) if finite_witnesses is not None else None
    executor=Executor(source,peer.fence,turn_on_undo=turn_on_undo,manual_light_witnesses=witness_buffer or finite_witnesses)
    from .native_scene_live_test import register_scene_live_test,DIRECT_UNDO_TIMELINE_READY,ZONE_UNDO_TIMELINE_READY
    scene_live_test=register_scene_live_test(hass,source,executor,registry=er.async_get(hass),resolve=current,capable=capable)
    combined_undo=bool(scene_live_test and DIRECT_UNDO_TIMELINE_READY is True and ZONE_UNDO_TIMELINE_READY is True)
    from .native_direct_undo_timeline import register_direct_undo_timeline
    direct_undo=register_direct_undo_timeline(hass,source,executor,turn_on_undo,registry=er.async_get(hass),
        resolve=current,capable=capable,scope_for=lambda user,anchor:zone_activity_scope(user,anchor)) if CORE_VERSION in ('2026.12.2','2026.12.3') and not (scene_live_test and ZONE_UNDO_TIMELINE_READY is True) else None
    executor.direct_undo_timeline=direct_undo is not None
    if witness_buffer is not None:
        from .native_manual_observations import register_manual_observations
        register_manual_observations(hass,source,witness_buffer,registry=er.async_get(hass),
            workspace_listing=workspace_listing,current=current,
            policy_read=POLICY_READ,policy_control=POLICY_CONTROL)
    reversals={}
    grant_plans={}
    button_receipts={}
    threshold_receipts={}
    threshold_fence=asyncio.Lock()
    yaml_previews={}
    departure_coverage_key=token_bytes(32)
    sensor_comparison_key=token_bytes(32)
    historical_pin_key=token_bytes(32) # ephemeral, read-only revision correlation
    from .native_sensor_comparison import SensorComparisonLeases
    sensor_comparison_leases=SensorComparisonLeases(asyncio.get_running_loop())
    media_witnesses=MediaCommandWitnesses(asyncio.get_running_loop()) if CORE_VERSION in ('2026.12.2','2026.12.3') else None
    admin_discovery_leases=(SensorComparisonLeases(asyncio.get_running_loop())
        if ADMIN_ZONE_DISCOVERY_READY is True and CORE_VERSION in ('2026.12.2','2026.12.3') else None)
    from .managed_scene_ws import register_managed_scene_routes
    managed_scenes=register_managed_scene_routes(hass,source,
        workspace_listing=workspace_listing,current=current,
        policy_read=POLICY_READ,policy_control=POLICY_CONTROL)

    async def self_admin(connection):
        user=await source._principal(connection)
        return user if user and user.is_admin and source._active() else None

    from .native_hermes_direct import register_native_hermes
    register_native_hermes(hass,source)

    native_management_watches=register_native_management_watch(hass,source,self_admin)

    from .native_appearance_profile import register_appearance_profile
    register_appearance_profile(hass,self_admin)

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/ai_task_catalogue',
        vol.Optional('choices'):{vol.Required('generate_data'):vol.Any(str,None),
            vol.Required('generate_image'):vol.Any(str,None),vol.Required('evaluate'):vol.Any(str,None)},
        vol.Optional('commit'):{vol.Required('binding_revision'):str,vol.Required('selection_revision'):str,vol.Required('confirmed'):bool}})
    @ws.async_response
    async def ai_task_catalogue(_hass,connection,msg):
        from .native_ai_task_catalog import visible_stock_tasks,checked_draft
        from .native_ai_task_binding import current_workspace,public_binding,preview_binding,save_binding
        from .ai_local_task_runtime import public_local_tasks
        actor=await self_admin(connection)
        refresh=getattr(connection,'refresh_token_id',None)
        if not actor or not refresh:
            connection.send_error(msg['id'],'unavailable','AI task catalogue unavailable');return
        latest=await self_admin(connection)
        if not latest or latest.id!=actor.id or getattr(connection,'refresh_token_id',None)!=refresh:
            connection.send_error(msg['id'],'changed','Refresh required');return
        # All reads and the optional metadata commit below are synchronous;
        # never transfer provider options, execute a task, or choose a default.
        try:candidates=visible_stock_tasks(hass,latest)
        except (ImportError,AttributeError,TypeError,ValueError):candidates=None
        if candidates is None:
            connection.send_error(msg['id'],'unavailable','AI task catalogue unavailable');return
        entry=current_workspace(hass,source)
        if 'commit' in msg:
            if 'choices' not in msg or entry is None:
                connection.send_error(msg['id'],'unavailable','AI task binding unavailable');return
            try:result=save_binding(hass,entry,latest,candidates,msg['choices'],msg['commit'])
            except Exception:
                connection.send_error(msg['id'],'unconfirmed','Configuration update not confirmed; read again');return
            if result is None:
                connection.send_error(msg['id'],'changed','AI task selection no longer available');return
            connection.send_result(msg['id'],result);return
        if 'choices' in msg:
            draft=checked_draft(candidates,msg['choices'])
            if draft is None:
                connection.send_error(msg['id'],'changed','AI task selection no longer available');return
            if entry is not None:draft.update(preview_binding(entry,latest,candidates,msg['choices']) or {'persistence_available':False})
            connection.send_result(msg['id'],draft);return
        connection.send_result(msg['id'],{'status':'catalogue','execution_available':False,
            'candidates':[candidate.public() for candidate in candidates],
            'local_profiles':public_local_tasks(hass,latest),**public_binding(entry,latest,candidates)})

    @ws.websocket_command({'type':DOMAIN+'/workspace_diagnostics'})
    @ws.require_admin
    @ws.async_response
    async def workspace_diagnostics(_hass,connection,msg):
        from .managed_scene_ws import entry_enabled

        actor=await self_admin(connection)
        if not actor:
            connection.send_error(msg['id'],'unavailable','Diagnostics unavailable');return
        latest=await self_admin(connection)
        if not latest or latest.id!=actor.id:
            connection.send_error(msg['id'],'unavailable','Diagnostics unavailable');return
        # Existing Core state/registry only; no Supervisor request or write.
        rows=[row for row in er.async_get(hass).entities.values() if row.platform=='hassio'
              and row.unique_id==APP_SLUG+'_version_latest']
        registry=[{'entity_id':row.entity_id,'platform':row.platform,'unique_id':row.unique_id,
                   'disabled_by':row.disabled_by,'hidden_by':getattr(row,'hidden_by',True),'registry_id':getattr(row,'id',None)} for row in rows]
        visible={row.entity_id:{'state':state.state,'attributes':dict(state.attributes),
                               'reported':state.last_updated.isoformat(),'context':state.context.id} for row in rows
                 if latest.permissions.check_entity(row.entity_id,POLICY_READ)
                 and (state:=hass.states.get(row.entity_id)) is not None}
        observation=observe_store_version(registry,visible,fresh=True)
        # Original card provenance is read-only and optional. Core owns the
        # install service and any deliberate click in its original entity card.
        original=None
        if observation.get('state')=='available':
            try:
                from homeassistant.components.update import UpdateEntityFeature
                from .native_store_update_card import project_store_original
                original=project_store_original(registry,visible,current_admin=latest.is_admin,
                    can_control=lambda entity:latest.permissions.check_entity(entity,POLICY_CONTROL),
                    install_service=hass.services.has_service('update','install'),install_mask=int(UpdateEntityFeature.INSTALL))
            except (ImportError,AttributeError,TypeError,ValueError):
                original=None
        connection.send_result(msg['id'],{
            'integration_version':running_version,'core_version':CORE_VERSION,
            'runtime_attested':running_version is not None,'native_protocol':NATIVE_CONTROL_PROTOCOL,
            'native_backend_build':NATIVE_BACKEND_BUILD,
            'app_store_entry':observation,
            **({'app_store_original':original} if original is not None else {}),
            'native_entry':source.workspace_entry_id is not None,
            **({'native_retirement_guard':True} if native_panel_retirement.enabled(source) else {}),
            'wiki':frontend.async_panel_exists(hass,'pilotsuite-dokumentation'),
            'swagger':frontend.async_panel_exists(hass,'pilotsuite-swagger'),
            'light_http':http_origin is not None,'managed_scenes':entry_enabled(hass),
            'backup':'backup' in hass.config.components,
        })
    async def automation_identity(connection,anchor,entity,owner_id):
        actor=await self_admin(connection)
        return native_automation_identity(hass,actor,anchor,entity) if actor and actor.id==owner_id else None

    from .managed_scene_automation import SceneAutomationEnrollment,exact_scene_step
    from .native_automation_identity import native_automation_identity
    from .managed_scene_device_config import (DEVICE_IDENTIFIER,KIND as SCENE_DEVICE_ACTION_KIND,
        exact_companion_device)
    from .managed_scene_entry import INVOCATION_KEY as SCENE_INVOCATION_KEY,RUNTIME_KEY as SCENE_RUNTIME_KEY
    from homeassistant.helpers.storage import Store

    async def scene_automation_relation(connection,anchor,entity,scene_uid,step):
        from .automation_yaml import native_edit_view,one_existing,revision
        view=native_edit_view(hass)
        authority=await managed_scenes.adapter._authorize(connection,anchor)
        if not view or not authority:return None
        owner,principal,_=authority
        async with view.mutation_lock:
            identity=await automation_identity(connection,anchor,entity,owner.id)
            if not identity:return None
            try:
                rule=one_existing(await view.read_config(hass),identity[-1])
                catalog=await managed_scenes.catalog(connection,anchor)
                matches=[row for row in catalog.get('rows',()) if row['uid']==scene_uid]
                latest=await managed_scenes.adapter._authorize(connection,anchor)
                if (not rule or len(matches)!=1 or not latest or latest[1]!=principal
                    or await automation_identity(connection,anchor,entity,owner.id)!=identity):
                    return None
                runtime=hass.data.get(SCENE_RUNTIME_KEY)
                if runtime is None:return None
                records=await hass.async_add_executor_job(runtime._load)
                record=next((x for x in records if x.uid==scene_uid and x.zone==anchor),None)
                scene=er.async_get(hass).async_get(matches[0]['entity'])
                if (not record or not runtime.revision_available(record) or not scene or not owner.permissions.check_entity(scene.entity_id,POLICY_CONTROL)):
                    return None
                if not exact_scene_step(rule,step,scene.entity_id):return None
                final=await managed_scenes.adapter._authorize(connection,anchor)
                if (not final or final[1]!=principal or final[2].bindings!=latest[2].bindings
                    or hass.data.get(SCENE_RUNTIME_KEY) is not runtime
                    or er.async_get(hass).async_get(scene.entity_id) is not scene
                    or await automation_identity(connection,anchor,entity,owner.id)!=identity
                    or not runtime.revision_available(record)):
                    return None
                selected=sorted((binding.registry_id,binding.revision) for binding in final[2].bindings.values()
                                if binding.registry_id in record.targets)
                if len(selected)!=len(record.targets):return None
                basis=(identity,revision(rule),scene.id,scene.entity_id,runtime.entry_id,step,selected,record.targets)
                if record.revision>1:basis=(*basis,record.revision)
                return revision(basis)
            except (TypeError,ValueError,OSError):
                return None

    scene_relation_storage_key='pilotsuite_managed_scene_automation_links'
    async def read_persisted_scene_relations():
        # A writer can return with only its in-memory buffer during shutdown.
        return await Store(hass,1,scene_relation_storage_key,private=True,read_only=True).async_load()

    scene_relationships=SceneAutomationEnrollment(
        Store(hass,1,scene_relation_storage_key,private=True,atomic_writes=True),
        self_admin,scene_automation_relation,read_persisted=read_persisted_scene_relations)

    scene_device_grants_storage_key='pilotsuite_managed_scene_device_grants'

    async def read_persisted_scene_device_grants():
        return await Store(hass,1,scene_device_grants_storage_key,private=True,read_only=True).async_load()

    scene_device_setup=scene_device_grants=None
    DEVICE_DISPATCH_KEY=None
    # The normal Companion and original automation editor support older Core.
    # Load private trace/automation/device contracts only on their tested Core.
    if CORE_VERSION=='2026.12.2':
        from .managed_scene_device_authority import DedicatedSceneAuthority
        from .managed_scene_device_dispatch import DedicatedSceneDispatcher,RUNTIME_KEY as DEVICE_DISPATCH_KEY
        dedicated_scene_authority=DedicatedSceneAuthority(hass,source=source,
            scene_adapter=managed_scenes.adapter)

        async def dedicated_scene_relation(connection,anchor,entity,scene_uid,step):
            owner=await self_admin(connection)
            session=getattr(connection,'refresh_token_id',None)
            if not owner or not session:return None
            current_action=await dedicated_scene_authority.current(owner.id,anchor,entity,scene_uid,step)
            latest=await self_admin(connection)
            if not current_action or not latest or latest.id!=owner.id or connection.refresh_token_id!=session:
                return None
            return current_action.draft

        scene_device_grants=SceneAutomationEnrollment(
            Store(hass,1,scene_device_grants_storage_key,private=True,atomic_writes=True),
            self_admin,dedicated_scene_relation,read_persisted=read_persisted_scene_device_grants,
            action_kind=SCENE_DEVICE_ACTION_KIND)

        # No device or grant is created by bootstrap. Scheduled execution uses
        # only fresh native authority plus the dedicated durable owner grant.
        hass.data[DEVICE_DISPATCH_KEY]=DedicatedSceneDispatcher(
            hass,grant_lock=scene_device_grants.lock,read_persisted=read_persisted_scene_device_grants,
            resolve_current=dedicated_scene_authority.resolve_current,validator=hass.data[SCENE_INVOCATION_KEY],
            activation_permit=lambda intent:hass.data[SCENE_RUNTIME_KEY].activation_permit(intent))

        from .managed_scene_device_setup import ManagedSceneDeviceSetup
        scene_device_setup=ManagedSceneDeviceSetup(hass,self_admin,scene_device_grants.lock)

    @ws.websocket_command({'type':DOMAIN+'/managed_scene_device_setup',
        vol.Required('operation'):vol.In(('status','preview','confirm')),
        vol.Optional('proof'):str,vol.Optional('confirmed'):bool})
    @ws.require_admin
    @ws.async_response
    async def managed_scene_device_setup(_hass,connection,msg):
        reply=await scene_device_setup.command(connection,msg) if scene_device_setup else {'status':'unavailable'}
        connection.send_result(msg['id'],reply)

    @ws.websocket_command({'type':DOMAIN+'/managed_scene_device_grant',
        vol.Required('operation'):vol.In(('preview','confirm','status','revoke')),
        vol.Required('anchor'):str,vol.Required('automation'):str,vol.Required('scene_uid'):str,
        vol.Required('step'):int,vol.Optional('proof'):str,vol.Optional('confirmed'):bool})
    @ws.require_admin
    @ws.async_response
    async def managed_scene_device_grant(_hass,connection,msg):
        reply=await scene_device_grants.command(connection,msg) if scene_device_grants else {'status':'unavailable'}
        connection.send_result(msg['id'],reply)

    @ws.websocket_command({'type':DOMAIN+'/managed_scene_automation_link',
        vol.Required('operation'):vol.In(('preview','confirm','status','revoke')),
        vol.Required('anchor'):str,vol.Required('automation'):str,vol.Required('scene_uid'):str,
        vol.Required('step'):int,vol.Optional('proof'):str,vol.Optional('confirmed'):bool})
    @ws.require_admin
    @ws.async_response
    async def managed_scene_automation_link(_hass,connection,msg):
        connection.send_result(msg['id'],await scene_relationships.command(connection,msg))

    label_previews=LabelPreviews()

    @ws.websocket_command({'type':DOMAIN+'/zone_label_membership',
        vol.Required('anchor'):str,vol.Required('entity'):str,
        vol.Required('action'):vol.In(('inspect','preview','save')),
        vol.Optional('present'):bool,vol.Optional('revision'):str,vol.Optional('preview'):str})
    @ws.require_admin
    @ws.async_response
    async def zone_label_membership(_hass,connection,msg):
        user=await self_admin(connection)
        if not user:
            connection.send_error(msg['id'],'unavailable','Label editor unavailable');return
        registry=er.async_get(hass)
        areas,devices,labels=ar.async_get(hass),dr.async_get(hass),lr.async_get(hass)
        def area_for(row):
            dev=devices.async_get(row.device_id) if row.device_id else None
            if getattr(dev,'disabled_by',None):return None
            area_id=row.area_id or getattr(dev,'area_id',None)
            return areas.async_get_area(area_id) if area_id else None
        def visible(anchor):
            overview=workspace_listing(hass,registry,user,None)
            return any(row['anchor']==anchor for row in (overview or {}).get('zones',()))
        def binding():
            return bind_membership(msg['anchor'],msg['entity'],lookup=registry.async_get,
                entries=registry.entities.values,area_for=area_for,label_exists=labels.async_get_label,
                can_read=lambda entity:user.permissions.check_entity(entity,POLICY_READ),
                zone_visible=visible)
        scope=binding()
        if not scope:
            connection.send_error(msg['id'],'unavailable','Label scope unavailable');return
        result=scope.summary()
        if msg['action']=='inspect':
            connection.send_result(msg['id'],result);return
        desired=msg.get('present')
        if type(desired) is not bool or msg.get('revision')!=scope.revision or result['present']==desired:
            connection.send_error(msg['id'],'changed','Refresh required');return
        if msg['action']=='preview':
            proof=label_previews.issue(connection,connection.refresh_token_id,user.id,scope,desired)
            if not proof:
                connection.send_error(msg['id'],'unavailable','Preview limit');return
            connection.send_result(msg['id'],{**result,'desired':desired,'preview':proof});return
        if not label_previews.consume(msg.get('preview'),connection,connection.refresh_token_id,user.id,scope,desired):
            connection.send_error(msg['id'],'changed','Refresh required');return
        # Core registry changes run synchronously on the same event loop.
        # No await between fresh binding and replacing only this label set.
        expected=changed_labels(scope,desired)
        try:
            registry.async_update_entity(scope.entity,labels=expected)
            updated=binding()
        except Exception:
            connection.send_error(msg['id'],'unconfirmed','Check native registry; no automatic retry');return
        if not updated or updated.labels!=expected:
            connection.send_error(msg['id'],'unconfirmed','Check native registry; no automatic retry');return
        connection.send_result(msg['id'],updated.summary())

    # Same bounded admin/session/revision confirmation primitive used by the
    # zone editor, but a separate proof namespace for this one reserved label.
    weather_previews=LabelPreviews()

    @ws.websocket_command({'type':DOMAIN+'/weather_reference',
        vol.Required('entity'):str,vol.Required('registry_id'):str,
        vol.Required('action'):vol.In(('inspect','preview','save')),
        vol.Optional('present'):bool,vol.Optional('revision'):str,vol.Optional('preview'):str})
    @ws.require_admin
    @ws.async_response
    async def weather_reference(_hass,connection,msg):
        from .house_weather_observation import WEATHER_LABEL,bind_weather_reference
        user=await self_admin(connection)
        if not user or CORE_VERSION not in ('2026.12.2','2026.12.3'):
            connection.send_error(msg['id'],'unavailable','Weather reference unavailable');return
        registry=er.async_get(hass);labels=lr.async_get(hass)

        def binding():
            # Deliberate settings operation only. Count all direct marker
            # claims, including disabled/foreign ones, not a weather-state
            # discovery. Stop after the second (ambiguous).
            claims=[]
            for row in registry.entities.values():
                if WEATHER_LABEL in row.labels:
                    claims.append(row)
                    if len(claims)>1:break
            return bind_weather_reference(msg['entity'],msg['registry_id'],claims,
                label=labels.async_get_label(WEATHER_LABEL),lookup=registry.async_get,
                can_read=lambda entity:user.permissions.check_entity(entity,POLICY_READ))

        scope=binding()
        desired=msg.get('present')
        # On supported Core, auth_store replaces the actual group list on a
        # role change. Retain the list identity and current group IDs in the
        # bounded proof, so even revoke/regrant cannot restore a prior proof.
        role_binding=(id(user.groups),tuple(group.id for group in user.groups),user.groups)
        proof_scope=(scope,role_binding)
        # A same-session save attempt consumes the proof even if the scope
        # became ambiguous. Restoring a conflict cannot revive the proof.
        save_proof=(weather_previews.consume(msg.get('preview'),connection,connection.refresh_token_id,user.id,proof_scope,desired)
                    if msg['action']=='save' else False)
        if scope is None:
            connection.send_error(msg['id'],'unavailable','Weather reference unavailable');return
        result=scope.summary()
        if msg['action']=='inspect':
            connection.send_result(msg['id'],result);return
        if not scope.permits(desired) or msg.get('revision')!=scope.revision:
            connection.send_error(msg['id'],'changed','Refresh required');return
        if msg['action']=='preview':
            proof=weather_previews.issue(connection,connection.refresh_token_id,user.id,proof_scope,desired)
            if not proof:
                connection.send_error(msg['id'],'unavailable','Preview limit');return
            connection.send_result(msg['id'],{**result,'desired':desired,'preview':proof});return
        if not save_proof:
            connection.send_error(msg['id'],'changed','Refresh required');return
        # Core registry changes run synchronously on the same event loop.
        # No await between current actor-bound snapshot and exact single
        # label update. No auto transfer, label creation or blind retry.
        expected=scope.changed_labels(desired)
        try:
            registry.async_update_entity(scope.entity,labels=expected)
            updated=binding()
        except Exception:
            connection.send_error(msg['id'],'unconfirmed','Check native registry; no automatic retry');return
        if not updated or updated.labels!=expected or updated.summary()['present'] is not desired:
            connection.send_error(msg['id'],'unconfirmed','Check native registry; no automatic retry');return
        connection.send_result(msg['id'],updated.summary())

    # Existing HA registry, exact metadata-only change. Name/ID/membership
    # changes and deletion are outside this capability even for administrators.
    from homeassistant.helpers import config_validation as cv
    # Older Core versions retain the existing editor; no metadata edit capability.
    if CORE_VERSION in ('2026.12.2','2026.12.3'):
        from homeassistant.components.config.const import SUPPORTED_LABEL_THEME_COLORS
    else:SUPPORTED_LABEL_THEME_COLORS=()
    from .native_zone_label_edit import label_metadata_row, metadata_changes
    metadata_previews=LabelPreviews()

    @ws.websocket_command({'type':DOMAIN+'/label_metadata',
        vol.Required('label_id'):str,vol.Required('action'):vol.In(('inspect','preview','save')),
        vol.Optional('revision'):str,vol.Optional('preview'):str,
        vol.Optional('changes'):{vol.Optional('description'):vol.Any(str,None),
            vol.Optional('icon'):vol.Any(cv.icon,None),
            vol.Optional('color'):vol.Any(cv.color_hex,vol.In(SUPPORTED_LABEL_THEME_COLORS),None)}})
    @ws.require_admin
    @ws.async_response
    async def label_metadata(_hass,connection,msg):
        user=await self_admin(connection)
        refresh=getattr(connection,'refresh_token_id',None)
        if not user or not refresh or CORE_VERSION not in ('2026.12.2','2026.12.3'):
            connection.send_error(msg['id'],'unavailable','Label metadata unavailable');return
        registry=lr.async_get(hass)
        row=registry.async_get_label(msg['label_id'])
        current=label_metadata_row(row)
        # Retain exact immutable registry row, actor and role list identity.
        # A delete/recreate or role revoke/regrant cannot restore a proof.
        scope=(id(row),row,id(user),user,id(user.groups),tuple(group.id for group in user.groups),user.groups)
        changes=metadata_changes(current,msg.get('changes')) if current else None
        saved=(metadata_previews.consume(msg.get('preview'),connection,refresh,user.id,scope,changes)
               if msg['action']=='save' else False)
        if not current:
            connection.send_error(msg['id'],'unavailable','Label metadata unavailable');return
        if msg['action']=='inspect':
            if any(key in msg for key in ('changes','preview','revision')):
                connection.send_error(msg['id'],'changed','Refresh required');return
            connection.send_result(msg['id'],{**current,'metadata_protocol':1});return
        if not changes or msg.get('revision')!=current['revision']:
            connection.send_error(msg['id'],'changed','Refresh required');return
        if msg['action']=='preview':
            token=metadata_previews.issue(connection,refresh,user.id,scope,changes)
            if not token:
                connection.send_error(msg['id'],'unavailable','Preview limit');return
            connection.send_result(msg['id'],{**current,'metadata_protocol':1,'changes':changes,'preview':token});return
        if not saved:
            connection.send_error(msg['id'],'changed','Refresh required');return
        # No await between verified actor, immutable full row comparison and
        # native Core's synchronous registry update; HA owns delayed persistence.
        try:
            updated=registry.async_update(row.label_id,**changes)
            result=label_metadata_row(registry.async_get_label(row.label_id))
        except Exception:
            connection.send_error(msg['id'],'unconfirmed','Check native registry; no automatic retry');return
        expected={key:value for key,value in {**current,**changes}.items() if key not in ('modified_at','revision')}
        if (not result or registry.async_get_label(row.label_id) is not updated or
                any(result.get(key)!=value for key,value in expected.items())):
            connection.send_error(msg['id'],'unconfirmed','Check native registry; no automatic retry');return
        connection.send_result(msg['id'],{**result,'metadata_protocol':1})

    def exact_afterrun(user,anchor,rule,helper,path):
        return current_afterrun(hass,user,anchor,rule,helper,path)

    from .native_afterrun_cap import register_afterrun_cap_comparison
    if CORE_VERSION!='2026.12.2':afterrun_cap_source=None
    register_afterrun_cap_comparison(hass,principal=self_admin,
        capability_source=afterrun_cap_source,policy_read=POLICY_READ)

    from .native_afterrun_guard_review import register_afterrun_guard_review
    register_afterrun_guard_review(hass,principal=self_admin,resolve_current=exact_afterrun,source_active=source._active)

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/afterrun_review',vol.Required('anchor'):str,
        vol.Required('rule'):str,vol.Required('helper'):str,vol.Required('path'):str,
        vol.Required('candidate'):int})
    @ws.async_response
    async def afterrun_review(_hass,connection,msg):
        from .afterrun_review import bind_afterrun_session,read_observed_native_review
        resolve=await bind_afterrun_session(connection,principal=self_admin,resolve_current=exact_afterrun)
        request={k:msg[k] for k in ('anchor','rule','helper','path','candidate')}
        reply=await read_observed_native_review(hass,request,resolve=resolve,include_quality=True) if resolve else None
        if reply is None:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        connection.send_result(msg['id'],reply)

    from .afterrun_trial_store import TrialStore, afterrun_trial_request

    def afterrun_now():
        return datetime.now(timezone.utc)

    afterrun_trials=TrialStore(Store(hass,1,DOMAIN+'.afterrun_trials'),afterrun_now)

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/afterrun_trial',vol.Required('anchor'):str,
        vol.Required('rule'):str,vol.Required('helper'):str,vol.Required('path'):str,
        vol.Required('operation'):vol.In(('open','start')),vol.Optional('candidate'):int,vol.Optional('days'):int,vol.Optional('expected_basis'):str,vol.Optional('basis_protocol'):int})
    @ws.async_response
    async def afterrun_trial(_hass,connection,msg):
        from .afterrun_review import bind_afterrun_session
        owner=await self_admin(connection)
        if owner is None:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        resolve=await bind_afterrun_session(connection,principal=self_admin,resolve_current=exact_afterrun)
        if resolve is None:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        request={k:v for k,v in msg.items() if k not in ('id','type')}
        reply=await afterrun_trial_request(request,actor=owner.id,session=connection.refresh_token_id,resolve=resolve,trials=afterrun_trials,now=afterrun_now)
        if reply is None:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        connection.send_result(msg['id'],reply)

    schema={vol.Required('anchor'):str,vol.Required('entity'):str}
    async def load(connection,msg):
        user=await source._principal(connection)
        if not user or not source._active() or not all(user.permissions.check_entity(msg[k],POLICY_READ) for k in ('anchor','entity')):return None
        result=current(hass,msg['anchor'],msg['entity'])
        if not result:return None
        binding,state=result
        return user,binding,state

    @ws.websocket_command({'type':DOMAIN+'/brain_motion_routes'})
    @ws.async_response
    async def brain_motion_routes(_hass,connection,msg):
        from homeassistant.components.recorder import get_instance, history

        user=await source._principal(connection)
        if not user or not source._active():
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        assignments=await route_assignments(hass,user)
        if assignments is None:
            connection.send_error(msg['id'],'unavailable','Motion scope is not confirmed or exceeds the limit');return
        end=datetime.now(timezone.utc)
        start=end-timedelta(hours=6)
        try:
            if assignments:
                rows=await get_instance(hass).async_add_executor_job(
                    history.get_significant_states,hass,start,end,sorted(assignments),
                    None,True,False,False,False,False)
            else:rows={}
            topology=await hass.async_add_executor_job(
                read_confirmed_topology,hass.config.config_dir,set(assignments.values()))
            report=await hass.async_add_executor_job(
                recorded_motion_routes,rows,assignments,start.timestamp(),end.timestamp(),topology)
        except (ValueError, KeyError, RuntimeError):
            connection.send_error(msg['id'],'unavailable','Recorder history unavailable');return
        latest=await source._principal(connection)
        if (not latest or latest.id!=user.id or not source._active() or
                await route_assignments(hass,latest)!=assignments):
            connection.send_error(msg['id'],'changed','Refresh required');return
        verified_topology=await hass.async_add_executor_job(
            read_confirmed_topology,hass.config.config_dir,set(assignments.values()))
        latest=await source._principal(connection)
        if (topology!=verified_topology or not latest or latest.id!=user.id or not source._active()
                or await route_assignments(hass,latest)!=assignments):
            connection.send_error(msg['id'],'changed','Refresh required');return
        # Ordinary historical Recorder reads cannot attest uninterrupted
        # recording. Do not silently promote observed arrows into proposals.
        report['proposal_review']={'schema':'pilotsuite-motion-proposals/1',
            'status':'coverage_unverified','proposals':[]}
        # Only the existing finite-learning lifecycle can open pair cohorts.
        if getattr(latest,'is_admin',False):
            from .native_finite_learning import MOTION_PROPOSALS_READY
            if finite_learning is not None and MOTION_PROPOSALS_READY:
                report['finite_route_learning']=True
        connection.send_result(msg['id'],report)

    def zone_activity_scope(user,anchor):
        registry=er.async_get(hass)
        listing=workspace_listing(hass,registry,user,anchor)
        if not listing or listing['sensors'].get('truncated'):return None
        entities={anchor,*[row['entity'] for row in listing['members']],
                  *[row['entity'] for row in listing['sensors']['items']]}
        if len(entities)>128:return None
        return {key for key in entities if user.permissions.check_entity(key,POLICY_READ)}

    async def read_zone_activity(anchor,scope):
        from .zone_recorder_window import read_significant_zone_window
        rows,start,end=await read_significant_zone_window(hass,scope,hours=2)
        return await hass.async_add_executor_job(recorder_zone_activity,anchor,rows,scope,start,end)

    def extended_observation_scope(scope,anchor):
        # Same already-authorized membership; only the anchor and lights are
        # needed for this read-only aggregate. No sensor/device fan-out.
        lights={entity for entity in scope if entity.startswith('light.')}
        return {anchor,*lights} if anchor in scope and 1<=len(lights)<=31 else None

    def extended_observation_identity(user,anchor,scope):
        # The existing native action already resolves stable current registry
        # identities and exact light revisions. Pattern detail is available
        # only when that stricter roster agrees with the selected scope.
        from .services import _activity_scope
        try:
            proof=_activity_scope(hass,user,anchor)
            if proof and {anchor,*[row[0] for row in proof[1]]}==scope:return proof
        except (ValueError,TypeError,KeyError,RuntimeError,AttributeError):
            pass
        return None

    async def read_extended_observation(anchor,scope,include_patterns=False):
        from .zone_activity_evidence import observed_habitus_summary
        from .zone_recorder_window import read_significant_zone_window
        rows,start,end=await read_significant_zone_window(hass,scope,hours=6)
        summary=await hass.async_add_executor_job(observed_habitus_summary,anchor,rows,scope,start,end,include_patterns)
        return {'zone':anchor,'revision':end.isoformat(),'observation_hours':6,'habitus_observed':summary}

    if timeline_run_preview is True:
        from .native_timeline_run import TimelineReceipts
        from .native_timeline_run_ws import register_timeline_run_receipt
        from .native_timeline_service import (
            TimelineScope, populate_timeline_receipts, recheck_timeline_receipt)
        from .native_timeline_sources import read_completed_timeline_steps, verify_timeline_recorder

        timeline_receipts=TimelineReceipts()

        async def timeline_actor(connection):
            user=await source._principal(connection)
            return user if user and user.is_admin and source._active() else None

        def timeline_bindings(user,anchor):
            return native_brain_trace_bindings(hass,er.async_get(hass),user,anchor)

        async def resolve_timeline_scope(connection,anchor):
            user=await timeline_actor(connection)
            if not user:return None
            entities=zone_activity_scope(user,anchor)
            bindings=timeline_bindings(user,anchor) if entities else None
            if not bindings:return None
            registry=er.async_get(hass)
            from .automation_yaml import revision
            from .parameters import native_component
            from homeassistant.components.automation.entity import AutomationEntity
            component=native_component(hass,'automation')
            rule_revisions={}
            for rule,binding in bindings.items():
                loaded=component.get_entity(rule) if component else None
                if (type(loaded) is not AutomationEntity or loaded.unique_id!=binding.native_rule_id
                    or not isinstance(loaded.raw_config,dict) or not loaded.raw_config):continue
                try:rule_revisions[rule]=revision(loaded.raw_config)
                except (TypeError,ValueError):continue
            if not rule_revisions:return None
            # Direct leaf lights only, never logical group/wrapper state.
            lights=frozenset(entity for entity in entities if entity.startswith('light.') and
                (row:=registry.async_get(entity)) and row.platform not in ('group','switch_as_x','template') and
                (sample:=hass.states.get(entity)) and 'entity_id' not in sample.attributes)
            if not lights:return None
            identifiers={anchor,*lights,*rule_revisions}
            for rule in rule_revisions:identifiers.update(bindings[rule].inputs)
            if len(identifiers)>640:return None
            identities=[]
            for entity in sorted(identifiers):
                row=registry.async_get(entity)
                if (not row or row.entity_id!=entity or row.disabled or row.hidden_by
                    or not isinstance(row.id,str) or not row.id or not row.unique_id
                    or not user.permissions.check_entity(entity,POLICY_READ)):return None
                device=dr.async_get(hass).async_get(row.device_id) if row.device_id else None
                if row.device_id and (not device or device.disabled_by):return None
                area=ar.async_get(hass).async_get_area(row.area_id or getattr(device,'area_id',None))
                identities.append((entity,row.id,row.unique_id,row.platform,row.area_id,row.device_id,sorted(row.labels),
                    getattr(device,'area_id',None),sorted(getattr(device,'labels',())),
                    area.id if area else None,sorted(area.labels) if area else ()))
            session=connection.refresh_token_id
            if not isinstance(session,str) or not session:return None
            proof=revision((anchor,user.id,session,identities,sorted(rule_revisions.items())))
            return TimelineScope(anchor,user.id,lights,frozenset(rule_revisions),proof)

        def timeline_callbacks(connection):
            async def read_steps(scope):
                user=await timeline_actor(connection)
                if not user or user.id!=scope.actor or await resolve_timeline_scope(connection,scope.anchor)!=scope:
                    return ()
                bindings=timeline_bindings(user,scope.anchor) or {}
                steps=await read_completed_timeline_steps(hass,scope,bindings)
                latest=await timeline_actor(connection)
                if (not latest or latest.id!=scope.actor or
                        (timeline_bindings(latest,scope.anchor) or {})!=bindings):
                    return ()
                return steps

            async def verify_recorder(events):
                return await verify_timeline_recorder(hass,events)

            return dict(resolve_scope=resolve_timeline_scope,read_steps=read_steps,verify_recorder=verify_recorder)

        async def reread_timeline_receipt(connection,actor,event,step):
            return await recheck_timeline_receipt(connection,actor.id,event,step,**timeline_callbacks(connection))

        register_timeline_run_receipt(hass,timeline_receipts,authorize=timeline_actor,reread=reread_timeline_receipt)

    @ws.websocket_command({'type':DOMAIN+'/zone_activity',vol.Required('anchor'):str,
                           vol.Optional('run_proofs'):bool,vol.Optional('observation_hours'):vol.All(int,vol.In((6,)))})
    @ws.async_response
    async def zone_activity(_hass,connection,msg):
        user=await source._principal(connection)
        anchor=msg['anchor']
        scope=zone_activity_scope(user,anchor) if user and source._active() else None
        if not scope:
            connection.send_error(msg['id'],'unavailable','Zone activity scope unavailable');return
        extended=msg.get('observation_hours')==6
        if extended and msg.get('run_proofs') is not None:
            connection.send_error(msg['id'],'unavailable','Observation does not include run proofs');return
        observed_scope=extended_observation_scope(scope,anchor) if extended else None
        if extended and not observed_scope:
            connection.send_error(msg['id'],'unavailable','Extended observation scope unavailable');return
        try:
            identity=extended_observation_identity(user,anchor,observed_scope) if extended else None
            report=(await read_extended_observation(anchor,observed_scope,identity is not None) if extended else
                    await read_zone_activity(anchor,scope))
        except (ValueError,TypeError,KeyError,RuntimeError,AttributeError):
            connection.send_error(msg['id'],'unavailable','Recorder history unavailable');return
        latest=await source._principal(connection)
        if not latest or latest.id!=user.id or not source._active() or zone_activity_scope(latest,anchor)!=scope:
            connection.send_error(msg['id'],'changed','Refresh required');return
        if identity is not None and extended_observation_identity(latest,anchor,observed_scope)!=identity:
            connection.send_error(msg['id'],'changed','Refresh required');return
        if not extended and timeline_run_preview is True and msg.get('run_proofs') is True:
            report=await populate_timeline_receipts(report,connection,anchor,receipts=timeline_receipts,
                                                    **timeline_callbacks(connection))
            latest=await source._principal(connection)
            if not latest or latest.id!=user.id or not source._active() or zone_activity_scope(latest,anchor)!=scope:
                connection.send_error(msg['id'],'changed','Refresh required');return
        if not extended and undo_range_preview is True and not combined_undo:
            report['undo_range_preview']=True
        if not extended and direct_undo and latest.is_admin:
            report['witnessed_undo_available']=True;report['witnessed_undo_mode']='direct_only'
        if not extended and scene_live_test and latest.is_admin:
            from .native_scene_live_test import ZONE_UNDO_TIMELINE_READY
            if ZONE_UNDO_TIMELINE_READY is True:report['witnessed_undo_available']=True
        connection.send_result(msg['id'],report)

    if undo_range_preview is True and not combined_undo:
        from .native_undo_range_routes import register_native_undo_range
        register_native_undo_range(hass,source,executor,turn_on_undo,
            scope_for=zone_activity_scope,read_history=read_zone_activity,resolve=current,capable=capable,
            preview_enabled=True,execute_enabled=undo_range_execute)

    media_features={'play':MediaPlayerEntityFeature.PLAY,'pause':MediaPlayerEntityFeature.PAUSE,'stop':MediaPlayerEntityFeature.STOP,
                    'volume':MediaPlayerEntityFeature.VOLUME_SET,'volume_up':MediaPlayerEntityFeature.VOLUME_STEP,
                    'volume_down':MediaPlayerEntityFeature.VOLUME_STEP,'mute':MediaPlayerEntityFeature.VOLUME_MUTE,'source':MediaPlayerEntityFeature.SELECT_SOURCE,
                    'turn_on':MediaPlayerEntityFeature.TURN_ON,'turn_off':MediaPlayerEntityFeature.TURN_OFF}

    def media_scope(user,anchor):
        registry=er.async_get(hass)
        if not user or not source._active() or not workspace_listing(hass,registry,user,anchor):
            return []
        return project_players(anchor,list(registry.entities.values()),ar.async_get(hass).async_get_area,
            dr.async_get(hass).async_get,lr.async_get(hass).async_get_label,
            lambda entity:user.permissions.check_entity(entity,POLICY_READ))

    def sonos_states(registry):
        # Already present native registry/state snapshots only. No coordinator
        # service or device query; conflicting peer identities are never returned.
        return tuple(hass.states.get(row.entity_id) for row in registry.entities.values()
                     if row.domain=='media_player' and row.platform=='sonos')

    def registered_media_states(registry):
        return tuple(hass.states.get(row.entity_id) for row in registry.entities.values()
                     if row.domain=='media_player')

    def media_remote(user,entity,registry_rows,scoped):
        if not hass.services.has_service('remote','send_command'):return None
        registry=er.async_get(hass)
        def available(key):
            row=hass.states.get(key)
            return bool(row and row.entity_id==key and row.state not in ('unknown','unavailable') and
                        not row.attributes.get('assumed_state') and not row.attributes.get('restored'))
        player=registry.async_get(entity)
        device=dr.async_get(hass).async_get(player.device_id) if player and player.device_id else None
        return matching_androidtv_remote(player,registry_rows,
            lambda key:all(user.permissions.check_entity(key,p) for p in (POLICY_READ,POLICY_CONTROL)),available,
            scoped=scoped,device=device)

    @ws.websocket_command({'type':DOMAIN+'/zone_media_command',**schema,
                           vol.Required('kind'):vol.In((*COMMANDS,'remote')),vol.Required('revision'):str,
                           vol.Optional('native_media_witness'):str,
                           vol.Optional('key'):vol.In(tuple(ANDROIDTV_KEYS)),
                           vol.Optional('remote_entity'):str,vol.Optional('remote_registry_id'):str,
                           vol.Optional('value'):vol.Any(float,int),vol.Optional('muted'):bool,vol.Optional('source'):str})
    @ws.async_response
    async def zone_media_command(_hass,connection,msg):
        user=await source._principal(connection)
        entity=msg['entity']
        witnessed='native_media_witness' in msg
        receipt=None
        # Attached actor/session identify only the receipt to discard on an
        # observed principal denial; they never authorize the command. A
        # subsequently restored principal cannot revive that attempted receipt.
        attached_actor=getattr(getattr(connection,'user',None),'id',None)
        if witnessed and media_witnesses is not None and isinstance(attached_actor,str) and attached_actor and connection.refresh_token_id:
            receipt=media_witnesses.take((connection,attached_actor,connection.refresh_token_id,msg['anchor'],entity),
                msg['native_media_witness'])
        if (not user or not entity.startswith('media_player.') or
                entity not in media_scope(user,msg['anchor']) or
                not user.permissions.check_entity(entity,POLICY_CONTROL)):
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        registry=er.async_get(hass)
        entry=registry.async_get(entity)
        # Universal is a configured HA forwarding controller, not an
        # independently scoped direct hardware command. Its child/actions
        # are not attested by this one entity's membership or feature mask.
        if not entry or entry.entity_id!=entity or entry.platform=='universal':
            connection.send_error(msg['id'],'unavailable','Direct media control not confirmed');return
        sample=hass.states.get(entity)
        if witnessed and (receipt is None or user.is_admin is not True or not MediaCommandWitnesses.matches(
                receipt,registry.async_get(msg['anchor']),entry,sample,msg['kind'],msg['revision'],MediaPlayerEntityFeature)):
            connection.send_error(msg['id'],'changed','Refresh required');return
        if ('muted' in msg)!=(msg['kind']=='mute') or msg['kind']=='mute' and (
                type(msg['muted']) is not bool or any(field in msg for field in ('value','source','key','remote_entity','remote_registry_id'))):
            connection.send_error(msg['id'],'changed','Refresh required');return
        if msg['kind']=='remote':
            rows=list(registry.entities.values())
            scoped=project_players(msg['anchor'],rows,ar.async_get(hass).async_get_area,dr.async_get(hass).async_get,
                lr.async_get(hass).async_get_label,lambda key:user.permissions.check_entity(key,POLICY_READ),domain='remote')
            target=media_remote(user,entity,rows,scoped)
            args=androidtv_remote_command(target,msg,sample)
            if not args:
                connection.send_error(msg['id'],'changed','Refresh required');return
            domain='remote';service='send_command'
        else:
            kind=msg['kind']
            if ((kind=='mute' and entry.platform!='sonos') or
                (entry.platform=='sonos' and kind!='volume' and not sonos_singleton_group(entity,sample,sonos_states(registry))) or
                (kind in ('volume_up','volume_down') and not direct_volume_step(entity,entry,sample,registered_media_states(registry))) or
                (kind=='stop' and not direct_media_stop(entity,entry,sample,registered_media_states(registry)))):
                connection.send_error(msg['id'],'changed','Refresh required');return
            plan=media_command(kind,msg.get('source') if kind=='source' else msg.get('muted') if kind=='mute' else msg.get('value'),sample,msg['revision'],media_features,
                trusted_feature_type=MediaPlayerEntityFeature)
            if ('source' in msg)!=(kind=='source') or kind in ('source','volume_up','volume_down','stop') and 'value' in msg or any(field in msg for field in ('key','remote_entity','remote_registry_id')) or not plan or not hass.services.has_service('media_player',plan[0]):
                connection.send_error(msg['id'],'changed','Refresh required');return
            domain='media_player';service,values=plan;args={'entity_id':entity,**values}
        try:
            await hass.services.async_call(domain,service,args,
                                           blocking=True,context=Context(user_id=user.id))
        except Exception:
            connection.send_error(msg['id'],'unconfirmed','No automatic retry');return
        connection.send_result(msg['id'],{'submitted':True})

    def camera_scope(user,anchor,entity):
        registry=er.async_get(hass)
        if not user or not source._active() or not entity.startswith('camera.') or not workspace_listing(hass,registry,user,anchor):return None
        candidates=project_players(anchor,list(registry.entities.values()),ar.async_get(hass).async_get_area,
            dr.async_get(hass).async_get,lr.async_get(hass).async_get_label,
            lambda key:user.permissions.check_entity(key,POLICY_READ),domain='camera')
        row=hass.states.get(entity)
        if (entity not in candidates or not row or row.state in ('unknown','unavailable') or
                row.attributes.get('assumed_state') or row.attributes.get('restored')):return None
        return registry.async_get(entity).id,row

    @ws.websocket_command({'type':DOMAIN+'/zone_camera_access',**schema})
    @ws.async_response
    async def zone_camera_access(_hass,connection,msg):
        from homeassistant.components.camera import CameraEntityFeature
        user=await source._principal(connection)
        found=camera_scope(user,msg['anchor'],msg['entity'])
        if not found:connection.send_error(msg['id'],'unavailable','Not confirmed');return
        row=found[1]
        mask=row.attributes.get('supported_features')
        watch_scope=camera_membership_keys(msg['anchor'],msg['entity'],er.async_get(hass).async_get,
            ar.async_get(hass).async_get_area,dr.async_get(hass).async_get,lr.async_get(hass).async_get_label)
        connection.send_result(msg['id'],{'anchor':msg['anchor'],'entity':msg['entity'],'authorized':True,
            'revision':row.last_updated.isoformat(),'canStream':type(mask) is int and bool(mask&CameraEntityFeature.STREAM),
            'scope_watch':watch_scope})

    @ws.websocket_command({'type':DOMAIN+'/zone_camera_stream',**schema,vol.Required('revision'):str})
    @ws.async_response
    async def zone_camera_stream(_hass,connection,msg):
        from homeassistant.components.camera import CameraEntityFeature, async_request_stream
        user=await source._principal(connection)
        anchor,entity,revision=msg['anchor'],msg['entity'],msg['revision']
        found=camera_scope(user,anchor,entity)
        if not found or found[1].last_updated.isoformat()!=revision:
            connection.send_error(msg['id'],'changed','Refresh required');return
        row=found[1];mask=row.attributes.get('supported_features')
        if type(mask) is not int or not mask&CameraEntityFeature.STREAM:
            connection.send_error(msg['id'],'unavailable','Streaming unavailable');return
        try:path=await async_request_stream(hass,entity,'hls')
        except Exception:
            connection.send_error(msg['id'],'unavailable','Streaming unavailable');return
        latest=await source._principal(connection)
        current=camera_scope(latest,anchor,entity) if latest and latest.id==user.id else None
        if not current or current[0]!=found[0]:
            connection.send_error(msg['id'],'changed','Refresh required');return
        connection.send_result(msg['id'],{'anchor':anchor,'entity':entity,'revision':revision,'authorized':True,'path':path})

    @ws.websocket_command({'type':DOMAIN+'/workspace',vol.Optional('anchor'):str,vol.Optional('include_rule_parameters'):bool,vol.Optional('include_history_sources'):bool,vol.Optional('include_overview_context'):bool,vol.Optional('include_overview_light_summary'):vol.In((True,)),vol.Optional('include_device_scope'):bool,vol.Optional('include_zone_membership_review'):bool,vol.Optional('include_existing_timers'):vol.In((True,)),vol.Optional('include_habitus_availability'):bool,vol.Optional('include_styx_example'):bool,vol.Optional('include_brain_search'):bool,vol.Optional('include_weather_choices'):bool,vol.Optional('include_atmosphere_preview'):bool,vol.Optional('include_intent_preview'):vol.In(('rain_atmosphere','work')),
        vol.Optional('native_media_witnesses'):vol.In((True,)),
        vol.Optional('admin_zone_discovery'):{vol.Optional('query'):str,vol.Optional('domain'):str,
            vol.Optional('limit'):int,vol.Optional('offset'):int,vol.Optional('revision'):str},
        vol.Optional('sensor_comparison_choices'):vol.In((True,)),
        vol.Optional('sensor_comparison_witness'):vol.In((True,)),
        vol.Optional('sensor_comparison_choices_witness'):vol.In((True,)),
        vol.Optional('sensor_comparison_lease'):str,
        vol.Optional('sensor_comparison'):{vol.Required('reference'):{vol.Required('entity'):str,vol.Required('proof'):str},
            vol.Required('peer'):{vol.Required('entity'):str,vol.Required('proof'):str}}})
    @ws.async_response
    async def workspace(_hass,connection,msg):
        # Discovery is read-only. Each actual action still requires inspect,
        # current grants, a short-lived preview, and an explicit confirmation.
        user=await source._principal(connection)
        if (ADMIN_ZONE_DISCOVERY_READY is True and NATIVE_MANAGEMENT_WATCH_READY is True
                and native_management_watches is not None
                and (not user or not source._active() or connection.user is not user
                    or user.is_admin is not True or user.is_active is not True or user.system_generated)):
            native_management_watches.retire(connection)
        if not user or not source._active():
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        latest=user  # The straight overview has no later await/re-authentication.
        existing_timers=msg.get('include_existing_timers') is True
        timer_settings_keys={'id','type','anchor','include_existing_timers'}
        if 'include_existing_timers' in msg and (not existing_timers or not msg.get('anchor')
                or set(msg) not in (timer_settings_keys,timer_settings_keys|{'include_rule_parameters','include_zone_membership_review'})
                or any(key in msg and msg[key] is not True for key in ('include_rule_parameters','include_zone_membership_review'))):
            connection.send_error(msg['id'],'unavailable','Existing timer scope not confirmed');return
        overview_light=msg.get('include_overview_light_summary') is True
        if 'include_overview_light_summary' in msg and (not overview_light or set(msg)!={'id','type','include_overview_light_summary'}):
            connection.send_error(msg['id'],'unavailable','Light summary scope not confirmed');return
        if 'admin_zone_discovery' in msg:
            # This deliberate special mode is independent of every ordinary
            # workspace payload. No App facade or caller flag grants authority.
            session=connection.refresh_token_id
            anchor=msg.get('anchor')
            if (admin_discovery_leases is None or not session
                    or set(msg)!={'id','type','anchor','admin_zone_discovery'}
                    or not isinstance(anchor,str) or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,248}',anchor)):
                connection.send_error(msg['id'],'unavailable','Discovery scope not confirmed');return
            # The separately qualified backend-only test mode remains possible
            # with only discovery staged. When the management gate is also
            # staged, every page requires its one current acknowledged watch.
            watch_witness=None
            if NATIVE_MANAGEMENT_WATCH_READY is True:
                watch_witness=admin_discovery_watch_witness(native_management_watches,connection,user,source)
                if watch_witness is None:
                    connection.send_error(msg['id'],'unavailable','Discovery scope not confirmed');return
            def deny_discovery():
                # Current authenticated actor's own offered page may be
                # retired on observed role/scope loss; no foreign lease taken.
                admin_discovery_leases.take((connection,user.id,session,anchor,watch_witness),msg['admin_zone_discovery'].get('revision'))
                connection.send_error(msg['id'],'unavailable','Discovery scope not confirmed')
            if user.is_admin is not True or not user.permissions.check_entity(anchor,POLICY_READ):
                deny_discovery();return
            from itertools import islice
            from .dialog import visible_rooms
            registry=er.async_get(hass)
            if (len(registry.entities)>20000 or sum(row.domain=='binary_sensor' and 'habitus_zone' in row.labels
                    for row in registry.entities.values())>128):
                deny_discovery();return
            areas=list(islice(ar.async_get(hass).async_list_areas(),513))
            if len(areas)>512 or len({area.id for area in areas})!=len(areas):
                deny_discovery();return
            _,_,rooms=visible_rooms(hass,registry,user)
            visible=[room for room in rooms if room[1].entity_id==anchor
                and registry.async_get(anchor) is room[1] and room[3].entity_id==anchor]
            if watch_witness is not None and len(visible)==1:
                # Bind only the existing server-admitted selected anchor,
                # never a client-supplied route or an unavailable scope.
                if admin_discovery_watch_witness(native_management_watches,connection,user,source,anchor) is not watch_witness:
                    connection.send_error(msg['id'],'unavailable','Discovery scope not confirmed');return
            devices,labels=dr.async_get(hass),lr.async_get(hass)
            def configured_reference_reader(snapshot,readable,device):
                if not source._active() or connection.refresh_token_id!=session or user.is_admin is not True:return None
                if watch_witness is not None and admin_discovery_watch_witness(native_management_watches,connection,user,source,anchor) is not watch_witness:return None
                return native_discovery_configured_facts(hass,registry,snapshot,readable,device)
            result=admin_discovery_page(rows=registry.entities.values(),anchor=anchor,
                area_labels={area.id:area.labels for area in areas},is_admin=user.is_admin,
                device_lookup=devices.async_get,can_read=lambda entity:user.permissions.check_entity(entity,POLICY_READ),
                name_for=lambda row:row.name or row.original_name or row.entity_id,
                label_exists=lambda key:labels.async_get_label(key) is not None,zone_visible=lambda selected:selected==anchor and len(visible)==1,
                leases=admin_discovery_leases,connection=connection,actor=user.id,session=session,request=msg['admin_zone_discovery'],watch_witness=watch_witness,configured_reference_reader=configured_reference_reader)
            # No await in the projection; recheck current local lifecycle fence
            # before response. The lease is bound to this registered source.
            if not source._active() or connection.refresh_token_id!=session:
                connection.send_error(msg['id'],'changed','Refresh required');return
            if result.get('status')!='available':
                connection.send_error(msg['id'],result['status'],'Discovery scope not confirmed');return
            if watch_witness is not None and admin_discovery_watch_witness(native_management_watches,connection,user,source,anchor) is not watch_witness:
                connection.send_error(msg['id'],'changed','Refresh required');return
            connection.send_result(msg['id'],{'admin_zone_discovery':result});return
        registry=er.async_get(hass)
        anchor=msg.get('anchor')
        search=msg.get('include_brain_search') is True
        weather_choices=msg.get('include_weather_choices') is True
        atmosphere_preview=msg.get('include_atmosphere_preview') is True
        intent_preview=msg.get('include_intent_preview')
        comparison_choices=msg.get('sensor_comparison_choices') is True
        comparison_pair=msg.get('sensor_comparison')
        comparison_witness=msg.get('sensor_comparison_witness') is True
        choices_witness=msg.get('sensor_comparison_choices_witness') is True
        lease_token=msg.get('sensor_comparison_lease')
        if ('sensor_comparison_choices_witness' in msg and (not choices_witness or not comparison_choices or comparison_pair is not None)
                or 'sensor_comparison_lease' in msg and (not isinstance(lease_token,str) or not re.fullmatch(r'[0-9a-f]{64}',lease_token)
                    or not comparison_witness or comparison_choices or comparison_pair is None or choices_witness)):
            connection.send_error(msg['id'],'unavailable','Comparison scope not confirmed');return
        if 'sensor_comparison_witness' in msg and (not comparison_witness or comparison_choices or comparison_pair is None):
            connection.send_error(msg['id'],'unavailable','Comparison scope not confirmed');return
        comparing=comparison_choices or comparison_pair is not None
        comparison_session=connection.refresh_token_id if comparing else None
        # Plain selected-zone display only: existing old requests remain valid,
        # no new flag or special-mode payload. Capture final State samples only.
        ordinary_stock_switch_inventory=bool(anchor and user.is_admin is True and set(msg)=={'id','type','anchor'})
        report_session=getattr(connection,'refresh_token_id',None) if anchor and set(msg)<={'id','type','anchor'} else None
        aftercheck_session=(connection.refresh_token_id if anchor and user.is_admin is True and
            set(msg)<={'id','type','anchor','include_device_scope','include_rule_parameters'} and
            scene_aftercheck is not None and executor.scene_aftercheck is scene_aftercheck else None)
        if ('sensor_comparison_choices' in msg and not comparison_choices or comparing and
                (not anchor or not comparison_session or comparison_choices and comparison_pair is not None
                 or any(key.startswith('include_') for key in msg))):
            connection.send_error(msg['id'],'unavailable','Comparison scope not confirmed');return
        def discard_comparison_lease():
            if lease_token is not None:
                sensor_comparison_leases.take((connection,user.id,comparison_session,anchor),lease_token)
        if intent_preview and (anchor is None or any(key.startswith('include_') and key!='include_intent_preview' for key in msg)):
            connection.send_error(msg['id'],'unavailable','Intent preview scope not confirmed');return
        if atmosphere_preview and (anchor is None or any(key.startswith('include_')
                and key!='include_atmosphere_preview' for key in msg)):
            connection.send_error(msg['id'],'unavailable','Atmosphere preview scope not confirmed');return
        if weather_choices and (not user.is_admin or anchor is not None
                or any(key.startswith('include_') and key!='include_weather_choices' for key in msg)):
            connection.send_error(msg['id'],'unavailable','Weather settings scope not confirmed');return
        # Never combine global search with another scope/operation. Reject
        # mixed requests before any scope-specific data is read.
        if search and (anchor is not None or any(key.startswith('include_') and key!='include_brain_search' for key in msg)):
            connection.send_error(msg['id'],'unavailable','Search scope not confirmed');return
        weather_claims=[] if anchor is None and not search else None
        weather_candidates=[] if weather_choices else None
        if overview_light:
            from homeassistant.components.lovelace.const import LOVELACE_DATA
            data=hass.data.get(LOVELACE_DATA)
            dashboard=data.dashboards.get('habitus-zonen') if data else None
            config=await structured_dashboard(dashboard,user)
            latest=await source._principal(connection)
            if (ADMIN_ZONE_DISCOVERY_READY is True and NATIVE_MANAGEMENT_WATCH_READY is True
                    and native_management_watches is not None
                    and (not latest or not source._active() or connection.user is not latest
                        or latest.is_admin is not True or latest.is_active is not True or latest.system_generated)):
                native_management_watches.retire(connection)
            if not latest or latest.id!=user.id or latest.is_admin!=user.is_admin or not source._active():
                connection.send_error(msg['id'],'changed','Refresh required');return
            capture=overview_sensor_capture(config)
            listing=workspace_listing(hass,registry,latest,None,weather_claims=weather_claims,overview_sensor_rows=capture)
            if listing is not None and capture is not None and len(listing['zones'])<=32:
                areas=ar.async_get(hass)
                for zone_row in listing['zones']:
                    entry=registry.async_get(zone_row['anchor'])
                    area=areas.async_get_area(entry.area_id) if entry and entry.area_id else None
                    tags=(entry.labels & area.labels)-{'habitus_zone'} if area else set()
                    if len(tags)!=1:continue
                    tag=next(iter(tags));refs=zone_summary_refs(config,tag,confirmed=True)
                    if refs is None:continue
                    measures=workspace_overview_measurements(hass,registry,latest,zone_row,tag,refs,capture,witness=True)
                    optical=[row for row in measures if row['kind'] in ('illuminance','coverage')]
                    if optical:zone_row['light_summary']=optical
                    climate=[row for row in measures if row['kind'] in ('temperature','humidity')]
                    if climate:
                        zone_row['climate_summary']=climate
                        # Only existing configured chart references, not the
                        # passive fallback. Reuse the identical capture State.
                        captured={row.entity_id:state for row,state in capture['rows'].get(zone_row['anchor'],()) or ()}
                        zone_row.update(search_history=[
                            {'entity':row['entity'],'unit':row['unit'],'name':sensor.name[:160]}
                            for row in climate if row['entity'] in refs and row.get('reading_origin')!='unique_assigned_climate'
                            and (sensor:=captured.get(row['entity']))
                        ])
            # The owning App consumes this same authenticated overview for
            # zone navigation/search. Reuse the ordinary exact-card projection
            # once on the final roster, independently of dashboard availability.
            if listing is not None and len(listing['zones'])<=32:
                workspace_search_cards(hass,registry,latest,listing['zones'])
        else:
            listing=(workspace_listing(hass,registry,user,anchor,weather_claims=weather_claims,
                       weather_candidates=weather_candidates)
                     if weather_claims is not None else workspace_listing(hass,registry,user,anchor,
                        **({'include_ordinary_stock_switches':True} if ordinary_stock_switch_inventory else {}),
                        **({'include_helper_identities':True,'include_device_original_identities':True} if anchor and msg.get('include_device_scope') else {})))
        if listing is None:
            discard_comparison_lease()
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        if weather_choices:
            from .house_weather_observation import WEATHER_LABEL,project_weather_choices
            result=project_weather_choices(weather_candidates,weather_claims,
                label=lr.async_get(hass).async_get_label(WEATHER_LABEL),lookup=registry.async_get,
                can_read=lambda entity:user.permissions.check_entity(entity,POLICY_READ))
            connection.send_result(msg['id'],{'weather_choices':result});return
        if search:
            areas,devices,labels=ar.async_get(hass),dr.async_get(hass),lr.async_get(hass)
            payload=project_brain_search(list(registry.entities.values()),
                anchors={row['anchor'] for row in listing['zones']},area_lookup=areas.async_get_area,
                device_lookup=devices.async_get,valid_label=labels.async_get_label,
                can_read=lambda entity:user.permissions.check_entity(entity,POLICY_READ))
            connection.send_result(msg['id'],{'brain_search':payload});return
        if anchor:
            rooms,summary,scenes,settings=await existing_subrooms(
                hass,registry,anchor,listing,user,settings=bool(msg.get('include_rule_parameters')))
            latest=await source._principal(connection)
            if (ADMIN_ZONE_DISCOVERY_READY is True and NATIVE_MANAGEMENT_WATCH_READY is True
                    and native_management_watches is not None
                    and (not latest or not source._active() or connection.user is not latest
                        or latest.is_admin is not True or latest.is_active is not True or latest.system_generated)):
                native_management_watches.retire(connection)
            if not latest or latest.id!=user.id or latest.is_admin!=user.is_admin or not source._active():
                discard_comparison_lease()
                connection.send_error(msg['id'],'changed','Refresh required');return
            if atmosphere_preview or intent_preview:
                weather_claims=[] if atmosphere_preview else None;atmosphere_claims=[]
                fresh=workspace_listing(hass,registry,latest,anchor,weather_claims=weather_claims,atmosphere_claims=atmosphere_claims,atmosphere_intent=intent_preview or "rain_atmosphere")
            else:
                comparison_sources={} if comparing else None
                sensor_report_sources={} if report_session else None
                schedule_sources={} if report_session else None
                scene_aftercheck_claims=[] if aftercheck_session else None
                fresh=workspace_listing(hass,registry,latest,anchor,
                    **({'include_ordinary_stock_switches':True} if ordinary_stock_switch_inventory else {}),
                    **({'include_helper_identities':True,'include_device_original_identities':True} if msg.get('include_device_scope') else {}),
                    **({'comparison_sources':comparison_sources} if comparing else {}),
                    **({'sensor_report_sources':sensor_report_sources,'schedule_sources':schedule_sources} if report_session else {}),
                    **({'scene_aftercheck_claims':scene_aftercheck_claims} if aftercheck_session else {}))
            if fresh!=listing:
                discard_comparison_lease()
                connection.send_error(msg['id'],'changed','Refresh required');return
            if report_session and connection.refresh_token_id==report_session:
                from .zone_activity_evidence import project_zone_sensor_report_times,project_zone_binary_observations,project_window_climate,project_zone_battery_observation,project_zone_integration_clusters
                from homeassistant.util import dt as dt_util
                witness=[];evaluated_at=dt_util.utcnow()
                report=project_zone_sensor_report_times(anchor,fresh,sensor_report_sources,
                    registry_lookup=registry.async_get,can_read=lambda entity:latest.permissions.check_entity(entity,POLICY_READ),
                    evaluated_at=evaluated_at,observation_witness=witness)
                if report is not None:
                    listing['sensor_report_times']=report
                    observed=project_zone_binary_observations(anchor,fresh,sensor_report_sources,report,prepared=witness[0]) if witness else {}
                    if observed:listing['sensors']={**listing['sensors'],'items':[{**row,'binary_observation':observed[row['entity']]} if row['entity'] in observed else row for row in listing['sensors']['items']]}
                    if witness:
                        observation_devices={};observation_dr=dr.async_get(hass)
                        def observation_device(did):
                            if did not in observation_devices:observation_devices[did]=observation_dr.async_get(did)
                            return observation_devices[did]
                        window=project_window_climate(anchor,fresh,sensor_report_sources,report,registry_lookup=registry.async_get,device_lookup=observation_device,can_read=lambda entity:latest.permissions.check_entity(entity,POLICY_READ),evaluated_at=evaluated_at,prepared=witness[0])
                        if window:listing['window_climate_observation']={'schema':'pilotsuite/window-climate-observation/1','anchor':anchor,**window}
                        battery=project_zone_battery_observation(anchor,fresh,sensor_report_sources,report,device_lookup=observation_device,prepared=witness[0])
                        if battery:listing['battery_observation']={'schema':'pilotsuite/zone-battery-observation/1','anchor':anchor,'items':battery}
                        clusters=project_zone_integration_clusters(anchor,fresh,sensor_report_sources,report,device_lookup=observation_device,prepared=witness[0])
                        if clusters:listing['integration_clusters']={'schema':'pilotsuite/zone-integration-clusters/1','anchor':anchor,'items':clusters}
                if schedule_sources and CORE_VERSION in ('2026.12.2','2026.12.3'):
                    from homeassistant.components.schedule import ScheduleData
                    from homeassistant.components.schedule.const import DATA_SCHEDULE
                    from homeassistant.components.schedule.entity import Schedule
                    from .zone_schedule_window import project_zone_schedule_windows
                    stock=hass.data.get(DATA_SCHEDULE)
                    if type(stock) is ScheduleData:
                        windows=project_zone_schedule_windows(hass,anchor,schedule_sources['context'],
                            user=latest,registry=registry,policy_read=POLICY_READ,now=dt_util.now(),
                            stock_component=stock.component,stock_type=Schedule)
                        if windows is not None:listing['schedule_windows']=windows
            if comparing:
                from .native_sensor_comparison import workspace_sensor_comparison
                from homeassistant.util import dt as dt_util
                if connection.refresh_token_id!=comparison_session:
                    discard_comparison_lease()
                    connection.send_error(msg['id'],'changed','Refresh required');return
                witness={} if comparison_witness or choices_witness else None
                result=workspace_sensor_comparison(key=sensor_comparison_key,actor=latest.id,session=comparison_session,
                    anchor=anchor,listing=fresh,sources=comparison_sources,lookup=registry.async_get,
                    device_lookup=dr.async_get(hass).async_get,area_lookup=ar.async_get(hass).async_get_area,
                    can_read=lambda entity:latest.permissions.check_entity(entity,POLICY_READ),evaluated_at=dt_util.utcnow(),
                    selected=comparison_pair,witness_out=witness,
                    **({'lease_cache':sensor_comparison_leases,'connection':connection,'choices_witness':choices_witness,'lease_token':lease_token}
                       if choices_witness or lease_token is not None else {}))
                if result is None:
                    connection.send_error(msg['id'],'unavailable','Comparison scope not confirmed');return
                connection.send_result(msg['id'],{'sensor_comparison_choices' if comparison_choices else 'sensor_comparison':result,**(witness or {})});return
            if intent_preview:
                from .house_weather_observation import INTENT_SCENE_LABELS,project_selected_intent
                result=project_selected_intent(anchor,intent_preview,atmosphere_claims,fresh['scenes'],
                    label=lr.async_get(hass).async_get_label(INTENT_SCENE_LABELS[intent_preview][0]),lookup=registry.async_get,
                    can_read=lambda entity:latest.permissions.check_entity(entity,POLICY_READ))
                connection.send_result(msg['id'],{'intent_preview':result});return
            if atmosphere_preview:
                # The final native static inventory and both direct marker
                # rosters were collected in its existing registry loops.
                from .house_weather_observation import WEATHER_LABEL,RAIN_SCENE_LABEL,project_house_weather,project_rain_scene_preview
                labels=lr.async_get(hass)
                can_read=lambda entity:latest.permissions.check_entity(entity,POLICY_READ)
                weather=project_house_weather(weather_claims,label=labels.async_get_label(WEATHER_LABEL),
                    lookup=registry.async_get,can_read=can_read,state_lookup=hass.states.get)
                result=project_rain_scene_preview(anchor,weather,atmosphere_claims,fresh['scenes'],
                    label=labels.async_get_label(RAIN_SCENE_LABEL),lookup=registry.async_get,can_read=can_read)
                connection.send_result(msg['id'],{'atmosphere_preview':result});return
            if msg.get('include_zone_membership_review') and latest.is_admin:
                areas,devices,labels=ar.async_get(hass),dr.async_get(hass),lr.async_get(hass)
                def area_for(row):
                    device=devices.async_get(row.device_id) if row.device_id else None
                    if getattr(device,'disabled_by',None):return None
                    area_id=row.area_id or getattr(device,'area_id',None)
                    return areas.async_get_area(area_id) if area_id else None
                def tags_for(row):
                    area=area_for(row)
                    return {key for key in row.labels & area.labels
                            if key!='habitus_zone' and labels.async_get_label(key)} if area else set()
                owner=registry.async_get(anchor)
                exact=tags_for(owner) if owner and labels.async_get_label('habitus_zone') else set()
                ownership={}
                for row in registry.entities.values():
                    if row.domain=='binary_sensor' and 'habitus_zone' in row.labels:
                        for key in tags_for(row):ownership.setdefault(key,set()).add(row.entity_id)
                tag=next(iter(exact)) if len(exact)==1 else None
                if tag and ownership.get(tag)=={anchor}:
                    listing['zone_membership_review']=project_zone_membership_review(registry.entities.values(),
                        anchor=anchor,area_id=area_for(owner).id,tag=tag,all_zone_tags=set(ownership),
                        device_lookup=devices.async_get,area_lookup=areas.async_get_area,
                        can_read=lambda entity:latest.permissions.check_entity(entity,POLICY_READ),
                        name_for=lambda row:row.name or row.original_name or row.entity_id,
                        label_lookup=labels.async_get_label)
            if aftercheck_session and connection.refresh_token_id==aftercheck_session:
                # The synchronized native scene rows only, before dashboard
                # additions. A capability is neither an arm nor eligibility.
                for row,binding,state,leaves in scene_aftercheck_claims:
                    matching=[item for item in listing['scenes'] if item.get('entity')==row.entity_id]
                    if (len(matching)==1 and matching[0].get('revision')==binding.revision
                            and matching[0].get('targets')==len(leaves)
                            and not any(key in matching[0] for key in ('from_dashboard','dry_only','copy'))
                            and scene_aftercheck.preview_supported(connection,latest,aftercheck_session,anchor,
                                (row,binding,state,leaves))):
                        matching[0]['aftercheck_watch_supported']=True
            listing['subrooms']=rooms
            native_entries={row['entity'] for row in listing['scenes']}
            listing['scenes'].extend(row for row in scenes if row['entity'] not in native_entries)
            # Preserve the explicit dashboard executable descriptor; a mixed
            # dry-only listing never replaces or duplicates the same scene.
            if 'dry_scenes' in listing:
                occupied={row['entity'] for row in listing['scenes']}
                listing['dry_scenes']=[row for row in listing['dry_scenes'] if row['entity'] not in occupied]
                if not listing['dry_scenes']:del listing['dry_scenes']
            if summary or rooms:
                chosen=workspace_readings(hass,registry,latest,anchor,summary)
                listing['readings']=merge_unique_assigned_light_readings(fresh['readings'],chosen,summary)
                origins={r.get('reading_origin') for r in listing['readings']}
                listing['readings_origin']=('existing_zone_summary_with_direct_measurements' if 'unique_assigned_climate' in origins else
                    'existing_zone_summary_with_direct_light' if 'unique_assigned_light' in origins else 'existing_zone_summary')
            if msg.get('include_history_sources'):
                listing['history_sources']=workspace_sensors(hass,registry,latest,anchor,exclusive=True)['items']
                # Passive chart access follows the exact current read-only
                # sensor membership. Shared labels are not a learning grant.
                # Preserve the older exclusive field for legacy motion
                # learning; reuse the already revalidated listing, no scan.
                display=fresh['sensors']
                rows=display['items'] if not display.get('truncated') else []
                listing['display_history_sources']={'schema':'pilotsuite/display-history-sources/1','anchor':anchor,
                    'items':[{'entity':item['entity'],'unit':item['unit']} for item in rows]}
            # The same manually labelled scope is used by zone and both Brain views.
            # Current direct membership proves CONTROL_LABEL, not a grant. Only
            # an explicit inspect can determine the currently granted actions.
            labels=lr.async_get(hass)
            can_read=lambda entity:latest.permissions.check_entity(entity,POLICY_READ)
            manual=None
            if labels.async_get_label(MANUAL_LIGHTING_LABEL):
                members={item['entity'] for item in listing['members']}
                # Avoid a second registry scan for zones with no admitted marked light.
                if any(entity.startswith('light.') and MANUAL_LIGHTING_LABEL in getattr(registry.async_get(entity),'labels',())
                       for entity in members):
                    manual=project_manual_lighting(anchor,registry.entities.values(),ar.async_get(hass).async_get_area,
                        labels.async_get_label,can_read,members)
                if manual:
                    manual=project_manual_control(manual,anchor=anchor,zone_members=members,can_read=can_read,
                        can_control=lambda entity:latest.permissions.check_entity(entity,POLICY_CONTROL),
                        resolve=lambda zone,entity:current(hass,zone,entity))
                    listing['manual_lighting']=manual
            # Existing stock timer projection, used by either the selected
            # Brain or the dedicated selected settings read, never twice.
            if msg.get('include_device_scope') or existing_timers:
                registry_rows=list(registry.entities.values()) if not existing_timers or len(registry.entities)<=20000 else []
                timer_identities={}
                passive_timers=native_passive_timer_helpers(hass,registry,registry_rows,anchor,latest,identities_out=timer_identities) if registry_rows else None
                if existing_timers and passive_timers is not None:
                    listing['existing_timer_observation']=passive_timers
                    if timer_identities:listing['existing_timer_identities']=timer_identities
            if msg.get('include_device_scope'):
                surface=[item for key in ('members','vacuums','thermostats','scenes','covers') for item in listing[key]]
                surface.extend(listing['sensors']['items'])
                entity_ids={item['entity'] for item in surface
                            if latest.permissions.check_entity(item['entity'],POLICY_READ)}
                device_lookup=dr.async_get(hass).async_get
                can_read=lambda entity: latest.permissions.check_entity(entity,POLICY_READ)
                # Both display-domain projections use the same current actor and
                # synchronous registry snapshot. Independent command/camera
                # access checks continue to resolve their own fresh scope.
                player_domains=project_player_domains(anchor,registry_rows,ar.async_get(hass).async_get_area,
                    device_lookup,lr.async_get(hass).async_get_label,can_read,domains=('media_player','camera','remote'))
                players,cameras=player_domains['media_player'],player_domains['camera']
                listing['device_scope']=project_devices(entity_ids|set(players)|set(cameras),registry.async_get,device_lookup)
                listing['device_scope']['cameras']=cameras
                listing['device_scope']['players']=players
                helper_identities=listing.pop('helper_original_identities',None)
                if helper_identities is not None:listing['device_scope']['helper_original_identities']=helper_identities
                device_originals=listing.pop('device_original_identities',None)
                if device_originals is not None:
                    listing['device_scope']['device_original_identities']=restrict_device_original_identities(device_originals,listing['device_scope'])
                if passive_timers is not None:
                    listing['device_scope']['passive_original_timers']=passive_timers
                    if timer_identities:listing['device_scope']['passive_timer_identities']=timer_identities
                listing['device_scope']['entity_labels']=project_entity_labels(
                    entity_ids|set(players)|set(cameras)|{anchor},
                    get_entity=registry.async_get,get_label=lr.async_get(hass).async_get_label,can_read=can_read)
                caps={}; media_receipts={}
                media_receipt_enabled=(msg.get('native_media_witnesses') is True and media_witnesses is not None and
                    latest.is_admin is True and bool(connection.refresh_token_id))
                group_states=None; step_states=None
                for entity in players:
                    entry=registry.async_get(entity)
                    if entry and entry.entity_id==entity and entry.platform=='universal':
                        # An exact admitted Universal remains readable; its
                        # configured forwarding behavior belongs to HA's own UI.
                        caps[entity]={'universal_read_only':True}
                        continue
                    sample=hass.states.get(entity)
                    if sample and sample.state not in ('unknown','unavailable') and latest.permissions.check_entity(entity,POLICY_CONTROL):
                        sonos=bool(entry and entry.platform=='sonos')
                        if sonos and group_states is None:group_states=sonos_states(registry)
                        singleton=not sonos or sonos_singleton_group(entity,sample,group_states)
                        step=False
                        if entry and entry.platform in ('androidtv','androidtv_remote') and allowed_media(sample.attributes,'volume_up',media_features,
                                trusted_feature_type=MediaPlayerEntityFeature):
                            if step_states is None:step_states=registered_media_states(registry)
                            step=direct_volume_step(entity,entry,sample,step_states)
                        stop=False
                        if entry and entry.platform=='androidtv' and allowed_media(sample.attributes,'stop',media_features,
                                trusted_feature_type=MediaPlayerEntityFeature):
                            if step_states is None:step_states=registered_media_states(registry)
                            stop=direct_media_stop(entity,entry,sample,step_states)
                        caps[entity]={kind:True for kind,service in COMMANDS.items()
                                      if (kind=='volume' or singleton) and allowed_media(sample.attributes,kind,media_features,
                                          trusted_feature_type=MediaPlayerEntityFeature)
                                      and (kind not in ('volume_up','volume_down') or step and sample.state not in ('off','standby'))
                                      and (kind!='stop' or stop)
                                      and (kind!='mute' or sonos and entry.entity_id==entity and media_mute_state(sample) is not None)
                                      and hass.services.has_service('media_player',service)}
                        if sonos:caps[entity]['sonos_group_singleton']=True
                        if entry and entry.platform=='androidtv':
                            remote=media_remote(latest,entity,registry_rows,player_domains['remote'])
                            if remote:caps[entity]['remote']={'authorized':True,'anchor':anchor,
                                'player':entity,**remote,'keys':list(ANDROIDTV_KEYS)}
                            else:caps[entity]['remote_unavailable']=True
                        if media_receipt_enabled:
                            kinds=[kind for kind in COMMANDS if caps[entity].get(kind) is True]
                            if caps[entity].get('remote',{}).get('authorized') is True:kinds.append('remote')
                            receipt=media_witnesses.issue((connection,latest.id,connection.refresh_token_id,anchor,entity),
                                registry.async_get(anchor),entry,sample,kinds,MediaPlayerEntityFeature)
                            if receipt:media_receipts[entity]=receipt
                listing['device_scope']['media_capabilities']=caps
                if media_receipt_enabled:
                    listing['device_scope']['native_media_witnesses']={'schema':'pilotsuite/native-media-witnesses/1','anchor':anchor,'rows':media_receipts}
                if manual:listing['device_scope']['manual_lighting']=manual

            if msg.get('include_rule_parameters'):
                rows=workspace_rule_parameters(hass,latest,anchor,listing['members'])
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
            if (ADMIN_ZONE_DISCOVERY_READY is True and NATIVE_MANAGEMENT_WATCH_READY is True
                    and native_management_watches is not None
                    and (not latest or not source._active() or connection.user is not latest
                        or latest.is_admin is not True or latest.is_active is not True or latest.system_generated)):
                native_management_watches.retire(connection)
            if not latest or latest.id!=user.id or latest.is_admin!=user.is_admin or not source._active():
                connection.send_error(msg['id'],'changed','Refresh required');return
            weather_claims=[];capture=overview_sensor_capture(config)
            listing=workspace_listing(hass,registry,latest,None,weather_claims=weather_claims,overview_sensor_rows=capture)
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
                    refs=zone_summary_refs(config,tag,confirmed=True)
                    measures=workspace_overview_measurements(hass,registry,latest,zone_row,tag,refs,capture) if refs is not None and capture is not None else []
                    optical=[row for row in measures if row['kind'] in ('illuminance','coverage')]
                    if optical:zone_row['light_summary']=optical
                    climate=[row for row in measures if row['kind'] in ('temperature','humidity')]
                    if climate or refs:zone_row['climate_summary']=climate
                    if refs:
                        # Search only explicit zone-level climate references. The
                        # direct presentation fallback never grants a Brain/History source.
                        zone_row['search_history']=[
                            {'entity':row['entity'],'unit':row['unit'],'name':sensor.name[:160]}
                            for row in climate if row['entity'] in refs and row.get('reading_origin')!='unique_assigned_climate'
                            and (sensor:=hass.states.get(row['entity']))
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
        if managed_scenes.writable(latest):
            if anchor:
                listing['managed_scene_catalog']=True
                if managed_scenes.edited_writable(latest):listing['managed_scene_edited_save']=True
                runtime=hass.data.get(SCENE_RUNTIME_KEY)
                if runtime is not None and latest.is_admin and DEVICE_DISPATCH_KEY and hass.data.get(DEVICE_DISPATCH_KEY) is not None:
                    device=dr.async_get(hass).async_get_device_by_identifier(DEVICE_IDENTIFIER,runtime.entry_id)
                    if exact_companion_device(device,runtime.entry_id):
                        listing['managed_scene_device_grants']=True
                        listing['managed_scene_device_id']=device.id
            elif latest.is_admin and scene_device_setup is not None:
                listing['managed_scene_device_setup']=True
        if anchor and msg.get('include_styx_example') is True:
            from .dialog import scoped_presence_example
            example=scoped_presence_example(hass,registry,latest,anchor)
            if example is not None:
                listing['styx_presence_example']=example
        if anchor and latest.is_admin and global_zone_status is not None and msg.get('include_zone_membership_review'):
            listing['global_zone_status_ready']=True
        # Narrow additive typed readiness in the exact existing editor scope.
        # The current authorized membership projection above is the owner/tag
        # witness. No scan, subscription, probe or data read is added here.
        discovery_capability=admin_discovery_capability(native_management_watches,connection,latest,source,
            msg,listing.get('zone_membership_review'))
        if discovery_capability is not None:listing['admin_zone_discovery_supported']=discovery_capability
        if anchor and latest.is_admin and msg.get('include_habitus_availability'):
            # Historical Recorder reads do not attest a complete cohort or
            # produce an approved automation draft. The explicit finite learner
            # capability is reported separately below, never inferred here.
            listing['habitus_availability']={
                'schema':'pilotsuite/habitus-availability/1','anchor':anchor,'actor':latest.id,
                'status':'coverage_unavailable',
            }
        if anchor and afterrun_cap_source is not None and latest.is_admin:
            listing['afterrun_cap_locations']=True
        if anchor and witness_buffer is not None and latest.is_admin:
            listing['manual_light_observation']=True
        if anchor and finite_learning is not None and latest.is_admin and finite_learning(latest,anchor,connection.refresh_token_id):
            listing['habitus_finite_learning']=True
        if anchor and timeline_run_preview is True and latest.is_admin:
            listing['timeline_run_preview']=True
        if anchor and latest.permissions.check_entity(anchor,POLICY_READ):
            lights={row['entity'] for row in listing['members'] if row['entity'].startswith('light.')}
            if 1<=len(lights)<=31 and all(latest.permissions.check_entity(entity,POLICY_READ) for entity in lights):
                listing['habitus_observation_hours']=[2,6]
        # Latest principal was already validated above; no await or new read.
        if anchor:
            # Present only the final already-authorized reference projection.
            # Do not resolve a new sensor, read Recorder or infer confidence.
            from .zone_light_observation import project_light_observation
            listing['light_observation']=project_light_observation(listing.get('readings'))
            if (report_session and connection.refresh_token_id==report_session
                    and 'sensor_report_times' in listing and witness and sensor_report_sources.get('target_claim')):
                from .zone_activity_evidence import project_zone_light_preview
                preview=project_zone_light_preview(anchor,fresh,sensor_report_sources,report,
                    listing['light_observation'],observation_devices,prepared=witness[0])
                if preview:listing['light_preview']=preview
            if msg.get('include_device_scope'):
                from .zone_energy_observation import project_device_energy_observation
                listing['energy_observation']=project_device_energy_observation(listing.get('sensors'),listing.get('device_scope'))
        if anchor is None:
            # Final authorized visible overview only; count anchor reports,
            # never people or all physical/configured zones.
            from .house_presence_observation import project_house_presence
            listing['presence_observation']=project_house_presence(listing.get('zones'))
            # The direct marker was collected during the final existing
            # registry pass; only one currently readable exact reference may
            # produce one State lookup. No provider/forecast/action.
            from .house_weather_observation import WEATHER_LABEL,project_house_weather
            listing['weather_observation']=project_house_weather(weather_claims,
                label=lr.async_get(hass).async_get_label(WEATHER_LABEL),
                lookup=registry.async_get,can_read=lambda entity:latest.permissions.check_entity(entity,POLICY_READ),
                state_lookup=hass.states.get)
        if anchor is None and OVERVIEW_ACTIVE_PATHS_READY and latest.is_admin and 1<=len(listing['zones'])<=13:
            listing['overview_active_paths_ready']=True
        if anchor is None and HISTORICAL_PIN_READY and CORE_VERSION in ('2026.12.2','2026.12.3') and latest.is_admin:
            listing['historical_pin_supported']=True
        listing.update(visual_instance_metadata(hass,latest,listing))
        if anchor and latest.is_admin and selectable_presentation(hass) is not None:
            listing['presentation_zone_layout']=True
        # Capability only, not a scene eligibility/read or an action grant.
        # Old native builds omit it; special workspace modes returned above.
        if (anchor and CORE_VERSION in ('2026.12.2','2026.12.3')
                and set(msg)<={'id','type','anchor','include_rule_parameters'}):
            listing['departure_review_supported']=True
        connection.send_result(msg['id'],listing)

    from .brain_provenance import HistoricalWatchLeases
    historical_watches=HistoricalWatchLeases(monotonic,lambda delay,fire:hass.loop.call_later(delay,fire).cancel)

    def pin_watch_current(connection,msg,expected=None):
        return (historical_watches.match(connection,msg.get('anchor'),msg.get('historical_pin_rule'),
            msg.get('historical_pin_nonce'),expected) if HISTORICAL_PIN_READY is True else None)

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/historical_pin_watch',vol.Required('anchor'):str,
                           vol.Required('rule'):str,vol.Required('nonce'):str})
    @ws.async_response
    async def historical_pin_watch(_hass,connection,msg):
        """Staged, actor-bound one-shot invalidation; no event payload or state query."""
        unavailable=lambda:connection.send_error(msg['id'],'unavailable','Historical pin watch unavailable')
        if HISTORICAL_PIN_READY is not True or CORE_VERSION not in ('2026.12.2','2026.12.3'):
            unavailable();return
        from homeassistant.auth import EVENT_USER_UPDATED,EVENT_USER_REMOVED
        from homeassistant.auth.const import GROUP_ID_ADMIN
        from homeassistant.auth.models import TOKEN_TYPE_NORMAL,User
        from homeassistant.auth.permissions.const import CAT_ENTITIES
        from homeassistant.components.automation.const import EVENT_AUTOMATION_RELOADED
        from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED
        from homeassistant.const import EVENT_HOMEASSISTANT_STOP
        from homeassistant.core import callback
        from homeassistant.helpers.dispatcher import async_dispatcher_connect
        from .native_workspace_entry import is_workspace_entry,YAML_OWNER
        from time import time
        anchor,rule,nonce=msg['anchor'],msg['rule'],msg['nonce']
        if not HistoricalWatchLeases.valid_key(anchor,rule,nonce):unavailable();return
        auth_close=connection.subscriptions.get('auth')
        if not callable(auth_close):unavailable();return
        user=await self_admin(connection)
        reg=er.async_get(hass);areas=ar.async_get(hass)
        owner=reg.async_get(anchor);entry=reg.async_get(rule)
        area=areas.async_get_area(owner.area_id) if owner and owner.area_id else None
        workspace_id=source.workspace_entry_id
        yaml_owned=hass.data.get(YAML_OWNER)
        workspace=hass.config_entries.async_get_entry(workspace_id) if workspace_id else None
        token=hass.auth.async_get_refresh_token(connection.refresh_token_id)
        initial_expiry=getattr(token,'expire_at',None)
        session=connection.refresh_token_id
        def authority():
            # Exact stock human actor or owner only. Private in-place ACL or
            # expiry-setting ABA is not an observable Core lease contract.
            if (HISTORICAL_PIN_READY is not True or not source._active() or type(user) is not User
                    or connection.user is not user or user.is_active is not True or user.system_generated or user.is_admin is not True
                    or not (user.is_owner is True or len(user.groups)==1 and user.groups[0].id==GROUP_ID_ADMIN
                            and user.groups[0].system_generated is True and type(user.groups[0].policy) is dict
                            and set(user.groups[0].policy)=={CAT_ENTITIES} and user.groups[0].policy[CAT_ENTITIES] is True)
                    or connection.subscriptions.get('auth') is not auth_close or connection.refresh_token_id!=session
                    or token is None or token.user is not user or token.token_type!=TOKEN_TYPE_NORMAL
                    or hass.auth.async_get_refresh_token(session) is not token or type(initial_expiry) not in (int,float) or not isfinite(initial_expiry)
                    or type(token.expire_at) not in (int,float) or not isfinite(token.expire_at)
                    or token.expire_at<initial_expiry or token.expire_at<=time()
                    or source.workspace_entry_id!=workspace_id or hass.data.get(YAML_OWNER) is not yaml_owned
                    or not (yaml_owned is True and workspace_id is None or yaml_owned is False and workspace_id
                            and hass.config_entries.async_get_entry(workspace_id) is workspace and is_workspace_entry(workspace))
                    or not owner or not entry or not area or reg.async_get(anchor) is not owner or reg.async_get(rule) is not entry
                    or areas.async_get_area(owner.area_id) is not area or owner.entity_id!=anchor or entry.entity_id!=rule
                    or owner.hidden_by or owner.disabled or entry.hidden_by or entry.disabled or owner.domain!='binary_sensor'
                    or 'habitus_zone' not in owner.labels or entry.domain!='automation' or entry.platform!='automation'
                    or not user.permissions.check_entity(anchor,POLICY_READ) or not user.permissions.check_entity(rule,POLICY_READ)):
                return False
            tags={tag for tag in owner.labels & area.labels if tag!='habitus_zone' and lr.async_get(hass).async_get_label(tag)}
            if len(tags)!=1 or not tags<=entry.labels:return False
            hass.auth.async_validate_refresh_token(token,connection.remote)
            return True
        if type(initial_expiry) not in (int,float) or not isfinite(initial_expiry) or initial_expiry<=time()+15:
            unavailable();return
        def observe(invalidate):
            @callback
            def changed(_):invalidate()
            @callback
            def own_actor(data):return data.get('user_id')==user.id
            @callback
            def workspace_changed(_change,changed_entry):
                if changed_entry.entry_id==workspace_id or changed_entry.domain==DOMAIN:invalidate()
            for event in (EVENT_AUTOMATION_RELOADED,er.EVENT_ENTITY_REGISTRY_UPDATED,ar.EVENT_AREA_REGISTRY_UPDATED,
                          lr.EVENT_LABEL_REGISTRY_UPDATED,dr.EVENT_DEVICE_REGISTRY_UPDATED,EVENT_HOMEASSISTANT_STOP):
                yield hass.bus.async_listen(event,changed)
            for event in (EVENT_USER_UPDATED,EVENT_USER_REMOVED):
                yield hass.bus.async_listen(event,changed,event_filter=own_actor)
            yield async_dispatcher_connect(hass,SIGNAL_CONFIG_ENTRY_CHANGED,workspace_changed)
        if not historical_watches.open(connection,msg['id'],anchor,rule,nonce,authority,observe,connection.send_event):
            unavailable();return
        connection.send_result(msg['id'])

    def historical_pin_basis(user,session,anchor,owner_row,entry,state,runtime,area,tag):
        # Called only from the already admitted current topology or trace
        # binding. This is a private at-read revision witness, not a grant.
        if CORE_VERSION not in ('2026.12.2','2026.12.3'):return None
        try:
            from homeassistant.components.automation.entity import AutomationEntity
            from .automation_yaml import revision
            from .brain_topology import loaded_automation_identity
            from .brain_provenance import HistoricalPinBasis, historical_config_revision, historical_pin_token
            if (not user or not user.is_admin or not owner_row or not entry or not state or not area or
                    owner_row.entity_id!=anchor or owner_row.hidden_by or owner_row.disabled or
                    owner_row.domain!='binary_sensor' or 'habitus_zone' not in owner_row.labels or owner_row.area_id!=area.id or
                    tag not in owner_row.labels or tag not in area.labels or tag not in entry.labels or
                    not user.permissions.check_entity(anchor,POLICY_READ) or not user.permissions.check_entity(entry.entity_id,POLICY_READ) or
                    not loaded_automation_identity(runtime,entry,state,hass=hass,automation_type=AutomationEntity)):
                return None
            digest=historical_config_revision(runtime.raw_config,revision)
            token=historical_pin_token(historical_pin_key,actor=user.id,session=session,anchor=anchor,owner_id=owner_row.id,
                rule=entry.entity_id,rule_id=entry.id,native_id=entry.unique_id,area_id=area.id,tag=tag,
                owner_labels=owner_row.labels,rule_labels=entry.labels,revision=digest)
            return HistoricalPinBasis(entry.entity_id,digest,token,owner_row,entry,runtime) if token is not None else None
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError,RecursionError):return None

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/brain_topology',vol.Required('anchor'):str,vol.Optional('include_stop_review'):bool,
                           vol.Optional('historical_pin_rule'):str,vol.Optional('historical_pin_nonce'):str})
    @ws.async_response
    async def brain_topology(_hass,connection,msg):
        from .brain_topology import (configured_topology, verified_target_zone, project_fixed_daily,
            loaded_blueprint_reference, loaded_automation_identity, configured_feedback_review, loaded_rule_operation)
        if CORE_VERSION in ('2026.12.2','2026.12.3'):
            from homeassistant.components.automation.entity import AutomationEntity
            from homeassistant.helpers.script import Script
        from .parameters import native_component
        pin_watched=('historical_pin_nonce' in msg or bool(msg.get('historical_pin_rule')) and HISTORICAL_PIN_READY is True)
        pin_lease=pin_watch_current(connection,msg) if pin_watched else None
        if pin_watched and not pin_lease:
            connection.send_error(msg['id'],'unavailable','Historical pin watch unavailable');return
        user=await self_admin(connection)
        if pin_watched and not pin_watch_current(connection,msg,pin_lease):
            connection.send_error(msg['id'],'unavailable','Historical pin watch unavailable');return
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

        stop_bindings=(native_brain_trace_bindings(hass,reg,user,anchor) or {}) if msg.get('include_stop_review') is True and CORE_VERSION in ('2026.12.2','2026.12.3') else {}
        # Same in-memory read scope as existing topology; no new query or
        # actuator permission. Restrict the feedback subset independently to
        # current exact local light/switch originals, not group/proxy actions.
        from itertools import islice
        feedback_areas=list(islice(areas.async_list_areas(),513)) if CORE_VERSION in ('2026.12.2','2026.12.3') else []
        feedback_available=(CORE_VERSION in ('2026.12.2','2026.12.3') and len(reg.entities)<=20000 and
            len(feedback_areas)<=512 and [location.id for location in feedback_areas if tags<=location.labels]==[area.id])
        other_area_tags=set().union(*(location.labels for location in feedback_areas if location.id!=area.id)) if feedback_available else set()
        feedback_cache={};feedback_facts={};feedback_incomplete=not feedback_available
        def feedback_admit(entity):
            if not feedback_available:return False
            if entity in feedback_cache:return feedback_cache[entity]
            if len(feedback_cache)>=512:return False
            entry=reg.async_get(entity);sample=hass.states.get(entity)
            valid=False
            if (entry and sample and sample.entity_id==entity and entry.entity_id==entity and entry.unique_id
                    and entry.domain in ('light','switch') and not entry.disabled and not entry.hidden_by
                    and entry.platform not in ('group','template','mqtt_template','switch_as_x')
                    and tags<=entry.labels and not (foreign | other_area_tags) & entry.labels
                    and sample.state in ('on','off') and user.permissions.check_entity(entity,POLICY_READ)
                    and all(key not in sample.attributes or sample.attributes[key] is False for key in ('restored','assumed_state'))
                    and not any(key in sample.attributes for key in ('entity_id','group','group_members'))
                    and ('is_hue_group' not in sample.attributes or sample.attributes['is_hue_group'] is False)):
                device=device_registry.async_get(entry.device_id) if entry.device_id else None
                location_id=entry.area_id or getattr(device,'area_id',None)
                original_component=native_component(hass,entry.domain)
                original=original_component.get_entity(entity) if original_component else None
                valid=bool((not entry.device_id or device and not device.disabled_by and
                            not (foreign | other_area_tags) & device.labels and
                            (not entry.area_id or not device.area_id or entry.area_id==device.area_id))
                    and location_id==area.id and original and original.hass is hass and original.entity_id==entity
                    and original.registry_entry is entry and original.unique_id==entry.unique_id
                    and not (entry.domain=='light' and entry.platform=='hue' and hasattr(original,'hue_group')))
            feedback_cache[entity]=valid
            return valid
        out=[];operations={};operation_seen=set()
        evaluated_at=datetime.now(timezone.utc)
        for entry in reg.entities.values():
            if (entry.domain!='automation' or entry.platform!='automation' or not tags<=entry.labels
                    or foreign & entry.labels or not readable(entry.entity_id)):continue
            state=hass.states.get(entry.entity_id)
            runtime=component.get_entity(entry.entity_id)
            if not runtime or not entry.unique_id or state.attributes.get('id')!=entry.unique_id:
                feedback_incomplete=True
                continue
            current_loaded=(CORE_VERSION in ('2026.12.2','2026.12.3') and
                loaded_automation_identity(runtime,entry,state,hass=hass,automation_type=AutomationEntity))
            review_rule=feedback_available and state.state=='on' and current_loaded
            # Only the existing exact loaded rule supplies optional literal
            # wait timing and step labels. No template evaluation, parallel
            # duration interpreter, or additional State/trace read.
            delay_parser=None;wait_classifier=None
            if current_loaded:
                def delay_parser(value):
                    from homeassistant.helpers.config_validation import positive_time_period
                    try:return positive_time_period(value)
                    except (vol.Invalid,ValueError,TypeError,OverflowError):return None
                if CORE_VERSION=='2026.12.3':
                    # The stock type classifier only inspects the action's
                    # top-level keys; no template/trigger validator is called.
                    def wait_classifier(row):
                        from homeassistant.helpers.config_validation import determine_script_action
                        return determine_script_action(row)
            model=configured_topology(getattr(runtime,'raw_config',None),readable,scoped_timer,
                feedback_admit=feedback_admit if review_rule else None,delay_duration=delay_parser,
                configured_aliases=current_loaded,wait_classifier=wait_classifier)
            facts=model.pop('_feedback_facts',None) if model is not None else None
            if facts is None:feedback_incomplete=True
            else:feedback_facts[entry.entity_id]=facts
            editor={'editor_id':entry.unique_id} if user.permissions.check_entity(entry.entity_id,POLICY_CONTROL) else {}
            # Separate bounded at-read sidecar. Never place volatile counters
            # in rules/models or historical structural revision comparisons.
            if CORE_VERSION in ('2026.12.2','2026.12.3') and 'historical_pin_rule' not in msg and 'historical_pin_nonce' not in msg:
                if entry.entity_id in operation_seen:
                    operations.pop(entry.entity_id,None)
                else:
                    operation_seen.add(entry.entity_id)
                    operation=loaded_rule_operation(runtime,entry,state,hass=hass,automation_type=AutomationEntity,
                        script_type=Script,editor_id=editor.get('editor_id'))
                    if operation is not None:operations[entry.entity_id]=operation
            origin={}
            if CORE_VERSION in ('2026.12.2','2026.12.3'):
                reference=loaded_blueprint_reference(runtime,entry,state,hass=hass,automation_type=AutomationEntity)
                if reference is not None:origin['blueprint_reference']=reference
                if msg.get('historical_pin_rule')==entry.entity_id:
                    basis=historical_pin_basis(user,connection.refresh_token_id,anchor,row,entry,state,runtime,area,next(iter(tags)))
                    if basis:origin['historical_pin_revision']=basis.token
            if model is not None:
                cross={entity:other for entity in model['targets'] if (other:=target_zone(entity))}
                if cross:model['target_zones']=cross
                if (CORE_VERSION in ('2026.12.2','2026.12.3') and type(runtime) is AutomationEntity
                        and runtime.unique_id==entry.unique_id and runtime.is_on is True and state.state=='on'
                        and not state.attributes.get('restored') and not state.attributes.get('assumed_state')):
                    planned=project_fixed_daily(runtime.raw_config,evaluated_at,hass.config.time_zone)
                    if planned:model['configured_next_time']={**planned,'state_updated_at':state.last_updated.isoformat()}
            stopped=(native_rule_stop_scope(hass,user,connection.refresh_token_id,anchor,entry.entity_id,stop_bindings)
                     if entry.entity_id in stop_bindings else None)
            if stopped:editor['stop_review']={'revision':stopped[0],'condition':stopped[3]}
            out.append({'entity':entry.entity_id,'name':state.name,'state':state.state,**editor,**origin,
                        **(model if model is not None else {'sources':[],'targets':[],'incomplete':True})})
            if len(out)>64:
                connection.send_error(msg['id'],'unavailable','Zone exceeds topology review bound');return
        feedback=({'anchor':anchor,**configured_feedback_review(feedback_facts,scope_incomplete=feedback_incomplete)}
                  if CORE_VERSION in ('2026.12.2','2026.12.3') else None)
        if pin_watched and not pin_watch_current(connection,msg,pin_lease):
            connection.send_error(msg['id'],'unavailable','Historical pin watch unavailable');return
        connection.send_result(msg['id'],{'rules':sorted(out,key=lambda item:(item['name'].casefold(),item['entity'])),
            **({'feedback_review':feedback} if feedback is not None else {}),
            **({'rule_operations':{'schema':'pilotsuite/rule-operations/1','rows':operations}} if operations else {})})

    if CORE_VERSION in ('2026.12.2','2026.12.3'):
        @ws.require_admin
        @ws.websocket_command({'type':DOMAIN+'/rule_stop_review',vol.Required('anchor'):str,
                               vol.Required('rule'):str,vol.Required('revision'):str})
        @ws.async_response
        async def rule_stop_review(_hass,connection,msg):
            from itertools import islice
            from homeassistant.components.trace.const import DATA_TRACE
            from homeassistant.components.trace.util import async_restore_traces
            from .brain_provenance import retained_literal_condition_review
            session=connection.refresh_token_id;anchor=msg['anchor'];rule=msg['rule']
            async def current_scope():
                user=await self_admin(connection)
                if not user or session!=connection.refresh_token_id:return None
                found=native_rule_stop_scope(hass,user,session,anchor,rule)
                return (user,found) if found and found[0]==msg['revision'] else None
            def retained(binding):
                bucket=hass.data[DATA_TRACE].get('automation.'+binding.native_rule_id)
                return tuple(islice(reversed(bucket.runs.values()),5)) if bucket else ()
            try:
                before=await current_scope()
                if not before:raise ValueError('scope')
                await async_restore_traces(hass)
                current=await current_scope()
                if not current or current[0].id!=before[0].id or current[1]!=before[1]:raise ValueError('scope')
                actor,(_proof,loaded,binding,_condition)=current
                traces=retained(binding)
                result=retained_literal_condition_review((row.as_extended_dict() for row in traces),binding,loaded.raw_config,
                    lambda entity:actor.permissions.check_entity(entity,POLICY_READ))
                final=await current_scope()
                if not final or final[0].id!=actor.id or final[1]!=current[1] or retained(binding)!=traces:raise ValueError('scope')
            except (ValueError,TypeError,KeyError,AttributeError,TimeoutError):
                connection.send_error(msg['id'],'unavailable','No verified rule scope');return
            connection.send_result(msg['id'],{'anchor':anchor,'rule':rule,'revision':msg['revision'],**result})

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/brain_runs',vol.Required('anchor'):str,vol.Optional('historical_pin_rule'):str,vol.Optional('historical_pin_nonce'):str})
    @ws.async_response
    async def brain_runs(_hass,connection,msg):
        """Return recent run receipts and strictly scoped current HA-observed chains."""
        from datetime import timedelta
        from homeassistant.components.trace.util import async_get_trace, async_restore_traces
        from homeassistant.util import dt as dt_util
        from .brain_provenance import read_brain_run, historical_config_revision, attach_historical_pin_receipts
        from .parameters import native_component
        from collections.abc import Mapping
        import re
        anchor=msg['anchor']
        requested_pin=msg.get('historical_pin_rule')
        if type(requested_pin) is not str or not re.fullmatch(r'automation\.[a-z0-9_]{1,128}',requested_pin):requested_pin=None
        registry=er.async_get(hass)
        pin_watched=('historical_pin_nonce' in msg or requested_pin is not None and HISTORICAL_PIN_READY is True)
        pin_lease=pin_watch_current(connection,msg) if pin_watched else None
        if pin_watched and not pin_lease:
            connection.send_error(msg['id'],'unavailable','Historical pin watch unavailable');return
        owner=await source._principal(connection)
        if pin_watched and not pin_watch_current(connection,msg,pin_lease):
            connection.send_error(msg['id'],'unavailable','Historical pin watch unavailable');return

        async def bindings(*, with_user=False):
            user=await source._principal(connection)
            if (pin_watched and not pin_watch_current(connection,msg,pin_lease)
                    or not user or not owner or user.id!=owner.id or not user.is_admin or not source._active()
                    or not user.permissions.check_entity(anchor,POLICY_READ)):
                return None
            rule_states={} if with_user else None
            matched=native_brain_trace_bindings(hass,registry,user,anchor,rule_states=rule_states)
            if matched is None:return None
            return (user,matched,rule_states) if with_user else matched

        def readable_target(actor,entity):
            entry=registry.async_get(entity)
            return bool(actor and entry and not entry.disabled and not entry.hidden_by and
                        hass.states.get(entity) and actor.permissions.check_entity(entity,POLICY_READ))

        def pin_basis(actor,matched):
            if not requested_pin or requested_pin not in matched:return None
            try:
                binding=matched[requested_pin];owner_row=registry.async_get(anchor);entry=registry.async_get(requested_pin)
                if not owner_row or not entry or entry.unique_id!=binding.native_rule_id:return None
                area=ar.async_get(hass).async_get_area(owner_row.area_id) if owner_row.area_id else None
                if not area:return None
                tags={tag for tag in owner_row.labels & area.labels if tag!='habitus_zone' and lr.async_get(hass).async_get_label(tag)}
                if len(tags)!=1:return None
                component=native_component(hass,'automation')
                runtime=component.get_entity(requested_pin) if component else None
                return historical_pin_basis(actor,connection.refresh_token_id,anchor,owner_row,entry,
                    hass.states.get(requested_pin),runtime,area,next(iter(tags)))
            except (ValueError,TypeError,KeyError,AttributeError,OverflowError,RecursionError):return None

        try:
            first=await bindings()
            if first is None:raise ValueError('scope')
            pin_before=pin_basis(owner,first)
            await async_restore_traces(hass)
            newest=dt_util.utcnow()
            earliest=newest-timedelta(minutes=15)

            proofs=[];trace_revisions={}
            for started,name,run_id in recent_native_trace_candidates(hass,first,earliest,newest):
                recorded_revision=None
                async def current_scope():
                    return (await bindings() or {}).get(name)
                async def trace(key,selected):
                    nonlocal recorded_revision
                    raw=await async_get_trace(hass,key,selected)
                    if pin_before is not None and name==requested_pin and isinstance(raw,Mapping):
                        from .automation_yaml import revision
                        recorded_revision=historical_config_revision(raw.get('config'),revision)
                    return raw
                proof=await read_brain_run(resolve_scope=current_scope,read_trace=trace,run_id=run_id,
                                          can_read=lambda entity:readable_target(owner,entity))
                if proof:
                    if recorded_revision is not None:trace_revisions[len(proofs)]=recorded_revision
                    proofs.append(dict(proof,started=started.isoformat()))
                if len(proofs)==4:break
            final=await bindings(with_user=True)
            if final is None or final[1]!=first:raise ValueError('scope changed')
            latest=final[0]
            timer_witnesses={}
            active=native_active_paths(hass,registry,latest,anchor,first,dt_util.utcnow(),rule_states=final[2],
                                       timer_witnesses=timer_witnesses)
            # This additive identity is derived only from already-proven
            # current timer State objects, never historical traces or a fresh
            # separate state lookup. Missing identity leaves the original
            # read-only path receipt intact, without granting a map node.
            if timer_witnesses and len(registry.entities)<=20000:
                timer_identities={}
                try:
                    passive=native_passive_timer_helpers(hass,registry,registry.entities.values(),anchor,latest,
                        captured_states=timer_witnesses,identities_out=timer_identities)
                except (ValueError,TypeError,KeyError,AttributeError):
                    passive=None # optional node identity must not erase the existing receipt
                if passive and timer_identities:
                    current_timers={row['entity'] for row in passive['items'] if row['state']=='active'}
                    identities={row['entity']:row for row in timer_identities['items'] if row['entity'] in current_timers}
                    for path in active:
                        if path['timer'] in identities:path['timer_identity']=identities[path['timer']]
            for index,proof in enumerate(proofs):
                if not all(readable_target(latest,entity) for entity in proof.get('resolved_targets',[])):
                    proof.pop('resolved_targets',None);trace_revisions.pop(index,None)
            if pin_before is not None:
                proofs=attach_historical_pin_receipts(proofs,trace_revisions,pin_before,pin_basis(latest,final[1]))
        except (ValueError,TypeError,KeyError,AttributeError,TimeoutError):
            connection.send_error(msg['id'],'unavailable','No verified zone scope');return
        if pin_watched and not pin_watch_current(connection,msg,pin_lease):
            connection.send_error(msg['id'],'unavailable','Historical pin watch unavailable');return
        connection.send_result(msg['id'],{'runs':proofs,'active_paths':active})

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/brain_overview_active_paths',vol.Required('anchors'):[str]})
    @ws.async_response
    async def brain_overview_active_paths(_hass,connection,msg):
        if not OVERVIEW_ACTIVE_PATHS_READY:
            connection.send_error(msg['id'],'unavailable','Overview proof not available');return
        from homeassistant.components.trace.util import async_restore_traces
        from homeassistant.util import dt as dt_util
        anchors=msg['anchors']
        if not 1<=len(anchors)<=13 or len(set(anchors))!=len(anchors):
            connection.send_error(msg['id'],'unavailable','Overview scope unavailable');return
        try:
            owner=await source._principal(connection)
            if not owner or not owner.is_admin or not source._active():raise ValueError('scope')
            await async_restore_traces(hass)
            user=await source._principal(connection)
            if not user or user.id!=owner.id or not user.is_admin or not source._active():raise ValueError('scope')
            result=native_overview_active_paths(hass,er.async_get(hass),user,anchors,dt_util.utcnow())
        except (ValueError,TypeError,KeyError,AttributeError,TimeoutError):
            connection.send_error(msg['id'],'unavailable','Overview scope unavailable');return
        connection.send_result(msg['id'],result)

    @ws.websocket_command({'type':DOMAIN+'/temperature',**schema,vol.Required('revision'):str,
                           vol.Optional('temperature'):vol.Any(float,int),vol.Optional('observed'):str,
                           vol.Optional('step_direction'):vol.In((-1,1))})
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
        # Match the stock frontend's unit-specific step only for the exact
        # single target. Missing step is normal; an invalid reported step is
        # not evidence for a different capability. Do not infer a unit.
        unit=hass.config.units.temperature_unit
        declared=attrs.get('target_temp_step')
        step=(1 if unit=='°F' else 0.5) if declared is None and unit in ('°C','°F') else declared
        features=attrs.get('supported_features')
        step_ready=(unit in ('°C','°F') and isinstance(features,int) and not isinstance(features,bool) and features>=0 and features&1
            and not features&2 and type(step) in (float,int) and isfinite(step) and 0<step<=maximum-minimum)
        # Measured temperature and heating activity may change naturally.
        # Mode, target, limits, unit, step or target capabilities invalidate.
        observed=sha256(json.dumps([state.state,minimum,maximum,value,unit,step if step_ready else None,features],
                                   separators=(',',':')).encode()).hexdigest()
        if 'temperature' not in msg:
            if 'step_direction' in msg:
                connection.send_error(msg['id'],'unavailable','No direct target');return
            reply={'min':minimum,'max':maximum,'value':value,'observed':observed}
            if step_ready:reply.update(step=step,unit=unit,mode=state.state)
            connection.send_result(msg['id'],reply);return
        if msg.get('observed')!=observed:
            connection.send_error(msg['id'],'changed','Refresh required');return
        target=msg['temperature']
        if type(target) not in (float,int) or not isfinite(target) or not minimum<=target<=maximum:
            connection.send_error(msg['id'],'unavailable','Outside current bounds');return
        if 'step_direction' in msg:
            from decimal import Decimal
            direction=msg['step_direction']
            if type(direction) is not int or direction not in (-1,1) or not step_ready:
                connection.send_error(msg['id'],'unavailable','No direct single-target step');return
            expected=min(Decimal(str(maximum)),max(Decimal(str(minimum)),
                Decimal(str(value))+direction*Decimal(str(step))))
            if expected==Decimal(str(value)) or Decimal(str(target))!=expected:
                connection.send_error(msg['id'],'unavailable','Not the current direct step');return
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

    @ws.websocket_command({'type':DOMAIN+'/scene_capture_preview',vol.Required('anchor'):str,vol.Optional('draft_overlap'):list,vol.Optional('draft_overlap_scope'):str})
    @ws.async_response
    async def scene_capture_preview(_hass,connection,msg):
        user=await source._principal(connection)
        anchor=msg['anchor']
        if not user or not source._active():
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        listing=workspace_listing(hass,er.async_get(hass),user,anchor)
        if listing is None:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        overlap_cap=CORE_VERSION in ('2026.12.2','2026.12.3') and user.is_admin and bool(connection.refresh_token_id)
        desired=msg.get('draft_overlap')
        expected_scope=msg.get('draft_overlap_scope')
        if ('draft_overlap' in msg)!=('draft_overlap_scope' in msg) or ('draft_overlap' in msg and (not overlap_cap
                or not isinstance(expected_scope,str) or not re.fullmatch(r'[0-9a-f]{64}',expected_scope)
                or not valid_draft_overlap_rows(desired,128))):
            connection.send_error(msg['id'],'unavailable','Invalid draft comparison');return
        names={row['entity']:row['name'] for row in listing['members'] if row['entity'].startswith('light.')
               and all(user.permissions.check_entity(row['entity'],p) for p in (POLICY_READ,POLICY_CONTROL))}
        states={};draft_proofs={}
        for entity in names:
            found=current(hass,anchor,entity)
            row=found[1] if found else None
            if row:
                states[entity]={'entity_id':entity,'state':row.state,'attributes':dict(row.attributes)}
                if overlap_cap:draft_proofs[entity]=found
        captured=capture_scene(states,set(names),{'light'})
        writable=bool(managed_scenes and managed_scenes.writable(user) and captured.entities)
        result={'anchor':anchor,'rows':[
            {'entity':key,'name':names[key],'state':value} for key,value in captured.entities.items()
        ],'excluded':len(captured.skipped),'writable':writable}
        scope_revision=None;eligible={}
        if overlap_cap:
            from .scene_leaf_identity import single_leaf
            registry=er.async_get(hass)
            owner=registry.async_get(anchor)
            area=ar.async_get(hass).async_get_area(owner.area_id) if owner and owner.area_id else None
            labels=lr.async_get(hass)
            tags={tag for tag in owner.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
            # Scope identity uses the same captured rows/proofs, not another
            # State query. Exact actor/session/anchor and registry identities
            # are hashed; neither session nor the registry IDs are returned.
            if len(registry.entities)<=20000 and len(tags)==1 and owner.id:
                for entity in captured.entities:
                    found=draft_proofs.get(entity);entry=registry.async_get(entity)
                    if (found and entry and entry.id==found[0].registry_id and tags<=entry.labels and
                            entry.platform not in ('group','template','switch_as_x') and single_leaf(hass,entry,found[1])):
                        eligible[entity]=found[0]
                if eligible:
                    scope_revision=sha256(json.dumps([user.id,connection.refresh_token_id,anchor,owner.id,area.id,sorted(tags),
                        sorted((entity,binding.registry_id,binding.revision) for entity,binding in eligible.items())],
                        separators=(',',':')).encode()).hexdigest()
                    result['draft_overlap_capability']={'schema':'pilotsuite/draft-overlap/1','anchor':anchor,'actor':user.id,
                        'scope_revision':scope_revision}
        if desired is not None:
            review={'desired':desired,'status':'unknown','scope_revision':scope_revision}
            if expected_scope==scope_revision and all(row['entity'] in eligible for row in desired):
                try:projected=scene_rule_oppositions(user,anchor,{row['entity']:row['state'] for row in desired})
                except (ValueError,TypeError,KeyError,AttributeError):projected=None
                if projected is not None:
                    _,matches,truncated=projected
                    review.update(status='observed',coverage='literal_zone_rules_only',rows=matches,truncated=truncated)
            result['draft_overlap']=review
        if scene_live_test and (cap:=scene_live_test.capability(user,anchor)):
            result['scene_live_test']=cap
        if writable:
            result['managed_save']={'schema':'pilotsuite/managed-scene-save/1',
                'authorized':True,'anchor':anchor,'actor':user.id}
        if writable and managed_scenes.edited_writable(user):
            result['managed_edited_save']={'schema':'pilotsuite/managed-scene-edited-save/1',
                'authorized':True,'anchor':anchor,'actor':user.id}
        connection.send_result(msg['id'],result)

    def scene_overlap_snapshot(user,session,anchor,entity,expected,*,include_rules=False,draft_targets=None):
        from homeassistant.components.homeassistant.scene import DATA_PLATFORM,HomeAssistantScene
        from .automation_yaml import revision
        from .parameters import native_component
        if CORE_VERSION not in ('2026.12.2','2026.12.3') or not user or not user.is_admin or not session:return None
        found=native_scene(hass,anchor,entity,user)
        if not found or found[0].revision!=expected:return None
        platform=hass.data.get(DATA_PLATFORM);obj=platform.entities.get(entity) if platform else None
        if type(obj) is not HomeAssistantScene:return None
        registry=er.async_get(hass)
        if len(registry.entities)>20000:return None
        live={key:hass.states.get(key) for key in found[2]}
        changes=compare_loaded_light_scene(obj.scene_config.states,live,found[2])
        if not changes or any(row.target.get('state') not in ('on','off') for row in changes):return None
        for key in found[2]:
            row=registry.async_get(key);sample=live[key]
            if not row or row.platform in ('group','template','switch_as_x') or not sample or 'entity_id' in sample.attributes or sample.attributes.get('is_hue_group') is True:return None
            if row.platform=='hue':
                lights=native_component(hass,'light');loaded_light=lights.get_entity(key) if lights else None
                if not loaded_light or hasattr(loaded_light,'hue_group'):return None
        # Include exact saved target states; existing scene revision covers membership, not desired target values.
        token=revision((user.id,session,anchor,entity,expected,[(row.entity,row.target,
            obj.scene_config.states[row.entity].state,dict(obj.scene_config.states[row.entity].attributes)) for row in changes]))
        if not include_rules:return token,obj
        targets={row.entity:row.target['state'] for row in changes}
        if draft_targets is not None:
            if not set(draft_targets)<=set(targets):return None
            targets=draft_targets
        projected=scene_rule_oppositions(user,anchor,targets)
        if projected is None:return None
        proofs,matches,truncated=projected
        result=token,obj,proofs,matches,truncated
        if draft_targets is not None:
            # COPY gets the same post-authority live readback, not the pre-await
            # current states or a separate all-zone capture. The first five
            # fields remain exact original/loaded rule proof as in saved view.
            result+=([{'entity':row.entity,'name':live[row.entity].name if live[row.entity] else row.entity,
                       'status':row.status,'current':row.current,'target':row.target} for row in changes],)
        return result

    def scene_rule_oppositions(user,anchor,targets):
        from homeassistant.components.automation.entity import AutomationEntity
        from .automation_yaml import revision
        from .parameters import native_component
        from .zone_scene_snapshot import configured_scene_oppositions
        registry=er.async_get(hass)
        bindings=native_brain_trace_bindings(hass,registry,user,anchor)
        if bindings is None:return None
        component=native_component(hass,'automation');matches=[];proofs=[]
        for rule,binding in sorted(bindings.items()):
            row=registry.async_get(rule)
            if (not row or row.entity_id!=rule or row.disabled or row.hidden_by or not row.id or row.unique_id!=binding.native_rule_id
                    or not user.permissions.check_entity(rule,POLICY_CONTROL)):continue
            device=dr.async_get(hass).async_get(row.device_id) if row.device_id else None
            if row.device_id and (not device or device.disabled_by):continue
            identity=(row.id,row.unique_id,row.platform,row.area_id,row.device_id,sorted(row.labels),
                      getattr(device,'area_id',None),sorted(getattr(device,'labels',())))
            runtime=component.get_entity(rule) if component else None;state=hass.states.get(rule)
            if (type(runtime) is not AutomationEntity or runtime.unique_id!=binding.native_rule_id or not state or state.state!='on'
                    or state.attributes.get('restored') or state.attributes.get('assumed_state')):continue
            config=runtime.raw_config
            if not isinstance(config,dict):continue
            try:rev=revision(config)
            except (ValueError,TypeError):continue
            proofs.append((identity,runtime,rev))
            for leaf,direction in configured_scene_oppositions(config,targets):
                matches.append({'rule':rule,'rule_name':state.name,'entity':leaf,'direction':direction})
        # At most three independently matched exact pairs, no broader target names or counts.
        return tuple(proofs),matches[:3],len(matches)>3

    from .native_scene_aftercheck import SCENE_AFTERCHECK_READY,NativeSceneAftercheck
    def watch_scene_workspace(invalidate):
        from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED
        from homeassistant.core import callback
        from homeassistant.helpers.dispatcher import async_dispatcher_connect
        @callback
        def changed(_change,entry):
            if entry.entry_id==source.workspace_entry_id or entry.domain==DOMAIN:invalidate(None)
        return async_dispatcher_connect(hass,SIGNAL_CONFIG_ENTRY_CHANGED,changed)
    scene_aftercheck=NativeSceneAftercheck(hass,source,registry=er.async_get(hass),resolve=current,
        scene_snapshot=scene_overlap_snapshot,watch_workspace=watch_scene_workspace) if SCENE_AFTERCHECK_READY is True and CORE_VERSION in ('2026.12.2','2026.12.3') else None
    executor.scene_aftercheck=scene_aftercheck

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/scene_aftercheck_watch',**schema,vol.Required('revision'):str,
                           vol.Required('aftercheck_id'):str})
    @ws.async_response
    async def scene_aftercheck_watch(_hass,connection,msg):
        unavailable=lambda:connection.send_error(msg['id'],'unavailable','Scene aftercheck watch unavailable')
        if scene_aftercheck is None or executor.scene_aftercheck is not scene_aftercheck:
            unavailable();return
        record=scene_aftercheck.watch_candidate(connection,msg['anchor'],msg['entity'],msg['revision'],msg['aftercheck_id'])
        if record is None:unavailable();return
        latest=await self_admin(connection)
        if not latest or not scene_aftercheck.attach_watch(connection,msg['id'],record,latest):
            unavailable();return
        connection.send_result(msg['id'])

    @ws.websocket_command({'type':DOMAIN+'/scene_difference',**schema,vol.Required('revision'):str,vol.Optional('include_overlap_review'):bool,vol.Optional('overlap_revision'):str,vol.Optional('draft_overlap'):list,vol.Optional('include_scene_aftercheck'):bool,vol.Optional('aftercheck_id'):str,vol.Optional('mixed_dry_only'):bool,
        vol.Optional('departure_choices'):{vol.Required('candidates'):[str]},
        vol.Optional('departure_coverage'):{vol.Required('scene_proof'):str,vol.Required('selected'):[
            {vol.Required('entity'):str,vol.Required('proof'):str,vol.Required('role'):vol.In(('check','exempt'))}]}})
    @ws.async_response
    async def scene_difference(_hass,connection,msg):
        from homeassistant.components.homeassistant.scene import DATA_PLATFORM, HomeAssistantScene

        user=await source._principal(connection)
        entity=msg['entity']
        if 'departure_choices' in msg or 'departure_coverage' in msg:
            # Additive read-only modes on this deliberate comparison route;
            # never create execution/aftercheck/overlap proofs or infer a grant.
            from .native_departure_coverage import valid_departure_request, review_departure_coverage
            choices,coverage=msg.get('departure_choices'),msg.get('departure_coverage')
            session=connection.refresh_token_id
            if (not user or not source._active() or not session
                    or CORE_VERSION not in ('2026.12.2','2026.12.3')
                    or not valid_departure_request(choices,coverage)
                    or any(key in msg for key in ('include_overlap_review','overlap_revision','draft_overlap',
                                                 'include_scene_aftercheck','aftercheck_id'))
                    or ('mixed_dry_only' in msg and msg['mixed_dry_only'] is not True)):
                connection.send_error(msg['id'],'unavailable','Departure review unavailable');return
            latest=await source._principal(connection)
            if (not latest or latest.id!=user.id or latest.is_admin!=user.is_admin
                    or not source._active() or connection.refresh_token_id!=session):
                connection.send_error(msg['id'],'unavailable','Departure review unavailable');return
            # One synchronous final native proof+State capture; no later await,
            # Recorder/transport call, service, stored selection or action grant.
            result=review_departure_coverage(hass,latest,session,msg['anchor'],entity,msg['revision'],
                key=departure_coverage_key,mixed=msg.get('mixed_dry_only') is True,choices=choices,coverage=coverage)
            if result is None:
                connection.send_error(msg['id'],'unavailable','Departure review unavailable');return
            connection.send_result(msg['id'],{'entity':entity,'revision':msg['revision'],
                'departure_choices' if choices is not None else 'departure_coverage':result});return
        observation_id=msg.get('aftercheck_id')
        if 'aftercheck_id' in msg and (msg.get('include_scene_aftercheck') is not True
                or not re.fullmatch(r'[a-f0-9]{32}',observation_id)
                or any(k in msg for k in ('include_overlap_review','overlap_revision','draft_overlap','mixed_dry_only'))):
            connection.send_error(msg['id'],'unavailable','Invalid observation reference');return
        if msg.get('mixed_dry_only') is True:
            if any(k in msg for k in ('include_overlap_review','overlap_revision','draft_overlap','include_scene_aftercheck','aftercheck_id')):
                connection.send_error(msg['id'],'unavailable','Dry comparison only');return
            dry=mixed_scene_dry(hass,msg['anchor'],entity,user) if user and source._active() else None
            if not dry or dry[0]['revision']!=msg['revision']:
                connection.send_error(msg['id'],'changed','Refresh required');return
            connection.send_result(msg['id'],{'entity':entity,'revision':dry[0]['revision'],
                'dry_only':True,'rows':dry[1]});return
        found=native_scene(hass,msg['anchor'],entity,user) if user and source._active() else None
        if not found or found[0].revision!=msg['revision']:
            if scene_aftercheck is not None and msg.get('include_scene_aftercheck') is True:scene_aftercheck.discard_review(connection,observation_id)
            connection.send_error(msg['id'],'changed','Refresh required');return
        platform=hass.data.get(DATA_PLATFORM)
        obj=platform.entities.get(entity) if platform else None
        if not isinstance(obj,HomeAssistantScene):
            connection.send_error(msg['id'],'unavailable','Loaded native scene not available');return
        live={key:hass.states.get(key) for key in found[2]}
        changes=compare_loaded_light_scene(obj.scene_config.states,live,found[2])
        if changes is None:
            connection.send_error(msg['id'],'changed','Refresh required');return
        result={'entity':entity,'revision':found[0].revision,'rows':[
            {'entity':row.entity,'name':live[row.entity].name if live[row.entity] else row.entity,
             'status':row.status,'current':row.current,'target':row.target} for row in changes
        ]}
        requested=msg.get('overlap_revision')
        if 'draft_overlap' in msg:
            # Same original scene token, exact copied subset and existing
            # static projector. No new mutation/receipt semantics or mixed
            # scene/aftercheck path, and no authority inherited from the UI.
            desired=msg['draft_overlap'];session=connection.refresh_token_id
            if (not isinstance(requested,str) or not re.fullmatch(r'[a-f0-9]{64}',requested)
                    or not valid_draft_overlap_rows(desired,32)
                    or any(key in msg for key in ('include_overlap_review','include_scene_aftercheck','aftercheck_id','mixed_dry_only'))):
                connection.send_error(msg['id'],'unavailable','Invalid draft comparison');return
            targets={row['entity']:row['state'] for row in desired}
            try:
                before=scene_overlap_snapshot(user,session,msg['anchor'],entity,msg['revision'],include_rules=True,draft_targets=targets)
                if not before or before[0]!=requested:raise ValueError('scope')
                latest=await self_admin(connection)
                if not latest or latest.id!=user.id or connection.refresh_token_id!=session:raise ValueError('scope')
                after=scene_overlap_snapshot(latest,session,msg['anchor'],entity,msg['revision'],include_rules=True,draft_targets=targets)
                if not after or before[:5]!=after[:5]:raise ValueError('scope')
                result['rows']=after[5]
                result['draft_overlap']={'desired':desired,'status':'observed','scope_revision':requested,
                    'coverage':'literal_zone_rules_only','rows':after[3],'truncated':after[4]}
            except (ValueError,TypeError,KeyError,AttributeError):
                connection.send_error(msg['id'],'unavailable','Refresh required');return
            connection.send_result(msg['id'],result);return
        if msg.get('include_overlap_review') is True or requested is not None:
            session=connection.refresh_token_id
            try:
                before=scene_overlap_snapshot(user,session,msg['anchor'],entity,msg['revision'],include_rules=requested is not None)
                if requested is not None:
                    if not before or before[0]!=requested:raise ValueError('scope')
                    latest=await self_admin(connection)
                    if not latest or latest.id!=user.id or connection.refresh_token_id!=session:raise ValueError('scope')
                    after=scene_overlap_snapshot(latest,session,msg['anchor'],entity,msg['revision'],include_rules=True)
                    if not after or before!=after:raise ValueError('scope')
                    result['overlap_review']={'revision':requested,'coverage':'literal_zone_rules_only','rows':after[3],'truncated':after[4]}
                elif before:result['overlap_revision']=before[0]
            except (ValueError,TypeError,KeyError,AttributeError):
                if requested is not None:
                    connection.send_error(msg['id'],'unavailable','Refresh required');return
        if msg.get('include_scene_aftercheck') is True:
            result['aftercheck']={'status':'unknown'}
            if scene_aftercheck is not None and observation_id is not None:
                session=connection.refresh_token_id
                latest=await self_admin(connection)
                if not latest or latest.id!=user.id or connection.refresh_token_id!=session:
                    scene_aftercheck.discard_review(connection,observation_id)
                    connection.send_error(msg['id'],'unavailable','Refresh required');return
                fresh=native_scene(hass,msg['anchor'],entity,latest)
                active_obj=platform.entities.get(entity) if platform else None
                if not fresh or fresh[0]!=found[0] or active_obj is not obj:
                    scene_aftercheck.discard_review(connection,observation_id)
                    connection.send_error(msg['id'],'changed','Refresh required');return
                # The explicit response may not reuse pre-await current values.
                live={key:hass.states.get(key) for key in fresh[2]}
                changes=compare_loaded_light_scene(active_obj.scene_config.states,live,fresh[2])
                if changes is None:connection.send_error(msg['id'],'changed','Refresh required');return
                result['rows']=[{'entity':row.entity,'name':live[row.entity].name if live[row.entity] else row.entity,
                                 'status':row.status,'current':row.current,'target':row.target} for row in changes]
                try:result['aftercheck']=scene_aftercheck.review_watched(connection,fresh[0],observation_id)
                except Exception:pass
        if scene_live_test and (cap:=scene_live_test.capability(user,msg['anchor'])):
            result['scene_live_test']=cap
        connection.send_result(msg['id'],result)

    @ws.websocket_command({'type':DOMAIN+'/scene_preview',**schema,vol.Required('revision'):str,vol.Optional('observe_aftercheck'):bool})
    @ws.async_response
    async def scene_preview(_hass,connection,msg):
        session=connection.refresh_token_id;user=await source._principal(connection)
        entity=msg['entity']
        if (not user or not source._active() or not session or connection.refresh_token_id!=session
                or not entity.startswith('scene.')):
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        actor=user.id;admin=user.is_admin
        found=native_scene(hass,msg['anchor'],entity,user)
        if not found or found[0].revision!=msg['revision']:
            connection.send_error(msg['id'],'changed','Refresh required');return
        proof=await executor.prepare(connection,found[0],'turn_on',observed=found[1])
        if not proof or not source._active() or connection.refresh_token_id!=session:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        result={'proof':proof,'targets':len(found[2]),'name':found[1].name}
        if msg.get('observe_aftercheck') is True:
            result['aftercheck_available']=False
            if scene_aftercheck is not None:
                latest=await self_admin(connection)
                if latest and latest.id==actor and latest.is_admin==admin and source._active() and connection.refresh_token_id==session:
                    try:
                        observation_id=scene_aftercheck.arm(connection,found[0],proof,principal=latest)
                        if observation_id is not None:
                            result['aftercheck_available']=True
                            result['aftercheck_id']=observation_id
                    except Exception:pass
        # Reuse the same admitted static light leaves and pure comparison
        # used by scene_difference. No second browser request or action;
        # never export pre-await State or acquire a new control grant.
        latest=await source._principal(connection)
        if (not latest or latest.id!=actor or latest.is_admin!=admin
                or not source._active() or not session or connection.refresh_token_id!=session):
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        fresh=native_scene(hass,msg['anchor'],entity,latest)
        if fresh and fresh[0]==found[0] and fresh[1] is found[1] and fresh[2]==found[2]:
            try:
                from homeassistant.components.homeassistant.scene import DATA_PLATFORM,HomeAssistantScene
                platform=hass.data.get(DATA_PLATFORM)
                obj=platform.entities.get(entity) if platform else None
                if type(obj) is HomeAssistantScene:
                    live={key:hass.states.get(key) for key in fresh[2]}
                    changes=compare_loaded_light_scene(obj.scene_config.states,live,fresh[2])
                    if changes is not None:
                        result['comparison']={'entity':entity,'revision':fresh[0].revision,'rows':[
                            {'entity':row.entity,'name':live[row.entity].name[:120] if live[row.entity] is not None
                             and live[row.entity].entity_id==row.entity and isinstance(live[row.entity].name,str) else row.entity,
                             'status':row.status,'current':row.current,'target':row.target} for row in changes]}
            except (AttributeError,KeyError,TypeError,ValueError):pass
        connection.send_result(msg['id'],result)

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
        from .automation_yaml import (TEXT_LIMIT, difference, native_edit_view, one_existing,
                                      parse_draft, plain_yaml, revision as hash_rule, save_rollback)
        anchor,entity,operation=msg['anchor'],msg['entity'],msg['operation']
        reg=er.async_get(hass)
        owner=await self_admin(connection)
        view=native_edit_view(hass)
        if not owner or not view or not hass.services.has_service('automation','reload'):
            connection.send_error(msg['id'],'unavailable','Der Originaleditor ist hier nicht verfügbar.');return

        async def identity():
            return await automation_identity(connection,anchor,entity,owner.id)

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
            registry=er.async_get(hass)
            entry=registry.async_get(existing.entity_id)
            current=dashboard_end_scope(hass,registry,latest,anchor,existing.entity_id)
            if not entry or entry.entity_id!=existing.entity_id or not current or current[2] is not existing:
                rows.append({'anchor':anchor,'status':'dashboard_action_not_verified'});continue
            row={'anchor':anchor,'entity':existing.entity_id,'name':existing.name,
                 'registry_id':entry.id,'missing_roles':sorted({END_LABEL,CONTROL_LABEL}-entry.labels)}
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

    end_adoption_plans={}

    def adoption_scope(user,anchor,entity,registry_id,state):
        """Strictly a proposed label change to an already loaded original.

        The dashboard identifies the intended script, not authority to run it.
        Every role and area check is repeated synchronously before writing.
        """
        registry=er.async_get(hass)
        entry=registry.async_get(entity)
        a=registry.async_get(anchor)
        current=dashboard_end_scope(hass,registry,user,anchor,entity)
        if (not entry or entry.id!=registry_id or not a or not current or current[2] is not state
                or not user.is_admin or not source._active()):return None
        tag=current[0]
        anchor_state=hass.states.get(anchor)
        device=dr.async_get(hass).async_get(a.device_id) if a.device_id else None
        area=ar.async_get(hass).async_get_area(a.area_id)
        if (not area or (a.device_id and (not device or device.disabled_by)) or not anchor_state
                or anchor_state.state not in ('on','off') or anchor_state.attributes.get('device_class') not in ('occupancy','presence')
                or anchor_state.attributes.get('restored') or anchor_state.attributes.get('assumed_state')):return None
        # Hidden/disabled alternatives still block selection, before filters.
        if any(r.domain=='script' and r.id!=entry.id and tag in r.labels and END_LABEL in r.labels
               for r in registry.entities.values()):return None
        labels=lr.async_get(hass)
        required={END_LABEL,CONTROL_LABEL}
        missing=required-entry.labels
        if not missing or not all(labels.async_get_label(role) for role in required):return None
        # All existing labels must still have a real registry entry; unknown
        # tags cannot be turned into authority by adding role labels.
        if not all(labels.async_get_label(label) for label in a.labels|entry.labels):return None
        content=loaded_end_script_revision(hass,entry)
        if not content:return None
        return (current[1],content,frozenset(entry.labels),frozenset(missing),
                (a.id,a.unique_id,a.device_id,area.id,frozenset(a.labels),frozenset(area.labels)),state)

    @ws.websocket_command({'type':DOMAIN+'/end_adoption',vol.Required('anchor'):str,
        vol.Required('entity'):str,vol.Required('registry_id'):str,
        vol.Required('operation'):vol.In(('preview','confirm')),vol.Optional('proof'):str})
    @ws.require_admin
    @ws.async_response
    async def end_adoption(_hass,connection,msg):
        anchor,entity,registry_id=msg['anchor'],msg['entity'],msg['registry_id']
        def reply(status,**fields):connection.send_result(msg['id'],{'status':status,**fields})
        if (CORE_VERSION not in ('2026.12.2','2026.12.3') or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,128}',anchor)
                or not re.fullmatch(r'script\.[a-z0-9_]{1,128}',entity) or not 1<=len(registry_id)<=128):
            reply('unavailable');return
        preview=msg['operation']=='preview'
        binding=None
        # Same core decision guard as grant, revoke and stop. No service is
        # invoked here. Registry and SQLite are separate durable stores.
        async with source._guard:
            now=monotonic()
            for token,plan in tuple(end_adoption_plans.items()):
                if plan[0]<=now or (preview and plan[1] is connection):end_adoption_plans.pop(token,None)
            if not preview:
                proof=msg.get('proof','')
                plan=end_adoption_plans.get(proof) if len(proof)==32 else None
                if not plan or plan[1] is not connection:
                    reply('changed');return
                end_adoption_plans.pop(proof,None) # one use, even on failure
                expiry,_,refresh,actor,planned_anchor,planned_entity,planned_registry,planned,planned_epoch=plan
                if (refresh!=connection.refresh_token_id or (anchor,entity,registry_id)!=(planned_anchor,planned_entity,planned_registry)):
                    reply('changed');return
            user=await self_admin(connection)
            if not user or (not preview and user.id!=actor):reply('unavailable');return
            state=await load_dashboard_end(connection,anchor)
            latest=await self_admin(connection)
            if not latest or latest.id!=user.id or not state or state.entity_id!=entity:
                reply('changed');return
            if not all(lr.async_get(hass).async_get_label(role) for role in (END_LABEL,CONTROL_LABEL)):
                reply('required_labels_missing');return
            scope=adoption_scope(latest,anchor,entity,registry_id,state)
            if not scope:reply('changed');return
            # Only inspect the decision ledger for the already proven original;
            # an arbitrary registry ID or lost principal cannot reveal grants.
            try:
                epoch,prior=await hass.async_add_executor_job(source._ledger.end_adoption_snapshot,anchor,registry_id)
            except Exception:
                reply('unavailable');return
            fresh_state=await load_dashboard_end(connection,anchor)
            latest=await self_admin(connection)
            if not latest or latest.id!=user.id or fresh_state is not state:
                reply('changed');return
            fresh_scope=adoption_scope(latest,anchor,entity,registry_id,fresh_state)
            if not fresh_scope or fresh_scope[:-1]!=scope[:-1] or fresh_scope[-1] is not scope[-1]:
                reply('changed');return
            scope=fresh_scope
            if prior:
                # Adding a previously removed role could revive a still-stored
                # historical grant for any other actor even before our CAS.
                reply('prior_grant_review_required');return
            if not preview and epoch!=planned_epoch:reply('changed');return
            if preview:
                if len(end_adoption_plans)>=32:reply('unavailable');return
                token=token_urlsafe(24)
                end_adoption_plans[token]=(monotonic()+60,connection,connection.refresh_token_id,latest.id,anchor,entity,registry_id,scope,epoch)
                reply('preview',proof=token,seconds=60,anchor=anchor,entity=entity,registry_id=registry_id,
                      name=state.name,missing_roles=sorted(scope[3]));return
            if expiry<=monotonic() or connection.refresh_token_id!=refresh or scope[:-1]!=planned[:-1] or scope[-1] is not planned[-1]:
                reply('changed');return
            # No await from exact scope comparison through label-only mutation
            # and fresh role resolver/readback. Never restore/delete labels.
            registry=er.async_get(hass)
            expected=scope[2]|scope[3]
            try:
                registry.async_update_entity(entity,labels=expected)
                fresh=registry.async_get(entity)
                if not fresh or fresh.id!=registry_id or fresh.labels!=expected:
                    reply('roles_unconfirmed');return
                found=shutdown(hass,anchor)
                if (not found or found[0].registry_id!=registry_id or found[0].member_id!=entity
                        or loaded_end_script_revision(hass,fresh)!=scope[1]):
                    reply('roles_adopted_grant_unconfirmed');return
                binding=found[0]
            except Exception:
                reply('roles_unconfirmed');return
        # Do not keep the guard recursively. A concurrent stop/revoke/grant
        # changes the epoch, so the existing decision writer refuses our CAS.
        # Roles stay as read back; no attempt to revert or automatically retry.
        granted=await source._change(connection,'grant',subject=user.id,binding=binding,action='end_zone',expected_epoch=epoch,expected_token=refresh)
        if granted is None:
            reply('roles_adopted_grant_unconfirmed');return
        if not await source.prepare(connection,binding,'end_zone'):
            reply('roles_adopted_grant_unconfirmed');return
        reply('adopted',anchor=anchor,entity=entity,registry_id=registry_id)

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

    @ws.websocket_command({'type':DOMAIN+'/light_undo_preview',**schema,vol.Required('candidate'):str})
    @ws.async_response
    async def light_undo_preview(_hass,connection,msg):
        if combined_undo:
            connection.send_error(msg['id'],'unavailable','Use witnessed zone Undo');return
        found=await load(connection,msg)
        candidate=msg['candidate']
        if found and re.fullmatch(r'[A-Za-z0-9_-]{32}',candidate):
            user,binding,state=found
            row=er.async_get(hass).async_get(binding.member_id)
            if (row and row.domain=='light' and row.platform not in ('group','switch_as_x','template')
                    and capable(hass,state,'turn_off') and turn_on_undo.consume(candidate,connection,binding,state)):
                proof=await executor.prepare(connection,binding,'turn_off',observed=state,undo=True)
                if proof:
                    connection.send_result(msg['id'],{'proof':proof,'action':'turn_off', 'seconds':10});return
        connection.send_error(msg['id'],'unavailable','Undo not currently confirmed')

    @ws.websocket_command({'type':DOMAIN+'/confirm',vol.Required('proof'):str})
    @ws.async_response
    async def confirm(_hass,connection,msg):
        if combined_undo:
            receipt=await scene_live_test.direct_confirm(connection,msg['proof'],msg)
        else:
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

    @ws.websocket_command({'type':DOMAIN+'/dialog',vol.Required('question'):str,vol.Optional('selection'):str,
                           vol.Optional('measurement_only'):bool})
    @ws.async_response
    async def dialog(_hass,connection,msg):
        from .dialog import answer
        user=await source._principal(connection)
        selection=msg.get('selection')
        measurement_only=msg.get('measurement_only') is True
        if (not user or not source._active() or not 1<=len(msg['question'])<=2500
                or (selection is not None and len(selection)!=64)
                or ('measurement_only' in msg and (not measurement_only or selection is not None))):
            connection.send_error(msg['id'],'unavailable','No verified user scope');return
        connection.send_result(msg['id'],answer(hass,user,msg['question'],selection,measurement_only=measurement_only))

    for handler in (ai_task_catalogue,workspace,zone_label_membership,weather_reference,label_metadata,afterrun_review,afterrun_trial,brain_motion_routes,zone_activity,zone_media_command,zone_camera_access,zone_camera_stream,historical_pin_watch,brain_topology,brain_runs,brain_overview_active_paths,review_grants,confirm_grants,temperature,vacuum,scene_capture_preview,scene_aftercheck_watch,scene_difference,scene_preview,scene_existing,automation_yaml,managed_scene_automation_link,managed_scene_device_grant,managed_scene_device_setup,dashboard_threshold,native_zone_buttons,review_end_adoption,end_adoption,end_status,end_preview,inspect,preview,parameter,light_undo_preview,confirm,dialog):ws.async_register_command(hass,handler)
    ws.async_register_command(hass,workspace_diagnostics)
    if CORE_VERSION in ('2026.12.2','2026.12.3'):ws.async_register_command(hass,rule_stop_review)
    if timeline_run_preview is True:
        await hass.http.async_register_static_paths([
            StaticPathConfig('/pilotsuite-single-action/zone-timeline-run-proof-v1.js',
                             str(Path(__file__).with_name('zone_timeline_run_proof.js')),False),
        ])
    url='/pilotsuite-single-action/zone-v27.js'
    await hass.http.async_register_static_paths([
        StaticPathConfig(url,str(Path(__file__).with_name('zone.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-v7.js',str(Path(__file__).with_name('native_brain.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-anatomy-renderer-v1.js',str(Path(__file__).with_name('brain_anatomy_renderer.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-anatomy-slots-v1.js',str(Path(__file__).with_name('brain_anatomy_slots.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-anatomy-preferences-v1.js',str(Path(__file__).with_name('brain_anatomy_preferences.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-anatomy-paint-v1.js',str(Path(__file__).with_name('brain_anatomy_paint.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-anatomy-vertices-v1.bin',str(Path(__file__).with_name('brain-anatomy-vertices-v1.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-anatomy-indices-v1.bin',str(Path(__file__).with_name('brain-anatomy-indices-v1.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-anatomy-segments-v1.json',str(Path(__file__).with_name('brain-anatomy-segments-v1.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-anatomy-attribution-v1.txt',str(Path(__file__).with_name('brain-anatomy-attribution-v1.txt')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-attribution.txt',str(Path(__file__).with_name('brain-volume-r48-v1-attribution.txt')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-manifest.json',str(Path(__file__).with_name('brain-volume-r48-v1-manifest.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-overview.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-overview.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-overview.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-overview.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-overview.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-overview.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-0.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-0.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-0.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-0.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-0.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-0.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-1.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-1.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-1.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-1.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-1.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-1.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-10.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-10.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-10.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-10.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-10.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-10.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-11.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-11.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-11.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-11.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-11.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-11.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-12.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-12.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-12.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-12.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-12.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-12.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-2.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-2.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-2.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-2.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-2.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-2.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-3.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-3.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-3.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-3.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-3.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-3.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-4.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-4.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-4.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-4.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-4.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-4.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-5.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-5.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-5.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-5.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-5.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-5.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-6.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-6.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-6.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-6.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-6.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-6.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-7.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-7.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-7.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-7.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-7.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-7.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-8.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-8.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-8.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-8.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-8.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-8.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-9.indices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-9.indices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-9.ranges.json',str(Path(__file__).with_name('brain-volume-r48-v1-slot-9.ranges.json')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-volume-r48-v1-slot-9.vertices.bin',str(Path(__file__).with_name('brain-volume-r48-v1-slot-9.vertices.bin')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-motion-routes-v1.js',str(Path(__file__).with_name('brain_motion_routes_view.js')),False),
        StaticPathConfig('/pilotsuite-single-action/zone-activity-v2.js',str(Path(__file__).with_name('zone_activity_panel.js')),False),
        StaticPathConfig('/pilotsuite-single-action/zone-media-detail-v1.js',str(Path(__file__).with_name('zone_media_detail.js')),False),
        StaticPathConfig('/pilotsuite-single-action/zone-camera-detail-v1.js',str(Path(__file__).with_name('zone_camera_detail.js')),False),
        StaticPathConfig('/pilotsuite-single-action/habitus-native-preview-v1.js',str(Path(__file__).with_name('habitus_native_preview.js')),False),
        StaticPathConfig('/pilotsuite-single-action/afterrun-review-v1.js',str(Path(__file__).with_name('afterrun_review_view.js')),False),
        StaticPathConfig('/pilotsuite-single-action/afterrun-guard-review-v1.js',str(Path(__file__).with_name('afterrun_guard_review_view.js')),False),
        StaticPathConfig('/pilotsuite-single-action/zone-scene-capture-v1.js',str(Path(__file__).with_name('zone_scene_capture_view.js')),False),
        StaticPathConfig('/pilotsuite-single-action/managed-scene-capture-v1.js',str(Path(__file__).with_name('managed_scene_capture.js')),False),
        StaticPathConfig('/pilotsuite-single-action/zone_scene_capture_view.js',str(Path(__file__).with_name('zone_scene_capture_view.js')),False),
        StaticPathConfig('/pilotsuite-single-action/managed_scene_catalog.js',str(Path(__file__).with_name('managed_scene_catalog.js')),False),
        StaticPathConfig('/pilotsuite-single-action/managed-scene-grant-v1.js',str(Path(__file__).with_name('managed_scene_grant_view.js')),False),
        StaticPathConfig('/pilotsuite-single-action/managed_scene_save_status.js',str(Path(__file__).with_name('managed_scene_save_status.js')),False),
        StaticPathConfig('/pilotsuite-single-action/brain-scene-v5.js',str(Path(__file__).with_name('shared_brain_scene.js')),False),
    ])
    # Default to the hidden compatibility URL. The opt-in Core entry uses
    # Home Assistant's existing browser session and matches the app admin gate.
    styx_preview=sidebar is True and styx_text_preview is True
    if styx_preview:
        await register_styx_panel_preview(hass,self_admin)
    if sidebar:
        await native_panel_retirement.prepare(hass, source)
        if native_panel_retirement.enabled(source):
            if native_panel_retirement.register_retirement_watch(hass, source) is None:
                raise RuntimeError("PilotSuite retirement watch unavailable")
    register_panel = frontend.async_register_built_in_panel
    visibility = {"show_in_sidebar": sidebar} if "show_in_sidebar" in signature(register_panel).parameters else {}
    register_panel(
        hass, component_name="custom", sidebar_title="PilotSuite" if sidebar else None,
        sidebar_icon="mdi:home-automation" if sidebar else None,
        sidebar_default_visible=sidebar, frontend_url_path=PANEL, require_admin=sidebar,
        config={
            "pilotsuite_control_protocol": NATIVE_CONTROL_PROTOCOL,
            **({native_panel_retirement.WATCH_FLAG: True} if sidebar and native_panel_retirement.enabled(source) else {}),
            "pilotsuite_appearance_profile": True,
            "pilotsuite_appearance_savepoints": True,
            **({"pilotsuite_media_exact_witness": True} if media_witnesses is not None else {}),
            **({"pilotsuite_native_management_watch": True} if NATIVE_MANAGEMENT_WATCH_READY is True and CORE_VERSION in ('2026.12.2','2026.12.3') else {}),
            **({"pilotsuite_styx_text_preview": True} if styx_preview else {}),
            "_panel_custom": {
                "name": "ps-zone-action", "module_url": url, "embed_iframe": False,
                "trust_external": False, "handle_safe_area": False,
            },
        }, **visibility,
    )
    native_panel_retirement.remember(hass, source, PANEL)

    if sidebar:
        wiki_module='/pilotsuite-single-action/wiki-v1.js'
        package=Path(__file__).parent
        await hass.http.async_register_static_paths([
            StaticPathConfig(wiki_module,str(package/'native_wiki.js'),False),
            StaticPathConfig('/pilotsuite-single-action/project-wiki-v1.json',str(package/'project_wiki.json'),False),
        ])
        register_panel(hass,component_name="custom",sidebar_title=None,
            sidebar_default_visible=False,frontend_url_path="pilotsuite-dokumentation",require_admin=True,
            config={"_panel_custom":{"name":"ps-native-wiki","module_url":wiki_module,
                "embed_iframe":False,"trust_external":False,"handle_safe_area":False}},
            **({"show_in_sidebar": False} if visibility else {}))
        native_panel_retirement.remember(hass, source, "pilotsuite-dokumentation")

    if sidebar or http_origin is not None:
        swagger_base='/pilotsuite-single-action/swagger'
        swagger_module=swagger_base+'/panel-v1.js'
        package=Path(__file__).parent
        await hass.http.async_register_static_paths([
            StaticPathConfig(swagger_module,str(package/'native_swagger.js'),False),
            *[StaticPathConfig(swagger_base+'/'+file,str(package/'swagger_native'/file),False)
              for file in ('swagger-ui.css','swagger-ui-bundle.js','swagger-ui-bundle.js.LICENSE.txt','app-openapi.json')],
        ])
        register_panel(hass,component_name="custom",sidebar_title=None,
            sidebar_default_visible=False,frontend_url_path="pilotsuite-swagger",require_admin=True,
            config={"pilotsuite_native_light_http":http_origin is not None,
                "_panel_custom":{"name":"ps-native-swagger","module_url":swagger_module,
                "embed_iframe":False,"trust_external":False,"handle_safe_area":False}})
        native_panel_retirement.remember(hass, source, "pilotsuite-swagger")

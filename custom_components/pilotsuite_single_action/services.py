"""Read-only native actions. Never infer an actor or a WebSocket session."""
from datetime import datetime, timedelta, timezone
from math import isfinite
import re

import probatio as vol
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er

from . import native_workspace_entry as workspace_entry

DOMAIN = workspace_entry.DOMAIN
SERVICE_GET_ZONE_CONTEXT = "get_zone_context"
SERVICE_GET_ZONE_ACTIVITY = "get_zone_activity"
SERVICE_GET_ZONE_ROUTES = "get_zone_routes"
SERVICE_PREVIEW_ZONE_SCENE = "preview_zone_scene"
SERVICE_COMPARE_AFTERRUN = "compare_afterrun"
SERVICE_GET_ZONE_RULE_CONTEXT = "get_zone_rule_context"


def _anchor(value):
    if type(value) is not str or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}", value):
        raise vol.Invalid("expected an explicit binary sensor zone anchor")
    return value


_SCHEMA = vol.Schema({vol.Required("anchor"): _anchor})


def _scene(value):
    if type(value) is not str or not re.fullmatch(r"scene\.[a-z0-9_]{1,128}",value):
        raise vol.Invalid("expected an explicit native scene")
    return value


_SCENE_SCHEMA=vol.Schema({vol.Required("anchor"):_anchor,vol.Required("scene"):_scene})


def _afterrun_entity(domain,value):
    if type(value) is not str or not re.fullmatch(domain+r"\.[a-z0-9_]{1,128}",value):
        raise vol.Invalid("expected an explicit native rule or helper")
    return value


def _afterrun_path(value):
    from .afterrun_native_scope import PATHS
    if type(value) is not str or value not in PATHS:raise vol.Invalid("expected the exact native timer-start path")
    return value


def _afterrun_candidate(value):
    if type(value) is not int or not 5<=value<=30:raise vol.Invalid("expected whole minutes 5–30")
    return value


_RULE_CONTEXT_SCHEMA=vol.Schema({vol.Required("anchor"):_anchor,
    vol.Required("rule"):lambda value:_afterrun_entity("automation",value)})

_AFTERRUN_SCHEMA=vol.Schema({vol.Required("anchor"):_anchor,
    vol.Required("rule"):lambda value:_afterrun_entity("automation",value),
    vol.Required("helper"):lambda value:_afterrun_entity("input_number",value),
    vol.Required("path"):_afterrun_path,vol.Required("candidate"):_afterrun_candidate})


def _project_context(listing):
    """Project only bounded, verified readings already selected by the workspace."""
    if not isinstance(listing, dict):
        return None
    zone, presence = listing.get("zone"), listing.get("presence")
    if not isinstance(zone, str) or not zone.strip() or presence not in ("on", "off", "unknown"):
        return None
    allowed = {"temperature": {"°C", "°F"}, "humidity": {"%"},
               "illuminance": {"lx", "lux"}, "coverage": {"%"}}
    readings = listing.get("readings")
    if not isinstance(readings, list) or len(readings) > len(allowed):
        return None
    result, seen = [], set()
    if presence != "unknown":
        for row in readings:
            if not isinstance(row, dict):
                return None
            kind, value, unit = row.get("kind"), row.get("value"), row.get("unit")
            try:
                finite = type(value) in (float, int) and isfinite(value)
            except OverflowError:
                finite = False
            if (not isinstance(kind, str) or kind not in allowed or kind in seen
                    or not finite
                    or not isinstance(unit, str) or unit not in allowed[kind]
                    or kind == "illuminance" and value < 0
                    or kind == "coverage" and not 0 <= value <= 100):
                return None
            seen.add(kind)
            result.append({"kind": kind, "value": value, "unit": unit})
    return {"zone": zone[:160], "presence": presence, "readings": result}


def _active_workspace(hass):
    source = hass.data.get(DOMAIN)
    if (source is None or getattr(source, "native_workspace_active", False) is not True
            or not source._active()):
        return None
    if source.workspace_entry_id is None:
        return source if hass.data.get(workspace_entry.YAML_OWNER) is True else None
    entry = hass.config_entries.async_get_entry(source.workspace_entry_id)
    if (hass.data.get(workspace_entry.YAML_OWNER) is False
            and workspace_entry.is_workspace_entry(entry) and entry.state is ConfigEntryState.LOADED):
        return source
    return None


def _error(key):
    return ServiceValidationError(translation_domain=DOMAIN, translation_key=key)


async def _actor_scope(hass, actor, anchor):
    """Use only the Core invocation's active human administrator."""
    if not isinstance(actor, str) or not actor:
        raise _error("zone_context_authorization")
    user = await hass.auth.async_get_user(actor)
    if (user is None or user.id != actor or user.is_active is not True
            or user.system_generated is not False or user.is_admin is not True):
        raise _error("zone_context_authorization")
    source = _active_workspace(hass)
    if source is None:
        raise _error("zone_context_workspace")
    if not user.permissions.check_entity(anchor, POLICY_READ):
        raise _error("zone_context_unavailable")
    return user,source


def _activity_scope(hass, user, anchor):
    """Exact current workspace roster and light binding revisions; no WS session."""
    from .native import current, workspace_listing
    registry=er.async_get(hass)
    listing=workspace_listing(hass,registry,user,anchor)
    if (not isinstance(listing,dict) or listing.get("presence") not in ("on","off")
            or not isinstance(listing.get("visual_id"),str)):
        return None
    members=listing.get("members")
    if not isinstance(members,list) or len(members)>128:return None
    lights=[]
    for row in members:
        entity=row.get("entity") if isinstance(row,dict) else None
        if not isinstance(entity,str):return None
        if not entity.startswith("light."):continue
        if (not re.fullmatch(r"light\.[a-z0-9_]{1,128}",entity)
                or not user.permissions.check_entity(entity,POLICY_READ)):return None
        target=current(hass,anchor,entity,_inventory=True)
        binding=target[0] if target else None
        if binding is None or binding.member_id!=entity:return None
        lights.append((entity,binding.registry_id,binding.revision))
    if len(lights)>31 or len(set(row[0] for row in lights))!=len(lights):return None
    return (listing["visual_id"],tuple(sorted(lights)))


async def _read_activity_summary(hass, anchor, entities):
    """Use the same Recorder observation projection as the zone timeline."""
    from .zone_activity_evidence import observed_habitus_summary
    from .zone_recorder_window import read_significant_zone_window
    rows,start,end=await read_significant_zone_window(hass,entities,hours=2)
    return await hass.async_add_executor_job(observed_habitus_summary,anchor,rows,entities,start,end)


def _project_activity(summary, light_count):
    # The source contains only aggregate counters; do not expose timestamps,
    # entity IDs, raw timeline, contexts, run proofs or causal estimates.
    if (not isinstance(summary,dict) or summary.get("schema")!="pilotsuite/habitus-observed-recorder/1"
            or summary.get("coverage_confirmed") is not False or summary.get("origin")!="unknown"
            or summary.get("light_entities")!=light_count):return None
    keys=("light_entities","series_with_known_gaps","presence_starts","light_ons",
          "starts_with_near_light_on","near_light_ons")
    counters={key:summary.get(key) for key in keys}
    if any(type(value) is not int or not 0<=value<=4000 for value in counters.values()):return None
    if (counters["series_with_known_gaps"]>light_count+1
            or counters["starts_with_near_light_on"]>counters["presence_starts"]
            or counters["near_light_ons"]>counters["light_ons"]):return None
    if (counters["series_with_known_gaps"]==light_count+1 and not counters["presence_starts"] and not counters["light_ons"]):return None
    return {"status":"observed","observation_hours":2,"coverage_confirmed":False,
            "origin":"unknown",**counters}


async def _route_scope(hass,user,anchor):
    """Reuse the actual motion-route roster; retain exact native identities."""
    from .native import route_assignments
    from homeassistant.helpers import area_registry as ar
    assignments=await route_assignments(hass,user)
    if not isinstance(assignments,dict) or not assignments or len(assignments)>48:
        return None
    if not any(place.zone==anchor for place in assignments.values()):
        return None
    registry=er.async_get(hass)
    areas=ar.async_get(hass)
    zones={place.zone for place in assignments.values()}
    identities=[]
    for entity in sorted(set(assignments)|zones):
        row=registry.async_get(entity)
        if (row is None or row.entity_id!=entity or row.disabled or row.hidden_by
                or not user.permissions.check_entity(entity,POLICY_READ)
                or not all(isinstance(value,str) and value for value in (row.id,row.unique_id,row.platform))):
            return None
        area=areas.async_get_area(row.area_id) if row.area_id else None
        identities.append((entity,row.id,row.unique_id,row.platform,row.device_id,row.area_id,
            tuple(sorted(row.labels)),tuple(sorted(area.labels)) if area else ()))
    if len({row[1] for row in identities})!=len(identities):return None
    return (tuple(sorted(assignments.items())),tuple(identities))


async def _read_route_topology(hass, scope):
    from .brain_motion_topology import read_confirmed_topology
    return await hass.async_add_executor_job(read_confirmed_topology,hass.config.config_dir,
                                             {place for _,place in scope[0]})


async def _read_route_history(hass,scope,topology):
    from homeassistant.components.recorder import get_instance, history
    from .brain_motion_routes import recorded_motion_routes
    assignments=dict(scope[0])
    end=datetime.now(timezone.utc)
    start=end-timedelta(hours=6)
    rows=await get_instance(hass).async_add_executor_job(
        history.get_significant_states,hass,start,end,sorted(assignments),
        None,True,False,False,False,False)
    return await hass.async_add_executor_job(recorded_motion_routes,rows,assignments,
                                             start.timestamp(),end.timestamp(),topology)


def _project_routes(report,scope,anchor):
    """Only directions incident to the exact selected zone, never sensors."""
    if (not isinstance(report,dict) or report.get("schema")!="pilotsuite-motion-routes/1"
            or report.get("window_hours")!=6 or report.get("assigned_inputs")!=len(scope[0])
            or report.get("topology_status") not in ("scoped","missing","invalid","unavailable")):return None
    recorded=report.get("recorded_inputs")
    if type(recorded) is not int or not 1<=recorded<=len(scope[0]):return None
    zones={place.zone for _,place in scope[0]}
    edges=report.get("zones")
    if not isinstance(edges,list) or len(edges)>276:return None
    links=[];seen=set()
    for row in edges:
        if not isinstance(row,dict):return None
        a,b=row.get("a"),row.get("b")
        forward,back=row.get("a_to_b"),row.get("b_to_a")
        if (not isinstance(a,str) or not isinstance(b,str) or a not in zones or b not in zones or a>=b
                or (a,b) in seen or type(row.get("confirmed")) is not bool
                or any(type(value) is not int or not 0<=value<=25000 for value in (forward,back))):return None
        seen.add((a,b))
        if anchor==a or anchor==b:
            links.append({"other_zone":b if anchor==a else a,"outbound":forward if anchor==a else back,
                          "inbound":back if anchor==a else forward,"confirmed_topology":row["confirmed"]})
    return {"status":"observed","observation_hours":6,"coverage_confirmed":False,"origin":"unknown",
            "assigned_inputs":len(scope[0]),"recorded_inputs":recorded,
            "inputs_without_records":len(scope[0])-recorded,"topology_status":report["topology_status"],
            "directions":sorted(links,key=lambda row:row["other_zone"])}


def _preview_zone_scene(hass,user,anchor,scene):
    """Reuse the exact loaded native static-light scene admission/difference."""
    from homeassistant.components.homeassistant.scene import DATA_PLATFORM, HomeAssistantScene
    from .scene_scope import native_scene
    from .zone_scene_snapshot import compare_loaded_light_scene
    found=native_scene(hass,anchor,scene,user)
    if not found:return None
    platform=hass.data.get(DATA_PLATFORM)
    obj=platform.entities.get(scene) if platform else None
    if not isinstance(obj,HomeAssistantScene):return None
    leaves=found[2]
    if not 1<=len(leaves)<=32:return None
    live={entity:hass.states.get(entity) for entity in leaves}
    changes=compare_loaded_light_scene(obj.scene_config.states,live,leaves)
    if changes is None:return None
    # This operation has no await between scope admission, actual loaded
    # state comparison and recheck. No executor/prepare/preview proof.
    latest=native_scene(hass,anchor,scene,user)
    if (not latest or latest[0]!=found[0] or latest[2]!=leaves
            or hass.data.get(DATA_PLATFORM) is not platform or platform.entities.get(scene) is not obj):
        return None
    counts={"changed":0,"unchanged":0,"unknown":0}
    rows=[]
    for row in changes:
        if row.entity not in leaves or row.status not in counts:return None
        counts[row.status]+=1
        rows.append({"entity":row.entity,"status":row.status,"current":row.current,"target":row.target})
    if len(rows)!=len(leaves) or len({row["entity"] for row in rows})!=len(leaves):return None
    return {"status":"preview","scene":scene,"target_count":len(leaves),**counts,"rows":rows}


@callback
def async_setup_services(hass):
    """Register response-only actions, fail closed without exact workspace."""
    async def get_zone_context(call):
        anchor = _anchor(call.data["anchor"])
        user,_ = await _actor_scope(hass,call.context.user_id,anchor)
        from .native import workspace_listing
        try:
            listing = workspace_listing(hass, er.async_get(hass), user, anchor)
            response = _project_context(listing)
        except (ValueError, TypeError, KeyError, AttributeError):
            raise _error("zone_context_unavailable") from None
        if response is None:
            raise _error("zone_context_unavailable")
        return response

    async def get_zone_activity(call):
        anchor=_anchor(call.data["anchor"])
        actor=call.context.user_id
        user,source=await _actor_scope(hass,actor,anchor)
        generation=getattr(source,"_generation",None)
        entry_id=source.workspace_entry_id
        try:
            scope=_activity_scope(hass,user,anchor)
        except (ValueError,TypeError,KeyError,AttributeError):
            raise _error("zone_context_unavailable") from None
        if scope is None:raise _error("zone_context_unavailable")
        if not scope[1]:return {"status":"unavailable","observation_hours":2}
        entities={anchor,*(row[0] for row in scope[1])}
        try:
            summary=await _read_activity_summary(hass,anchor,entities)
            response=_project_activity(summary,len(scope[1]))
        except (ValueError,TypeError,KeyError,RuntimeError,AttributeError):
            response=None
        latest,latest_source=await _actor_scope(hass,actor,anchor)
        try:
            latest_scope=_activity_scope(hass,latest,anchor)
        except (ValueError,TypeError,KeyError,AttributeError):
            latest_scope=None
        if (latest_source is not source or latest_source.workspace_entry_id!=entry_id
                or getattr(latest_source,"_generation",None) is not generation
                or latest_scope!=scope):
            raise _error("zone_activity_changed")
        return response if response is not None else {"status":"unavailable","observation_hours":2}

    async def get_zone_routes(call):
        anchor=_anchor(call.data["anchor"]);actor=call.context.user_id
        user,source=await _actor_scope(hass,actor,anchor)
        generation=getattr(source,"_generation",None);entry_id=source.workspace_entry_id
        async def checked_scope():
            latest,latest_source=await _actor_scope(hass,actor,anchor)
            if (latest_source is not source or latest_source.workspace_entry_id!=entry_id
                    or getattr(latest_source,"_generation",None) is not generation):
                raise _error("zone_activity_changed")
            try:result=await _route_scope(hass,latest,anchor)
            except (ValueError,TypeError,KeyError,AttributeError,RuntimeError):return None
            fresh,fresh_source=await _actor_scope(hass,actor,anchor)
            if (fresh_source is not source or fresh_source.workspace_entry_id!=entry_id
                    or getattr(fresh_source,"_generation",None) is not generation
                    or result is not None and not all(fresh.permissions.check_entity(row[0],POLICY_READ) for row in result[1])):
                raise _error("zone_activity_changed")
            return result
        scope=await checked_scope()
        if scope is None:return {"status":"unavailable","observation_hours":6}
        try:topology=await _read_route_topology(hass,scope)
        except (ValueError,TypeError,KeyError,AttributeError,RuntimeError):
            return {"status":"unavailable","observation_hours":6}
        if await checked_scope()!=scope:raise _error("zone_activity_changed")
        # No separately filtered subset: direction counts depend on the
        # adjacency of the entire existing readable, explicitly assigned
        # motion roster. Only selected-zone incident edges are returned.
        try:
            report=await _read_route_history(hass,scope,topology)
            response=_project_routes(report,scope,anchor)
            current_topology=await _read_route_topology(hass,scope)
        except (ValueError,TypeError,KeyError,AttributeError,RuntimeError):
            return {"status":"unavailable","observation_hours":6}
        if current_topology!=topology or await checked_scope()!=scope:raise _error("zone_activity_changed")
        # route_assignments awaits existing subroom configuration: re-resolve
        # actor once more after that await before exposing the derived data.
        latest,latest_source=await _actor_scope(hass,actor,anchor)
        if (latest_source is not source or latest_source.workspace_entry_id!=entry_id
                or getattr(latest_source,"_generation",None) is not generation
                or not all(latest.permissions.check_entity(row[0],POLICY_READ) for row in scope[1])):
            raise _error("zone_activity_changed")
        return response if response is not None else {"status":"unavailable","observation_hours":6}

    async def preview_zone_scene(call):
        anchor,scene=_anchor(call.data["anchor"]),_scene(call.data["scene"])
        user,source=await _actor_scope(hass,call.context.user_id,anchor)
        if not user.permissions.check_entity(scene,POLICY_READ):
            raise _error("zone_context_unavailable")
        try:response=_preview_zone_scene(hass,user,anchor,scene)
        except (ValueError,TypeError,KeyError,AttributeError,RuntimeError):response=None
        if _active_workspace(hass) is not source or response is None:
            raise _error("zone_scene_unavailable")
        return response

    async def compare_afterrun(call):
        from .native import current_afterrun
        from .afterrun_review import read_observed_native_review
        from .afterrun_action_projection import project_observed_comparison
        request=dict(anchor=_anchor(call.data["anchor"]),rule=_afterrun_entity("automation",call.data["rule"]),
            helper=_afterrun_entity("input_number",call.data["helper"]),path=_afterrun_path(call.data["path"]),
            candidate=_afterrun_candidate(call.data["candidate"]))
        actor=call.context.user_id;anchor=request["anchor"]
        _,source=await _actor_scope(hass,actor,anchor)
        generation=getattr(source,"_generation",None);entry_id=source.workspace_entry_id
        async def resolve(a,rule,helper,path):
            user,latest=await _actor_scope(hass,actor,anchor)
            if (a!=anchor or latest is not source or latest.workspace_entry_id!=entry_id
                    or getattr(latest,"_generation",None) is not generation):
                raise _error("zone_activity_changed")
            # Same exact native rule/parameter/ACL proof as the Brain editor.
            try:return current_afterrun(hass,user,a,rule,helper,path)
            except (ValueError,TypeError,KeyError,AttributeError,RuntimeError):return None
        reply=await read_observed_native_review(hass,request,resolve=resolve)
        if reply is None:raise _error("zone_afterrun_unavailable")
        response=project_observed_comparison(reply,request)
        return response if response is not None else {"status":"unavailable","observation_hours":2}

    async def get_zone_rule_context(call):
        from .native import native_rule_context_snapshot
        anchor=_anchor(call.data["anchor"])
        rule=_afterrun_entity("automation",call.data["rule"])
        actor=call.context.user_id
        # Direct native call_service constructs a root Context for the
        # authenticated user. Inherited human identity is not a direct call.
        if call.context.parent_id is not None:
            raise _error("zone_context_authorization")
        user,source=await _actor_scope(hass,actor,anchor)
        generation=getattr(source,"_generation",None);entry_id=source.workspace_entry_id
        def snapshot(reader):
            try:return native_rule_context_snapshot(hass,reader,anchor,rule)
            except (ValueError,TypeError,KeyError,AttributeError,RuntimeError,OverflowError):return None
        first=snapshot(user)
        if first is None:raise _error("zone_rule_context_unavailable")
        latest,current_source=await _actor_scope(hass,actor,anchor)
        if (current_source is not source or current_source.workspace_entry_id!=entry_id
                or getattr(current_source,"_generation",None) is not generation
                or snapshot(latest)!=first):
            raise _error("zone_activity_changed")
        return first[0]

    for name,handler,schema in ((SERVICE_GET_ZONE_CONTEXT,get_zone_context,_SCHEMA),
        (SERVICE_GET_ZONE_ACTIVITY,get_zone_activity,_SCHEMA),(SERVICE_GET_ZONE_ROUTES,get_zone_routes,_SCHEMA),
        (SERVICE_PREVIEW_ZONE_SCENE,preview_zone_scene,_SCENE_SCHEMA),
        (SERVICE_COMPARE_AFTERRUN,compare_afterrun,_AFTERRUN_SCHEMA),
        (SERVICE_GET_ZONE_RULE_CONTEXT,get_zone_rule_context,_RULE_CONTEXT_SCHEMA)):
        if not hass.services.has_service(DOMAIN,name):
            hass.services.async_register(DOMAIN,name,handler,schema=schema,supports_response=SupportsResponse.ONLY)

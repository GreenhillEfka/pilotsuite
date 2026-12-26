"""Gated, separately consented native Habitus learning enrollment."""
from hashlib import sha256
import re
from time import time

import probatio as vol
from homeassistant.auth.models import TOKEN_TYPE_NORMAL
from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
from homeassistant.components import websocket_api as ws
from homeassistant.const import EVENT_CALL_SERVICE, EVENT_HOMEASSISTANT_STOP, EVENT_STATE_CHANGED, __version__ as CORE_VERSION
from homeassistant.auth import EVENT_USER_UPDATED, EVENT_USER_REMOVED
from homeassistant.components.recorder import get_instance
from homeassistant.core import callback
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr
from homeassistant.helpers.storage import Store

from . import DOMAIN
from .arrival_observation import Scope
from .finite_learning_sessions import FiniteLearningSessions, profile_key
from .finite_learning_review import native_observed_review
from .finite_rule_targets import reviewed_targets
from .native_reconciled_arrivals import start_reconciled_arrivals
from .native_motion_proposal_source import MOTION_PROPOSALS_READY,start_motion_proposal_source
from .finite_motion_profile import RouteScope
from .brain_motion_routes import Place

SUPPORTED_FINITE_CORE_VERSIONS=frozenset({"2026.12.2","2026.12.3"})


def finite_learning_supported(hass,source,*,core_version=CORE_VERSION):
    """Only proven Core pins and explicitly enrolled startup-owned native workspace.

    This is route availability, never permission to observe. Legacy YAML and
    stock-only sessions must not acquire a new writer or observer.
    """
    from .native_workspace_entry import is_workspace_entry,YAML_OWNER
    entry_id=source.workspace_entry_id
    return (core_version in SUPPORTED_FINITE_CORE_VERSIONS and isinstance(entry_id,str) and
            hass.data.get(YAML_OWNER) is False and not source.workspace_revoked and
            is_workspace_entry(hass.config_entries.async_get_entry(entry_id)))
_OPERATIONS={"status":set(),"enroll":{"revision","confirmed"},"start":{"revision"},
             "stop":{"revision"},"revoke":{"revision","confirmed"}}
_EXCLUDED={"group","template","switch_as_x"}


class FiniteWitnesses:
    """Without the old positive profile, admit receipts only during an active run."""
    def __init__(self,buffer):
        self.buffer=buffer
        self.manager=None

    def record_submitted(self,*,connection=None,**row):
        run=self.manager.active if self.manager is not None else None
        if (run is None or getattr(run,"duration",None) is not None or connection is not run.connection or type(run.scope) is not Scope or row.get("actor")!=run.scope.actor or row.get("zone")!=run.scope.anchor
                or row.get("entity") not in run.scope.lights
                or not self.manager._allowed(run.connection,run.scope)):return False
        return self.buffer.record_submitted(**row)

    def scoped_rows(self,**scope):
        return self.buffer.scoped_rows(**scope)


def resolve_route_scope(hass,registry,user,pair,session,workspace_listing):
    # Same workspace anchor and exact exclusive native-label inventory;
    # never trust browser sensor IDs, positions, names or historic labels.
    from .native import workspace_sensors
    if (not isinstance(pair,tuple) or len(pair)!=2
            or len(set(pair))!=2 or any(not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}",key) for key in pair)):
        return None
    pair=tuple(sorted(pair))
    available=workspace_listing(hass,registry,user,None)
    if not available:return None
    current_anchors={row["anchor"]:row for row in available["zones"]}
    bound=[]
    areas=ar.async_get(hass)
    labels=lr.async_get(hass)
    for anchor in pair:
        row=registry.async_get(anchor)
        zone=current_anchors.get(anchor)
        area=areas.async_get_area(row.area_id) if row and row.area_id else None
        if (not zone or not zone.get("visual_id") or not area or zone["state"] not in ("on","off")
                or not user.permissions.check_entity(anchor,POLICY_READ)):return None
        tags={tag for tag in row.labels & area.labels if tag!="habitus_zone" and labels.async_get_label(tag)}
        if len(tags)!=1:return None
        inputs=workspace_sensors(hass,registry,user,anchor,exclusive=True)
        if inputs.get("truncated"):return None
        eligible=[]
        for item in inputs["items"]:
            entity=item["entity"]
            sensor=registry.async_get(entity);state=hass.states.get(entity)
            if (not sensor or sensor.domain!="binary_sensor" or
                (state.attributes.get("device_class") if state else sensor.device_class or sensor.original_device_class)!="motion"):
                continue
            if (not state or state.state not in ("on","off") or state.attributes.get("restored")
                or state.attributes.get("assumed_state") or "entity_id" in state.attributes
                or sensor.platform in _EXCLUDED or not sensor.id or not sensor.unique_id):
                return None
            eligible.append((entity,sensor.id,sensor.platform,sensor.unique_id,tuple(sorted(sensor.labels)),sensor.area_id))
        if len(eligible)!=1:return None
        bound.append((anchor,row.id,tuple(sorted(row.labels)),area.id,tuple(sorted(area.labels)),eligible[0]))
    if bound[0][-1][0]==bound[1][-1][0]:return None
    sensors=tuple(item[-1][0] for item in bound)
    revision=sha256(repr(bound).encode()).hexdigest()
    return RouteScope(user.id,session,revision,*pair,sensors)


def register_finite_learning(hass,source,witnesses,*,registry,workspace_listing,current):
    if not finite_learning_supported(hass,source) or type(witnesses) is not FiniteWitnesses:return None
    # This event constant is absent on older Cores. Denied runtimes must
    # still load the existing native panel without importing the new route.
    from homeassistant.components.automation.const import EVENT_AUTOMATION_RELOADED

    def review_scope(user,anchor,eligible):
        # Same exact directly assigned zone rule roster as Brain, but unlike
        # presentation, an omitted/unresolved rule cannot prove an uncovered lamp.
        from .native import group_targets
        from .parameters import native_component
        row=registry.async_get(anchor)
        devices=dr.async_get(hass);labels=lr.async_get(hass)
        device=devices.async_get(row.device_id) if row and row.device_id else None
        area=ar.async_get(hass).async_get_area(row.area_id or getattr(device,"area_id",None)) if row else None
        if not area:return None
        tags={tag for tag in row.labels & area.labels if tag!="habitus_zone" and labels.async_get_label(tag)}
        foreign=set().union(*(entry.labels for entry in registry.entities.values()
                               if entry.entity_id!=anchor and "habitus_zone" in entry.labels))-{"habitus_zone"}
        component=native_component(hass,"automation")
        if len(tags)!=1 or tags & foreign or not component:return None
        assigned=[entry for entry in registry.entities.values() if entry.domain=="automation" and tags<=entry.labels]
        if not 1<=len(assigned)<=64:return None
        configs=[]
        for entry in assigned:
            if (entry.platform!="automation" or entry.disabled or entry.hidden_by or foreign & entry.labels
                    or not user.permissions.check_entity(entry.entity_id,POLICY_READ)):return None
            state=hass.states.get(entry.entity_id);runtime=component.get_entity(entry.entity_id)
            if not state or not runtime or not entry.unique_id or state.attributes.get("id")!=entry.unique_id:return None
            configs.append(((entry.id,entry.entity_id,entry.unique_id,tuple(sorted(entry.labels))),getattr(runtime,"raw_config",None)))
        def resolve_light(entity):
            member=registry.async_get(entity)
            if not member or not user.permissions.check_entity(entity,POLICY_READ):return None
            if member.platform=="group":
                closure=group_targets(hass,anchor,entity,user)
                if closure is None:return None
                return closure.leaves,closure.revision
            result=current(hass,anchor,entity)
            if result is None or entity not in eligible or result[0].member_id!=entity:return None
            return (entity,),result[0].revision
        return reviewed_targets(configs,eligible,resolve_light)

    def scope_for(user,anchor,session):
        if (not user or not user.is_active or user.system_generated or not user.is_admin or not session
                or not source._active() or not finite_learning_supported(hass,source)):return None
        if isinstance(anchor,tuple):
            return resolve_route_scope(hass,registry,user,anchor,session,workspace_listing) if MOTION_PROPOSALS_READY is True else None
        if (not user or not user.is_active or user.system_generated or not user.is_admin or not session
                or not source._active() or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}",anchor)
                or not user.permissions.check_entity(anchor,POLICY_READ)):return None
        listing=workspace_listing(hass,registry,user,anchor)
        if not listing or not isinstance(listing.get("visual_id"),str):return None
        # Workspace inventory includes inherited device-label membership;
        # consented recurrence uses only directly assigned, exclusive lights.
        membership=listing.get("label_membership")
        if not isinstance(membership,dict) or membership.get("truncated") is not False:return None
        direct={row["entity"] for row in membership.get("items",()) if row.get("relation")=="assignment"}
        lights=[]
        for member in listing.get("members",()):
            key=member.get("entity")
            if not isinstance(key,str) or not key.startswith("light.") or key not in direct:continue
            row=registry.async_get(key)
            if (not row or row.platform in _EXCLUDED
                    or not user.permissions.check_entity(key,POLICY_READ)
                    or not user.permissions.check_entity(key,POLICY_CONTROL)):continue
            target=current(hass,anchor,key)
            if not target:continue
            binding=target[0]
            if binding.member_id!=key:return None
            lights.append((key,binding.registry_id,binding.revision))
        if not 1<=len(lights)<=32 or len({row[0] for row in lights})!=len(lights):return None
        lights.sort()
        eligible=tuple(row[0] for row in lights)
        # Capability is not exposed when Recorder is stopped/excludes the
        # selected evidence. A transient queued state still gates Start in the
        # source; do not make a status read depend on an empty queue.
        try:
            recorder=get_instance(hass)
            if (recorder.is_running is not True or recorder.enabled is not True or recorder.recording is not True
                    or EVENT_STATE_CHANGED in recorder.exclude_event_types
                    or recorder.entity_filter is not None and not all(recorder.entity_filter(key) for key in (anchor,*eligible))):
                return None
        except (KeyError,AttributeError,RuntimeError,TypeError):return None
        try:review=review_scope(user,anchor,set(eligible))
        except (ValueError,TypeError,AttributeError,RuntimeError,KeyError):review=None
        revision=sha256(repr((source.workspace_entry_id,listing["visual_id"],lights,review)).encode()).hexdigest()
        return Scope(user.id,session,revision,anchor,eligible,review[0] if review is not None else None)

    async def resolve(connection,anchor):
        return scope_for(await source._principal(connection),anchor,connection.refresh_token_id)

    def allowed(connection,scope):
        try:
            token=hass.auth.async_get_refresh_token(connection.refresh_token_id)
            if (token is None or token.token_type!=TOKEN_TYPE_NORMAL or token.expire_at is None
                    or token.expire_at<=time() or token.user.id!=scope.actor
                    or connection.refresh_token_id!=scope.session or connection.user.id!=scope.actor):return False
            hass.auth.async_validate_refresh_token(token,connection.remote)
            # Token user is the current Core auth record, not stale UI metadata.
            return scope_for(token.user,scope.target if type(scope) is RouteScope else scope.anchor,scope.session)==scope
        except Exception:return False

    def schedule(delay,finish):
        @callback
        def fire(_):hass.async_create_task(finish())
        return async_call_later(hass,delay,fire)

    def start_observer(scope,lease):
        if type(scope) is RouteScope:
            assignments={key:Place(anchor) for key,anchor in zip(scope.sensors,scope.target,strict=True)}
            return start_motion_proposal_source(hass,assignments,opted_in=True,seconds=900,
                still_authorized=lambda candidate:candidate==assignments and lease(scope))
        return start_reconciled_arrivals(hass,scope,opted_in=True,still_authorized=lease,witnesses=witnesses)

    manager=FiniteLearningSessions(store=Store(hass,1,DOMAIN+".finite_learning",private=True,atomic_writes=True),
        resolve=resolve,allowed=allowed,schedule=schedule,
        start_observer=start_observer,review_projection=native_observed_review)

    witnesses.manager=manager

    @callback
    def stopped(_=None):
        # The disabled duration seam has no runtime caller. If a reviewed
        # future owner uses this same manager, these existing lifecycle hooks
        # also invalidate its idle/pending purpose, not manual evidence.
        manager.invalidate_duration()
        active=manager.active
        if active is not None:
            manager.failure=profile_key(active.scope)
            manager.cancel()
    # A revision can change and return before the next state edge. A complete
    # window must not span that gap. Registry/automation edits conservatively
    # invalidate only an active window, without reading or retaining payloads.
    for event_type in (EVENT_AUTOMATION_RELOADED,er.EVENT_ENTITY_REGISTRY_UPDATED,
                       ar.EVENT_AREA_REGISTRY_UPDATED,lr.EVENT_LABEL_REGISTRY_UPDATED,
                       dr.EVENT_DEVICE_REGISTRY_UPDATED):
        hass.bus.async_listen(event_type,stopped)
    @callback
    def actor_changed(event):
        actor=event.data.get("user_id")
        duration=manager.duration_grant or manager.duration_pending
        if duration is not None and actor==duration.purpose.scope.actor:manager.invalidate_duration()
        active=manager.active
        if active is not None and actor==active.scope.actor:stopped()
    for event_type in (EVENT_USER_UPDATED,EVENT_USER_REMOVED):
        hass.bus.async_listen(event_type,actor_changed)
    @callback
    def route_recorder_changed(event):
        # Both finite sources withdraw their evidence on Recorder service
        # events; mirror that boundary in the manager immediately. Restoring
        # Recorder cannot make the already-invalidated light or route window
        # appear active, or silently turn its interruption into enrollment.
        manager.invalidate_duration()
        active=manager.active
        if active is not None and type(active.scope) in (Scope,RouteScope):stopped()
    hass.bus.async_listen(EVENT_CALL_SERVICE,route_recorder_changed,
        event_filter=callback(lambda data:data.get("domain")=="recorder"))
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,stopped)
    source.finite_learning_cancel=stopped

    @ws.require_admin
    @ws.websocket_command({"type":DOMAIN+"/finite_learning",vol.Required("anchor"):str,
        vol.Required("operation"):vol.In(tuple(_OPERATIONS)),vol.Optional("peer"):str,vol.Optional("revision"):str,
        vol.Optional("confirmed"):bool})
    @ws.async_response
    async def command(_hass,connection,msg):
        operation=msg["operation"]
        if set(msg)-{"id","type","anchor","operation","peer"}!=_OPERATIONS[operation]:
            connection.send_error(msg["id"],"unavailable","Learning scope unavailable");return
        target=(msg["anchor"],msg["peer"]) if "peer" in msg else msg["anchor"]
        try:result=await manager.command(connection,target,operation,msg.get("revision"),msg.get("confirmed",False))
        except (ValueError,TypeError,AttributeError,RuntimeError,KeyError):result=None
        if result is None:connection.send_error(msg["id"],"unavailable","Learning scope unavailable")
        else:connection.send_result(msg["id"],result)
    ws.async_register_command(hass,command)

    def available(user,anchor,session):
        return scope_for(user,anchor,session) is not None
    return available

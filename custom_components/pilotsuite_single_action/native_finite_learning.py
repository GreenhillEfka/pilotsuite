"""Gated, separately consented native Habitus learning enrollment."""
from hashlib import sha256
import re
from time import time

import probatio as vol
from homeassistant.auth.models import TOKEN_TYPE_NORMAL
from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
from homeassistant.components import websocket_api as ws
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import callback
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers import area_registry as ar, device_registry as dr, label_registry as lr
from homeassistant.helpers.storage import Store

from . import DOMAIN
from .arrival_observation import Scope
from .finite_learning_sessions import FiniteLearningSessions
from .finite_rule_targets import reviewed_targets
from .native_reconciled_arrivals import start_reconciled_arrivals
from .native_motion_proposal_source import MOTION_PROPOSALS_READY,start_motion_proposal_source
from .finite_motion_profile import RouteScope
from .brain_motion_routes import Place

FINITE_LEARNING_READY=False  # Actual pinned Core CI and owner consent boundary remain gates.
_OPERATIONS={"status":set(),"enroll":{"revision","confirmed"},"start":{"revision"},
             "stop":{"revision"},"revoke":{"revision","confirmed"}}
_EXCLUDED={"group","template","switch_as_x"}


class FiniteWitnesses:
    """Without the old positive profile, admit receipts only during an active run."""
    def __init__(self,buffer):
        self.buffer=buffer
        self.manager=None

    def record_submitted(self,**row):
        run=self.manager.active if self.manager is not None else None
        if (run is None or type(run.scope) is not Scope or row.get("actor")!=run.scope.actor or row.get("zone")!=run.scope.anchor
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
    if FINITE_LEARNING_READY is not True or witnesses is None:return None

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
                or not source._active()):return None
        if isinstance(anchor,tuple):
            return resolve_route_scope(hass,registry,user,anchor,session,workspace_listing) if MOTION_PROPOSALS_READY is True else None
        if (not user or not user.is_active or user.system_generated or not user.is_admin or not session
                or not source._active() or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}",anchor)
                or not user.permissions.check_entity(anchor,POLICY_READ)):return None
        listing=workspace_listing(hass,registry,user,anchor)
        if not listing or not isinstance(listing.get("visual_id"),str):return None
        lights=[]
        for member in listing.get("members",()):
            key=member.get("entity")
            if not isinstance(key,str) or not key.startswith("light."):continue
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
        try:review=review_scope(user,anchor,set(eligible))
        except (ValueError,TypeError,AttributeError,RuntimeError,KeyError):review=None
        revision=sha256(repr((listing["visual_id"],lights,review)).encode()).hexdigest()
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
        start_observer=start_observer)

    if isinstance(witnesses,FiniteWitnesses):witnesses.manager=manager

    @callback
    def stopped(_):manager.cancel()
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,stopped)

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

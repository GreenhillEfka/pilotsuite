"""Private candidate WS enrollment for bounded departure accounting only.

No route is registered in the shipping configuration. A review is not consent.
No scorer, service dispatch, helper edits, persisted activation or recommendations.
"""
from asyncio import Lock
from copy import deepcopy
from secrets import token_urlsafe
from time import monotonic, time

import probatio as vol
from homeassistant.auth import EVENT_USER_UPDATED, EVENT_USER_REMOVED
from homeassistant.auth.models import TOKEN_TYPE_NORMAL
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api as ws
from homeassistant.components.websocket_api.connection import ActiveConnection

from . import DOMAIN
from .afterrun_enrollment import resolve_enrollment
from .afterrun_guard_choices import guard_configuration

DEPARTURE_OBSERVATION_READY=False
_SCOPE=("anchor","rule","helper","path")
_OPERATIONS={"prepare":{"candidate"},"start":{"proof","confirmed"},"finish":{"proof"},"cancel":{"proof"}}


def register_candidate_departure_activation(hass,*,reviews,principal,resolve_current,candidates,source_active):
    """Private registration, only explicitly enabled in a disposable fixture."""
    from homeassistant.const import __version__
    if DEPARTURE_OBSERVATION_READY is not True or __version__ not in ("2026.12.2","2026.12.3"):
        return
    from homeassistant.components.automation.const import EVENT_AUTOMATION_RELOADED
    from homeassistant.const import EVENT_HOMEASSISTANT_STOP
    from homeassistant.core import callback
    from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr, device_registry as dr
    from .native_afterrun_departures import start_departure_observation
    from .afterrun_paired_horizon import fixed_horizon_plan
    lock=Lock()
    pending=active=None
    subscription=("pilotsuite","afterrun-departure",id(reviews))

    def actor_now(connection,owner,session):
        try:
            if (not isinstance(connection,ActiveConnection) or connection.hass is not hass
                    or source_active() is not True or connection.refresh_token_id!=session
                    or connection.user.id!=owner):return None
            token=hass.auth.async_get_refresh_token(session)
            if (token is None or token.token_type!=TOKEN_TYPE_NORMAL or token.expire_at is None
                    or token.expire_at<=time() or token.user.id!=owner):return None
            hass.auth.async_validate_refresh_token(token,connection.remote)
            user=token.user
            return user if user.is_admin and user.is_active and not user.system_generated else None
        except Exception:return None

    def stop(reservation,*,closing=False):
        nonlocal active,pending
        reservation["live"]=False
        if active is reservation:active=None
        if pending is reservation:pending=None
        if reservation.get("timer") is not None:reservation["timer"].cancel()
        if reservation.get("observer") is not None:reservation["observer"].cancel()
        connection=reservation["connection"]
        if not closing and connection.subscriptions.get(subscription) is reservation["disconnect"]:
            connection.subscriptions.pop(subscription,None)

    @callback
    def invalidate_scope(_event):
        # Changes can be reverted between polling ticks. In this private
        # candidate conservatively abandon any live proof on registry or
        # automation revision changes; never read/store their event payload.
        for reservation in (pending,active):
            if reservation is not None:stop(reservation)

    @callback
    def invalidate_actor(event):
        for reservation in (pending,active):
            if reservation is not None and event.data.get("user_id")==reservation["owner"]:
                stop(reservation)

    for event_type in (EVENT_AUTOMATION_RELOADED,er.EVENT_ENTITY_REGISTRY_UPDATED,
                       ar.EVENT_AREA_REGISTRY_UPDATED,lr.EVENT_LABEL_REGISTRY_UPDATED,
                       dr.EVENT_DEVICE_REGISTRY_UPDATED,EVENT_HOMEASSISTANT_STOP):
        hass.bus.async_listen(event_type,invalidate_scope)
    for event_type in (EVENT_USER_UPDATED,EVENT_USER_REMOVED):
        hass.bus.async_listen(event_type,invalidate_actor)

    def valid(reservation):
        return (reservation["live"] and reservation["connection"].subscriptions.get(subscription) is reservation["disconnect"]
                and reviews.generation==reservation["generation"])

    def current(reservation,selection):
        if not valid(reservation):return None
        user=actor_now(reservation["connection"],reservation["owner"],reservation["session"])
        if user is None:return None
        proof=resolve_current(user,*reservation["scope"])
        if not proof:return None
        projection=guard_configuration(proof,selection,candidates(user,reservation["scope"][0]))
        if not projection:return None
        result=reviews._record((*projection,proof["binding"][2]))
        return user,proof,result

    async def resolver(reservation,actor,session,scope,selection):
        if (actor,session,scope)!=(reservation["owner"],reservation["session"],reservation["scope"]):return None
        latest=await principal(reservation["connection"])
        if not latest or latest.id!=actor:return None
        found=current(reservation,selection)
        if not found:return None
        user,proof,_=found
        projected=guard_configuration(proof,selection,candidates(user,scope[0]))
        return (*projected,proof["binding"][2]) if projected else None

    async def revalidate(reservation):
        record=await reviews.current_review(reservation["owner"],reservation["session"],reservation["scope"],
            resolve=lambda *args:resolver(reservation,*args))
        found=current(reservation,reservation["selection"])
        if record!=reservation["record"] or not found or found[1]!=reservation["native_proof"] or found[2]!=record:return False
        return True

    async def execute(connection,msg,request_live):
        nonlocal pending,active
        def deny():connection.send_error(msg["id"],"unavailable","Not confirmed")
        op=msg["operation"];scope=tuple(msg[key] for key in _SCOPE)
        if set(msg)-{"id","type","operation",*_SCOPE}!=_OPERATIONS[op]:deny();return
        async with lock:
            actor=await principal(connection)
            session=connection.refresh_token_id
            if not request_live() or not actor or not actor_now(connection,actor.id,session):deny();return
            if op=="prepare":
                if active is not None and active.get("observer") is not None and not active["observer"].is_current():stop(active)
                if pending is not None or active is not None or subscription in connection.subscriptions:deny();return
                reservation=dict(connection=connection,owner=actor.id,session=session,scope=scope,
                                 generation=reviews.generation,live=True,observer=None,timer=None)
                def disconnected():stop(reservation,closing=True)
                reservation["disconnect"]=disconnected
                connection.subscriptions[subscription]=disconnected
                pending=reservation
                try:
                    record=await reviews.current_review(actor.id,session,scope,resolve=lambda *args:resolver(reservation,*args))
                    if not record:stop(reservation);deny();return
                    selection={row["role"]:dict(entity=row["entity"],clear_when=row["clear_when"]) for row in record["config"]["guards"]}
                    found=current(reservation,selection)
                    if not found or found[2]!=record:stop(reservation);deny();return
                    user,proof,_=found
                    baseline,grid,candidate=proof.get("baseline"),proof.get("grid"),msg["candidate"]
                    if (type(baseline) is not int or type(candidate) is not int or abs(candidate-baseline) not in (1,2)
                            or type(grid) is not tuple or len(grid)!=3 or any(type(n) is not int for n in grid)
                            or grid[2]<=0 or not max(5,grid[0])<=candidate<=min(30,grid[1]) or (candidate-grid[0])%grid[2]):
                        stop(reservation);deny();return
                    plan=fixed_horizon_plan(proof)
                    if plan is None or candidate not in plan.variants:
                        stop(reservation);deny();return
                    # Enabling is transient and exclusively server-side; saved review stays false.
                    enrollment=resolve_enrollment(dict(deepcopy(record["config"]),enabled=True),proof,
                        allow_entity=lambda entity,role:user.permissions.check_entity(entity,POLICY_READ))
                    if not enrollment:stop(reservation);deny();return
                    reservation.update(selection=selection,record=record,native_proof=deepcopy(proof),enrollment=enrollment,
                                       candidate=candidate,fixed_plan=plan,ticket=token_urlsafe(24),expires=monotonic()+60)
                    reservation["timer"]=hass.loop.call_later(60,lambda:stop(reservation))
                    connection.send_result(msg["id"],dict(status="confirmation_required",proof=reservation["ticket"],
                        baseline=baseline,candidate=candidate,variants=list(plan.variants),window_seconds=plan.seconds,
                        active=False,quality_available=False))
                    return
                except BaseException:
                    stop(reservation)
                    raise
            reservation=pending if op=="start" else active
            if (reservation is None or reservation["connection"] is not connection or reservation["owner"]!=actor.id
                    or reservation["session"]!=session or reservation["scope"]!=scope or reservation["ticket"]!=msg["proof"]):
                deny();return
            if op=="cancel":
                stop(reservation);connection.send_result(msg["id"],dict(status="cancelled",active=False));return
            if not valid(reservation):
                stop(reservation);deny();return
            if op=="start":
                # Single use even when the subsequent revalidation fails.
                pending=None
                reservation["timer"].cancel();reservation["timer"]=None
                if msg["confirmed"] is not True or monotonic()>=reservation["expires"]:
                    stop(reservation);deny();return
                active=reservation
                def allowed(enrolled):
                    found=current(reservation,reservation["selection"])
                    return bool(active is reservation and enrolled==reservation["enrollment"] and found
                                and found[1]==reservation["native_proof"] and found[2]==reservation["record"])
                async def exact_enrolled():
                    return reservation["enrollment"] if await revalidate(reservation) else None
                async def exact_proof():
                    return reservation["native_proof"] if await revalidate(reservation) else None
                try:
                    if not await revalidate(reservation) or fixed_horizon_plan(reservation["native_proof"])!=reservation["fixed_plan"]:
                        stop(reservation);deny();return
                    observer=await start_departure_observation(hass,reservation["enrollment"],reservation["native_proof"],
                        reservation["native_proof"]["baseline"],reservation["candidate"],explicit=True,
                        authorized=allowed,resolve_enrolled=exact_enrolled,resolve_proof=exact_proof,fixed=True)
                    reservation["observer"]=observer
                    if observer is None or not allowed(reservation["enrollment"]):
                        stop(reservation);deny();return
                    reservation["ticket"]=token_urlsafe(24)  # Cannot replay prepare/start proof.
                    def monitor():
                        if active is not reservation or not observer.is_current():stop(reservation)
                        else:reservation["timer"]=hass.loop.call_later(2,monitor)
                    reservation["timer"]=hass.loop.call_later(2,monitor)
                    connection.send_result(msg["id"],dict(status="observing",active=True,proof=reservation["ticket"],quality_available=False))
                    return
                except BaseException:
                    stop(reservation)
                    raise
            try:
                if not await revalidate(reservation):deny();return
                observer=reservation["observer"]
                result=await observer.finish() if observer else None
                if result is None:deny();return
                connection.send_result(msg["id"],dict(status="accounted",active=False,accounting=result))
            finally:
                stop(reservation)

    @ws.require_admin
    @ws.websocket_command({"type":DOMAIN+"/afterrun_departure_candidate",
        **{vol.Required(key):str for key in _SCOPE},
        vol.Required("operation"):vol.In(tuple(_OPERATIONS)),vol.Optional("candidate"):int,
        vol.Optional("proof"):str,vol.Optional("confirmed"):bool})
    @ws.async_response
    async def command(_hass,connection,msg):
        # Bind the in-flight request before its first await, including prepare.
        # Core closes all registered callbacks on disconnect.
        request_key=subscription+("request",msg["id"])
        live=True
        def ended():
            nonlocal live
            live=False
        connection.subscriptions[request_key]=ended
        try:
            await execute(connection,msg,lambda:live and connection.subscriptions.get(request_key) is ended)
        finally:
            if connection.subscriptions.get(request_key) is ended:
                connection.subscriptions.pop(request_key,None)

    ws.async_register_command(hass,command)

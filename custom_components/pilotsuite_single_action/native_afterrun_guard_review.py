"""Authenticated native afterrun guard review; never activates observation."""
from time import monotonic

import probatio as vol
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api as ws
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from homeassistant.helpers.storage import Store

from . import DOMAIN
from .afterrun_enrollment_review import EnrollmentReviewStore
from .afterrun_guard_choices import guard_configuration,native_choices
from .afterrun_review import bind_afterrun_session

_SCOPE=("anchor","rule","helper","path")
_OPERATIONS={"choices":set(),"status":set(),"preview":{"selection"},"confirm":{"proof","confirmed"}}


def register_afterrun_guard_review(hass,*,principal,resolve_current,source_active=lambda:False):
    storage_key=DOMAIN+".afterrun_guard_review"

    async def read_persisted():
        return await Store(hass,1,storage_key,private=True,read_only=True).async_load()

    reviews=EnrollmentReviewStore(Store(hass,1,storage_key,private=True,atomic_writes=True),
                                  monotonic,read_persisted=read_persisted)

    def candidates(user,anchor):
        registry=er.async_get(hass)
        return native_choices(anchor=anchor,entries=registry.entities.values(),
            area_get=ar.async_get(hass).async_get_area,label_get=lr.async_get(hass).async_get_label,
            readable=lambda entity:user.permissions.check_entity(entity,POLICY_READ),state_get=hass.states.get)

    @ws.require_admin
    @ws.websocket_command({"type":DOMAIN+"/afterrun_guard_review",
        vol.Required("anchor"):str,vol.Required("rule"):str,vol.Required("helper"):str,vol.Required("path"):str,
        vol.Required("operation"):vol.In(tuple(_OPERATIONS)),vol.Optional("selection"):dict,
        vol.Optional("proof"):str,vol.Optional("confirmed"):bool})
    @ws.async_response
    async def guard_review(_hass,connection,msg):
        def deny():
            connection.send_error(msg["id"],"unavailable","Not confirmed")

        op=msg["operation"]
        if set(msg)-{"id","type","operation",*_SCOPE}!=_OPERATIONS[op]:
            deny()
            return
        owner=await principal(connection)
        session=connection.refresh_token_id
        if not owner or not session:
            deny()
            return
        scope=tuple(msg[key] for key in _SCOPE)
        exact=await bind_afterrun_session(connection,principal=principal,resolve_current=resolve_current)
        if exact is None or await exact(*scope) is None:
            deny()
            return

        async def choices(actor,token,requested):
            if (actor!=owner.id or token!=session or requested!=scope
                    or connection.refresh_token_id!=session):
                return None,None
            current=await exact(*scope)
            latest=await principal(connection)
            if not current or not latest or latest.id!=actor or connection.refresh_token_id!=session:
                return None,None
            rows=candidates(latest,scope[0])
            if rows is None or await exact(*scope)!=current:
                return None,None
            latest=await principal(connection)
            if (not latest or latest.id!=actor or connection.refresh_token_id!=session
                    or candidates(latest,scope[0])!=rows):
                return None,None
            return current,rows

        async def resolve(actor,token,requested,selection):
            current,rows=await choices(actor,token,requested)
            projected=guard_configuration(current,selection,rows)
            return (*projected,current["binding"][2]) if projected else None

        if op=="choices":
            _,rows=await choices(owner.id,session,scope)
            reply={"status":"review_only","active":False,
                   "choices":[{"role":row.role,"entity":row.entity} for row in rows]} if rows is not None else None
        elif op=="status":
            reply=await reviews.status(owner.id,session,scope,resolve=resolve)
        elif op=="preview":
            reply=await reviews.preview(owner.id,session,scope,msg["selection"],resolve=resolve)
        else:
            reply=await reviews.confirm(owner.id,session,scope,msg["proof"],confirmed=msg["confirmed"],resolve=resolve)
        if reply is None:
            deny()
            return
        connection.send_result(msg["id"],reply)

    ws.async_register_command(hass,guard_review)
    from .native_afterrun_activation import register_candidate_departure_activation
    register_candidate_departure_activation(hass,reviews=reviews,principal=principal,
        resolve_current=resolve_current,candidates=candidates,source_active=source_active)

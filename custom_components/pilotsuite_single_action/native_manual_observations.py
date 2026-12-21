"""Install explicitly requested, positive-only evidence sessions in Core."""
from datetime import datetime, timezone
from hashlib import sha256
import re
from time import time

import probatio as vol
from homeassistant.components import websocket_api as ws
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import callback
from homeassistant.helpers.event import async_call_later, async_track_state_change_event

from . import DOMAIN
from .arrival_observation import Scope
from .native_arrival_diagnostic import start_arrival_diagnostic
from .manual_observation_sessions import LightObservationScope, ManualObservationSessions

_ANCHOR = re.compile(r"binary_sensor\.[a-z0-9_]{1,128}")
_EXCLUDED_LIGHTS = {"group", "template", "switch_as_x"}


def register_manual_observations(hass, source, witnesses, *, registry, workspace_listing, current,
                                 policy_read, policy_control):
    if witnesses is None:
        return

    def scope_for(user, zone, entities=None):
        if not user or not source._active() or not user.permissions.check_entity(zone, policy_read):
            return None
        if not _ANCHOR.fullmatch(zone):
            return None
        if entities is None:
            listing = workspace_listing(hass, registry, user, zone)
            if not listing:
                return None
            entities = (row["entity"] for row in listing.get("members", ()))
        exact = {}
        for entity in entities:
            if not entity.startswith("light.") or not all(
                user.permissions.check_entity(entity, permission) for permission in (policy_read, policy_control)
            ):
                continue
            row = registry.async_get(entity)
            if not row or row.platform in _EXCLUDED_LIGHTS:
                continue
            result = current(hass, zone, entity)
            if result is None:
                continue
            binding, _state = result
            exact[entity] = binding.revision
            if len(exact) > 64:
                return None
        if not exact:
            return None
        revision = sha256(repr(sorted(exact.items())).encode()).hexdigest()
        return LightObservationScope(user.id, zone, revision, frozenset(exact))

    async def resolve(connection, zone):
        return scope_for(await source._principal(connection), zone)

    def allowed(connection, scope):
        user = connection.user
        token = hass.auth.async_get_refresh_token(connection.refresh_token_id)
        return bool(user and user.is_active and not user.system_generated and token
                    and token.user.id == scope.actor and token.expire_at and token.expire_at > time()
                    and scope_for(user, scope.zone, scope.lights) == scope)

    def start_arrivals(light_scope, session, allowed):
        scope = Scope(light_scope.actor, session, light_scope.revision, light_scope.zone,
                      tuple(sorted(light_scope.lights)))
        return start_arrival_diagnostic(hass, scope, opted_in=True,
                                        still_authorized=lambda wanted: wanted == scope and allowed(),
                                        witnesses=witnesses)

    manager = ManualObservationSessions(
        witnesses=witnesses, now=lambda: datetime.now(timezone.utc), resolve_scope=resolve,
        still_allowed=allowed,
        subscribe=lambda ids, fn: async_track_state_change_event(hass, ids, callback(fn)),
        expire=lambda seconds, fn: async_call_later(hass, seconds, callback(fn)),
        start_arrivals=start_arrivals,
    )

    @callback
    def close_all(_event):
        manager.close_all()

    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, close_all)

    @ws.websocket_command({
        "type": DOMAIN + "/manual_light_observation",
        vol.Required("anchor"): str,
        vol.Required("operation"): vol.In(("start", "read", "stop")),
    })
    @ws.async_response
    async def observation(_hass, connection, msg):
        anchor, operation = msg["anchor"], msg["operation"]
        if not _ANCHOR.fullmatch(anchor) or not await source._principal(connection):
            connection.send_error(msg["id"], "unavailable", "Observation is unavailable")
            return
        if operation == "stop":
            manager.close(connection)
            connection.send_result(msg["id"], {"status": "stopped"})
        elif operation == "start" and await manager.open(connection, anchor):
            connection.send_result(msg["id"], {"status": "observing", "minutes": 15})
        elif operation == "read" and (result := await manager.positives(
            connection, anchor, include_arrivals=True
        )) is not None:
            connection.send_result(msg["id"], result)
        else:
            connection.send_error(msg["id"], "unavailable", "Observation is unavailable")

    ws.async_register_command(hass, observation)

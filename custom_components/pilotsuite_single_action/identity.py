"""One-time native administrator confirmation of an existing legacy member."""
import asyncio
from dataclasses import dataclass, replace
from secrets import compare_digest, token_urlsafe
from time import monotonic

import probatio as vol
from homeassistant.components import websocket_api as ws

from . import Binding, DOMAIN

TTL = 30
MAX_PENDING = 32


@dataclass(frozen=True, slots=True)
class _Review:
    connection: object
    token_id: str
    binding: Binding
    entity_id: str
    proof: str
    deadline: float


def register_identity(hass, source, peer):
    pending: dict[str, _Review] = {}
    guard = asyncio.Lock()

    async def current_admin(connection):
        try:
            admin = await source._principal(connection)
        except Exception:
            return None
        return admin if admin is not None and admin.is_admin else None

    def reply_error(connection, msg, *, unknown=False):
        if unknown:
            connection.send_error(msg['id'], 'identity_unconfirmed', 'Confirmation not verified; reload before reviewing again')
        else:
            connection.send_error(msg['id'], 'identity_unavailable', 'Identity confirmation unavailable')

    @ws.websocket_command({
        'type': f'{DOMAIN}/identity_preview',
        vol.Required('zone_id'): str,
        vol.Required('binding_revision'): str,
        vol.Required('member_id'): str,
        vol.Required('entity_id'): str,
    })
    @ws.require_admin
    @ws.async_response
    async def preview(_hass, connection, msg):
        if guard.locked():
            return reply_error(connection, msg)
        async with guard:
            admin = await current_admin(connection)
            if admin is None:
                return reply_error(connection, msg)
            pending.pop(admin.id, None)
            now = monotonic()
            for actor, previous in tuple(pending.items()):
                if previous.deadline <= now:
                    del pending[actor]
            if len(pending) >= MAX_PENDING:
                return reply_error(connection, msg)
            binding = peer.identity_binding(msg['zone_id'], msg['member_id'], msg['binding_revision'], msg['entity_id'])
            if binding is None:
                return reply_error(connection, msg)
            result = await peer.identity_request('identity-preview', binding, msg['entity_id'])
            fresh = await current_admin(connection)
            if (result is None or set(result) != {'eligible'} or result['eligible'] is not True
                    or fresh is None or fresh.id != admin.id
                    or peer.identity_binding(binding.zone_id, binding.member_id, binding.revision,
                                             msg['entity_id']) != binding):
                return reply_error(connection, msg)
            proof = token_urlsafe(24)
            pending[admin.id] = _Review(connection, connection.refresh_token_id, binding, msg['entity_id'],
                                        proof, monotonic() + TTL)
            connection.send_result(msg['id'], {'entity_id': msg['entity_id'], 'proof': proof})

    @ws.websocket_command({'type': f'{DOMAIN}/identity_confirm', vol.Required('proof'): str})
    @ws.require_admin
    @ws.async_response
    async def confirm(_hass, connection, msg):
        proof = msg['proof']
        if guard.locked() or len(proof) != 32 or not proof.isascii():
            return reply_error(connection, msg)
        async with guard:
            admin = await current_admin(connection)
            if admin is None:
                return reply_error(connection, msg)
            review = pending.get(admin.id)
            if (review is None or review.connection is not connection
                    or review.token_id != connection.refresh_token_id or not compare_digest(proof, review.proof)):
                return reply_error(connection, msg)
            del pending[admin.id]
            if monotonic() >= review.deadline or peer.identity_binding(
                    review.binding.zone_id, review.binding.member_id, review.binding.revision,
                    review.entity_id) != review.binding:
                return reply_error(connection, msg)
            result = await peer.identity_request('identity-confirm', review.binding, review.entity_id)
            expected = int(review.binding.revision) + 1
            fresh = await current_admin(connection)
            if result != {'revision': expected} or fresh is None or fresh.id != admin.id:
                return reply_error(connection, msg, unknown=True)
            # An App commit is a record of the reviewed identity, not proof
            # that it is still the current binding. Read that exact new slot
            # separately. Uncertainty consumes the proof; never write again.
            current = replace(review.binding, revision=str(expected))

            def same_identity():
                return peer.identity_binding(current.zone_id, current.member_id, current.revision,
                                             review.entity_id) == current

            if not same_identity() or not await peer.matches(current):
                return reply_error(connection, msg, unknown=True)
            fresh = await current_admin(connection)
            if fresh is None or fresh.id != admin.id or not same_identity():
                return reply_error(connection, msg, unknown=True)
            connection.send_result(msg['id'], {'revision': expected})

    ws.async_register_command(hass, preview)
    ws.async_register_command(hass, confirm)

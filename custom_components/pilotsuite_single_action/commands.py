"""Native HA WebSocket entry to the single-target executor (explicit opt-in)."""
import probatio as vol
from homeassistant.components import websocket_api as ws

from . import ACTIONS, DOMAIN, Binding
from .executor import Executor
from .identity import register_identity


def register(hass, source, peer):
    executor = Executor(source, peer.fence)
    register_identity(hass, source, peer)

    @ws.websocket_command({
        'type': f'{DOMAIN}/prepare',
        vol.Required('zone_id'): str,
        vol.Required('registry_id'): str,
        vol.Required('binding_revision'): str,
        vol.Optional('member_id'): str,
        vol.Required('action'): vol.In(ACTIONS),
    })
    @ws.async_response
    async def prepare(_hass, connection, msg):
        proof = await executor.prepare(connection, Binding(msg['zone_id'], msg['registry_id'],
                                                            msg['binding_revision'], msg.get('member_id')),
                                       msg['action'])
        if proof is None:
            connection.send_error(msg['id'], 'action_unavailable', 'Action refused or unavailable')
        else:
            connection.send_result(msg['id'], {'proof': proof})

    @ws.websocket_command({'type': f'{DOMAIN}/confirm', vol.Required('proof'): str})
    @ws.async_response
    async def confirm(_hass, connection, msg):
        receipt = await executor.confirm(connection, msg['proof'], msg)
        if receipt is None:
            connection.send_error(msg['id'], 'action_unavailable', 'Action refused or unavailable')
        else:
            connection.send_result(msg['id'], receipt)

    ws.async_register_command(hass, prepare)
    ws.async_register_command(hass, confirm)

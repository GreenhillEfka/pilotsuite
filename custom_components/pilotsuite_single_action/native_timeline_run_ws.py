"""Optional, read-only route for exact timeline proofs."""
import probatio as vol
from homeassistant.components import websocket_api as ws

from . import DOMAIN


def register_timeline_run_receipt(hass, receipts, *, authorize, reread):
    """Do not register until a scoped, exact native source is connected."""

    @ws.require_admin
    @ws.websocket_command({"type": DOMAIN + "/timeline_run_receipt",
                           vol.Required("receipt"): vol.Match(r"^[A-Za-z0-9_-]{32}$")})
    @ws.async_response
    async def open_receipt(_hass, connection, msg):
        actor = await authorize(connection)
        if not actor or actor.is_admin is not True:
            connection.send_result(msg["id"], {"status": "unavailable"})
            return

        async def recheck(event, step):
            # This callback must verify current read scope and the native trace,
            # then return the exact pair, not presentation data or raw runs.
            found = await reread(connection, actor, event, step)
            latest = await authorize(connection)
            return found if latest and latest.id == actor.id and latest.is_admin is True else None

        try:
            result = await receipts.open(msg["receipt"], connection, actor.id, recheck)
        except (ValueError, KeyError, TypeError, RuntimeError):
            result = None
        connection.send_result(msg["id"], result or {"status": "unavailable"})

    ws.async_register_command(hass, open_receipt)

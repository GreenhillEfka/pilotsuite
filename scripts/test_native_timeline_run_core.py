"""Use real isolated HA WebSockets and synthetic scoped run evidence."""
import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
import shutil
import socket
import tempfile

from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.components.network import network

from test_native_workspace_install_core import DOMAIN, ROOT, boot, no_adapters
from test_native_styx_text_core import authenticated, call


async def main():
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix="pilotsuite-timeline-receipt-") as temp:
        shutil.copytree(ROOT / "custom_components" / DOMAIN, Path(temp) / "custom_components" / DOMAIN,
                        ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        origin = f"http://127.0.0.1:{port}"
        hass = await boot(temp, port=port)
        from homeassistant.setup import async_setup_component
        assert await async_setup_component(hass,DOMAIN,{DOMAIN:{'native_zones':False}})
        try:
            from custom_components.pilotsuite_single_action.native_timeline_run import (
                AttestedLightStep, TimelineLightEvent, TimelineReceipts,
            )
            from custom_components.pilotsuite_single_action.native_timeline_run_ws import (
                register_timeline_run_receipt,
            )
            from custom_components.pilotsuite_single_action.native_timeline_service import (
                TimelineScope, populate_timeline_receipts, recheck_timeline_receipt,
            )

            owner = await hass.auth.async_create_user("Fixture owner", group_ids=[GROUP_ID_ADMIN])
            reader = await hass.auth.async_create_user("Fixture reader", group_ids=[GROUP_ID_USER])
            source = hass.data[DOMAIN]
            connections, reads = {}, []
            scope_ok = True
            now = datetime.now(timezone.utc)
            event = TimelineLightEvent("private_event", "binary_sensor.testzone", "light.test",
                                       now, "private_context", "off", "on", False)
            step = AttestedLightStep(event.zone, event.entity, event.context, "on",
                                     "automation.test", "private_run", "action/0",
                                     now-timedelta(seconds=1), now+timedelta(seconds=1))
            receipts = TimelineReceipts()

            async def authorize(connection):
                user = await source._principal(connection)
                if user and user.is_admin and source._active():
                    connections[user.id] = connection
                    return user
                return None

            scope = TimelineScope(event.zone, owner.id, frozenset({event.entity}), frozenset({step.rule}))
            async def resolve_scope(connection, anchor):
                user = await authorize(connection)
                return scope if user and user.id == owner.id and anchor == event.zone and scope_ok else None
            async def read_steps(_scope):
                return (step,)
            async def verify_recorder(candidates):
                return frozenset(item for item in candidates if item.context == event.context)
            wiring = {"resolve_scope": resolve_scope, "read_steps": read_steps, "verify_recorder": verify_recorder}
            async def reread(connection, user, source_event, source_step):
                assert user.id == owner.id
                reads.append((source_event, source_step))
                return await recheck_timeline_receipt(connection, user.id, source_event, source_step, **wiring)

            async with ClientSession() as client:
                async with authenticated(client, hass, owner, origin) as ws:
                    assert not (await call(ws, 1, "timeline_run_receipt", receipt="z"*32))["success"]
                    register_timeline_run_receipt(hass, receipts, authorize=authorize, reread=reread)
                    assert (await call(ws, 2, "timeline_run_receipt", receipt="z"*32))["result"] == {"status": "unavailable"}
                    plain = {"zone": event.zone, "timeline": [
                        {"at": event.at.isoformat(), "kind": "Zustand", "label": "light.test: off → on"},
                        {"at": event.at.isoformat(), "kind": "Zustand", "label": "light.neighbor: off → on"}]}
                    decorated = await populate_timeline_receipts(plain, connections[owner.id], event.zone,
                                                                  receipts=receipts, **wiring)
                    receipt = decorated["timeline"][0]["run_receipt"]
                    assert decorated["timeline"][1] == plain["timeline"][1]
                    assert reads == []
                    async with authenticated(client, hass, reader, origin) as other:
                        assert not (await call(other, 1, "timeline_run_receipt", receipt=receipt))["success"]
                    assert reads == []
                    assert (await call(ws, 3, "timeline_run_receipt", receipt=receipt))["result"] == {
                        "status": "verified", "action": "turn_on",
                    }
                    assert len(reads) == 1 and reads[0][0].entity == event.entity and reads[0][1] == step
                    scope_ok = False
                    assert (await call(ws, 4, "timeline_run_receipt", receipt=receipt))["result"] == {
                        "status": "unavailable",
                    }
            print("Core timeline receipt: only exact fixed summary, non-admin refused, changed source unavailable")
        finally:
            await hass.async_stop()


if __name__ == "__main__":
    asyncio.run(main())

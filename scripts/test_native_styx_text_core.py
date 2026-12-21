"""Exercise the unmounted Styx transport in an isolated Core; no provider I/O."""
import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
import shutil
import socket
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.components.network import network

from test_native_workspace_install_core import DOMAIN, ROOT, boot, no_adapters


@asynccontextmanager
async def authenticated(client, hass, actor, origin):
    refresh = await hass.auth.async_create_refresh_token(actor, client_id=origin + "/")
    async with client.ws_connect(origin + "/api/websocket") as ws:
        assert (await ws.receive_json(timeout=10))["type"] == "auth_required"
        await ws.send_json({"type": "auth", "access_token": hass.auth.async_create_access_token(refresh)})
        assert (await ws.receive_json(timeout=10))["type"] == "auth_ok"
        yield ws


async def call(ws, seq, kind, **fields):
    await ws.send_json({"id": seq, "type": DOMAIN + "/" + kind, **fields})
    result = await ws.receive_json(timeout=10)
    assert result.get("id") == seq
    return result


async def main():
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix="pilotsuite-styx-text-") as temp:
        shutil.copytree(ROOT / "custom_components" / DOMAIN, Path(temp) / "custom_components" / DOMAIN,
                        ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        origin = f"http://127.0.0.1:{port}"
        hass = await boot(temp, yaml_owned=True, port=port)
        try:
            from custom_components.pilotsuite_single_action import native_styx_text_ws as routes
            from custom_components.pilotsuite_single_action.native import register_styx_panel_preview
            from custom_components.pilotsuite_single_action.native_styx_agent_registry import Selection

            owner = await hass.auth.async_create_user("Fixture owner", group_ids=[GROUP_ID_ADMIN])
            reader = await hass.auth.async_create_user("Fixture reader", group_ids=[GROUP_ID_USER])
            evidence = hass.data[DOMAIN]
            selected = Selection("conversation.fixture_text", "ollama", "Fixture only", (object(),))
            second = Selection("conversation.fixture_second", "openai_conversation", "Fixture second", (object(),))
            provider_calls = []

            async def authorize(connection):
                actor = await evidence._principal(connection)
                return actor if actor and actor.is_admin and evidence._active() else None

            async def inert_provider(actual_hass, **values):
                assert actual_hass is hass and values["context"].user_id == owner.id
                provider_calls.append({k: v for k, v in values.items() if k != "context"})
                return SimpleNamespace(response=SimpleNamespace(speech={"plain": {"speech": "Fixture reply"}}))

            with (patch.object(routes, "visible_text_selections", lambda h, actor: (selected, second)),
                  patch.object(routes, "resolve_text_selection",
                               lambda h, actor, key: {selected.entity_id: selected, second.entity_id: second}.get(key)),
                  patch.object(routes.conversation, "async_converse", inert_provider)):
                async with ClientSession() as client:
                    module_url = origin + "/pilotsuite-single-action/styx_native_text_panel.js"
                    async with client.get(module_url) as response:
                        assert response.status == 404
                    await register_styx_panel_preview(hass, authorize)
                    async with client.get(module_url) as response:
                        assert response.status == 200 and "mountStyxNativeTextPanel" in await response.text()
                    async with authenticated(client, hass, reader, origin) as ws:
                        assert not (await call(ws, 1, "styx_text_catalogue"))["success"]
                    async with authenticated(client, hass, owner, origin) as ws:
                        # Exercise the separate local lookup first. Its text is
                        # neither implicit provider context nor conversation history.
                        marker = "Büro-NUR-LOKAL-TESTMARKER"
                        await call(ws, 1, "dialog", question="Ist die Präsenz im " + marker + " aktiv?")
                        result = await call(ws, 2, "styx_text_catalogue")
                        assert result["success"] and result["result"]["available"]
                        catalogue = result["result"]["catalogue"]
                        values = {"catalogue": catalogue, "provider": "ollama", "agent": selected.entity_id,
                                  "request_id": "fixture-request-12345", "text": "Explicit test message", "confirmed": True}
                        assert provider_calls == []
                        assert not (await call(ws, 3, "styx_text_send", **(values | {"confirmed": False})))["success"]
                        assert not (await call(ws, 4, "styx_text_send", **(values | {"zone": marker})))["success"]
                        assert provider_calls == []
                        assert (await call(ws, 5, "styx_text_send", **values))["result"] == {"text": "Fixture reply"}
                        assert not (await call(ws, 6, "styx_text_send", **values))["success"]
                        selected = Selection(selected.entity_id, selected.provider, selected.title, (object(),))
                        assert not (await call(ws, 7, "styx_text_send", **(values | {"request_id": "fixture-second-id"})))["success"]
                        other = values | {"provider": second.provider, "agent": second.entity_id,
                                          "request_id": "fixture-other-provider-id", "text": "Independent message"}
                        assert (await call(ws, 8, "styx_text_send", **other))["result"] == {"text": "Fixture reply"}
            assert provider_calls == [{"text": "Explicit test message", "conversation_id": None,
                                       "agent_id": "conversation.fixture_text"},
                                      {"text": "Independent message", "conversation_id": None,
                                       "agent_id": "conversation.fixture_second"}]
            print("Core Styx: two providers receive explicit text only, no local data, session/history or implicit call")
        finally:
            await hass.async_stop()


if __name__ == "__main__":
    asyncio.run(main())

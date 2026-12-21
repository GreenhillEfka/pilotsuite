"""Opt-in native Styx WebSocket routes using the current HA user context."""

import probatio as vol
from homeassistant.components import conversation, websocket_api as ws

from .native_styx_agent_registry import PROVIDER_LABELS, resolve_text_selection, visible_text_selections
from .native_styx_text_session import ChatUnavailable, StyxTextSessions


DOMAIN = "pilotsuite_single_action"


def register_styx_text_routes(hass, authorize):
    """Mount only from the native workspace after the product gate enables it."""
    sessions = StyxTextSessions()

    @ws.websocket_command({vol.Required("type"): DOMAIN + "/styx_text_catalogue"})
    @ws.require_admin
    @ws.async_response
    async def catalogue(_hass, connection, msg):
        actor = await authorize(connection)
        if actor is None or actor.is_admin is not True:
            connection.send_error(msg["id"], "unavailable", "Styx selection unavailable")
            return
        visible = sessions.open(connection, actor.id, visible_text_selections(hass, actor))
        if visible is None:
            connection.send_result(msg["id"], {"available": False})
            return
        providers = {}
        for row in visible["choices"]:
            provider = row["provider"]
            # A configured endpoint may be local or external; don't claim it
            # stays on this computer on the basis of its integration name.
            group = providers.setdefault(provider, {"id": provider, "name": PROVIDER_LABELS[provider],
                                                    "scope": "external", "agents": []})
            group["agents"].append({"id": row["id"], "name": row["name"], "textOnly": True})
        connection.send_result(msg["id"], {"available": True, "catalogue": visible["catalogue"],
                                           "providers": list(providers.values())})

    @ws.websocket_command({vol.Required("type"): DOMAIN + "/styx_text_send",
                           vol.Required("catalogue"): vol.All(str, vol.Length(min=32, max=32)),
                           vol.Required("provider"): vol.In(tuple(PROVIDER_LABELS)),
                           vol.Required("agent"): vol.All(str, vol.Length(min=1, max=141)),
                           vol.Required("request_id"): vol.All(str, vol.Length(min=16, max=64)),
                           vol.Required("text"): vol.All(str, vol.Length(min=1, max=4000)),
                           vol.Required("confirmed"): bool})
    @ws.require_admin
    @ws.async_response
    async def send(_hass, connection, msg):
        actor = await authorize(connection)
        if actor is None or actor.is_admin is not True:
            connection.send_error(msg["id"], "unavailable", "Styx request unavailable")
            return

        async def send_text(conn, current, agent_id, text):
            # Pass only the explicit text and current HA context. No profile,
            # zone state, chat history, device context or system prompt.
            result = await conversation.async_converse(hass, text=text, conversation_id=None,
                context=conn.context(msg), agent_id=agent_id)
            return result.response.speech.get("plain", {}).get("speech")

        try:
            result = await sessions.send(connection, actor.id, catalogue=msg["catalogue"], agent=msg["agent"],
                provider=msg["provider"], request_id=msg["request_id"], text=msg["text"], confirmed=msg["confirmed"],
                authorize=authorize, resolve=lambda current, agent: resolve_text_selection(hass, current, agent),
                send_text=send_text)
        except Exception:
            # A provider may have accepted the send before failing. No retry,
            # fallback, user text, or backend detail in this response.
            connection.send_error(msg["id"], "unavailable", "No Styx response confirmed")
            return
        latest = await authorize(connection)
        if latest is None or latest.id != actor.id or latest.is_admin is not True:
            connection.send_error(msg["id"], "unavailable", "Styx response unavailable")
            return
        connection.send_result(msg["id"], result)

    ws.async_register_command(hass, catalogue)
    ws.async_register_command(hass, send)

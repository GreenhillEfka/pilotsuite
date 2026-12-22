"""Fail-closed checks for an optional native Styx text-agent adapter.

This module does not discover or call agents. A later adapter must resolve
these fields from the authenticated Core entity and its current config entry,
not from a browser payload. No configuration or secrets are returned.
"""

from collections.abc import Mapping


# Scope to the implementations reviewed for the native product release.
VERIFIED_CORE = "2026.12.2"
PROVIDER_CLASSES = {
    "ollama": ("homeassistant.components.ollama.conversation", "OllamaConversationEntity"),
    "openai_conversation": ("homeassistant.components.openai_conversation.conversation", "OpenAIConversationEntity"),
}


def stock_text_only(core, *, provider, implementation, supports_control, entry_data, model_data):
    """Accept only known stock implementations without context templates/tools."""
    if (core != VERIFIED_CORE or provider not in PROVIDER_CLASSES or
            implementation != PROVIDER_CLASSES[provider] or supports_control is not False or
            not isinstance(entry_data, Mapping) or not isinstance(model_data, Mapping)):
        return False
    # Ollama merges entry and conversation-subentry options. OpenAI reads model
    # options from the subentry. Refuse non-empty settings at either level so
    # overrides cannot accidentally hide a house prompt or tool grant.
    for data in (entry_data, model_data):
        if data.get("llm_hass_api") not in (None, [], ()) or data.get("prompt") not in (None, ""):
            return False
    return True

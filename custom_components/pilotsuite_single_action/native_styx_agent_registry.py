"""Resolve eligible text-only Styx agents from current Home Assistant state.

No provider request is made by this module. The caller must enforce the
native workspace principal and re-resolve the exact selection before send.
"""

from dataclasses import dataclass, field
import re

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import conversation
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import __version__ as CORE_VERSION
from homeassistant.helpers import entity_registry as er

from .native_styx_agent_policy import PROVIDER_CLASSES, VERIFIED_CORE, stock_text_only


_ENTITY = re.compile(r"conversation\.[a-z0-9_]{1,128}")
PROVIDER_LABELS = {"ollama": "Ollama", "openai_conversation": "OpenAI"}


@dataclass(frozen=True, slots=True)
class Selection:
    entity_id: str
    provider: str
    title: str
    # Keep live identity locally so a later send can re-resolve and compare.
    # Never include these objects in any browser response or diagnostics.
    binding: tuple = field(repr=False)


def resolve_text_selection(hass, actor, entity_id):
    if (CORE_VERSION != VERIFIED_CORE or actor is None or actor.is_admin is not True or
            not isinstance(entity_id, str) or not _ENTITY.fullmatch(entity_id) or
            "conversation" not in hass.config.components or
            not actor.permissions.check_entity(entity_id, POLICY_READ)):
        return None
    row = er.async_get(hass).async_get(entity_id)
    if (row is None or row.platform not in PROVIDER_CLASSES or row.disabled_by is not None or
            not row.config_entry_id or not row.config_subentry_id):
        return None
    entry = hass.config_entries.async_get_entry(row.config_entry_id)
    if (entry is None or entry.state is not ConfigEntryState.LOADED or entry.disabled_by is not None or
            entry.domain != row.platform or entry.options):
        return None
    model = entry.subentries.get(row.config_subentry_id)
    agent = conversation.async_get_agent(hass, entity_id)
    if (model is None or model.subentry_type != "conversation" or
            not isinstance(agent, conversation.ConversationEntity) or agent.available is not True or
            agent.entity_id != entity_id or getattr(agent, "entry", None) is not entry or
            getattr(agent, "subentry", None) is not model):
        return None
    feature = agent.supported_features
    if not isinstance(feature, int) or not stock_text_only(
        CORE_VERSION, provider=row.platform, implementation=(type(agent).__module__, type(agent).__name__),
        supports_control=bool(feature & conversation.ConversationEntityFeature.CONTROL),
        entry_data=entry.data, model_data=model.data,
    ):
        return None
    title = row.name or row.original_name or entity_id
    return Selection(entity_id, row.platform, str(title)[:100], (agent, entry, model, entry.data, model.data))


def same_selection(previous, current):
    """Reject start/apply drift without comparing or serializing credentials."""
    return (isinstance(previous, Selection) and isinstance(current, Selection) and
            previous.entity_id == current.entity_id and previous.provider == current.provider and
            len(previous.binding) == len(current.binding) and
            all(before is after for before, after in zip(previous.binding, current.binding, strict=True)))


def visible_text_selections(hass, actor):
    """List only Core-resolved eligible agents, not the generic HA catalogue."""
    if CORE_VERSION != VERIFIED_CORE or actor is None or actor.is_admin is not True:
        return ()
    registry = er.async_get(hass)
    results = []
    for domain in PROVIDER_CLASSES:
        for entry in hass.config_entries.async_entries(domain):
            for row in er.async_entries_for_config_entry(registry, entry.entry_id):
                if chosen := resolve_text_selection(hass, actor, row.entity_id):
                    results.append(chosen)
                    if len(results) >= 20:
                        return tuple(results)
    return tuple(results)

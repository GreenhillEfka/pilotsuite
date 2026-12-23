"""Pinned native AI data caller recheck, not explicit-selection attestation.

Core's entity hook omits the original entity_id selection and Context. On the
reviewed .2/.3 lifecycle its task-local current_session and current_chat_log
identify the *actual* invocation actor, unlike the entity's mutable last
context. We reject contextless/system requests and recheck entity control
before dispatch and after response. A default pointing at this entity is
also rejected, but its absence is not proof of explicit selection: readiness
must stay closed until the selection provenance contract is available.
"""
from dataclasses import dataclass
import re

from .ai_local_task_runtime import VERIFIED_CORE
from . import ai_data_inference_entry as enrollment


def _actor_id(value):
    return type(value) is str and re.fullmatch(r'[0-9a-f]{32}',value) is not None


@dataclass(frozen=True,slots=True)
class DataAuthority:
    entity: object
    log: object
    session: object
    actor: object
    actor_id: str
    registry_id: str
    entity_id: str

    def current(self):
        """Synchronous exact current session, entity and cached live actor."""
        try:
            from homeassistant.auth.permissions.const import POLICY_CONTROL
            from homeassistant.components.ai_task import AITaskEntityFeature
            from homeassistant.components.ai_task.const import DATA_COMPONENT,DATA_PREFERENCES
            from homeassistant.components.conversation.chat_log import current_chat_log
            from homeassistant.const import __version__ as core
            from homeassistant.helpers.chat_session import DATA_CHAT_SESSION,current_session,ChatSession
            from homeassistant.helpers import entity_registry as er
            entity=self.entity;runtime=entity.runtime;hass=runtime.hass
            if (core not in VERIFIED_CORE or entity.hass is not hass or self.log.hass is not hass
                    or type(self.session) is not ChatSession or current_session.get() is not self.session
                    or current_chat_log.get() is not self.log or self.session.in_use!=1
                    or self.session.conversation_id!=self.log.conversation_id
                    or hass.data.get(DATA_CHAT_SESSION,{}).get(self.log.conversation_id) is not self.session
                    or self.session.user_id!=self.actor_id or self.actor.id!=self.actor_id
                    or self.actor.is_active is not True or self.actor.system_generated is not False
                    or not self.actor.permissions.check_entity(self.entity_id,POLICY_CONTROL)
                    or not runtime.current() or entity.entity_id!=self.entity_id
                    or entity.supported_features!=AITaskEntityFeature.GENERATE_DATA):return False
            registry=er.async_get(hass);row=registry.async_get(self.entity_id)
            component=hass.data.get(DATA_COMPONENT);preferences=hass.data.get(DATA_PREFERENCES)
            # Current default-to-self is independently refused. This is a
            # conservative additional restriction, NEVER selection evidence.
            return (row is not None and row.id==self.registry_id and row.entity_id==self.entity_id
                    and row.domain=='ai_task' and row.platform=='pilotsuite_single_action'
                    and row.unique_id==enrollment.UNIQUE_ID and row.config_entry_id==runtime.entry.entry_id
                    and row.disabled_by is None and row.hidden_by is None and component is not None
                    and component.get_entity(self.entity_id) is entity and preferences is not None
                    and preferences.gen_data_entity_id!=self.entity_id)
        except (AttributeError,ImportError,KeyError,TypeError,ValueError):return False

    async def fresh(self):
        """Independent actual auth-manager lookup before and after the task."""
        try:
            return self.current() and await self.entity.runtime.hass.auth.async_get_user(self.actor_id) is self.actor and self.current()
        except Exception:return False


async def capture_data_authority(entity,log):
    """Bind only a genuine currently active Core-local human invocation."""
    try:
        from homeassistant.const import __version__ as core
        from homeassistant.components.conversation import ChatLog
        from homeassistant.components.conversation.chat_log import current_chat_log
        from homeassistant.helpers.chat_session import current_session,ChatSession
        from homeassistant.helpers import entity_registry as er
        if core not in VERIFIED_CORE or type(log) is not ChatLog or current_chat_log.get() is not log:return None
        session=current_session.get();hass=entity.runtime.hass
        if (type(session) is not ChatSession or session.conversation_id!=log.conversation_id or session.in_use!=1
                or not _actor_id(session.user_id) or log.hass is not hass):return None
        actor=await hass.auth.async_get_user(session.user_id)
        row=er.async_get(hass).async_get(entity.entity_id)
        if actor is None or row is None:return None
        authority=DataAuthority(entity,log,session,actor,session.user_id,row.id,row.entity_id)
        return authority if authority.current() else None
    except Exception:return None

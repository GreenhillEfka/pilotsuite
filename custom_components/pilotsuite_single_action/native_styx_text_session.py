"""Bind optional Styx text requests to one authenticated catalogue.

No WebSocket commands or providers are registered here. The owner of a Core
workspace must inject its ordinary session recheck and an approved text sender.
"""

from dataclasses import dataclass
import re
from secrets import token_urlsafe
from time import monotonic

from .native_styx_agent_registry import Selection, same_selection


_TOKEN = re.compile(r"[A-Za-z0-9_-]{32}")
_REQUEST = re.compile(r"[A-Za-z0-9_-]{16,64}")
_MAX_RECORDS = 32
_MAX_AGENTS = 20
_TTL = 300
_MAX_REQUESTS = 20


class ChatUnavailable(ValueError):
    """The caller must refresh its visible agent selection before another try."""


@dataclass(slots=True)
class _Record:
    connection: object
    actor_id: str
    expires: float
    agents: dict
    used_request_ids: set
    pending: bool = False


class StyxTextSessions:
    def __init__(self, *, clock=monotonic):
        self._clock = clock
        self._catalogues = {}

    def _prune(self):
        now = self._clock()
        for key in list(self._catalogues):
            record = self._catalogues[key]
            if record.expires <= now and not record.pending:
                del self._catalogues[key]

    def open(self, connection, actor_id, selections):
        self._prune()
        if not isinstance(actor_id, str) or not actor_id:
            return None
        approved = {}
        for selection in selections:
            if not isinstance(selection, Selection) or selection.entity_id in approved:
                return None
            approved[selection.entity_id] = selection
            if len(approved) > _MAX_AGENTS:
                return None
        if not approved:
            return None
        for key in list(self._catalogues):
            if self._catalogues[key].connection is connection:
                if self._catalogues[key].pending:
                    return None
                del self._catalogues[key]
        if len(self._catalogues) >= _MAX_RECORDS:
            return None
        token = token_urlsafe(24)
        self._catalogues[token] = _Record(connection, actor_id, self._clock() + _TTL, approved, set())
        return {"catalogue": token, "choices": [
            {"id": agent.entity_id, "provider": agent.provider, "name": agent.title}
            for agent in approved.values()]}

    async def send(self, connection, actor_id, *, catalogue, agent, provider, request_id, text,
                   confirmed, authorize, resolve, send_text):
        """Exactly one intentional text request, with no tool or fallback payload."""
        self._prune()
        if (confirmed is not True or not isinstance(catalogue, str) or not _TOKEN.fullmatch(catalogue) or
                not isinstance(text, str) or not text.strip() or len(text) > 4000 or
                not isinstance(agent, str) or not isinstance(provider, str) or
                not isinstance(request_id, str) or not _REQUEST.fullmatch(request_id)):
            raise ChatUnavailable
        record = self._catalogues.get(catalogue)
        if (record is None or record.connection is not connection or record.actor_id != actor_id or record.pending or
                len(record.used_request_ids) >= _MAX_REQUESTS or request_id in record.used_request_ids):
            raise ChatUnavailable
        expected = record.agents.get(agent)
        if expected is None or expected.provider != provider:
            raise ChatUnavailable
        record.used_request_ids.add(request_id)
        record.pending = True
        try:
            actor = await authorize(connection)
            if (actor is None or actor.id != actor_id or self._catalogues.get(catalogue) is not record or
                    record.expires <= self._clock()):
                raise ChatUnavailable
            latest = resolve(actor, agent)
            if not same_selection(expected, latest):
                raise ChatUnavailable
            # The sender receives four bounded values; no zone, device, model
            # credentials, extra prompt or automatic retry/replacement.
            result = await send_text(connection, actor, latest.entity_id, text.strip())
            if not isinstance(result, str) or not result.strip() or len(result) > 24000:
                raise ChatUnavailable
            return {"text": result}
        finally:
            record.pending = False

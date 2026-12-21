"""Read-only native Core event projection, never a completeness oracle."""
from datetime import datetime
import re

from .arrival_observation import Change

_CONTEXT = re.compile(r"[A-Za-z0-9_-]{1,128}")
_IGNORED = object()


def _project(scope, event, witnesses, start, end):
    data = event.data
    entity = data.get("entity_id")
    before, after = data.get("old_state"), data.get("new_state")
    if entity != scope.anchor and entity not in scope.lights:
        return None
    if (before is None or after is None or before.entity_id != entity or after.entity_id != entity
            or any(state.state not in ("on", "off") or state.attributes.get("restored")
                   or state.attributes.get("assumed_state") for state in (before, after))):
        return None
    if before.state == after.state:
        return _IGNORED
    at = after.last_updated
    if at.utcoffset() is None or not start <= at < end:
        return None
    context = after.context
    origin = "unknown"
    if (entity in scope.lights and before.state == "off" and after.state == "on"
            and context.user_id == scope.actor and context.parent_id is None
            and isinstance(context.id, str) and _CONTEXT.fullmatch(context.id)):
        eligible = witnesses.scoped_rows(actor=scope.actor, zone=scope.anchor,
                                         allowed_lights=frozenset({entity}), start=start, end=end)
        exact = [row for row in eligible if row["context_id"] == context.id
                 and row["origin"] == "manual" and datetime.fromisoformat(row["at"]) <= at]
        if len(exact) == 1:
            origin = "manual"
    return Change(entity, before.state, after.state, origin)


def core_arrival_subscriber(scope, *, witnesses, start, end, track):
    """Subscription seam for Core's async_track_state_change_event.

    Caller owns authorization, baseline and lifetime. Projection errors signal a
    gap. This seam supplies no coverage proof or negative episode.
    """
    exact = (scope.anchor, *scope.lights)

    def subscribe(entities, receive):
        if entities != exact:
            raise ValueError("arrival scope changed")

        def forward(event):
            try:
                result = _project(scope, event, witnesses, start, end)
            except Exception:
                result = None
            if result is not _IGNORED:
                receive(result)

        return track(exact, forward)

    return subscribe


def bind_arrival_event_source(hass, scope, *, witnesses, start, end):
    """Project exact state changes in Core loop order, without proving coverage."""
    from homeassistant.core import callback
    from homeassistant.helpers.event import async_track_state_change_event

    return core_arrival_subscriber(scope, witnesses=witnesses, start=start, end=end,
        track=lambda ids, forward: async_track_state_change_event(hass, ids, callback(forward)))

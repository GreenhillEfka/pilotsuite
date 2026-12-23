"""One Recorder read primitive for the already-authorized zone history callers.

Callers retain responsibility for exact actor, scope, limits, and post-read
revalidation. This does not resolve or enlarge membership or grant access.
"""
from datetime import datetime, timedelta, timezone


async def read_significant_zone_window(hass, entities, *, hours):
    """Return one significant-state window using the existing full-row options."""
    if type(hours) is not int or hours not in (2, 6):
        raise ValueError("unsupported zone observation window")
    from homeassistant.components.recorder import get_instance, history

    end = datetime.now(timezone.utc)
    start = end - timedelta(hours=hours)
    rows = await get_instance(hass).async_add_executor_job(
        history.get_significant_states, hass, start, end, sorted(entities),
        None, True, False, False, False, False)
    return rows, start, end

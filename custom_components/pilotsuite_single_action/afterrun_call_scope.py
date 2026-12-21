"""Conservative classification of one actual Core timer service receipt."""
from collections.abc import Mapping
import re

_TIMER = re.compile(r"timer\.[a-z0-9_]{1,128}")
_ACTIONS = frozenset(("start", "restart", "finish", "cancel", "change", "pause"))


def classify_timer_call(data, *, timer, context_id, expected_start_context):
    """Classify a receipt without claiming that the observation window is complete."""
    if not isinstance(timer, str) or not _TIMER.fullmatch(timer) or not isinstance(data, Mapping):
        return "invalidate"
    domain = data.get("domain")
    if not isinstance(domain, str) or not domain:
        return "invalidate"
    if domain != "timer":
        return "outside_timer_services"
    service, payload = data.get("service"), data.get("service_data")
    if (not isinstance(service, str) or service not in _ACTIONS or not isinstance(payload, Mapping)
            or set(payload) - {"entity_id", "duration"}):
        return "invalidate"
    selected = payload.get("entity_id")
    if isinstance(selected, str):
        selected = (selected,)
    if (not isinstance(selected, (list, tuple)) or not 1 <= len(selected) <= 64
            or any(not isinstance(item, str) or not _TIMER.fullmatch(item) for item in selected)):
        return "invalidate"
    if timer not in selected:
        return "different_timer"
    if (service == "start" and tuple(selected) == (timer,) and isinstance(expected_start_context, str)
            and expected_start_context and context_id == expected_start_context):
        return "native_start"
    return "invalidate"

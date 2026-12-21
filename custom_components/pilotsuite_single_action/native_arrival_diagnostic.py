"""Opt-in positive arrival diagnostic; no denominator, proposal or actions."""
from collections import Counter
from contextlib import suppress
from datetime import datetime, timedelta, timezone
import re
from time import monotonic

from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import callback
from homeassistant.helpers.event import async_call_later, async_track_state_change_event

from .arrival_core_events import core_arrival_subscriber

MIN_COMPLETED_ARRIVALS = 3


def start_arrival_diagnostic(hass, scope, *, opted_in, still_authorized, witnesses,
                             wall_now=lambda: datetime.now(timezone.utc), clock=monotonic):
    """Use only the server-owned exact scope and lease; call on Core event loop."""
    lights = tuple(scope.lights)
    keys = (scope.anchor, *lights)
    if (opted_in is not True or witnesses is None or not all((scope.actor, scope.session, scope.revision))
            or not 1 <= len(lights) <= 32 or len(set(keys)) != len(keys)
            or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}", scope.anchor)
            or not all(re.fullmatch(r"light\.[a-z0-9_]{1,128}", key) for key in lights)):
        return None
    wall = wall_now()
    start = clock()
    remove = []
    states = {}
    count = events = 0
    last = start
    arrival = None
    pending = set()
    completed = Counter()
    closed = False

    @callback
    def close(*_):
        nonlocal closed, count
        if closed:
            return
        closed = True
        count = 0
        states.clear()
        pending.clear()
        completed.clear()
        for unsubscribe in remove:
            with suppress(Exception):
                unsubscribe()
        remove.clear()

    def current():
        try:
            return not closed and start <= clock() < start + 900 and still_authorized(scope) is True
        except Exception:
            return False

    @callback
    def observe(change):
        nonlocal arrival, count, events, last
        now = clock()
        events += 1
        if (not current() or now < last or events > 2048 or change is None
                or states.get(change.entity) != change.before):
            close()
            return
        last = now
        states[change.entity] = change.after
        if change.entity == scope.anchor:
            if change.after == "off" and arrival is not None:
                # A verified occupancy exit closes this group. Timeout, missing
                # exit or several targets/actions cannot create extra groups.
                completed.update(pending)
            arrival = now if change.after == "on" else None
            pending.clear()
        elif (arrival is not None and 0 < now - arrival <= 30
              and change.origin == "manual" and change.after == "on"):
            if not pending:
                count += 1
            pending.add(change.entity)

    def read():
        if not current():
            close()
            return None
        result = {"attested_arrival_count": count, "complete_coverage": False, "proposal_supported": False}
        if completed:
            result["arrival_draft_readiness"] = {
                "minimum_distinct_completed_arrivals": MIN_COMPLETED_ARRIVALS,
                "targets": [
                    {"entity": key, "attested_completed_arrivals": n,
                     "ready_for_review": n >= MIN_COMPLETED_ARRIVALS}
                    for key, n in sorted(completed.items())
                ],
            }
        return result

    def track(entities, forward):
        return async_track_state_change_event(hass, entities, callback(forward))

    if not current():
        return None
    try:
        subscribe = core_arrival_subscriber(scope, witnesses=witnesses, start=wall,
                                            end=wall+timedelta(seconds=900), track=track)
        # Core publishes on the event loop; no await between subscription and
        # baseline. A reentrant event before the cut still fails closed.
        for register in (lambda: subscribe(keys, observe),
                         lambda: async_call_later(hass, 900, close),
                         lambda: hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, close)):
            unsubscribe = register()
            if closed:
                unsubscribe()
                return None
            remove.append(unsubscribe)
        for key in keys:
            row = hass.states.get(key)
            if (not row or row.state not in ("on", "off") or row.attributes.get("restored")
                    or row.attributes.get("assumed_state")):
                close()
                return None
            states[key] = row.state
        if not current():
            close()
            return None
    except Exception:
        close()
        return None
    return read, close

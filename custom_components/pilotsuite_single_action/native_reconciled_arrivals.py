"""Opt-in finite Core/Recorder arrival source; no route, storage or action.

The caller must separately prove configured learning consent and a live
connection/actor/zone/revision lease. Existing positive-only observations do
not opt in. This candidate remains unregistered pending genuine Core fixture.
"""
import asyncio
import re
from contextlib import suppress
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from time import monotonic

from .arrival_core_events import core_arrival_subscriber
from .arrival_observation import ArrivalObservation, Scope
from .arrival_recorder_reconciliation import (
    ArrivalStateEdge, reconciled_arrival_window, valid_state,
)


@dataclass(frozen=True)
class ReconciledArrivalSource:
    finish: object
    cancel: object
    start: datetime
    end: datetime

    def __iter__(self):
        # Preserve the existing private fixture's two-value interface.
        yield self.finish
        yield self.cancel


def start_reconciled_arrivals(hass, scope, *, opted_in, still_authorized, witnesses,
                              seconds=900, outcome_seconds=30):
    """One bounded cohort. Return (async finish, cancel) or unavailable.

    No readings beyond the exact scope. The optional caller's consent and
    lease must remain valid at both boundaries and after the single query.
    """
    if (type(scope) is not Scope or opted_in is not True or witnesses is None
            or not all(isinstance(value,str) and value for value in (scope.actor,scope.session,scope.revision))
            or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}",scope.anchor)
            or not isinstance(scope.lights,tuple)
            or not all(isinstance(key,str) and re.fullmatch(r"light\.[a-z0-9_]{1,128}",key) for key in scope.lights)
            or type(seconds) is not int or type(outcome_seconds) is not int
            or not 1<=outcome_seconds<seconds<=900):
        return None
    from homeassistant.const import (
        EVENT_CALL_SERVICE, EVENT_HOMEASSISTANT_STOP, EVENT_STATE_CHANGED,
        __version__ as core_version,
    )
    from homeassistant.core import callback
    from homeassistant.components.recorder import get_instance, history
    from homeassistant.helpers.event import async_call_later, async_track_state_change_event

    if core_version not in ("2026.12.2","2026.12.3"):
        return None
    keys=(scope.anchor,*scope.lights)
    if not 2<=len(keys)<=33 or len(set(keys))!=len(keys):return None
    try:
        recorder=get_instance(hass)
    except (KeyError,RuntimeError,AttributeError):
        return None
    wall=datetime.now(timezone.utc)
    end=wall+timedelta(seconds=seconds)
    started=monotonic()
    journal=[]
    initial={}
    removers=[]
    observation=None
    closed=False
    consuming=False

    def current():
        try:
            return (not closed and still_authorized(scope) is True and get_instance(hass) is recorder
                    and recorder.is_running is True and recorder.enabled is True and recorder.recording is True
                    and EVENT_STATE_CHANGED not in recorder.exclude_event_types
                    and recorder.async_get_queued_states(keys) is None
                    and (recorder.entity_filter is None or all(recorder.entity_filter(key) for key in keys)))
        except Exception:
            return False

    @callback
    def cancel(*_):
        nonlocal closed
        if closed:return
        closed=True
        if observation is not None:observation.cancel()
        for remove in removers:
            with suppress(Exception):remove()
        removers.clear();journal.clear();initial.clear()

    def baseline(ids):
        if not current() or ids!=keys:return {}
        values={key:valid_state(hass.states.get(key),key) for key in ids}
        if None in values.values():return {}
        initial.update(values)
        return values

    def track(ids, forward):
        @callback
        def capture(event):
            try:
                if not current() or monotonic()>started+seconds or len(journal)>=2048:
                    cancel();return
                entity=event.data.get("entity_id")
                before,after=event.data.get("old_state"),event.data.get("new_state")
                if entity not in keys:
                    cancel();return
                old,new=valid_state(before,entity),valid_state(after,entity)
                if old is None or new is None:
                    cancel();return
                if old!=new:
                    at=after.last_updated
                    if at.utcoffset() is None or not wall<at<end:
                        cancel();return
                    journal.append(ArrivalStateEdge(entity,at,old,new))
                forward(event)
            except Exception:
                cancel()
        return async_track_state_change_event(hass,ids,capture)

    @callback
    def recorder_lifecycle(data):
        return data.get("domain")=="recorder"

    if not current():return None
    try:
        # Invalidate on any Recorder control operation, without capturing or
        # storing other service calls. Core shutdown also destroys the cohort.
        removers.append(hass.bus.async_listen(EVENT_CALL_SERVICE,cancel,event_filter=recorder_lifecycle))
        removers.append(hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,cancel))
        removers.append(async_call_later(hass,seconds+10,cancel))
        subscription=core_arrival_subscriber(scope,witnesses=witnesses,start=wall,end=end,track=track)
        observation=ArrivalObservation(scope,opted_in=True,clock=monotonic,lease=lambda candidate:
            candidate==scope and current(),subscribe=subscription,baseline=baseline,
            seconds=seconds,outcome_seconds=outcome_seconds)
        if closed or set(initial)!=set(keys) or not current():
            cancel();return None
    except Exception:
        cancel();return None

    async def finish():
        nonlocal consuming
        if consuming or closed:return None
        elapsed=monotonic()-started
        now=datetime.now(timezone.utc)
        if elapsed<seconds or now<end:return None
        consuming=True
        try:
            if elapsed>seconds+10 or abs((now-wall).total_seconds()-elapsed)>.25 or not current():return None
            final={key:valid_state(hass.states.get(key),key) for key in keys}
            if None in final.values():return None
            # This queues only Recorder's existing commit synchronization;
            # never create states/events or issue a household service.
            async with asyncio.timeout(8):
                if pending:=recorder.async_get_commit_future():
                    await asyncio.shield(pending)
                if not current():return None
                rows=await recorder.async_add_executor_job(history.get_significant_states,
                    hass,wall,end,sorted(keys),None,True,False,False,False,False)
            if not current() or {key:valid_state(hass.states.get(key),key) for key in keys}!=final:return None
            covered=reconciled_arrival_window(keys,wall,end,initial,final,journal,rows)
            return observation.finish(coverage=lambda candidate,_:
                candidate==scope and covered and current())
        except (TimeoutError,ValueError,TypeError,AttributeError,RuntimeError,KeyError):
            return None
        finally:
            cancel()
    return ReconciledArrivalSource(finish,cancel,wall,end)

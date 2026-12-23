"""Private, explicitly opted-in finite Recorder+event witness for route proposals.

Not registered until authentic Core/session fixture proves the full boundary.
No persistence, action, person identity, polling or implicit monitoring.
"""
import asyncio
from contextlib import suppress
from datetime import datetime,timedelta,timezone
from time import monotonic

from .native_reconciled_arrivals import ReconciledArrivalSource

from .arrival_recorder_reconciliation import ArrivalStateEdge,valid_state
from .brain_motion_proposals import reconciled_motion_proposals

MOTION_PROPOSALS_READY=False


def start_motion_proposal_source(hass, assignments, *, opted_in, still_authorized, seconds=300):
    """Return one finish/cancel pair for an independently scoped exact pair.

    Caller must bind all actor/session/role, scope/label/revision, and expiry
    checks in still_authorized. The source checks it through capture and read.
    Only explicitly selected exclusive motion sensors are admissible.
    """
    from homeassistant.const import EVENT_CALL_SERVICE,EVENT_HOMEASSISTANT_STOP,EVENT_STATE_CHANGED,__version__
    from homeassistant.core import callback
    from homeassistant.helpers.event import async_call_later,async_track_state_change_event
    from homeassistant.components.recorder import get_instance,history

    if (__version__ not in ('2026.12.2','2026.12.3') or opted_in is not True or
        type(seconds) is not int or not 300<=seconds<=900 or len(assignments)!=2 or
        len({place.zone for place in assignments.values()})!=2):
        return None
    assignments=dict(assignments)
    keys=tuple(sorted(assignments))
    start=datetime.now(timezone.utc)
    end=start+timedelta(seconds=seconds)
    began=monotonic()
    recorder=get_instance(hass)
    journal=[]
    initial={}
    removers=[]
    closed=False
    consuming=False

    def snapshot():
        return {key:valid_state(hass.states.get(key),key) for key in keys}

    def current():
        try:
            return (not closed and still_authorized(assignments) is True and get_instance(hass) is recorder
                    and recorder.is_running is True and recorder.enabled is True and recorder.recording is True
                    and EVENT_STATE_CHANGED not in recorder.exclude_event_types
                    and recorder.async_get_queued_states(keys) is None
                    and (recorder.entity_filter is None or all(recorder.entity_filter(key) for key in keys))
                    and all(hass.states.get(key).attributes.get('device_class')=='motion' for key in keys))
        except Exception:
            return False

    @callback
    def cancel(*_):
        nonlocal closed
        if closed:return
        closed=True
        for remove in removers:
            with suppress(Exception):remove()
        removers.clear();journal.clear();initial.clear()

    @callback
    def capture(event):
        try:
            key=event.data['entity_id']
            new_state=event.data['new_state']
            before,after=valid_state(event.data['old_state'],key),valid_state(new_state,key)
            if (not current() or key not in keys or before is None or after is None
                    or len(journal)>=2048 or monotonic()>began+seconds):
                cancel();return
            if before!=after:
                at=new_state.last_updated
                if at.utcoffset() is None or not start<at<end:
                    cancel();return
                journal.append(ArrivalStateEdge(key,at,before,after))
        except Exception:cancel()

    if not current():return None
    try:
        # Recorder control changes and HA shutdown invalidate the witness.
        removers.append(hass.bus.async_listen(EVENT_CALL_SERVICE,cancel,
            event_filter=callback(lambda data:data.get('domain')=='recorder')))
        removers.append(hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,cancel))
        removers.append(async_call_later(hass,seconds+10,cancel))
        removers.append(async_track_state_change_event(hass,keys,capture))
        initial.update(snapshot())
        if None in initial.values() or not current():
            cancel();return None
    except Exception:
        cancel();return None

    async def finish():
        nonlocal consuming
        if consuming or closed:return None
        elapsed=monotonic()-began
        now=datetime.now(timezone.utc)
        if elapsed<seconds or now<end:return None
        consuming=True
        try:
            if elapsed>seconds+10 or abs((now-start).total_seconds()-elapsed)>.25 or not current():
                return None
            final=snapshot()
            if None in final.values():return None
            async with asyncio.timeout(8):
                if pending:=recorder.async_get_commit_future():
                    await asyncio.shield(pending)
                if not current():return None
                rows=await recorder.async_add_executor_job(history.get_significant_states,
                    hass,start,end,sorted(keys),None,True,False,False,False,False)
            if not current() or snapshot()!=final:return None
            return reconciled_motion_proposals(assignments,start,end,initial,final,journal,rows)
        except (TimeoutError,ValueError,TypeError,AttributeError,RuntimeError,KeyError):
            return None
        finally:
            cancel()
    return ReconciledArrivalSource(finish,cancel,start,end)

"""Scoped native event intake for explicitly enrolled future timer observation."""
from contextlib import suppress

from homeassistant.components.automation.const import EVENT_AUTOMATION_TRIGGERED
from homeassistant.const import EVENT_CALL_SERVICE, EVENT_HOMEASSISTANT_STOP
from homeassistant.core import EventOrigin, callback
from homeassistant.helpers.event import async_track_state_change_event, async_track_state_report_event

from .afterrun_call_scope import classify_timer_call
from .afterrun_enrollment import ObserverEnrollment

_TIMER_EVENTS=("timer.started","timer.restarted","timer.paused","timer.cancelled","timer.finished","timer.changed")


def _project_state(state):
    if state is None:
        return None
    attrs={key:state.attributes[key] for key in ("restored","assumed_state","finishes_at","unit_of_measurement")
           if key in state.attributes}
    return dict(entity_id=state.entity_id,state=state.state,attributes=attrs,last_updated=state.last_updated,
                context={"id":state.context.id})


def native_observer_source(hass,enrollment,*,expected_start_context):
    """Build future source adapters. No subscription or state read at construction."""
    if not isinstance(enrollment,ObserverEnrollment) or not callable(expected_start_context):
        raise ValueError("confirmed observer enrollment required")
    anchor,rule,_,helper,timer=enrollment.binding
    exact=frozenset((anchor,helper,timer,*(guard.entity for guard in enrollment.guards)))

    async def snapshot(watched):
        if watched!=exact:
            raise ValueError("observer scope changed")
        return {entity:_project_state(hass.states.get(entity)) for entity in exact}

    def subscribe(watched,dispatch):
        if watched!=exact or not callable(dispatch):
            raise ValueError("observer scope changed")
        removals=[]

        @callback
        def state_changed(event):
            data=event.data
            if data.get("entity_id") not in exact:
                return
            if event.origin is not EventOrigin.local:
                dispatch({"kind":"invalidate","reason":"remote_state"})
                return
            dispatch(dict(kind="state",entity_id=data["entity_id"],at=event.time_fired,
                          before=_project_state(data.get("old_state")),after=_project_state(data.get("new_state"))))

        @callback
        def state_reported(event):
            target=event.data.get("entity_id")
            if target not in exact:
                return
            if event.origin is not EventOrigin.local:
                dispatch({"kind":"invalidate","reason":"remote_state_report"})
                return
            dispatch(dict(kind="state_report",entity_id=target,at=event.time_fired,
                          after=_project_state(event.data.get("new_state"))))

        @callback
        def automation_target(data):
            return data.get("entity_id")==rule

        @callback
        def automation_event(event):
            if event.origin is not EventOrigin.local:
                dispatch({"kind":"invalidate","reason":"remote_automation"})
                return
            observed={key:getattr(event.context,key,None) for key in ("id","parent_id","user_id")}
            dispatch(dict(kind="automation_start",entity_id=rule,at=event.time_fired,context=observed,
                          data={"entity_id":rule,"item_id":event.data.get("item_id"),"run_id":event.data.get("run_id")}))

        @callback
        def timer_target(data):
            return data.get("entity_id")==timer

        @callback
        def timer_event(event):
            if event.origin is not EventOrigin.local:
                dispatch({"kind":"invalidate","reason":"remote_timer"})
                return
            document=dict(kind="timer_event",event_type=event.event_type,entity_id=timer,at=event.time_fired)
            if event.event_type=="timer.finished":
                document["finished_at"]=event.data.get("finished_at")
                document["context_id"]=event.context.id
                document["user_id"]=event.context.user_id
            dispatch(document)

        @callback
        def timer_domain(data):
            return data.get("domain")=="timer"

        @callback
        def timer_call(event):
            if event.origin is not EventOrigin.local:
                dispatch({"kind":"invalidate","reason":"remote_timer_call"})
                return
            context=event.context.id
            try:
                expected=expected_start_context()
            except Exception:
                expected=None
            effect=classify_timer_call(event.data,timer=timer,context_id=context,expected_start_context=expected)
            if effect=="different_timer":
                return
            if effect!="native_start":
                dispatch({"kind":"invalidate","reason":"unconfirmed_timer_call"})
                return
            dispatch(dict(kind="native_start",entity_id=timer,at=event.time_fired,context_id=context))

        @callback
        def core_stops(_event):
            dispatch({"kind":"invalidate","reason":"core_stop"})

        def detach():
            while removals:
                with suppress(Exception):
                    removals.pop()()

        try:
            removals.append(async_track_state_change_event(hass,tuple(sorted(exact)),state_changed))
            removals.append(async_track_state_report_event(hass,tuple(sorted(exact)),state_reported))
            for kind in _TIMER_EVENTS:
                removals.append(hass.bus.async_listen(kind,timer_event,event_filter=timer_target))
            removals.append(hass.bus.async_listen(EVENT_CALL_SERVICE,timer_call,event_filter=timer_domain))
            removals.append(hass.bus.async_listen(EVENT_AUTOMATION_TRIGGERED,automation_event,event_filter=automation_target))
            removals.append(hass.bus.async_listen(EVENT_HOMEASSISTANT_STOP,core_stops))
        except BaseException:
            detach()
            raise
        return detach
    return subscribe,snapshot

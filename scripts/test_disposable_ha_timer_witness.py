"""Pinned disposable Home Assistant Core timer fixture; never a household API."""
import asyncio
from datetime import datetime
from tempfile import TemporaryDirectory
from time import monotonic

from homeassistant import config_entries, loader
from homeassistant.setup import async_setup_component
from homeassistant.helpers import area_registry, category_registry, device_registry, entity_registry, floor_registry, label_registry, restore_state
from homeassistant.const import EVENT_CALL_SERVICE, EVENT_STATE_CHANGED
from homeassistant.core import Context, HomeAssistant, callback

from custom_components.pilotsuite_single_action.afterrun_call_scope import classify_timer_call
from custom_components.pilotsuite_single_action.afterrun_witness import TimerWitness
from custom_components.pilotsuite_single_action.afterrun_core_source import native_observer_source
from custom_components.pilotsuite_single_action.afterrun_enrollment import Guard, ObserverEnrollment

TIMER = "timer.pilotsuite_fixture"
FINISHED = "timer.finished"


async def main():
    with TemporaryDirectory(prefix="ps-disposable-timer-") as root:
        hass = HomeAssistant(root)
        loader.async_setup(hass)
        config = {"homeassistant": {
            "name": "Disposable timer fixture", "latitude": 0, "longitude": 0,
            "elevation": 0, "time_zone": "UTC", "unit_system": "metric",
        }, "timer": {"pilotsuite_fixture": {"duration": "00:00:30", "restore": False}}}
        hass.config_entries=config_entries.ConfigEntries(hass,config)
        await hass.config_entries.async_initialize()
        device_registry.async_setup(hass)
        for registry in (area_registry, category_registry, device_registry, entity_registry, floor_registry, label_registry, restore_state):
            await registry.async_load(hass,load_empty=True)
        assert await async_setup_component(hass,'timer',config)
        await hass.async_start()
        events, arrival_clocks, finish = [], {}, asyncio.Queue()
        binding=("binary_sensor.lab","automation.lab","ab"*32,"input_number.lab",TIMER)
        guards=tuple(Guard(role,"input_boolean.g"+str(index),"off") for index,role in
                     enumerate(("manual_override","productive_hold","forgetting_safeguard")))
        enrollment=ObserverEnrollment(binding,guards)
        watch=frozenset((binding[0],binding[3],TIMER,*(guard.entity for guard in guards)))
        observed,expected=[],[None]
        subscribe,snapshot=native_observer_source(hass,enrollment,expected_start_context=lambda:expected[0])
        detach=subscribe(watch,observed.append)
        assert (await snapshot(watch))[TIMER]["state"]=="idle"
        hass.states.async_set("binary_sensor.outside","on",{"fixture_private":"must not be forwarded"})
        await hass.async_block_till_done()
        assert observed==[]

        @callback
        def receive(event):
            data = event.data
            if event.event_type == EVENT_CALL_SERVICE:
                if data.get("domain") != "timer":
                    return
            elif data.get("entity_id") != TIMER:
                return
            events.append(event)
            arrival_clocks[id(event)]=monotonic()
            if event.event_type == FINISHED:
                finish.put_nowait(event)

        cleanups = [hass.bus.async_listen(kind, receive)
                    for kind in (EVENT_CALL_SERVICE, EVENT_STATE_CHANGED, "timer.started", FINISHED)]
        try:
            assert hass.states.get(TIMER).state == "idle"
            for manual in (True, False):
                events.clear()
                arrival_clocks.clear()
                source = Context()
                observed.clear()
                expected[0]=source.id
                await hass.services.async_call(
                    "timer", "start", {"duration": "00:00:30" if manual else "00:00:03"},
                    target={"entity_id": TIMER}, context=source, blocking=True,
                )
                active = hass.states.get(TIMER)
                assert active.state == "active"
                assert active.context.id == source.id
                deadline = datetime.fromisoformat(active.attributes["finishes_at"])
                if manual:
                    await hass.services.async_call("timer", "finish", {}, target={"entity_id": TIMER}, blocking=True)
                complete = await asyncio.wait_for(finish.get(), timeout=12)
                await hass.async_block_till_done()
                assert set(complete.data) == {"entity_id", "finished_at"}
                assert datetime.fromisoformat(complete.data["finished_at"]) == deadline
                assert hass.states.get(TIMER).state == "idle"
                start_calls = [e for e in events if e.event_type == EVENT_CALL_SERVICE and e.data["service"] == "start"]
                assert len(start_calls) == 1 and start_calls[0].context.id == source.id
                assert start_calls[0].data["service_data"]["entity_id"] == TIMER
                calls = [e for e in events if e.event_type == EVENT_CALL_SERVICE and e.data["service"] == "finish"]
                assert len(calls) == int(manual)
                classifications = [
                    classify_timer_call(event.data, timer=TIMER, context_id=event.context.id,
                                        expected_start_context=source.id)
                    for event in events if event.event_type == EVENT_CALL_SERVICE
                ]
                assert classifications == (["native_start", "invalidate"] if manual else ["native_start"])
                if manual:
                    assert calls[0].data["service_data"]["entity_id"] == TIMER
                    assert events.index(calls[0]) < events.index(complete)
                    assert complete.time_fired < deadline
                else:
                    assert complete.time_fired >= deadline
                idle = [e for e in events if e.event_type == EVENT_STATE_CHANGED
                        and e.data.get("new_state") and e.data["new_state"].state == "idle"]
                assert len(idle) == 1 and events.index(idle[0]) < events.index(complete)
                assert idle[0].data['new_state'].last_updated <= complete.time_fired
                assert sum(row["kind"]=="native_start" for row in observed)==1
                assert sum(row.get("event_type")==FINISHED for row in observed)==1
                assert sum(row["kind"]=="invalidate" for row in observed)==int(manual)
                assert all(row.get("entity_id") in watch for row in observed if "entity_id" in row)
                witness=TimerWitness(binding)
                starts_at=None
                # All subscriptions were attached before starting an inert fixture timer.
                # This is not a coverage claim about Recorder or a real household.
                for event in events:
                    if event.event_type not in (EVENT_CALL_SERVICE,"timer.started",FINISHED):
                        continue
                    assert witness.checkpoint(binding=binding,wall=event.time_fired.timestamp(),
                        monotonic=arrival_clocks[id(event)],continuous=True,guard_clear=True)
                    if event.event_type==EVENT_CALL_SERVICE:
                        witnessed=witness.observe_service(binding=binding,data=event.data,
                            time_fired=event.time_fired,context_id=event.context.id,
                            expected_start_context=source.id)
                        assert witnessed is (event.data["service"]=="start")
                    else:
                        started=event.event_type=="timer.started"
                        if started:
                            starts_at=event.time_fired.timestamp()
                        assert witness.accept(binding=binding,event_type=event.event_type,
                            data=dict(event.data),time_fired=event.time_fired,idle_before=started) is (started or not manual)
                assert witness.completion(binding=binding,started=starts_at,
                    expected_deadline=deadline.timestamp())==(None if manual else complete.time_fired.timestamp())
                print("manual" if manual else "natural", "same finish schema; distinct service history")
        finally:
            detach()
            detach()
            observed.clear()
            hass.states.async_set("binary_sensor.lab","on")
            await hass.async_block_till_done()
            assert observed==[]
            for stop in cleanups:
                stop()
            await hass.async_stop()


if __name__ == "__main__":
    asyncio.run(main())

"""One real Core Automation → timer → trace, with synthetic state only."""
import asyncio
from datetime import datetime, timezone
from tempfile import TemporaryDirectory
from pathlib import Path
from time import monotonic

from homeassistant import config_entries,loader
from homeassistant.components.automation.const import DATA_COMPONENT
from homeassistant.components.recorder import get_instance,history
from homeassistant.helpers.recorder import async_initialize_recorder
from homeassistant.components.trace.util import async_get_trace
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry,category_registry,condition,device_registry,entity_registry
from homeassistant.helpers import floor_registry,label_registry,restore_state,trigger
from homeassistant.setup import async_setup_component

from custom_components.pilotsuite_single_action.afterrun_core_source import native_observer_source
from custom_components.pilotsuite_single_action.afterrun_enrollment import Guard, ObserverEnrollment
from custom_components.pilotsuite_single_action.afterrun_observer_lifecycle import ObserverLifecycle
from custom_components.pilotsuite_single_action.afterrun_run_gate import NativeRunGate
from custom_components.pilotsuite_single_action.afterrun_departure_ledger import DepartureLedger

ANCHOR="binary_sensor.ps_gate_presence"
HELPER="input_number.ps_gate_amount"
TIMER="timer.ps_gate_timer"
RULE_KEY="ps_gate_automation"
RULE_ENTITY="automation.ps_gate_automation"


async def main():
    with TemporaryDirectory(prefix="ps-observer-gate-") as root:
        Path(root,".storage").mkdir()
        hass=HomeAssistant(root)
        loader.async_setup(hass)
        config={"homeassistant":{"name":"Disposable afterrun fixture","latitude":0,"longitude":0,
                                 "elevation":0,"time_zone":"UTC","unit_system":"metric"},
            "timer":{"ps_gate_timer":{"duration":"00:00:03","restore":False}},
            "automation":[{"id":RULE_KEY,"alias":RULE_KEY,
                "triggers":[{"trigger":"state","entity_id":ANCHOR,"from":"on","to":"off"}],
                "actions":[{"action":"timer.start","target":{"entity_id":TIMER},
                    "data":{"duration":"00:00:03"}}]}]}
        hass.config_entries=config_entries.ConfigEntries(hass,config)
        await hass.config_entries.async_initialize()
        device_registry.async_setup(hass)
        for registry in (area_registry,category_registry,device_registry,entity_registry,floor_registry,label_registry,restore_state):
            await registry.async_load(hass,load_empty=True)
        # Genuine disposable Recorder, no production history or credentials.
        hass.config.skip_pip=True;async_initialize_recorder(hass)
        assert await async_setup_component(hass,"recorder",{"recorder":{"commit_interval":0,"auto_purge":False,"auto_repack":False}})
        await condition.async_setup(hass)
        await trigger.async_setup(hass)
        assert await async_setup_component(hass,"timer",config)
        assert await async_setup_component(hass,"automation",config)
        hass.states.async_set(ANCHOR,"on")
        hass.states.async_set(HELPER,"5")
        guards=tuple(Guard(role,"input_boolean.ps_guard"+str(index),"off") for index,role in
            enumerate(("manual_override","productive_hold","forgetting_safeguard")))
        for guard in guards:
            hass.states.async_set(guard.entity,"off")
        await hass.async_start()
        recorder=get_instance(hass);await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
        lifecycle=ObserverLifecycle()
        try:
            native=hass.data[DATA_COMPONENT].get_entity(RULE_ENTITY)
            assert native is not None and native.unique_id==RULE_KEY
            from custom_components.pilotsuite_single_action.automation_yaml import revision
            binding=(ANCHOR,RULE_ENTITY,revision(native.raw_config),HELPER,TIMER)
            enrolled=ObserverEnrollment(binding,guards)
            proof={"binding":binding,"native_rule_id":RULE_KEY,"config":native.raw_config,"baseline":5}
            gate=NativeRunGate(enrolled,proof)
            subscribe,snapshot=native_observer_source(hass,enrolled,expected_start_context=gate.expected_start_context)
            observations=[]
            async def resolve_enrolled():return enrolled
            async def resolve_proof():return proof
            async def trace(key,run):return await async_get_trace(hass,key,run)
            def consume(event,boundary):
                outcome=gate.consume(event,boundary)
                observations.append((event["kind"],event.get("event_type"),outcome))
                return outcome
            boundary=await lifecycle.open(enrolled,explicit=True,subscribe=subscribe,resolve=resolve_enrolled,
                snapshot=snapshot,clock=lambda:(datetime.now(timezone.utc).timestamp(),monotonic()),consume=consume)
            assert boundary is not None
            hass.states.async_set(ANCHOR,"off")
            for _ in range(48):
                if gate.finished is not None or any(not item[2] for item in observations):
                    break
                await asyncio.sleep(.125)
            assert gate.finished is not None,observations
            assert await lifecycle.confirm(resolve_enrolled)
            result=await gate.exact_trace(is_current=lambda:lifecycle._boundary is boundary,
                                         resolve=resolve_proof,read_trace=trace)
            assert result is not None and result["item_id"]==RULE_KEY
            print("PASS Core scoped observation: exact automation, timer events, final trace; no recommendation or action")
            # A second finite observation with a real returning anchor before
            # natural completion exposes the existing gate's limitation. It
            # must not silently become a discarded return in a quality cohort.
            lifecycle.close()
            hass.states.async_set(ANCHOR,"on")
            await hass.async_block_till_done()
            gate=NativeRunGate(enrolled,proof)
            subscribe,snapshot=native_observer_source(hass,enrolled,expected_start_context=gate.expected_start_context)
            observations.clear()
            boundary=await lifecycle.open(enrolled,explicit=True,subscribe=subscribe,resolve=resolve_enrolled,
                snapshot=snapshot,clock=lambda:(datetime.now(timezone.utc).timestamp(),monotonic()),consume=consume)
            assert boundary is not None
            hass.states.async_set(ANCHOR,"off")
            for _ in range(40):
                if gate.deadline is not None or any(not item[2] for item in observations):break
                await asyncio.sleep(.025)
            assert gate.deadline is not None,observations
            hass.states.async_set(ANCHOR,"on")
            await hass.async_block_till_done()
            assert lifecycle._boundary is None and any(not item[2] for item in observations),observations
            assert await gate.exact_trace(is_current=lambda:lifecycle._boundary is boundary,
                                         resolve=resolve_proof,read_trace=trace) is None
            from custom_components.pilotsuite_single_action.afterrun_quality import QUALITY_EVIDENCE_READY
            assert QUALITY_EVIDENCE_READY is False
            print("PASS real early return is not admitted by one-run gate; cannot certify a complete quality cohort")
            # New independent finite ledger must retain both an early return
            # and a separate no-return-observed episode. The exact old witness
            # above is not altered or used as the cohort denominator.
            for _ in range(50):
                if hass.states.get(TIMER).state=="idle":break
                await asyncio.sleep(.1)
            assert hass.states.get(TIMER).state=="idle"
            await recorder.async_block_till_done()
            ledger=DepartureLedger(enrolled,proof,5,6)
            subscribe,snapshot=native_observer_source(hass,enrolled,expected_start_context=ledger.expected_start_context)
            initial=None;observations=[]
            async def capture_initial(watched):
                nonlocal initial
                initial=await snapshot(watched);return initial
            def ledger_consume(event,boundary):
                accepted=ledger.consume(event,boundary);observations.append((event["kind"],event.get("event_type"),accepted));return accepted
            boundary=await lifecycle.open(enrolled,explicit=True,subscribe=subscribe,resolve=resolve_enrolled,
                snapshot=capture_initial,clock=lambda:(datetime.now(timezone.utc).timestamp(),monotonic()),consume=ledger_consume)
            assert boundary and ledger.begin(boundary,initial)
            hass.states.async_set(ANCHOR,"off")
            for _ in range(40):
                if ledger.owned is not None or not ledger.valid:break
                await asyncio.sleep(.025)
            assert ledger.owned is not None,observations
            hass.states.async_set(ANCHOR,"on")
            for _ in range(50):
                if ledger.summary()["owned_finishes"]==1 or not ledger.valid:break
                await asyncio.sleep(.1)
            assert ledger.valid and ledger.summary()["returns"]==1 and ledger.summary()["owned_finishes"]==1,observations
            hass.states.async_set(ANCHOR,"off")
            for _ in range(50):
                if ledger.summary()["owned_finishes"]==2 or not ledger.valid:break
                await asyncio.sleep(.1)
            assert ledger.valid and ledger.summary()["departures"]==2 and ledger.summary()["owned_finishes"]==2,observations
            assert await lifecycle.confirm(resolve_enrolled)
            assert await ledger.verify_traces(is_current=lambda:lifecycle._boundary is boundary,resolve=resolve_proof,read_trace=trace)
            final=await snapshot(frozenset(ledger.allowed));end=datetime.now(timezone.utc)
            await recorder.async_block_till_done()
            rows=await recorder.async_add_executor_job(history.get_significant_states,hass,
                datetime.fromtimestamp(boundary.starts_wall,timezone.utc),end,sorted(ledger.allowed),None,True,False,False,False,False)
            from custom_components.pilotsuite_single_action.afterrun_departure_ledger import exact_recorder_contexts
            from homeassistant.helpers.recorder import session_scope
            def context_proof():
                with session_scope(hass=hass,read_only=True) as session:
                    return exact_recorder_contexts(session,boundary=boundary,end=end.timestamp(),initial=ledger.initial,edges=ledger.edges)
            contexts=await recorder.async_add_executor_job(context_proof)
            from dataclasses import replace
            original_edges=ledger.edges
            def mismatched_contexts():
                mismatched={key:list(points) for key,points in original_edges.items()}
                mismatched[ANCHOR][0]=replace(mismatched[ANCHOR][0],context="0"*26)
                with session_scope(hass=hass,read_only=True) as session:
                    return exact_recorder_contexts(session,boundary=boundary,end=end.timestamp(),initial=ledger.initial,edges=mismatched)
            assert await recorder.async_add_executor_job(mismatched_contexts) is None
            report=ledger.reconcile(boundary=boundary,end=end.timestamp(),final=final,rows=rows,
                current=await lifecycle.confirm(resolve_enrolled) and final==await snapshot(frozenset(ledger.allowed)),context_proof=contexts)
            assert report["recorder_reconciled"] and report["trace_verified"]==2 and report["departures"]==2 and report["returns"]==1 and report["quality_available"] is False,report
            print("PASS independent finite ledger accounts both departures, early return and owned natural timer traces; exact real Recorder agreement, no quality activation")
        finally:
            lifecycle.close()
            await hass.async_stop()


if __name__=="__main__":
    asyncio.run(main())

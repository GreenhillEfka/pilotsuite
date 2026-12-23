"""Wall-clock 5 minute baseline, +2 minute paired horizon, 120s margin.

Disposable genuine Core and Recorder only. This intentionally takes about
nine minutes and is opt-in off the ordinary short CI path; no fake clock.
One denominator case does not establish a quality cohort or production scope.
"""
import asyncio
from datetime import datetime, timezone
from tempfile import TemporaryDirectory
from pathlib import Path
from time import monotonic
import argparse

from homeassistant import config_entries,loader
from homeassistant.components.automation.const import DATA_COMPONENT,EVENT_AUTOMATION_TRIGGERED
from homeassistant.components.recorder import get_instance,history
from homeassistant.helpers.recorder import async_initialize_recorder
from homeassistant.components.trace.util import async_get_trace
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry,category_registry,condition,device_registry,entity_registry
from homeassistant.helpers import floor_registry,label_registry,restore_state,trigger
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.setup import async_setup_component

from custom_components.pilotsuite_single_action.afterrun_core_source import native_observer_source
from custom_components.pilotsuite_single_action.afterrun_enrollment import Guard, ObserverEnrollment
from custom_components.pilotsuite_single_action.afterrun_observer_lifecycle import ObserverLifecycle
from custom_components.pilotsuite_single_action.afterrun_departure_ledger import DepartureLedger

ANCHOR="binary_sensor.ps_gate_presence"
HELPER="input_number.ps_gate_amount"
TIMER="timer.ps_gate_timer"
RULE_KEY="ps_gate_automation"
RULE_ENTITY="automation.ps_gate_automation"
ACTION="input_boolean.ps_fixture_output"
ACTION_RULE="automation.ps_fixture_completion"


async def main(*,start_only=False,no_return=False):
    with TemporaryDirectory(prefix="ps-observer-gate-") as root:
        Path(root,".storage").mkdir()
        hass=HomeAssistant(root)
        loader.async_setup(hass)
        config={"homeassistant":{"name":"Disposable afterrun fixture","latitude":0,"longitude":0,
                                 "elevation":0,"time_zone":"UTC","unit_system":"metric"},
            "timer":{"ps_gate_timer":{"duration":"00:05:00","restore":False}},
            "input_boolean":{"ps_fixture_output":{"initial":True}},
            "automation":[{"id":RULE_KEY,"alias":RULE_KEY,
                "triggers":[{"trigger":"state","entity_id":ANCHOR,"from":"on","to":"off"}],
                "actions":[{"choose":[{"conditions":[{"condition":"template","value_template":"{{ true }}"}],
                    "sequence":[{"action":"timer.start","target":{"entity_id":TIMER},"data":{"duration":300}}]}]}]},
                {"id":"ps_fixture_completion","alias":"ps_fixture_completion",
                 "triggers":[{"trigger":"event","event_type":"timer.finished","event_data":{"entity_id":TIMER}}],
                 "actions":[{"action":"input_boolean.turn_off","target":{"entity_id":ACTION}}]}]}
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
        assert await async_setup_component(hass,"input_boolean",config)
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
            proof={"binding":binding,"native_rule_id":RULE_KEY,"config":native.raw_config,"baseline":5,"path":"action/0/choose/0/sequence/0"}
            ledger=DepartureLedger(enrolled,proof,5,7,window_seconds=545)
            subscribe,snapshot=native_observer_source(hass,enrolled,expected_start_context=ledger.expected_start_context)
            initial=None;observations=[];action_events=[];action_changes=[];finish_events=[];action_runs=[]
            async def capture_initial(watched):
                nonlocal initial
                initial=await snapshot(watched);return initial
            async def resolve_enrolled():return enrolled
            async def resolve_proof():return proof
            async def trace(key,run):return await async_get_trace(hass,key,run)
            def consume(event,boundary):
                accepted=ledger.consume(event,boundary);observations.append((event["kind"],event.get("event_type"),accepted));return accepted
            @callback
            def action_call(event):
                if event.data.get('domain')=='input_boolean' and ACTION in (event.data.get('service_data') or {}).get('entity_id',[]):
                    action_events.append(event)
            @callback
            def action_change(event):action_changes.append(event)
            @callback
            def finished(event):
                if event.data.get('entity_id')==TIMER:finish_events.append(event)
            @callback
            def action_run(event):
                if event.data.get('entity_id')==ACTION_RULE:action_runs.append(event)
            removes=[hass.bus.async_listen(EVENT_AUTOMATION_TRIGGERED,action_run),hass.bus.async_listen('call_service',action_call),async_track_state_change_event(hass,[ACTION],action_change),hass.bus.async_listen('timer.finished',finished)]
            try:
                assert hass.states.get(ACTION).state=='on'
                action_initial=hass.states.get(ACTION)
                await recorder.async_block_till_done()
                boundary=await lifecycle.open(enrolled,explicit=True,subscribe=subscribe,resolve=resolve_enrolled,
                    snapshot=capture_initial,clock=lambda:(datetime.now(timezone.utc).timestamp(),monotonic()),consume=consume)
                assert boundary and ledger.begin(boundary,initial)
                started=monotonic();reported_start=reported_finish=False;hass.states.async_set(ANCHOR,'off')
                while datetime.now(timezone.utc).timestamp()<ledger.planned_end:
                    await asyncio.sleep(.2 if monotonic()-started<3 else 1)
                    prior=lifecycle._last;wall=datetime.now(timezone.utc).timestamp();mono=monotonic()
                    if not lifecycle.heartbeat(binding=enrolled.binding,wall=wall,mono=mono):
                        print('FAIL genuine observer continuity', 'wall delta', wall-prior[0] if prior else None, 'monotonic delta', mono-prior[1] if prior else None,flush=True)
                        raise AssertionError(observations)
                    assert ledger.valid,observations
                    elapsed=monotonic()-started
                    if not reported_start and ledger.owned is not None:
                        reported_start=True
                        assert ledger.owned.run
                        raw_start=await trace('automation.'+RULE_KEY,ledger.owned.run.run_id)
                        from custom_components.pilotsuite_single_action.afterrun_evidence import exact_timer_start
                        actual=exact_timer_start(raw_start,timer=TIMER,baseline=5,expected_path=proof['path'])
                        assert actual and actual[1]==300 and ledger.owned.deadline-actual[0]>298,actual
                        print('START actual real-time 300s timer, full 545s declared window',flush=True)
                        if start_only:
                            print('PASS genuine 300-second start trace only; no completed timer or paired result',flush=True)
                            return
                    if elapsed>=310 and not reported_finish:
                        reported_finish=True
                        assert ledger.summary()['owned_finishes']==1,observations
                        assert hass.states.get(ACTION).state=='off',action_events
                        print('FINISH real timer + disposable completion action observed',flush=True)
                    # Observe a return strictly between 5-minute and 7-minute delays.
                    if not no_return and elapsed>=360 and hass.states.get(ANCHOR).state=='off':hass.states.async_set(ANCHOR,'on')
                assert await lifecycle.confirm(resolve_enrolled)
                assert await ledger.verify_traces(is_current=lambda:lifecycle._boundary is boundary,resolve=resolve_proof,read_trace=trace)
                final=await snapshot(frozenset(ledger.allowed));end=datetime.now(timezone.utc)
                await recorder.async_block_till_done()
                keys=sorted(ledger.allowed)
                rows=await recorder.async_add_executor_job(history.get_significant_states,hass,
                    datetime.fromtimestamp(boundary.starts_wall,timezone.utc),end,keys,None,True,False,False,False,False)
                from custom_components.pilotsuite_single_action.afterrun_departure_ledger import exact_recorder_contexts
                from homeassistant.helpers.recorder import session_scope
                def context_proof():
                    with session_scope(hass=hass,read_only=True) as session:
                        return exact_recorder_contexts(session,boundary=boundary,end=end.timestamp(),initial=ledger.initial,edges=ledger.edges)
                contexts=await recorder.async_add_executor_job(context_proof)
                report=ledger.reconcile(boundary=boundary,end=end.timestamp(),final=final,rows=rows,
                    current=await lifecycle.confirm(resolve_enrolled) and final==await snapshot(frozenset(ledger.allowed)),context_proof=contexts)
                assert report['recorder_reconciled'] and report['trace_verified']==1 and report['departures']==1 and report['returns']==int(not no_return) and not report['quality_available'],report
                from custom_components.pilotsuite_single_action.afterrun_paired_horizon import paired_horizon_accounting,paired_timing_inputs
                paired=paired_horizon_accounting(ledger);timings=paired_timing_inputs(ledger)
                assert paired['status']=='paired_horizons_complete_action_scope_unproven' and paired['resolved']==1 and paired['returns']==int(not no_return) and paired['no_observed_return_within_horizon']==int(no_return) and not paired['quality_available'],paired
                sample,=timings;assert sample.baseline_seconds==300 and sample.candidate_seconds==420 and sample.horizon_seconds==540 and (sample.return_gap is None if no_return else sample.return_gap is not None and 359<=sample.return_gap<=365),sample
                # Independent real disposable output action/event and observed effect.
                action,=action_events;change,=action_changes;finish,=finish_events
                changed=change.data['new_state'];old=change.data['old_state']
                assert (old.state,changed.state)==('on','off') and old==action_initial
                assert action.data['service']=='turn_off' and action.context.id==changed.context.id
                assert finish.time_fired<=action.time_fired<=change.time_fired
                # Independently exact completion automation and action trace.
                run,=action_runs;actual_rule=hass.data[DATA_COMPONENT].get_entity(ACTION_RULE)
                assert actual_rule is not None and run.data['item_id']==actual_rule.unique_id=='ps_fixture_completion'
                assert run.context.id==action.context.id and run.context.parent_id==finish.context.id
                raw=await async_get_trace(hass,'automation.ps_fixture_completion',run.data['run_id'])
                from custom_components.pilotsuite_single_action.afterrun_evidence import field,context
                assert raw['item_id']==actual_rule.unique_id and raw['config']==actual_rule.raw_config and context(raw)==run.context.id
                assert raw['state']=='stopped' and raw['script_execution']=='finished' and not raw.get('error')
                step,=raw['trace']['action/0'];params=field(field(step,'result'),'params')
                assert field(params,'domain')=='input_boolean' and field(params,'service')=='turn_off'
                assert field(params,'target') in ({'entity_id':ACTION},{'entity_id':[ACTION]})
                # No inference about arbitrary household action coverage is made.
                history_action=await recorder.async_add_executor_job(history.get_significant_states,hass,
                    datetime.fromtimestamp(boundary.starts_wall,timezone.utc),end,[ACTION],None,True,False,False,False,False)
                history_states=history_action[ACTION]
                assert [row.state for row in history_states]==['on','off'] and history_states[1].last_updated==changed.last_updated
                # Public Recorder history omits context. Independently compare
                # exactly the two disposable output rows and original contexts.
                from sqlalchemy import select
                from homeassistant.components.recorder.db_schema import SCHEMA_VERSION,States,StatesMeta
                from custom_components.pilotsuite_single_action.native_undo_recorder import _context_bin
                def exact_action_contexts():
                    assert SCHEMA_VERSION==53
                    with session_scope(hass=hass,read_only=True) as session:
                        records=session.execute(select(States.last_updated_ts,States.state,States.context_id_bin)
                            .join(StatesMeta,States.metadata_id==StatesMeta.metadata_id)
                            .where(StatesMeta.entity_id==ACTION,States.last_updated_ts>=action_initial.last_updated.timestamp()-.000001,
                                   States.last_updated_ts<=end.timestamp()).order_by(States.last_updated_ts).limit(3)).all()
                    return [(datetime.fromtimestamp(at,timezone.utc),value,ctx) for at,value,ctx in records]
                assert await recorder.async_add_executor_job(exact_action_contexts)==[(row.last_updated,row.state,_context_bin(row.context.id)) for row in (action_initial,changed)]
                assert hass.states.get(ACTION)==changed and monotonic()-started>=540
                outcome='no observed return within paired horizon' if no_return else f'one observed return at {sample.return_gap:.2f}s'
                print(f'PASS genuine wall-clock paired timing: elapsed {monotonic()-started:.1f}s, baseline 300s, hypothetical 420s, shared 540s; {outcome}; exact Recorder and independent fixture action effect; quality unavailable',flush=True)
            finally:
                for remove in removes:remove()
        finally:
            lifecycle.close()
            await hass.async_stop()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--start-only',action='store_true',help='genuine short start without any paired claim')
    parser.add_argument('--no-return',action='store_true',help='predeclared distinct full-window case without a return; not a quality cohort')
    args=parser.parse_args()
    asyncio.run(main(start_only=args.start_only,no_return=args.no_return))

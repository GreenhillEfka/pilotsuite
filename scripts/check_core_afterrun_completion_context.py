"""Actual short same-rule timer.finished completion context diagnostic.

The 3s fixture is only a Core event/trace shape probe, never a calibrated
5-minute case, full horizon, cohort or operational recommendation.
"""
import asyncio
from datetime import datetime,timezone
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

from homeassistant import config_entries,loader
from homeassistant.components.automation.const import DATA_COMPONENT,EVENT_AUTOMATION_TRIGGERED
from homeassistant.components.recorder import get_instance
from homeassistant.components.trace.util import async_get_trace
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry,category_registry,condition,device_registry,entity_registry
from homeassistant.helpers import floor_registry,label_registry,restore_state,trigger
from homeassistant.helpers.recorder import async_initialize_recorder
from homeassistant.setup import async_setup_component

from custom_components.pilotsuite_single_action.afterrun_core_source import native_observer_source
from custom_components.pilotsuite_single_action.afterrun_departure_ledger import DepartureLedger
from custom_components.pilotsuite_single_action.afterrun_enrollment import Guard, ObserverEnrollment
from custom_components.pilotsuite_single_action.afterrun_observer_lifecycle import ObserverLifecycle
from custom_components.pilotsuite_single_action.afterrun_evidence import field

ANCHOR='binary_sensor.ps_completion_presence'
HELPER='input_number.ps_completion_helper'
MOTION='binary_sensor.ps_completion_motion'
TIMER='timer.ps_completion_timer'
RULE_KEY='ps_completion_rule'
RULE='automation.'+RULE_KEY


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    with TemporaryDirectory(prefix='ps-completion-context-') as root:
        Path(root,'.storage').mkdir()
        hass=HomeAssistant(root);loader.async_setup(hass)
        start={'action':'timer.start','target':{'entity_id':TIMER},'data':{'duration':{'seconds':3}}}
        def when(key):return [{'condition':'trigger','id':key}]
        doc={'id':RULE_KEY,'alias':RULE_KEY,'mode':'restart',
            'triggers':[{'trigger':'state','entity_id':ANCHOR,'to':'off','id':'away'},
                        {'trigger':'state','entity_id':MOTION,'to':'on','id':'pulse'},
                        {'trigger':'event','event_type':'timer.finished','event_data':{'entity_id':TIMER},'id':'done'}],
            'actions':[{'choose':[{'conditions':when('away'),'sequence':[start]},
                                  {'conditions':when('done'),'sequence':[{'stop':'Fixture completed'}]}]},
                       {'if':when('pulse'),'then':[start]}]}
        config={'homeassistant':{'name':'Disposable completion context','latitude':0,'longitude':0,'elevation':0,
                                'time_zone':'UTC','unit_system':'metric'},
                'timer':{'ps_completion_timer':{'duration':'00:00:03','restore':False}},
                'automation':[doc]}
        hass.config_entries=config_entries.ConfigEntries(hass,config)
        await hass.config_entries.async_initialize()
        device_registry.async_setup(hass)
        for registry in (area_registry,category_registry,device_registry,entity_registry,floor_registry,label_registry,restore_state):
            await registry.async_load(hass,load_empty=True)
        hass.config.skip_pip=True;async_initialize_recorder(hass)
        assert await async_setup_component(hass,'recorder',{'recorder':{'commit_interval':0,'auto_purge':False,'auto_repack':False}})
        await condition.async_setup(hass);await trigger.async_setup(hass)
        assert await async_setup_component(hass,'timer',config)
        assert await async_setup_component(hass,'automation',config)
        hass.states.async_set(ANCHOR,'on');hass.states.async_set(HELPER,'5');hass.states.async_set(MOTION,'off')
        guards=tuple(Guard(role,'input_boolean.ps_completion_guard'+str(i),'off') for i,role in
            enumerate(('manual_override','productive_hold','forgetting_safeguard')))
        for guard in guards:hass.states.async_set(guard.entity,'off')
        await hass.async_start();recorder=get_instance(hass);await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
        lifecycle=ObserverLifecycle()
        try:
            native=hass.data[DATA_COMPONENT].get_entity(RULE)
            from custom_components.pilotsuite_single_action.automation_yaml import revision
            binding=(ANCHOR,RULE,revision(native.raw_config),HELPER,TIMER)
            enrolled=ObserverEnrollment(binding,guards)
            proof={'binding':binding,'native_rule_id':RULE_KEY,'config':native.raw_config,'baseline':5,'path':'action/0/choose/0/sequence/0'}
            ledger=DepartureLedger(enrolled,proof,5,6)
            subscribe,snapshot=native_observer_source(hass,enrolled,expected_start_context=ledger.expected_start_context)
            initial=None;events=[];runs=[];finishes=[]
            async def capture(watched):
                nonlocal initial
                initial=await snapshot(watched);return initial
            async def resolve():return enrolled
            def consume(event,boundary):
                outcome=ledger.consume(event,boundary);events.append((event['kind'],event.get('event_type'),outcome,ledger.reason))
                return outcome
            remove_run=hass.bus.async_listen(EVENT_AUTOMATION_TRIGGERED,lambda event:runs.append(event) if event.data.get('entity_id')==RULE else None)
            remove_finish=hass.bus.async_listen('timer.finished',lambda event:finishes.append(event) if event.data.get('entity_id')==TIMER else None)
            try:
                boundary=await lifecycle.open(enrolled,explicit=True,subscribe=subscribe,resolve=resolve,snapshot=capture,
                    clock=lambda:(datetime.now(timezone.utc).timestamp(),monotonic()),consume=consume)
                assert boundary and ledger.begin(boundary,initial)
                hass.states.async_set(ANCHOR,'off')
                departure_context=hass.states.get(ANCHOR).context.id
                for _ in range(60):
                    await asyncio.sleep(.1)
                    if len(runs)>=2 and len(finishes)>=1:break
                await hass.async_block_till_done();await recorder.async_block_till_done()
                assert len(runs)==2 and len(finishes)==1,(len(runs),len(finishes),events)
                first,done=runs;finish=finishes[0]
                assert first.context.parent_id==departure_context and done.context.parent_id==finish.context.id
                raw=await async_get_trace(hass,'automation.'+RULE_KEY,done.data['run_id'])
                assert raw and raw['item_id']==RULE_KEY and raw['config']==native.raw_config
                triggers=[(path,rows) for path,rows in raw['trace'].items() if path.startswith('trigger/')]
                [(_,trigger_rows)]=triggers
                [trigger_row]=trigger_rows
                trace_trigger=field(field(trigger_row,'changed_variables'),'trigger')
                event=field(trace_trigger,'event')
                print('ACTUAL completion trace',{'trigger_id':field(trace_trigger,'id'),'trigger_platform':field(trace_trigger,'platform'),
                    'event_type':field(event,'event_type'),'event_data':field(event,'data'),
                    'event_context_match':field(field(event,'context'),'id')==finish.context.id,
                    'script_execution':raw.get('script_execution'),'state':raw.get('state'),
                    'trace_paths':list(raw['trace'])},flush=True)
                assert field(trace_trigger,'id')=='done' and field(trace_trigger,'platform')=='event'
                assert field(event,'event_type')=='timer.finished' and field(field(event,'context'),'id')==finish.context.id
                assert field(field(event,'data'),'entity_id')==TIMER
                stop=raw['trace']['action/0/choose/1/sequence/0'][0]
                print('ACTUAL stop trace result',field(stop,'result'),flush=True)
                assert ledger.valid and ledger.cases[0].completion_run is not None,events
                async def exact_proof():return proof
                async def trace(key,run):return await async_get_trace(hass,key,run)
                assert await ledger.verify_traces(is_current=lambda:lifecycle._boundary is boundary,
                    resolve=exact_proof,read_trace=trace)
                case,=ledger.cases
                assert case.completion_trace_verified and case.trace_verified and not case.unresolved,events
                assert case.trace_seconds is None # 3s actual timer cannot qualify as a 5-minute run.
                print('PASS genuine exact same-rule timer.finished completion stop trace; no calibrated timer duration or full cohort/quality',flush=True)
                hass.states.async_set(MOTION,'on')
                for _ in range(30):
                    if not ledger.valid:break
                    await asyncio.sleep(.1)
                assert not ledger.valid and ledger.reason in ('unknown_automation_run','unconfirmed_completion_run','unconfirmed_writer_or_source'),events
                print('PASS genuine same-rule foreign pulse invalidates the observer; no broad automation ignore',flush=True)
            finally:remove_run();remove_finish()
        finally:lifecycle.close();await hass.async_stop()


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),60))

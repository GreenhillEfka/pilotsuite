"""Disposable stock Core/Recorder/frontend; deliberately no PilotSuite integration.

Credentials cross a private child pipe only. No external adapters or household.
"""
import asyncio
from datetime import UTC, datetime, timedelta
import json
import logging
import os
from pathlib import Path
from secrets import token_urlsafe
import socket
import sys
import tempfile

from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components import frontend
from homeassistant.components.network import network
from homeassistant.components.recorder import get_instance
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry, entity_registry, label_registry

PREFIX='PILOTSUITE_PROTOCOL:'
SLUG='0d79c5e8_pilotsuite'

def reply(data):
    print(PREFIX+json.dumps(data),flush=True)


def editor_seed_documents(config):
    """Only stock private fixture files, JSON values are valid YAML."""
    assert set(config)=={'homeassistant','http','api','websocket_api','config','frontend','recorder','history','light','scene','automation'}
    assert len(config['automation'])==len(config['scene'])==1
    assert config['automation'][0]['id']=='fixture_manual_route_existing' and config['scene'][0]['id']=='fixture_manual_route_arrival'
    docs={'automations.yaml':(json.dumps(config['automation'],ensure_ascii=True)+'\n').encode(),
          'scenes.yaml':(json.dumps(config['scene'],ensure_ascii=True)+'\n').encode()}
    lines=[f'{key}: {json.dumps(value,ensure_ascii=True)}\n' for key,value in config.items() if key not in ('automation','scene')]
    docs['configuration.yaml']=(''.join(lines)+'automation: !include automations.yaml\nscene: !include scenes.yaml\n').encode()
    return docs

def write_editor_seed(temp,config):
    from homeassistant.config import load_yaml_config_file
    import stat
    docs=editor_seed_documents(config)
    paths={name:Path(temp,name) for name in docs}
    assert Path(temp).is_dir() and not Path(temp).is_symlink() and all(not p.exists() and not p.is_symlink() for p in paths.values())
    for name,p in paths.items():
        with p.open('xb') as f:f.write(docs[name])
    def snapshot():
        result={}
        for name,p in paths.items():
            s=p.lstat()
            assert stat.S_ISREG(s.st_mode) and not p.is_symlink() and p.read_bytes()==docs[name]
            result[name]=(s.st_dev,s.st_ino,s.st_size)
        return result
    initial=snapshot()
    loaded=load_yaml_config_file(str(paths['configuration.yaml']))
    assert loaded==config and snapshot()==initial
    return loaded,lambda:snapshot()==initial


async def prepare_direct_afterrun(hass,temp,registry,area,tag,ancestor,anchor,row):
    """Real disposable Recorder series, THEN load a real closed stock rule."""
    from homeassistant.components.automation.const import DATA_COMPONENT, EVENT_AUTOMATION_TRIGGERED
    from homeassistant.components.automation.helpers import async_get_blueprints
    from homeassistant.components.automation.util import async_process_config
    from homeassistant.components.trace.util import async_list_traces
    from homeassistant.config import load_yaml_config_file

    motion=row('binary_sensor','afterrun_motion','Direct Fixture Afterrun Motion')
    helper='input_number.direct_afterrun_minutes'
    timer='timer.direct_afterrun'
    key='fixture_direct_afterrun'
    name='Direct fixture afterrun rule'
    assert motion=='binary_sensor.direct_fixture_afterrun_motion'
    assert anchor=='binary_sensor.direct_fixture_presence'
    # Core 2026.12.3 bootstraps the stock Automation component even without
    # an automation YAML section. Only the rule must be absent while seeding.
    assert 'automation' in hass.config.components and DATA_COMPONENT in hass.data
    component=hass.data[DATA_COMPONENT]
    def require_empty_automation():
        assert 'automation' in hass.config.components and hass.data[DATA_COMPONENT] is component
        assert not component.entities and not hass.states.async_entity_ids('automation')
        assert all(entry.domain!='automation' for entry in registry.entities.values())
    require_empty_automation()
    hass.states.async_set(motion,'off',{'device_class':'motion','friendly_name':'Direct Fixture Afterrun Motion'})
    # Independent negative series is present in Recorder, not a zone root.
    foreign=registry.async_get_or_create('binary_sensor','protocol_test','direct_afterrun_foreign',
        suggested_object_id='direct_afterrun_foreign').entity_id
    assert foreign=='binary_sensor.direct_afterrun_foreign'
    attrs={'device_class':'occupancy','friendly_name':'Direct Fixture Zone'}
    epoch=datetime(1970,1,1,tzinfo=UTC)
    async def record(entity,values,attributes,initial=False):
        result=[]
        for i,value in enumerate(values):
            if not (initial and i==0):
                hass.states.async_set(entity,value,attributes)
            await hass.async_block_till_done()
            await get_instance(hass).async_block_till_done()
            state=hass.states.get(entity)
            assert state.state==value and state.last_changed==state.last_updated
            raw=state.last_updated_timestamp
            assert type(raw) is float and 0<raw<=(2**53-1)/1000000
            assert state.last_changed_timestamp==raw and datetime.fromtimestamp(raw,UTC)==state.last_changed
            at=(state.last_changed-epoch)//timedelta(microseconds=1)
            assert not result or (at>result[-1]['at_us'] and raw>result[-1]['recorder_seconds'])
            result.append({'state':value,'at_us':at,'recorder_seconds':raw})
            # Natural clock, not a backdated or edited Recorder fixture.
            await asyncio.sleep(.025)
        return result
    events=await record(anchor,('on','off','on'),attrs,initial=True)
    foreign_events=await record(foreign,('on','off','on'),{'device_class':'occupancy','friendly_name':'Unassigned Fixture Presence'})
    assert all(0<rows[2]['at_us']-rows[1]['at_us']<300*1000000 for rows in (events,foreign_events))
    require_empty_automation()
    recipe={'id':key,'alias':name,'mode':'restart',
        'variables':{'base':"{{ states('"+helper+"') | int }}",
                     'seconds':"{{ base * 60 + (30 if is_state('"+motion+"', 'on') else 0) }}"},
        'triggers':[{'trigger':'state','entity_id':anchor,'to':'off','id':'away'},
                    {'trigger':'state','entity_id':motion,'to':'on','id':'pulse'},
                    {'trigger':'event','event_type':'timer.finished','event_data':{'entity_id':timer},'id':'done'}],
        'actions':[{'choose':[{'conditions':[{'condition':'trigger','id':'away'}],
                    'sequence':[{'action':'timer.start','target':{'entity_id':timer},'data':{'duration':{'seconds':'{{ seconds }}'}}}]},
                    {'conditions':[{'condition':'trigger','id':'done'}],'sequence':[{'stop':'done'}]}]},
                   {'if':[{'condition':'trigger','id':'pulse'}],
                    'then':[{'action':'timer.start','target':{'entity_id':timer},'data':{'duration':{'seconds':'{{ seconds }}'}}}]}]}
    # Supported stock loader of an actual isolated YAML document. Bootstrap
    # did not enable the rule; the short seed interval cannot execute it.
    config_path=Path(temp,'configuration.yaml')
    raw=(json.dumps({'automation':[recipe]},ensure_ascii=True)+'\n').encode()
    def load():
        with config_path.open('xb') as f:f.write(raw)
        loaded=load_yaml_config_file(str(config_path))
        assert loaded=={'automation':[recipe]} and config_path.read_bytes()==raw
        return loaded
    await asyncio.to_thread(load)
    # Observe before setup: no trigger, timer or service follows the history
    # stimulus. No mutation after the rule has been enabled.
    triggers=[];calls=[];timer_events=[]
    hass.bus.async_listen(EVENT_AUTOMATION_TRIGGERED,triggers.append)
    hass.bus.async_listen('call_service',calls.append)
    for event in ('timer.started','timer.finished','timer.restarted','timer.cancelled'):
        hass.bus.async_listen(event,timer_events.append)
    # The stock reload handler uses these exact native methods. A repeated
    # async_setup_component would merely return True for an already set up
    # component and load nothing. Do not call a service or synthesize a trace.
    require_empty_automation()
    await async_get_blueprints(hass).async_reset_cache()
    processed=await component.async_prepare_reload(skip_reset=True)
    require_empty_automation()
    await async_process_config(hass,processed,component)
    await hass.async_block_till_done()
    rule=registry.async_get_entity_id('automation','automation',key)
    assert rule=='automation.direct_fixture_afterrun_rule'
    actual=component.get_entity(rule)
    assert actual and actual.raw_config==recipe
    assert list(component.entities)==[actual] and hass.data[DATA_COMPONENT] is component
    for entity in (helper,timer,rule):
        registry.async_update_entity(entity,area_id=area.id,labels={tag})
    await hass.async_block_till_done()
    await get_instance(hass).async_block_till_done()
    entities=(anchor,helper,timer,motion,rule,foreign)
    entries={entity:registry.async_get(entity) for entity in entities}
    states={entity:hass.states.get(entity) for entity in entities}
    assert [states[entity].state for entity in entities]==['on','10.0','idle','off','on','on']
    assert [entries[entity].platform for entity in entities]==['protocol_test','input_number','timer','protocol_test','automation','protocol_test']
    assert actual.registry_entry is entries[rule]
    assert len({entry.id for entry in entries.values()})==len(entries)
    a=states[helper].attributes
    assert [a.get(field) for field in ('min','max','step','unit_of_measurement')]==[5,30,5,'min']
    assert states[rule].attributes['id']==key and states[rule].attributes['current']==0 and states[rule].attributes['last_triggered'] is None
    assert actual.raw_config==recipe and not calls and not triggers and not timer_events
    trace_key='automation.'+key
    assert not await async_list_traces(hass,'automation',trace_key)
    expected={anchor:{tag,ancestor},foreign:set()}
    for entity,entry in entries.items():
        assert entry.area_id==(None if entity==foreign else area.id) and entry.labels==expected.get(entity,{tag})
        assert entry.hidden_by is entry.disabled_by is entry.device_id is entry.entity_category is None
        assert len(entry.id)==32 and all(ch in '0123456789abcdef' for ch in entry.id)
    def registry_row(entity):
        entry=entries[entity]
        return {'entity':entity,'registry':entry.id,'platform':entry.platform,'uid':entry.unique_id,
            'area':entry.area_id,'labels':sorted(entry.labels)}
    basis={entry.entity_id:entry for entry in registry.entities.values()}
    async def audit():
        assert await asyncio.to_thread(config_path.read_bytes)==raw
        assert actual.raw_config==recipe and not await async_list_traces(hass,'automation',trace_key)
        assert not calls and not triggers and not timer_events
        assert all(registry.async_get(entity) is saved and hass.states.get(entity) is states[entity] for entity,saved in entries.items())
        assert set(basis)=={entry.entity_id for entry in registry.entities.values()}
        assert all(registry.async_get(entity) is saved for entity,saved in basis.items())
        return {'afterrun_unchanged':True,'trace_count':0,'automation_events':0,'timer_events':0}
    return {'rows':[registry_row(entity) for entity in entities],'events':events,'foreign_events':foreign_events},audit


async def prepare_effect(hass,domain,registry,area,tag,motion,timer,rule,output,config):
    """One synthetic sensor edge, real stock single-mode rule, timer and inert output."""
    from homeassistant.components.automation.const import EVENT_AUTOMATION_TRIGGERED
    from homeassistant.components.light import DATA_COMPONENT, ColorMode, LightEntity
    from homeassistant.components.switch import DATA_COMPONENT as SWITCH_COMPONENT, SwitchEntity
    from homeassistant.components.timer.const import DATA_TIMER
    from homeassistant.components.timer.entity import Timer
    from homeassistant.components.trace.util import async_get_trace, async_list_traces
    from homeassistant.core import Context, callback

    state=hass.states.get
    calls=[];starts=[];ends=[];runs=[];transitions=[];attempts=[]
    trigger=None;lost=None;accepted=None
    class Target(LightEntity if domain=='light' else SwitchEntity):
        _attr_name='Direct Effect Output'
        _attr_unique_id='direct_effect_output'
        _attr_should_poll=False
        _attr_is_on=False
        if domain=='light':
            _attr_supported_color_modes={ColorMode.ONOFF}
            _attr_color_mode=ColorMode.ONOFF
        async def async_turn_on(self,**kwargs):
            attempts.append('on')
            assert not kwargs and attempts==['on'] and trigger and not self._attr_is_on
            assert self._context.parent_id==trigger.id and self._context.user_id is None
            self._attr_is_on=True
            self.async_write_ha_state()
        async def async_turn_off(self,**kwargs):
            attempts.append('off')
            raise AssertionError('No reverse action')
    target=Target()
    await hass.data[DATA_COMPONENT if domain=='light' else SWITCH_COMPONENT].async_add_entities([target])
    assert target.entity_id==output and registry.async_get_entity_id('automation','automation','direct_effect')==rule
    for key in (rule,timer,output):
        registry.async_update_entity(key,area_id=area.id,labels={tag})
    attrs={'device_class':'motion','friendly_name':'Direct Effect Motion'}
    hass.states.async_set(motion,'off',attrs)
    await hass.async_block_till_done()
    entries={key:registry.async_get(key) for key in (motion,rule,timer,output)}
    loaded=hass.data[DATA_TIMER].component.get_entity(timer)
    def verify_registry():
        assert type(loaded) is Timer and loaded.hass is hass and loaded.registry_entry is entries[timer]
        assert target.registry_entry is entries[output] and len({e.id for e in entries.values()})==4
        for key,e in entries.items():
            assert e is registry.async_get(key) and e.area_id==area.id and e.labels=={tag}
            assert e.hidden_by is e.disabled_by is e.entity_category is None and e.unique_id
    verify_registry()
    initial={key:state(key) for key in entries}
    assert [s.state for s in initial.values()]==['off','on','idle','off']
    assert initial[rule].attributes['current']==0 and not initial[rule].attributes.get('last_triggered')
    assert not await async_list_traces(hass,'automation',rule)
    @callback
    def observe(e):
        key=e.data.get('entity_id')
        if e.event_type=='call_service':calls.append(e)
        elif e.event_type==EVENT_AUTOMATION_TRIGGERED:runs.append(e)
        elif e.event_type=='state_changed' and key in entries:transitions.append(e)
        elif e.event_type=='timer.started':starts.append(e)
        elif e.event_type=='timer.finished':ends.append(e)
    for event in ('call_service',EVENT_AUTOMATION_TRIGGERED,'state_changed','timer.started','timer.finished'):
        hass.bus.async_listen(event,observe)
    def events(key):
        return [e for e in transitions if e.data['entity_id']==key]
    def check_calls():
        assert len(runs)==len(starts)==1 and runs[0].data['entity_id']==rule and starts[0].data['entity_id']==timer
        assert len(calls)==2 and attempts==['on']
        for e,(kind,op,key) in zip(calls,[('timer','start',timer),(domain,'turn_on',output)],strict=True):
            assert e.data['domain']==kind and e.data['service']==op
            assert e.data['service_data'] in ({'entity_id':key},{'entity_id':[key]})
        for e in [*calls,*runs]:
            assert e.context.id==accepted['context'] and e.context.parent_id==trigger.id and e.context.user_id is None
    async def operation(cmd):
        nonlocal trigger,lost,accepted
        verify_registry()
        if cmd=={'operation':'effect-trigger'}:
            assert trigger is None and not any((calls,runs,starts,ends,transitions,attempts))
            assert all(state(k) is v for k,v in initial.items())
            trigger=Context()
            hass.states.async_set(motion,'on',attrs,context=trigger)
            await hass.async_block_till_done()
            [event]=runs
            trace=await async_get_trace(hass,rule,event.data['run_id'])
            assert trace['item_id']=='direct_effect' and trace['run_id']==event.data['run_id'] and trace['config']==config
            assert trace['state']=='stopped' and trace['script_execution']=='finished' and trace['last_step']=='action/1'
            assert set(trace['trace'])=={'trigger/0','action/0','action/1'}
            ctx=trace['context']
            assert ctx.parent_id==trigger.id and ctx.id!=trigger.id and ctx.user_id is None
            assert state(rule).attributes['current']==0 and state(rule).attributes['last_triggered']
            assert state(motion).context.id==trigger.id and len(events(motion))==1
            for key in (timer,output):
                [change]=events(key)
                assert change.data['old_state'] is initial[key] and change.data['new_state'] is state(key)
                assert change.context.id==ctx.id and state(key).last_changed>initial[key].last_changed
            assert all(state(k).context.id==ctx.id and state(k).context.parent_id==trigger.id and
                       state(k).context.user_id is None for k in (rule,timer,output))
            assert state(timer).state=='active' and state(output).state=='on' and not ends
            assert state(timer).attributes['last_transition']=='started'
            assert state(timer).last_changed<=state(output).last_changed
            accepted={'run':trace['run_id'],'context':ctx.id,'parent':trigger.id,'end':state(timer).attributes['finishes_at']}
            check_calls()
            return accepted
        assert cmd=={'operation':'effect-context'} and domain=='light' and accepted and not lost
        before=state(output)
        assert state(timer).state=='active' and before.state=='on' and before.context.id==accepted['context']
        # A new report on the same inert entity, no second service and no UI State override.
        lost=Context()
        target.async_set_context(lost)
        target._attr_extra_state_attributes={'fixture_revision':2}
        target.async_write_ha_state()
        await hass.async_block_till_done()
        assert state(output).state=='on' and state(output).last_changed==before.last_changed
        assert state(output).context.id==lost.id!=accepted['context'] and len(events(output))==2
        assert events(output)[1].data['old_state'] is before and events(output)[1].data['new_state'] is state(output)
        assert state(output).last_updated>before.last_updated and state(timer).context.id==accepted['context']
        return {'changed':lost.id}
    async def audit():
        verify_registry();check_calls()
        [run]=await async_list_traces(hass,'automation',rule)
        assert run['run_id']==accepted['run'] and state(rule).context.id==accepted['context']
        assert len(events(motion))==1 and state(motion).context.id==trigger.id and state(output).state=='on'
        if domain=='light':
            assert lost and state(output).context.id==lost.id and len(events(output))==2 and not ends
            assert len(events(timer))==1 and state(timer).state=='active' and state(timer).context.id==accepted['context']
        else:
            assert lost is None and len(events(output))==1 and state(output).context.id==accepted['context']
            [end]=ends
            assert end.data['entity_id']==timer and state(timer).state=='idle' and len(events(timer))==2
            assert set(end.data)=={'entity_id','finished_at'} and events(timer)[1].data['new_state'] is state(timer)
            assert events(timer)[1].data['old_state'] is events(timer)[0].data['new_state']
            assert state(timer).last_updated<=end.time_fired
            assert datetime.fromisoformat(end.data['finished_at'])==datetime.fromisoformat(accepted['end'])<=end.time_fired
        return {'effect':accepted,'withdrawn':'context' if lost else 'timer.finished'}
    return {key:{'registry':e.id,'uid':e.unique_id,'platform':e.platform} for key,e in entries.items()},operation,audit



async def prepare_direct_fan(hass,registry,area,tag,owner):
    """One registered inert stock FanEntity; private availability stimulus only."""
    from homeassistant.components.fan import DATA_COMPONENT, FanEntity, FanEntityFeature
    from homeassistant.core import Context, callback

    calls=[];transitions=[];invocations=[];phase=0
    unavailable_state=restored_state=None
    class InertFan(FanEntity):
        _attr_name='Direct Fixture Fan'
        _attr_unique_id='direct_fixture_fan'
        _attr_should_poll=False
        _attr_supported_features=FanEntityFeature.SET_SPEED
        _attr_speed_count=5
        _fixture_available=True
        _fixture_percentage=40
        @property
        def available(self):
            return self._fixture_available
        @property
        def percentage(self):
            return self._fixture_percentage
        async def async_set_percentage(self,percentage):
            invocations.append(percentage)
            assert phase==3 and invocations==[100] and len(calls)==1
            assert self.available and self.percentage==40 and hass.states.get(key) is restored_state
            event=calls[0]
            assert event.data=={'domain':'fan','service':'set_percentage','service_data':{'entity_id':key,'percentage':100}}
            assert event.context.user_id==owner.id and event.context.parent_id is None and self._context is event.context
            self._fixture_percentage=100
            self.async_write_ha_state()
        async def async_turn_on(self,*args,**kwargs):
            raise AssertionError('No unrequested fan power service')
        async def async_turn_off(self,**kwargs):
            raise AssertionError('No unrequested fan power service')

    fan=InertFan()
    await hass.data[DATA_COMPONENT].async_add_entities([fan])
    key=fan.entity_id
    assert key=='fan.direct_fixture_fan' and registry.async_get(key) is fan.registry_entry
    registry.async_update_entity(key,area_id=area.id,labels={tag},name=fan.name)
    await hass.async_block_till_done()
    entry=registry.async_get(key)
    assert entry is fan.registry_entry and entry.unique_id==fan.unique_id and entry.area_id==area.id and entry.labels=={tag}
    assert entry.hidden_by is entry.disabled_by is entry.entity_category is None and entry.supported_features==1
    assert entry.platform and len(entry.id)==32 and all(ch in '0123456789abcdef' for ch in entry.id)
    initial=hass.states.get(key)
    def verify_state(sample,state,percentage):
        assert sample.entity_id==key and sample.state==state and sample.attributes['supported_features']==1
        assert 'restored' not in sample.attributes and 'assumed_state' not in sample.attributes
        if percentage is None:
            assert 'percentage' not in sample.attributes and 'percentage_step' not in sample.attributes
        else:
            assert sample.attributes['percentage']==percentage and sample.attributes['percentage_step']==20
        assert registry.async_get(key) is entry and fan.registry_entry is entry
    verify_state(initial,'on',40)
    @callback
    def record_service(event):
        calls.append(event)
    @callback
    def record_state(event):
        if event.data['entity_id']==key:
            transitions.append(event)
    hass.bus.async_listen('call_service',record_service)
    hass.bus.async_listen('state_changed',record_state)
    def verify_stimulus(event,old,new,context):
        assert event.data['entity_id']==key and event.data['old_state'] is old and event.data['new_state'] is new
        assert new.context.id==event.context.id==context.id and context.user_id is None and context.parent_id is None
        assert new is not old and new.context.id!=old.context.id and not calls and not invocations
    async def stimulus(request):
        nonlocal phase,unavailable_state,restored_state
        assert not calls and not invocations and registry.async_get(key) is entry
        if phase==0 and request=={'operation':'fan-unavailable'}:
            assert not transitions and hass.states.get(key) is initial
            context=Context()
            fan._fixture_available=False
            fan.async_set_context(context)
            fan.async_write_ha_state()
            await hass.async_block_till_done()
            unavailable_state=hass.states.get(key)
            verify_state(unavailable_state,'unavailable',None)
            assert len(transitions)==1
            verify_stimulus(transitions[0],initial,unavailable_state,context)
            phase=1
            return {'phase':'unavailable','context':context.id,'state':'unavailable'}
        if phase==1 and request=={'operation':'fan-restore'}:
            assert len(transitions)==1 and hass.states.get(key) is unavailable_state
            context=Context()
            fan._fixture_available=True
            fan.async_set_context(context)
            fan.async_write_ha_state()
            await hass.async_block_till_done()
            restored_state=hass.states.get(key)
            verify_state(restored_state,'on',40)
            assert len(transitions)==2
            verify_stimulus(transitions[1],unavailable_state,restored_state,context)
            phase=2
            return {'phase':'restored','context':context.id,'state':'on','percentage':40}
        if phase==2 and request=={'operation':'fan-stale-check'}:
            await hass.async_block_till_done()
            assert len(transitions)==2 and not calls and not invocations and hass.states.get(key) is restored_state
            verify_state(restored_state,'on',40)
            phase=3
            return {'phase':'stale-denied','context':restored_state.context.id,'state':'on','percentage':40}
        raise ValueError('Unsupported fan fixture operation')
    async def audit():
        await hass.async_block_till_done()
        assert phase==3 and invocations==[100] and len(calls)==1 and len(transitions)==3
        live=hass.states.get(key);verify_state(live,'on',100)
        event=transitions[2]
        assert event.data['old_state'] is restored_state and event.data['new_state'] is live
        assert live.context.id!=restored_state.context.id
        for context in (calls[0].context,event.context,live.context):
            assert context.id==live.context.id and context.user_id==owner.id and context.parent_id is None
        return {'fan_context':live.context.id,'fan_actor':live.context.user_id,'fan_state':'on',
                'fan_percentage':100,'fan_availability_transitions':2,'fan_registry_unchanged':True}
    return {'entity':key,'name':fan.name,'registry':entry.id,'uid':entry.unique_id,'platform':entry.platform,'area':area.id,
            'tag':tag,'state':'on','percentage':40,'step':20,'features':1},stimulus,audit

async def prepare_direct_climate(hass,registry,area,tag,owner):
    """One registered inert stock ClimateEntity; exact setpoint step only."""
    from homeassistant.components.climate import DATA_COMPONENT, ClimateEntity, ClimateEntityFeature, HVACAction, HVACMode
    from homeassistant.const import UnitOfTemperature
    from homeassistant.core import callback

    calls,transitions,invocations=[],[],[]
    class InertClimate(ClimateEntity):
        _attr_name='Direct Fixture Thermostat'
        _attr_unique_id='direct_fixture_thermostat'
        _attr_should_poll=False
        _attr_supported_features=ClimateEntityFeature.TARGET_TEMPERATURE
        _attr_hvac_mode=HVACMode.HEAT
        _attr_hvac_modes=[HVACMode.HEAT]
        _attr_hvac_action=HVACAction.HEATING
        # Native temperature attributes on the exact Core 2026.12.3 API.
        _attr_native_temperature_unit=UnitOfTemperature.CELSIUS
        _attr_native_current_temperature=19.5
        _attr_min_temp=10.0
        _attr_max_temp=30.0
        _attr_target_temperature_step=0.5
        _fixture_target=21.0
        @property
        def native_target_temperature(self):
            return self._fixture_target
        async def async_set_temperature(self,**kwargs):
            invocations.append(kwargs)
            # The pinned stock Climate service forwards the validated
            # one-item entity target in kwargs; the bus event below retains
            # the original scalar wire entity_id. Both must identify only key.
            assert invocations==[{'entity_id':[key],'temperature':21.5}] and len(calls)==1
            assert self.available and self.native_target_temperature==21 and hass.states.get(key) is initial
            event=calls[0]
            assert event.data=={'domain':'climate','service':'set_temperature','service_data':{'entity_id':key,'temperature':21.5}}
            assert event.context.user_id==owner.id and event.context.parent_id is None and self._context is event.context
            self._fixture_target=21.5
            self.async_write_ha_state()
        async def async_set_hvac_mode(self,*args,**kwargs):
            raise AssertionError('No unrequested thermostat mode service')
        async def async_turn_on(self,*args,**kwargs):
            raise AssertionError('No unrequested thermostat power service')
        async def async_turn_off(self,*args,**kwargs):
            raise AssertionError('No unrequested thermostat power service')

    thermostat=InertClimate()
    await hass.data[DATA_COMPONENT].async_add_entities([thermostat])
    key=thermostat.entity_id
    assert key=='climate.direct_fixture_thermostat' and registry.async_get(key) is thermostat.registry_entry
    registry.async_update_entity(key,area_id=area.id,labels={tag},name=thermostat.name)
    await hass.async_block_till_done()
    entry=registry.async_get(key)
    assert entry is thermostat.registry_entry and entry.unique_id==thermostat.unique_id and entry.area_id==area.id and entry.labels=={tag}
    assert entry.hidden_by is entry.disabled_by is entry.entity_category is None and entry.supported_features==1
    assert entry.platform=='climate' and len(entry.id)==32 and all(ch in '0123456789abcdef' for ch in entry.id)
    initial=hass.states.get(key)
    def verify_state(sample,target):
        attrs=sample.attributes
        assert sample.entity_id==key and sample.state=='heat' and attrs['supported_features']==1
        assert attrs['temperature']==target and attrs['current_temperature']==19.5 and attrs['target_temp_step']==0.5
        assert attrs['temperature_unit']=='°C' and attrs['min_temp']==10 and attrs['max_temp']==30 and attrs['hvac_action']=='heating'
        assert 'restored' not in attrs and 'assumed_state' not in attrs
        assert registry.async_get(key) is entry and thermostat.registry_entry is entry
    verify_state(initial,21)
    @callback
    def record_service(event):
        calls.append(event)
    @callback
    def record_state(event):
        if event.data['entity_id']==key:
            transitions.append(event)
    hass.bus.async_listen('call_service',record_service)
    hass.bus.async_listen('state_changed',record_state)
    async def audit():
        await hass.async_block_till_done()
        assert invocations==[{'entity_id':[key],'temperature':21.5}] and len(calls)==len(transitions)==1
        live=hass.states.get(key);verify_state(live,21.5)
        event=transitions[0]
        assert event.data['old_state'] is initial and event.data['new_state'] is live
        assert live.context.id!=initial.context.id and live.last_updated>initial.last_updated and live.last_changed==initial.last_changed
        assert live.attributes==dict(initial.attributes,temperature=21.5)
        for context in (calls[0].context,event.context,live.context):
            assert context.id==live.context.id and context.user_id==owner.id and context.parent_id is None
        return {'climate_context':live.context.id,'climate_actor':live.context.user_id,'climate_state':'heat',
                'climate_target':21.5,'climate_actual':19.5,'climate_registry_unchanged':True}
    return {'entity':key,'name':thermostat.name,'registry':entry.id,'uid':entry.unique_id,'platform':entry.platform,'area':area.id,
            'tag':tag,'state':'heat','target':21,'actual':19.5,'step':0.5,'min':10,'max':30,'unit':'°C','features':1,'initial_context':initial.context.id},audit


async def prepare_house_shared_switches(hass,registry,area,tag,b_area,b_tag):
    """Three genuine stock SwitchEntity reports. No service is permitted."""
    from homeassistant.components.switch import DATA_COMPONENT as SWITCH_COMPONENT, SwitchEntity

    attempts=[]
    class HouseSwitch(SwitchEntity):
        _attr_should_poll=False
        _attr_is_on=False
        _fixture_available=True
        @property
        def available(self):
            return self._fixture_available
        async def async_turn_on(self,**kwargs):
            attempts.append((self.entity_id,'on'))
            raise AssertionError('No House fixture service')
        async def async_turn_off(self,**kwargs):
            attempts.append((self.entity_id,'off'))
            raise AssertionError('No House fixture service')
    class SharedSwitch(HouseSwitch):
        _attr_name='Direct House Shared Switch'
        _attr_unique_id='direct_house_shared_switch'
        _attr_is_on=True
    class UnknownSwitch(HouseSwitch):
        _attr_name='Direct House Unknown Switch'
        _attr_unique_id='direct_house_unknown_switch'
        _fixture_available=False
    class HiddenSwitch(HouseSwitch):
        _attr_name='Direct House Hidden Switch'
        _attr_unique_id='direct_house_hidden_switch'
    shared,unknown,hidden=SharedSwitch(),UnknownSwitch(),HiddenSwitch()
    await hass.data[SWITCH_COMPONENT].async_add_entities([shared,unknown,hidden])
    assignments=((shared,area,{tag,b_tag},None,'on'),
                 (unknown,b_area,{b_tag},None,'unavailable'),
                 (hidden,area,{tag,b_tag},entity_registry.RegistryEntryHider.USER,'off'))
    for entity,place,tags,hider,value in assignments:
        assert entity.entity_id=='switch.'+entity.unique_id
        row=registry.async_get(entity.entity_id)
        assert row is entity.registry_entry and row.unique_id==entity.unique_id and row.platform=='switch'
        registry.async_update_entity(entity.entity_id,area_id=place.id,labels=tags,hidden_by=hider)
    await hass.async_block_till_done()
    for entity,place,tags,hider,value in assignments:
        row=registry.async_get(entity.entity_id);state=hass.states.get(entity.entity_id)
        assert row is entity.registry_entry and row.area_id==place.id and row.labels==tags
        assert row.hidden_by is hider and row.disabled_by is row.device_id is None
        assert row.platform=='switch' and state is not None and state.state==value
        assert not state.attributes.get('restored') and not state.attributes.get('assumed_state')
    assert not attempts
    return (shared,unknown,hidden),attempts


async def prepare_direct_vacuum(hass,registry,area,tag,owner):
    # Diagnostic only: a closed setup phase, never exception contents or a
    # fixture credential, id, service argument or state. The original error
    # and failing exit remain unchanged in the private raw receipt.
    phase='enum-import'
    def mark(value):
        nonlocal phase
        phase=value
    try:
        return await _prepare_direct_vacuum(hass,registry,area,tag,owner,mark)
    except Exception:
        print('Direct vacuum Core fixture failed at '+phase,file=sys.stderr,flush=True)
        raise


async def _prepare_direct_vacuum(hass,registry,area,tag,owner,mark):
    """Real stock StateVacuumEntity pair; the devices are deliberately inert.

    Core owns all vacuum service registration and dispatch. Only the exact
    selected fixture's Start can report a changed State, never a physical
    run, peer, Pause/return/other action or native integration.
    """
    mark('enum-import')
    from homeassistant.components.vacuum import DATA_COMPONENT, StateVacuumEntity, VacuumActivity, VacuumEntityFeature
    from homeassistant.core import callback
    mark('enum-mask')
    features=VacuumEntityFeature.STATE|VacuumEntityFeature.START|VacuumEntityFeature.PAUSE|VacuumEntityFeature.RETURN_HOME
    mask=int(features);assert mask==8192|4096|4|16
    key='vacuum.direct_fixture_vacuum';peer='vacuum.direct_fixture_vacuum_peer'
    uid='direct_fixture_vacuum';peer_uid='direct_fixture_vacuum_peer';platform='vacuum'
    events=[];changes=[];invoked=[];forbidden=[]
    initial=foreign_state=entry=foreign=None
    class InertVacuum(StateVacuumEntity):
        _attr_should_poll=False
        _attr_activity=VacuumActivity.DOCKED
        _attr_supported_features=features
        def __init__(self,name,unique_id,battery,selected):
            self._attr_name=name
            self._attr_unique_id=unique_id
            # A reported legacy battery attribute, not a guessed sensor or
            # core feature flag. The real Entity writes it with its State.
            self._attr_extra_state_attributes={'battery_level':battery}
            self.selected=selected
        async def async_start(self):
            if not self.selected:
                forbidden.append('peer-start');raise AssertionError('No unrequested vacuum action')
            assert self.entity_id==key and not invoked and not forbidden and len(events)==1 and not changes
            event=events[0]
            # Exact stock dispatch from one admitted owner and single entity.
            # A broad target or extra value cannot mutate the fixture State.
            assert event.data=={'domain':'vacuum','service':'start','service_data':{'entity_id':key}}
            assert self._context is event.context and self._context.user_id==owner.id and self._context.parent_id is None
            assert registry.async_get(key) is entry and registry.async_get(peer) is foreign
            assert self.registry_entry is entry and hass.states.get(key) is initial and hass.states.get(peer) is foreign_state
            assert self.activity==VacuumActivity.DOCKED
            invoked.append(self._context.id)
            self._attr_activity=VacuumActivity.CLEANING
            self.async_write_ha_state()
        async def async_pause(self):
            forbidden.append('pause');raise AssertionError('No unrequested vacuum action')
        async def async_return_to_base(self,**kwargs):
            forbidden.append('return');raise AssertionError('No unrequested vacuum action')
        async def async_stop(self,**kwargs):
            forbidden.append('stop');raise AssertionError('No unrequested vacuum action')
    mark('service-availability')
    # The stock Core component owns these service handlers. Never overwrite
    # them with fixture registrations, even if they already existed.
    assert 'vacuum' in hass.config.components and DATA_COMPONENT in hass.data
    component=hass.data[DATA_COMPONENT]
    assert all(hass.services.has_service('vacuum',service) for service in ('start','pause','return_to_base'))
    mark('registry-create')
    own=InertVacuum('Direct Fixture Vacuum',uid,73,True)
    other=InertVacuum('Direct Fixture Vacuum Peer',peer_uid,61,False)
    await component.async_add_entities([own,other])
    assert own.entity_id==key and other.entity_id==peer and component.get_entity(key) is own and component.get_entity(peer) is other
    mark('registry-area-label')
    registry.async_update_entity(key,area_id=area.id,labels={tag},name='Direct Fixture Vacuum')
    registry.async_update_entity(peer,name='Direct Fixture Vacuum Peer')
    await hass.async_block_till_done()
    entry=registry.async_get(key);foreign=registry.async_get(peer)
    assert entry is own.registry_entry and foreign is other.registry_entry and entry.id!=foreign.id
    assert entry.platform==foreign.platform==platform and entry.unique_id==uid and foreign.unique_id==peer_uid
    assert entry.labels=={tag} and entry.area_id==area.id and foreign.labels==set() and foreign.area_id is None
    assert entry.hidden_by is entry.disabled_by is foreign.hidden_by is foreign.disabled_by is None
    mark('state-seed')
    assert own.activity==other.activity==VacuumActivity.DOCKED and int(own.supported_features)==int(other.supported_features)==mask
    await hass.async_block_till_done()
    mark('state-receipt')
    initial=hass.states.get(key);foreign_state=hass.states.get(peer)
    assert initial.state==foreign_state.state=='docked' and initial.attributes['supported_features']==foreign_state.attributes['supported_features']==mask
    assert initial.attributes['battery_level']==73 and foreign_state.attributes['battery_level']==61
    mark('observer-registration')
    @callback
    def service_seen(event):events.append(event)
    @callback
    def change_seen(event):
        if event.data['entity_id'] in (key,peer):changes.append(event)
    hass.bus.async_listen('call_service',service_seen);hass.bus.async_listen('state_changed',change_seen)
    async def audit():
        await hass.async_block_till_done()
        assert len(invoked)==len(events)==len(changes)==1 and not forbidden
        live=hass.states.get(key);change=changes[0]
        assert own.activity==VacuumActivity.CLEANING and other.activity==VacuumActivity.DOCKED
        assert live.state=='cleaning' and live.attributes['supported_features']==mask and live.attributes['battery_level']==73
        assert change.data['entity_id']==key and change.data['old_state'] is initial and change.data['new_state'] is live
        assert live.last_changed>initial.last_changed and live.context.id!=initial.context.id and invoked==[live.context.id]
        for context in (events[0].context,change.context,live.context):
            assert context.id==live.context.id and context.user_id==owner.id and context.parent_id is None
        assert hass.states.get(peer) is foreign_state and registry.async_get(key) is entry and registry.async_get(peer) is foreign
        assert component.get_entity(key) is own and component.get_entity(peer) is other
        assert all(hass.services.has_service('vacuum',service) for service in ('start','pause','return_to_base'))
        return {'vacuum_context':live.context.id,'vacuum_actor':live.context.user_id,'vacuum_state':live.state,
                'vacuum_battery':73,'vacuum_registry_unchanged':True,'vacuum_peer_unchanged':True}
    mark('receipt-seal')
    return {'entity':key,'name':'Direct Fixture Vacuum','registry':entry.id,'uid':uid,'platform':platform,
            'area':area.id,'tag':tag,'state':'docked','battery':73,'features':mask,'peer':peer,
            'peer_registry':foreign.id,'peer_uid':peer_uid},audit


async def prepare_direct_media(hass,registry,area,tag,owner,mode):
    """Stock media_player dispatch to two inert entities. Platform names are
    registry evidence for the UI, never loaded integrations or transports."""
    from homeassistant.components.media_player import (
        DATA_COMPONENT, MediaPlayerDeviceClass, MediaPlayerEntity, MediaPlayerEntityFeature as F, MediaPlayerState as S,
    )
    from homeassistant.core import callback
    from homeassistant.helpers.entity_platform import EntityPlatform
    assert mode in ('pause','play') and 'media_player' in hass.config.components
    platform,start,end,opposite=('sonos',S.PLAYING,S.PAUSED,F.PLAY) if mode=='pause' else ('androidtv',S.PAUSED,S.PLAYING,F.PAUSE)
    service='media_'+mode
    assert hass.services.has_service('media_player',service)
    assert not {'sonos','androidtv','androidtv_remote'} & hass.config.components
    events=[];changes=[];calls=[]
    class InertPlayer(MediaPlayerEntity):
        _attr_should_poll=False
        _attr_state=start
        def __init__(self,name,features):
            self._attr_name=name
            self._attr_unique_id=name.lower().replace(' ','_')
            self._attr_supported_features=features
            if platform=='sonos':self._attr_group_members=['media_player.'+self.unique_id]
            else:self._attr_device_class=MediaPlayerDeviceClass.TV
        async def async_media_pause(self):self.command('media_pause')
        async def async_media_play(self):self.command('media_play')
        def command(self,verb):
            calls.append((self,verb))
            assert calls==[(own,service)] and len(events)==1 and not changes
            assert events[0].data=={'domain':'media_player','service':service,'service_data':{'entity_id':key}}
            ctx=events[0].context
            assert self._context is ctx and ctx.user_id==owner.id and ctx.parent_id is None
            assert all(registry.async_get(k) is entries[k] and hass.states.get(k) is initial[k] for k in entries)
            self._attr_state=end
            self.async_write_ha_state()
    own=InertPlayer('Direct Fixture Media',F.PAUSE|F.PLAY)
    other=InertPlayer('Direct Quiet Player',opposite)
    # Component service resolution uses Core's shared domain_entities. No
    # service override, integration setup, polling, real device or ADB.
    inert=EntityPlatform(hass=hass,logger=logging.getLogger(__name__),domain='media_player',
        platform_name=platform,platform=None,scan_interval=timedelta(seconds=60),entity_namespace=None)
    await inert.async_add_entities([own,other])
    key,peer=own.entity_id,other.entity_id
    assert (key,peer)==('media_player.direct_fixture_media','media_player.direct_quiet_player')
    for player in (own,other):
        assert hass.data[DATA_COMPONENT].get_entity(player.entity_id) is player
        registry.async_update_entity(player.entity_id,area_id=area.id,labels={tag},name=player.name)
    await hass.async_block_till_done()
    entries={k:registry.async_get(k) for k in (key,peer)}
    initial={k:hass.states.get(k) for k in entries}
    for player in (own,other):
        k=player.entity_id;e=entries[k];s=initial[k]
        assert e is player.registry_entry and e.platform==platform and e.unique_id==player.unique_id
        assert e.labels=={tag} and e.area_id==area.id and e.hidden_by is e.disabled_by is None
        assert s.state==start and s.attributes['supported_features']==player.supported_features
        if platform=='sonos':assert list(s.attributes['group_members'])==[k]
        else:assert s.attributes['device_class']=='tv' and 'group_members' not in s.attributes
    @callback
    def observe(event):
        if event.event_type=='call_service':events.append(event)
        elif event.data['entity_id'] in entries:changes.append(event)
    hass.bus.async_listen('call_service',observe);hass.bus.async_listen('state_changed',observe)
    async def audit():
        await hass.async_block_till_done()
        assert calls==[(own,service)] and len(events)==len(changes)==1
        live=hass.states.get(key);change=changes[0];ctx=events[0].context
        assert live.state==end and live.attributes['supported_features']==own.supported_features
        assert change.data['entity_id']==key and change.data['old_state'] is initial[key] and change.data['new_state'] is live
        assert change.context.id==live.context.id==ctx.id and live.context.user_id==owner.id and live.context.parent_id is None
        assert all(registry.async_get(k) is e for k,e in entries.items()) and hass.states.get(peer) is initial[peer]
        assert not {'sonos','androidtv','androidtv_remote'} & hass.config.components
        return {'media_context':ctx.id,'media_actor':ctx.user_id,'media_state':live.state,'media_registry_unchanged':True,'media_peer_unchanged':True}
    return {'entity':key,'name':own.name,'registry':entries[key].id,'uid':own.unique_id,'platform':platform,
        'state':start,'after':end,'service':service,'features':int(own.supported_features),'tag':tag,
        'peer':peer,'peer_registry':entries[peer].id,'peer_uid':other.unique_id,'peer_features':int(opposite)},audit


# Only the explicit disposable direct Styx mode. All four sensor States
# exist before observers and the first browser reply; no runtime stimulus.
async def prepare_direct_styx_humidity(hass,registry,area,tag,row):
    specs=(('styx_humidity','Direct Fixture Humidity','humidity','%','42.5',True),
           ('styx_moisture','Direct Fixture Moisture','moisture','%','91',True),
           ('styx_absolute_humidity','Direct Fixture Absolute Humidity','absolute_humidity','g/m³','22',True),
           ('styx_foreign_humidity','Direct Fixture Foreign Humidity','humidity','%','73.1',False))
    entries={};states={};receipts=[]
    for suffix,name,kind,unit,value,selected in specs:
        uid='direct_fixture_'+suffix
        if selected:key=row('sensor',suffix,name)
        else:
            key=registry.async_get_or_create('sensor','protocol_test',uid,suggested_object_id=uid).entity_id
            registry.async_update_entity(key,name=name)
        assert key=='sensor.'+uid
        hass.states.async_set(key,value,{'device_class':kind,'unit_of_measurement':unit,'friendly_name':name})
    await hass.async_block_till_done()
    await get_instance(hass).async_block_till_done()
    for suffix,name,kind,unit,value,selected in specs:
        uid='direct_fixture_'+suffix;key='sensor.'+uid
        e=registry.async_get(key);state=hass.states.get(key)
        assert e and state and e.entity_id==key and e.platform=='protocol_test' and e.unique_id==uid
        assert e.id and len(e.id)==32 and all(ch in '0123456789abcdef' for ch in e.id)
        assert e.area_id==(area.id if selected else None) and e.labels==({tag} if selected else set())
        assert e.hidden_by is e.disabled_by is None and e.name==name
        assert state.entity_id==key and state.state==value and state.attributes=={'device_class':kind,'unit_of_measurement':unit,'friendly_name':name}
        entries[key]=e;states[key]=state
        receipts.append({'entity_id':key,'registry_id':e.id,'unique_id':uid,'platform':e.platform,'area_id':e.area_id,
            'labels':sorted(e.labels),'hidden_by':None,'disabled_by':None,'name':name,'state':value,'device_class':kind,'unit_of_measurement':unit})
    assert len({e.id for e in entries.values()})==len(entries)==len(states)==4
    return {'rows':receipts},entries,states


def direct_styx_humidity_unchanged(hass,registry,entries,states):
    return len(entries)==len(states)==4 and entries.keys()==states.keys() and all(
        registry.async_get(key) is entry and hass.states.get(key) is states[key] for key,entry in entries.items())


# Only the explicit House overview mode. This is a genuine ignored stock
# Registry entry/device relationship, not an installed vendor integration,
# simulated compact frontend mapping or new native PilotSuite dependency.
async def prepare_house_mixed_order(hass,registry,area,tag,row,light,temperature,mode,config_entries,device_registry):
    from types import MappingProxyType
    assert mode in ('complete','partial')
    entry=config_entries.ConfigEntry(data={'kind':'direct-house-order-fixture'},domain='protocol_test',
        source=config_entries.SOURCE_IGNORE,version=1,minor_version=1,options={},subentries_data=None,
        discovery_keys=MappingProxyType({}),title='Direct House order fixture',unique_id='direct-house-order-fixture')
    await hass.config_entries.async_add(entry)
    assert hass.config_entries.async_get_entry(entry.entry_id) is entry and entry.source==config_entries.SOURCE_IGNORE
    assert entry.state is config_entries.ConfigEntryState.NOT_LOADED and 'protocol_test' not in hass.config.components
    devices=device_registry.async_get(hass);identifier=('protocol_test','direct-house-order-fixture')
    device=devices.async_get_or_create(config_entry_id=entry.entry_id,identifiers={identifier},name='A Messgerät')
    device=devices.async_update_device(device.id,area_id=area.id)
    assert devices.async_get(device.id) is device and device.area_id==area.id and device.name=='A Messgerät'
    assert device.name_by_user is None and device.disabled_by is device.entry_type is None
    # Core 2026.12.3 ordinary devices have one owning entry. The deprecated
    # multi-entry property raises for a fixture caller outside an integration.
    assert device.identifiers=={identifier} and device.config_entry_id==entry.entry_id
    assert device.config_subentry_id is None and device.is_composite_device is False
    specs=(('sensor','order_battery','A Akku','100',{'device_class':'battery','unit_of_measurement':'%'},True),
           ('sensor','order_temperature','Y Temperatur','21',{'device_class':'temperature','unit_of_measurement':'°C'},True),
           ('media_player','order_media','Z Musik','paused',{},False),
           ('climate','order_climate','Z Thermostat','heat',{'current_temperature':19,'temperature':20,'temperature_unit':'°C'},False),
           ('camera','order_camera','B Kamera','idle',{},False))
    for domain,suffix,name,value,attrs,grouped in specs:
        uid='direct_fixture_'+suffix
        if grouped:
            item=registry.async_get_or_create(domain,'protocol_test',uid,suggested_object_id=uid,original_name=name,device_id=device.id,config_entry=entry)
            registry.async_update_entity(item.entity_id,area_id=area.id,labels={tag},name=name);key=item.entity_id
        else:key=row(domain,suffix,name)
        assert key==domain+'.'+uid
        hass.states.async_set(key,value,dict(attrs,friendly_name=name))
    await hass.async_block_till_done()
    await get_instance(hass).async_block_till_done()
    entries={};states={};receipts=[]
    all_specs=(('light','light','Direct Fixture Light','off',{},False),('sensor','temperature','Direct Fixture Temperature','18.75',{'device_class':'temperature','unit_of_measurement':'°C'},False),*specs)
    assert (light,temperature)==('light.direct_fixture_light','sensor.direct_fixture_temperature')
    for domain,suffix,name,value,attrs,grouped in all_specs:
        uid='direct_fixture_'+suffix;key=domain+'.'+uid;e=registry.async_get(key);state=hass.states.get(key)
        assert e and state and e.entity_id==key and e.platform==('light' if key==light else 'protocol_test') and e.unique_id==uid
        assert e.id and len(e.id)==32 and all(ch in '0123456789abcdef' for ch in e.id)
        assert e.area_id==area.id and e.labels=={tag} and e.hidden_by is e.disabled_by is None and e.name==name
        assert e.device_id==(device.id if grouped else None) and e.config_entry_id==(entry.entry_id if grouped else None)
        assert state.entity_id==key and state.state==value and state.attributes.get('friendly_name')==name
        assert state.attributes.get('device_class')==attrs.get('device_class') and state.attributes.get('unit_of_measurement')==attrs.get('unit_of_measurement')
        assert all(state.attributes.get(k)==v for k,v in attrs.items())
        entries[key]=e;states[key]=state
        receipts.append({'entity_id':key,'registry_id':e.id,'unique_id':uid,'platform':e.platform,'area_id':e.area_id,'labels':sorted(e.labels),
            'device_id':e.device_id,'config_entry_id':e.config_entry_id,'name':name,'state':value,'device_class':attrs.get('device_class'),'unit_of_measurement':attrs.get('unit_of_measurement')})
    assert len({e.id for e in entries.values()})==len(entries)==len(states)==7
    proof={'mode':mode,'area':area.id,'tag':tag,'device':{'id':device.id,'name':device.name,'area_id':device.area_id,
        'config_entry_id':entry.entry_id,'identifier':list(identifier)},'members':receipts}
    def unchanged():
        return (hass.config_entries.async_get_entry(entry.entry_id) is entry and entry.source==config_entries.SOURCE_IGNORE and
            entry.state is config_entries.ConfigEntryState.NOT_LOADED and 'protocol_test' not in hass.config.components and
            devices.async_get(device.id) is device and len(entries)==len(states)==7 and entries.keys()==states.keys() and
            all(registry.async_get(key) is e and hass.states.get(key) is states[key] for key,e in entries.items()))
    return proof,entries,unchanged


# Same closed failure-only setup phase diagnostic as the vacuum fixture,
# restricted to one exact future representative. Never emit raw exceptions,
# credentials, identifiers, service arguments or States.
HUE_CORE_SETUP_PHASES=('core-fixture-start', 'hue-package-qualification', 'scene-config-seed', 'core-bootstrap', 'core-auth-setup', 'core-start', 'zone-registry-seed', 'hue-prepare-imports', 'hue-controller-create', 'hue-resource-init', 'hue-entry-build', 'hue-entry-load', 'hue-leaf-registry', 'hue-device-registry', 'hue-membership-seed', 'ordinary-entity-seed', 'rule-scene-registry', 'recorder-state-seed', 'rule-scene-receipt', 'hue-audit-arm', 'initial-receipt', 'core-setup-cleanup')


class HueSetupWitness:
    def __init__(self):
        self.phase='core-fixture-start';self.active=True;self.emitted=False

    def mark(self,value):
        if self.active and not self.emitted:
            assert value in HUE_CORE_SETUP_PHASES
            self.phase=value

    def failed(self):
        if not self.active or self.emitted or self.phase not in HUE_CORE_SETUP_PHASES:return
        self.emitted=True
        try:print('Direct Hue Core fixture failed at '+self.phase,file=sys.stderr,flush=True)
        except (OSError,ValueError):pass # diagnostic output must not mask original failure

    def cleanup_failed(self):
        self.mark('core-setup-cleanup');self.failed()

    def complete(self):
        self.active=False


def hue_setup_witness(args,env):
    if args==['--main-app','--scene-hue-activate'] and env.get('PROBE_WIDTH')=='320' and env.get('PILOTSUITE_QA_FAILURE_RECEIPT')=='1':
        return HueSetupWitness()
    return None


async def main(hue_setup=None):
    hue_mark=hue_setup.mark if hue_setup is not None else lambda value:None
    logging.basicConfig(level=logging.WARNING,stream=sys.stderr)
    with tempfile.TemporaryDirectory(prefix='ps-direct-stock-core-') as temp:
        async def no_external_adapters():return []
        network.async_load_adapters=no_external_adapters
        hass=HomeAssistant(temp);loader.async_setup(hass)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        config={'homeassistant':{'name':'Disposable stock direct App','latitude':0,'longitude':0,'elevation':0,'time_zone':'UTC','unit_system':'metric'},
                'http':{'server_host':'127.0.0.1','server_port':port},'api':{},'websocket_api':{},'config':{},
                'frontend':{},'recorder':{'commit_interval':0},'history':{}}
        role_revoke=sys.argv[1:]==['--main-app','--direct-role-revocation']
        if '--direct-role-revocation' in sys.argv and not role_revoke:raise ValueError('Invalid isolated role fixture mode')
        one_light=sys.argv[1:]==['--main-app','--light-on']
        daily_fan=sys.argv[1:]==['--main-app','--daily-fan']
        daily_climate=sys.argv[1:]==['--main-app','--daily-climate']
        if '--daily-climate' in sys.argv and not daily_climate:raise ValueError('Invalid daily climate fixture mode')
        daily_media=next((v for v in ('pause','play') if sys.argv[1:]==['--main-app','--daily-media-'+v]),None)
        if any(v.startswith('--daily-media') for v in sys.argv[1:]) and not daily_media:raise ValueError('Invalid daily media fixture mode')
        daily_vacuum=sys.argv[1:]==['--main-app','--daily-vacuum']
        direct_styx=sys.argv[1:]==['--main-app','--direct-styx-menu']
        if any(arg.startswith('--direct-styx-menu') for arg in sys.argv[1:]) and not direct_styx:raise ValueError('Invalid selected Styx fixture mode')
        house_shared=sys.argv[1:]==['--main-app','--house-shared-switches']
        if '--house-shared-switches' in sys.argv and not house_shared:raise ValueError('Invalid shared House fixture mode')
        if '--daily-fan' in sys.argv and not daily_fan:raise ValueError('Invalid daily fan fixture mode')
        if '--daily-vacuum' in sys.argv and not daily_vacuum:raise ValueError('Invalid daily vacuum fixture mode')
        house_overview=next((mode for mode in ('complete','partial') if sys.argv[1:]==['--main-app','--brain-'+mode,'--house-overview']),None)
        if any(arg.startswith('--house-overview') for arg in sys.argv[1:]) and house_overview is None:raise ValueError('Invalid House overview fixture mode')
        brain_mode=house_overview or next((mode for mode in ('complete','partial') if sys.argv[1:]==['--main-app','--brain-'+mode]),None)
        editor_modes=('--rule-original','--scene-original','--rule-original-editor','--scene-original-editor')
        editor_mode=next((mode for mode in editor_modes if sys.argv[1:]==['--main-app',mode]),None)
        if any(mode in sys.argv for mode in editor_modes) and editor_mode is None:raise ValueError('Invalid Original editor fixture mode')
        label_modes=('--zone-label-original','--zone-label-save')
        label_mode=next((mode for mode in label_modes if sys.argv[1:]==['--main-app',mode]),None)
        if any(mode in sys.argv for mode in label_modes) and label_mode is None:raise ValueError('Invalid zone label fixture mode')
        label_save=label_mode=='--zone-label-save'
        zone_condition=sys.argv[1:]==['--main-app','--zone-b-condition-original']
        if '--zone-b-condition-original' in sys.argv and not zone_condition:raise ValueError('Invalid Zone B condition fixture mode')
        zone_journey=sys.argv[1:]==['--main-app','--zone-b-journey'] or zone_condition
        afterrun=sys.argv[1:]==['--main-app','--direct-afterrun-compare']
        if '--direct-afterrun-compare' in sys.argv and not afterrun:raise ValueError('Invalid Afterrun fixture mode')
        observation_modes=('--zone-observation','--zone-observation-no-profile','--zone-observation-stale')
        observation_mode=next((mode for mode in observation_modes if sys.argv[1:]==['--main-app',mode]),None)
        if any(arg.startswith('--zone-observation') for arg in sys.argv[1:]) and observation_mode is None:raise ValueError('Invalid selected observation fixture mode')
        if '--zone-b-journey' in sys.argv and not zone_journey:raise ValueError('Invalid Zone B journey fixture mode')
        device_hue=sys.argv[1:]==['--main-app','--hue-original-device']
        if any(arg.startswith('--hue-original-device') for arg in sys.argv[1:]) and not device_hue:raise ValueError('Invalid isolated Hue Original device mode')
        hue_check_modes=('--scene-hue-aftercheck','--scene-hue-aftercheck-stale','--scene-hue-aftercheck-malformed','--scene-hue-aftercheck-revoked')
        hue_check=next((mode for mode in hue_check_modes if sys.argv[1:]==['--main-app',mode]),None)
        hue_revoke=hue_check=='--scene-hue-aftercheck-revoked'
        scene_hue=sys.argv[1:]==['--main-app','--scene-hue-activate'] or hue_check is not None
        if any(arg.startswith('--scene-hue-') for arg in sys.argv[1:]) and not scene_hue:raise ValueError('Invalid isolated Hue scenario')
        hue_stack=hue_stop=None
        hue_mark('hue-package-qualification')
        if scene_hue or device_hue:
            from contextlib import ExitStack
            from app_direct_hue_scene_fixture import require_pinned_hue,scene_config,prepare as prepare_hue
            require_pinned_hue()
            # New opt-in path alone requires the already-qualified isolated lab.
            hass.config.skip_pip=True
            hue_stack=ExitStack()
        rules_current=sys.argv[1:]==['--main-app','--rules-scenes-current'] or scene_hue
        if '--rules-scenes-current' in sys.argv and (not rules_current or scene_hue):raise ValueError('Invalid current read-only fixture mode')
        rules_scenes=sys.argv[1:]==['--main-app','--rules-scenes'] or rules_current or editor_mode is not None or zone_journey
        if '--rules-scenes' in sys.argv and sys.argv[1:]!=['--main-app','--rules-scenes']:raise ValueError('Invalid read-only fixture mode')
        effect=next((d for d in ('light','switch') if sys.argv[1:]==['--main-app','--brain-effect-'+d]),None)
        main_app=daily_media is not None or one_light or daily_fan or daily_climate or daily_vacuum or house_shared or rules_scenes or brain_mode is not None or effect is not None or label_mode is not None or observation_mode is not None or afterrun or role_revoke or direct_styx or device_hue or sys.argv[1:]==['--main-app']
        if '--light-on' in sys.argv and not one_light:raise ValueError('Invalid light fixture mode')
        if any(arg.startswith('--brain-') for arg in sys.argv[1:]) and brain_mode is None and effect is None:raise ValueError('Invalid Brain fixture mode')
        if main_app:
            if not __debug__:raise RuntimeError('Fixture assertions required')
            config['light']={}
        if device_hue:
            # Standard HA stock related-device lookup only; no new
            # PilotSuite layer or diagnostic/logbook/provider.
            config['search']={}
        if daily_fan:config['fan']={}
        if daily_climate:config['climate']={}
        if daily_media:config['media_player']={}
        if daily_vacuum:config['vacuum']={}
        if house_shared:config['switch']={}
        if afterrun:
            config['input_number']={'direct_afterrun_minutes':{'name':'Fixture Afterrun Minutes','min':5,'max':30,'step':5,'initial':10,'unit_of_measurement':'min'}}
            config['timer']={'direct_afterrun':{'duration':'00:10:00'}}
        if effect:
            motion='binary_sensor.direct_fixture_motion';timer='timer.direct_effect'
            rule='automation.direct_effect';output=effect+'.direct_effect_output'
            config[effect]={}
            config['timer']={'direct_effect':{'duration':'00:01:00' if effect=='light' else '00:00:10'}}
            recipe={'id':'direct_effect','alias':'Direct Effect','mode':'single',
                'triggers':[{'trigger':'state','entity_id':motion,'from':'off','to':'on'}],
                'actions':[{'action':'timer.start','target':{'entity_id':timer}},
                           {'action':effect+'.turn_on','target':{'entity_id':output}}]}
            config['automation']=[recipe]
        hue_mark('scene-config-seed')
        if rules_scenes:
            # Stock route fixture IDs/trigger. Even an accidental trigger can only stop.
            never='pilot_manual_route_never_fired'
            config['scene']=[{'id':'fixture_manual_route_arrival','name':'Route manual arrival fixture',
                'entities':{'light.direct_fixture_light':{'state':'on','color_mode':'onoff'}}}]
            if scene_hue:config['scene']=[scene_config()]
            config['automation']=[{'id':'fixture_manual_route_existing','alias':'Route manual existing fixture',
                'triggers':[{'trigger':'event','event_type':never}],'actions':[{'stop':'inert fixture'}]}]
        if zone_journey:
            config['scene'].append({'id':'fixture_journey_scene_b','name':'Route journey B scene fixture',
                'entities':{'light.direct_journey_light_b':{'state':'on','color_mode':'onoff'}}})
            b_recipe={'id':'fixture_journey_rule_b','alias':'Route journey B rule fixture',
                'triggers':[{'trigger':'event','event_type':never}],'actions':[{'stop':'inert fixture'}]}
            if zone_condition:
                # The initial synthetic absent→off state cannot satisfy on→off.
                # No test stimulus or command is allowed; JourneyLight rejects either service.
                b_recipe={'id':'fixture_journey_rule_b','alias':'Route journey B rule fixture','mode':'single',
                    'triggers':[{'trigger':'state','entity_id':'binary_sensor.direct_journey_presence_b','from':'on','to':'off'}],
                    'conditions':[{'condition':'state','entity_id':'light.direct_journey_light_b','state':'off'}],
                    'actions':[{'action':'light.turn_on','target':{'entity_id':'light.direct_journey_light_b'}}]}
            config['automation'].append(b_recipe)
        editor_unchanged=None
        if editor_mode is not None or scene_hue:config,editor_unchanged=await asyncio.to_thread(write_editor_seed,temp,config)
        try:
            hue_mark('core-bootstrap')
            assert await async_from_config_dict(config,hass) is hass
            frontend.async_register_built_in_panel(hass,'app',frontend_url_path=SLUG,sidebar_title='Fixture PilotSuite App',
                sidebar_icon='mdi:brain',require_admin=True,config={'addon':SLUG},update=True)
            hue_mark('core-auth-setup')
            first_owner=await hass.auth.async_create_user('isolated-direct-owner',group_ids=[GROUP_ID_ADMIN])
            assert first_owner.is_owner and first_owner.is_admin and not first_owner.system_generated
            if role_revoke or hue_revoke:
                # The actual HA owner cannot be demoted merely by changing groups.
                # Only this disposable second, ordinary admin is the browser actor.
                owner=await hass.auth.async_create_user('isolated-direct-admin',group_ids=[GROUP_ID_ADMIN])
                assert owner.id!=first_owner.id and not owner.is_owner and owner.is_admin and owner.is_active and not owner.system_generated
            else:owner=first_owner
            provider=next(p for p in hass.auth.auth_providers if p.type=='homeassistant')
            username='isolated-direct-webkit';password=token_urlsafe(24)
            await provider.async_add_auth(username,password)
            credential=await provider.async_get_or_create_credentials({'username':username})
            await hass.auth.async_link_user(owner,credential)
            if (onboarding:=hass.data.get('onboarding')) is not None:onboarding.onboarded=True
            service=await hass.auth.async_create_system_user('isolated-read-service',group_ids=[GROUP_ID_ADMIN])
            assert service.system_generated and service.id!=owner.id
            refresh=await hass.auth.async_create_refresh_token(service)
            token=hass.auth.async_create_access_token(refresh)
            hue_mark('core-start')
            await hass.async_start();await hass.async_block_till_done()
            from homeassistant.components.http.config import async_get_and_load_store
            http_store=await async_get_and_load_store(hass)
            if http_store.pending is not None:await http_store.async_promote_pending()
            assert 'pilotsuite_single_action' not in hass.config.components and 'pilotsuite_single_action' not in hass.data
            assert not Path(temp,'custom_components').exists() and not frontend.async_panel_exists(hass,'pilotsuite-zone')
            assert not hass.config_entries.async_entries('pilotsuite_single_action')
            hue_mark('zone-registry-seed')
            labels=label_registry.async_get(hass)
            ancestor=labels.async_create('Habitus Zone').label_id;tag=labels.async_create('Direct Fixture Zone').label_id
            assert ancestor=='habitus_zone' and tag=='direct_fixture_zone'
            area=area_registry.async_get(hass).async_create('Direct Fixture Zone',labels={tag})
            registry=entity_registry.async_get(hass)
            if scene_hue or device_hue:
                assert hass.config.skip_pip is True
                if device_hue:
                    # The pinned stock frontend explicitly depends on search and
                    # diagnostics. Their presence does not authorize either
                    # diagnostics reads or additional native device commands.
                    assert {'frontend','search','diagnostics'} <= hass.config.components and 'logbook' not in hass.config.components
                if hue_revoke:
                    hue_proof,hue_arm,hue_stop=await prepare_hue(hass,registry,area,tag,first_owner,hue_stack,revocable_actor=owner,setup_mark=hue_mark)
                else:
                    hue_proof,hue_arm,hue_stop=await prepare_hue(hass,registry,area,tag,owner,hue_stack,read_only=device_hue,setup_mark=hue_mark)
            def row(domain,suffix,name,extra=()):
                result=registry.async_get_or_create(domain,'protocol_test',f'direct_fixture_{suffix}',suggested_object_id=f'direct_fixture_{suffix}')
                registry.async_update_entity(result.entity_id,area_id=area.id,labels={tag,*extra},name=name)
                return result.entity_id
            hue_mark('ordinary-entity-seed')
            anchor=row('binary_sensor','presence','Direct Fixture Zone',(ancestor,))
            if main_app:
                from homeassistant.components.light import ColorMode, DATA_COMPONENT, LightEntity
                from homeassistant.core import callback

                changes,invocations=[],[]
                class InertLight(LightEntity):
                    _attr_name='Direct Fixture Light'
                    _attr_unique_id='direct_fixture_light'
                    _attr_is_on=False
                    _attr_should_poll=False
                    _attr_supported_color_modes={ColorMode.ONOFF}
                    _attr_color_mode=ColorMode.ONOFF
                    async def async_turn_on(self,**kwargs):
                        invocations.append('on')
                        if (not one_light or kwargs or invocations!=['on'] or changes or len(calls)!=1 or
                            hass.states.get(light) is not initial or calls[0].context.user_id!=owner.id or
                            calls[0].context.parent_id is not None or self._context is not calls[0].context or
                            calls[0].data!={'domain':'light','service':'turn_on','service_data':{'entity_id':light}}):
                            raise AssertionError('Unapproved light call')
                        self._attr_is_on=True
                        self.async_write_ha_state()
                    async def async_turn_off(self,**kwargs):
                        invocations.append('off')
                        raise AssertionError('No reverse action')
                bulb=InertLight()
                await hass.data[DATA_COMPONENT].async_add_entities([bulb])
                light=bulb.entity_id
                assert light=='light.direct_fixture_light' and registry.async_get(light) is not None
                registry.async_update_entity(light,area_id=area.id,labels={tag},name=bulb.name)
                await hass.async_block_till_done()
            else:
                light=row('light','light','Direct Fixture Light')
            fan_proof={}
            if daily_fan:fan_proof,fan_stimulus,fan_audit=await prepare_direct_fan(hass,registry,area,tag,owner)
            climate_proof={}
            if daily_climate:climate_proof,climate_audit=await prepare_direct_climate(hass,registry,area,tag,owner)
            if daily_media:media_proof,media_audit=await prepare_direct_media(hass,registry,area,tag,owner,daily_media)
            vacuum_proof={}
            if daily_vacuum:vacuum_proof,vacuum_audit=await prepare_direct_vacuum(hass,registry,area,tag,owner)
            label_proof={}
            if label_mode:
                keep=labels.async_create('Direct Fixture Keep').label_id
                assert keep=='direct_fixture_keep'
                class AssignmentLight(LightEntity):
                    _attr_name='Direct Fixture Untagged Light'
                    _attr_unique_id='direct_fixture_untagged_light'
                    _attr_is_on=False
                    _attr_should_poll=False
                    _attr_supported_color_modes={ColorMode.ONOFF}
                    _attr_color_mode=ColorMode.ONOFF
                    async def async_turn_on(self,**kwargs):raise AssertionError('No label fixture service')
                    async def async_turn_off(self,**kwargs):raise AssertionError('No label fixture service')
                assignment=AssignmentLight()
                await hass.data[DATA_COMPONENT].async_add_entities([assignment])
                assigned=assignment.entity_id
                assert assigned=='light.direct_fixture_untagged_light'
                registry.async_update_entity(assigned,area_id=area.id,labels={keep})
                await hass.async_block_till_done()
                ent=registry.async_get(assigned)
                assert ent is assignment.registry_entry and ent.unique_id==assignment.unique_id and ent.labels=={keep}
                assert ent.name is ent.icon is ent.device_id is ent.config_entry_id is ent.disabled_by is ent.hidden_by is None
                assert ent.area_id==area.id and ent.original_name==assignment.name and len(ent.id)==32
                label_proof={'mode':label_mode,'entity':assigned,'registry':ent.id,'uid':ent.unique_id,'platform':ent.platform,
                    'name':assignment.name,'keep':keep,'tag':tag}
            journey_proof={}
            journey_condition_proof={}
            if zone_journey or house_shared:
                b_name='Direct Journey Zone B'
                b_tag=labels.async_create(b_name).label_id
                b_area=area_registry.async_get(hass).async_create(b_name,labels={b_tag})
                assert b_tag=='direct_journey_zone_b' and b_area.id!=area.id
                b_anchor=registry.async_get_or_create('binary_sensor','protocol_test','direct_journey_presence_b',
                    suggested_object_id='direct_journey_presence_b').entity_id
                assert b_anchor=='binary_sensor.direct_journey_presence_b'
                registry.async_update_entity(b_anchor,area_id=b_area.id,labels={ancestor,b_tag},name=b_name)
                hass.states.async_set(b_anchor,'off',{'device_class':'occupancy','friendly_name':b_name})
                class JourneyLight(InertLight):
                    _attr_name='Direct Journey Light B'
                    _attr_unique_id='direct_journey_light_b'
                    async def async_turn_on(self,**kwargs):raise AssertionError('No journey service')
                    async def async_turn_off(self,**kwargs):raise AssertionError('No journey service')
                journey_bulb=JourneyLight()
                await hass.data[DATA_COMPONENT].async_add_entities([journey_bulb])
                b_light=journey_bulb.entity_id
                assert b_light=='light.direct_journey_light_b'
                registry.async_update_entity(b_light,area_id=b_area.id,labels={b_tag},name=journey_bulb.name)
                if zone_journey:
                    b_rule=registry.async_get_entity_id('automation','automation','fixture_journey_rule_b')
                    b_scene=registry.async_get_entity_id('scene','homeassistant','fixture_journey_scene_b')
                    assert (b_rule,b_scene)==('automation.route_journey_b_rule_fixture','scene.route_journey_b_scene_fixture')
                    for entity in (b_rule,b_scene):registry.async_update_entity(entity,area_id=b_area.id,labels={b_tag})
                await hass.async_block_till_done()
                b_entry=registry.async_get(b_light)
                assert b_entry is journey_bulb.registry_entry and b_entry.unique_id==journey_bulb.unique_id and b_entry.labels=={b_tag}
                if zone_journey:
                    journey_proof={'anchor':b_anchor,'name':b_name,'light':b_light,'registry':b_entry.id,'uid':b_entry.unique_id,
                        'area':b_area.id,'tag':b_tag,'rule':b_rule,'scene':b_scene}
                    if zone_condition:
                        rule_entry=registry.async_get(b_rule)
                        assert rule_entry and rule_entry.unique_id=='fixture_journey_rule_b' and rule_entry.platform=='automation'
                        assert len(rule_entry.id)==32 and rule_entry.id!=b_entry.id
                        assert rule_entry.area_id==b_area.id and rule_entry.labels=={b_tag}
                        assert rule_entry.hidden_by is rule_entry.disabled_by is None
                        journey_condition_proof={'entity':b_rule,'registry':rule_entry.id,'id':rule_entry.unique_id,'platform':rule_entry.platform,
                            'area':b_area.id,'tag':b_tag}
            if house_shared:
                house_switches,house_attempts=await prepare_house_shared_switches(hass,registry,area,tag,b_area,b_tag)
            temperature=row('sensor','temperature','Direct Fixture Temperature')
            hass.states.async_set(anchor,'on',{'device_class':'occupancy','friendly_name':'Direct Fixture Zone'})
            if not main_app:hass.states.async_set(light,'off',{'supported_features':0,'friendly_name':'Direct Fixture Light','supported_color_modes':['onoff']})
            hue_mark('rule-scene-registry')
            if rules_scenes:
                rule=registry.async_get_entity_id('automation','automation','fixture_manual_route_existing')
                scene=registry.async_get_entity_id('scene','homeassistant','fixture_manual_route_arrival')
                assert (rule,scene)==('automation.route_manual_existing_fixture','scene.route_manual_arrival_fixture')
                for entity in (rule,scene):
                    registry.async_update_entity(entity,area_id=area.id,labels={tag})
                await hass.async_block_till_done()
            hue_mark('recorder-state-seed')
            start=(datetime.now(UTC)-timedelta(seconds=5)).isoformat()
            for value in ('17.25','unavailable','18.75'):
                hass.states.async_set(temperature,value,{'device_class':'temperature','unit_of_measurement':'°C','friendly_name':'Direct Fixture Temperature'})
                await hass.async_block_till_done()
                await get_instance(hass).async_block_till_done()
            end=datetime.now(UTC).isoformat()
            assert hass.states.get(temperature).state=='18.75'
            styx_receipt={};styx_entries={};styx_states={}
            if direct_styx:styx_receipt,styx_entries,styx_states=await prepare_direct_styx_humidity(hass,registry,area,tag,row)
            house_order_receipt={};house_order_entries={};house_order_unchanged=None
            if house_overview:
                from homeassistant import config_entries
                from homeassistant.helpers import device_registry
                house_order_receipt,house_order_entries,house_order_unchanged=await prepare_house_mixed_order(hass,registry,area,tag,row,light,temperature,house_overview,config_entries,device_registry)
            afterrun_receipt={}
            if afterrun:afterrun_receipt,afterrun_audit=await prepare_direct_afterrun(hass,temp,registry,area,tag,ancestor,anchor,row)
            observation_receipt={}
            if observation_mode:
                # The real stock Recorder sees only disposable synthetic State
                # changes. The selected root stays occupancy, not a motion input.
                selected=row('binary_sensor','observation_motion','Direct Fixture Relevant Motion')
                ignored=row('binary_sensor','observation_ignored','Direct Fixture Ignored Motion')
                assert (selected,ignored)==('binary_sensor.direct_fixture_observation_motion','binary_sensor.direct_fixture_observation_ignored')
                def observed_entry(key,device_class,root=False):
                    entry=registry.async_get(key);state=hass.states.get(key)
                    assert entry and state and entry.entity_id==key and entry.platform=='protocol_test'
                    assert entry.unique_id=='direct_fixture_'+key.split('direct_fixture_',1)[1]
                    assert entry.area_id==area.id and entry.labels==({tag,ancestor} if root else {tag})
                    assert entry.hidden_by is entry.disabled_by is None and state.attributes['device_class']==device_class
                    return {'entity_id':key,'registry_id':entry.id,'platform':entry.platform,'unique_id':entry.unique_id,
                            'device_class':device_class}
                def micros(value):
                    return (value-datetime(1970,1,1,tzinfo=UTC))//timedelta(microseconds=1)
                async def seed(key,values,name):
                    events=[]
                    for value in values:
                        hass.states.async_set(key,value,{'device_class':'motion','friendly_name':name})
                        await hass.async_block_till_done();await get_instance(hass).async_block_till_done()
                        state=hass.states.get(key)
                        assert state.state==value and state.last_changed==state.last_updated
                        # The stock Recorder retains the original State binary64
                        # clock, not a reconstruction from its UTC datetime.
                        # Retain both independent exact seed witnesses.
                        raw=state.last_updated_timestamp
                        assert type(raw) is float and 0<raw<=(2**53-1)/1000000
                        assert state.last_changed_timestamp==raw and datetime.fromtimestamp(raw,UTC)==state.last_changed
                        event={'state':value,'at_us':micros(state.last_changed),'recorder_seconds':raw}
                        assert not events or (event['at_us']>events[-1]['at_us'] and raw>events[-1]['recorder_seconds'])
                        events.append(event)
                    return events
                selected_events=await seed(selected,('off','on','off','unknown','on'),'Direct Fixture Relevant Motion')
                ignored_events=await seed(ignored,('off','on'),'Direct Fixture Ignored Motion')
                observation_entries={key:registry.async_get(key) for key in (anchor,selected,ignored)}
                observation_states={key:hass.states.get(key) for key in observation_entries}
                observation_receipt={'mode':observation_mode,'label_id':tag,
                    'root':observed_entry(anchor,'occupancy',True),'relevant':observed_entry(selected,'motion'),
                    'ignored':observed_entry(ignored,'motion'),'temperature':observed_entry(temperature,'temperature'),'events':selected_events,'ignored_events':ignored_events}
            brain_receipt={}
            if effect:
                assert row('binary_sensor','motion','Direct Effect Motion')==motion
                identities,effect_operation,effect_audit=await prepare_effect(hass,effect,registry,area,tag,motion,timer,rule,output,recipe)
                brain_receipt={'effect':identities}
            if brain_mode:
                # The actual HA Registry supplies every visual identity. A
                # partial case deliberately retains 13 visible valid roots
                # with one additional hidden declared root (not a fake 12).
                brain_roots=[anchor]
                for i in range(1,14 if brain_mode=='partial' else 13):
                    name=f'Direct Brain Zone {i:02d}'
                    label=labels.async_create(name).label_id
                    a=area_registry.async_get(hass).async_create(name,labels={label})
                    key=registry.async_get_or_create('binary_sensor','protocol_test',f'direct_brain_presence_{i:02d}',
                        suggested_object_id=f'direct_brain_presence_{i:02d}').entity_id
                    assert key==f'binary_sensor.direct_brain_presence_{i:02d}'
                    registry.async_update_entity(key,area_id=a.id,labels={ancestor,label},name=name,
                        **({'hidden_by':entity_registry.RegistryEntryHider.USER} if i==13 else {}))
                    hass.states.async_set(key,'unavailable' if i==2 else 'on' if i%3==0 else 'off',
                        {'device_class':'occupancy','friendly_name':name})
                    brain_roots.append(key)
                    if i==1:
                        b_temp=registry.async_get_or_create('sensor','protocol_test','direct_brain_temperature_01',
                            suggested_object_id='direct_brain_temperature_01').entity_id
                        assert b_temp=='sensor.direct_brain_temperature_01'
                        registry.async_update_entity(b_temp,area_id=a.id,labels={label},name='Direct Brain Temperature 01')
                        hass.states.async_set(b_temp,'19.25',{'device_class':'temperature','unit_of_measurement':'°C',
                            'friendly_name':'Direct Brain Temperature 01'})
                await hass.async_block_till_done()
                def brain_row(key):
                    r=registry.async_get(key);state=hass.states.get(key)
                    assert r is not None and state is not None and r.disabled_by is None
                    assert ancestor in r.labels and len(r.labels)==2
                    return {'entity':key,'registry_id':r.id,'name':r.name,'tag':next(iter(r.labels-{ancestor})),
                        'area':r.area_id,'state':state.state,'hidden':r.hidden_by is not None}
                recorded=[brain_row(key) for key in brain_roots]
                assert len(recorded)==(14 if brain_mode=='partial' else 13)
                assert [r['entity'] for r in recorded if r['hidden']]==([brain_roots[-1]] if brain_mode=='partial' else [])
                for field in ('entity','registry_id','tag','area'):
                    assert len({r[field] for r in recorded})==len(recorded)
                assert all(len(r['registry_id'])==32 and all(c in '0123456789abcdef' for c in r['registry_id']) for r in recorded)
                b_entry=registry.async_get(b_temp)
                assert b_entry.area_id==recorded[1]['area'] and b_entry.labels=={recorded[1]['tag']}
                brain_state_basis={key:hass.states.get(key) for key in [*brain_roots,b_temp]}
                brain_receipt={'brain':{'mode':brain_mode,'roots':recorded,
                    'member':{'entity':b_temp,'registry_id':b_entry.id,'area':b_entry.area_id,'tag':recorded[1]['tag'],'state':'19.25'}}}
            hue_mark('rule-scene-receipt')
            light_row=registry.async_get(light)
            light_registry_basis=(light_row.id,light_row.name,light_row.area_id,light_row.device_id,light_row.labels)
            if rules_scenes:
                def listed():
                    rows=[]
                    for entity in (rule,scene):
                        entry=registry.async_get(entity);state=hass.states.get(entity)
                        assert entry.area_id==area.id and entry.labels=={tag} and entry.hidden_by is entry.disabled_by is None
                        assert state.entity_id==entity and not state.attributes.get('restored') and not state.attributes.get('assumed_state')
                        rows.append((entry,state))
                    assert rows[0][1].state=='on' and rows[0][1].attributes.get('id')=='fixture_manual_route_existing'
                    assert rows[0][1].attributes.get('last_triggered') is None and rows[1][1].state=='unknown'
                    return rows
                before=listed()
            rules_current_proof={}
            if rules_current:
                for index,(entry,state) in enumerate(before):
                    key='fixture_manual_route_existing' if index==0 else 'fixture_manual_route_arrival'
                    assert entry.unique_id==key and entry.platform==('automation' if index==0 else 'homeassistant')
                    assert state.attributes.get('id')==key and state.attributes.get('restored',False) is False and state.attributes.get('assumed_state',False) is False
                    assert len(entry.id)==32 and all(ch in '0123456789abcdef' for ch in entry.id)
                    rules_current_proof[state.entity_id]={'id':key,'registry_id':entry.id}
            editor={}
            if editor_mode is not None:
                kind='automation' if editor_mode.startswith('--rule-') else 'scene'
                index=0 if kind=='automation' else 1
                entry,state=before[index]
                key='fixture_manual_route_existing' if index==0 else 'fixture_manual_route_arrival'
                assert entry.unique_id==key and entry.platform==('automation' if index==0 else 'homeassistant') and state.attributes.get('id')==key
                assert len(entry.id)==32 and all(ch in '0123456789abcdef' for ch in entry.id)
                assert editor_unchanged is not None and await asyncio.to_thread(editor_unchanged)
                editor={'mode':editor_mode,'kind':kind,'entity':state.entity_id,'id':key,'registry_id':entry.id}
            if label_mode:
                label_registry_basis={entry.entity_id:entry for entry in registry.entities.values()}
                label_state_basis=hass.states.get(assigned)
                label_entry_basis=label_registry_basis[assigned]
                assert label_state_basis.state=='off' and label_entry_basis is assignment.registry_entry and not assignment.is_on
                label_events=[]
            if zone_journey:
                journey_ids=(anchor,light,temperature,rule,scene,b_anchor,b_light,b_rule,b_scene)
                assert len(set(journey_ids))==len(journey_ids)
                journey_before={key:(registry.async_get(key),hass.states.get(key)) for key in journey_ids}
                assert all(entry is not None and state is not None for entry,state in journey_before.values())
                assert all(journey_before[key][0].area_id==b_area.id and journey_before[key][0].labels=={b_tag}
                           and journey_before[key][0].hidden_by is journey_before[key][0].disabled_by is None for key in (b_light,b_rule,b_scene))
                assert journey_before[b_anchor][0].labels=={ancestor,b_tag}
                assert [journey_before[key][1].state for key in (b_anchor,b_light,b_rule,b_scene)]==['off','off','on','unknown']
                assert journey_before[b_rule][1].attributes.get('id')=='fixture_journey_rule_b'
                assert 'last_triggered' in journey_before[b_rule][1].attributes and journey_before[b_rule][1].attributes['last_triggered'] is None
                if zone_condition:
                    from homeassistant.components.automation.const import EVENT_AUTOMATION_TRIGGERED
                    from homeassistant.components.trace.util import async_list_traces
                    assert journey_before[b_rule][1].attributes['current']==0
                    # Core trace/list uses domain + configured item_id, not HA entity_id.
                    journey_trace_key='automation.'+journey_condition_proof['id']
                    assert journey_trace_key=='automation.fixture_journey_rule_b' and journey_trace_key!=b_rule
                    assert not await async_list_traces(hass,'automation',journey_trace_key)
                    journey_automation_events=[]
                    hass.bus.async_listen(EVENT_AUTOMATION_TRIGGERED,lambda event:journey_automation_events.append(event))
            house_receipt={}
            if house_shared:
                # Genuine returned registry ids and State references, never
                # fabricated device/group or projected frontend rows.
                roots=[]
                for key,place,zone_tag,expected in ((anchor,area,tag,'on'),(b_anchor,b_area,b_tag,'off')):
                    entry=registry.async_get(key);state=hass.states.get(key)
                    assert entry and state and entry.platform=='protocol_test' and state.state==expected
                    assert entry.labels=={zone_tag,ancestor} and entry.area_id==place.id
                    assert entry.hidden_by is entry.disabled_by is entry.device_id is None and state.attributes['device_class']=='occupancy'
                    roots.append({'entity':key,'registry':entry.id,'uid':entry.unique_id,'platform':entry.platform,'name':entry.name,
                                  'area':place.id,'tag':zone_tag,'state':expected})
                controls=[]
                for entity,place,tags,expected,hider in (
                    (bulb,area,{tag},'off',None),(journey_bulb,b_area,{b_tag},'off',None),
                    (house_switches[0],area,{tag,b_tag},'on',None),(house_switches[1],b_area,{b_tag},'unavailable',None),
                    (house_switches[2],area,{tag,b_tag},'off',entity_registry.RegistryEntryHider.USER)):
                    row=registry.async_get(entity.entity_id);state=hass.states.get(entity.entity_id)
                    assert row is entity.registry_entry and row.unique_id==entity.unique_id and row.platform==entity.entity_id.split('.')[0]
                    assert row.area_id==place.id and row.labels==tags and row.hidden_by is hider and row.disabled_by is row.device_id is None
                    assert state is not None and state.state==expected and not state.attributes.get('restored') and not state.attributes.get('assumed_state')
                    controls.append({'entity':entity.entity_id,'registry':row.id,'uid':row.unique_id,'platform':row.platform,
                                     'name':entity.name,'area':place.id,'labels':sorted(tags),'state':expected,
                                     'hidden':row.hidden_by.value if row.hidden_by is not None else None,'device':row.device_id})
                assert len({v['registry'] for v in roots+controls})==7
                declared={entry.entity_id for entry in registry.entities.values() if ancestor in entry.labels}
                points={entry.entity_id for entry in registry.entities.values()
                        if entry.entity_id.startswith(('light.','switch.')) and entry.labels&{tag,b_tag}}
                assert declared=={v['entity'] for v in roots} and points=={v['entity'] for v in controls}
                house_receipt={'roots':roots,'controls':controls}
                house_registry_basis={entry.entity_id:entry for entry in registry.entities.values()}
                house_states={key:hass.states.get(key) for key in [*(v['entity'] for v in roots+controls),temperature]}
                assert all(state is not None for state in house_states.values()) and not house_attempts
            hue_mark('hue-audit-arm')
            if scene_hue or device_hue:hue_audit=hue_arm(anchor,light,temperature)
            audit={'services':0,'registry':0}
            role_events=[];role_done=False
            if role_revoke:
                from homeassistant.auth import EVENT_USER_UPDATED
                from homeassistant.auth.const import GROUP_ID_READ_ONLY
                from homeassistant.core import callback
                role_rows={entry.entity_id:entry for entry in registry.entities.values()}
                role_states={key:hass.states.get(key) for key in (anchor,light,temperature)}
                assert all(role_states.values()) and role_states[light].state=='off'
                @callback
                def role_changed(event):role_events.append(event)
                hass.bus.async_listen(EVENT_USER_UPDATED,role_changed)
            hue_role_events=[];hue_role_done=False
            if hue_revoke:
                from homeassistant.auth import EVENT_USER_UPDATED
                from homeassistant.auth.const import GROUP_ID_READ_ONLY
                from homeassistant.core import callback
                @callback
                def hue_role_changed(event):hue_role_events.append(event)
                hass.bus.async_listen(EVENT_USER_UPDATED,hue_role_changed)
            if hue_check:
                from hashlib import sha256
                def hue_state_digest():
                    state=hass.states.get('light.direct_fixture_hue_leaf')
                    assert state is not None and state.state=='on'
                    return sha256(state.as_dict_json).hexdigest()
            def service_seen(_):audit['services']+=1
            def registry_seen(event):
                audit['registry']+=1
                if label_mode:label_events.append(event)
            hass.bus.async_listen('call_service',service_seen)
            for event in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                hass.bus.async_listen(event,registry_seen)
            if main_app:
                initial=hass.states.get(light)
                assert initial.state=='off' and light_row is bulb.registry_entry and light_row.labels=={tag}
                assert light_row.area_id==area.id and light_row.unique_id==bulb.unique_id
                @callback
                def observe(event):
                    if event.data['entity_id'] in (anchor,light,temperature) or label_mode and event.data['entity_id']==assigned:changes.append(event)
                    if rules_scenes and event.data['entity_id'] in (rule,scene):changes.append(event)
                    if zone_journey and event.data['entity_id'] in (b_anchor,b_light,b_rule,b_scene):changes.append(event)
                    if observation_mode and event.data['entity_id'] in (selected,ignored):changes.append(event)
                    if direct_styx and event.data['entity_id'] in styx_entries:changes.append(event)
                    if house_overview and event.data['entity_id'] in house_order_entries and event.data['entity_id'] not in (light,temperature):changes.append(event)
                    if house_shared and event.data['entity_id'] in house_states and event.data['entity_id'] not in (anchor,light,temperature):changes.append(event)
                if one_light:
                    calls=[]
                    @callback
                    def service_event(event):calls.append(event)
                    hass.bus.async_listen('call_service',service_event)
                if rules_scenes:
                    @callback
                    def unexpected_trigger(event):changes.append(event)
                    hass.bus.async_listen(never,unexpected_trigger)
                hass.bus.async_listen('state_changed',observe)
            hue_mark('initial-receipt')
            reply({'port':port,'owner':owner.id,'token':token,'browser':{'username':username,'password':password},
                   **({'role_fixture':{'actor':owner.id,'initial_admin':owner.is_admin,'is_owner':owner.is_owner,'group':GROUP_ID_ADMIN}} if role_revoke else {}),
                   'anchor':anchor,'light':light,'temperature':temperature,'area':area.id,'start':start,'end':end,'native_absent':True,**({'scene_hue':hue_proof} if scene_hue else {}),**({'device_hue':hue_proof} if device_hue else {}),**({'hue_check_actor':{'actor':owner.id,'is_admin':owner.is_admin,'is_owner':owner.is_owner}} if hue_check else {}),**brain_receipt,**({'editor':editor} if editor_mode is not None else {}),**({'rules_current':rules_current_proof} if rules_current else {}),**({'zone_label':label_proof} if label_mode else {}),**({'zone_journey':journey_proof} if zone_journey else {}),**({'zone_journey_condition':journey_condition_proof} if zone_condition else {}),**({'zone_observation':observation_receipt} if observation_mode else {}),**({'styx_fixture':styx_receipt} if direct_styx else {}),**({'house_order':house_order_receipt} if house_overview else {}),**({'direct_afterrun':afterrun_receipt} if afterrun else {}),**({'daily_fan':fan_proof} if daily_fan else {}),**({'daily_climate':climate_proof} if daily_climate else {}),**({'daily_media':media_proof} if daily_media else {}),**({'daily_vacuum':vacuum_proof} if daily_vacuum else {}),**({'house_shared':house_receipt} if house_shared else {})})
            if hue_setup is not None:hue_setup.complete()
            while line:=await asyncio.to_thread(sys.stdin.readline):
                if role_revoke and json.loads(line)=={'operation':'role-revoke'}:
                    assert not role_done and not role_events and audit=={'services':0,'registry':0} and not changes and not invocations
                    assert Path(hass.config.config_dir)==Path(temp) and Path(temp).name.startswith('ps-direct-stock-core-')
                    assert owner.name=='isolated-direct-admin' and not owner.is_owner and owner.is_admin and owner.is_active
                    assert owner is await hass.auth.async_get_user(owner.id)
                    assert [group.id for group in owner.groups]==[GROUP_ID_ADMIN]
                    await hass.auth.async_update_user(owner,group_ids=[GROUP_ID_READ_ONLY])
                    await hass.async_block_till_done()
                    assert owner is await hass.auth.async_get_user(owner.id)
                    assert owner.is_active and not owner.is_owner and not owner.is_admin
                    assert [group.id for group in owner.groups]==[GROUP_ID_READ_ONLY]
                    assert first_owner.is_owner and first_owner.is_admin and service.is_admin and service.system_generated
                    assert len(role_events)==1 and role_events[0].data=={'user_id':owner.id}
                    role_done=True
                    reply({'actor':owner.id,'is_admin':False,'is_owner':False,'group':GROUP_ID_READ_ONLY})
                    continue
                if hue_revoke and json.loads(line)=={'operation':'hue-aftercheck-revoke'}:
                    assert not hue_role_done and not hue_role_events and audit=={'services':2,'registry':0}
                    assert Path(hass.config.config_dir)==Path(temp) and Path(temp).name.startswith('ps-direct-stock-core-')
                    assert owner.name=='isolated-direct-admin' and not owner.is_owner and owner.is_admin and owner.is_active
                    assert owner is await hass.auth.async_get_user(owner.id)
                    assert [group.id for group in owner.groups]==[GROUP_ID_ADMIN]
                    await hue_audit()
                    state_digest=hue_state_digest()
                    await hass.auth.async_update_user(owner,group_ids=[GROUP_ID_READ_ONLY])
                    await hass.async_block_till_done()
                    assert owner is await hass.auth.async_get_user(owner.id)
                    assert owner.is_active and not owner.is_owner and not owner.is_admin
                    assert [group.id for group in owner.groups]==[GROUP_ID_READ_ONLY]
                    assert first_owner.is_owner and first_owner.is_admin and service.system_generated and service.is_admin
                    assert len(hue_role_events)==1 and hue_role_events[0].data=={'user_id':owner.id}
                    assert hue_state_digest()==state_digest and audit=={'services':2,'registry':0}
                    hue_role_done=True
                    reply({'actor':owner.id,'is_admin':False,'is_owner':False,'group':GROUP_ID_READ_ONLY,'state_sha256':state_digest})
                    continue
                if daily_fan and json.loads(line)!={'operation':'audit'}:
                    assert not changes and not invocations and audit=={'services':0,'registry':0}
                    reply(await fan_stimulus(json.loads(line)))
                    continue
                if effect and json.loads(line)!={'operation':'audit'}:
                    assert not changes and not invocations and not audit['registry']
                    reply(await effect_operation(json.loads(line)))
                    continue
                if json.loads(line)!={'operation':'audit'}:raise ValueError('Unsupported fixture operation')
                await hass.async_block_till_done()
                current_light=registry.async_get(light)
                assert current_light is not None
                registry_same=(current_light.id,current_light.name,current_light.area_id,current_light.device_id,current_light.labels)==light_registry_basis
                extra={}
                if device_hue:
                    assert audit=={'services':0,'registry':0} and not changes and not invocations
                    extra=await hue_audit()
                elif scene_hue:
                    assert audit=={'services':2,'registry':0}
                    assert await asyncio.to_thread(editor_unchanged)
                    extra=await hue_audit()
                    assert len(changes)==1 and changes[0].data['entity_id']==scene
                    if hue_check:
                        extra['hue_aftercheck']={'state_sha256':hue_state_digest(),'peer_unchanged':True,
                            'role_events':len(hue_role_events),'first_owner_unchanged':True}
                        if hue_revoke:
                            assert hue_role_done and len(hue_role_events)==1 and hue_role_events[0].data=={'user_id':owner.id}
                            assert owner is await hass.auth.async_get_user(owner.id) and owner.is_active and not owner.is_admin and not owner.is_owner
                            assert [g.id for g in owner.groups]==[GROUP_ID_READ_ONLY]
                            assert first_owner.is_owner and first_owner.is_admin and service.is_admin
                        else:assert owner is first_owner and owner.is_owner and owner.is_admin and not hue_role_events
                elif rules_scenes:
                    assert audit=={'services':0,'registry':0}
                    assert all(a is c and b is d for (a,b),(c,d) in zip(before,listed(),strict=True))
                    extra={'rules_scenes_unchanged':True}
                    if rules_current:extra['rules_current_unchanged']=True
                    if editor_mode is not None:
                        assert await asyncio.to_thread(editor_unchanged)
                        # Verify terminal after the filesystem await as well.
                        assert audit=={'services':0,'registry':0} and not changes and not invocations
                        assert all(a is c and b is d for (a,b),(c,d) in zip(before,listed(),strict=True))
                        extra['editor_yaml_unchanged']=True
                if zone_journey:
                    assert audit=={'services':0,'registry':0} and not changes and not invocations and not journey_bulb.is_on
                    assert all(registry.async_get(key) is entry and hass.states.get(key) is state
                               for key,(entry,state) in journey_before.items())
                    extra['zone_b_journey_unchanged']=True
                    if zone_condition:
                        assert not await async_list_traces(hass,'automation',journey_trace_key)
                        assert not journey_automation_events and not changes and not invocations and audit=={'services':0,'registry':0}
                        assert hass.states.get(b_rule) is journey_before[b_rule][1]
                        assert hass.states.get(b_rule).attributes['current']==0 and hass.states.get(b_rule).attributes['last_triggered'] is None
                        extra['zone_b_condition_unchanged']={'trace_count':0,'automation_events':0,'rule_current':0,'last_triggered':None}
                if label_mode:
                    current=registry.async_get(assigned)
                    assert current is assignment.registry_entry and current is not None and not assignment.is_on
                    new_state=hass.states.get(assigned)
                    assert new_state.state==label_state_basis.state=='off' and new_state.attributes==label_state_basis.attributes
                    assert new_state.last_changed==label_state_basis.last_changed
                    assert set(entry.entity_id for entry in registry.entities.values())==set(label_registry_basis)
                    assert all(registry.async_get(key) is entry for key,entry in label_registry_basis.items() if key!=assigned)
                    assert audit=={'services':0,'registry':int(label_save)} and not changes and not invocations
                    if label_save:
                        assert current is not label_entry_basis and current.labels=={keep,tag}
                        [event]=label_events
                        assert event.event_type=='entity_registry_updated' and event.data=={'action':'update','entity_id':assigned,'changes':{'labels':{keep}}}
                        assert event.context.user_id is None and event.context.parent_id is None
                        assert current.modified_at>label_entry_basis.modified_at
                        from attr import fields
                        def stable(entry):return {f.name:getattr(entry,f.name) for f in fields(type(entry)) if f.name not in ('labels','modified_at','_cache')}
                        assert stable(current)==stable(label_entry_basis)
                    else:
                        assert current is label_entry_basis and current.labels=={keep} and not label_events
                    extra={'zone_label':{'entity':assigned,'registry':current.id,'state':'off','labels':sorted(current.labels),
                        'one_registry_event':label_save,'all_other_entries_unchanged':True}}
                if main_app:
                    if one_light:
                        assert audit=={'services':1,'registry':0} and len(calls)==len(changes)==1 and invocations==['on']
                        live=hass.states.get(light)
                        change=changes[0]
                        assert change.data['entity_id']==light and change.data['old_state'] is initial
                        assert change.data['new_state'] is live and live.state=='on' and live.last_changed>initial.last_changed
                        assert live.context.id and live.context.id!=initial.context.id
                        for ctx in (calls[0].context,change.context,live.context):
                            assert ctx.id==live.context.id and ctx.user_id==owner.id and ctx.parent_id is None
                        extra={'light_context':live.context.id,'light_actor':live.context.user_id,'light_state':live.state}
                    else:
                        assert (scene_hue or not changes) and not invocations and hass.states.get(light) is initial
                    if daily_fan:
                        extra=await fan_audit()
                        assert audit=={'services':1,'registry':0} and not changes and not invocations
                    if daily_climate:
                        extra=await climate_audit()
                        assert audit=={'services':1,'registry':0} and not changes and not invocations
                    if daily_media:
                        extra=await media_audit()
                        assert audit=={'services':1,'registry':0} and not changes and not invocations
                    if daily_vacuum:
                        extra=await vacuum_audit()
                        assert audit=={'services':1,'registry':0} and not changes and not invocations
                    if effect:
                        extra=await effect_audit()
                        assert audit=={'services':2,'registry':0} and not changes and not invocations
                    if afterrun:
                        extra=await afterrun_audit()
                        assert audit=={'services':0,'registry':0} and not changes and not invocations
                    if direct_styx:
                        assert audit=={'services':0,'registry':0} and not changes and not invocations
                        assert direct_styx_humidity_unchanged(hass,registry,styx_entries,styx_states)
                        extra={'styx_fixture_unchanged':True}
                    if observation_mode:
                        assert audit=={'services':0,'registry':0} and not changes and not invocations
                        assert all(registry.async_get(key) is entry and hass.states.get(key) is observation_states[key]
                                   for key,entry in observation_entries.items())
                        extra={'zone_observation_unchanged':True}
                    if house_shared:
                        assert audit=={'services':0,'registry':0} and not changes and not invocations and not house_attempts
                        assert set(entry.entity_id for entry in registry.entities.values())==set(house_registry_basis)
                        assert all(registry.async_get(key) is value for key,value in house_registry_basis.items())
                        assert all(hass.states.get(key) is value for key,value in house_states.items())
                        extra={'house_shared_unchanged':True}
                    if role_revoke:
                        assert role_done and len(role_events)==1 and role_events[0].data=={'user_id':owner.id}
                        assert owner is await hass.auth.async_get_user(owner.id) and owner.is_active and not owner.is_admin and not owner.is_owner
                        assert [g.id for g in owner.groups]==[GROUP_ID_READ_ONLY]
                        assert first_owner.is_owner and first_owner.is_admin and service.is_admin
                        assert audit=={'services':0,'registry':0} and not changes and not invocations
                        assert {entry.entity_id:entry for entry in registry.entities.values()}==role_rows
                        assert all(registry.async_get(key) is row for key,row in role_rows.items())
                        assert all(hass.states.get(key) is state for key,state in role_states.items())
                        extra={'role_revoked':{'actor':owner.id,'is_admin':False,'is_owner':False,'group':GROUP_ID_READ_ONLY,
                            'role_events':1,'first_owner_unchanged':True,'registry_states_unchanged':True}}
                    if brain_mode:
                        assert audit=={'services':0,'registry':0}
                        assert recorded==[brain_row(key) for key in brain_roots]
                        assert all(hass.states.get(key) is value for key,value in brain_state_basis.items())
                        assert registry.async_get(b_temp) is b_entry
                        extra={'brain_roster_unchanged':True,'brain_states_unchanged':True}
                    if house_overview:
                        assert audit=={'services':0,'registry':0} and not changes and not invocations and house_order_unchanged is not None and house_order_unchanged()
                        extra['house_order_unchanged']=True
                    assert registry_same and current_light is bulb.registry_entry and hass.states.get(anchor).state=='on'
                    assert 'pilotsuite_single_action' not in hass.config.components and 'pilotsuite_single_action' not in hass.data
                    assert not Path(temp,'custom_components').exists() and not frontend.async_panel_exists(hass,'pilotsuite-zone')
                    assert not hass.config_entries.async_entries('pilotsuite_single_action')
                reply({'audit':dict(audit),'registry_unchanged':registry_same,'native_absent':'pilotsuite_single_action' not in hass.config.components and not frontend.async_panel_exists(hass,'pilotsuite-zone'),
                       'light_unchanged':hass.states.get(light).state=='off','temperature_unchanged':hass.states.get(temperature).state=='18.75',**extra})
        except BaseException:
            # Observe the first setup/body failure before existing cleanup.
            if hue_setup is not None:hue_setup.failed()
            raise
        finally:
            try:
                try:
                    if hue_stop:await hue_stop()
                finally:
                    try:await hass.async_stop()
                    finally:
                        if hue_stack:hue_stack.close()
            except BaseException:
                if hue_setup is not None:hue_setup.cleanup_failed()
                raise

if __name__=='__main__':
    setup=hue_setup_witness(sys.argv[1:],os.environ)
    try:asyncio.run(main(setup))
    except BaseException:
        # Includes failures before the existing Core bootstrap try. A prior
        # body label is never overwritten by a cleanup failure.
        if setup is not None:setup.failed()
        raise

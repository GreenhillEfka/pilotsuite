"""Real HA Core test server controlled only by its parent process's stdin.

No household token, files or network endpoints. The generated credential crosses a
private subprocess pipe only and is never included in CI output or artifacts.
"""
from __future__ import annotations
import asyncio
import json
import logging
from pathlib import Path
import shutil
import socket
import sys
import tempfile
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant import loader
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.const import __version__
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry, entity_registry, label_registry

PREFIX='PILOTSUITE_PROTOCOL:'


def reply(data):
    print(PREFIX+json.dumps(data),flush=True)


def threshold_rules():
    above_source='sensor.protocol_test_lux'
    limit='input_number.protocol_test_lux_limit'
    return [
        {'id':'protocol_threshold_crossed','alias':'Disposable numeric threshold',
         'triggers':[{'trigger':'numeric_state','entity_id':above_source,'below':limit}],
         'actions':[{'event':'pilot_protocol_light_candidate','event_data':{'path':'crossing'}}]},
        {'id':'protocol_threshold_condition','alias':'Disposable numeric condition',
         'triggers':[{'trigger':'event','event_type':'pilot_protocol_entry'}],
         'conditions':[{'condition':'numeric_state','entity_id':above_source,'below':limit}],
         'actions':[{'event':'pilot_protocol_light_candidate','event_data':{'path':'entry'}}]},
    ]


async def check_threshold(hass, events):
    sensor='sensor.protocol_test_lux'
    limit='input_number.protocol_test_lux_limit'
    hass.states.async_set(sensor,'45',{'unit_of_measurement':'lx','device_class':'illuminance'})
    await hass.async_block_till_done()
    hass.bus.async_fire('pilot_protocol_entry')
    await hass.async_block_till_done()
    assert events==[],'initial 45 lx is above 40 lx'
    await hass.services.async_call('input_number','set_value',{'entity_id':limit,'value':50},blocking=True)
    await hass.async_block_till_done()
    assert float(hass.states.get(limit).state)==50 and events==[],'helper readback is not a light action'
    hass.bus.async_fire('pilot_protocol_entry')
    await hass.async_block_till_done()
    assert events==['entry'],'condition reads the updated helper on entry'
    hass.states.async_set(sensor,'44',{'unit_of_measurement':'lx','device_class':'illuminance'})
    await hass.async_block_till_done()
    assert events==['entry','crossing'],'only measured-entity update starts the numeric trigger'


async def main():
    logging.basicConfig(level=logging.WARNING,stream=sys.stderr)
    with tempfile.TemporaryDirectory(prefix='pilotsuite-core-protocol-') as temp:
        browser_test = sys.argv[1:] == ['--native-browser']
        native_test = browser_test or sys.argv[1:] == ['--native-zones']
        component='pilotsuite_single_action'
        if native_test:
            src=Path(__file__).resolve().parents[1]/'custom_components'/component
            shutil.copytree(src,Path(temp)/'custom_components'/component,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        if browser_test:
            # Network interface discovery is blocked in some isolated CI sandboxes.
            # The frontend acceptance needs only the configured loopback server.
            from homeassistant.components.network import network
            async def no_external_adapters():
                return []
            network.async_load_adapters=no_external_adapters
        hass=HomeAssistant(temp)
        # Match Core bootstrap: initialize loader caches after config_dir is set.
        loader.async_setup(hass)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        config={'homeassistant':{'name':'Disposable protocol test','latitude':0,'longitude':0,
                    'elevation':0,'time_zone':'UTC','unit_system':'metric'},
                'http':{'server_host':'127.0.0.1','server_port':port},
                'api':{},'websocket_api':{},'config':{},'input_boolean':{},
                'input_datetime':{},'timer':{},'template':{},
                'input_number':{'protocol_test_lux_limit':{'min':0,'max':200,'step':1,'initial':40,'unit_of_measurement':'lx'}},
                'automation':threshold_rules()}
        trace_test = sys.argv[1:] == ['--trace-sentinel']
        history_test = sys.argv[1:] == ['--brain-recorder']
        if history_test or browser_test:
            config.update(recorder={'commit_interval':0}, history={})
        if browser_test:
            config['frontend']={}
            def accent_button(script):
                return {'type':'button','name':'Akzentlicht ein','tap_action':
                        {'action':'perform-action','perform_action':script}}
            def room_link(path):
                return {'type':'button','tap_action':{'action':'navigate','navigation_path':'/habitus-zonen/'+path}}
            fixture_dashboard={'views':[
                {'path':'native_zone_00','title':'Fixture Zone','cards':[{'type':'tile','entity':'input_number.fixture_dashboard_lux'},{'type':'tile','entity':'input_boolean.fixture_dashboard_toggle'},{'type':'tile','entity':'switch.sound_cloud_fixture'},accent_button('script.habitus_native_zone_00_akzentlicht_start'),room_link('native_zone_00-first'),room_link('native_zone_00-second')]},
                {'path':'native_zone_00-first','title':'Fixture Subroom One','subview':True,
                 'back_path':'/habitus-zonen/native_zone_00',
                 'cards':[accent_button('script.habitus_native_zone_00_first_akzentlicht_start')]},
                {'path':'native_zone_00-second','title':'Fixture Subroom Two','subview':True,
                 'back_path':'/habitus-zonen/native_zone_00',
                 'cards':[accent_button('script.habitus_native_zone_00_second_akzentlicht_start')]},
                {'path':'native_zone_01','cards':[{'type':'tile','entity':'switch.sound_cloud_fixture'}]},
                {'path':'fixture-config','title':'Fixture Settings','subview':True,
                 'back_path':'/habitus-zonen/native_zone_00','cards':[
                    {'type':'shortcut','label':'Zone ein','tap_action':{
                        'action':'perform-action','perform_action':'script.habitus_zone_einschalten',
                        'data':{'zone':'native_zone_00'}}},
                    {'type':'shortcut','label':'Alle Lichter aus','tap_action':{
                        'action':'perform-action','perform_action':'script.habitus_alle_lichter_aus',
                        'data':{'scope':'native_zone_00'}}}]}
            ]}
        if native_test:
            config[component]={'native_zones':True}
            config['script']={'protocol_zone_end_sentinel':{'alias':'Disposable Zone End',
                'sequence':[{'event':'pilot_protocol_zone_end'}]}}
            config['input_number']['protocol_native_lux']={'name':'Native Lux fixture','min':0,'max':200,
                'step':1,'initial':40,'unit_of_measurement':'lx'}
            config['automation'].append({'id':'protocol_native_lux','alias':'Disposable Native Lux',
                'triggers':[{'trigger':'numeric_state','entity_id':'sensor.protocol_native_lux',
                             'below':'input_number.protocol_native_lux'}],
                'actions':[{'event':'pilot_protocol_light_candidate','event_data':{'path':'native-crossing'}}]})
            config['automation'].append({'id':'protocol_native_percentage','alias':'Disposable Percent Change',
                'triggers':[{'trigger':'state','entity_id':'input_number.protocol_native_percentage','id':'target_changed'}],
                'actions':[{'event':'pilot_protocol_percent_changed'}]})
        if browser_test:
            config['script'].update({
                'habitus_native_zone_00_akzentlicht_start':{'alias':'Fixture Accent Light','sequence':[
                    {'wait_template':"{{ is_state('input_boolean.fixture_accent_timeout', 'off') }}",
                     'timeout':'00:00:14','continue_on_timeout':True},
                    {'if':[{'condition':'template','value_template':'{{ not wait.completed }}'}],
                     'then':[{'variables':{'accent_result':{'pilotsuite_accent':'timeout'}}},
                             {'stop':'Fixture timed out','response_variable':'accent_result'}]},
                    {'event':'pilot_fixture_zone_button','event_data':{'kind':'accent','selector':'native_zone_00'}},
                    {'action':'input_boolean.turn_on','target':{'entity_id':'input_boolean.fixture_accent_timeout'}},
                    {'variables':{'accent_result':{'pilotsuite_accent':'scene_requested'}}},
                    {'stop':'Fixture accepted','response_variable':'accent_result'}]},
                'habitus_zone_einschalten':{'alias':'Fixture Start Zone','sequence':[
                    {'event':'pilot_fixture_zone_button','event_data':{'kind':'start','selector':'{{ zone }}'}}]},
                'habitus_alle_lichter_aus':{'alias':'Fixture Lights Off','sequence':[
                    {'event':'pilot_fixture_zone_button','event_data':{'kind':'lights_off','selector':'{{ scope }}'}}]},
            })
            for room in ('first','second'):
                config['script'][f'habitus_native_zone_00_{room}_akzentlicht_start']={
                    'alias':f'Fixture Accent {room}', 'sequence':[
                    {'event':'pilot_fixture_zone_button','event_data':{'kind':'accent','selector':room}},
                    {'variables':{'accent_result':{'pilotsuite_accent':'scene_requested'}}},
                    {'stop':'Fixture accepted','response_variable':'accent_result'}]}
            config['input_boolean']['fixture_accent_timeout']={'name':'Fixture Accent Timeout','initial':False}
            config['input_boolean']['fixture_dashboard_toggle']={'name':'Fixture Dashboard Toggle','initial':False}
            config['automation'].append({'id':'pilot_fixture_toggle_rule','alias':'Fixture Toggle Rule',
                'triggers':[{'trigger':'state','entity_id':'input_boolean.fixture_dashboard_toggle','to':'on'}],
                'actions':[{'event':'pilot_protocol_light_candidate','event_data':{'path':'dashboard-toggle'}}]})
            config['input_number']['fixture_dashboard_lux']={'name':'Fixture Dashboard Lux','min':0,'max':200,
                'step':1,'initial':45,'unit_of_measurement':'Lux'}
            for i in range(2):
                config['automation'].append({'id':f'pilot_shared_lux_rule_{i}','alias':f'Fixture Shared Rule {i+1}',
                    'triggers':[{'trigger':'numeric_state','entity_id':f'sensor.fixture_dashboard_lux_{i}',
                                 'below':'input_number.fixture_dashboard_lux'}],
                    'actions':[{'event':'pilot_protocol_light_candidate','event_data':{'path':f'dashboard-lux-{i}'}}]})
            config['scene']=[{'id':'pilot_native_scene_fixture','name':'Native Scene Fixture',
                              'entities':{'light.native_light_0':'off'}}]
            config['automation'].append({'id':'pilot_native_brain_fixture','alias':'Pilot Native Brain Fixture',
                'triggers':[{'trigger':'state','entity_id':'binary_sensor.native_brain_probe','from':'off','to':'on'}],
                'actions':[{'event':f'pilot_fixture_brain_step_{i}'} for i in range(9)]+[
                    {'action':'light.turn_off','target':{'entity_id':"{{ 'light.native_light_' ~ '0' }}"}}]})
            config['automation'].append({'id':'pilot_native_topology_fixture','alias':'Pilot Native Topology Fixture',
                'triggers':[{'trigger':'time','at':'13:37:00'},{'trigger':'event','event_type':'pilot_topology_unfired'}],
                'actions':[{'choose':[{'conditions':[{'condition':'state','entity_id':'binary_sensor.native_presence_0','state':'off'}],
                    'sequence':[{'action':'light.turn_off','target':{'entity_id':'light.native_light_1'}}]}],
                    'default':[{'action':'scene.turn_on','target':{'entity_id':'scene.native_scene_fixture'}}]}]})
            config['automation'].append({'id':'pilot_fixture_yaml_rule','alias':'Fixture Editable YAML',
                'triggers':[{'trigger':'event','event_type':'pilot_yaml_unfired'}],
                'actions':[{'event':'pilot_yaml_sentinel'}]})
            # Exercise the larger-zone path with loaded but inactive fixture automations.
            for index in range(35):
                config['automation'].append({'id':f'pilot_native_brain_unfired_{index}',
                    'alias':f'Pilot Native Unfired {index}',
                    'triggers':[{'trigger':'event','event_type':f'pilot_never_fired_{index}'}],
                    'actions':[{'event':'pilot_never_fired_sentinel'}]})
        if trace_test:
            config['automation'].append({
                'id':'pilot_trace_fixture','alias':'Pilot Trace Fixture',
                'triggers':[{'trigger':'state','entity_id':'binary_sensor.protocol_presence','from':'off','to':'on'}],
                'actions':[{'event':'pilot_trace_fixture_sentinel','event_data':{'raw_marker':'discard-this-fixture-marker'}}],
            })
        if browser_test:
            Path(temp,'automation'+'s.yaml').write_text(json.dumps(config['automation']))
            Path(temp,'configuration.yaml').write_text('automation: !include automations.yaml\n')
        try:
            assert await async_from_config_dict(config,hass) is hass
            if native_test:
                user=await hass.auth.async_create_user('isolated-browser-user',group_ids=[GROUP_ID_ADMIN])
                refresh=await hass.auth.async_create_refresh_token(user,client_id=f'http://127.0.0.1:{port}/')
            else:
                user=await hass.auth.async_create_system_user('isolated-pilotsuite',group_ids=[GROUP_ID_ADMIN])
                refresh=await hass.auth.async_create_refresh_token(user)
            browser=None
            if browser_test:
                from secrets import token_urlsafe
                provider=next(p for p in hass.auth.auth_providers if p.type=='homeassistant')
                username='isolated-webkit'
                password=token_urlsafe(24)
                await provider.async_add_auth(username,password)
                credential=await provider.async_get_or_create_credentials({'username':username})
                await hass.auth.async_link_user(user,credential)
                # The disposable lab does not test onboarding, only native credential login.
                if (onboarding:=hass.data.get('onboarding')) is not None:
                    onboarding.onboarded=True
                browser={'username':username,'password':password}
            token=hass.auth.async_create_access_token(refresh)
            events=[]
            @callback
            def observed_branch(event):
                events.append(event.data['path'])
            hass.bus.async_listen('pilot_protocol_light_candidate',observed_branch)
            percent_events=[]
            end_events=[]
            @callback
            def observed_percent(event):
                percent_events.append(event.context.id)
            hass.bus.async_listen('pilot_protocol_percent_changed',observed_percent)
            @callback
            def observed_end(event):
                end_events.append(event.context.id)
            hass.bus.async_listen('pilot_protocol_zone_end',observed_end)
            hass.states.async_set('sensor.protocol_test_lux','60',{'unit_of_measurement':'lx','device_class':'illuminance'})
            if native_test:
                # Claim the entity ID in the registry before setting its state;
                # Core otherwise treats that ID as occupied by another entity.
                lux=entity_registry.async_get(hass).async_get_or_create('sensor','protocol_test','protocol_native_lux',
                                                                         suggested_object_id='protocol_native_lux')
                assert lux.entity_id=='sensor.protocol_native_lux'
                hass.states.async_set(lux.entity_id,'150',{'device_class':'illuminance','unit_of_measurement':'lx'})
            if browser_test:
                dashboard_sensors=[]
                for i in range(2):
                    row=entity_registry.async_get(hass).async_get_or_create('sensor','protocol_test',f'fixture_dashboard_lux_{i}',
                        suggested_object_id=f'fixture_dashboard_lux_{i}')
                    dashboard_sensors.append(row.entity_id)
                    hass.states.async_set(row.entity_id,'150',{'device_class':'illuminance','unit_of_measurement':'lx'})
            await hass.async_start();await hass.async_block_till_done()
            if browser_test:
                # The ephemeral loopback port is deliberate; avoid the unrelated
                # native HTTP migration confirmation overlay in this UI fixture.
                from homeassistant.components.http.config import async_get_and_load_store
                http_store=await async_get_and_load_store(hass)
                if http_store.pending is not None:
                    await http_store.async_promote_pending()

            if native_test:
                assert component in hass.config.components and component in hass.data,'native companion failed to load'
            await check_threshold(hass,events)
            area=area_registry.async_get(hass).async_create('Protocol Room')
            registry=entity_registry.async_get(hass)
            source=registry.async_get_or_create('binary_sensor','protocol_test','presence',
                                               suggested_object_id='protocol_presence')
            registry.async_update_entity(source.entity_id,area_id=area.id)
            hass.states.async_set(source.entity_id,'on',{'device_class':'occupancy'})
            native=[]
            native_lux={}
            native_end={}
            if native_test:
                labels=label_registry.async_get(hass)
                ancestor=labels.async_create('Habitus Zone').label_id
                for number in range(13):
                    tag=labels.async_create(f'Native Zone {number:02}').label_id
                    native_area=area_registry.async_get(hass).async_create(f'Native Zone {number:02}',labels={tag})
                    anchor=registry.async_get_or_create('binary_sensor','protocol_test',f'native_presence_{number}',
                                                        suggested_object_id=f'native_presence_{number}')
                    light=registry.async_get_or_create('light','protocol_test',f'native_light_{number}',
                                                       suggested_object_id=f'native_light_{number}')
                    registry.async_update_entity(anchor.entity_id,area_id=native_area.id,labels={tag,ancestor})
                    registry.async_update_entity(light.entity_id,area_id=native_area.id,labels={tag})
                    hass.states.async_set(anchor.entity_id,'on',{'device_class':'occupancy'})
                    hass.states.async_set(light.entity_id,'off',{'supported_features':0})
                    native.append({'anchor':anchor.entity_id,'light':light.entity_id})
                    if number==0:
                        grant_tag=labels.async_create('PilotSuite Control').label_id
                        assert grant_tag=='pilotsuite_control'
                        helper=registry.async_get_entity_id('input_number','input_number','protocol_native_lux')
                        rule=registry.async_get_entity_id('automation','automation','protocol_native_lux')
                        assert helper and rule
                        registry.async_update_entity(lux.entity_id,area_id=native_area.id,labels={tag})
                        registry.async_update_entity(rule,area_id=native_area.id,labels={tag})
                        registry.async_update_entity(helper,area_id=native_area.id,labels={tag,grant_tag})
                        native_lux={'anchor':anchor.entity_id,'helper':helper,'rule':rule,'user':user.id}
                        end_tag=labels.async_create('PilotSuite Zone End').label_id
                        assert end_tag=='pilotsuite_zone_end'
                        end_script=registry.async_get_entity_id('script','script','protocol_zone_end_sentinel')
                        assert end_script=='script.protocol_zone_end_sentinel'
                        registry.async_update_entity(end_script,area_id=native_area.id,labels={tag,grant_tag,end_tag})
                        native_end={'anchor':anchor.entity_id,'script':end_script,'user':user.id}
            await hass.async_block_till_done()
            native_light_calls=[]
            zone_button_calls=[]
            @callback
            def observe_zone_button(event):
                zone_button_calls.append((event.data['kind'],event.data['selector']))
            if browser_test:hass.bus.async_listen('pilot_fixture_zone_button',observe_zone_button)
            if browser_test:
                from custom_components.pilotsuite_single_action.native import current
                anchor, light=native[0]['anchor'],native[0]['light']
                async def inert_light_on(call):
                    assert dict(call.data)=={'entity_id':light},'Unexpected non-fixture command'
                    native_light_calls.append(call.context.id)
                    hass.states.async_set(light,'on',{'supported_features':0},context=call.context)
                async def inert_light_off(call):
                    assert dict(call.data) in ({'entity_id':light},{'entity_id':[light]}),'Unexpected non-fixture command'
                    hass.states.async_set(light,'off',{'supported_features':0},context=call.context)
                hass.services.async_remove('light','turn_off')
                hass.services.async_register('light','turn_off',inert_light_off)
                rule=registry.async_get_entity_id('automation','automation','pilot_native_brain_fixture')
                zone=registry.async_get(anchor)
                tag,=zone.labels-{'habitus_zone'}
                from homeassistant.components.lovelace.const import LOVELACE_DATA
                from custom_components.pilotsuite_single_action.habitus_views import dashboard_zone_actions
                from homeassistant.components.lovelace.dashboard import LovelaceStorage
                dash=LovelaceStorage(hass,{'url_path':'habitus-zonen','id':'pilot_fixture','mode':'storage'})
                hass.data[LOVELACE_DATA].dashboards['habitus-zonen']=dash
                await dash.async_save(fixture_dashboard)
                doc=await dash.async_load(False)
                choices=dashboard_zone_actions(doc,tag,user.id)
                assert set(choices)=={'start','lights_off','soundcloud','accent'},(tag,tuple(choices))
                media_tag=labels.async_create('Sound Cloud').label_id
                assert media_tag=='sound_cloud'
                media_id='switch.sound_cloud_fixture'
                media=registry.async_get_or_create('switch','template','pilot_media_fixture',
                    suggested_object_id='sound_cloud_fixture')
                assert media.entity_id==media_id
                registry.async_update_entity(media_id,labels={media_tag})
                hass.states.async_set(media_id,'off')
                async def inert_media(call):
                    assert dict(call.data)=={'entity_id':media_id}
                    hass.states.async_set(media_id,'on' if call.service=='turn_on' else 'off',context=call.context)
                for command in ('turn_on','turn_off'):
                    hass.services.async_remove('switch',command)
                    hass.services.async_register('switch',command,inert_media)
                for i,member in enumerate(dashboard_sensors):
                    owner_zone=registry.async_get(native[i]['anchor'])
                    owner_tag,=owner_zone.labels-{'habitus_zone'}
                    registry.async_update_entity(member,area_id=owner_zone.area_id,labels={owner_tag})
                    owner=registry.async_get_entity_id('automation','automation',f'pilot_shared_lux_rule_{i}')
                    registry.async_update_entity(owner,area_id=owner_zone.area_id,labels={owner_tag})
                toggle=registry.async_get_entity_id('input_boolean','input_boolean','fixture_dashboard_toggle')
                owner=registry.async_get_entity_id('automation','automation','pilot_fixture_toggle_rule')
                registry.async_update_entity(toggle,area_id=zone.area_id)
                registry.async_update_entity(owner,area_id=zone.area_id,labels={tag})
                helper=registry.async_get_entity_id('input_number','input_number','fixture_dashboard_lux')
                assert helper=='input_number.fixture_dashboard_lux'
                registry.async_update_entity(helper,area_id=zone.area_id)

                for entity,_ in choices.values():
                    if entity.startswith('switch.'):continue
                    entry=registry.async_get(entity)
                    assert entry and entry.platform=='script',(entity,entry)
                    state=hass.states.get(entity)
                    assert state and state.state=='off',(entity,state)

                registry.async_update_entity(rule,labels={tag})
                editable=registry.async_get_entity_id('automation','automation','pilot_fixture_yaml_rule')
                registry.async_update_entity(editable,labels={tag})

                topology=registry.async_get_entity_id('automation','automation','pilot_native_topology_fixture')
                registry.async_update_entity(topology,labels={tag})
                for index in range(35):
                    extra=registry.async_get_entity_id('automation','automation',f'pilot_native_brain_unfired_{index}')
                    registry.async_update_entity(extra,labels={tag})
                for index in range(260):
                    extra=registry.async_get_or_create('sensor','protocol_test',f'brain_zone_bulk_{index}',
                        suggested_object_id=f'brain_zone_bulk_{index}')
                    registry.async_update_entity(extra.entity_id,labels={tag})
                    hass.states.async_set(extra.entity_id,'1')
                sensor=registry.async_get_or_create('binary_sensor','protocol_test','native_brain_probe',
                    suggested_object_id='native_brain_probe')
                registry.async_update_entity(sensor.entity_id,labels={tag})
                hass.states.async_set(sensor.entity_id,'off',{'friendly_name':'Native Brain Probe'})
                await hass.async_block_till_done()
                hass.states.async_set(sensor.entity_id,'on',{'friendly_name':'Native Brain Probe'})
                await hass.async_block_till_done()
                from homeassistant.components.recorder import get_instance
                thermometer=registry.async_get_or_create('sensor','protocol_test','native_brain_temperature',
                    suggested_object_id='native_brain_temperature')
                registry.async_update_entity(thermometer.entity_id,area_id=zone.area_id,labels={tag})
                for sample in ('17.25','unavailable','18.75'):
                    hass.states.async_set(thermometer.entity_id,sample,{'friendly_name':'Native Brain Temperature',
                        'device_class':'temperature','unit_of_measurement':'°C'})
                    await hass.async_block_till_done()
                    await get_instance(hass).async_block_till_done()
                from homeassistant.components.trace.util import async_get_trace, async_list_traces
                trace_key='automation.pilot_native_brain_fixture'
                traced=await async_list_traces(hass,'automation',trace_key)
                detail=await async_get_trace(hass,trace_key,traced[0]['run_id'])
                _fields=detail.get('trace',{})
                from custom_components.pilotsuite_single_action.brain_provenance import resolved_step_targets
                assert resolved_step_targets(_fields[detail['last_step']],lambda entity:entity==light)==(light,)
                # Replace only the isolated Core service; no real light entities are loaded.
                hass.services.async_remove('light','turn_on')
                hass.services.async_register('light','turn_on',inert_light_on)
                binding,_=current(hass,anchor,light)
                decisions=hass.data[component]
                await hass.async_add_executor_job(decisions._ledger.change,'grant',decisions._key(user.id,binding,'turn_on'))
                from custom_components.pilotsuite_single_action.scene_scope import native_scene
                scene=registry.async_get_entity_id('scene','homeassistant','pilot_native_scene_fixture')
                role=labels.async_create('PilotSuite Zone Scene').label_id
                registry.async_update_entity(scene,area_id=zone.area_id,labels={tag,role,'pilotsuite_control'})
                await hass.async_block_till_done()
                scene_bound,_,_=native_scene(hass,anchor,scene,user)
                lux_bound,_=current(hass,anchor,native_lux['helper'])
                for bound,action in ((scene_bound,'turn_on'),(lux_bound,'set_lux')):
                    await hass.async_add_executor_job(decisions._ledger.change,'grant',decisions._key(user.id,bound,action))
            received=[]
            if trace_test:
                @callback
                def observed_trace(event):
                    received.append(event.event_type)
                hass.bus.async_listen('pilot_trace_fixture_sentinel',observed_trace)
            temperature = None
            if history_test:
                from homeassistant.components.recorder import get_instance
                temperature = registry.async_get_or_create('sensor','protocol_test','temperature',
                    suggested_object_id='protocol_temperature')
                registry.async_update_entity(temperature.entity_id,area_id=area.id)
                for value in ('17.25','unavailable','18.75'):
                    hass.states.async_set(temperature.entity_id,value,{'device_class':'temperature',
                        'unit_of_measurement':'°C','private_fixture_marker':'must not be exposed'})
                    await hass.async_block_till_done()
                    await get_instance(hass).async_block_till_done()
            reply({'port':port,'token':token,'source':source.entity_id,'area':area.id,'version':__version__,
                   'threshold_readback':True,'native':native,'browser':browser,'native_lux':native_lux,'native_end':native_end,
                   **({'temperature':temperature.entity_id} if history_test else {})})
            while line:=await asyncio.to_thread(sys.stdin.readline):
                data=json.loads(line)
                if data=={'operation':'stop'}:
                    reply({'stopping':True});break
                if browser_test and data=={'operation':'native_brain_sensor_only'}:
                    hass.states.async_set(thermometer.entity_id,'19.75',{'friendly_name':'Native Brain Temperature',
                        'device_class':'temperature','unit_of_measurement':'°C'})
                    await hass.async_block_till_done()
                    reply({'native_brain_sensor_only':True});continue
                if browser_test and data=={'operation':'native_brain_trigger'}:
                    hass.states.async_set(sensor.entity_id,'off',{'friendly_name':'Native Brain Probe'})
                    await hass.async_block_till_done()
                    hass.states.async_set(sensor.entity_id,'on',{'friendly_name':'Native Brain Probe'})
                    await hass.async_block_till_done()
                    reply({'native_brain_trigger':True});continue
                if browser_test and data=={'operation':'dashboard_toggle_audit'}:
                    await hass.async_block_till_done()
                    reply({'toggle_audit':True,'value':hass.states.get('input_boolean.fixture_dashboard_toggle').state,
                           'runs':events.count('dashboard-toggle')});continue
                if browser_test and data=={'operation':'dashboard_threshold_audit'}:
                    await hass.async_block_till_done()
                    before=[event for event in events if event.startswith('dashboard-lux-')]
                    for member in dashboard_sensors:
                        hass.states.async_set(member,'50',{'device_class':'illuminance','unit_of_measurement':'lx'})
                    await hass.async_block_till_done()
                    reply({'threshold_audit':True,'value':hass.states.get('input_number.fixture_dashboard_lux').state,
                           'before':before,'after':sorted(event for event in events if event.startswith('dashboard-lux-'))});continue
                if browser_test and data=={'operation':'native_zone_button_audit'}:
                    await hass.async_block_till_done()
                    reply({'buttons':zone_button_calls});continue
                if browser_test and data=={'operation':'native_light_audit'}:
                    await hass.async_block_till_done()
                    dummy=hass.states.get(native[0]['light'])
                    reply({'native_light_calls':len(native_light_calls),'matching_readback':
                           len(native_light_calls)==1 and dummy.state=='on' and dummy.context.id==native_light_calls[0]})
                    continue
                if native_test and data=={'operation':'native_lux_audit'}:
                    await hass.async_block_till_done()
                    reply({'native_crossing':events.count('native-crossing')});continue
                if native_test and data=={'operation':'link_native_percent'}:
                    registry_helper=registry.async_get_entity_id('input_number','input_number','protocol_native_percentage')
                    owner=registry.async_get_entity_id('automation','automation','protocol_native_percentage')
                    assert registry_helper=='input_number.protocol_native_percentage' and owner
                    base=registry.async_get(native[0]['anchor'])
                    tag,=base.labels-{'habitus_zone'}
                    room=area_registry.async_get(hass).async_create('Native Zone 00 Subroom',labels={tag})
                    role=label_registry.async_get(hass).async_create('PilotSuite Light Target Percent').label_id
                    assert role=='pilotsuite_light_target_percent'
                    registry.async_update_entity(registry_helper,area_id=room.id,labels={tag,role,'pilotsuite_control'})
                    registry.async_update_entity(owner,area_id=room.id,labels={tag})
                    await hass.async_block_till_done()
                    reply({'helper':registry_helper,'rule':owner,'baseline':len(percent_events)});continue
                if native_test and data=={'operation':'native_percent_audit'}:
                    await hass.async_block_till_done()
                    reply({'percent_events':len(percent_events)});continue
                if native_test and data=={'operation':'native_zone_end_audit'}:
                    await hass.async_block_till_done()
                    reply({'end_events':len(end_events)});continue
                if set(data)!={'operation','value'} or data['operation']!='source' or data['value'] not in ('on','off','unavailable',None):
                    raise ValueError('Unsupported disposable fixture operation')
                if data['value'] is not None:
                    hass.states.async_set(source.entity_id,data['value'],{'device_class':'occupancy'})
                await hass.async_block_till_done()
                reply({'settled':True,**({'sentinel_count':len(received)} if trace_test else {})})
        finally:
            await hass.async_stop()


if __name__=='__main__':asyncio.run(main())

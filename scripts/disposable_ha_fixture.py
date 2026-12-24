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
        wiki_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-wiki-nav']
        zone_history_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-zone-history']
        reconnect_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-reconnect']
        metric_order_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-metric-order']
        sensor_report_times_test = metric_order_test or sys.argv[1:] == ['--native-browser','--native-app-host','--native-sensor-report-times']
        sensor_comparison_test = sensor_report_times_test or sys.argv[1:] == ['--native-browser','--native-app-host','--native-sensor-comparison']
        offmap_original_test = sys.argv[1:] in (['--native-browser','--native-offmap-original'],['--native-browser','--native-app-host','--native-offmap-original'])
        handoff_app_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-handoff-app']
        app_host_test = handoff_app_test or sensor_comparison_test or sys.argv[1:] == ['--native-browser','--native-app-host'] or offmap_original_test and '--native-app-host' in sys.argv
        browser_test = offmap_original_test or app_host_test or wiki_test or zone_history_test or reconnect_test or sys.argv[1:] in (['--native-browser'], ['--native-browser','--native-sidebar'])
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
            config['timer']['native_brain_fixture']={'duration':'00:03:00'}
            def accent_button(script):
                return {'type':'button','name':'Akzentlicht ein','tap_action':
                        {'action':'perform-action','perform_action':script}}
            def room_link(path):
                return {'type':'button','tap_action':{'action':'navigate','navigation_path':'/habitus-zonen/'+path}}
            def scene_button(entity):
                return {'type':'button','tap_action':{'action':'perform-action','perform_action':'scene.turn_on',
                         'target':{'entity_id':entity}}}
            fixture_dashboard={'views':[
                {'path':'native_zone_00','title':'Fixture Zone','cards':[{'type':'tile','entity':'sensor.native_zone_00_temperatur'},{'type':'tile','entity':'sensor.native_zone_00_luftfeuchtigkeit'},{'type':'tile','entity':'input_number.fixture_dashboard_lux'},{'type':'tile','entity':'input_boolean.fixture_dashboard_toggle'},{'type':'tile','entity':'switch.sound_cloud_fixture'},accent_button('script.habitus_native_zone_00_akzentlicht_start'),room_link('native_zone_00-first'),room_link('native_zone_00-second')]},
                {'path':'native_zone_00-first','title':'Fixture Subroom One','subview':True,
                 'back_path':'/habitus-zonen/native_zone_00',
                 'cards':[{'type':'tile','entity':'sensor.native_zone_00_partroom_temperature'},accent_button('script.habitus_native_zone_00_first_akzentlicht_start'),scene_button('scene.native_room_scene_fixture')]},
                {'path':'native_zone_00-second','title':'Fixture Subroom Two','subview':True,
                 'back_path':'/habitus-zonen/native_zone_00',
                 'cards':[accent_button('script.habitus_native_zone_00_second_akzentlicht_start')]},
                {'path':'native_zone_01','cards':[{'type':'tile','entity':'switch.sound_cloud_fixture'},scene_button('scene.native_other_scene_fixture')]},
                {'path':'fixture-config','title':'Fixture Settings','subview':True,
                 'back_path':'/habitus-zonen/native_zone_00','cards':[
                    {'type':'shortcut','label':'Zone ein','tap_action':{
                        'action':'perform-action','perform_action':'script.habitus_zone_einschalten',
                        'data':{'zone':'native_zone_00'}}},
                    {'type':'shortcut','label':'Alle Lichter aus','tap_action':{
                        'action':'perform-action','perform_action':'script.habitus_alle_lichter_aus',
                        'data':{'scope':'native_zone_00'}}}]}
            ]}
            if zone_history_test:
                fixture_dashboard['views'][0]['cards'] += [{'type':'tile','entity':f'sensor.native_zone_00_{suffix}'} for suffix in ('helligkeit','raumausleuchtung')]
        if native_test:
            config[component]={'native_zones':True}
            if '--native-sidebar' in sys.argv:config[component]['native_sidebar']=True
            if wiki_test:config[component]['native_http_origin']=f'http://127.0.0.1:{port}'
            config['script']={'protocol_zone_end_sentinel':{'alias':'Disposable Zone End',
                'sequence':[{'event':'pilot_protocol_zone_end'}]}}
            config['input_boolean']['protocol_manual_mode']={'name':'Native manual mode fixture','initial':False}
            config['input_number']['protocol_native_lux']={'name':'Native Lux fixture','min':0,'max':200,
                'step':1,'initial':40,'unit_of_measurement':'lx'}
            config['automation'].append({'id':'protocol_native_lux','alias':'Disposable Native Lux',
                'triggers':[{'trigger':'numeric_state','entity_id':'sensor.protocol_native_lux',
                             'below':'input_number.protocol_native_lux'}],
                'actions':[{'event':'pilot_protocol_light_candidate','event_data':{'path':'native-crossing'}}]})
            # Separate literal top-level Lux condition, never executed by this fixture.
            config['input_number']['protocol_condition_lux']={'name':'Native Lux condition fixture','min':0,'max':200,
                'step':1,'initial':25,'unit_of_measurement':'lx'}
            config['automation'].append({'id':'protocol_condition_lux','alias':'Disposable Native Lux Condition',
                'triggers':[{'trigger':'event','event_type':'pilot_protocol_never_trigger_lux_condition'}],
                'conditions':[{'condition':'numeric_state','entity_id':'sensor.protocol_native_lux',
                               'below':'input_number.protocol_condition_lux'}],
                'actions':[{'event':'pilot_protocol_never_execute_lux_condition'}]})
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
            config['input_boolean']['fixture_mood_preference']={'name':'Fixture Mood Preference','initial':False}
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
                              'entities':{'light.native_light_0':'off'}},
                             {'id':'pilot_room_scene_fixture','name':'Native Room Scene Fixture',
                              'entities':{'light.native_light_0':'off'}},
                             {'id':'pilot_other_scene_fixture','name':'Native Other Scene Fixture',
                              'entities':{'light.native_light_1':'off'}}]
            config['automation'].append({'id':'pilot_night_timer_fixture','alias':'ZZZ Pilot Night Timer Fixture',
                'triggers':[{'trigger':'event','event_type':'pilot_not_triggered'}],
                'actions':[{'action':'timer.start','target':{'entity_id':'timer.native_brain_fixture'}}]})
            config['automation'].append({'id':'pilot_night_shared_timer_fixture','alias':'ZZZ Pilot Shared Timer Fixture',
                'triggers':[{'trigger':'event','event_type':'pilot_not_triggered_shared'}],
                'actions':[{'action':'timer.start','target':{'entity_id':'timer.native_brain_fixture'}}]})
            config['automation'].append({'id':'pilot_native_brain_fixture','alias':'Pilot Native Brain Fixture',
                'triggers':[{'trigger':'state','entity_id':'binary_sensor.native_brain_probe','from':'off','to':'on'}],
                'actions':[{'event':f'pilot_fixture_brain_step_{i}'} for i in range(9)]+[
                    {'action':'light.turn_off','target':{'entity_id':"{{ 'light.native_light_' ~ '0' }}"}}]})
            config['automation'].append({'id':'pilot_native_older_trace','alias':'Fixture Older Brain Trace',
                'triggers':[{'trigger':'state','entity_id':'binary_sensor.native_brain_older_probe','from':'off','to':'on'}],
                'actions':[{'action':'light.turn_off','target':{'entity_id':'light.native_light_0'}}]})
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
            if reconnect_test:
                # Explicit test-only transport outage. Refuse only new WS
                # upgrades on this disposable loopback HTTP server; never
                # replace the native authentication or protocol implementation.
                from aiohttp import web
                from homeassistant.components.http.server import HomeAssistantHTTP
                reconnect_blocked=False
                reconnect_attempt=asyncio.Event()
                @web.middleware
                async def reconnect_gate(request,handler):
                    if reconnect_blocked and request.path=='/api/websocket':
                        reconnect_attempt.set()
                        raise web.HTTPServiceUnavailable()
                    return await handler(request)
                original_start=HomeAssistantHTTP.start
                async def start_with_gate(server):
                    server.app.middlewares.append(reconnect_gate)
                    await original_start(server)
                HomeAssistantHTTP.start=start_with_gate
            assert await async_from_config_dict(config,hass) is hass
            if app_host_test:
                # Genuine frontend host; test harness mocks only the isolated
                # Supervisor metadata/ingress transport, never household access.
                from homeassistant.components import frontend
                fixture_app_slug='0d79c5e8_pilotsuite' if handoff_app_test else 'fixture_pilot_app'
                frontend.async_register_built_in_panel(hass,'app',frontend_url_path=fixture_app_slug,
                    sidebar_title='Fixture PilotSuite App',sidebar_icon='mdi:brain',require_admin=True,
                    config={'addon':fixture_app_slug},update=True)
                if handoff_app_test:
                    assert frontend.async_panel_exists(hass,'pilotsuite-zone')
                    handoff_panel=hass.data[frontend.DATA_PANELS]['pilotsuite-zone']
                    assert handoff_panel.show_in_sidebar and handoff_panel.require_admin
                    handoff_panel_config=dict(handoff_panel.config)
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
                    native.append({'anchor':anchor.entity_id,'light':light.entity_id,
                                   'visual_id':'registry:'+anchor.id})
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
                        condition_helper=registry.async_get_entity_id('input_number','input_number','protocol_condition_lux')
                        condition_rule=registry.async_get_entity_id('automation','automation','protocol_condition_lux')
                        assert condition_helper and condition_rule
                        registry.async_update_entity(condition_rule,area_id=native_area.id,labels={tag})
                        registry.async_update_entity(condition_helper,area_id=native_area.id,labels={tag,grant_tag})
                        native_lux.update(condition_helper=condition_helper,condition_rule=condition_rule,sensor=lux.entity_id)
                        manual_tag=labels.async_create('PilotSuite Manual Lighting').label_id
                        assert manual_tag=='pilotsuite_manual_lighting'
                        manual_helper=registry.async_get_entity_id('input_boolean','input_boolean','protocol_manual_mode')
                        assert manual_helper
                        registry.async_update_entity(manual_helper,area_id=native_area.id,labels={tag,grant_tag,manual_tag})
                        registry.async_update_entity(light.entity_id,labels={tag,manual_tag})
                        native_lux.update(manual_helper=manual_helper,manual_light=light.entity_id)
                        end_tag=labels.async_create('PilotSuite Zone End').label_id
                        assert end_tag=='pilotsuite_zone_end'
                        end_script=registry.async_get_entity_id('script','script','protocol_zone_end_sentinel')
                        assert end_script=='script.protocol_zone_end_sentinel'
                        registry.async_update_entity(end_script,area_id=native_area.id,labels={tag,grant_tag,end_tag})
                        native_end={'anchor':anchor.entity_id,'script':end_script,'user':user.id}
                if wiki_test:
                    update=registry.async_get_or_create('update','hassio','0d79c5e8_pilotsuite_version_latest',
                                                        suggested_object_id='fixture_renamed_update')
                    hass.states.async_set(update.entity_id,'on',{'installed_version':'0.1.0-alpha.135',
                        'latest_version':'0.1.0-alpha.999','in_progress':False})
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
                for index in range(1,8):
                    inventory_light=registry.async_get_or_create('light','protocol_test',f'pilot_inventory_light_{index}',
                        suggested_object_id=f'native_inventory_light_{index}')
                    registry.async_update_entity(inventory_light.entity_id,area_id=zone.area_id,labels={tag})
                    hass.states.async_set(inventory_light.entity_id,'off',
                        {'friendly_name':f'ZZ Fixture Leuchte {index}','supported_features':0})
                outlet_zone=registry.async_get(native[1]['anchor'])
                outlet_tag,=outlet_zone.labels-{'habitus_zone'}
                for suffix,device_class in (('socket','outlet'),('relay','switch')):
                    plug=registry.async_get_or_create('switch','protocol_test',f'pilot_search_{suffix}_fixture',
                        suggested_object_id=f'native_search_{suffix}_fixture')
                    registry.async_update_entity(plug.entity_id,area_id=outlet_zone.area_id,labels={outlet_tag})
                    hass.states.async_set(plug.entity_id,'off',
                        {'friendly_name':f'ZZ Fixture {suffix.title()} Search','device_class':device_class,'supported_features':0})
                from homeassistant.components.vacuum import VacuumEntityFeature
                vacuum=registry.async_get_or_create('vacuum','protocol_test','pilot_native_vacuum',
                    suggested_object_id='native_vacuum_fixture')
                registry.async_update_entity(vacuum.entity_id,area_id=zone.area_id,labels={tag})
                vacuum_attrs={'friendly_name':'Native Vacuum Fixture','supported_features':int(VacuumEntityFeature.RETURN_HOME)}
                hass.states.async_set(vacuum.entity_id,'docked',vacuum_attrs)
                vacuum_submissions=[]
                async def inert_vacuum(call):
                    assert dict(call.data)=={'entity_id':vacuum.entity_id}
                    vacuum_submissions.append(call.service)
                    hass.states.async_set(vacuum.entity_id,'returning',vacuum_attrs,context=call.context)
                hass.services.async_register('vacuum','return_to_base',inert_vacuum)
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
                fixture_role=labels.async_create('Fixture').label_id
                assert fixture_role=='fixture'
                speaker=registry.async_get_or_create('media_player','sonos','pilot_fixture_speaker',
                    suggested_object_id='native_sonos_fixture')
                registry.async_update_entity(speaker.entity_id,area_id=zone.area_id,labels={tag,media_tag,fixture_role})
                hass.states.async_set(speaker.entity_id,'playing')
                overview_window=registry.async_get_or_create('binary_sensor','protocol_test','pilot_fixture_window',
                    suggested_object_id='native_zone_window')
                registry.async_update_entity(overview_window.entity_id,area_id=zone.area_id,labels={tag})
                hass.states.async_set(overview_window.entity_id,'off',{'device_class':'window'})
                ambiguous_window=registry.async_get_or_create('binary_sensor','protocol_test','pilot_fixture_unassigned_window',
                    suggested_object_id='native_unassigned_window')
                hass.states.async_set(ambiguous_window.entity_id,'on',{'device_class':'window'})
                peer_speaker=registry.async_get_or_create('media_player','sonos','pilot_fixture_peer_speaker',
                    suggested_object_id='native_sonos_peer')
                hass.states.async_set(peer_speaker.entity_id,'idle',{'group_members':[peer_speaker.entity_id],'friendly_name':'Fixture Sonos Bad'})
                thermostat=registry.async_get_or_create('climate','protocol_test','pilot_fixture_thermostat',
                    suggested_object_id='native_thermostat_fixture')
                registry.async_update_entity(thermostat.entity_id,area_id=zone.area_id,labels={tag})
                thermostat_data={'friendly_name':'Fixture Thermostat','supported_features':3,
                                 'temperature':20,'current_temperature':19,'min_temp':10,'max_temp':30,
                                 'target_temp_step':0.5,'hvac_action':'idle'}
                hass.states.async_set(thermostat.entity_id,'heat',thermostat_data)
                temperature_calls=[]
                async def inert_temperature(call):
                    assert dict(call.data)=={'entity_id':thermostat.entity_id,'temperature':22.5},dict(call.data)
                    temperature_calls.append(call.data['temperature'])
                    hass.states.async_set(thermostat.entity_id,'heat',thermostat_data|{'temperature':22.5},context=call.context)
                hass.services.async_register('climate','set_temperature',inert_temperature)
                fixture_timer=registry.async_get('timer.native_brain_fixture')
                assert fixture_timer is not None
                registry.async_update_entity(fixture_timer.entity_id,labels={tag})
                fixture_timer_rule=registry.async_get_entity_id('automation','automation','pilot_night_timer_fixture')
                registry.async_update_entity(fixture_timer_rule,labels={tag})
                fixture_shared_timer_rule=registry.async_get_entity_id('automation','automation','pilot_night_shared_timer_fixture')
                registry.async_update_entity(fixture_shared_timer_rule,labels={tag})
                assert hass.states.get(fixture_timer.entity_id).state=='idle'

                media_calls=[]
                async def inert_media(call):
                    assert dict(call.data)=={'entity_id':media_id}
                    media_calls.append(call.service)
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
                dynamic=labels.async_create('PilotSuite Light Dynamic').label_id
                mood=labels.async_create('PilotSuite Light Mood').label_id
                mood_helper=registry.async_get_entity_id('input_boolean','input_boolean','fixture_mood_preference')
                registry.async_update_entity(mood_helper,area_id=zone.area_id,labels={tag,grant_tag,mood})
                registry.async_update_entity(toggle,area_id=zone.area_id,labels={tag,grant_tag,dynamic})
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
                older_rule=registry.async_get_entity_id('automation','automation','pilot_native_older_trace')
                registry.async_update_entity(older_rule,labels={tag})
                older=registry.async_get_or_create('binary_sensor','protocol_test','native_brain_older_probe',
                    suggested_object_id='native_brain_older_probe')
                registry.async_update_entity(older.entity_id,labels={tag})
                hass.states.async_set(older.entity_id,'off',{'friendly_name':'Earlier Input Sensor'})
                await hass.async_block_till_done()
                hass.states.async_set(older.entity_id,'on',{'friendly_name':'Earlier Input Sensor'})
                await hass.async_block_till_done()
                await asyncio.sleep(.02)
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
                zone_readings={}
                for kind,name,display,value in (
                    ('zone','native_zone_00_temperatur','Fixture zone temperature','20.5'),
                    ('room','native_zone_00_partroom_temperature','Fixture subroom temperature','19.5'),
                ):
                    meter=registry.async_get_or_create('sensor','protocol_test',name,suggested_object_id=name)
                    registry.async_update_entity(meter.entity_id,area_id=zone.area_id,labels={tag})
                    attrs={'friendly_name':display,'device_class':'temperature','unit_of_measurement':'°C'}
                    zone_readings[kind]=(meter.entity_id,attrs)
                    hass.states.async_set(meter.entity_id,value,attrs)
                humidity=registry.async_get_or_create('sensor','protocol_test','native_zone_00_luftfeuchtigkeit',
                    suggested_object_id='native_zone_00_luftfeuchtigkeit')
                registry.async_update_entity(humidity.entity_id,area_id=zone.area_id,labels={tag})
                humidity_attrs={'friendly_name':'Fixture zone humidity','device_class':'humidity','unit_of_measurement':'%'}
                zone_readings['humidity']=(humidity.entity_id,humidity_attrs)
                hass.states.async_set(humidity.entity_id,'48',humidity_attrs)
                if zone_history_test:
                    # Passive chart proof: one genuinely shared temperature sensor,
                    # plus an ordinary common label that must not turn a CO2 meter
                    # into someone else's zone member or a motion-learning source.
                    other=registry.async_get(native[1]['anchor'])
                    common=labels.async_create('Fixture shared metadata').label_id
                    other_tag=next(iter(other.labels-{'habitus_zone'}))
                    registry.async_update_entity(other.entity_id,labels=set(other.labels)|{common})
                    shared_temp=zone_readings['zone'][0]
                    registry.async_update_entity(shared_temp,labels={tag,other_tag})
                    for key,name,klass,unit,values in (
                        ('lux','native_zone_00_helligkeit','illuminance','lx',('30','unavailable','42')),
                        ('coverage','native_zone_00_raumausleuchtung',None,'%',('25','unavailable','55')),
                        ('co2','native_fixture_co2','carbon_dioxide','ppm',('400','unavailable','650')),
                    ):
                        meter=registry.async_get_or_create('sensor','protocol_test',name,suggested_object_id=name)
                        registry.async_update_entity(meter.entity_id,area_id=zone.area_id,labels={tag,common} if key=='co2' else {tag})
                        attrs={'friendly_name':f'Fixture zone {key}','unit_of_measurement':unit}
                        if klass:attrs['device_class']=klass
                        zone_readings[key]=(meter.entity_id,attrs)
                        for sample in values:
                            hass.states.async_set(meter.entity_id,sample,attrs)
                            await hass.async_block_till_done();await get_instance(hass).async_block_till_done()
                    for key,values in (('zone',('unavailable','21.4')),('humidity',('unavailable','53'))):
                        entity,attrs=zone_readings[key]
                        for sample in values:
                            hass.states.async_set(entity,sample,attrs)
                            await hass.async_block_till_done();await get_instance(hass).async_block_till_done()
                for index in range(7):
                    key=f'native_inventory_sensor_{index}'
                    meter=registry.async_get_or_create('sensor','protocol_test',key,suggested_object_id=key)
                    registry.async_update_entity(meter.entity_id,area_id=zone.area_id,labels={tag})
                    hass.states.async_set(meter.entity_id,str(index),{'friendly_name':f'Übersicht Fixture {index}'})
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
                for action in ('turn_on','turn_off'):
                    await hass.async_add_executor_job(decisions._ledger.change,'grant',decisions._key(user.id,binding,action))
                from custom_components.pilotsuite_single_action.scene_scope import native_scene
                scene=registry.async_get_entity_id('scene','homeassistant','pilot_native_scene_fixture')
                role=labels.async_create('PilotSuite Zone Scene').label_id
                registry.async_update_entity(scene,area_id=zone.area_id,labels={tag,role,'pilotsuite_control'})
                room_scene=registry.async_get_entity_id('scene','homeassistant','pilot_room_scene_fixture')
                foreign_scene=registry.async_get_entity_id('scene','homeassistant','pilot_other_scene_fixture')
                registry.async_update_entity(room_scene,area_id=zone.area_id)
                foreign_anchor=registry.async_get(native[1]['anchor'])
                registry.async_update_entity(foreign_scene,area_id=foreign_anchor.area_id)
                await hass.async_block_till_done()
                scene_bound,_,_=native_scene(hass,anchor,scene,user)
                lux_bound,_=current(hass,anchor,native_lux['helper'])
                for bound,action in ((scene_bound,'turn_on'),(lux_bound,'set_lux')):
                    await hass.async_add_executor_job(decisions._ledger.change,'grant',decisions._key(user.id,bound,action))
            offmap={}
            if offmap_original_test:
                from types import MappingProxyType
                from homeassistant import config_entries
                from homeassistant.const import EVENT_CALL_SERVICE
                from homeassistant.helpers import device_registry
                from custom_components.pilotsuite_single_action import native as native_module, brain_device_scope
                copied=Path(temp,'custom_components',component).resolve()
                assert all(Path(module.__file__).resolve().is_relative_to(copied) for module in (native_module,brain_device_scope))
                owner=registry.async_get(native[2]['anchor'])
                owner_tag,=owner.labels-{'habitus_zone'}
                # Genuine HA registry object, deliberately inert test-only config entry.
                fixture_entry=config_entries.ConfigEntry(data={'kind':'offmap-browser-fixture'},domain=component,
                    source=config_entries.SOURCE_IGNORE,version=1,minor_version=1,options={},subentries_data=None,
                    discovery_keys=MappingProxyType({}),title='Off-map browser fixture',unique_id='offmap-browser-fixture',
                    state=config_entries.ConfigEntryState.LOADED)
                await hass.config_entries.async_add(fixture_entry)
                devices=device_registry.async_get(hass)
                def fixture_device(name):
                    item=devices.async_get_or_create(config_entry_id=fixture_entry.entry_id,identifiers={('protocol_test',name)},name=name)
                    return devices.async_update_device(item.id,area_id=owner.area_id)
                hardware=fixture_device('Fixture Off-map Device');spare=fixture_device('Fixture Spare Device')
                def fixture_member(domain,name,value,attrs):
                    row=registry.async_get_or_create(domain,'protocol_test',name,suggested_object_id=name,
                        original_name=attrs['friendly_name'],device_id=hardware.id,config_entry=fixture_entry)
                    registry.async_update_entity(row.entity_id,labels={owner_tag})
                    hass.states.async_set(row.entity_id,value,attrs)
                    return row.entity_id
                sensors=[fixture_member('sensor',f'fixture_offmap_sensor_{i:02}',str(i),{
                    'friendly_name':f'Fixture Offmap Sensor {i:02}','device_class':'temperature','unit_of_measurement':'°C'}) for i in range(40)]
                switches=[fixture_member('switch',f'fixture_offmap_switch_{i:02}','off',{
                    'friendly_name':f'Fixture Offmap Switch {i:02}','device_class':'outlet','supported_features':0}) for i in range(5)]
                offmap={'anchor':owner.entity_id,'device_id':hardware.id,'sensor':sensors[-1],'switch':switches[-1]}
                offmap_calls=[];hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:offmap_calls.append(event.data.get('domain','?')))
                offmap_armed=False;offmap_changed=False
                original_subrooms=native_module.existing_subrooms
                async def offmap_subrooms(hass_,registry_,anchor_,listing,user_,**kwargs):
                    nonlocal offmap_armed,offmap_changed
                    value=await original_subrooms(hass_,registry_,anchor_,listing,user_,**kwargs)
                    if (offmap_armed and anchor_==owner.entity_id and 'device_original_identities' in listing
                            and not kwargs.get('settings')):
                        offmap_armed=False;offmap_changed=True
                        registry.async_update_entity(sensors[-1],device_id=spare.id)
                    return value
                native_module.existing_subrooms=offmap_subrooms
                await hass.async_block_till_done()
            comparison_fixture={}
            if sensor_comparison_test:
                from homeassistant.const import EVENT_CALL_SERVICE
                from custom_components.pilotsuite_single_action import native as comparison_native, native_sensor_comparison, sensor_comparison
                copied=Path(temp,'custom_components',component).resolve()
                assert all(Path(module.__file__).resolve().is_relative_to(copied) for module in (comparison_native,native_sensor_comparison,sensor_comparison))
                comparison_owner=registry.async_get(native[2]['anchor'])
                comparison_tag,=comparison_owner.labels-{'habitus_zone'}
                comparison_attrs={}
                def comparison_sensor(name,display,unit,value,kind='temperature'):
                    row=registry.async_get_or_create('sensor','protocol_test',name,suggested_object_id=name,
                        original_name=display,original_device_class=kind,unit_of_measurement=unit)
                    registry.async_update_entity(row.entity_id,area_id=comparison_owner.area_id,labels={comparison_tag})
                    attrs={'friendly_name':display,'device_class':kind,'unit_of_measurement':unit}
                    comparison_attrs[row.entity_id]=(value,attrs)
                    hass.states.async_set(row.entity_id,value,attrs)
                    return row.entity_id
                comparison_ref=comparison_sensor('fixture_compare_reference','Fixture Compare Reference','°C','20')
                comparison_peer=comparison_sensor('fixture_compare_peer','Fixture Compare Peer','°F','73.4')
                comparison_fixture={'anchor':comparison_owner.entity_id,'ref':comparison_ref,'peer':comparison_peer}
                if sensor_report_times_test:
                    comparison_humidity=comparison_sensor('fixture_report_humidity','Fixture Report Humidity','%','48','humidity')
                    comparison_fixture.update(humidity=comparison_humidity,owner_id=comparison_owner.id)
                    if metric_order_test:
                        comparison_lux=comparison_sensor('fixture_metric_lux','Fixture Metric Lux','lx','150','illuminance')
                        comparison_fixture.update(lux=comparison_lux)

                comparison_calls=[];hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:comparison_calls.append(event.data.get('domain','?')))
                comparison_armed=False;comparison_changed=False
                comparison_generation=0
                original_comparison_subrooms=comparison_native.existing_subrooms
                async def comparison_subrooms(hass_,registry_,anchor_,listing,user_,**kwargs):
                    nonlocal comparison_armed,comparison_changed
                    value=await original_comparison_subrooms(hass_,registry_,anchor_,listing,user_,**kwargs)
                    if comparison_armed and anchor_==comparison_owner.entity_id:
                        comparison_armed=False;comparison_changed=True
                        registry.async_update_entity(comparison_peer,labels=set())
                    return value
                comparison_native.existing_subrooms=comparison_subrooms
                await hass.async_block_till_done()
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
                   **({'offmap':offmap} if offmap_original_test else {}),
                   **({'sensor_comparison':comparison_fixture} if sensor_comparison_test else {}),
                   **({'temperature':temperature.entity_id} if history_test else {})})
            while line:=await asyncio.to_thread(sys.stdin.readline):
                data=json.loads(line)
                if data=={'operation':'stop'}:
                    reply({'stopping':True});break
                if handoff_app_test and data.get('operation')=='handoff_panel':
                    mode=data['value'];assert mode in ('visible','hidden','wrong_protocol','audit')
                    if mode!='audit':
                        config=dict(handoff_panel_config)
                        if mode=='wrong_protocol':config['pilotsuite_control_protocol']=999
                        frontend.async_register_built_in_panel(hass,'custom',frontend_url_path='pilotsuite-zone',
                            sidebar_title='PilotSuite' if mode!='hidden' else None,sidebar_icon='mdi:home-automation',
                            sidebar_default_visible=mode!='hidden',require_admin=mode!='hidden',
                            config=config,show_in_sidebar=mode!='hidden',update=True)
                        await hass.async_block_till_done()
                    current_panel=hass.data[frontend.DATA_PANELS]['pilotsuite-zone']
                    reply({'handoff_panel':mode,'visible':current_panel.show_in_sidebar,'protocol':current_panel.config['pilotsuite_control_protocol'],
                           'native_light_calls':len(native_light_calls)});continue
                if sensor_comparison_test and data.get('operation')=='native_sensor_comparison':
                    mode=data['value'];assert mode in ('arm','restore','audit','state_change','repeat_report','restore_value') or sensor_report_times_test and mode in ('attribute_change','registry_revoke','session_revoke') or metric_order_test and mode in ('metric_unknown','metric_registry_revoke')
                    if mode=='arm':
                        assert comparison_tag in registry.async_get(comparison_peer).labels
                        comparison_armed=True;comparison_changed=False
                    elif mode=='restore':
                        comparison_armed=False;comparison_changed=False
                        registry.async_update_entity(comparison_peer,labels={comparison_tag})
                        if metric_order_test:registry.async_update_entity(comparison_lux,labels={comparison_tag})
                        # Each fresh context receives a changed test report.
                        # Identical attrs only advance State.last_reported, not state_changed.
                        comparison_generation+=1
                        for entity,(raw,attrs) in comparison_attrs.items():hass.states.async_set(entity,raw,{**attrs,'fixture_generation':comparison_generation})
                    elif mode=='repeat_report':
                        # Real identical HA report: last_reported advances, last_changed
                        # and last_updated do not. No frontend or wire payload is mocked.
                        for entity in comparison_attrs:
                            old=hass.states.get(entity)
                            hass.states.async_set(entity,old.state,dict(old.attributes))
                    elif mode=='attribute_change':
                        old=hass.states.get(comparison_ref)
                        hass.states.async_set(comparison_ref,old.state,{**old.attributes,'fixture_extra_attribute':'changed'})
                    elif mode=='registry_revoke':
                        registry.async_update_entity(comparison_peer,labels=set())
                    elif metric_order_test and mode=='metric_unknown':
                        _,attrs=comparison_attrs[comparison_humidity];hass.states.async_set(comparison_humidity,'unknown',attrs)
                    elif metric_order_test and mode=='metric_registry_revoke':
                        registry.async_update_entity(comparison_lux,labels=set())
                    elif mode=='session_revoke':
                        # Revoke the real browser principal's existing refresh
                        # session, no fabricated UI authority or credential.
                        for refresh_token in list(user.refresh_tokens.values()):
                            hass.auth.async_remove_refresh_token(refresh_token)
                    elif mode=='state_change':
                        _,attrs=comparison_attrs[comparison_peer];hass.states.async_set(comparison_peer,'75.2',attrs)
                    elif mode=='restore_value':
                        raw,attrs=comparison_attrs[comparison_peer]
                        hass.states.async_set(comparison_peer,raw,{**attrs,'fixture_generation':comparison_generation})
                    await hass.async_block_till_done()
                    reply({'native_sensor_comparison':mode,'armed':comparison_armed,'changed':comparison_changed,
                           'admitted':comparison_tag in registry.async_get(comparison_peer).labels,'service_calls':len(comparison_calls),
                           'reports':{entity:hass.states.get(entity).last_reported.isoformat() for entity in comparison_attrs},
                           'changes':{entity:{field:getattr(hass.states.get(entity),field).isoformat() for field in ('last_changed','last_updated')} for entity in comparison_attrs},
                           **({'registry_ids':{entity:registry.async_get(entity).id for entity in comparison_attrs}} if sensor_report_times_test else {})});continue
                if offmap_original_test and data.get('operation')=='native_offmap_original':
                    mode=data['value'];assert mode in ('arm','restore','audit')
                    if mode=='arm':
                        assert registry.async_get(sensors[-1]).device_id==hardware.id
                        offmap_armed=True;offmap_changed=False
                    elif mode=='restore':
                        offmap_armed=False;offmap_changed=False
                        registry.async_update_entity(sensors[-1],device_id=hardware.id)
                    await hass.async_block_till_done()
                    reply({'native_offmap_original':mode,'armed':offmap_armed,'changed':offmap_changed,
                           'same_device':registry.async_get(sensors[-1]).device_id==hardware.id,'service_calls':len(offmap_calls)});continue
                if reconnect_test and data.get('operation')=='native_reconnect_gate':
                    value=data['value'];assert value in ('block','allow','await_blocked')
                    if value=='block':
                        reconnect_attempt.clear();reconnect_blocked=True
                    elif value=='allow':
                        reconnect_blocked=False
                    else:
                        await asyncio.wait_for(reconnect_attempt.wait(),timeout=15)
                    reply({'native_reconnect_gate':value,'blocked':reconnect_blocked,'attempted':reconnect_attempt.is_set()});continue
                if browser_test and data=={'operation':'native_visual_cache_ready'}:
                    # Test-only explicit official Core setup; never performed by PilotSuite.
                    from homeassistant.helpers import instance_id
                    await instance_id.async_get(hass)
                    reply({'native_visual_cache_ready':True});continue
                if browser_test and data=={'operation':'native_visual_presence_baseline'}:
                    # Inert fixture-only state feed: no service or household call.
                    for row in native:
                        hass.states.async_set(row['anchor'],'off',{'device_class':'occupancy'})
                    await hass.async_block_till_done()
                    reply({'native_visual_presence_baseline':True});continue
                if browser_test and data.get('operation')=='native_workspace_presence':
                    allowed={'off':('off',{}),'unknown':('unavailable',{}),
                             'restored':('on',{'restored':True}),'assumed':('on',{'assumed_state':True}),'on':('on',{})}
                    value,attributes=allowed[data['value']]
                    hass.states.async_set(native[0]['anchor'],value,{'device_class':'occupancy',**attributes})
                    await hass.async_block_till_done()
                    reply({'native_workspace_presence':data['value']});continue
                if browser_test and data.get('operation')=='native_workspace_reading':
                    entity,base=zone_readings[data['scope']]
                    raw,override={
                        'baseline':('20.5',{}),'humid':('53',{}),
                        'valid':('21.4',{}),'unavailable':('unavailable',{}),
                        'unit_mismatch':('71',{'unit_of_measurement':'°F'}),'assumed':('22.6',{'assumed_state':True}),
                        'restored':('22.5',{'restored':True}),'room_new':('19.8',{}),
                        'room_zero':('0',{}),'room_negative':('-0.125',{}),'room_invalid':('nonnumeric',{}),
                    }[data['value']]
                    hass.states.async_set(entity,raw,{**base,**override})
                    await hass.async_block_till_done()
                    reply({'native_workspace_reading':data['value']});continue
                if browser_test and data.get('operation')=='native_editor_rule_observation':
                    value=data['value']
                    assert value in ('on','off','unavailable','restored')
                    entity=registry.async_get_entity_id('automation','automation','pilot_fixture_yaml_rule')
                    previous=hass.states.get(entity)
                    attrs={**previous.attributes}
                    attrs.pop('restored',None)
                    if value=='restored':attrs['restored']=True
                    hass.states.async_set(entity,'on' if value=='restored' else value,attrs)
                    await hass.async_block_till_done()
                    reply({'native_editor_rule_observation':value});continue
                if browser_test and data.get('operation')=='native_brain_rule_binding':
                    assert data['value'] in ('removed','restored')
                    rule_id=registry.async_get_entity_id('automation','automation','pilot_native_brain_fixture')
                    zone_tag,=registry.async_get(native[0]['anchor']).labels-{'habitus_zone'}
                    rule_labels=set(registry.async_get(rule_id).labels)
                    if data['value']=='removed':
                        assert zone_tag in rule_labels
                        rule_labels.remove(zone_tag)
                    else:
                        assert zone_tag not in rule_labels
                        rule_labels.add(zone_tag)
                    registry.async_update_entity(rule_id,labels=rule_labels)
                    await hass.async_block_till_done()
                    reply({'native_brain_rule_binding':data['value']});continue
                if browser_test and data.get('operation')=='native_brain_test_timer':
                    entity=fixture_timer.entity_id
                    value=data['value']
                    if value=='active_without_time':
                        hass.states.async_set(entity,'active')
                    elif value=='active_invalid_time':
                        hass.states.async_set(entity,'active',{'finishes_at':'defective'})
                    else:
                        command={'active':'start','extended':'start','paused':'pause','idle':'cancel'}[value]
                        params={'entity_id':entity}
                        if value=='extended':
                            params['duration']='00:05:00'
                        await hass.services.async_call('timer',command,params,blocking=True)
                    await hass.async_block_till_done()
                    state=hass.states.get(entity)
                    reply({'native_brain_test_timer':state.state,'finishes_at':state.attributes.get('finishes_at')});continue
                if browser_test and data.get('operation')=='native_brain_sensor_observation':
                    value,extra={
                        'unavailable':('unavailable',{}),
                        'unit_mismatch':('66',{'unit_of_measurement':'°F'}),
                        'restored':('24',{'restored':True}),
                        'valid':('19.75',{}),'next':('19.9',{}),
                    }[data['value']]
                    hass.states.async_set(thermometer.entity_id,value,{'friendly_name':'Native Brain Temperature',
                        'device_class':'temperature','unit_of_measurement':'°C',**extra})
                    await hass.async_block_till_done()
                    reply({'native_brain_sensor_observation':data['value']});continue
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
                if browser_test and data.get('operation')=='native_mood_observation':
                    value,extra={
                        'on':('on',{}),'unknown':('unavailable',{}),
                        'restored':('on',{'restored':True}),'assumed':('off',{'assumed_state':True}),'off':('off',{}),
                    }[data['value']]
                    hass.states.async_set(mood_helper,value,{'friendly_name':'Fixture Mood Preference',**extra})
                    await hass.async_block_till_done()
                    reply({'native_mood_observation':data['value']});continue
                if browser_test and data=={'operation':'dashboard_toggle_audit'}:
                    await hass.async_block_till_done()
                    reply({'toggle_audit':True,'value':hass.states.get('input_boolean.fixture_dashboard_toggle').state,
                           'runs':events.count('dashboard-toggle')});continue
                if browser_test and data.get('operation')=='dashboard_threshold_peer':
                    value=data['value']
                    assert value in ('removed','restored')
                    owner=registry.async_get_entity_id('automation','automation','pilot_shared_lux_rule_1')
                    anchor=registry.async_get(native[1]['anchor'])
                    tag,=anchor.labels-{'habitus_zone'}
                    tags=set(registry.async_get(owner).labels)
                    if value=='removed':tags.remove(tag)
                    else:tags.add(tag)
                    registry.async_update_entity(owner,labels=tags)
                    await hass.async_block_till_done()
                    reply({'dashboard_threshold_peer':value,
                           'threshold':hass.states.get('input_number.fixture_dashboard_lux').state})
                    continue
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
                if browser_test and data.get('operation')=='native_thermostat_observation':
                    value=data['value']
                    attrs={
                        'running':{'current_temperature':19.5,'hvac_action':'heating'},
                        'changed':{'current_temperature':19.5,'hvac_action':'idle','temperature':21},
                        'range':{'supported_features':3,'temperature':None,'target_temp_low':18,'target_temp_high':24},
                        'reset':{},
                    }.get(value)
                    if attrs is not None:
                        hass.states.async_set(thermostat.entity_id,'heat_cool' if value=='range' else 'heat',thermostat_data|attrs)
                    await hass.async_block_till_done()
                    reply({'native_thermostat_observation':value,'calls':temperature_calls});continue
                if browser_test and data.get('operation')=='native_media_group':
                    a,b=speaker.entity_id,peer_speaker.entity_id
                    a_list,b_list={
                        'solo':([a],[b]),'partial':([a,b],[b]),'linked':([a,b],[a,b]),
                        'conflict':([a,b],[b,a]),'unknown':([],[b]),
                    }[data['value']]
                    for entity,group in ((a,a_list),(b,b_list)):
                        snapshot=hass.states.get(entity)
                        friendly='Fixture Sonos Büro' if entity==a else 'Fixture Sonos Bad'
                        attrs=dict(snapshot.attributes,group_members=group,friendly_name=friendly)
                        hass.states.async_set(entity,snapshot.state,attrs)
                    await hass.async_block_till_done()
                    reply({'native_media_group':data['value'],'calls':len(media_calls)});continue
                if browser_test and data.get('operation')=='native_window_overview':
                    value=data['value']
                    assert value in ('on','off','unavailable','restored')
                    hass.states.async_set(overview_window.entity_id,'on' if value=='restored' else value,
                        {'device_class':'window',**({'restored':True} if value=='restored' else {})})
                    await hass.async_block_till_done()
                    reply({'native_window_overview':value});continue
                if browser_test and data.get('operation')=='native_media_overview_peer':
                    value=data['value']
                    assert value in ('playing','idle')
                    hass.states.async_set(peer_speaker.entity_id,value,
                      {'friendly_name':'Fixture Sonos Bad','group_members':[peer_speaker.entity_id],'media_title':'Nicht zugeordnet'})
                    await hass.async_block_till_done()
                    reply({'native_media_overview_peer':value,'calls':len(media_calls)});continue
                if browser_test and data.get('operation')=='native_media_observation':
                    value,attributes={
                        'plain':('playing',{}),
                        'playing':('playing',{'source':'Test-Radio','media_title':'Isolierter Titel','media_artist':'Fixture',
                            'media_content_id':'https://example.invalid/never-read','friendly_name':'Fixture Sonos Büro'}),
                        'paused':('paused',{'media_title':'Alter Titel','source':'Falsche Restquelle','friendly_name':'Fixture Sonos Büro'}),
                        'assumed':('playing',{'media_title':'Nicht bestätigt','source':'Test-Radio','assumed_state':True,
                            'friendly_name':'Unbestätigter Lautsprecher'}),
                        'unavailable':('unavailable',{'friendly_name':'Alter Lautsprechername'}),
                        'off':('off',{'friendly_name':'Fixture Sonos Büro','media_title':'Alter Titel'}),
                        'no_source':('playing',{'source':'x-sonosapi-stream:private','media_title':'<b>Nur Text</b>',
                            'friendly_name':speaker.entity_id}),
                    }[data['value']]
                    hass.states.async_set(speaker.entity_id,value,attributes)
                    await hass.async_block_till_done()
                    reply({'native_media_observation':data['value'],'calls':len(media_calls)});continue
                if browser_test and data.get('operation')=='native_inventory_observation':
                    value=data['value']
                    assert value in ('off','unavailable','unknown')
                    hass.states.async_set(inventory_light.entity_id,value,
                        {'friendly_name':'ZZ Fixture Leuchte 7','supported_features':0})
                    await hass.async_block_till_done()
                    reply({'native_inventory_observation':value,'calls':len(native_light_calls)});continue
                if browser_test and data.get('operation')=='native_light_observation':
                    entity=native[0]['light']
                    value=data['value']
                    if value=='removed':
                        hass.states.async_remove(entity)
                    else:
                        state,attributes={
                            'restored':('on',{'restored':True}),
                            'assumed':('on',{'assumed_state':True}),
                            'unavailable':('unavailable',{}),
                            'off':('off',{}),
                        }[value]
                        hass.states.async_set(entity,state,{'supported_features':0,**attributes})
                    await hass.async_block_till_done()
                    reply({'native_light_observation':value,'calls':len(native_light_calls)});continue
                if browser_test and data=={'operation':'native_vacuum_audit'}:
                    reply({'native_vacuum_submissions':vacuum_submissions,'state':hass.states.get(vacuum.entity_id).state});continue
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

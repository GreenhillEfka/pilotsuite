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


def historical_presence_storage(area_id):
    """Exact old owned role names; stock Core storage fixtures, never a create RPC."""
    import hashlib
    prefix='ps_'+hashlib.sha256(area_id.encode()).hexdigest()[:12]+'_'
    roles={role:domain+'.'+prefix+role for role,domain in (
        ('anwesenheit_intern','input_boolean'),('entscheidung_gueltig','input_boolean'),
        ('gueltig_bis','input_datetime'),('nachlauf','timer'))}
    existing_timer='timer.'+prefix+'fixture_existing_timer'
    def item(eid,**fields):
        name=eid.split('.',1)[1]
        return dict(id=name,name=name,**fields)
    storage={
        'input_boolean':[item(roles[role]) for role in ('anwesenheit_intern','entscheidung_gueltig')],
        'input_datetime':[item(roles['gueltig_bis'],has_date=True,has_time=True)],
        'timer':[item(roles['nachlauf'],duration='0:00:02',restore=True),
                 item(existing_timer,duration='0:03:00',restore=True)],
    }
    return roles,existing_timer,storage


async def main():
    logging.basicConfig(level=logging.WARNING,stream=sys.stderr)
    with tempfile.TemporaryDirectory(prefix='pilotsuite-core-protocol-') as temp:
        historical_presence_test = sys.argv[1:] == ['--zone-presence-existing-package']
        wiki_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-wiki-nav']
        zone_history_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-zone-history']
        reconnect_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-reconnect']
        device_shortcuts_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-device-shortcuts']
        styx_measurement_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-styx-measurement']
        metric_order_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-metric-order']
        sensor_report_times_test = metric_order_test or sys.argv[1:] == ['--native-browser','--native-app-host','--native-sensor-report-times']
        sensor_comparison_test = sensor_report_times_test or sys.argv[1:] == ['--native-browser','--native-app-host','--native-sensor-comparison']
        app_undo_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-witnessed-undo-app']
        native_undo_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-witnessed-undo-native']
        undo_host_test = app_undo_test or native_undo_test
        app_humidity_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-qualified-humidity']
        native_humidity_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-qualified-humidity']
        admin_configured_ui_shared_review_save_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-staged-configured-discovery-ui-shared-review-save']
        admin_configured_ui_save_test = admin_configured_ui_shared_review_save_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-staged-configured-discovery-ui-save']
        admin_configured_ui_test = admin_configured_ui_save_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-staged-configured-discovery-ui']
        admin_configured_registry_test = admin_configured_ui_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-staged-configured-discovery-registry-watch']
        admin_configured_discovery_test = admin_configured_registry_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-staged-configured-discovery']
        admin_discovery_registry_test = admin_configured_registry_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-staged-admin-discovery-registry-watch']
        admin_discovery_watch_test = admin_discovery_registry_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-staged-admin-discovery-watch']
        admin_discovery_test = admin_configured_discovery_test or admin_discovery_watch_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-staged-admin-discovery']
        humidity_test = app_humidity_test or native_humidity_test
        temperature_modes={'--native-qualified-temperature-celsius':'°C','--native-qualified-temperature-fahrenheit':'°F'}
        temperature_flag=sys.argv[-1] if len(sys.argv)>1 and sys.argv[-1] in temperature_modes else None
        app_temperature_test=temperature_flag is not None and sys.argv[1:]==['--native-browser','--native-sidebar','--native-app-host',temperature_flag]
        native_temperature_test=temperature_flag is not None and sys.argv[1:]==['--native-browser','--native-sidebar',temperature_flag]
        temperature_test=app_temperature_test or native_temperature_test
        temperature_unit=temperature_modes[temperature_flag] if temperature_test else None
        app_house_weather_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-house-weather-app']
        app_house_presence_test = app_house_weather_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-house-presence-app']
        app_work_intent_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-work-intent-app']
        fixed_daily_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-fixed-daily']
        rule_operation_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-rule-operation']
        feedback_ui_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-rule-feedback']
        blueprint_origin_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-blueprint-origin']
        roster_focus_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-roster-focus']
        app_zone_editor_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-zone-editor-app']
        app_manual_route_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-manual-route-app']
        app_finite_route_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-app-host','--native-staged-finite-route-app']
        app_route_fixture = app_manual_route_test or app_finite_route_test
        dense_zone_secondaries_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-dense-brain-zone-secondary-homonyms']
        dense_homonym_test = dense_zone_secondaries_test or sys.argv[1:] == ['--native-browser','--native-app-host','--native-dense-brain-homonyms']
        dense_brain_test = dense_homonym_test or sys.argv[1:] == ['--native-browser','--native-app-host','--native-dense-brain']
        offmap_original_test = roster_focus_test or dense_brain_test or sys.argv[1:] in (['--native-browser','--native-offmap-original'],['--native-browser','--native-app-host','--native-offmap-original'])
        climate_overview_test = sys.argv[1:] == ['--native-browser','--native-sidebar','--native-handoff-app-optical-climate']
        optical_overview_test = climate_overview_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-handoff-app-optical']
        handoff_app_test = optical_overview_test or sys.argv[1:] == ['--native-browser','--native-sidebar','--native-handoff-app']
        media_sibling_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-media-siblings']
        schedule_app_test = sys.argv[1:] == ['--native-browser','--native-app-host','--native-schedule-windows']
        schedule_window_test = schedule_app_test or sys.argv[1:] == ['--native-browser','--native-schedule-windows']
        app_host_test = app_humidity_test or app_temperature_test or app_house_presence_test or app_undo_test or app_work_intent_test or device_shortcuts_test or fixed_daily_test or styx_measurement_test or app_zone_editor_test or app_route_fixture or feedback_ui_test or rule_operation_test or schedule_app_test or blueprint_origin_test or handoff_app_test or media_sibling_test or sensor_comparison_test or sys.argv[1:] == ['--native-browser','--native-app-host'] or offmap_original_test and '--native-app-host' in sys.argv
        browser_test = admin_discovery_test or native_humidity_test or native_temperature_test or native_undo_test or schedule_window_test or offmap_original_test or app_host_test or wiki_test or zone_history_test or reconnect_test or sys.argv[1:] in (['--native-browser'], ['--native-browser','--native-sidebar'])
        native_test = browser_test or sys.argv[1:] == ['--native-zones']
        component='pilotsuite_single_action'
        if native_test:
            src=Path(__file__).resolve().parents[1]/'custom_components'/component
            shutil.copytree(src,Path(temp)/'custom_components'/component,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
            if admin_discovery_test:
                discovery_gate_source=src/'native.py';discovery_gate_copy=Path(temp)/'custom_components'/component/'native.py'
                discovery_gate_bytes=discovery_gate_source.read_bytes()
                assert discovery_gate_bytes.count(b'ADMIN_ZONE_DISCOVERY_READY = False')==1 and discovery_gate_copy.read_bytes()==discovery_gate_bytes
                discovery_gate_expected=discovery_gate_bytes.replace(b'ADMIN_ZONE_DISCOVERY_READY = False',b'ADMIN_ZONE_DISCOVERY_READY = True')
                if admin_discovery_watch_test:
                    assert discovery_gate_bytes.count(b'NATIVE_MANAGEMENT_WATCH_READY = False')==1
                    discovery_gate_expected=discovery_gate_expected.replace(b'NATIVE_MANAGEMENT_WATCH_READY = False',b'NATIVE_MANAGEMENT_WATCH_READY = True')
                discovery_gate_copy.write_bytes(discovery_gate_expected)
            if undo_host_test:
                undo_gate_source=src/'native_direct_undo_timeline.py'
                undo_gate_copy=Path(temp)/'custom_components'/component/undo_gate_source.name
                undo_gate_bytes=undo_gate_source.read_bytes()
                assert undo_gate_bytes.count(b'DIRECT_WITNESSED_UNDO_READY=False')==1 and undo_gate_copy.read_bytes()==undo_gate_bytes
                undo_gate_expected=undo_gate_bytes.replace(b'DIRECT_WITNESSED_UNDO_READY=False',b'DIRECT_WITNESSED_UNDO_READY=True')
                undo_gate_copy.write_bytes(undo_gate_expected)
            if app_finite_route_test:
                # Explicit test-only disposable copy, never the canonical source.
                source_gate=src/'native_motion_proposal_source.py';copied_gate=Path(temp)/'custom_components'/component/source_gate.name
                source_gate_bytes=source_gate.read_bytes();assert source_gate_bytes.count(b'MOTION_PROPOSALS_READY=False')==1
                assert copied_gate.read_bytes()==source_gate_bytes
                copied_gate.write_bytes(source_gate_bytes.replace(b'MOTION_PROPOSALS_READY=False',b'MOTION_PROPOSALS_READY=True'))

        if media_sibling_test:
            fixture_src=Path(__file__).resolve().parent/'fixtures'/'pilotsuite_media_fixture'
            shutil.copytree(fixture_src,Path(temp)/'custom_components'/'pilotsuite_media_fixture',
                            ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        if browser_test:
            # Network interface discovery is blocked in some isolated CI sandboxes.
            # The frontend acceptance needs only the configured loopback server.
            from homeassistant.components.network import network
            async def no_external_adapters():
                return []
            network.async_load_adapters=no_external_adapters
        if historical_presence_test:
            # Core 2026.9.3 stock Store v1/minor 1, data.items. Initialize a
            # fresh temporary historical installation before Core starts.
            # No stock timer/create, no copied household data or owner grant.
            assert __version__=='2026.9.3'
            historical_roles,historical_existing_timer,storage=historical_presence_storage('protocol_room')
            store_dir=Path(temp)/'.storage'
            store_dir.mkdir(exist_ok=True)
            for domain,items in storage.items():
                with (store_dir/domain).open('x') as stream:
                    json.dump({'version':1,'minor_version':1,'key':domain,'data':{'items':items}},stream)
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
        if schedule_window_test:
            from datetime import datetime, timedelta, timezone
            from homeassistant.components.schedule.const import WEEKDAY_TO_CONF
            start=datetime.now(timezone.utc).replace(microsecond=0)
            interior=start+timedelta(minutes=10);end=start+timedelta(minutes=20)
            def schedule_blocks(collision=False,*,begin=None,boundary=None,finish=None):
                start_at=begin or start
                interior_at=boundary or interior
                end_at=finish or end
                cfg={'name':'Fixture schedule collision' if collision else 'Fixture schedule adjacent'}
                def add(day,a,b):
                    interval={'from':a,'to':b}
                    if collision:interval['data']={'next_event':'not the stock boundary'}
                    cfg.setdefault(WEEKDAY_TO_CONF[day.weekday()],[]).append(interval)
                if start_at.date()==interior_at.date():
                    add(start_at,'00:00:00',interior_at.time().isoformat())
                    add(interior_at,interior_at.time().isoformat(),end_at.time().isoformat() if interior_at.date()==end_at.date() else '24:00:00')
                else:
                    add(start_at,'00:00:00','24:00:00')
                    add(interior_at,'00:00:00',interior_at.time().isoformat())
                    add(interior_at,interior_at.time().isoformat(),end_at.time().isoformat())
                if interior_at.date()!=end_at.date():
                    add(end_at,'00:00:00',end_at.time().isoformat())
                return cfg
            config['schedule']={'fixture_schedule_adjacent':schedule_blocks(),
                'fixture_schedule_collision':schedule_blocks(True),'fixture_schedule_empty':{'name':'Fixture schedule empty'},
                'fixture_schedule_shared':{'name':'Fixture schedule shared'},'fixture_schedule_foreign':{'name':'Fixture schedule foreign'}}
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
            if climate_overview_test:
                climate_view=next(view for view in fixture_dashboard['views'] if view['path']=='native_zone_01')
                climate_view['cards'] += [{'type':'tile','entity':f'sensor.native_zone_01_{suffix}'} for suffix in ('temperatur','luftfeuchtigkeit')]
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
        if fixed_daily_test:
            from datetime import datetime, timedelta, timezone
            daily_deadline=(datetime.now(timezone.utc)+timedelta(seconds=150)).replace(microsecond=0)
            daily_literal=daily_deadline.strftime('%H:%M:%S')
            config['automation'].append({'id':'fixture_fixed_daily','alias':'Fixture Fixed Daily',
                'triggers':[{'trigger':'time','at':daily_literal}],
                'conditions':[{'condition':'template','value_template':'{{ false }}'}],
                'actions':[{'stop':'inert fixture'}]})
        if app_house_weather_test:config['weather']={}
        if undo_host_test:
            config['light']={}
        if admin_configured_discovery_test:
            config['light']={}
            discovery_local='light.fixture_configured_discovery_local';discovery_foreign='light.fixture_configured_discovery_foreign';discovery_hidden='light.fixture_configured_discovery_hidden'
            config['scene'].append({'id':'fixture_configured_discovery_scene','name':'Fixture Configured Discovery Scene','entities':{key:'off' for key in (discovery_local,discovery_foreign,discovery_hidden)}})
            discovery_specs=(('local',[discovery_local],True),('cross',[discovery_local,discovery_foreign,discovery_hidden],True),('delete',[discovery_local],True),('disabled',[discovery_local],False),('hidden',[discovery_local],True))
            for role,targets,enabled in discovery_specs:
                config['automation'].append({'id':f'fixture_configured_discovery_{role}','alias':f'Fixture Configured Discovery {role.title()}','initial_state':enabled,
                    'triggers':[{'trigger':'event','event_type':'pilot_configured_discovery_never_fired'}],
                    'actions':[{'action':'light.turn_on','target':{'entity_id':targets}}]})
        if app_work_intent_test:
            config['light']={}
            config['scene'].append({'id':'fixture_work_intent_scene','name':'Fixture Work Intent Scene',
                'entities':{'light.fixture_work_intent_light':{'state':'on','color_mode':'onoff'}}})
        if app_route_fixture:
            # Genuine stock loaded scene/rule with an inert real LightEntity;
            # no service is allowed to execute the fixture leaf.
            config['light']={}
            config['scene'].append({'id':'fixture_manual_route_arrival','name':'Route manual arrival fixture',
                'entities':{'light.route_manual_fixture_light':{'state':'on','color_mode':'onoff'}}})
            config['automation'].append({'id':'fixture_manual_route_existing','alias':'Route manual existing fixture',
                'triggers':[{'trigger':'event','event_type':'pilot_manual_route_never_fired'}],
                'actions':[{'action':'scene.turn_on','target':{'entity_id':'scene.route_manual_arrival_fixture'}}]})
        if dense_brain_test:
            config['input_boolean']['fixture_dense_brain_helper']={'name':'Fixture Dense Brain Helper','initial':False}
            config['automation'].append({'id':'pilot_dense_brain_fixture','alias':'Fixture Dense Brain Rule',
                'triggers':[{'trigger':'state','entity_id':'sensor.fixture_offmap_sensor_00','from':'0','to':'999'}],
                'conditions':[{'condition':'state','entity_id':'input_boolean.fixture_dense_brain_helper','state':'off'}],
                'actions':[{'action':'light.turn_off','target':{'entity_id':'light.native_light_2'}}]})
        if rule_operation_test:
            for role,mode in (('single','single'),('queued','queued'),('parallel','parallel'),('restart','restart'),('foreign','single'),('hidden','single')):
                config['automation'].append({'id':'fixture_operation_'+role,'alias':'Fixture Operation '+role.capitalize(),
                    'mode':mode,**({'max':5} if mode in ('queued','parallel') else {}),
                    'triggers':[{'trigger':'event','event_type':'ps_operation_fixture_'+role}],
                    'actions':[{'delay':'00:10:00'}]})
        if feedback_ui_test:
            # Exact inert fixture classes and literal rule declarations used by
            # the already proven stock backend test; no operating devices.
            import ast
            from homeassistant.components.light import DATA_COMPONENT as LIGHT_COMPONENT,LightEntity,ColorMode
            from homeassistant.components.switch import DATA_COMPONENT as SWITCH_COMPONENT,SwitchEntity
            from homeassistant.core import Context
            fixture_source=Path(__file__).with_name('test_disposable_ha_active_path.py')
            selected=[node for node in ast.parse(fixture_source.read_text()).body if isinstance(node,ast.ClassDef) and
                node.name in ('InertLight','InertSwitch','AltInertLight')]
            assert [node.name for node in selected]==['InertLight','InertSwitch','AltInertLight']
            namespace=dict(globals(),LightEntity=LightEntity,SwitchEntity=SwitchEntity,ColorMode=ColorMode,Context=Context)
            exec(compile(ast.Module(body=selected,type_ignores=[]),str(fixture_source),'exec'),namespace)
            X='switch.chain_fixture';Y='light.chain_fixture';FOREIGN='light.alternate_fixture'
            def feedback_trigger(entity,to,**extras):return {'trigger':'state','entity_id':entity,'from':'off' if to=='on' else 'on','to':to,**extras}
            def feedback_action(entity,to,**extras):return {'action':entity.split('.')[0]+'.turn_'+to,'target':{'entity_id':entity},**extras}
            def feedback_rule(key,source,target,enabled=True):return {'id':key,'alias':key,'initial_state':enabled,'triggers':[source],'actions':[target]}
            feedback_specs=[
                feedback_rule('feedback_a',feedback_trigger(X,'off'),feedback_action(X,'on')),
                feedback_rule('feedback_b',feedback_trigger(X,'on'),feedback_action(X,'off')),
                feedback_rule('feedback_self',feedback_trigger(Y,'on'),feedback_action(Y,'on')),
                feedback_rule('feedback_off',feedback_trigger(X,'on'),feedback_action(X,'on'),False),
                feedback_rule('feedback_disabled',feedback_trigger(Y,'on',enabled=False),feedback_action(Y,'on',enabled=False)),
                feedback_rule('feedback_attr',feedback_trigger(X,'on',attribute='fixture_attribute'),feedback_action(X,'on')),
                feedback_rule('feedback_dynamic',feedback_trigger(X,'on'),{'action':'switch.turn_on','target':{'entity_id':"{{ 'switch.chain_fixture' }}"}}),
                feedback_rule('feedback_foreign_rule',feedback_trigger(Y,'on'),feedback_action(Y,'on')),
                feedback_rule('feedback_foreign_leaf',feedback_trigger(FOREIGN,'on'),feedback_action(FOREIGN,'on')),
                feedback_rule('feedback_hidden',feedback_trigger(Y,'on'),feedback_action(Y,'on')),
            ]
            config['automation'].extend(feedback_specs);config['light']={};config['switch']={}
        if blueprint_origin_test:
            blueprint_path='fixture/automation_origin.yaml';blueprint_secret='fixture-input-must-not-leak'
            blueprint_file=Path(temp)/'blueprints'/'automation'/blueprint_path
            blueprint_file.parent.mkdir(parents=True)
            blueprint_file.write_text('''blueprint:
  name: Disposable origin fixture
  domain: automation
  input:
    marker:
      name: Fixture input
triggers:
  - trigger: event
    event_type: ps_blueprint_fixture_never_fired
actions:
  - event: ps_blueprint_fixture_never_executed
    event_data:
      marker: !input marker
''')
            blueprint_specs=[('fixture_blueprint_first','Fixture Blueprint Alpha Küche',True),
                ('fixture_blueprint_second','Fixture Blueprint Beta Büro',False),
                ('fixture_blueprint_foreign','Fixture Blueprint Foreign',True),
                ('fixture_blueprint_hidden','Fixture Blueprint Hidden',True)]
            for key,alias,enabled in blueprint_specs:
                config['automation'].append({'id':key,'alias':alias,'initial_state':enabled,
                    'use_blueprint':{'path':blueprint_path,'input':{'marker':blueprint_secret}}})
            for role,alias in (('ordinary','Fixture Blueprint Ordinary'),('extra_one','Fixture Extra One'),('extra_two','Fixture Extra Two')):
                config['automation'].append({'id':'fixture_blueprint_'+role,'alias':alias,
                    'triggers':[{'trigger':'event','event_type':'ps_blueprint_fixture_never_fired'}],
                    'actions':[{'event':'ps_blueprint_fixture_never_executed'}]})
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
            if admin_discovery_test or humidity_test or temperature_test or app_house_presence_test or undo_host_test or app_zone_editor_test or app_route_fixture or fixed_daily_test or app_work_intent_test:
                # The actual config-entry route must own the workspace. A YAML
                # sidebar alone is deliberately not native_entry authority.
                config.pop(component)
            assert await async_from_config_dict(config,hass) is hass
            if feedback_ui_test:
                await hass.data[LIGHT_COMPONENT].async_add_entities([namespace['InertLight'](),namespace['AltInertLight']()])
                await hass.data[SWITCH_COMPONENT].async_add_entities([namespace['InertSwitch']()])
                assert all(hass.states.get(entity).state=='off' for entity in (X,Y,FOREIGN))
                feedback_calls=[]
                hass.bus.async_listen('call_service',lambda event:feedback_calls.append(event.data) if event.data.get('domain') in ('light','switch','automation') else None)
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
                if admin_discovery_test:
                    discovery_owner=await hass.auth.async_create_user('isolated-discovery-owner',group_ids=[GROUP_ID_ADMIN])
                    assert discovery_owner.is_owner and discovery_owner.is_admin and not discovery_owner.system_generated
                user=await hass.auth.async_create_user('isolated-browser-user',group_ids=[GROUP_ID_ADMIN])
                if admin_discovery_test:assert user.is_admin and not user.is_owner and not user.system_generated and user.id!=discovery_owner.id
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
                if admin_discovery_test:
                    from homeassistant.auth.const import GROUP_ID_READ_ONLY
                    discovery_reader=await hass.auth.async_create_user('isolated-discovery-reader',group_ids=[GROUP_ID_READ_ONLY])
                    assert not discovery_reader.is_admin and not discovery_reader.is_owner and not discovery_reader.system_generated
                    discovery_reader_username='isolated-discovery-reader';discovery_reader_password=token_urlsafe(24)
                    await provider.async_add_auth(discovery_reader_username,discovery_reader_password)
                    discovery_reader_credential=await provider.async_get_or_create_credentials({'username':discovery_reader_username})
                    await hass.auth.async_link_user(discovery_reader,discovery_reader_credential)
                    browser['discovery_reader']={'username':discovery_reader_username,'password':discovery_reader_password}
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
            if admin_discovery_test or humidity_test or temperature_test or app_house_presence_test or undo_host_test or app_zone_editor_test or app_route_fixture or fixed_daily_test or app_work_intent_test:
                from test_native_workspace_install_core import enroll,assert_disposable_modules
                from homeassistant.config_entries import ConfigEntryState
                from homeassistant.components import frontend
                await enroll(hass,'native_workspace')  # genuine stock HA menu/confirmation flow
                from custom_components.pilotsuite_single_action import native_workspace_entry
                copied=Path(temp,'custom_components',component).resolve()
                assert_disposable_modules(copied,'','.native','.config_flow')
                [installed]=hass.config_entries.async_entries(component)
                assert native_workspace_entry.is_workspace_entry(installed) and installed.state is ConfigEntryState.LOADED
                installed_source=hass.data[component]
                assert installed_source.workspace_entry_id==installed.entry_id and installed_source.native_workspace_active and installed_source._active()
                assert hass.data[native_workspace_entry.YAML_OWNER] is False and frontend.async_panel_exists(hass,'pilotsuite-zone')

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
            if historical_presence_test:
                assert area.id=='protocol_room'
                # The actual stock storage loader, not a synthetic registry
                # row or State writer, must have created these five helpers.
                for eid in [*historical_roles.values(),historical_existing_timer]:
                    domain,name=eid.split('.',1)
                    row=registry.async_get(eid)
                    assert row and row.unique_id==name and row.platform==domain and row.disabled_by is None
                    assert [r.entity_id for r in registry.entities.values()
                            if r.platform==domain and r.unique_id==name]==[eid]
                    state=hass.states.get(eid)
                    assert state and state.attributes.get('editable') is True
                    if domain=='input_boolean':assert state.state=='off'
                    if domain=='input_datetime':
                        assert state.attributes.get('has_date') is True and state.attributes.get('has_time') is True
                    if domain=='timer':
                        assert state.state=='idle' and state.attributes.get('restore') is True
                        assert state.attributes.get('duration')==('0:03:00' if eid==historical_existing_timer else '0:00:02')
                historical_presence_fixture={'roles':historical_roles,'existing_timer':historical_existing_timer}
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
                if not undo_host_test and not admin_configured_discovery_test:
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
                if not undo_host_test and not admin_configured_discovery_test:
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
            feedback_ui={}
            if feedback_ui_test:
                from homeassistant.auth.const import GROUP_ID_READ_ONLY
                from homeassistant.components.automation.entity import AutomationEntity
                from homeassistant.helpers.entity_component import DATA_INSTANCES
                from homeassistant.helpers.entity_registry import RegistryEntryHider
                from homeassistant.components.trace.util import async_list_traces
                from aiohttp import ClientSession
                feedback_owner=registry.async_get(native[2]['anchor']);feedback_other=registry.async_get(native[1]['anchor'])
                feedback_tag,=feedback_owner.labels-{'habitus_zone'};feedback_other_tag,=feedback_other.labels-{'habitus_zone'}
                feedback_runtime={};feedback_leaf_rows={}
                for entity in (X,Y,FOREIGN):
                    row=registry.async_get(entity);obj=hass.data[DATA_INSTANCES][row.domain].get_entity(entity)
                    assert obj.hass is hass and obj.entity_id==entity and obj.registry_entry is row and obj.unique_id==row.unique_id
                    registry.async_update_entity(entity,area_id=feedback_other.area_id if entity==FOREIGN else feedback_owner.area_id,
                        labels={feedback_other_tag if entity==FOREIGN else feedback_tag})
                    feedback_runtime[entity]=obj;feedback_leaf_rows[entity]=row.id
                feedback_automation=hass.data[DATA_INSTANCES]['automation'];feedback_roles={}
                for cfg in feedback_specs:
                    key=cfg['id'];entity='automation.'+key;row=registry.async_get(entity);obj=feedback_automation.get_entity(entity)
                    assert type(obj) is AutomationEntity and obj.hass is hass and obj.entity_id==entity and obj.registry_entry is row
                    assert row.unique_id==obj.unique_id==key and hass.states.get(entity).attributes['id']==key
                    registry.async_update_entity(entity,area_id=feedback_other.area_id if key=='feedback_foreign_rule' else feedback_owner.area_id,
                        labels={feedback_other_tag if key=='feedback_foreign_rule' else feedback_tag},hidden_by=RegistryEntryHider.USER if key=='feedback_hidden' else None)
                    feedback_roles[key]={'entity':entity,'name':hass.states.get(entity).name,'editor_id':key,'registry_id':row.id}
                await hass.async_block_till_done()
                async def feedback_audit():
                    assert all(hass.states.get(entity).state=='off' for entity in (X,Y,FOREIGN))
                    trace_counts={cfg['id']:len((await async_list_traces(hass,'automation',cfg['id'])) or []) for cfg in feedback_specs}
                    exact_fixture={X,Y,FOREIGN,*[role['entity'] for role in feedback_roles.values()]}
                    targeted=[];service_audit=[]
                    for event in feedback_calls:
                        details=event.get('service_data') or {};raw_ids=details.get('entity_id');ids=[raw_ids] if isinstance(raw_ids,str) else raw_ids
                        direct=bool(isinstance(ids,list) and ids and all(isinstance(item,str) and '.' in item for item in ids)
                            and not any(details.get(key) for key in ('area_id','device_id','floor_id','label_id')))
                        service_audit.append({'domain':event.get('domain'),'service':event.get('service'),'entity_id':ids,
                            'other_scope':{key:details[key] for key in ('area_id','device_id','floor_id','label_id') if key in details},'exact_direct':direct})
                        if not direct or exact_fixture.intersection(ids):targeted.append(service_audit[-1])
                    print('genuine feedback service/trace audit: '+json.dumps({'calls':service_audit,'targeted_or_unresolved':targeted,'traces':trace_counts}),file=sys.stderr,flush=True)
                    traces=sum(trace_counts.values());assert not targeted and traces==0
                    return {'service_calls':len(targeted),'runs':traces}
                await feedback_audit()
                reader=await hass.auth.async_create_user('isolated-feedback-reader',group_ids=[GROUP_ID_READ_ONLY])
                feedback_reader_refresh=await hass.auth.async_create_refresh_token(reader,client_id=f'http://127.0.0.1:{port}/')
                async with ClientSession() as web:
                    async with web.ws_connect(f'http://127.0.0.1:{port}/api/websocket') as sock:
                        assert (await sock.receive_json())['type']=='auth_required'
                        await sock.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(feedback_reader_refresh)})
                        assert (await sock.receive_json())['type']=='auth_ok'
                        await sock.send_json({'id':1,'type':component+'/brain_topology','anchor':feedback_owner.entity_id})
                        denied=await sock.receive_json(timeout=20);assert denied.get('success') is False
                feedback_ui={'anchor':feedback_owner.entity_id,'other_anchor':feedback_other.entity_id,'roles':feedback_roles,'leaves':feedback_leaf_rows,'reader_denied':True}
            blueprint_origin={}
            if blueprint_origin_test:
                from homeassistant.auth.const import GROUP_ID_READ_ONLY
                from homeassistant.components.automation.entity import AutomationEntity
                from homeassistant.helpers.entity_component import DATA_INSTANCES
                from homeassistant.helpers.entity_registry import RegistryEntryHider
                from homeassistant.const import EVENT_CALL_SERVICE
                from aiohttp import ClientSession
                owner=registry.async_get(native[2]['anchor']);foreign_owner=registry.async_get(native[1]['anchor'])
                owner_tag,=owner.labels-{'habitus_zone'};foreign_tag,=foreign_owner.labels-{'habitus_zone'}
                automation_component=hass.data[DATA_INSTANCES]['automation'];roles={}
                for role in ('first','second','foreign','hidden','ordinary','extra_one','extra_two'):
                    key='fixture_blueprint_'+role
                    entity=registry.async_get_entity_id('automation','automation',key);row=registry.async_get(entity)
                    runtime=automation_component.get_entity(entity)
                    assert type(runtime) is AutomationEntity and runtime.hass is hass and runtime.entity_id==entity and runtime.registry_entry is row
                    assert runtime.unique_id==row.unique_id==hass.states.get(entity).attributes['id']==key
                    assert runtime.referenced_blueprint==(None if role in ('ordinary','extra_one','extra_two') else blueprint_path)
                    loc=foreign_owner if role=='foreign' else owner;tag=foreign_tag if role=='foreign' else owner_tag
                    registry.async_update_entity(entity,area_id=loc.area_id,labels={tag},hidden_by=RegistryEntryHider.USER if role=='hidden' else None)
                    roles[role]={'entity':entity,'name':hass.states.get(entity).name,'registry_id':row.id,'editor_id':key}
                await hass.async_block_till_done()
                blueprint_calls=[];blueprint_runs=[]
                hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:blueprint_calls.append(event.data.get('domain','?')))
                hass.bus.async_listen('ps_blueprint_fixture_never_executed',lambda event:blueprint_runs.append(event.context.id))
                # Actual reader denial on this same stock instance, no auth token leaves fixture.
                reader=await hass.auth.async_create_user('isolated-blueprint-reader',group_ids=[GROUP_ID_READ_ONLY])
                reader_refresh=await hass.auth.async_create_refresh_token(reader,client_id=f'http://127.0.0.1:{port}/')
                async with ClientSession() as web:
                    async with web.ws_connect(f'http://127.0.0.1:{port}/api/websocket') as sock:
                        assert (await sock.receive_json())['type']=='auth_required'
                        await sock.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(reader_refresh)})
                        assert (await sock.receive_json())['type']=='auth_ok'
                        await sock.send_json({'id':1,'type':component+'/brain_topology','anchor':owner.entity_id})
                        denied=await sock.receive_json(timeout=20);assert denied.get('success') is False and blueprint_secret not in json.dumps(denied)
                blueprint_origin={'anchor':owner.entity_id,'other_anchor':foreign_owner.entity_id,'path':blueprint_path,'roles':roles,'reader_denied':True}
            rule_operation={}
            if rule_operation_test:
                import hashlib
                from homeassistant.auth.const import GROUP_ID_READ_ONLY
                from homeassistant.components.automation.entity import AutomationEntity
                from homeassistant.helpers.script import Script
                from homeassistant.helpers.entity_component import DATA_INSTANCES
                from homeassistant.helpers.entity_registry import RegistryEntryHider
                from homeassistant.const import EVENT_CALL_SERVICE
                from aiohttp import ClientSession
                from custom_components.pilotsuite_single_action import native as operation_native,brain_topology as operation_topology
                copied=Path(temp,'custom_components',component).resolve()
                assert all(Path(module.__file__).resolve().is_relative_to(copied) for module in (operation_native,operation_topology))
                owner=registry.async_get(native[2]['anchor']);foreign_owner=registry.async_get(native[1]['anchor'])
                owner_tag,=owner.labels-{'habitus_zone'};foreign_tag,=foreign_owner.labels-{'habitus_zone'}
                automation_component=hass.data[DATA_INSTANCES]['automation'];roles={};operation_runtime={}
                for role in ('single','queued','parallel','restart','foreign','hidden'):
                    key='fixture_operation_'+role
                    entity=registry.async_get_entity_id('automation','automation',key);row=registry.async_get(entity)
                    runtime=automation_component.get_entity(entity)
                    assert type(runtime) is AutomationEntity and type(runtime.action_script) is Script and runtime.hass is hass and runtime.entity_id==entity and runtime.registry_entry is row
                    assert runtime.unique_id==row.unique_id==hass.states.get(entity).attributes['id']==key
                    loc=foreign_owner if role=='foreign' else owner;tag=foreign_tag if role=='foreign' else owner_tag
                    registry.async_update_entity(entity,area_id=loc.area_id,labels={tag},hidden_by=RegistryEntryHider.USER if role=='hidden' else None)
                    roles[role]={'entity':entity,'name':hass.states.get(entity).name,'registry_id':row.id,'editor_id':key}
                    operation_runtime[role]=runtime
                await hass.async_block_till_done()
                operation_calls=[];hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:operation_calls.append(event.data.get('domain','?')))
                async def wait_count(role,count,after=None,state='on'):
                    for _ in range(500):
                        runtime=operation_runtime[role];sample=hass.states.get(runtime.entity_id)
                        if runtime.action_script.runs==count and sample.attributes['current']==count and sample.state==state and (after is None or sample.attributes['last_triggered']!=after):return sample
                        await asyncio.sleep(.01)
                    raise AssertionError((role,count,runtime.action_script.runs,sample.state,dict(sample.attributes)))
                for role in ('single','queued','parallel','restart'):
                    hass.bus.async_fire('ps_operation_fixture_'+role);first=await wait_count(role,1)
                    if role in ('queued','parallel'):
                        hass.bus.async_fire('ps_operation_fixture_'+role);await wait_count(role,2)
                    elif role=='restart':
                        hass.bus.async_fire('ps_operation_fixture_'+role);await wait_count(role,1,after=first.attributes['last_triggered'])
                await operation_runtime['queued'].async_turn_off(stop_actions=False);await wait_count('queued',2,state='off')
                def operation_expected():
                    rows={}
                    for role in ('single','queued','parallel','restart'):
                        runtime=operation_runtime[role];sample=hass.states.get(runtime.entity_id);script=runtime.action_script
                        assert sample.attributes['current']==script.runs and sample.attributes['mode']==script.script_mode
                        rows[runtime.entity_id]={'mode':script.script_mode,'reported_runs':script.runs,
                            **({'configured_max':script.max_runs} if script.supports_max else {}),'state_updated_at':sample.last_updated.isoformat(),
                            'native_state_updated_ms':int(sample.last_updated_timestamp*1000)}
                    return rows
                expected=operation_expected()
                assert [expected[roles[role]['entity']]['reported_runs'] for role in ('single','queued','parallel','restart')]==[1,2,2,1]
                assert hass.states.get(roles['queued']['entity']).state=='off'
                reader=await hass.auth.async_create_user('isolated-operation-reader',group_ids=[GROUP_ID_READ_ONLY])
                reader_refresh=await hass.auth.async_create_refresh_token(reader,client_id=f'http://127.0.0.1:{port}/')
                async with ClientSession() as web:
                    async def ask(access,**extra):
                        async with web.ws_connect(f'http://127.0.0.1:{port}/api/websocket') as sock:
                            assert (await sock.receive_json())['type']=='auth_required';await sock.send_json({'type':'auth','access_token':access});assert (await sock.receive_json())['type']=='auth_ok'
                            await sock.send_json({'id':1,'type':component+'/brain_topology','anchor':owner.entity_id,**extra})
                            return await sock.receive_json(timeout=20)
                    denied=await ask(hass.auth.async_create_access_token(reader_refresh));assert denied.get('success') is False
                    normal=await ask(token);assert normal.get('success') is True,normal
                    sidecar=normal['result']['rule_operations'];assert sidecar['schema']=='pilotsuite/rule-operations/1'
                    assert {key:sidecar['rows'].get(key) for key in expected}==expected,(sidecar,expected)
                    assert all(roles[role]['entity'] not in sidecar['rows'] for role in ('foreign','hidden'))
                    pin=await ask(token,historical_pin_rule='');assert pin.get('success') is True and 'rule_operations' not in pin['result']
                    assert pin['result']['rules']==normal['result']['rules']
                assert not operation_calls,operation_calls
                rule_operation={'anchor':owner.entity_id,'roles':roles,'expected':expected,'reader_denied':True,'historical_shape':True,
                    'source_hashes':{Path(m.__file__).name:hashlib.sha256(Path(m.__file__).read_bytes()).hexdigest() for m in (operation_native,operation_topology)}}
            offmap={}
            roster_focus={}
            dense_brain={}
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
                    'friendly_name':'Fixture Dense Identical Outlet' if dense_homonym_test and i>=3 else f'Fixture Offmap Switch {i:02}',
                    'device_class':'outlet','supported_features':0}) for i in range(5)]
                offmap={'anchor':owner.entity_id,'device_id':hardware.id,'sensor':sensors[-1],'switch':switches[-1]}
                if dense_brain_test:
                    helper=registry.async_get_entity_id('input_boolean','input_boolean','fixture_dense_brain_helper')
                    rule=registry.async_get_entity_id('automation','automation','pilot_dense_brain_fixture')
                    assert helper and rule
                    registry.async_update_entity(helper,area_id=owner.area_id,labels={owner_tag,'pilotsuite_control'})
                    registry.async_update_entity(rule,area_id=owner.area_id,labels={owner_tag})
                    foreign_owner=registry.async_get(native[1]['anchor'])
                    devices.async_update_device(spare.id,area_id=foreign_owner.area_id)
                    dense_revoked=sensors[-1];dense_prior=registry.async_get(dense_revoked)
                    dense_brain={'anchor':owner.entity_id,'ids':sensors+switches+[helper,rule,native[2]['light']],
                        'original':switches[-1],'revoke':dense_revoked,'rule':rule,'helper':helper,
                        'trigger':sensors[0],'target':native[2]['light'],'registry_id':dense_prior.id}
                    if dense_homonym_test:
                        # Actual registry and State objects, deliberately two
                        # inert original outlets with identical human names.
                        def dense_homonym_receipt():
                            rows=[]
                            for entity in switches[-2:]:
                                row=registry.async_get(entity);sample=hass.states.get(entity)
                                assert row.device_id==hardware.id and owner_tag in row.labels and sample.entity_id==row.entity_id==entity
                                assert row.original_name==sample.attributes['friendly_name']=='Fixture Dense Identical Outlet' and sample.state=='off'
                                rows.append({'entity':entity,'registry_id':row.id,'name':sample.attributes['friendly_name'],'state':sample.state})
                            assert len({row['registry_id'] for row in rows})==2 and len({row['entity'] for row in rows})==2
                            return rows
                        dense_brain['homonyms']=dense_homonym_receipt()
                    if dense_zone_secondaries_test:
                        # Same five existing, inert stock registry rows. Only
                        # the two existing homonym names differ from default.
                        def dense_zone_secondary_receipt():
                            rows=[]
                            for entity in switches:
                                row=registry.async_get(entity);sample=hass.states.get(entity)
                                assert row.device_id==hardware.id and owner_tag in row.labels and sample.entity_id==row.entity_id==entity
                                assert row.original_name==sample.attributes['friendly_name'] and sample.state=='off'
                                rows.append({'entity':entity,'registry_id':row.id,'name':sample.attributes['friendly_name'],'state':sample.state})
                            assert len(rows)==len({row['entity'] for row in rows})==len({row['registry_id'] for row in rows})==5
                            assert rows[-2:]==dense_homonym_receipt()
                            return {'device_id':hardware.id,'rows':rows}
                        dense_brain['zone_secondaries']=dense_zone_secondary_receipt()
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
                if not dense_brain_test and not roster_focus_test:native_module.existing_subrooms=offmap_subrooms
                await hass.async_block_till_done()
                if roster_focus_test:
                    import hashlib
                    foreign_owner=registry.async_get(native[1]['anchor'])
                    devices.async_update_device(spare.id,area_id=foreign_owner.area_id)
                    roster_ids=sensors+switches;roster_prior={entity:registry.async_get(entity) for entity in roster_ids};roster_revoked=None
                    assert len(roster_prior)==45 and all(row.device_id==hardware.id and owner_tag in row.labels and hass.states.get(entity).entity_id==entity for entity,row in roster_prior.items())
                    assert native_module.existing_subrooms is original_subrooms  # no product monkeypatch in this mode
                    roster_focus={'anchor':owner.entity_id,'owner_id':owner.id,'device_id':hardware.id,'ids':roster_ids,
                        'registry_ids':{entity:row.id for entity,row in roster_prior.items()},'offmap_sensor':sensors[-1],'offmap_switch':switches[-1],
                        'source_hashes':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','brain_device_scope.py','native_brain.js','zone.js','shared_brain_scene.js')}}
                if dense_brain_test:
                    ordinary=switches+[helper,native[2]['light']]
                    denied=[entity for entity in ordinary if native_module.current(hass,owner.entity_id,entity,_inventory=True) is None]
                    assert not denied,('fixture ordinary entity metadata not admitted',denied)
                    sensor_rows=native_module.workspace_sensors(hass,registry,user,owner.entity_id)
                    assert not sensor_rows['truncated'] and not set(sensors)-{row['entity'] for row in sensor_rows['items']},('fixture sensors not admitted',sensor_rows)
            media_siblings={}
            if media_sibling_test:
                from types import MappingProxyType
                from homeassistant import config_entries
                from homeassistant.const import EVENT_CALL_SERVICE
                from homeassistant.helpers import device_registry
                from homeassistant.components.media_player.const import DATA_COMPONENT as MEDIA_COMPONENT
                from custom_components.pilotsuite_single_action import native as media_native, brain_device_scope
                copied=Path(temp,'custom_components',component).resolve()
                assert all(Path(module.__file__).resolve().is_relative_to(copied) for module in (media_native,brain_device_scope))
                fixture_domain='pilotsuite_media_fixture'
                entry=config_entries.ConfigEntry(data={},domain=fixture_domain,source=config_entries.SOURCE_USER,
                    version=1,minor_version=1,options={},subentries_data=None,discovery_keys=MappingProxyType({}),
                    title='Disposable inert media siblings',unique_id='disposable_media_siblings')
                await hass.config_entries.async_add(entry)
                await hass.async_block_till_done()
                assert entry.state is config_entries.ConfigEntryState.LOADED,entry.state
                from custom_components import pilotsuite_media_fixture as inert_media_module
                assert Path(inert_media_module.__file__).resolve().is_relative_to(Path(temp,'custom_components','pilotsuite_media_fixture').resolve())
                media_loaded=hass.data[fixture_domain]['entities']
                media_component=hass.data[MEDIA_COMPONENT]
                owner=registry.async_get(native[5]['anchor']);owner_tag,=owner.labels-{'habitus_zone'}
                foreign_owner=registry.async_get(native[6]['anchor']);foreign_tag,=foreign_owner.labels-{'habitus_zone'}
                devices=device_registry.async_get(hass)
                ids={}
                for role,obj in media_loaded.items():
                    item=registry.async_get(obj.entity_id)
                    assert item and item.platform==fixture_domain and item.config_entry_id==entry.entry_id
                    assert media_component.get_entity(obj.entity_id) is obj and obj.hass is hass
                    assert obj.registry_entry is item and obj.device_entry is not None and item.device_id==obj.device_entry.id
                    target=foreign_owner if role=='foreign' else owner
                    tag=foreign_tag if role=='foreign' else owner_tag
                    devices.async_update_device(item.device_id,area_id=target.area_id)
                    fresh=registry.async_update_entity(item.entity_id,area_id=target.area_id,labels={tag},name='Fixture Same Media Name')
                    ids[role]={'entity':fresh.entity_id,'registry_id':fresh.id,'device_id':fresh.device_id}
                await hass.async_block_till_done()
                assert ids['first']['device_id']==ids['second']['device_id']
                assert len({ids[role]['device_id'] for role in ('first','other','foreign')})==3
                actual_names=set()
                for role,obj in media_loaded.items():
                    item=registry.async_get(obj.entity_id);sample=hass.states.get(obj.entity_id)
                    assert item and item.id==ids[role]['registry_id'] and item.device_id==ids[role]['device_id']
                    assert item.name=='Fixture Same Media Name',item
                    assert media_component.get_entity(obj.entity_id) is obj and sample and sample.entity_id==obj.entity_id
                    friendly_name=sample.attributes.get('friendly_name')
                    # HA chooses the live display name (possibly device-prefixed).
                    # All distinct device identities must still have equal actual names.
                    assert friendly_name in ('Fixture Same Media Name','Fixture physical device Fixture Same Media Name'),sample
                    actual_names.add(friendly_name)
                    ids[role]['friendly_name']=friendly_name
                    ids[role]['registry_name']=item.name
                assert len(actual_names)==1,actual_names
                media_siblings={'anchor':owner.entity_id,'area_id':owner.area_id,'foreign_area_id':foreign_owner.area_id,
                    'tag':owner_tag,'foreign_tag':foreign_tag,**ids}
                media_sibling_service_calls=[]
                hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:media_sibling_service_calls.append(event.data.get('domain','?'))
                    if event.data.get('domain')=='media_player' else None)
                def media_sibling_admitted():
                    return sorted(brain_device_scope.project_players(owner.entity_id,list(registry.entities.values()),
                        area_registry.async_get(hass).async_get_area,devices.async_get,labels.async_get_label,
                        lambda entity:user.permissions.check_entity(entity,'read')))
                assert set(ids[role]['entity'] for role in ('first','second','other'))<=set(media_sibling_admitted())
                assert ids['foreign']['entity'] not in media_sibling_admitted()
            schedule_fixture={}
            if schedule_window_test:
                from homeassistant.const import EVENT_CALL_SERVICE
                from homeassistant.components.schedule.const import DATA_SCHEDULE
                from homeassistant.components.schedule.entity import Schedule
                owner=registry.async_get(native[2]['anchor']);foreign_owner=registry.async_get(native[3]['anchor'])
                tag,=owner.labels-{'habitus_zone'};foreign_tag,=foreign_owner.labels-{'habitus_zone'}
                stock=hass.data[DATA_SCHEDULE].component
                schedule_rows={}
                for role in ('adjacent','empty','shared','foreign','collision'):
                    entity_id='schedule.fixture_schedule_'+role
                    row=registry.async_get(entity_id);loaded=stock.get_entity(entity_id)
                    assert type(loaded) is Schedule and loaded.unique_id==row.unique_id and loaded.hass is hass
                    assert loaded.entity_id==row.entity_id and row.platform=='schedule'
                    registry.async_update_entity(entity_id,labels=({foreign_tag} if role=='foreign' else
                        {tag,foreign_tag} if role=='shared' else {tag}))
                    schedule_rows[role]={'entity':entity_id,'id':row.id}
                await hass.async_block_till_done()
                schedule_calls=[]
                hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:schedule_calls.append(event.data.get('domain','?')))
                adjacent=hass.states.get(schedule_rows['adjacent']['entity'])
                empty=hass.states.get(schedule_rows['empty']['entity'])
                assert adjacent.state=='on' and adjacent.attributes['next_event']<end
                assert empty.state=='off' and 'next_event' in empty.attributes and empty.attributes['next_event'] is None
                schedule_fixture={'anchor':owner.entity_id,'owner_id':owner.id,'tag':tag,'rows':schedule_rows,
                    'boundary':adjacent.attributes['next_event'].isoformat(),'next_change':end.isoformat()}
                if schedule_app_test:
                    from custom_components.pilotsuite_single_action import native as schedule_native, zone_schedule_window
                    copied=Path(temp,'custom_components',component).resolve()
                    assert all(Path(module.__file__).resolve().is_relative_to(copied) for module in (schedule_native,zone_schedule_window))
                    from homeassistant.auth.const import GROUP_ID_READ_ONLY
                    reader=await hass.auth.async_create_user('Isolated schedule reader',group_ids=[GROUP_ID_READ_ONLY])
                    assert not reader.is_admin and reader.permissions.check_entity(schedule_rows['adjacent']['entity'],'read')
                    assert not reader.permissions.check_entity(schedule_rows['adjacent']['entity'],'control')
                    reader_refresh=await hass.auth.async_create_refresh_token(reader,client_id=f'http://127.0.0.1:{port}/')
                    # Only the private fixture pipe; never log this credential.
                    schedule_fixture['reader_token']=hass.auth.async_create_access_token(reader_refresh)
            styx_measurement={}
            if styx_measurement_test:
                from homeassistant.const import EVENT_CALL_SERVICE
                from custom_components.pilotsuite_single_action import native as styx_native, dialog as styx_dialog
                copied=Path(temp,'custom_components',component).resolve()
                assert all(Path(module.__file__).resolve().is_relative_to(copied) for module in (styx_native,styx_dialog))
                owner=registry.async_get(native[2]['anchor']);other=registry.async_get(native[3]['anchor'])
                own_tag,=owner.labels-{'habitus_zone'};other_tag,=other.labels-{'habitus_zone'}
                areas=area_registry.async_get(hass)
                own_area=areas.async_update(owner.area_id,name='Arbeitsbereich')
                other_area=areas.async_get_area(other.area_id)
                generic=labels.async_create('Fixture shared metadata').label_id
                registry.async_update_entity(owner.entity_id,labels={own_tag,'habitus_zone',generic})
                registry.async_update_entity(other.entity_id,labels={other_tag,'habitus_zone',generic})
                sensor=registry.async_get_or_create('sensor','protocol_test','fixture_styx_temperature',
                    suggested_object_id='fixture_styx_temperature',original_name='Fixture Styx Temperature',
                    original_device_class='temperature',unit_of_measurement='°C')
                registry.async_update_entity(sensor.entity_id,area_id=own_area.id,labels={own_tag,generic})
                hass.states.async_set(owner.entity_id,'unknown',{'device_class':'occupancy'})
                hass.states.async_set(sensor.entity_id,'21.5',{'device_class':'temperature','unit_of_measurement':'°C'})
                await hass.async_block_till_done()
                styx_calls=[]
                hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:styx_calls.append(event.data.get('domain','?')))
                def styx_measurement_receipt():
                    a,b=registry.async_get(owner.entity_id),registry.async_get(other.entity_id)
                    source=registry.async_get(sensor.entity_id);sample=hass.states.get(source.entity_id);presence=hass.states.get(a.entity_id)
                    assert areas.async_get_area(a.area_id).name=='Arbeitsbereich'
                    assert areas.async_get_area(a.area_id).labels=={own_tag} and other_area.labels=={other_tag}
                    assert a.labels=={own_tag,'habitus_zone',generic} and b.labels=={other_tag,'habitus_zone',generic}
                    assert source.labels=={own_tag,generic} and source.area_id==a.area_id
                    assert source.id==sensor.id and source.entity_id==sample.entity_id and user.permissions.check_entity(source.entity_id,'read')
                    assert sample.state=='21.5' and sample.attributes['device_class']=='temperature' and sample.attributes['unit_of_measurement']=='°C'
                    assert presence.state=='unknown' and presence.attributes['device_class']=='occupancy'
                    return {'anchor':a.entity_id,'owner_id':a.id,'other_owner_id':b.id,'temperature':source.entity_id,'registry_id':source.id,
                        'area':'Arbeitsbereich','state':sample.state,'unit':sample.attributes['unit_of_measurement'],'presence':presence.state,
                        'shared_generic':generic in a.labels and generic in b.labels and generic in source.labels,'service_calls':len(styx_calls)}
                styx_measurement=styx_measurement_receipt()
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
            app_zone_editor={}
            if app_zone_editor_test:
                from aiohttp import ClientSession
                from homeassistant.auth.const import GROUP_ID_READ_ONLY
                from homeassistant.components import frontend
                import hashlib
                assert frontend.async_panel_exists(hass,'pilotsuite-zone')
                assert hass.data[frontend.DATA_PANELS]['pilotsuite-zone'].show_in_sidebar
                anchor,other=native[0]['anchor'],native[1]['anchor']
                candidate=native[1]['light'];owner=registry.async_get(anchor);other_owner=registry.async_get(other)
                tag,=owner.labels-{'habitus_zone'};other_tag,=other_owner.labels-{'habitus_zone'}
                meta=label_registry.async_get(hass).async_create('Fixture Editor Metadata').label_id
                # The actual HA registry groups this inert fixture entity under
                # a real disposable device. No physical device or service is used.
                from homeassistant.helpers import device_registry
                devices=device_registry.async_get(hass)
                hardware=devices.async_get_or_create(config_entry_id=installed.entry_id,
                    identifiers={('protocol_test','editor-fixture-device')},name='Fixture Editor Device')
                hardware=devices.async_update_device(hardware.id,area_id=other_owner.area_id)
                prior_row=registry.async_get(candidate)
                row=registry.async_update_entity(candidate,labels=prior_row.labels|{meta},device_id=hardware.id)
                assert row.id==prior_row.id and row.device_id==hardware.id and devices.async_get(hardware.id) is hardware
                assert tag not in row.labels and other_tag in row.labels and meta in row.labels and row.area_id==other_owner.area_id==hardware.area_id
                assert hass.states.get(candidate).state=='off'
                # Explicit fixture setup is completed before audit subscription.
                # From here count ALL stock registry and service operations,
                # not just the chosen light or its direct service target.
                await hass.async_block_till_done()
                editor_events=[];editor_services=[]
                @callback
                def observe_editor_registry(event):
                    identity=event.data.get({'entity_registry_updated':'entity_id','device_registry_updated':'device_id',
                        'area_registry_updated':'area_id','label_registry_updated':'label_id'}[event.event_type])
                    editor_events.append({'type':event.event_type,'id':identity,'action':event.data.get('action')})
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,observe_editor_registry)
                @callback
                def observe_editor_service(event):
                    editor_services.append({'domain':event.data.get('domain'),'service':event.data.get('service')})
                hass.bus.async_listen('call_service',observe_editor_service)
                def editor_snapshot():
                    row=registry.async_get(candidate);state=hass.states.get(candidate)
                    return {'entity':row.entity_id,'registry_id':row.id,'labels':sorted(row.labels),'area':row.area_id,
                            'device':row.device_id,'state':state.state,'context':state.context.id}
                prior=editor_snapshot()
                reader=await hass.auth.async_create_user('isolated-zone-editor-reader',group_ids=[GROUP_ID_READ_ONLY])
                editor_reader=await hass.auth.async_create_refresh_token(reader,client_id=f'http://127.0.0.1:{port}/')
                assert not reader.is_admin and reader.permissions.check_entity(candidate,'read')
                async with ClientSession() as web:
                    async with web.ws_connect(f'http://127.0.0.1:{port}/api/websocket') as sock:
                        assert (await sock.receive_json())['type']=='auth_required'
                        await sock.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(editor_reader)})
                        assert (await sock.receive_json())['type']=='auth_ok'
                        await sock.send_json({'id':1,'type':component+'/zone_label_membership','anchor':anchor,'entity':candidate,'action':'inspect'})
                        denied=await sock.receive_json(timeout=20);assert denied.get('success') is False
                        await sock.send_json({'id':2,'type':component+'/workspace','anchor':anchor,'include_zone_membership_review':True})
                        reader_scope=await sock.receive_json(timeout=20)
                        assert reader_scope.get('success') is False or 'zone_membership_review' not in reader_scope.get('result',{})
                await hass.async_block_till_done()
                assert editor_events==[] and editor_services==[] and editor_snapshot()==prior
                app_zone_editor={'anchor':anchor,'other_anchor':other,'tag':tag,'other_tag':other_tag,'metadata':meta,
                    'candidate':candidate,'before':prior,'reader_denied':True,'reader_review_absent':True,'stock_config_entry_loaded':True,
                    'source_hashes':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','zone.js','zone_membership_review.py')}}
            app_manual_route={}
            if app_route_fixture:
                from datetime import datetime, timezone
                from time import monotonic
                import hashlib
                from homeassistant.components.light import LightEntity,ColorMode,DATA_COMPONENT
                from homeassistant.components.recorder import get_instance,history
                from homeassistant.helpers.storage import Store
                from custom_components.pilotsuite_single_action import native as manual_native,native_finite_learning,native_motion_proposal_source
                from custom_components.pilotsuite_single_action.brain_motion_routes import Place
                from custom_components.pilotsuite_single_action.scene_scope import native_scene
                assert_disposable_modules(copied,'.native','.native_finite_learning','.native_motion_proposal_source','.scene_scope')
                assert native_finite_learning.MOTION_PROPOSALS_READY is app_finite_route_test and native_motion_proposal_source.MOTION_PROPOSALS_READY is app_finite_route_test
                gate_file='native_motion_proposal_source.py';gate_bytes=(src/gate_file).read_bytes()
                assert gate_bytes.count(b'MOTION_PROPOSALS_READY=False')==1
                expected_gate_bytes=gate_bytes.replace(b'MOTION_PROPOSALS_READY=False',b'MOTION_PROPOSALS_READY=True') if app_finite_route_test else gate_bytes
                assert (copied/gate_file).read_bytes()==expected_gate_bytes
                assert native_finite_learning.finite_learning_supported(hass,hass.data[component])
                manual_pair=(native[11]['anchor'],native[12]['anchor']);manual_sensors=[];manual_tags=[];manual_areas=[]
                manual_area_registry=area_registry.async_get(hass)
                for name,anchor in zip(('a','b'),manual_pair,strict=True):
                    owner=registry.async_get(anchor);owner_tag,=owner.labels-{'habitus_zone'}
                    assert manual_area_registry.async_get_area(owner.area_id).labels=={owner_tag} and user.permissions.check_entity(anchor,'read')
                    key=f'route_manual_motion_{name}'
                    row=registry.async_get_or_create('binary_sensor','protocol_test',key,suggested_object_id=key,original_device_class='motion')
                    assert row.entity_id=='binary_sensor.'+key
                    registry.async_update_entity(row.entity_id,area_id=owner.area_id,labels={owner_tag})
                    hass.states.async_set(row.entity_id,'off',{'device_class':'motion'})
                    manual_sensors.append(row.entity_id);manual_tags.append(owner_tag);manual_areas.append(owner.area_id)
                class RouteManualFixtureLight(LightEntity):
                    _attr_name='Route manual fixture light'
                    _attr_unique_id='route_manual_fixture_light'
                    _attr_supported_color_modes={ColorMode.ONOFF}
                    _attr_color_mode=ColorMode.ONOFF
                    _attr_is_on=False
                    _attr_should_poll=False
                    async def async_turn_on(self,**kwargs):raise AssertionError('No fixture light action permitted')
                    async def async_turn_off(self,**kwargs):raise AssertionError('No fixture light action permitted')
                leaf_obj=RouteManualFixtureLight()
                await hass.data[DATA_COMPONENT].async_add_entities([leaf_obj]);await hass.async_block_till_done()
                leaf=leaf_obj.entity_id;assert leaf=='light.route_manual_fixture_light' and registry.async_get(leaf) and leaf_obj.registry_entry is registry.async_get(leaf)
                scene=registry.async_get_entity_id('scene','homeassistant','fixture_manual_route_arrival')
                rule=registry.async_get_entity_id('automation','automation','fixture_manual_route_existing')
                assert scene=='scene.route_manual_arrival_fixture' and rule=='automation.route_manual_existing_fixture'
                assert labels.async_get_label('pilotsuite_control') and labels.async_get_label('pilotsuite_zone_scene')
                registry.async_update_entity(leaf,area_id=manual_areas[1],labels={manual_tags[1],'pilotsuite_control'})
                registry.async_update_entity(scene,area_id=manual_areas[1],labels={manual_tags[1],'pilotsuite_control','pilotsuite_zone_scene'})
                registry.async_update_entity(rule,area_id=manual_areas[1],labels={manual_tags[1]})
                await hass.async_block_till_done();manual_recorder=get_instance(hass);await manual_recorder.async_block_till_done()
                manual_binding=native_scene(hass,manual_pair[1],scene,user)
                assert manual_binding and manual_binding[2]==(leaf,) and hass.states.get(rule).attributes.get('id')=='fixture_manual_route_existing'
                assigned=await manual_native.route_assignments(hass,user)
                assert assigned=={key:Place(anchor,'') for key,anchor in zip(manual_sensors,manual_pair,strict=True)},('Unexpected motion roster; no unrelated registry edits',assigned)
                # Observe the full manual journey only after the standard
                # stock fixture's unrelated historical setup and explicit scene
                # registrations have settled. No assertion about setup services.
                await hass.async_block_till_done();await manual_recorder.async_block_till_done()
                manual_registry=[];manual_services=[]
                @callback
                def observe_manual_registry(event):
                    identity=event.data.get({'entity_registry_updated':'entity_id','device_registry_updated':'device_id','area_registry_updated':'area_id','label_registry_updated':'label_id'}[event.event_type])
                    manual_registry.append({'type':event.event_type,'id':identity,'action':event.data.get('action')})
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,observe_manual_registry)
                @callback
                def observe_manual_service(event):
                    manual_services.append({'domain':event.data.get('domain'),'service':event.data.get('service')})
                hass.bus.async_listen('call_service',observe_manual_service)
                def manual_snapshot():
                    return {key:(hass.states.get(key).state,hass.states.get(key).context.id,registry.async_get(key).id,registry.async_get(key).area_id,sorted(registry.async_get(key).labels)) for key in (*manual_pair,leaf,scene,rule)}
                manual_before=manual_snapshot();manual_observed=False;finite_observed=False
                app_manual_route={'pair':manual_pair,'sensors':manual_sensors,'scene':scene,'rule':rule,'leaf':leaf,'gate':app_finite_route_test,
                    'source_hashes':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','native_finite_learning.py','native_motion_proposal_source.py','brain_motion_routes_view.js','zone.js')}}
            fixed_daily={}
            if fixed_daily_test:
                import hashlib,math
                from homeassistant.components.automation.entity import AutomationEntity
                from homeassistant.helpers.entity_component import DATA_INSTANCES
                from custom_components.pilotsuite_single_action import native as daily_native, brain_topology as daily_topology
                assert_disposable_modules(copied,'.native','.brain_topology')
                daily_owner=registry.async_get(native[2]['anchor']);daily_tag,=daily_owner.labels-{'habitus_zone'}
                daily_entity=registry.async_get_entity_id('automation','automation','fixture_fixed_daily')
                daily_runtime=hass.data[DATA_INSTANCES]['automation'].get_entity(daily_entity)
                daily_row=registry.async_get(daily_entity)
                assert type(daily_runtime) is AutomationEntity and daily_runtime.hass is hass and daily_runtime.registry_entry is daily_row
                assert daily_runtime.unique_id==daily_row.unique_id=='fixture_fixed_daily' and daily_runtime.raw_config['triggers'][0]['at']==daily_literal
                registry.async_update_entity(daily_entity,labels={daily_tag},area_id=daily_owner.area_id)
                await hass.async_block_till_done()
                daily_events=[];daily_services=[]
                @callback
                def observe_daily_registry(event):
                    daily_events.append((event.event_type,event.data.get('action')))
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,observe_daily_registry)
                hass.bus.async_listen('call_service',lambda event:daily_services.append(event.data.get('domain')))
                def daily_receipt():
                    row=registry.async_get(daily_entity);state=hass.states.get(daily_entity)
                    assert row.id==daily_row.id and row.area_id==daily_owner.area_id and row.labels=={daily_tag}
                    assert daily_runtime is hass.data[DATA_INSTANCES]['automation'].get_entity(daily_entity) and daily_runtime.is_on and state.state=='on'
                    assert state.attributes['id']=='fixture_fixed_daily' and state.attributes.get('last_triggered') is None
                    raw=state.last_updated_timestamp
                    assert type(raw) in (float,int) and math.isfinite(raw) and raw>0
                    assert datetime.fromtimestamp(raw,timezone.utc)==state.last_updated
                    return {'raw_timestamp':raw,'native_ms':int(raw*1000),'mode':state.attributes['mode'],'reported_runs':state.attributes['current'],
                        'entity':daily_entity,'name':state.name,'registry_id':row.id,'state_updated':state.last_updated.isoformat(),
                        'context':state.context.id,'state':state.state,'literal':daily_literal,'deadline':daily_deadline.isoformat(),'services':len(daily_services),'registry_events':len(daily_events)}
                daily_state=hass.states.get(daily_entity)
                daily_before=daily_receipt()
                fixed_daily={'anchor':daily_owner.entity_id,'receipt':daily_before,'source_hashes':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','brain_topology.py','native_brain.js','zone.js')}}
            device_shortcuts={}
            if device_shortcuts_test:
                from types import MappingProxyType
                from homeassistant import config_entries
                from homeassistant.const import EVENT_CALL_SERVICE
                from homeassistant.helpers import device_registry
                owner=registry.async_get(native[0]['anchor'])
                shortcut_tag,=owner.labels-{'habitus_zone'}
                shortcut_entry=config_entries.ConfigEntry(data={'kind':'device-shortcuts-browser-fixture'},domain=component,
                    source=config_entries.SOURCE_IGNORE,version=1,minor_version=1,options={},subentries_data=None,
                    discovery_keys=MappingProxyType({}),title='Device shortcuts browser fixture',unique_id='device-shortcuts-browser-fixture',
                    state=config_entries.ConfigEntryState.LOADED)
                await hass.config_entries.async_add(shortcut_entry)
                shortcut_devices=device_registry.async_get(hass)
                shortcut_rows={}
                shortcut_seeded={};shortcut_returned={}
                # Existing long light group plus one same-zone inert row. Only
                # this opt-in mode attaches real stock registry device IDs.
                for index in range(1,9):
                    key=f'pilot_inventory_light_{index}'
                    row=registry.async_get_or_create('light','protocol_test',key,suggested_object_id=f'native_inventory_light_{index}')
                    dev=shortcut_devices.async_get_or_create(config_entry_id=shortcut_entry.entry_id,
                        identifiers={('protocol_test',f'shortcut_light_{index}')},name=f'Fixture shortcut light {index}')
                    dev=shortcut_devices.async_update_device(dev.id,area_id=owner.area_id)
                    row_id=row.id
                    seeded=hass.states.get(row.entity_id)
                    shortcut_seeded[str(index)]=seeded
                    row=registry.async_update_entity(row.entity_id,area_id=None,labels={shortcut_tag},device_id=dev.id,
                        config_entry_id=shortcut_entry.entry_id,original_name=f'ZZ Fixture Leuchte {index}')
                    assert (row.area_id is None and dev.area_id==owner.area_id and
                            shortcut_devices.async_get(dev.id) is dev and row.original_name==f'ZZ Fixture Leuchte {index}' and
                            row.id==row_id and row.device_id==dev.id and row.labels=={shortcut_tag} and
                            row.config_entry_id==shortcut_entry.entry_id)
                    if index==8:hass.states.async_set(row.entity_id,'off',{'friendly_name':f'ZZ Fixture Leuchte {index}','supported_features':0})
                    def state_details(sample):
                        if sample is None:return None
                        return {'state':sample.state,'name':sample.attributes.get('friendly_name'),
                            'restored':sample.attributes.get('restored'),'assumed':sample.attributes.get('assumed_state'),
                            'context_id':sample.context.id}
                    print('shortcut stock registry immediate '+json.dumps({'index':index,
                        'returned_is_current':registry.async_get(row.entity_id) is row,
                        'original_seed':state_details(seeded),'current_state':state_details(hass.states.get(row.entity_id))}),file=sys.stderr,flush=True)
                    shortcut_returned[str(index)]=row
                    shortcut_rows[str(index)]={'entity':row.entity_id,'registry_id':row.id,'device_id':dev.id,'label_id':shortcut_tag}
                await hass.async_block_till_done()
                for index,expected in shortcut_rows.items():
                    row=registry.async_get(expected['entity']);dev=shortcut_devices.async_get(expected['device_id']);sample=hass.states.get(expected['entity'])
                    print('shortcut stock registry settled '+json.dumps({'index':index,'row_id_matches':row.id==expected['registry_id'],
                        'returned_is_current':shortcut_returned[index] is row,'row_is_current':registry.async_get(row.entity_id) is row,'device_id_matches':row.device_id==expected['device_id'],
                        'device_is_current':shortcut_devices.async_get(dev.id) is dev,'device_area_matches':dev.area_id==owner.area_id,
                        'entity_area':row.area_id,'original_name':row.original_name,'config_matches':row.config_entry_id==shortcut_entry.entry_id,
                        'labels':sorted(row.labels),'original_seed':state_details(shortcut_seeded[index]),
                        'current_state':state_details(sample)}),file=sys.stderr,flush=True)
                    assert (registry.async_get(row.entity_id) is row and row.id==expected['registry_id'] and
                            row.device_id==expected['device_id'] and row.config_entry_id==shortcut_entry.entry_id and
                            row.labels=={shortcut_tag} and row.original_name==f'ZZ Fixture Leuchte {index}' and
                            row.area_id is None and dev.area_id==owner.area_id and shortcut_devices.async_get(dev.id) is dev)
                    assert sample is not None and sample.entity_id==row.entity_id and sample.state=='off' and sample.attributes.get('friendly_name')==f'ZZ Fixture Leuchte {index}' and all(key not in sample.attributes or sample.attributes[key] is False for key in ('restored','assumed_state'))
                shortcut_services=[]
                @callback
                def observe_shortcut_service(event):
                    shortcut_services.append({'domain':event.data.get('domain'),'service':event.data.get('service')})
                hass.bus.async_listen(EVENT_CALL_SERVICE,observe_shortcut_service)
                device_shortcuts={'anchor':owner.entity_id,'owner_id':owner.id,'rows':shortcut_rows}
            app_undo={}
            if undo_host_test:
                import hashlib
                from aiohttp import ClientSession
                from homeassistant.components.light import LightEntity,ColorMode,DATA_COMPONENT
                from homeassistant.components.recorder import get_instance
                from custom_components.pilotsuite_single_action import native_direct_undo_timeline,native_scene_live_test
                from custom_components.pilotsuite_single_action.native import current
                assert_disposable_modules(copied,'.native','.executor','.native_direct_undo_timeline')
                assert native_direct_undo_timeline.DIRECT_WITNESSED_UNDO_READY is True
                assert native_scene_live_test.SCENE_LIVE_TEST_READY is native_scene_live_test.DIRECT_UNDO_TIMELINE_READY is native_scene_live_test.ZONE_UNDO_TIMELINE_READY is False
                assert undo_gate_source.read_bytes()==undo_gate_bytes and undo_gate_copy.read_bytes()==undo_gate_expected
                undo_owner=registry.async_get(native[11]['anchor']);undo_tag,=undo_owner.labels-{'habitus_zone'}
                class UndoHostFixtureLight(LightEntity):
                    _attr_supported_color_modes={ColorMode.ONOFF}
                    _attr_color_mode=ColorMode.ONOFF
                    _attr_is_on=False
                    _attr_should_poll=False
                    def __init__(self,index):
                        self._attr_name=f'Fixture Undo Light {index:02d}'
                        self._attr_unique_id=f'fixture_undo_light_{index:02d}'
                    async def async_turn_on(self,**kwargs):
                        self._attr_is_on=True;self.async_write_ha_state()
                    async def async_turn_off(self,**kwargs):
                        self._attr_is_on=False;self.async_write_ha_state()
                undo_count=2 if native_undo_test else 6
                undo_lights=[UndoHostFixtureLight(i) for i in range(1,undo_count+1)]
                await hass.data[DATA_COMPONENT].async_add_entities(undo_lights);await hass.async_block_till_done()
                undo_entities=[obj.entity_id for obj in undo_lights]
                assert undo_entities==[f'light.fixture_undo_light_{i:02d}' for i in range(1,undo_count+1)]
                for obj in undo_lights:
                    assert obj.registry_entry is registry.async_get(obj.entity_id) and hass.states.get(obj.entity_id).state=='off'
                    registry.async_update_entity(obj.entity_id,area_id=undo_owner.area_id,labels={undo_tag,'pilotsuite_control'})
                await hass.async_block_till_done()
                undo_bindings={e:current(hass,undo_owner.entity_id,e)[0] for e in undo_entities}
                undo_identity={}
                for obj in undo_lights:
                    e=obj.entity_id;row=registry.async_get(e);bound=undo_bindings[e]
                    assert bound.zone_id==undo_owner.entity_id and bound.member_id==e and bound.registry_id==row.id
                    assert row.unique_id==obj.unique_id and row.device_id is None and row.area_id==undo_owner.area_id and row.labels=={undo_tag,'pilotsuite_control'}
                    undo_identity[e]=(row.id,row.unique_id,row.device_id,row.area_id,tuple(sorted(row.labels)),bound.revision)
                undo_decisions=hass.data[component]
                undo_grant_keys={(e,a):undo_decisions._key(user.id,bound,a) for e,bound in undo_bindings.items() for a in ('turn_on','turn_off')}
                assert len(undo_grant_keys)==len(set(undo_grant_keys.values()))==2*undo_count
                undo_expected_grants=set(undo_grant_keys.values())
                async def undo_grant_snapshot():
                    epoch,present=await hass.async_add_executor_job(undo_decisions._ledger.grant_snapshot,tuple(undo_grant_keys.values()))
                    assert type(epoch) is int and epoch>0 and present==undo_expected_grants
                    return {'epoch':epoch,'grants':{e:sorted(a for a in ('turn_on','turn_off') if undo_grant_keys[e,a] in present) for e in undo_entities}}
                async def undo_ws_requests(requests):
                    async with ClientSession() as web,web.ws_connect(f'http://127.0.0.1:{port}/api/websocket') as sock:
                        assert (await sock.receive_json())['type']=='auth_required';await sock.send_json({'type':'auth','access_token':token});assert (await sock.receive_json())['type']=='auth_ok'
                        results=[]
                        for ident,msg in enumerate(requests,1):
                            await sock.send_json({'id':ident,**msg});answer=await sock.receive_json(timeout=8)
                            assert answer['id']==ident and answer['success'] is True,(msg['type'],answer.get('error'))
                            results.append(answer.get('result'))
                        return results
                def undo_grant_message(entity,action,operation='grant'):
                    bound=undo_bindings[entity]
                    return {'type':component+'/change','operation':operation,'user_id':user.id,'zone_id':undo_owner.entity_id,'registry_id':bound.registry_id,'binding_revision':bound.revision,'member_id':entity,'action':action}
                await undo_ws_requests([undo_grant_message(e,a) for e in undo_entities for a in ('turn_on','turn_off')])
                await hass.async_block_till_done();undo_recorder=get_instance(hass);await undo_recorder.async_block_till_done()
                undo_grants_before=await undo_grant_snapshot();undo_epoch=undo_grants_before['epoch']
                undo_events=[];undo_services=[];undo_expected_events=[];undo_registry_revoked=False
                @callback
                def observe_undo_registry(event):
                    identity=event.data.get({'entity_registry_updated':'entity_id','device_registry_updated':'device_id','area_registry_updated':'area_id','label_registry_updated':'label_id'}[event.event_type])
                    undo_events.append({'type':event.event_type,'id':identity,'action':event.data.get('action')})
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,observe_undo_registry)
                @callback
                def observe_undo_service(event):
                    target=event.data.get('service_data',{}).get('entity_id')
                    undo_services.append({'domain':event.data.get('domain'),'service':event.data.get('service'),'entity':target,'context':event.context.id})
                hass.bus.async_listen('call_service',observe_undo_service)
                def undo_snapshot():
                    out={}
                    for obj in undo_lights:
                        e=obj.entity_id;row=registry.async_get(e);state=hass.states.get(e)
                        binding=current(hass,undo_owner.entity_id,e)
                        assert obj.registry_entry is row and row.unique_id==obj.unique_id
                        if native_undo_test and undo_registry_revoked and e==undo_entities[0]:
                            assert binding is None and row.labels=={'pilotsuite_control'}
                            assert (row.id,row.unique_id,row.device_id,row.area_id)==undo_identity[e][:4]
                            revision=None
                        else:
                            bound=binding[0];assert bound==undo_bindings[e]
                            assert (row.id,row.unique_id,row.device_id,row.area_id,tuple(sorted(row.labels)),bound.revision)==undo_identity[e]
                            revision=bound.revision
                        out[e]={'state':state.state,'context':state.context.id,'id':row.id,'unique_id':row.unique_id,
                            'device':row.device_id,'area':row.area_id,'labels':sorted(row.labels),'revision':revision,'updated':state.last_updated.isoformat()}
                    return out
                undo_before=undo_snapshot()
                undo_hashes={name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','executor.py','native_direct_undo_timeline.py','native_scene_live_test.py','zone.js','zone_activity_panel.js')}
                app_undo={'anchor':undo_owner.entity_id,'entities':undo_entities,'before':undo_before,'grants_before':undo_grants_before,'source_hashes':undo_hashes,'canonical_gate_hash':hashlib.sha256(undo_gate_bytes).hexdigest(),'staged_gate_hash':hashlib.sha256(undo_gate_expected).hexdigest()}
            admin_discovery={}
            if admin_discovery_test:
                import hashlib
                from homeassistant.auth.const import GROUP_ID_USER
                from homeassistant.auth import EVENT_USER_UPDATED
                from homeassistant.helpers.entity_registry import RegistryEntryHider,RegistryEntryDisabler
                from custom_components.pilotsuite_single_action import native as discovery_native
                assert_disposable_modules(copied,'.native')
                assert discovery_native.ADMIN_ZONE_DISCOVERY_READY is True
                assert discovery_native.NATIVE_MANAGEMENT_WATCH_READY is admin_discovery_watch_test and discovery_gate_bytes.count(b'NATIVE_MANAGEMENT_WATCH_READY = False')==1
                assert discovery_gate_source.read_bytes()==discovery_gate_bytes and discovery_gate_copy.read_bytes()==discovery_gate_expected
                discovery_anchor=registry.async_get(native[2]['anchor']);discovery_other=registry.async_get(native[1]['anchor'])
                discovery_tag,=discovery_anchor.labels-{'habitus_zone'}
                discovery_other_tag,=discovery_other.labels-{'habitus_zone'}
                assert discovery_tag!=discovery_other_tag
                discovery_entities=[]
                for i in range(550):
                    suggested=f'fixture_discovery_{i:03d}'
                    row=registry.async_get_or_create('light','protocol_test',suggested,suggested_object_id=suggested,original_name=f'Fixture Discovery {i:03d}')
                    assert row.entity_id=='light.'+suggested
                    registry.async_update_entity(row.entity_id,area_id=discovery_anchor.area_id,labels={discovery_tag} if i==0 else {discovery_other_tag} if i==1 else set())
                    discovery_entities.append(row.entity_id)
                if admin_configured_ui_save_test:
                    discovery_preserve_label=labels.async_create('Fixture Discovery Preserve').label_id
                    assert discovery_preserve_label not in (discovery_tag,discovery_other_tag,'habitus_zone')
                    discovery_save_entity='light.fixture_discovery_001' if admin_configured_ui_shared_review_save_test else 'light.fixture_discovery_003'
                    discovery_save_candidate=registry.async_get(discovery_save_entity)
                    initial_zone_labels={discovery_other_tag} if admin_configured_ui_shared_review_save_test else set()
                    assert discovery_save_candidate.labels==initial_zone_labels and discovery_save_candidate.area_id==discovery_anchor.area_id
                    discovery_save_before_labels=frozenset(initial_zone_labels | {discovery_preserve_label})
                    discovery_save_candidate=registry.async_update_entity(discovery_save_candidate.entity_id,labels=set(discovery_save_before_labels))
                    assert discovery_save_candidate.labels==discovery_save_before_labels
                    assert hass.states.get(discovery_save_candidate.entity_id) is None
                    discovery_preserve_row=labels.async_get_label(discovery_preserve_label)
                    assert discovery_preserve_row is not None
                for suffix,hidden,disabled in [('hidden',RegistryEntryHider.USER,None),('disabled',None,RegistryEntryDisabler.USER)]:
                    row=registry.async_get_or_create('light','protocol_test',f'fixture_discovery_{suffix}',suggested_object_id=f'fixture_discovery_{suffix}',original_name=f'Fixture Discovery {suffix}')
                    assert row.entity_id=='light.fixture_discovery_'+suffix
                    registry.async_update_entity(row.entity_id,area_id=discovery_anchor.area_id,hidden_by=hidden,disabled_by=disabled)
                await hass.async_block_till_done()
                assert len(discovery_entities)==550 and len({registry.async_get(key).id for key in discovery_entities})==550
                discovery_configured={}
                if admin_configured_discovery_test:
                    from homeassistant.components.light import LightEntity,ColorMode,DATA_COMPONENT
                    from homeassistant.components.automation.entity import AutomationEntity
                    from homeassistant.components.homeassistant.scene import DATA_PLATFORM,HomeAssistantScene
                    from homeassistant.core import State
                    from custom_components.pilotsuite_single_action.parameters import native_component
                    assert_disposable_modules(copied,'.native','.brain_topology','.zone_membership_review')
                    class DiscoveryFixtureLight(LightEntity):
                        _attr_supported_color_modes={ColorMode.ONOFF};_attr_color_mode=ColorMode.ONOFF;_attr_is_on=False;_attr_should_poll=False
                        def __init__(self,role):
                            self._attr_name='Fixture Configured Discovery '+role.title();self._attr_unique_id='fixture_configured_discovery_'+role
                        async def async_turn_on(self,**kwargs):raise AssertionError('No fixture action permitted')
                        async def async_turn_off(self,**kwargs):raise AssertionError('No fixture action permitted')
                    leaves={role:DiscoveryFixtureLight(role) for role in ('local','foreign','hidden')}
                    await hass.data[DATA_COMPONENT].async_add_entities(list(leaves.values()));await hass.async_block_till_done()
                    for role,obj in leaves.items():
                        entity=f'light.fixture_configured_discovery_{role}';assert obj.entity_id==entity and obj.registry_entry is registry.async_get(entity)
                        owner=discovery_other if role=='foreign' else discovery_anchor;tag=discovery_other_tag if role=='foreign' else discovery_tag
                        registry.async_update_entity(entity,area_id=owner.area_id,labels={tag},hidden_by=RegistryEntryHider.USER if role=='hidden' else None)
                    delete_label=labels.async_get_label('delete') or labels.async_create('delete');assert delete_label.label_id=='delete'
                    automation_component=native_component(hass,'automation');assert automation_component is not None
                    sources={};runtime={}
                    for role,_,enabled in discovery_specs:
                        uid=f'fixture_configured_discovery_{role}';entity=registry.async_get_entity_id('automation','automation',uid);assert entity==f'automation.fixture_configured_discovery_{role}'
                        obj=automation_component.get_entity(entity);assert type(obj) is AutomationEntity and obj.unique_id==uid and obj.hass is hass and obj.entity_id==entity
                        registry.async_update_entity(entity,area_id=None,labels={'delete'} if role=='delete' else set(),hidden_by=RegistryEntryHider.USER if role=='hidden' else None)
                        sources[role]=entity;runtime[entity]=obj
                    uid='fixture_configured_discovery_scene';entity=registry.async_get_entity_id('scene','homeassistant',uid);assert entity=='scene.fixture_configured_discovery_scene'
                    obj=hass.data[DATA_PLATFORM].entities[entity];assert type(obj) is HomeAssistantScene and obj.hass is hass and obj.from_service is False and obj.unique_id==uid
                    registry.async_update_entity(entity,area_id=None,labels=set());sources['scene']=entity;runtime[entity]=obj
                    await hass.async_block_till_done()
                    for role,entity in sources.items():
                        current=registry.async_get(entity);sample=hass.states.get(entity);obj=runtime[entity]
                        assert obj.registry_entry is current and type(sample) is State and sample.entity_id==entity and sample.attributes.get('id')==obj.unique_id
                        assert current.area_id is None and current.labels==({'delete'} if role=='delete' else set())
                        if role=='scene':
                            assert set(obj.scene_config.states)=={leaf.entity_id for leaf in leaves.values()}==set(sample.attributes['entity_id'])
                            assert all(type(member) is State and member.entity_id==key for key,member in obj.scene_config.states.items())
                        else:assert sample.state==('off' if role=='disabled' else 'on') and obj.is_on is (role!='disabled')
                    for role,obj in leaves.items():
                        current=registry.async_get(obj.entity_id);sample=hass.states.get(obj.entity_id);assert obj.registry_entry is current and type(sample) is State and sample.entity_id==obj.entity_id and sample.state=='off'
                        assert user.permissions.check_entity(obj.entity_id,'read')
                    configured_before={key:(registry.async_get(key),hass.states.get(key),obj) for key,obj in {**runtime,**{obj.entity_id:obj for obj in leaves.values()}}.items()}
                    discovery_configured={'sources':sources,'leaves':{role:obj.entity_id for role,obj in leaves.items()},'loaded_sha':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('brain_topology.py','zone_membership_review.py')}}
                discovery_events=[];discovery_services=[];discovery_roles=[];discovery_registry_mutated=False;discovery_registry_receipts=[]
                if admin_discovery_registry_test:
                    @callback
                    def observe_discovery_registry(event):
                        discovery_registry_receipts.append((event.data.get('entity_id'),event.data.get('action')))
                    hass.bus.async_listen('entity_registry_updated',observe_discovery_registry)
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,lambda event:discovery_events.append(event.event_type))
                hass.bus.async_listen('call_service',lambda event:discovery_services.append(event.event_type))
                @callback
                def observe_discovery_role(event):
                    if event.data.get('user_id')==user.id:discovery_roles.append(event.event_type)
                hass.bus.async_listen(EVENT_USER_UPDATED,observe_discovery_role)
                admin_discovery={'anchor':discovery_anchor.entity_id,'actor':user.id,'reader':discovery_reader.id,'visible':discovery_entities,
                    'canonical_gate_sha':hashlib.sha256(discovery_gate_bytes).hexdigest(),'copied_gate_sha':hashlib.sha256(discovery_gate_expected).hexdigest(),
                    'projector_sha':hashlib.sha256((copied/'zone_membership_review.py').read_bytes()).hexdigest()}
                if admin_configured_discovery_test:admin_discovery['configured']=discovery_configured
                if admin_configured_ui_test:
                    assert (copied/'zone.js').read_bytes()==(src/'zone.js').read_bytes()
                    admin_discovery['zone_sha']=hashlib.sha256((copied/'zone.js').read_bytes()).hexdigest()
                    discovery_ui_candidate=registry.async_get('light.fixture_discovery_002')
                    assert discovery_ui_candidate.labels==set() and discovery_ui_candidate.area_id==discovery_anchor.area_id
                    admin_discovery['editor_candidate']={'entity':discovery_ui_candidate.entity_id,'label':discovery_tag,'untagged':True}
                    if admin_configured_ui_save_test:admin_discovery['editor_save_candidate']={'entity':discovery_save_candidate.entity_id,'label':discovery_tag,'preserve':discovery_preserve_label,
                        **({'other_zone_tag':discovery_other_tag} if admin_configured_ui_shared_review_save_test else {})}
            qualified_humidity={}
            if humidity_test:
                import hashlib
                from datetime import datetime,timezone
                from homeassistant.components.recorder import get_instance,history
                from custom_components.pilotsuite_single_action.native import workspace_readings,workspace_sensors
                assert_disposable_modules(copied,'.native')
                humidity_owner=registry.async_get(native[2]['anchor']);humidity_tag,=humidity_owner.labels-{'habitus_zone'}
                humidity_slug=humidity_tag+'_luftfeuchtigkeit'
                humidity_row=registry.async_get_or_create('sensor','protocol_test','fixture_qualified_humidity',suggested_object_id=humidity_slug,original_name='Fixture Qualified Humidity',original_device_class='humidity',unit_of_measurement='%')
                humidity_entity=humidity_row.entity_id;assert humidity_entity=='sensor.'+humidity_slug
                from copy import deepcopy
                from custom_components.pilotsuite_single_action.habitus_views import zone_summary_refs
                humidity_dashboard=deepcopy(await dash.async_load(False))
                assert not any(view.get('path')==humidity_tag for view in humidity_dashboard['views'])
                humidity_dashboard['views'].append({'path':humidity_tag,'title':'Fixture Humidity Zone','cards':[{'type':'tile','entity':humidity_entity}]})
                await dash.async_save(humidity_dashboard)
                assert zone_summary_refs(await dash.async_load(False),humidity_tag)=={humidity_entity}
                registry.async_update_entity(humidity_entity,area_id=humidity_owner.area_id,labels={humidity_tag})
                humidity_attrs={'friendly_name':'Fixture Qualified Humidity','device_class':'humidity','unit_of_measurement':'%'}
                humidity_opened=datetime.now(timezone.utc);hass.states.async_set(humidity_entity,'57',humidity_attrs)
                humidity_recorder=get_instance(hass);await hass.async_block_till_done();await humidity_recorder.async_block_till_done()
                humidity_events=[];humidity_services=[]
                @callback
                def observe_humidity_registry(event):
                    humidity_events.append(event.event_type)
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,observe_humidity_registry)
                hass.bus.async_listen('call_service',lambda event:humidity_services.append(event.data.get('domain')))
                humidity_identity=registry.async_get(humidity_entity)
                def humidity_snapshot():
                    row=registry.async_get(humidity_entity);state=hass.states.get(humidity_entity)
                    assert row is humidity_identity and row.id==humidity_row.id and row.area_id==humidity_owner.area_id and row.labels=={humidity_tag} and state.entity_id==humidity_entity
                    raw=state.state;valid=raw in ('0','57','100')
                    measured=[r for r in workspace_readings(hass,registry,user,humidity_owner.entity_id) if r['kind']=='humidity']
                    assert measured==([{'entity':humidity_entity,'name':'Fixture Qualified Humidity','kind':'humidity','value':float(raw),'unit':'%'}] if valid else []),measured
                    raw_rows=[r for r in workspace_sensors(hass,registry,user,humidity_owner.entity_id)['items'] if r['entity']==humidity_entity]
                    assert len(raw_rows)==1 and raw_rows[0]['state']==raw
                    return {'entity':humidity_entity,'id':row.id,'area':row.area_id,'labels':sorted(row.labels),'state':raw,'context':state.context.id,'updated':state.last_updated.isoformat(),'qualified':measured,'raw':raw_rows[0]['state']}
                qualified_humidity={'anchor':humidity_owner.entity_id,'owner_id':humidity_owner.id,'initial':humidity_snapshot(),
                    'source_hashes':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','zone.js')}}
            qualified_temperature={}
            if temperature_test:
                import hashlib
                from datetime import datetime,timezone
                from homeassistant.components.recorder import get_instance,history
                from custom_components.pilotsuite_single_action.native import workspace_readings,workspace_sensors
                assert_disposable_modules(copied,'.native')
                temperature_owner=registry.async_get(native[2]['anchor']);temperature_tag,=temperature_owner.labels-{'habitus_zone'}
                temperature_slug=temperature_tag+'_temperatur'
                temperature_row=registry.async_get_or_create('sensor','protocol_test','fixture_qualified_temperature',suggested_object_id=temperature_slug,original_name='Fixture Qualified Temperature',original_device_class='temperature',unit_of_measurement=temperature_unit)
                temperature_entity=temperature_row.entity_id;assert temperature_entity=='sensor.'+temperature_slug
                from copy import deepcopy
                from custom_components.pilotsuite_single_action.habitus_views import zone_summary_refs
                temperature_dashboard=deepcopy(await dash.async_load(False))
                assert not any(view.get('path')==temperature_tag for view in temperature_dashboard['views'])
                temperature_dashboard['views'].append({'path':temperature_tag,'title':'Fixture Temperature Zone','cards':[{'type':'tile','entity':temperature_entity}]})
                await dash.async_save(temperature_dashboard)
                assert zone_summary_refs(await dash.async_load(False),temperature_tag)=={temperature_entity}
                registry.async_update_entity(temperature_entity,area_id=temperature_owner.area_id,labels={temperature_tag})
                temperature_attrs={'friendly_name':'Fixture Qualified Temperature','device_class':'temperature','unit_of_measurement':temperature_unit}
                temperature_opened=datetime.now(timezone.utc);hass.states.async_set(temperature_entity,'30',temperature_attrs)
                temperature_recorder=get_instance(hass);await hass.async_block_till_done();await temperature_recorder.async_block_till_done()
                temperature_events=[];temperature_services=[]
                @callback
                def observe_temperature_registry(event):
                    temperature_events.append(event.event_type)
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,observe_temperature_registry)
                hass.bus.async_listen('call_service',lambda event:temperature_services.append(event.data.get('domain')))
                temperature_identity=registry.async_get(temperature_entity)
                def temperature_snapshot():
                    row=registry.async_get(temperature_entity);state=hass.states.get(temperature_entity)
                    assert row is temperature_identity and row.id==temperature_row.id and row.area_id==temperature_owner.area_id and row.labels=={temperature_tag} and state.entity_id==temperature_entity
                    raw=state.state;valid=raw!='unknown' and float(raw)>=(-273.15 if temperature_unit=='°C' else -459.67)
                    measured=[r for r in workspace_readings(hass,registry,user,temperature_owner.entity_id) if r['kind']=='temperature']
                    assert measured==([{'entity':temperature_entity,'name':'Fixture Qualified Temperature','kind':'temperature','value':float(raw),'unit':temperature_unit}] if valid else []),measured
                    raw_rows=[r for r in workspace_sensors(hass,registry,user,temperature_owner.entity_id)['items'] if r['entity']==temperature_entity]
                    assert len(raw_rows)==1 and raw_rows[0]['state']==raw and raw_rows[0]['unit']==temperature_unit
                    return {'entity':temperature_entity,'id':row.id,'area':row.area_id,'labels':sorted(row.labels),'state':raw,'context':state.context.id,'updated':state.last_updated.isoformat(),'qualified':measured,'raw':raw_rows[0]['state'],'unit':temperature_unit}
                qualified_temperature={'anchor':temperature_owner.entity_id,'owner_id':temperature_owner.id,'initial':temperature_snapshot(),'unit':temperature_unit,
                    'source_hashes':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','zone.js')}}
            app_house_presence={}
            if app_house_presence_test:
                import hashlib
                from custom_components.pilotsuite_single_action.native import workspace_listing
                from custom_components.pilotsuite_single_action.house_presence_observation import project_house_presence
                assert_disposable_modules(copied,'.native','.house_presence_observation')
                house_anchors=[row['anchor'] for row in native]
                assert len(house_anchors)==13 and len(set(house_anchors))==13
                house_states={entity:('on' if i==0 else 'unavailable' if i==2 else 'off') for i,entity in enumerate(house_anchors)}
                for entity,state in house_states.items():hass.states.async_set(entity,state,{'device_class':'occupancy'})
                await hass.async_block_till_done()
                house_target=house_anchors[0];house_change=house_anchors[1]
                house_owner=registry.async_get(house_target);house_original_labels=set(house_owner.labels)
                assert 'habitus_zone' in house_original_labels and len(house_original_labels)==2
                house_target_state=hass.states.get(house_target);assert house_target_state.state=='on'
                if app_house_weather_test:
                    from homeassistant.components.weather import WeatherEntity,DATA_COMPONENT
                    from homeassistant.const import UnitOfTemperature
                    from homeassistant.auth.permissions.const import POLICY_READ
                    from custom_components.pilotsuite_single_action.house_weather_observation import WEATHER_LABEL,WEATHER_LABEL_NAME,project_house_weather
                    assert_disposable_modules(copied,'.house_weather_observation')
                    assert labels.async_get_label(WEATHER_LABEL) is None
                    assert labels.async_create(WEATHER_LABEL_NAME).label_id==WEATHER_LABEL
                    class HouseWeatherFixture(WeatherEntity):
                        _attr_name='Fixture Current House Weather'
                        _attr_unique_id='fixture_current_house_weather'
                        _attr_condition='sunny'
                        _attr_native_temperature=21.5
                        _attr_native_temperature_unit=UnitOfTemperature.CELSIUS
                        _attr_should_poll=False
                    weather_obj=HouseWeatherFixture()
                    await hass.data[DATA_COMPONENT].async_add_entities([weather_obj]);await hass.async_block_till_done()
                    weather_entity=weather_obj.entity_id
                    weather_row=registry.async_get(weather_entity)
                    assert weather_entity=='weather.fixture_current_house_weather' and weather_obj.registry_entry is weather_row
                    assert not weather_row.labels and not any(WEATHER_LABEL in row.labels for row in registry.entities.values())
                    registry.async_update_entity(weather_entity,labels={WEATHER_LABEL});await hass.async_block_till_done()
                    weather_state=hass.states.get(weather_entity);assert weather_state.state=='sunny'
                    weather_revoked=False
                    def weather_snapshot():
                        row=registry.async_get(weather_entity);state=hass.states.get(weather_entity)
                        assert row.id==weather_row.id and row.unique_id==weather_obj.unique_id and weather_obj.registry_entry is row and state is weather_state
                        assert row.labels==(set() if weather_revoked else {WEATHER_LABEL})
                        return {'entity':weather_entity,'id':row.id,'unique_id':row.unique_id,'labels':sorted(row.labels),'area':row.area_id,'device':row.device_id,'state':state.state,'context':state.context.id,'updated':state.last_updated.isoformat()}
                    def weather_receipt():
                        claims=[row for row in registry.entities.values() if WEATHER_LABEL in row.labels]
                        return project_house_weather(claims,label=labels.async_get_label(WEATHER_LABEL),lookup=registry.async_get,can_read=lambda entity:user.permissions.check_entity(entity,POLICY_READ),state_lookup=hass.states.get)
                    assert weather_receipt()=={'basis':'explicit_native_house_weather_reference','status':'observed','entity':weather_entity,'condition':'sunny'}
                house_events=[];house_services=[];house_revoked=False
                @callback
                def observe_house_registry(event):
                    identity=event.data.get({'entity_registry_updated':'entity_id','device_registry_updated':'device_id','area_registry_updated':'area_id','label_registry_updated':'label_id'}[event.event_type])
                    house_events.append({'type':event.event_type,'id':identity,'action':event.data.get('action')})
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,observe_house_registry)
                hass.bus.async_listen('call_service',lambda event:house_services.append({'domain':event.data.get('domain'),'service':event.data.get('service')}))
                def house_snapshot():
                    snapshot={}
                    for entity in house_anchors:
                        row=registry.async_get(entity);state=hass.states.get(entity)
                        snapshot[entity]={'id':row.id,'area':row.area_id,'device':row.device_id,'labels':sorted(row.labels),'state':state.state,'context':state.context.id,'updated':state.last_updated.isoformat()}
                    assert registry.async_get(house_target).id==house_owner.id and hass.states.get(house_target) is house_target_state
                    return snapshot
                def house_receipt():
                    # Test-only direct server assertion using the existing canonical listing;
                    # not a new browser request/production lookup path.
                    result=workspace_listing(hass,registry,user,None)
                    assert result and isinstance(result['zones'],list)
                    expected=set(house_anchors)-({house_target} if house_revoked else set())
                    assert {row['anchor'] for row in result['zones']}==expected and len(result['zones'])==len(expected)
                    return {'zones':[{k:row[k] for k in ('anchor','state','visual_id')} for row in result['zones']],
                        'presence_observation':project_house_presence(result['zones'])}
                house_before=house_snapshot();house_initial=house_receipt()
                assert house_initial['presence_observation']=={'basis':'authorized_workspace_presence_anchors_only','status':'partial','visible_anchors':13,'present':1,'absent':11,'unknown':1}
                app_house_presence={'anchors':house_anchors,'target':house_target,'change':house_change,'before':house_before,'receipt':house_initial,
                    'source_hashes':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','house_presence_observation.py','zone.js')}}
                if app_house_weather_test:
                    app_house_presence['weather_before']=weather_snapshot()
                    app_house_presence['weather_receipt']=weather_receipt()
                    app_house_presence['source_hashes']['house_weather_observation.py']=hashlib.sha256((copied/'house_weather_observation.py').read_bytes()).hexdigest()
            app_work_intent={}
            if app_work_intent_test:
                import hashlib
                from homeassistant.components.light import LightEntity,ColorMode,DATA_COMPONENT
                from homeassistant.components.homeassistant.scene import DATA_PLATFORM,HomeAssistantScene
                from custom_components.pilotsuite_single_action.scene_scope import native_scene
                from custom_components.pilotsuite_single_action.house_weather_observation import WORK_SCENE_LABEL,WORK_SCENE_LABEL_NAME,WEATHER_LABEL
                assert_disposable_modules(copied,'.native','.house_weather_observation','.scene_scope')
                work_owner=registry.async_get(native[11]['anchor']);work_tag,=work_owner.labels-{'habitus_zone'}
                assert not any(WEATHER_LABEL in row.labels for row in registry.entities.values())
                class WorkIntentFixtureLight(LightEntity):
                    _attr_name='Fixture Work Intent Light'
                    _attr_unique_id='fixture_work_intent_light'
                    _attr_supported_color_modes={ColorMode.ONOFF}
                    _attr_color_mode=ColorMode.ONOFF
                    _attr_is_on=False
                    _attr_should_poll=False
                    async def async_turn_on(self,**kwargs):raise AssertionError('No fixture action permitted')
                    async def async_turn_off(self,**kwargs):raise AssertionError('No fixture action permitted')
                work_light=WorkIntentFixtureLight()
                await hass.data[DATA_COMPONENT].async_add_entities([work_light]);await hass.async_block_till_done()
                work_leaf=work_light.entity_id;assert work_leaf=='light.fixture_work_intent_light' and work_light.registry_entry is registry.async_get(work_leaf)
                work_scene=registry.async_get_entity_id('scene','homeassistant','fixture_work_intent_scene')
                assert work_scene=='scene.fixture_work_intent_scene'
                work_obj=hass.data[DATA_PLATFORM].entities[work_scene]
                assert type(work_obj) is HomeAssistantScene and not work_obj.from_service and work_obj.unique_id=='fixture_work_intent_scene'
                assert set(work_obj.scene_config.states)=={work_leaf} and work_obj.scene_config.states[work_leaf].state=='on'
                assert labels.async_get_label('pilotsuite_control') and labels.async_get_label('pilotsuite_zone_scene')
                assert labels.async_get_label(WORK_SCENE_LABEL) is None
                assert labels.async_create(WORK_SCENE_LABEL_NAME).label_id==WORK_SCENE_LABEL
                registry.async_update_entity(work_leaf,area_id=work_owner.area_id,labels={work_tag,'pilotsuite_control'})
                work_base_labels={work_tag,'pilotsuite_control','pilotsuite_zone_scene'}
                registry.async_update_entity(work_scene,area_id=work_owner.area_id,labels=work_base_labels|{WORK_SCENE_LABEL})
                await hass.async_block_till_done()
                work_binding=native_scene(hass,work_owner.entity_id,work_scene,user)
                assert work_binding and work_binding[2]==(work_leaf,) and hass.states.get(work_leaf).state=='off'
                work_events=[];work_services=[];work_expected_events=[];work_marked=True
                @callback
                def observe_work_registry(event):
                    identity=event.data.get({'entity_registry_updated':'entity_id','device_registry_updated':'device_id','area_registry_updated':'area_id','label_registry_updated':'label_id'}[event.event_type])
                    work_events.append({'type':event.event_type,'id':identity,'action':event.data.get('action')})
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,observe_work_registry)
                hass.bus.async_listen('call_service',lambda event:work_services.append({'domain':event.data.get('domain'),'service':event.data.get('service')}))
                def work_snapshot():
                    snapshot={}
                    for key in (work_owner.entity_id,work_scene,work_leaf):
                        row=registry.async_get(key);state=hass.states.get(key)
                        snapshot[key]={'id':row.id,'area':row.area_id,'device':row.device_id,'labels':sorted(row.labels-{WORK_SCENE_LABEL} if key==work_scene else row.labels),
                            'state':state.state,'context':state.context.id,'updated':state.last_updated.isoformat()}
                    return snapshot
                work_before=work_snapshot()
                app_work_intent={'anchor':work_owner.entity_id,'scene':work_scene,'leaf':work_leaf,'revision':work_binding[0].revision,'snapshot':work_before,
                    'source_hashes':{name:hashlib.sha256((copied/name).read_bytes()).hexdigest() for name in ('native.py','scene_scope.py','house_weather_observation.py','zone.js')}}
            if optical_overview_test:
                from custom_components.pilotsuite_single_action.native import workspace_listing,overview_sensor_capture,workspace_overview_measurements
                from custom_components.pilotsuite_single_action.habitus_views import structured_dashboard,zone_summary_refs
                from homeassistant.components.lovelace.const import LOVELACE_DATA
                optical_owners=[registry.async_get(row['anchor']) for row in native[1:3]]
                optical_tags=[next(iter(row.labels-{'habitus_zone'})) for row in optical_owners]
                optical_lux=dashboard_sensors[1];assert optical_lux=='sensor.fixture_dashboard_lux_1'
                optical_lux_attrs=dict(hass.states.get(optical_lux).attributes);assert optical_lux_attrs.get('device_class')=='illuminance' and optical_lux_attrs.get('unit_of_measurement')=='lx'
                assert hass.states.get(optical_lux).state=='150'
                optical_cov=registry.async_get_or_create('sensor','protocol_test','native_zone_01_raumausleuchtung',suggested_object_id='native_zone_01_raumausleuchtung')
                assert optical_cov.entity_id=='sensor.native_zone_01_raumausleuchtung'
                registry.async_update_entity(optical_cov.entity_id,area_id=optical_owners[0].area_id,labels=set(optical_tags))
                hass.states.async_set(optical_cov.entity_id,'55',{'friendly_name':'Fixture shared coverage','unit_of_measurement':'%'})
                for index in range(2):
                    name=f'fixture_optical_ambiguous_{index}'
                    meter=registry.async_get_or_create('sensor','protocol_test',name,suggested_object_id=name)
                    registry.async_update_entity(meter.entity_id,area_id=optical_owners[1].area_id,labels={optical_tags[1]})
                    hass.states.async_set(meter.entity_id,str(10+index*10),{'device_class':'illuminance','unit_of_measurement':'lx'})
                optical_climate={}
                if climate_overview_test:
                    for kind,suffix,unit,value in (('temperature','temperatur','°C','21.5'),('humidity','luftfeuchtigkeit','%','53')):
                        name=f'native_zone_01_{suffix}'
                        meter=registry.async_get_or_create('sensor','protocol_test',name,suggested_object_id=name)
                        registry.async_update_entity(meter.entity_id,area_id=optical_owners[0].area_id,labels={optical_tags[0]})
                        attrs={'friendly_name':f'Fixture overview {kind}','device_class':kind,'unit_of_measurement':unit}
                        optical_climate[kind]=(meter.entity_id,attrs,value)
                        hass.states.async_set(meter.entity_id,value,attrs)
                await hass.async_block_till_done()
                optical_config=await structured_dashboard(hass.data[LOVELACE_DATA].dashboards.get('habitus-zonen'),user)
                optical_capture=overview_sensor_capture(optical_config);assert optical_capture is not None
                optical_list=workspace_listing(hass,registry,user,None,overview_sensor_rows=optical_capture)
                optical_receipts=[];climate_receipts=[]
                for owner,tag in zip(optical_owners,optical_tags):
                    zone_row=next(row for row in optical_list['zones'] if row['anchor']==owner.entity_id)
                    refs=zone_summary_refs(optical_config,tag,confirmed=True);assert refs is not None
                    measures=workspace_overview_measurements(hass,registry,user,zone_row,tag,refs,optical_capture,witness=True)
                    optical_receipts.append([r for r in measures if r['kind'] in ('illuminance','coverage')])
                    climate_receipts.append([r for r in measures if r['kind'] in ('temperature','humidity')])
                assert optical_capture['rows'].get(native[0]['anchor']) is None, 'dense zone0 must fail optical budget closed'
                assert [(r['entity'],r['kind']) for r in optical_receipts[0]]==[(optical_lux,'illuminance'),(optical_cov.entity_id,'coverage')],optical_receipts[0]
                assert [(r['entity'],r['kind']) for r in optical_receipts[1]]==[(optical_cov.entity_id,'coverage')],optical_receipts[1]
                assert all(r.get('reading_origin')=='unique_assigned_light' for rs in optical_receipts for r in rs)
                if climate_overview_test:
                    assert [(r['entity'],r['kind'],r['unit']) for r in climate_receipts[0]]==[(optical_climate['temperature'][0],'temperature','°C'),(optical_climate['humidity'][0],'humidity','%')]
                    assert climate_receipts[1]==[] and all('registry_id' in r and 'label_id' in r and 'reading_origin' not in r and 'value' not in r for r in climate_receipts[0])
                else:assert climate_receipts==[[],[]]
                optical_events=[];optical_services=[]
                for event_type in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                    hass.bus.async_listen(event_type,lambda event:optical_events.append((event.event_type,event.data.get('entity_id'),event.data.get('action'))))
                hass.bus.async_listen('call_service',lambda event:optical_services.append((event.data.get('domain'),event.data.get('service'))))
                optical_fixture={'anchors':[row.entity_id for row in optical_owners],'lux':optical_lux,'coverage':optical_cov.entity_id,'receipts':optical_receipts}
                if climate_overview_test:optical_fixture['climate']={kind:row[0] for kind,row in optical_climate.items()}
            reply({'port':port,'token':token,'source':source.entity_id,'area':area.id,'version':__version__,
                   'threshold_readback':True,'native':native,'browser':browser,'native_lux':native_lux,'native_end':native_end,
                   **({'historical_presence_fixture':historical_presence_fixture} if historical_presence_test else {}),
                   **({'app_undo':app_undo} if undo_host_test else {}),
                   **({'admin_discovery':admin_discovery} if admin_discovery_test else {}),
                   **({'optical_overview':optical_fixture} if optical_overview_test else {}),
                   **({'qualified_humidity':qualified_humidity} if humidity_test else {}),
                   **({'qualified_temperature':qualified_temperature} if temperature_test else {}),
                   **({'app_house_presence':app_house_presence} if app_house_presence_test else {}),
                   **({'app_work_intent':app_work_intent} if app_work_intent_test else {}),
                   **({'fixed_daily':fixed_daily} if fixed_daily_test else {}),
                   **({'rule_operation':rule_operation} if rule_operation_test else {}),
                   **({'feedback_ui':feedback_ui} if feedback_ui_test else {}),
                   **({'blueprint_origin':blueprint_origin} if blueprint_origin_test else {}),
                   **({'offmap':offmap} if offmap_original_test else {}),
                   **({'roster_focus':roster_focus} if roster_focus_test else {}),
                   **({'app_zone_editor':app_zone_editor} if app_zone_editor_test else {}),
                   **({'app_manual_route':app_manual_route} if app_route_fixture else {}),
                   **({'dense_brain':dense_brain} if dense_brain_test else {}),
                   **({'media_siblings':media_siblings} if media_sibling_test else {}),
                   **({'sensor_comparison':comparison_fixture} if sensor_comparison_test else {}),
                   **({'styx_measurement':styx_measurement} if styx_measurement_test else {}),
                   **({'device_shortcuts':device_shortcuts} if device_shortcuts_test else {}),
                   **({'schedule_windows':schedule_fixture} if schedule_window_test else {}),
                   **({'temperature':temperature.entity_id} if history_test else {})})
            while line:=await asyncio.to_thread(sys.stdin.readline):
                data=json.loads(line)
                if data=={'operation':'stop'}:
                    reply({'stopping':True});break
                if admin_discovery_test and data.get('operation') in ('discovery-audit','discovery-revoke','discovery-restore','discovery-registry-mutate'):
                    operation=data['operation'];assert set(data)=={'operation'}
                    if operation=='discovery-registry-mutate':
                        assert admin_discovery_registry_test and not discovery_registry_mutated and user.is_admin and not user.is_owner
                        assert not discovery_events and not discovery_services and not discovery_registry_receipts
                        target='light.fixture_discovery_002'
                        assert target in discovery_entities
                        before=registry.async_get(target);assert before.name is None
                        updated=registry.async_update_entity(target,name='Fixture Discovery Renamed')
                        assert updated.entity_id==target and updated.id==before.id and updated.area_id==before.area_id and updated.labels==before.labels
                        assert updated.name=='Fixture Discovery Renamed'
                        discovery_registry_mutated=True
                    elif operation=='discovery-revoke':
                        assert user.is_admin and not user.is_owner
                        await hass.auth.async_update_user(user,group_ids=[GROUP_ID_USER])
                    elif operation=='discovery-restore':
                        assert not user.is_admin and not user.is_owner
                        await hass.auth.async_update_user(user,group_ids=[GROUP_ID_ADMIN])
                    await hass.async_block_till_done()
                    current_actor=await hass.auth.async_get_user(user.id)
                    assert current_actor is user and not user.is_owner and not user.system_generated
                    assert discovery_gate_source.read_bytes()==discovery_gate_bytes and discovery_gate_copy.read_bytes()==discovery_gate_expected
                    if admin_configured_discovery_test:
                        for key,(row,sample,obj) in configured_before.items():
                            assert registry.async_get(key) is row and hass.states.get(key) is sample and obj.registry_entry is row
                        assert discovery_gate_source.read_bytes()==discovery_gate_bytes
                        assert discovery_native.NATIVE_MANAGEMENT_WATCH_READY is admin_discovery_watch_test
                    assert not discovery_services
                    if admin_configured_ui_test:
                        candidate=registry.async_get(discovery_ui_candidate.entity_id)
                        assert (candidate.id,candidate.unique_id,candidate.device_id,candidate.area_id,candidate.labels)==(discovery_ui_candidate.id,discovery_ui_candidate.unique_id,discovery_ui_candidate.device_id,discovery_ui_candidate.area_id,set())
                        assert candidate.name==('Fixture Discovery Renamed' if discovery_registry_mutated else discovery_ui_candidate.name)
                    expected_discovery_receipts=[('light.fixture_discovery_002','update')] if admin_discovery_registry_test and discovery_registry_mutated else []
                    if admin_configured_ui_save_test:
                        current_saved=registry.async_get(discovery_save_candidate.entity_id)
                        assert hass.states.get(current_saved.entity_id) is None and labels.async_get_label(discovery_preserve_label) is discovery_preserve_row
                        assert (current_saved.id,current_saved.unique_id,current_saved.device_id,current_saved.area_id,current_saved.name)==(discovery_save_candidate.id,discovery_save_candidate.unique_id,discovery_save_candidate.device_id,discovery_save_candidate.area_id,discovery_save_candidate.name)
                        if (discovery_save_candidate.entity_id,'update') in discovery_registry_receipts:
                            assert discovery_registry_mutated and current_saved.labels==discovery_save_before_labels | {discovery_tag}
                            expected_discovery_receipts.append((discovery_save_candidate.entity_id,'update'))
                        else:assert current_saved.labels==discovery_save_before_labels
                    assert discovery_registry_receipts==expected_discovery_receipts
                    assert discovery_events==['entity_registry_updated']*len(expected_discovery_receipts)
                    reply({'admin_discovery_audit':operation,'admin':user.is_admin,'owner':user.is_owner,'registry_events':len(discovery_events),'services':len(discovery_services),'role_events':len(discovery_roles),'canonical_gate':False,'copied_gate':True});continue
                if device_shortcuts_test and data.get('operation')=='device_shortcut_audit':
                    mode=data['value'];assert mode in ('audit','revoke','restore')
                    expected=shortcut_rows['7'];row=registry.async_get(expected['entity'])
                    assert row.id==expected['registry_id'] and row.device_id==expected['device_id']
                    if mode=='revoke':registry.async_update_entity(row.entity_id,labels=set())
                    if mode=='restore':registry.async_update_entity(row.entity_id,labels={shortcut_tag})
                    await hass.async_block_till_done()
                    current_row=registry.async_get(expected['entity'])
                    assert current_row.id==expected['registry_id'] and current_row.device_id==expected['device_id']
                    reply({'device_shortcut_audit':mode,'admitted':shortcut_tag in current_row.labels,
                        'registry_id':current_row.id,'states':{key:hass.states.get(item['entity']).state for key,item in shortcut_rows.items()},
                        'services':shortcut_services});continue
                if undo_host_test and (data.get('operation') in ('undo-audit','undo-other-socket','undo-revoke','undo-regrant') or native_undo_test and data.get('operation') in ('undo-registry-revoke','undo-registry-restore')):
                    op=data['operation'];other_empty=None
                    if op in ('undo-registry-revoke','undo-registry-restore'):
                        assert native_undo_test and data.get('entity')==undo_entities[0]
                        desired=op=='undo-registry-revoke';assert desired is not undo_registry_revoked
                        row=registry.async_get(undo_entities[0])
                        assert row.labels==({'pilotsuite_control'} if undo_registry_revoked else {undo_tag,'pilotsuite_control'})
                        changed=registry.async_update_entity(row.entity_id,labels={'pilotsuite_control'} if desired else {undo_tag,'pilotsuite_control'})
                        assert changed.id==row.id
                        undo_registry_revoked=desired
                        undo_expected_events.append({'type':'entity_registry_updated','id':row.entity_id,'action':'update'})
                    elif op in ('undo-revoke','undo-regrant'):
                        assert data.get('entity') in undo_entities
                        key=undo_grant_keys[data['entity'],'turn_off']
                        assert (key in undo_expected_grants) is (op=='undo-revoke')
                        await undo_ws_requests([undo_grant_message(data['entity'],'turn_off','revoke' if op=='undo-revoke' else 'grant')])
                        if op=='undo-revoke':undo_expected_grants.remove(key)
                        else:undo_expected_grants.add(key)
                    elif op=='undo-other-socket':
                        [other]=await undo_ws_requests([{'type':component+'/zone_witnessed_undo','anchor':undo_owner.entity_id}])
                        assert other['status']=='observed' and other['actions']==[];other_empty=True
                    await hass.async_block_till_done();await undo_recorder.async_block_till_done();await hass.async_block_till_done()
                    assert undo_gate_source.read_bytes()==undo_gate_bytes and undo_gate_copy.read_bytes()==undo_gate_expected
                    assert native_direct_undo_timeline.DIRECT_WITNESSED_UNDO_READY is True
                    assert native_scene_live_test.SCENE_LIVE_TEST_READY is native_scene_live_test.DIRECT_UNDO_TIMELINE_READY is native_scene_live_test.ZONE_UNDO_TIMELINE_READY is False
                    if native_undo_test:assert undo_events==undo_expected_events
                    grant_receipt=await undo_grant_snapshot()
                    if op in ('undo-revoke','undo-regrant'):
                        assert grant_receipt['epoch']>undo_epoch
                        undo_epoch=grant_receipt['epoch']
                    else:assert grant_receipt['epoch']==undo_epoch
                    reply({'undo_audit':op,'snapshot':undo_snapshot(),'grants':grant_receipt,'services':undo_services,'registry_events':undo_events,'other_empty':other_empty});continue
                if humidity_test and data.get('operation') in ('humidity-audit','humidity-change','humidity-history'):
                    op=data['operation']
                    if op=='humidity-change':
                        raw=data.get('value');assert raw in ('-1','0','101','100','999','unknown','57')
                        old=hass.states.get(humidity_entity);assert old.state!=raw
                        hass.states.async_set(humidity_entity,raw,humidity_attrs);await hass.async_block_till_done()
                        assert hass.states.get(humidity_entity) is not old and hass.states.get(humidity_entity).state==raw
                    await hass.async_block_till_done();await humidity_recorder.async_block_till_done();await hass.async_block_till_done()
                    assert not humidity_events and not humidity_services
                    receipt={'humidity_audit':op,'snapshot':humidity_snapshot(),'registry_events':humidity_events,'services':humidity_services}
                    if op=='humidity-history':
                        rows=await humidity_recorder.async_add_executor_job(history.get_significant_states,hass,humidity_opened,datetime.now(timezone.utc),[humidity_entity],None,True,False,False,False,False)
                        receipt['history']=[{'state':row.state,'updated':row.last_updated.isoformat()} for row in rows.get(humidity_entity,[])]
                    reply(receipt);continue
                if temperature_test and data.get('operation') in ('temperature-audit','temperature-change','temperature-history'):
                    op=data['operation']
                    if op=='temperature-change':
                        raw=data.get('value');assert raw in (('-300','-273.16','-273.15','-20','0','unknown','30') if temperature_unit=='°C' else ('-500','-459.68','-459.67','-20','0','unknown','30'))
                        old=hass.states.get(temperature_entity);assert old.state!=raw
                        hass.states.async_set(temperature_entity,raw,temperature_attrs);await hass.async_block_till_done()
                        assert hass.states.get(temperature_entity) is not old and hass.states.get(temperature_entity).state==raw
                    await hass.async_block_till_done();await temperature_recorder.async_block_till_done();await hass.async_block_till_done()
                    assert not temperature_events and not temperature_services
                    receipt={'temperature_audit':op,'snapshot':temperature_snapshot(),'registry_events':temperature_events,'services':temperature_services}
                    if op=='temperature-history':
                        rows=await temperature_recorder.async_add_executor_job(history.get_significant_states,hass,temperature_opened,datetime.now(timezone.utc),[temperature_entity],None,True,False,False,False,False)
                        receipt['history']=[{'state':row.state,'updated':row.last_updated.isoformat()} for row in rows.get(temperature_entity,[])]
                    reply(receipt);continue
                if app_house_weather_test and data.get('operation') in ('weather-audit','weather-rain','weather-revoke','weather-restore'):
                    op=data['operation']
                    if op=='weather-rain':
                        assert weather_state.state=='sunny' and not weather_revoked
                        weather_obj._attr_condition='rainy';weather_obj.async_write_ha_state();await hass.async_block_till_done()
                        new_state=hass.states.get(weather_entity);assert new_state.state=='rainy' and new_state is not weather_state
                        weather_state=new_state
                    elif op in ('weather-revoke','weather-restore'):
                        desired=op=='weather-revoke';assert desired is not weather_revoked
                        row=registry.async_get(weather_entity);assert row.id==weather_row.id and row.labels==(set() if weather_revoked else {WEATHER_LABEL})
                        updated=registry.async_update_entity(weather_entity,labels=set() if desired else {WEATHER_LABEL});assert updated.id==row.id
                        weather_revoked=desired
                    await hass.async_block_till_done()
                    assert house_snapshot()==house_before
                    reply({'weather_audit':op,'snapshot':weather_snapshot(),'weather':weather_receipt(),'house':house_receipt(),'registry_events':house_events,'services':house_services,'revoked':weather_revoked});continue
                if app_house_presence_test and data.get('operation') in ('house-audit','house-change','house-revoke','house-restore'):
                    op=data['operation']
                    if op=='house-change':
                        assert hass.states.get(house_change).state=='off'
                        hass.states.async_set(house_change,'on',{'device_class':'occupancy'})
                    elif op in ('house-revoke','house-restore'):
                        desired=op=='house-revoke';assert desired is not house_revoked
                        row=registry.async_get(house_target)
                        assert row.id==house_owner.id and row.labels==house_original_labels-({'habitus_zone'} if house_revoked else set())
                        updated=registry.async_update_entity(house_target,labels=house_original_labels-({'habitus_zone'} if desired else set()))
                        assert updated.id==row.id;house_revoked=desired
                    await hass.async_block_till_done()
                    reply({'house_audit':op,'snapshot':house_snapshot(),'receipt':house_receipt(),'registry_events':house_events,'services':house_services,'revoked':house_revoked});continue
                if app_work_intent_test and data.get('operation') in ('work-intent-audit','work-intent-revoke','work-intent-restore'):
                    op=data['operation']
                    if op!='work-intent-audit':
                        desired=op=='work-intent-restore';assert work_marked is not desired
                        row=registry.async_get(work_scene); assert row.labels==work_base_labels|({WORK_SCENE_LABEL} if work_marked else set())
                        changed=registry.async_update_entity(work_scene,labels=work_base_labels|({WORK_SCENE_LABEL} if desired else set()))
                        assert changed.id==row.id
                        work_marked=desired;work_expected_events.append({'type':'entity_registry_updated','id':work_scene,'action':'update'})
                    await hass.async_block_till_done()
                    assert work_snapshot()==work_before and work_events==work_expected_events and not work_services
                    row=registry.async_get(work_scene);assert row.labels==work_base_labels|({WORK_SCENE_LABEL} if work_marked else set())
                    binding=native_scene(hass,work_owner.entity_id,work_scene,user);assert binding and binding[2]==(work_leaf,)
                    assert hass.data[DATA_PLATFORM].entities[work_scene] is work_obj and work_obj.scene_config.states[work_leaf].state=='on'
                    assert (binding[0].revision==work_binding[0].revision) is work_marked
                    reply({'work_intent_audit':op,'marked':work_marked,'revision':binding[0].revision,'snapshot':work_snapshot(),'registry_events':work_events,'services':work_services});continue
                if fixed_daily_test and data=={'operation':'fixed-daily-audit'}:
                    await hass.async_block_till_done()
                    current=daily_receipt();assert current==daily_before and hass.states.get(daily_entity) is daily_state and not daily_services and not daily_events
                    reply({'fixed_daily_audit':current});continue
                if styx_measurement_test and data=={'operation':'styx_measurement_audit'}:
                    reply({'styx_measurement_audit':styx_measurement_receipt()});continue
                if app_finite_route_test and data=={'operation':'observe-finite-route'}:
                    assert not finite_observed and native_finite_learning.MOTION_PROPOSALS_READY is True
                    finite_observed=True;opened=monotonic()
                    # Exact pulse/wait sequence from the passed genuine Native
                    # --browser-complete-handover fixture; real elapsed time.
                    async def pulse(key):
                        await asyncio.sleep(.075);hass.states.async_set(key,'on',{'device_class':'motion'});await hass.async_block_till_done()
                        await asyncio.sleep(.075);hass.states.async_set(key,'off',{'device_class':'motion'});await hass.async_block_till_done()
                    for key in (manual_sensors[0],manual_sensors[1],manual_sensors[0],manual_sensors[1],manual_sensors[0]):await pulse(key)
                    await asyncio.sleep(62)
                    for key in (manual_sensors[1],manual_sensors[0],manual_sensors[1],manual_sensors[0],manual_sensors[1],manual_sensors[0],manual_sensors[0]):await pulse(key)
                    while (remaining:=905-(monotonic()-opened))>0:await asyncio.sleep(min(30,remaining))
                    await manual_recorder.async_block_till_done();await hass.async_block_till_done()
                    assert manual_registry==[] and manual_services==[] and manual_snapshot()==manual_before
                    reply({'finite_observed':True,'seconds':int(monotonic()-opened)});continue
                if app_finite_route_test and data=={'operation':'finite-route-audit'}:
                    await hass.async_block_till_done();await manual_recorder.async_block_till_done()
                    raw=await Store(hass,1,component+'.finite_learning',private=True,read_only=True).async_load()
                    [row]=raw['profiles'].values();review=row['review']
                    assert set(row)=={'kind','enrolled','pair','windows','last_end','blocked','review'} and row['kind']=='route' and row['windows']==1 and row['enrolled'] is True
                    assert row['pair']==list(manual_pair) and review['status']=='reconciled_observation',row
                    assert review['schema']=='pilotsuite-motion-proposals/1' and review['observed_minutes']==15 and review['max_gap_seconds']==45
                    assert all(p['observed_follows']>=3 and p['distinct_minute_bins']>=2 for p in review['proposals']),review
                    assert any(p['counterexamples'] for p in review['proposals']),review
                    assert set((p['from'],p['to']) for p in review['proposals'])=={(manual_pair[0],manual_pair[1]),(manual_pair[1],manual_pair[0])},review
                    assert all(key not in repr(raw) for key in (*manual_sensors,user.id,refresh.id)), 'raw identity in finite profile'
                    assert finite_observed and native_finite_learning.MOTION_PROPOSALS_READY is True and native_motion_proposal_source.MOTION_PROPOSALS_READY is True
                    assert (src/gate_file).read_bytes()==gate_bytes and (copied/gate_file).read_bytes()==expected_gate_bytes
                    assert manual_snapshot()==manual_before and native_scene(hass,manual_pair[1],scene,user)[0]==manual_binding[0]
                    assert all(hass.states.get(key).state=='off' for key in manual_sensors)
                    assert manual_registry==[] and manual_services==[]
                    reply({'finite_audit':True,'copied_gate':True,'canonical_gate':False,'windows':row['windows'],'proposals':review['proposals'],'registry_updates':manual_registry,'service_calls':len(manual_services)});continue
                if app_manual_route_test and data=={'operation':'observe-manual'}:
                    assert not manual_observed
                    manual_observed=True;opened=datetime.now(timezone.utc)
                    for key in (manual_sensors[0],manual_sensors[1],manual_sensors[0]):
                        await asyncio.sleep(.075);hass.states.async_set(key,'on',{'device_class':'motion'});await hass.async_block_till_done()
                        await asyncio.sleep(.075);hass.states.async_set(key,'off',{'device_class':'motion'});await hass.async_block_till_done()
                    await manual_recorder.async_block_till_done();await hass.async_block_till_done()
                    rows=await manual_recorder.async_add_executor_job(history.get_significant_states,hass,opened,datetime.now(timezone.utc),list(manual_sensors),None,True,False,False,False,False)
                    assert set(rows)==set(manual_sensors) and all(any(row.state=='on' for row in rows[key]) and any(row.state=='off' for row in rows[key]) for key in manual_sensors)
                    assert manual_registry==[] and manual_services==[] and manual_snapshot()==manual_before
                    reply({'manual_observed':True,'recorded_inputs':len(rows)});continue
                if app_manual_route_test and data=={'operation':'manual-audit'}:
                    await hass.async_block_till_done();await manual_recorder.async_block_till_done()
                    raw=await Store(hass,1,component+'.finite_learning',private=True,read_only=True).async_load()
                    assert raw is None or raw.get('profiles')=={},raw
                    assert manual_observed and native_finite_learning.MOTION_PROPOSALS_READY is False and native_motion_proposal_source.MOTION_PROPOSALS_READY is False
                    assert (src/gate_file).read_bytes()==gate_bytes and (copied/gate_file).read_bytes()==gate_bytes
                    assert manual_snapshot()==manual_before and native_scene(hass,manual_pair[1],scene,user)[0]==manual_binding[0]
                    assert all(hass.states.get(key).state=='off' for key in manual_sensors)
                    assert manual_registry==[] and manual_services==[]
                    reply({'manual_audit':True,'gate':False,'profiles':0,'registry_updates':manual_registry,'service_calls':len(manual_services)});continue
                if app_zone_editor_test and data=={'operation':'native_app_zone_editor_audit'}:
                    await hass.async_block_till_done()
                    reply({'native_app_zone_editor_audit':True,'snapshot':editor_snapshot(),'updates':list(editor_events),'service_calls':len(editor_services),'services':list(editor_services)});continue
                if optical_overview_test and data.get('operation')=='borrowed_optical_overview':
                    assert set(data)=={'operation','value'}
                    mode=data['value'];climate_modes={'temp_changed':('temperature','22.2'),'temp_unknown':('temperature','unknown'),'temp_restore':('temperature','21.5'),'humidity_changed':('humidity','56'),'humidity_unavailable':('humidity','unavailable'),'humidity_restore':('humidity','53')}
                    assert mode in ('changed','unavailable','unknown','baseline','revoke','restore','audit') or climate_overview_test and mode in climate_modes
                    if mode in climate_modes:
                        kind,raw=climate_modes[mode];entity,attrs,_=optical_climate[kind];hass.states.async_set(entity,raw,attrs)
                    if mode in ('changed','unavailable','unknown','baseline'):
                        hass.states.async_set(optical_lux,{'changed':'151','unavailable':'unavailable','unknown':'unknown','baseline':'150'}[mode],optical_lux_attrs)
                    elif mode in ('revoke','restore'):
                        registry.async_update_entity(optical_cov.entity_id,labels={optical_tags[0]} if mode=='revoke' else set(optical_tags))
                    await hass.async_block_till_done()
                    if mode=='audit':
                        assert hass.states.get(optical_lux).state=='150' and hass.states.get(optical_cov.entity_id).state=='55'
                        assert registry.async_get(optical_cov.entity_id).labels==set(optical_tags)
                        if climate_overview_test:assert all(hass.states.get(entity).state==value for entity,_,value in optical_climate.values())
                        assert optical_services==[] and optical_events==[('entity_registry_updated',optical_cov.entity_id,'update')]*2
                    reply({'borrowed_optical_overview':mode,'native_light_calls':len(native_light_calls),'registry_events':len(optical_events),'services':len(optical_services)});continue
                if handoff_app_test and data=={'operation':'borrowed_original_light_audit'}:
                    await hass.async_block_till_done()
                    sample=hass.states.get(native[0]['light'])
                    reply({'borrowed_original_light_audit':True,'calls':len(native_light_calls),
                           'matching_readback':len(native_light_calls)==1 and sample.state=='on' and sample.context.id==native_light_calls[0],
                           'actor_match':sample.context.user_id==user.id});continue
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
                if media_sibling_test and data.get('operation')=='native_media_siblings':
                    mode=data['value'];assert mode in ('audit','move_area','restore','revoke','next_title')
                    if mode in ('next_title','restore'):
                        player=media_loaded['first']
                        player_id=media_siblings['first']['entity']
                        assert media_component.get_entity(player_id) is player and player.entity_id==player_id
                        assert registry.async_get(player_id).id==media_siblings['first']['registry_id']
                        prior_title=hass.states.get(player_id).attributes['media_title']
                        if mode=='next_title':assert prior_title=='Fixture playback title'
                        expected_title='Fixture next title' if mode=='next_title' else 'Fixture playback title'
                        if prior_title!=expected_title:
                            player._attr_media_title=expected_title
                            player.async_write_ha_state()
                        assert hass.states.get(player_id).attributes['media_title']==expected_title
                    second=media_siblings['second']['entity']
                    if mode=='move_area':
                        registry.async_update_entity(second,area_id=foreign_owner.area_id)
                    elif mode=='restore':
                        registry.async_update_entity(second,area_id=owner.area_id,labels={owner_tag})
                    elif mode=='revoke':
                        for refresh_token in list(user.refresh_tokens.values()):
                            hass.auth.async_remove_refresh_token(refresh_token)
                    await hass.async_block_till_done()
                    assert media_component.get_entity(second) is media_loaded['second']
                    current=registry.async_get(second);assert current.id==media_siblings['second']['registry_id']
                    reply({'native_media_siblings':mode,'area_id':current.area_id,'admitted':media_sibling_admitted(),
                           'service_calls':len(media_sibling_service_calls),'entity_calls':len(hass.data[fixture_domain]['calls'])})
                    continue
                if schedule_window_test and data.get('operation')=='native_schedule_windows':
                    mode=data['value'];assert mode in ('audit','revoke','restore','session_revoke') or schedule_app_test and mode in ('arm_short','unload_empty')
                    entity_id=schedule_rows['adjacent']['entity']
                    extra={}
                    if mode=='revoke':
                        registry.async_update_entity(entity_id,labels=set())
                    elif mode=='restore':
                        registry.async_update_entity(entity_id,labels={tag})
                    elif mode=='session_revoke':
                        for refresh_token in list(user.refresh_tokens.values()):
                            hass.auth.async_remove_refresh_token(refresh_token)
                    elif mode=='arm_short':
                        now=datetime.now(timezone.utc).replace(microsecond=0)
                        # Keep the entire short two-block cut on one UTC day.
                        # At most 110s real wait; no clock changes or simulated time.
                        midnight=now.replace(hour=0,minute=0,second=0)+timedelta(days=1)
                        if (midnight-now).total_seconds()<110:
                            await asyncio.sleep((midnight-datetime.now(timezone.utc)).total_seconds()+1)
                            now=datetime.now(timezone.utc).replace(microsecond=0)
                        short_boundary=now+timedelta(seconds=40)
                        short_end=short_boundary+timedelta(seconds=60)
                        loaded=stock.get_entity(entity_id)
                        # Edit only the disposable stock entity's loaded
                        # configuration; never dispatch a service or fake a State.
                        await loaded.async_update_config({'id':loaded.unique_id,
                            **schedule_blocks(begin=now,boundary=short_boundary,finish=short_end)})
                        assert stock.get_entity(entity_id) is loaded and loaded.registry_entry is registry.async_get(entity_id)
                        sample=hass.states.get(entity_id)
                        actual_boundary=sample.attributes['next_event']
                        assert sample.state=='on' and 20<(actual_boundary-datetime.now(timezone.utc)).total_seconds()<=40
                        assert actual_boundary<short_end
                        extra={'boundary':actual_boundary.isoformat(),'next_change':short_end.isoformat()}
                    elif mode=='unload_empty':
                        empty_id=schedule_rows['empty']['entity']
                        loaded=stock.get_entity(empty_id)
                        row=registry.async_get(empty_id)
                        assert type(loaded) is Schedule and loaded.registry_entry is row
                        # Real stock entity lifecycle, preserving the original
                        # registry identity. It writes its unavailable/restored State.
                        await stock.async_remove_entity(empty_id)
                        assert stock.get_entity(empty_id) is None and registry.async_get(empty_id).id==row.id
                        sample=hass.states.get(empty_id)
                        assert sample.state=='unavailable' and sample.attributes.get('restored') is True
                        extra={'empty_entity':empty_id,'empty_registry_id':row.id,'empty_state':sample.state,'empty_restored':True}
                    await hass.async_block_till_done()
                    assert type(stock.get_entity(entity_id)) is Schedule
                    sample=hass.states.get(entity_id)
                    reply({'native_schedule_windows':mode,'admitted':tag in registry.async_get(entity_id).labels,
                           'id':registry.async_get(entity_id).id,'service_calls':len(schedule_calls),
                           **({'state':sample.state,'stock_boundary':sample.attributes['next_event'].isoformat()} if schedule_app_test else {}),
                           **extra})
                    continue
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
                           **({'metric_lux_admitted':comparison_tag in registry.async_get(comparison_lux).labels} if metric_order_test else {}),
                           **({'registry_ids':{entity:registry.async_get(entity).id for entity in comparison_attrs}} if sensor_report_times_test else {})});continue
                if rule_operation_test and data.get('operation')=='native_rule_operation':
                    mode=data['value'];assert mode in ('audit','registry_reassign','restore')
                    entity=roles['queued']['entity']
                    if mode=='registry_reassign':registry.async_update_entity(entity,labels={foreign_tag},area_id=foreign_owner.area_id)
                    elif mode=='restore':registry.async_update_entity(entity,labels={owner_tag},area_id=owner.area_id)
                    await asyncio.sleep(.15)
                    row=registry.async_get(entity);runtime=automation_component.get_entity(entity)
                    assert row.id==roles['queued']['registry_id'] and runtime is operation_runtime['queued']
                    reply({'native_rule_operation':mode,'admitted':owner_tag in row.labels,'same_runtime':True,
                           'service_calls':len(operation_calls),'expected':operation_expected()});continue
                if feedback_ui_test and data.get('operation')=='native_feedback_ui':
                    mode=data.get('value');row=registry.async_get(X);runtime=feedback_runtime[X]
                    assert row.id==feedback_leaf_rows[X] and hass.data[DATA_INSTANCES]['switch'].get_entity(X) is runtime
                    if mode in ('registry_reassign','restore'):
                        moving=mode=='registry_reassign'
                        registry.async_update_entity(X,area_id=feedback_other.area_id if moving else feedback_owner.area_id,
                            labels={feedback_other_tag if moving else feedback_tag})
                        await hass.async_block_till_done();row=registry.async_get(X)
                    else:assert mode=='audit'
                    assert row.id==feedback_leaf_rows[X] and hass.data[DATA_INSTANCES]['switch'].get_entity(X) is runtime
                    reply({'native_feedback_ui':mode,'admitted':feedback_tag in row.labels,'same_runtime':True,**(await feedback_audit())});continue
                if blueprint_origin_test and data.get('operation')=='native_blueprint_origin':
                    mode=data['value'];assert mode in ('audit','registry_reassign','restore')
                    entity=roles['second']['entity']
                    if mode=='registry_reassign':registry.async_update_entity(entity,labels={foreign_tag},area_id=foreign_owner.area_id)
                    elif mode=='restore':registry.async_update_entity(entity,labels={owner_tag},area_id=owner.area_id)
                    await hass.async_block_till_done()
                    row=registry.async_get(entity);runtime=automation_component.get_entity(entity)
                    assert row.id==roles['second']['registry_id'] and type(runtime) is AutomationEntity and runtime.unique_id==roles['second']['editor_id']
                    assert runtime.referenced_blueprint==blueprint_path
                    reply({'native_blueprint_origin':mode,'admitted':owner_tag in row.labels,'same_runtime':True,
                           'service_calls':len(blueprint_calls),'runs':len(blueprint_runs)});continue
                if dense_brain_test and data.get('operation')=='native_dense_brain':
                    mode=data['value'];assert mode in ('audit','registry_revoke','restore')
                    if mode=='registry_revoke':
                        registry.async_update_entity(dense_revoked,labels=set(),area_id=foreign_owner.area_id,device_id=spare.id)
                    elif mode=='restore':
                        registry.async_update_entity(dense_revoked,labels=dense_prior.labels,area_id=dense_prior.area_id,device_id=dense_prior.device_id)
                    await hass.async_block_till_done()
                    row=registry.async_get(dense_revoked);assert row.id==dense_prior.id
                    reply({'native_dense_brain':mode,'admitted':owner_tag in row.labels,'same_device':row.device_id==hardware.id,
                           'service_calls':len(offmap_calls),**({'homonyms':dense_homonym_receipt()} if dense_homonym_test else {}),
                           **({'zone_secondaries':dense_zone_secondary_receipt()} if dense_zone_secondaries_test else {})});continue
                if roster_focus_test and data.get('operation')=='native_roster_focus':
                    mode=data['value'];assert mode in ('audit','registry_revoke','restore')
                    if mode=='registry_revoke':
                        entity=data['entity'];assert roster_revoked is None and entity in roster_prior
                        saved=roster_prior[entity];row=registry.async_get(entity)
                        assert row.id==saved.id and row.device_id==hardware.id and owner_tag in row.labels
                        registry.async_update_entity(entity,labels=set(),area_id=foreign_owner.area_id,device_id=spare.id)
                        roster_revoked=entity
                    elif mode=='restore':
                        assert roster_revoked is not None;entity=roster_revoked;saved=roster_prior[entity]
                        registry.async_update_entity(entity,labels=saved.labels,area_id=saved.area_id,device_id=saved.device_id)
                        roster_revoked=None
                    else:entity=data['entity'];assert entity in roster_prior
                    await hass.async_block_till_done()
                    row=registry.async_get(entity);assert row.id==roster_prior[entity].id
                    reply({'native_roster_focus':mode,'entity':entity,'registry_id':row.id,'admitted':owner_tag in row.labels,
                           'same_device':row.device_id==hardware.id,'service_calls':len(offmap_calls)});continue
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

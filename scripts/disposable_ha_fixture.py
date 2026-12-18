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
        native_test = sys.argv[1:] == ['--native-zones']
        component='pilotsuite_single_action'
        if native_test:
            src=Path(__file__).resolve().parents[1]/'custom_components'/component
            shutil.copytree(src,Path(temp)/'custom_components'/component,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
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
        if history_test:
            config.update(recorder={'commit_interval':0}, history={})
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
        if trace_test:
            config['automation'].append({
                'id':'pilot_trace_fixture','alias':'Pilot Trace Fixture',
                'triggers':[{'trigger':'state','entity_id':'binary_sensor.protocol_presence','from':'off','to':'on'}],
                'actions':[{'event':'pilot_trace_fixture_sentinel','event_data':{'raw_marker':'discard-this-fixture-marker'}}],
            })
        try:
            assert await async_from_config_dict(config,hass) is hass
            if native_test:
                user=await hass.auth.async_create_user('isolated-browser-user',group_ids=[GROUP_ID_ADMIN])
                refresh=await hass.auth.async_create_refresh_token(user,client_id=f'http://127.0.0.1:{port}/')
            else:
                user=await hass.auth.async_create_system_user('isolated-pilotsuite',group_ids=[GROUP_ID_ADMIN])
                refresh=await hass.auth.async_create_refresh_token(user)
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
            await hass.async_start();await hass.async_block_till_done()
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
                   'threshold_readback':True,'native':native,'native_lux':native_lux,'native_end':native_end,
                   **({'temperature':temperature.entity_id} if history_test else {})})
            while line:=await asyncio.to_thread(sys.stdin.readline):
                data=json.loads(line)
                if data=={'operation':'stop'}:
                    reply({'stopping':True});break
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

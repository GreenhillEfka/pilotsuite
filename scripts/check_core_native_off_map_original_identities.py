"""Disposable Core WS proof: opt-in off-map original device identities.

Uses native entity/device/area registries and normal HA user sessions. No
service, action, Recorder, frontend click, external source or household.
"""
import argparse
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile
from unittest.mock import patch

from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.components.network import network
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr
from homeassistant.helpers.entity_registry import RegistryEntryDisabler, RegistryEntryHider
from test_native_workspace_install_core import DOMAIN, ROOT, assert_disposable_modules, boot, enroll, no_adapters


async def run(expected_core):
    assert version('homeassistant')==expected_core
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-off-map-original-') as tmp:
        component=Path(tmp)/'custom_components'/DOMAIN
        shutil.copytree(ROOT/'custom_components'/DOMAIN,component,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        hass=await boot(tmp,port=port)
        try:
            await enroll(hass,'native_workspace')
            from custom_components.pilotsuite_single_action import native
            assert_disposable_modules(component,'','.native','.brain_device_scope')
            labels,registry,areas,devices=lr.async_get(hass),er.async_get(hass),ar.async_get(hass),dr.async_get(hass)
            marker=labels.async_create('Habitus Zone').label_id
            tag=labels.async_create('Fixture Office').label_id
            outside_tag=labels.async_create('Fixture Hall').label_id
            office=areas.async_create('Fixture Office',labels={tag})
            hall=areas.async_create('Fixture Hall',labels={outside_tag})
            cfg=hass.config_entries.async_entries(DOMAIN)[0]
            def device(name,area):
                row=devices.async_get_or_create(config_entry_id=cfg.entry_id,identifiers={('fixture',name)},name=name)
                return devices.async_update_device(row.id,area_id=area.id)
            main=device('inert-off-map-device',office);other_device=device('inert-foreign-device',hall)
            spare=device('spare-off-map-device',office)
            def entity(domain,name,tags,area_id=None,device_id=None,platform='fixture_original',unique=None):
                row=registry.async_get_or_create(domain,platform,unique or name,suggested_object_id=name,original_name=name)
                row=registry.async_update_entity(row.entity_id,area_id=area_id,device_id=device_id,labels=tags)
                return row.entity_id
            anchor=entity('binary_sensor','fixture_office_anchor',{marker,tag},office.id)
            hall_anchor=entity('binary_sensor','fixture_hall_anchor',{marker,outside_tag},hall.id)
            light=entity('light','fixture_light',{tag},office.id,main.id)
            outlet=entity('switch','fixture_outlet',{tag},None,main.id)
            fan=entity('fan','fixture_fan',{tag},None,main.id)
            sensor=entity('sensor','fixture_sensor',{tag},None,main.id)
            binary=entity('binary_sensor','fixture_motion',{tag},None,main.id)
            foreign=entity('sensor','fixture_foreign',{outside_tag},None,other_device.id)
            shared=entity('sensor','fixture_shared',{tag,outside_tag},None,main.id)
            wrong_area=entity('sensor','fixture_wrong_area',{tag},None,other_device.id)
            standalone=entity('sensor','fixture_standalone',{tag},office.id)
            templated=entity('sensor','fixture_templated',{tag},None,main.id,platform='template')
            hidden=entity('sensor','fixture_hidden',{tag},None,main.id)
            disabled=entity('sensor','fixture_disabled',{tag},None,main.id)
            malformed=entity('sensor','fixture_malformed',{tag},None,main.id)
            missing=entity('sensor','fixture_missing',{tag},None,main.id)
            registry.async_update_entity(hidden,hidden_by=RegistryEntryHider.USER)
            registry.async_update_entity(disabled,disabled_by=RegistryEntryDisabler.USER)
            def report(e,value,attrs=None):hass.states.async_set(e,str(value),attrs or {})
            report(anchor,'on',{'device_class':'occupancy'});report(hall_anchor,'off',{'device_class':'occupancy'})
            report(light,'off',{'supported_features':0});report(outlet,'off',{'device_class':'outlet','supported_features':0});report(fan,'on',{'supported_features':0});report(binary,'on',{'device_class':'motion'})
            for e in (sensor,foreign,shared,wrong_area,standalone,templated,hidden,disabled):report(e,21,{'device_class':'temperature','unit_of_measurement':'°C'})
            report(malformed,21,{'device_class':'temperature','unit_of_measurement':'°C','restored':None})
            await hass.async_block_till_done()
            owner_user=await hass.auth.async_create_user('Synthetic off-map admin',group_ids=[GROUP_ID_ADMIN])
            user=await hass.auth.async_create_user('Synthetic off-map member',group_ids=[GROUP_ID_USER]);assert not user.is_admin
            token=await hass.auth.async_create_refresh_token(user,client_id=origin+'/')
            calls=[];remove_calls=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
            async with ClientSession() as session:
                ws=await session.ws_connect(origin+'/api/websocket')
                assert (await ws.receive_json(timeout=8))['type']=='auth_required'
                await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(token)})
                assert (await ws.receive_json(timeout=8))['type']=='auth_ok'
                seq=0
                async def request(*,scope=False,success=True):
                    nonlocal seq
                    seq+=1;await ws.send_json({'id':seq,'type':DOMAIN+'/workspace','anchor':anchor,**({'include_device_scope':True} if scope else {})})
                    while True:
                        result=await ws.receive_json(timeout=8)
                        if result.get('id')==seq:
                            assert result['success'] is success,result
                            return result.get('result') if success else result.get('error')
                async def payload():
                    result=await request(scope=True);scope=result['device_scope'];identities=scope['device_original_identities']
                    assert set(identities)=={'schema','anchor','owner_registry_id','items'} and identities['schema']=='pilotsuite/device-original-identities/1' and identities['anchor']==anchor
                    mapped={entry['entity']:entry for entry in identities['items']}
                    assert len(mapped)==len(identities['items']);assert all(set(entry)=={'entity','registry_id','device_id','label_id'} for entry in mapped.values())
                    return result,identities,mapped
                ordinary=await request();assert 'device_scope' not in ordinary and 'device_original_identities' not in ordinary
                scoped,identities,mapped=await payload();assert identities['owner_registry_id']==registry.async_get(anchor).id
                expected={light,outlet,fan,sensor,binary}
                assert set(mapped)==expected,mapped
                for e in expected:assert mapped[e]=={'entity':e,'registry_id':registry.async_get(e).id,'device_id':main.id,'label_id':tag}
                assert scoped['label_membership']==ordinary['label_membership'];assert await request()==ordinary
                shared_row=next(row for row in ordinary['label_membership']['items'] if row['entity']==shared)
                assert shared_row['relation']=='shared_assignment' and shared not in mapped
                assert standalone in {row['entity'] for row in ordinary['sensors']['items']} and standalone not in mapped
                assert all(e not in mapped for e in (foreign,wrong_area,templated,hidden,disabled,malformed,missing))
                original_sensor_id=mapped[sensor]['registry_id'];original_owner_id=identities['owner_registry_id']
                # Genuine reassignment to differently located device revokes original proof; same-area reassignment is a new binding.
                registry.async_update_entity(sensor,device_id=other_device.id);await hass.async_block_till_done()
                assert sensor not in (await payload())[2]
                registry.async_update_entity(sensor,device_id=spare.id);await hass.async_block_till_done()
                assert (await payload())[2][sensor]['device_id']==spare.id
                registry.async_update_entity(sensor,device_id=main.id);await hass.async_block_till_done()
                registry.async_update_entity(sensor,hidden_by=RegistryEntryHider.USER);await hass.async_block_till_done();assert sensor not in (await payload())[2]
                registry.async_update_entity(sensor,hidden_by=None,disabled_by=RegistryEntryDisabler.USER);await hass.async_block_till_done();assert sensor not in (await payload())[2]
                registry.async_update_entity(sensor,disabled_by=None);report(sensor,21,{'device_class':'temperature','unit_of_measurement':'°C'});await hass.async_block_till_done()
                assert sensor in (await payload())[2]
                report(sensor,'unavailable',{'device_class':'temperature','unit_of_measurement':'°C'});await hass.async_block_till_done();assert sensor not in (await payload())[2]
                report(sensor,21,{'device_class':'temperature','unit_of_measurement':'°C','assumed_state':'false'});await hass.async_block_till_done();assert sensor not in (await payload())[2]
                report(sensor,21,{'device_class':'temperature','unit_of_measurement':'°C'});await hass.async_block_till_done()
                # Supported native duplicate ownership: a second marked entity claims the same real zone tag.
                duplicate=entity('binary_sensor','fixture_duplicate_anchor',{marker,tag},office.id);report(duplicate,'on',{'device_class':'occupancy'});await hass.async_block_till_done()
                result,identity,items=await payload();assert identity['owner_registry_id'] is None and not items;assert result['label_membership']['items']==[]
                registry.async_remove(duplicate);hass.states.async_remove(duplicate);await hass.async_block_till_done();assert set((await payload())[2])==expected
                duplicate_area=areas.async_create('Fixture duplicate label in another area',labels={tag})
                await hass.async_block_till_done();identity=(await payload())[1];assert identity['owner_registry_id'] is None and not identity['items']
                areas.async_delete(duplicate_area.id);await hass.async_block_till_done();assert set((await payload())[2])==expected
                # Deterministic mid-request race: call original existing_subrooms, then mutate only the real registry before fresh read.
                original_subrooms=native.existing_subrooms
                replaced=False
                async def replace_sensor(*args,**kwargs):
                    nonlocal replaced
                    value=await original_subrooms(*args,**kwargs)
                    if not replaced:
                        replaced=True;registry.async_remove(sensor);hass.states.async_remove(sensor)
                        recreated=entity('sensor','fixture_sensor',{tag},None,main.id,unique='replacement-sensor')
                        assert recreated==sensor;report(sensor,21,{'device_class':'temperature','unit_of_measurement':'°C'})
                    return value
                with patch.object(native,'existing_subrooms',replace_sensor):
                    error=await request(scope=True,success=False);assert error['code']=='changed',error
                await hass.async_block_till_done();new_sensor=(await payload())[2][sensor]
                assert new_sensor['registry_id']==registry.async_get(sensor).id and new_sensor['registry_id']!=original_sensor_id
                replaced=False
                async def replace_owner(*args,**kwargs):
                    nonlocal replaced
                    value=await original_subrooms(*args,**kwargs)
                    if not replaced:
                        replaced=True;registry.async_remove(anchor);hass.states.async_remove(anchor)
                        recreated=entity('binary_sensor','fixture_office_anchor',{marker,tag},office.id,unique='replacement-owner')
                        assert recreated==anchor;report(anchor,'on',{'device_class':'occupancy'})
                    return value
                with patch.object(native,'existing_subrooms',replace_owner):
                    error=await request(scope=True,success=False);assert error['code']=='changed',error
                await hass.async_block_till_done();identities=(await payload())[1]
                assert identities['owner_registry_id']==registry.async_get(anchor).id and identities['owner_registry_id']!=original_owner_id
                final_normal=await request();assert 'device_scope' not in final_normal and 'device_original_identities' not in final_normal
                assert (await request(scope=True))['label_membership']==final_normal['label_membership']
                await ws.close()
            remove_calls();assert not calls,calls;assert 'recorder' not in hass.config.components
            print(f'PASS genuine Core {expected_core}: explicit off-map identity scope, light/switch/fan/numeric/binary direct devices, native owner/member race invalidation, device reassignment, hidden/disabled, unknown/malformed flags, shared/foreign and duplicate tag owner/area excluded; ordinary workspace and label membership unchanged; zero service/Recorder')
        finally:await hass.async_stop()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--core',required=True,choices=('2026.12.2','2026.12.3'))
    asyncio.run(run(parser.parse_args().core))

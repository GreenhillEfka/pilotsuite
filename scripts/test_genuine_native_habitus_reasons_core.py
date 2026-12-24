"""Opt-in stock Core 905-second Habitus UI fixture. No household, clock or seed.
Only disposable fixture registry/state changes; never calls any device service.
"""
import argparse
import asyncio
import json
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path
from secrets import token_urlsafe
import shutil
import socket
import sys
import tempfile
from time import monotonic

from aiohttp import ClientSession
from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.network import network
from homeassistant.components.recorder import get_instance
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from homeassistant.helpers.storage import Store
from test_native_workspace_install_core import DOMAIN, ROOT, choose_workspace, no_adapters, assert_disposable_modules


async def run(expected_core):
    assert version('homeassistant') == expected_core
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-habitus-reasons-') as temp:
        copied = Path(temp)/'custom_components'/DOMAIN
        shutil.copytree(ROOT/'custom_components'/DOMAIN,copied,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        sys.path.insert(0,temp)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=HomeAssistant(temp);loader.async_setup(hass)
        covered='light.habitus_covered_fixture';candidate='light.habitus_candidate_fixture'
        anchor='binary_sensor.habitus_reason_fixture';rule='automation.habitus_existing_fixture'
        config={'homeassistant':{'name':'Disposable Habitus reasons','latitude':0,'longitude':0,'elevation':0,
            'time_zone':'UTC','unit_system':'metric'},'http':{'server_host':'127.0.0.1','server_port':port},
            'api':{},'websocket_api':{},'frontend':{},'config':{},'light':{},
            'automation':[{'id':'habitus_existing_fixture','alias':'Habitus existing fixture',
                'triggers':[{'trigger':'event','event_type':'isolated_habitus_never_fired'}],
                'actions':[{'action':'light.turn_on','target':{'entity_id':covered}}]}],
            'recorder':{'commit_interval':0,'auto_purge':False,'auto_repack':False}}
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            recorder=get_instance(hass);await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
            prompt=await choose_workspace(hass);assert prompt['type'] is FlowResultType.FORM
            from custom_components.pilotsuite_single_action import native_finite_learning as finite
            assert finite.MOTION_PROPOSALS_READY is False
            result=await hass.config_entries.flow.async_configure(prompt['flow_id'],{'confirm':True})
            assert result['type'] is FlowResultType.CREATE_ENTRY,result
            await hass.async_block_till_done()
            assert_disposable_modules(copied,'','.native_finite_learning','.finite_learning_review')
            assert finite.finite_learning_supported(hass,hass.data[DOMAIN])
            admin=await hass.auth.async_create_user('Synthetic Habitus administrator',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Synthetic Habitus reader',group_ids=[GROUP_ID_USER])
            registry,areas,labels=er.async_get(hass),ar.async_get(hass),lr.async_get(hass)
            marker=labels.async_create(name='Habitus Zone').label_id;assert marker=='habitus_zone'
            tag=labels.async_create(name='Habitus reasons fixture').label_id
            area=areas.async_create('Habitus reasons fixture',labels={tag}).id
            entry=registry.async_get_or_create('binary_sensor','fixture',anchor,suggested_object_id=anchor.split('.')[1])
            assert entry.entity_id==anchor
            registry.async_update_entity(anchor,area_id=area,labels={marker,tag})
            hass.states.async_set(anchor,'off',{'device_class':'occupancy','friendly_name':'Habitus reason fixture'})
            from homeassistant.components.light import LightEntity,ColorMode,DATA_COMPONENT
            class InertLight(LightEntity):
                _attr_supported_color_modes={ColorMode.ONOFF};_attr_color_mode=ColorMode.ONOFF
                _attr_is_on=False;_attr_should_poll=False
                def __init__(self,name,unique):self._attr_name=name;self._attr_unique_id=unique
                async def async_turn_on(self,**kwargs):raise AssertionError('No fixture action allowed')
                async def async_turn_off(self,**kwargs):raise AssertionError('No fixture action allowed')
            lights=[InertLight('Habitus covered fixture','habitus-covered-fixture'),InertLight('Habitus candidate fixture','habitus-candidate-fixture')]
            await hass.data[DATA_COMPONENT].async_add_entities(lights);await hass.async_block_till_done()
            assert [light.entity_id for light in lights]==[covered,candidate]
            assert all(registry.async_get(key) for key in (covered,candidate,rule))
            for key in (covered,candidate,rule):registry.async_update_entity(key,area_id=area,labels={tag})
            assert hass.states.get(rule).attributes.get('id')=='habitus_existing_fixture'
            await hass.async_block_till_done();await recorder.async_block_till_done()
            raw_before={key:registry.async_get(key).id for key in (anchor,covered,candidate,rule)}
            calls=[];remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
            origin=f'http://127.0.0.1:{port}'
            async with ClientSession() as session:
                async def login(actor):
                    refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
                    ws=await session.ws_connect(origin+'/api/websocket')
                    assert (await ws.receive_json())['type']=='auth_required'
                    await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await ws.receive_json())['type']=='auth_ok'
                    return ws
                admin_ws=await login(admin)
                try:
                    async def http_config(ident,kind):
                        await admin_ws.send_json({'id':ident,'type':kind});reply=await admin_ws.receive_json()
                        assert reply['id']==ident and reply['success'],reply
                        return reply.get('result')
                    pending=await http_config(1,'http/config')
                    assert pending['active_config_type']=='pending' and pending['revert_at']
                    assert pending['pending']['server_host']==['127.0.0.1'] and pending['pending']['server_port']==port
                    await http_config(2,'http/config/promote');stable=await http_config(3,'http/config')
                    assert stable['active_config_type']=='stable' and stable['pending'] is None and stable['revert_at'] is None
                    assert stable['stable']['server_host']==['127.0.0.1'] and stable['stable']['server_port']==port
                finally:await admin_ws.close()
                print(f'Core {expected_core}: verified disposable HTTP endpoint promoted; no scheduled rollback',flush=True)
                provider=next(p for p in hass.auth.auth_providers if p.type=='homeassistant')
                username='isolated-habitus-webkit';password=token_urlsafe(24)
                await provider.async_add_auth(username,password)
                credential=await provider.async_get_or_create_credentials({'username':username})
                await hass.auth.async_link_user(admin,credential)
                if (onboarding:=hass.data.get('onboarding')) is not None:onboarding.onboarded=True
                def reply(payload):print('PILOTSUITE_PROTOCOL:'+json.dumps(payload),flush=True)
                reply({'port':port,'version':expected_core,'browser':{'username':username,'password':password},'anchor':anchor,'candidate':candidate,'covered':covered,'rule':rule})
                observed=False;interrupted=False
                try:
                    while line:=await asyncio.to_thread(sys.stdin.readline):
                        operation=json.loads(line)
                        if operation=={'operation':'stop'}:break
                        if operation=={'operation':'observe'}:
                            assert not observed;observed=True;opened=monotonic();day=datetime.now(timezone.utc).date()
                            # Real UTC date must not cross a midnight; do not
                            # rewrite clocks or create artificial prior days.
                            for _ in range(2):
                                await asyncio.sleep(.2)
                                hass.states.async_set(anchor,'on',{'device_class':'occupancy','friendly_name':'Habitus reason fixture'})
                                await hass.async_block_till_done();await asyncio.sleep(31)
                                hass.states.async_set(anchor,'off',{'device_class':'occupancy','friendly_name':'Habitus reason fixture'})
                                await hass.async_block_till_done()
                            while (remaining:=905-(monotonic()-opened))>0:await asyncio.sleep(min(30,remaining))
                            assert datetime.now(timezone.utc).date()==day,'Run must not cross UTC midnight; no artificial prior-day evidence'
                            await recorder.async_block_till_done();await hass.async_block_till_done()
                            reply({'observed':True,'seconds':int(monotonic()-opened)})
                        elif operation=={'operation':'interrupt'}:
                            assert observed and not interrupted;interrupted=True
                            registry.async_update_entity(candidate,labels=set());await hass.async_block_till_done()
                            registry.async_update_entity(candidate,labels={tag});await hass.async_block_till_done()
                            reply({'interrupted':True})
                        elif operation=={'operation':'audit'}:
                            assert observed and interrupted
                            raw=await Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True).async_load()
                            [row]=raw['profiles'].values()
                            assert row['windows']==1 and row['episodes']==2 and row['enrolled'] is False,row
                            assert row['lights']=={covered:0,candidate:0} and row['review']['blocked'] is True,row
                            assert len(row['review']['days'])==1 and next(iter(row['review']['days'].values()))['episodes']==2,row
                            assert {key:registry.async_get(key).id for key in raw_before}==raw_before
                            assert all(hass.states.get(key).state=='off' for key in (anchor,covered,candidate))
                            assert hass.states.get(rule).attributes.get('last_triggered') is None
                            read_ws=await login(reader)
                            try:
                                await read_ws.send_json({'id':1,'type':DOMAIN+'/finite_learning','anchor':anchor,'operation':'status'})
                                denied=await read_ws.receive_json();assert denied['id']==1 and not denied['success'],denied
                            finally:await read_ws.close()
                            assert not calls,calls
                            reply({'audited':True,'windows':1,'episodes':2,'services':0,'reader_denied':True})
                        else:raise AssertionError('Unexpected fixture command')
                finally:remove()
        finally:await hass.async_stop()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expected-core',required=True,choices=('2026.12.2','2026.12.3'))
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),1080))

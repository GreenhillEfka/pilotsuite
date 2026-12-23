"""Disposable true Core finite learning registration/lease smoke.

Only this test process enables the dormant route, without changing production
readiness. Uses actual Core auth, config entry, WS, registry, Recorder and Store.
Starts/stops a genuine bounded production observation without waiting for the
15-minute deadline; complete evidence is covered by check_core_reconciled_arrivals.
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
from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.network import network
from homeassistant.components.recorder import get_instance
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from homeassistant.helpers.storage import Store
from test_native_workspace_install_core import DOMAIN, ROOT, choose_workspace, no_adapters


async def run(expected_core):
    assert version('homeassistant')==expected_core
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-finite-route-core-') as temp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(temp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=HomeAssistant(temp);loader.async_setup(hass)
        config={'homeassistant':{'name':'Disposable finite route','latitude':0,'longitude':0,'elevation':0,
            'time_zone':'UTC','unit_system':'metric'},'http':{'server_host':'127.0.0.1','server_port':port},
            'api':{},'websocket_api':{},'frontend':{},'config':{},
            'recorder':{'commit_interval':0,'auto_purge':False,'auto_repack':False}}
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            recorder=get_instance(hass);await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
            prompt=await choose_workspace(hass)
            assert prompt['type'] is FlowResultType.FORM
            from custom_components.pilotsuite_single_action import native_finite_learning as finite
            assert finite.FINITE_LEARNING_READY is False
            with patch.object(finite,'FINITE_LEARNING_READY',True):
                result=await hass.config_entries.flow.async_configure(prompt['flow_id'],{'confirm':True})
                assert result['type'] is FlowResultType.CREATE_ENTRY,result
                await hass.async_block_till_done()
                admin=await hass.auth.async_create_user('Synthetic admin',group_ids=[GROUP_ID_ADMIN])
                reader=await hass.auth.async_create_user('Synthetic reader',group_ids=[GROUP_ID_USER])
                labels=lr.async_get(hass);tag=labels.async_create('Fixture learning').label_id
                general=labels.async_create('Habitus Zone').label_id
                area=ar.async_get(hass).async_create('Fixture learning',labels={tag})
                registry=er.async_get(hass)
                anchor=registry.async_get_or_create('binary_sensor','fixture','learn_anchor',suggested_object_id='learn_anchor').entity_id
                light=registry.async_get_or_create('light','fixture','learn_light',suggested_object_id='learn_light').entity_id
                registry.async_update_entity(anchor,area_id=area.id,labels={tag,general})
                registry.async_update_entity(light,area_id=area.id,labels={tag})
                hass.states.async_set(anchor,'off',{'device_class':'occupancy'})
                hass.states.async_set(light,'off',{})
                await hass.async_block_till_done();await recorder.async_block_till_done()
                origin=f'http://127.0.0.1:{port}'
                async with ClientSession() as session:
                    async def login(actor):
                        refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
                        ws=await session.ws_connect(origin+'/api/websocket')
                        assert (await ws.receive_json())['type']=='auth_required'
                        await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                        assert (await ws.receive_json())['type']=='auth_ok'
                        return ws
                    async def request(ws,ident,route='finite_learning',**args):
                        await ws.send_json({'id':ident,'type':DOMAIN+'/'+route,'anchor':anchor,**args})
                        reply=await ws.receive_json();assert reply['id']==ident,reply
                        return reply
                    async def ok(ws,ident,route='finite_learning',**args):
                        reply=await request(ws,ident,route,**args);assert reply['success'],reply
                        return reply['result']
                    ws=await login(admin)
                    try:
                        workspace=await ok(ws,1,'workspace',include_habitus_availability=True)
                        assert workspace.get('habitus_finite_learning') is True,workspace.keys()
                        status=await ok(ws,2,operation='status');revision=status['revision']
                        assert status['status']=='available' and status['lights']==[light] and status['duration_seconds']==900
                        assert not (await request(ws,3,operation='start',revision=revision))['success']
                        assert not (await request(ws,4,operation='enroll',revision=revision,confirmed=False))['success']
                        status=await ok(ws,5,operation='enroll',revision=revision,confirmed=True)
                        assert status['status']=='enrolled' and status['summary']['windows']==0
                        assert not (await request(ws,6,operation='start',revision='0'*64))['success']
                        started=await ok(ws,7,operation='start',revision=revision)
                        assert started['status']=='observing' and started['summary']['windows']==0
                        stopped=await ok(ws,8,operation='stop',revision=revision)
                        assert stopped['status']=='enrolled' and stopped['summary']['episodes']==0
                        assert (await ok(ws,9,operation='start',revision=revision))['status']=='observing'
                        registry.async_update_entity(light,labels=set())
                        assert not (await request(ws,10,operation='status'))['success']
                        registry.async_update_entity(light,labels={tag})
                        assert (await ok(ws,11,operation='status'))['status']=='enrolled'
                        revoked=await ok(ws,12,operation='revoke',revision=revision,confirmed=True)
                        assert revoked['status']=='available' and revoked['summary']['windows']==0
                        assert not (await request(ws,13,operation='start',revision=revision))['success']
                        reader_ws=await login(reader)
                        try:assert not (await request(reader_ws,1,operation='status'))['success']
                        finally:await reader_ws.close()
                        assert hass.states.get(light).state=='off'
                        raw=await Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True).async_load()
                        assert len(raw['profiles'])==1 and all(row['episodes']==row['windows']==0 and row['enrolled'] is False for row in raw['profiles'].values())
                    finally:await ws.close()
        finally:await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: candidate finite route, actual admin auth, consent, explicit 15m start, stop, stale scope, revoke and no learning/action')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--expected-core',required=True)
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),60))

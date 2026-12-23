"""Disposable pinned Core: actual native automation response, no household commands."""
import argparse
import asyncio
from contextlib import asynccontextmanager
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import sys
import tempfile

from aiohttp import ClientSession
from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_USER
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.network import network
from homeassistant.core import HomeAssistant,Context,SupportsResponse,callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr

ROOT=Path(__file__).resolve().parents[1]
DOMAIN='pilotsuite_single_action'
SERVICE='get_enrolled_zone_status'
ANCHOR='binary_sensor.fixture_global_anchor'
OTHER='binary_sensor.fixture_global_other'


async def no_adapters():return []


async def run(expected):
    assert version('homeassistant')==expected
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-global-zone-status-') as directory:
        target=Path(directory)/'custom_components'/DOMAIN
        shutil.copytree(ROOT/'custom_components'/DOMAIN,target,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        file=target/'native_global_zone_status.py'
        original=file.read_text()
        assert original.count('GLOBAL_ZONE_STATUS_READY=False')==1
        file.write_text(original.replace('GLOBAL_ZONE_STATUS_READY=False','GLOBAL_ZONE_STATUS_READY=True'))
        sys.path.insert(0,directory)
        import custom_components
        custom_components.__path__=[str(target.parent)]
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=HomeAssistant(directory);loader.async_setup(hass)
        origin=f'http://127.0.0.1:{port}'
        def automation(key,anchor):
            return {'id':key,'alias':key,'triggers':[{'trigger':'event','event_type':key}],
                'actions':[{'action':DOMAIN+'.'+SERVICE,'data':{'anchor':anchor},'response_variable':'zone_reply'},
                    {'event':'fixture_global_status_result','event_data':{'scope_valid':'{{ zone_reply.scope_valid }}',
                        'presence':'{{ zone_reply.presence }}'}}]}
        config={'homeassistant':{'name':'Global status isolated','latitude':0,'longitude':0,'elevation':0,'time_zone':'UTC','unit_system':'metric'},
            'http':{'server_host':'127.0.0.1','server_port':port},'websocket_api':{},'frontend':{},
            DOMAIN:{'native_zones':True,'native_sidebar':False},
            'automation':[automation('fixture_global_good',ANCHOR),automation('fixture_global_forbidden',OTHER)]}
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            from custom_components.pilotsuite_single_action import native_global_zone_status as module
            assert Path(module.__file__).resolve().is_relative_to(target)
            assert module.GLOBAL_ZONE_STATUS_READY is True
            assert hass.services.supports_response(DOMAIN,SERVICE) is SupportsResponse.ONLY
            owner=await hass.auth.async_create_user('Fixture Owner',group_ids=[GROUP_ID_ADMIN])
            admin=await hass.auth.async_create_user('Fixture Enroller',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Fixture Reader',group_ids=[GROUP_ID_USER])
            assert not admin.is_owner and admin.is_admin
            registry=er.async_get(hass);labels=lr.async_get(hass)
            common=labels.async_create('Habitus Zone').label_id
            tags={}
            for name in (ANCHOR,OTHER):
                tag=labels.async_create(name.partition('.')[2]).label_id
                area=ar.async_get(hass).async_create(name.partition('.')[2],labels={tag})
                entry=registry.async_get_or_create('binary_sensor','fixture',name,suggested_object_id=name.partition('.')[2])
                assert entry.entity_id==name
                registry.async_update_entity(name,area_id=area.id,labels={tag,common})
                hass.states.async_set(name,'on',{'device_class':'occupancy'})
                tags[name]=tag
            await hass.async_block_till_done()
            observed=[];actions=[]
            @callback
            def listen(event):observed.append(dict(event.data))
            @callback
            def act(event):
                if event.data.get('domain') in ('light','switch','scene','timer','input_boolean','input_number'):actions.append(dict(event.data))
            halt=hass.bus.async_listen('fixture_global_status_result',listen)
            halt_actions=hass.bus.async_listen('call_service',act)
            async def fire(event):
                hass.bus.async_fire(event,context=Context())
                await hass.async_block_till_done()
            async def direct(user,anchor=ANCHOR,parent=None):
                return await hass.services.async_call(DOMAIN,SERVICE,{'anchor':anchor},blocking=True,
                    return_response=True,context=Context(user_id=user,parent_id=parent))
            async def deny(user,anchor=ANCHOR,parent=None):
                try:await direct(user,anchor,parent)
                except HomeAssistantError:return
                raise AssertionError('unauthorized status returned')
            async def token(user):
                refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/')
                return hass.auth.async_create_access_token(refresh)
            @asynccontextmanager
            async def connect(session,user):
                async with session.ws_connect(origin+'/api/websocket') as ws:
                    assert (await ws.receive_json())['type']=='auth_required'
                    await ws.send_json({'type':'auth','access_token':await token(user)})
                    assert (await ws.receive_json())['type']=='auth_ok'
                    yield ws
            async def enroll(ws,seq,operation='status',anchor=ANCHOR,revision=None,success=True):
                req={'id':seq,'type':DOMAIN+'/global_zone_status','anchor':anchor,'operation':operation}
                if operation!='status':req.update(revision=revision,confirmed=True)
                await ws.send_json(req)
                answer=await ws.receive_json()
                assert answer['success'] is success,answer
                return answer.get('result')
            await deny(None);await fire('fixture_global_good');assert not observed
            async with ClientSession() as session:
                async with connect(session,admin) as ws:
                    status=await enroll(ws,1)
                    assert status['status']=='not_enrolled' and status['global_system_access'] is True,status
                    ready=await enroll(ws,2,'enroll',revision=status['revision'])
                    assert ready['status']=='active',ready
                    await fire('fixture_global_good')
                    assert observed==[{'scope_valid':True,'presence':'on'}],observed
                    await fire('fixture_global_forbidden');assert len(observed)==1
                    await deny(reader.id);await deny(admin.id,parent=Context().id);await deny(None,OTHER)
                    assert await direct(admin.id)=={'scope_valid':True,'presence':'on'}
                    hass.states.async_set(ANCHOR,'unknown',{'device_class':'occupancy'})
                    await fire('fixture_global_good');assert observed[-1]=={'scope_valid':True,'presence':'unknown'},observed
                    hass.states.async_set(ANCHOR,'off',{'device_class':'occupancy'})
                    await fire('fixture_global_good');assert observed[-1]=={'scope_valid':True,'presence':'off'},observed
                    revoked=await enroll(ws,3,'revoke',revision=ready['revision'])
                    assert revoked['status']=='not_enrolled'
                    before=len(observed);await fire('fixture_global_good');assert len(observed)==before
                    ready=await enroll(ws,4,'enroll',revision=revoked['revision'])
                    registry.async_update_entity(ANCHOR,labels={common})
                    await hass.async_block_till_done()
                    await deny(None)
                    registry.async_update_entity(ANCHOR,labels={common,tags[ANCHOR]})
                    await hass.async_block_till_done()
                    await deny(None)
                    status=await enroll(ws,5);assert status['status']=='reconfirm'
                    await enroll(ws,6,'enroll',revision=status['revision'])
                    await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_USER])
                    await hass.async_block_till_done()
                    await deny(None)
                    await fire('fixture_global_good');assert len(observed)==before
                async with connect(session,owner) as ws:
                    status=await enroll(ws,1);assert status['status']=='reconfirm'
                    ready=await enroll(ws,2,'enroll',revision=status['revision'])
                    assert await direct(None)=={'scope_valid':True,'presence':'off'}
                    await enroll(ws,3,'revoke',revision=ready['revision'])
                    await deny(None)
            halt();halt_actions();assert not actions,actions
        finally:await hass.async_stop()
    print(f'PASS genuine Core {expected}: actual system automation response only after exact global enrollment; foreign, viewer, inherited, stale registry, owner demotion and revoke denied; zero actuator calls')


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--expected-core',required=True)
    asyncio.run(run(parser.parse_args().expected_core))

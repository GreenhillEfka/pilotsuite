"""Genuine pinned Core actual native preview/confirm and shared witnessed Undo.
Synthetic inert lights only; no household or actual device access.
"""
import asyncio
from contextlib import AsyncExitStack
from importlib.metadata import version
import socket
import tempfile
from pathlib import Path
import sys
from unittest.mock import patch

from aiohttp import ClientSession,web
from homeassistant import config_entries,loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components import websocket_api as ws
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.components.http.cors import setup_cors
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import DOMAIN,Decisions,native_scene_live_test
from custom_components.pilotsuite_single_action.native import NativeBindings,current,capable
from custom_components.pilotsuite_single_action.executor import Executor
from custom_components.pilotsuite_single_action.native_turnon_undo import NativeTurnOnUndo
from test_installed_core_native_http_light import seed

async def run():
    from custom_components.pilotsuite_single_action import native
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    with tempfile.TemporaryDirectory(prefix='ps-direct-undo-route-') as directory,socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1];url=f'http://127.0.0.1:{port}'
        hass=HomeAssistant(directory);loader.async_setup(hass);hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user('Fixture direct admin',group_ids=[GROUP_ID_ADMIN])
        reader=await hass.auth.async_create_user('Fixture direct reader',group_ids=[GROUP_ID_READ_ONLY])
        token=await hass.auth.async_create_refresh_token(admin,client_id=url+'/')
        read_token=await hass.auth.async_create_refresh_token(reader,client_id=url+'/')
        source=await Decisions.open(hass);hass.data[DOMAIN]=source
        zone,leaf,foreign=seed(hass)
        def attrs(power):return {'supported_features':0,'supported_color_modes':['onoff'],**({'color_mode':'onoff'} if power=='on' else {})}
        hass.states.async_set(leaf,'off',attrs('off'));calls=[]
        async def inert(call):
            target=call.data.get('entity_id');assert target==leaf and call.context.user_id==admin.id
            power='on' if call.service=='turn_on' else 'off'
            calls.append((call.service,target,call.context.id));hass.states.async_set(target,power,attrs(power),context=call.context)
        for command in ('turn_on','turn_off'):hass.services.async_register('light',command,inert)
        http=HomeAssistantHTTP(hass,None,None,None,['127.0.0.1'],port,[],SSLProfile.MODERN_V4)
        hass.http=http;http.app[KEY_HASS]=hass;setup_cors(http.app,[]);assert await ws.async_setup(hass,{})
        assert native_scene_live_test.DIRECT_UNDO_TIMELINE_READY is False
        runner=web.AppRunner(http.app)
        try:
            with patch.object(native_scene_live_test,'SCENE_LIVE_TEST_READY',True),patch.object(native_scene_live_test,'ZONE_UNDO_TIMELINE_READY',True),patch.object(native_scene_live_test,'DIRECT_UNDO_TIMELINE_READY',True):
                await native.register(hass,source,undo_range_preview=True,undo_range_execute=True)
                binding,_=current(hass,zone,leaf)
                async def grant(op,verb):
                    async with source._guard:
                        await hass.async_add_executor_job(source._ledger.change,op,source._key(admin.id,binding,verb))
                await grant('grant','turn_on')
                await runner.setup();await web.SockSite(runner,sock).start()
                async with ClientSession() as session:
                    async def connect(refresh):
                        client=await session.ws_connect(url+'/api/websocket')
                        assert (await client.receive_json(timeout=4))['type']=='auth_required'
                        await client.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                        assert (await client.receive_json(timeout=4))['type']=='auth_ok';return client
                    async with AsyncExitStack() as stack:
                        client=await connect(token);stack.push_async_callback(client.close)
                        other=await connect(token);stack.push_async_callback(other.close)
                        denied=await connect(read_token);stack.push_async_callback(denied.close)
                        request=0
                        async def send(command,target=client,**fields):
                            nonlocal request
                            request+=1;await target.send_json({'id':request,'type':DOMAIN+'/'+command,**fields})
                            answer=await target.receive_json(timeout=4);assert answer['id']==request;return answer
                        async def prepare():
                            state=hass.states.get(leaf)
                            return (await send('preview',anchor=zone,entity=leaf,revision=binding.revision,reported=state.last_updated.isoformat(),action='turn_on'))['result']['proof']
                        async def listing(target=client):
                            return (await send('zone_witnessed_undo',target=target,anchor=zone))['result']['actions']
                        async def on():
                            proof=await prepare();answer=await send('confirm',proof=proof)
                            assert answer['success'];await hass.async_block_till_done();return answer['result']
                        # Only forward grant: command works as before, no Undo.
                        result=await on();assert result['status']=='submitted' and 'undo_candidate' not in result and not result.get('witnessed_undo_available')
                        assert await listing()==[] and len(calls)==1
                        # Later authorization does not retroactively grant reversibility.
                        await grant('grant','turn_off');assert await listing()==[]
                        hass.states.async_set(leaf,'off',attrs('off'))
                        result=await on();assert result.get('witnessed_undo_available') is True and len(calls)==2
                        rows=await listing();assert len(rows)==1 and rows[0]['entity']==leaf
                        receipt=rows[0]['id'];assert await listing(other)==[]
                        assert not (await send('zone_witnessed_undo',target=denied,anchor=zone))['success']
                        assert not (await send('zone_undo_range_preview',anchor=zone,ids=['x','y']))['success']
                        assert not (await send('light_undo_preview',anchor=zone,entity=leaf,candidate=receipt))['success']
                        result=(await send('scene_live_undo',anchor=zone,receipt=receipt,confirmed=True))['result']
                        assert result['status']=='restored' and hass.states.get(leaf).state=='off' and len(calls)==3
                        result=await on();assert result.get('witnessed_undo_available') is True
                        receipt=(await listing())[0]['id'];await grant('revoke','turn_off')
                        assert await listing()==[]
                        assert (await send('scene_live_undo',anchor=zone,receipt=receipt,confirmed=True))['result']['status']=='unavailable'
                        assert len(calls)==4
                        await grant('grant','turn_off');hass.states.async_set(leaf,'off',attrs('off'))
                        result=await on();assert result.get('witnessed_undo_available') is True
                        receipt=(await listing())[0]['id']
                        hass.states.async_set(leaf,'off',attrs('off'));hass.states.async_set(leaf,'on',attrs('on'))
                        assert await listing()==[]
                        assert (await send('scene_live_undo',anchor=zone,receipt=receipt,confirmed=True))['result']['status']=='unavailable'
                        assert len(calls)==5 and hass.states.get(foreign).state=='off'
        finally:
            await runner.cleanup();await source._finish(None);await hass.async_block_till_done();await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} actual native preview/confirm: paired direct witness only, no later grants/foreign/legacy bypass/stale/revoked Undo')

if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),60))

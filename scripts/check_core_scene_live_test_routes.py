"""Pinned genuine Core websocket, paired native-grant executor and inert lights.

Only this disposable fixture enables SCENE_LIVE_TEST_READY. No scene save,
physical device, household state, or installed configuration is contacted.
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
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    with tempfile.TemporaryDirectory(prefix='ps-scene-live-route-') as directory,socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1];url=f'http://127.0.0.1:{port}'
        hass=HomeAssistant(directory);loader.async_setup(hass);hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user('Fixture scene admin',group_ids=[GROUP_ID_ADMIN])
        reader=await hass.auth.async_create_user('Fixture reader',group_ids=[GROUP_ID_READ_ONLY])
        token=await hass.auth.async_create_refresh_token(admin,client_id=url+'/')
        read_token=await hass.auth.async_create_refresh_token(reader,client_id=url+'/')
        source=await Decisions.open(hass);hass.data[DOMAIN]=source;peer=NativeBindings(hass);source.peer=peer
        zone,leaf,foreign=seed(hass);registry=er.async_get(hass)
        first_entry=registry.async_get(leaf)
        second_entry=registry.async_get_or_create('light','disposable','second_light',suggested_object_id='disposable_second')
        registry.async_update_entity(second_entry.entity_id,area_id=first_entry.area_id,labels=first_entry.labels)
        second=second_entry.entity_id
        hue=registry.async_get_or_create('light','hue','ambiguous_hue_group',suggested_object_id='disposable_hue_group')
        registry.async_update_entity(hue.entity_id,area_id=first_entry.area_id,labels=first_entry.labels)
        def attrs(power):return {'supported_features':0,'supported_color_modes':['onoff'],**({'color_mode':'onoff'} if power=='on' else {})}
        hass.states.async_set(leaf,'off',attrs('off'));hass.states.async_set(second,'off',attrs('off'));calls=[];entries=[]
        async def inert(call):
            target=call.data.get('entity_id');assert target in (leaf,second) and call.context.user_id==admin.id
            power='on' if call.service=='turn_on' else 'off';calls.append((call.service,target,call.context.id))
            hass.states.async_set(target,power,attrs(power),context=call.context)
        for command in ('turn_on','turn_off'):hass.services.async_register('light',command,inert)
        binding,_=current(hass,zone,leaf)
        witnesses=NativeTurnOnUndo();executor=Executor(source,peer.fence,turn_on_undo=witnesses)
        async def grant(op,verb,target=binding):
            async with source._guard:
                await hass.async_add_executor_job(source._ledger.change,op,source._key(admin.id,target,verb))
        await grant('grant','turn_on')
        http=HomeAssistantHTTP(hass,None,None,None,['127.0.0.1'],port,[],SSLProfile.MODERN_V4)
        hass.http=http;http.app[KEY_HASS]=hass;setup_cors(http.app,[]);assert await ws.async_setup(hass,{})
        assert native_scene_live_test.register_scene_live_test(hass,source,executor,registry=registry,resolve=current,capable=capable) is None
        assert not any(name.startswith(DOMAIN+'/scene_live_') for name in hass.data['websocket_api'])
        raw_call=type(hass.services).async_call
        async def guarded_call(services,domain,service,*args,**kwargs):
            data=args[0] if args else kwargs.get('service_data')
            if domain=='light' and service in ('turn_on','turn_off'):
                assert source._guard.locked() and data in ({'entity_id':leaf},{'entity_id':second}) and kwargs.get('blocking') is False
                entries.append(service)
            return await raw_call(services,domain,service,*args,**kwargs)
        runner=web.AppRunner(http.app);await runner.setup();await web.SockSite(runner,sock).start()
        try:
            with patch.object(native_scene_live_test,'SCENE_LIVE_TEST_READY',True),patch.object(native_scene_live_test,'ZONE_UNDO_TIMELINE_READY',True),patch.object(type(hass.services),'async_call',guarded_call):
                runtime=native_scene_live_test.register_scene_live_test(hass,source,executor,registry=registry,resolve=current,capable=capable)
                assert runtime and runtime.capability(admin,zone)['actor']==admin.id
                async with ClientSession() as session:
                    async def connect(refresh):
                        client=await session.ws_connect(url+'/api/websocket')
                        assert (await client.receive_json(timeout=4))['type']=='auth_required'
                        await client.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                        assert (await client.receive_json(timeout=4))['type']=='auth_ok';return client
                    async with AsyncExitStack() as stack:
                        client=await connect(token);stack.push_async_callback(client.close)
                        reconnected=await connect(token);stack.push_async_callback(reconnected.close)
                        denied=await connect(read_token);stack.push_async_callback(denied.close)
                        request=0;desired=[{'entity':leaf,'state':'on'}]
                        async def send(command,target=client,**fields):
                            nonlocal request
                            request+=1;await target.send_json({'id':request,'type':DOMAIN+('/zone_witnessed_undo' if command=='timeline' else '/scene_live_'+command),'anchor':zone,**fields})
                            answer=await target.receive_json(timeout=4);assert answer['id']==request;return answer
                        async def prepare(**kw):return (await send('prepare',desired=desired,**kw))['result']
                        async def confirm(ticket,**kw):return (await send('confirm',desired=desired,receipt=ticket['receipt'],fingerprint=ticket['fingerprint'],confirmed=True,**kw))['result']
                        async def undo(ticket):return (await send('undo',receipt=ticket['undo'],confirmed=True))['result']
                        assert (await prepare())['status']=='unavailable' and not calls
                        await grant('grant','turn_off')
                        # Grouped Hue lights can share the same platform and onoff mode;
                        # do not dispatch without a positive loaded leaf identity.
                        for kind in ({'is_hue_group':True},{'hue_type':'room'},{'group':True},{}):
                            hass.states.async_set(hue.entity_id,'off',{**attrs('off'),**kind})
                            hue_binding,_=current(hass,zone,hue.entity_id)
                            await grant('grant','turn_on',hue_binding);await grant('grant','turn_off',hue_binding)
                            assert (await send('prepare',desired=[{'entity':hue.entity_id,'state':'on'}]))['result']['status']=='unavailable'
                        assert not calls
                        assert not (await send('prepare',target=denied,desired=desired))['success']
                        assert (await send('prepare',desired=[{'entity':foreign,'state':'on'}]))['result']['status']=='unavailable'
                        assert not (await send('prepare',desired=[{'entity':leaf,'state':'on','brightness':128}]))['success']
                        ticket=await prepare();assert ticket['status']=='ready' and not calls
                        assert (await confirm(ticket,target=reconnected))['status']=='unavailable' and not calls
                        result=await confirm(ticket);assert result['status']=='observed',result
                        assert hass.states.get(leaf).state=='on' and len(calls)==1 and entries==['turn_on']
                        assert (await confirm(ticket))['status']=='unavailable'
                        listing=(await send('timeline'))['result']
                        assert listing['status']=='observed' and len(listing['actions'])==1 and listing['actions'][0]['id']==result['undo']
                        assert (await send('timeline',target=reconnected))['result']['actions']==[]
                        assert not (await send('timeline',target=denied))['success']
                        preview=(await send('timeline',selected=[result['undo']]))['result']
                        assert preview['status']=='preview_only' and preview['batch_execution_available'] is False
                        assert (await send('timeline',selected=['X'*32]))['result']['status']=='unavailable'
                        assert len(calls)==1
                        assert (await undo(result))['status']=='restored' and hass.states.get(leaf).state=='off'
                        assert (await undo(result))['status']=='unavailable' and entries==['turn_on','turn_off']
                        ticket=await prepare();await grant('revoke','turn_off')
                        assert (await confirm(ticket))['status']=='unavailable' and len(calls)==2
                        await grant('grant','turn_off');ticket=await prepare()
                        hass.states.async_set(leaf,'on',attrs('on'));assert (await confirm(ticket))['status']=='unavailable'
                        hass.states.async_set(leaf,'off',attrs('off'));ticket=await prepare();result=await confirm(ticket)
                        assert result['status']=='observed' and len(calls)==3
                        await grant('revoke','turn_off');assert (await send('timeline'))['result']['actions']==[];assert (await undo(result))['status']=='unavailable' and len(calls)==3
                        assert hass.states.get(foreign).state=='off' and not hass.states.async_all('scene')
                        assert entries==['turn_on','turn_off','turn_on']
                        # Both inverse grants are in place before either trial. No
                        # Recorder rows or independently created states become receipts.
                        second_binding,_=current(hass,zone,second)
                        await grant('grant','turn_off')
                        await grant('grant','turn_on',second_binding)
                        await grant('grant','turn_off',second_binding)
                        hass.states.async_set(leaf,'off',attrs('off'))
                        first=await confirm(await prepare());assert first['status']=='observed'
                        desired[:]=[{'entity':second,'state':'on'}]
                        last=await confirm(await prepare());assert last['status']=='observed'
                        listed=(await send('timeline'))['result']['actions']
                        assert [row['id'] for row in listed]==[last['undo'],first['undo']]
                        before=len(calls)
                        batch=(await send('timeline',selected=[last['undo'],first['undo']]))['result']
                        assert batch['status']=='preview_only' and batch['batch_execution_available'] is False
                        assert len(batch['actions'])==2 and len(calls)==before
                        assert (await undo(first))['status']=='restored' and len(calls)==before+1
                        assert hass.states.get(second).state=='on'
                        hass.states.async_set(second,'off',attrs('off'));hass.states.async_set(second,'on',attrs('on'))
                        assert (await send('timeline'))['result']['actions']==[]
                        assert (await undo(last))['status']=='unavailable' and len(calls)==before+1

        finally:
            await runner.cleanup();await source._finish(None);await hass.async_block_till_done();await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} isolated scene trial websocket: paired guard, exact proof, fresh independent Undo, revoked/foreign/no replay, no scene save')

if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),60))

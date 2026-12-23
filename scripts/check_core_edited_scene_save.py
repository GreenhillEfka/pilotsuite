"""Pinned genuine Core websocket, registry, exact actor and edited save metadata.

No light calls: registered light handlers fail if a save reaches them. Native
publication is intercepted and observed, separate existing registry fixture
checks actual scene registration. Gate is enabled solely inside this test.
"""
import asyncio
from importlib.metadata import version
import socket
import tempfile
from pathlib import Path
from types import MappingProxyType,SimpleNamespace
from unittest.mock import patch

from aiohttp import ClientSession,web
from homeassistant import config_entries,loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.auth.permissions.const import POLICY_READ,POLICY_CONTROL
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components import websocket_api as ws
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.components.http.cors import setup_cors
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile

from custom_components.pilotsuite_single_action import DOMAIN,Decisions,managed_scene_entry,managed_scene_ws
from custom_components.pilotsuite_single_action.native import current,workspace_listing
from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    with tempfile.TemporaryDirectory(prefix='ps-edited-scene-') as directory,socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1];url=f'http://127.0.0.1:{port}'
        hass=HomeAssistant(directory);loader.async_setup(hass);hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        user=await hass.auth.async_create_user('Fixture scene admin',group_ids=[GROUP_ID_ADMIN])
        token=await hass.auth.async_create_refresh_token(user,client_id=url+'/')
        source=await Decisions.open(hass);hass.data[DOMAIN]=source
        registry=er.async_get(hass);labels=lr.async_get(hass)
        base=labels.async_create('Habitus Zone').label_id;tag=labels.async_create('Edited Scene Fixture').label_id
        area=ar.async_get(hass).async_create('Edited Scene Fixture',labels={tag})
        anchor=registry.async_get_or_create('binary_sensor','fixture_inert','presence',suggested_object_id='edited_zone')
        light=registry.async_get_or_create('light','fixture_inert','lamp',suggested_object_id='edited_lamp')
        registry.async_update_entity(anchor.entity_id,area_id=area.id,labels={tag,base})
        registry.async_update_entity(light.entity_id,area_id=area.id,labels={tag})
        hass.states.async_set(anchor.entity_id,'on',{'device_class':'occupancy'})
        hass.states.async_set(light.entity_id,'off',{'supported_color_modes':['brightness']})
        calls=[]
        async def never(call):
            calls.append(call);raise AssertionError('Edited scene save attempted light activation')
        hass.services.async_register('light','turn_on',never);hass.services.async_register('light','turn_off',never)
        entry=config_entries.ConfigEntry(data={'kind':managed_scene_entry.KIND},domain=DOMAIN,
            source=config_entries.SOURCE_IGNORE,version=1,minor_version=1,options={},subentries_data=None,
            discovery_keys=MappingProxyType({}),title='Fixture managed scene',unique_id=managed_scene_entry.UNIQUE_ID,
            state=config_entries.ConfigEntryState.LOADED)
        await hass.config_entries.async_add(entry)
        hass.data[managed_scene_entry.DATA_KEY]=entry.entry_id
        hass.data[managed_scene_entry.RUNTIME_KEY]=SimpleNamespace(entry_id=entry.entry_id)
        http=HomeAssistantHTTP(hass,None,None,None,['127.0.0.1'],port,[],SSLProfile.MODERN_V4)
        hass.http=http;http.app[KEY_HASS]=hass;setup_cors(http.app,[]);assert await ws.async_setup(hass,{})
        routes=managed_scene_ws.register_managed_scene_routes(hass,source,workspace_listing=workspace_listing,
            current=current,policy_read=POLICY_READ,policy_control=POLICY_CONTROL)
        captured=ManagedSceneStore(Path(hass.config.path('.storage')));captured.path.parent.mkdir(exist_ok=True)
        published=[]
        async def publication(hass,uid,zone):published.append((uid,zone));return True
        runner=web.AppRunner(http.app);await runner.setup();await web.SockSite(runner,sock).start()
        try:
            async with ClientSession() as session,session.ws_connect(url+'/api/websocket') as client:
                assert (await client.receive_json(timeout=4))['type']=='auth_required'
                await client.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(token)})
                assert (await client.receive_json(timeout=4))['type']=='auth_ok'
                request=0
                async def send(command,**fields):
                    nonlocal request
                    request+=1;await client.send_json({'id':request,'type':DOMAIN+'/managed_scene_'+command,'anchor':anchor.entity_id,**fields})
                    answer=await client.receive_json(timeout=4);assert answer['id']==request;return answer
                ask={'name':'New fixture scene','desired':[{'entity':light.entity_id,'state':'on','brightness':128}]}
                with patch.object(managed_scene_ws,'EDITED_SCENE_SAVE_READY',False):
                    assert not routes.edited_writable(user)
                    assert (await send('edited_prepare',**ask))['result']['status']=='unavailable'
                with patch.object(managed_scene_ws,'EDITED_SCENE_SAVE_READY',True),patch.object(managed_scene_ws,'publish_stored_scene',publication):
                    assert routes.edited_writable(user)
                    review=(await send('edited_prepare',**ask))['result'];assert review['status']=='ready',review
                    assert review['rows'][0]['state']=={'state':'on','color_mode':'brightness','brightness':128}
                    assert captured.list()==()
                    result=(await send('edited_confirm',receipt=review['receipt'],confirmed=True))['result'];assert result['status']=='stored_registration_pending',result
                    record,=captured.list();assert published==[(record.uid,anchor.entity_id)]
                    assert record.targets[light.id]['state']==review['rows'][0]['state']
                    assert (await send('edited_confirm',receipt=review['receipt'],confirmed=True))['result']['status']=='unavailable'
                    assert hass.states.get(light.entity_id).state=='off' and not calls
                    denied=await send('edited_prepare',name='Invalid',desired=[{'entity':light.entity_id,'state':'on','service':'light.turn_on'}])
                    assert not denied['success'] or denied['result']['status']!='ready'
        finally:
            await runner.cleanup();await hass.async_stop()
    print('PASS genuine Core edited scene websocket and private create-only storage; no light activation')


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),60))

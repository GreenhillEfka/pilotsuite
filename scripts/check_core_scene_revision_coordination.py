"""Actual Core websocket and native scene runtime edit/activation exclusion.
Only an inert, explicitly begun activation is permitted; edit sends no calls.
The fixture-only WS commands never register in production.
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
from homeassistant.auth.const import GROUP_ID_READ_ONLY
from homeassistant.components.homeassistant.scene import HomeAssistantScene,SceneConfig
from homeassistant.core import State
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.components.http.cors import setup_cors
from homeassistant.core import HomeAssistant,Context
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import EntityPlatform
from datetime import timedelta
import logging
import probatio as vol
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile

from custom_components.pilotsuite_single_action import DOMAIN,Decisions,managed_scene_entry,managed_scene_ws
from custom_components.pilotsuite_single_action.native import current,workspace_listing
from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore
from custom_components.pilotsuite_single_action.managed_scene_revision import RevisionCoordinator,REVISION_EDIT_READY
from custom_components.pilotsuite_single_action.scene import async_setup_entry


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    with tempfile.TemporaryDirectory(prefix='ps-edited-scene-') as directory,socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1];url=f'http://127.0.0.1:{port}'
        hass=HomeAssistant(directory);loader.async_setup(hass);hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        await hass.auth.async_create_user('Fixture owner',group_ids=[GROUP_ID_ADMIN])
        user=await hass.auth.async_create_user('Fixture scene admin',group_ids=[GROUP_ID_ADMIN])
        assert user.is_admin and not user.is_owner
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
        calls=[];started=asyncio.Event();finish=asyncio.Event()
        async def inert(call):
            calls.append(call);started.set();await finish.wait()
        async def never(call):
            raise AssertionError("Unexpected action")
        hass.services.async_register("light","turn_on",inert)
        hass.services.async_register("light","turn_off",never)
        entry=config_entries.ConfigEntry(data={'kind':managed_scene_entry.KIND},domain=DOMAIN,
            source=config_entries.SOURCE_IGNORE,version=1,minor_version=1,options={},subentries_data=None,
            discovery_keys=MappingProxyType({}),title='Fixture managed scene',unique_id=managed_scene_entry.UNIQUE_ID,
            state=config_entries.ConfigEntryState.LOADED)
        await hass.config_entries.async_add(entry)
        hass.data[managed_scene_entry.DATA_KEY]=entry.entry_id
        hass.data[managed_scene_entry.LOCK_KEY]=asyncio.Lock()
        http=HomeAssistantHTTP(hass,None,None,None,['127.0.0.1'],port,[],SSLProfile.MODERN_V4)
        hass.http=http;http.app[KEY_HASS]=hass;setup_cors(http.app,[]);assert await ws.async_setup(hass,{})
        routes=managed_scene_ws.register_managed_scene_routes(hass,source,workspace_listing=workspace_listing,
            current=current,policy_read=POLICY_READ,policy_control=POLICY_CONTROL)
        captured=ManagedSceneStore(Path(hass.config.path('.storage')));captured.path.parent.mkdir(exist_ok=True)
        assert REVISION_EDIT_READY is False
        record=captured.add(anchor.entity_id,"Original", {light.entity_id:{"state":"on","color_mode":"brightness","brightness":128}},
                            {light.entity_id:light.id})
        platform=EntityPlatform(hass=hass,logger=logging.getLogger(__name__),domain="scene",
            platform_name=DOMAIN,platform=None,scan_interval=timedelta(seconds=30),entity_namespace=None)
        platform.config_entry=entry
        legacy_platform=EntityPlatform(hass=hass,logger=logging.getLogger(__name__),domain="scene",
            platform_name="homeassistant",platform=None,scan_interval=timedelta(seconds=30),entity_namespace=None)
        legacy=HomeAssistantScene(hass,SceneConfig("legacy","Legacy",None,{light.entity_id:State(light.entity_id,"off")}))
        await legacy_platform.async_add_entities([legacy])
        legacy_state=hass.states.get(legacy.entity_id)
        pending=[]
        def enqueue(entities):pending.append(hass.async_create_task(platform.async_add_entities(entities)))
        await async_setup_entry(hass,entry,enqueue);await asyncio.gather(*pending)
        runtime=hass.data[managed_scene_entry.RUNTIME_KEY]
        entity=runtime.entities[record.uid];scene_id=entity.entity_id
        label=labels.async_create("Keep scene label").label_id
        registry.async_update_entity(scene_id,labels={label})
        coordinator=RevisionCoordinator(hass,routes.adapter)
        @ws.websocket_command({"type":DOMAIN+"/fixture_revision_prepare",vol.Required("anchor"):str})
        @ws.require_admin
        @ws.async_response
        async def prepare(_hass,connection,msg):
            result=await coordinator.prepare(connection,anchor=msg["anchor"],uid=record.uid,
                name="Edited",desired=[{"entity":light.entity_id,"state":"off"}])
            connection.send_result(msg["id"],result)
        @ws.websocket_command({"type":DOMAIN+"/fixture_revision_confirm",vol.Required("anchor"):str,vol.Required("receipt"):str})
        @ws.require_admin
        @ws.async_response
        async def confirm(_hass,connection,msg):
            result=await coordinator.confirm(connection,msg["receipt"],confirmed=True)
            connection.send_result(msg["id"],result)
        ws.async_register_command(hass,prepare);ws.async_register_command(hass,confirm)
        runner=web.AppRunner(http.app);await runner.setup();await web.SockSite(runner,sock).start()
        try:
            async with ClientSession() as session,session.ws_connect(url+'/api/websocket') as client:
                assert (await client.receive_json(timeout=4))['type']=='auth_required'
                await client.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(token)})
                assert (await client.receive_json(timeout=4))['type']=='auth_ok'
                request=0
                async def send(command,**fields):
                    nonlocal request
                    request+=1;await client.send_json({'id':request,'type':DOMAIN+'/fixture_revision_'+command,'anchor':anchor.entity_id,**fields})
                    answer=await client.receive_json(timeout=4);assert answer['id']==request;return answer
                ready=(await send("prepare"))["result"];assert ready,ready
                await hass.auth.async_update_user(user,group_ids=[GROUP_ID_READ_ONLY])
                assert not user.is_admin
                denied=await send("confirm",receipt=ready[0])
                assert not denied["success"] or denied["result"]!="stored_reload_required"
                assert captured.list()==(record,)
                await hass.auth.async_update_user(user,group_ids=[GROUP_ID_ADMIN])
                assert user.is_admin
                entity.async_set_context(Context(user_id=user.id))
                activation=hass.async_create_task(entity.async_activate())
                await asyncio.wait_for(started.wait(),5)
                ready=(await send("prepare"))["result"];assert ready,ready
                assert (await send("confirm",receipt=ready[0]))["result"]=="refresh_required"
                assert captured.list()==(record,) and len(calls)==1
                finish.set();await activation
                ready=(await send("prepare"))["result"];assert ready,ready
                async with session.ws_connect(url+'/api/websocket') as other:
                    assert (await other.receive_json(timeout=4))["type"]=="auth_required"
                    await other.send_json({"type":"auth","access_token":hass.auth.async_create_access_token(token)})
                    assert (await other.receive_json(timeout=4))["type"]=="auth_ok"
                    await other.send_json({"id":1,"type":DOMAIN+"/fixture_revision_confirm","anchor":anchor.entity_id,"receipt":ready[0]})
                    assert (await other.receive_json(timeout=4))["result"]=="unavailable"
                assert (await send("confirm",receipt=ready[0]))["result"]=="stored_reload_required"
                assert (await send("confirm",receipt=ready[0]))["result"]=="unavailable"
                assert not runtime.revision_available(record)
                try:await entity.async_activate()
                except HomeAssistantError:pass
                else:raise AssertionError("fenced old scene activated")
                updated,=captured.list();assert updated.revision==2 and updated.uid==record.uid
                assert updated.targets[light.id]["state"]=={"state":"off"}
                assert len(calls)==1 and hass.states.get(light.entity_id).state=="off"
                await platform.async_reset()
                hass.data.pop(managed_scene_entry.RUNTIME_KEY);pending.clear()
                await async_setup_entry(hass,entry,enqueue);await asyncio.gather(*pending)
                current_runtime=hass.data[managed_scene_entry.RUNTIME_KEY]
                assert current_runtime.entities[record.uid]._record==updated
                assert current_runtime.entities[record.uid].entity_id==scene_id
                assert registry.async_get(scene_id).labels=={label}
                assert len(calls)==1 and hass.states.get(light.entity_id).state=="off"
                assert hass.states.get(legacy.entity_id) is legacy_state
                # A fixture-only manual platform reset cannot clear the
                # coordinator fence. Genuine explicit Core recovery has
                # its own separate fixture.
                assert not current_runtime.revision_available(updated)
                assert captured.list()==(updated,)
        finally:
            await runner.cleanup();await hass.async_stop()
    print('PASS genuine Core actor-bound staged scene edit excludes actual native activation; stable ID/label; no save action')


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),60))

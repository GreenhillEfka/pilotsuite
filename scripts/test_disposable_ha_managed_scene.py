"""Historical private-adapter experiment; not a current CI acceptance fixture.

This original HA 2026.12.2 fixture intentionally used a private teststand
command to permit save-before-enrollment, which is not the production contract.
Its old full-HA bootstrap and config-flow assumptions are stale; a bootstrap
KeyError has been observed, before current production save routes are reached.
For current genuine Core proof use check_core_scene_revision_recovery.py and
test_native_workspace_install_core.py. See docs/COMPANION_MANAGED_SCENES.md.
Original experimental assertions are retained for historical diagnosis only;
no product gate or passing result is implied.
"""
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile
from unittest.mock import patch

import probatio as vol
from aiohttp import ClientSession
from homeassistant import config_entries,loader
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_USER
from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components import websocket_api as ws
from homeassistant.const import EVENT_CALL_SERVICE,STATE_UNAVAILABLE
from homeassistant.core import Context,HomeAssistant
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr

ROOT=Path(__file__).resolve().parents[1]
DOMAIN="pilotsuite_single_action"


def seed(hass):
    labels=lr.async_get(hass)
    parent=labels.async_create("Habitus Zone").label_id
    tag=labels.async_create("Disposable Scene Scope").label_id
    assert parent=="habitus_zone"
    area=ar.async_get(hass).async_create("Disposable Scene Scope",labels={tag})
    registry=er.async_get(hass)
    anchor=registry.async_get_or_create("binary_sensor","protocol_test","disposable_presence",
                                       suggested_object_id="disposable_presence")
    light=registry.async_get_or_create("light","protocol_test","disposable_light",
                                      suggested_object_id="disposable_light")
    registry.async_update_entity(anchor.entity_id,area_id=area.id,labels={tag,parent})
    registry.async_update_entity(light.entity_id,area_id=area.id,labels={tag})
    hass.states.async_set(anchor.entity_id,"on",{"device_class":"occupancy"})
    hass.states.async_set(light.entity_id,"off",{"supported_features":0})
    return anchor.entity_id,light.entity_id


async def run():
    assert version("homeassistant")=="2026.12.2"
    assert version("home-assistant-frontend")=="20261125.5"
    with tempfile.TemporaryDirectory(prefix="pilotsuite-managed-core-") as directory:
        path=Path(directory)
        copied=path/"custom_components"/DOMAIN
        shutil.copytree(ROOT/"custom_components"/DOMAIN,copied,
                        ignore=shutil.ignore_patterns("__pycache__","*.pyc"))
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        config={"homeassistant":{"name":"Disposable managed scenes","latitude":0,
                                 "longitude":0,"elevation":0,"time_zone":"UTC",
                                 "unit_system":"metric"},
                "http":{"server_host":"127.0.0.1","server_port":port},
                "api":{},"websocket_api":{},"scene":[],DOMAIN:{"native_zones":True}}
        try:
            assert await async_from_config_dict(config,hass) is hass
            from custom_components.pilotsuite_single_action import managed_scene_entry,native
            from custom_components.pilotsuite_single_action.managed_scene_native_adapter import ManagedSceneNativeAdapter
            from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore
            from custom_components.pilotsuite_single_action.scene import publish_stored_scene

            assert managed_scene_entry.STAGING_READY is True
            registry=er.async_get(hass)
            actor=await hass.auth.async_create_user("Fixture scene admin",group_ids=[GROUP_ID_ADMIN])
            refresh=await hass.auth.async_create_refresh_token(actor,client_id=f"http://127.0.0.1:{port}/")
            token=hass.auth.async_create_access_token(refresh)
            await hass.async_start()
            await hass.async_block_till_done()
            anchor,light=seed(hass)
            before=hass.states.get(light)
            calls=[]
            unsubscribe=hass.bus.async_listen(EVENT_CALL_SERVICE,
                lambda event:calls.append(event.data) if event.data.get("domain") in ("light","scene") else None)
            source=hass.data[DOMAIN]
            store=ManagedSceneStore(path/".storage")
            adapter=ManagedSceneNativeAdapter(hass,source,store,registry=registry,
                workspace_listing=native.workspace_listing,current=native.current,
                policy_read=POLICY_READ,policy_control=POLICY_CONTROL,teststand=True)

            @ws.websocket_command({"type":"fixture_scene/save_protocol",
                vol.Required("op"):vol.In(("preview","prepare","confirm","status")),
                vol.Optional("receipt"):str})
            @ws.require_admin
            @ws.async_response
            async def handle(_hass,connection,msg):
                if msg["op"]=="preview":
                    authorized=await adapter._authorize(connection,anchor)
                    response={} if not authorized else {"rows":[{"entity":entity,"state":state}
                             for entity,state in authorized[2].targets.items()]}
                elif msg["op"]=="prepare":
                    response=await adapter.prepare(connection,anchor=anchor,name="Fixture companion scene",
                                                   selected=[light])
                elif msg["op"]=="confirm":
                    response=await adapter.confirm(connection,anchor=anchor,receipt=msg["receipt"],confirmed=True)
                    if managed_scene_entry.DATA_KEY in hass.data and response["status"]=="stored_registration_pending":
                        assert await publish_stored_scene(hass,response["sceneUid"],anchor)
                else:
                    response=await adapter.read_status(connection,anchor=anchor,receipt=msg["receipt"])
                connection.send_result(msg["id"],response)
            ws.async_register_command(hass,handle)
            try:
                async with ClientSession() as session:
                    async with session.ws_connect(f"ws://127.0.0.1:{port}/api/websocket") as client:
                        assert (await client.receive_json())["type"]=="auth_required"
                        await client.send_json({"type":"auth","access_token":token})
                        assert (await client.receive_json())["type"]=="auth_ok"
                        seq=0
                        async def send(kind,**fields):
                            nonlocal seq
                            seq+=1
                            await client.send_json({"id":seq,"type":kind,**fields})
                            answer=await client.receive_json(timeout=8)
                            assert answer.get("success") and answer.get("id")==seq,answer
                            return answer["result"]
                        preview=await send(DOMAIN+"/scene_capture_preview",anchor=anchor)
                        assert preview["rows"][0]["entity"]==light
                        assert preview["rows"][0]["state"]=={"state":"off"}
                        assert await send(DOMAIN+"/managed_scene_catalog",anchor=anchor)=={"status":"unavailable"}
                        real=await send("fixture_scene/save_protocol",op="preview")
                        assert real["rows"]==[{"entity":light,"state":{"state":"off"}}]
                        review=await send("fixture_scene/save_protocol",op="prepare")
                        assert review["status"]=="ready" and review["selected"]==[light]
                        receipt=review["receipt"]
                        saved=await send("fixture_scene/save_protocol",op="confirm",receipt=receipt)
                        assert saved["status"]=="stored_registration_pending",saved
                        uid=saved["sceneUid"]
                        assert registry.async_get_entity_id("scene",DOMAIN,uid) is None
                        assert (await send("fixture_scene/save_protocol",op="status",receipt=receipt))["status"]=="stored_registration_pending"
                        assert hass.states.get(light)==before and calls==[]

                        # Enroll only through the shipped manifest/config flow.
                        flow=hass.config_entries.flow
                        prompt=await flow.async_init(DOMAIN,context={"source":config_entries.SOURCE_USER})
                        assert prompt["type"]=="form",prompt
                        enrolled=await flow.async_configure(prompt["flow_id"],{"confirm":True})
                        assert enrolled["type"]=="create_entry",enrolled.get("reason")
                        entry=enrolled["result"]
                        await hass.async_block_till_done()
                        assert entry.state is config_entries.ConfigEntryState.LOADED,entry.state
                        status=await send("fixture_scene/save_protocol",op="status",receipt=receipt)
                        entity=registry.async_get_entity_id("scene",DOMAIN,uid)
                        assert entity and status["status"]=="available" and status["entity"]==entity,status
                        assert hass.states.get(light)==before and calls==[]
                        assert not (path/"scenes.yaml").exists() and not (path/"configuration.yaml").exists()
                        catalog=await send(DOMAIN+"/managed_scene_catalog",anchor=anchor)
                        assert catalog["rows"]==[{"zone":anchor,"uid":uid,"entity":entity,"name":"Fixture companion scene"}],catalog
                        assert await send(DOMAIN+"/managed_scene_catalog",anchor="binary_sensor.foreign")=={"status":"unavailable"}
                        guest=await hass.auth.async_create_user("Fixture nonadmin",group_ids=[GROUP_ID_USER])
                        guest_refresh=await hass.auth.async_create_refresh_token(guest,client_id=f"http://127.0.0.1:{port}/")
                        async with session.ws_connect(f"ws://127.0.0.1:{port}/api/websocket") as denied:
                            assert (await denied.receive_json())["type"]=="auth_required"
                            await denied.send_json({"type":"auth","access_token":hass.auth.async_create_access_token(guest_refresh)})
                            assert (await denied.receive_json())["type"]=="auth_ok"
                            await denied.send_json({"id":1,"type":DOMAIN+"/managed_scene_catalog","anchor":anchor})
                            denial=await denied.receive_json(timeout=8)
                            assert denial.get("success") is False and "result" not in denial,denial
                        zone=await send(DOMAIN+"/workspace",anchor=anchor)
                        assert zone["managed_scene_catalog"] is True
                        assert calls==[]
                        review2=await send("fixture_scene/save_protocol",op="prepare")
                        receipt2=review2["receipt"]
                        saved2=await send("fixture_scene/save_protocol",op="confirm",receipt=receipt2)
                        uid2=saved2["sceneUid"]
                        assert saved2["status"]=="stored_registration_pending" and uid2!=uid,saved2
                        await hass.async_block_till_done()
                        entity2=registry.async_get_entity_id("scene",DOMAIN,uid2)
                        status2=await send("fixture_scene/save_protocol",op="status",receipt=receipt2)
                        assert entity2 and entity2!=entity and status2["entity"]==entity2,status2
                        assert hass.states.get(light)==before and calls==[]
                        assert await hass.config_entries.async_reload(entry.entry_id)
                        await hass.async_block_till_done()
                        assert registry.async_get_entity_id("scene",DOMAIN,uid2)==entity2
                        assert hass.states.get(entity2) and hass.states.get(light)==before and calls==[]
                        seen=[]
                        async def capture_manual(_hass,states,*,context):
                            seen.append(([(x.entity_id,x.state) for x in states],context.user_id))
                        context=Context(user_id=actor.id)
                        with patch("custom_components.pilotsuite_single_action.managed_scene_invocation.async_reproduce_state",
                                   new=capture_manual):
                            await hass.services.async_call("scene","turn_on",{"entity_id":entity2},
                                                           blocking=True,context=context)
                        assert seen==[([(light,"off")],actor.id)],seen
                        assert hass.states.get(light)==before
                        assert [(x.get("domain"),x.get("service")) for x in calls]==[("scene","turn_on")],calls
                        calls.clear()
                        assert await hass.config_entries.async_unload(entry.entry_id)
                        await hass.async_block_till_done()
                        assert hass.states.get(entity).state==STATE_UNAVAILABLE
                        assert registry.async_get_entity_id("scene",DOMAIN,uid)==entity
                        assert hass.states.get(light)==before and calls==[]
                print("PASS genuine Core: authorized private save, pending → enrolled native registry scene, unload, no light/scene service calls")
            finally:
                unsubscribe()
        finally:
            await hass.async_stop()


if __name__=="__main__":
    asyncio.run(run())

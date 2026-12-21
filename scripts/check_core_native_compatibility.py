"""Normal Companion boot on old Core; latest-only previews stay unavailable."""
import asyncio
import builtins
import socket
import tempfile
from unittest.mock import patch

from aiohttp import ClientSession,web
from homeassistant import config_entries,loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components import websocket_api as ws
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.components.http.cors import setup_cors
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile

from custom_components.pilotsuite_single_action import DOMAIN,Decisions,native
from custom_components.pilotsuite_single_action import native_afterrun_loaded_sources as loaded


async def run():
    with tempfile.TemporaryDirectory(prefix="ps-native-compat-") as directory, socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
        url=f"http://127.0.0.1:{port}"
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user("Fixture legacy administrator",group_ids=[GROUP_ID_ADMIN])
        session_token=await hass.auth.async_create_refresh_token(admin,client_id=url+"/")
        source=await Decisions.open(hass)
        hass.data[DOMAIN]=source
        registry=er.async_get(hass)
        labels=lr.async_get(hass)
        ancestor=labels.async_create("Habitus Zone").label_id
        tag=labels.async_create("Fixture Legacy").label_id
        area=ar.async_get(hass).async_create("Fixture Legacy",labels={tag})
        anchor=registry.async_get_or_create("binary_sensor","fixture","legacy_zone",
            suggested_object_id="legacy_zone")
        light=registry.async_get_or_create("light","fixture","legacy_light",
            suggested_object_id="legacy_light")
        registry.async_update_entity(anchor.entity_id,area_id=area.id,labels={tag,ancestor})
        registry.async_update_entity(light.entity_id,area_id=area.id,labels={tag})
        hass.states.async_set(anchor.entity_id,"on",{"device_class":"occupancy"})
        hass.states.async_set(light.entity_id,"off")
        http=HomeAssistantHTTP(hass,None,None,None,["127.0.0.1"],port,[],SSLProfile.MODERN_V4)
        hass.http=http
        http.app[KEY_HASS]=hass
        setup_cors(http.app,[])
        assert await ws.async_setup(hass,{})
        original_import=builtins.__import__
        protected={"managed_scene_device_authority","managed_scene_device_dispatch","managed_scene_device_setup"}
        def legacy_import(name,globals=None,locals=None,fromlist=(),level=0):
            if (level and name in protected) or (name=="homeassistant.components.automation.const" and
                fromlist and "DATA_COMPONENT" in fromlist):
                raise AssertionError(f"attempted latest-Core import {name} in the old Companion")
            return original_import(name,globals,locals,fromlist,level)
        class NoCapOnLegacy:
            async def read_scope(self,*args):
                raise AssertionError("latest-only cap scope tried on old Core")
            async def list_scopes(self,*args):
                raise AssertionError("latest-only cap discovery tried on old Core")
        # On an installed 2026.9.3 this additionally exercises real old Core.
        # On the pinned newer runtime, actively forbid each private import;
        # this cannot pass by accidentally having its latest symbols installed.
        with patch.object(native,"CORE_VERSION","2026.9.3"),patch.object(loaded,"CORE_VERSION","2026.9.3"),                patch("builtins.__import__",side_effect=legacy_import):
            await native.register(hass,source,afterrun_cap_source=NoCapOnLegacy())
            assert loaded.attest_loaded_cap_sources(hass,admin,(),{}) is None
            runner=web.AppRunner(http.app)
            await runner.setup()
            await web.SockSite(runner,sock).start()
            try:
                async with ClientSession() as session:
                    async with session.ws_connect(url+"/api/websocket") as client:
                        assert (await client.receive_json(timeout=4))["type"]=="auth_required"
                        await client.send_json({"type":"auth","access_token":hass.auth.async_create_access_token(session_token)})
                        assert (await client.receive_json(timeout=4))["type"]=="auth_ok"
                        request_id=0
                        async def send(command,**fields):
                            nonlocal request_id
                            request_id+=1
                            await client.send_json({"id":request_id,"type":DOMAIN+"/"+command,**fields})
                            answer=await client.receive_json(timeout=4)
                            assert answer["id"]==request_id
                            return answer
                        overview=await send("workspace")
                        assert overview["success"] and overview["result"]["zones"][0]["anchor"]==anchor.entity_id
                        zone=await send("workspace",anchor=anchor.entity_id)
                        assert zone["success"] and "afterrun_cap_locations" not in zone["result"]
                        assert not zone["result"].get("managed_scene_device_setup")
                        inspected=await send("inspect",anchor=anchor.entity_id,entity=light.entity_id)
                        assert inspected["success"] and inspected["result"]["value"]=="off"
                        status=await send("managed_scene_device_setup",operation="status")
                        assert status["success"] and status["result"]=={"status":"unavailable"}
                        locations=await send("afterrun_cap_locations",anchor=anchor.entity_id)
                        assert locations["success"] and locations["result"]["locations"]==[]
                        cap=await send("afterrun_cap_comparison",anchor=anchor.entity_id,rule="automation.fixture",
                            helper="input_number.fixture",path="action/0/choose/6/sequence/0")
                        assert not cap["success"] and cap["error"]["code"]=="unavailable"
            finally:
                await runner.cleanup()
                await hass.async_stop()
    print("PASS native older-Core ABI fence: authenticated workspace and inspect work; latest-only routes decline")


if __name__=="__main__":
    asyncio.run(asyncio.wait_for(run(),60))

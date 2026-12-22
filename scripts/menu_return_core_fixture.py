"""Isolated genuine HA auth/frontend for the Ingress menu-return browser test.

App transport is supplied by the existing loopback fixture, not a Supervisor.
The chosen Companion checkout can be older than the App under test.
"""
import asyncio
import json
from pathlib import Path
from secrets import token_urlsafe
import socket
import sys
import tempfile

from aiohttp import web
from homeassistant import config_entries,loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components import auth,frontend,websocket_api
from homeassistant.components.http.auth import async_setup_auth
from homeassistant.components.http.cors import setup_cors
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile


async def run():
    checkout=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[1]
    sys.path.insert(0,str(checkout))
    from custom_components.pilotsuite_single_action import DOMAIN,Decisions,native
    with tempfile.TemporaryDirectory(prefix="ps-menu-core-") as directory, socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[{"type":"homeassistant"}],[])
        admin=await hass.auth.async_create_user("Menu return fixture administrator",group_ids=[GROUP_ID_ADMIN])
        provider=hass.auth.auth_providers[0]
        username,password="isolated-menu-test",token_urlsafe(24)
        await provider.async_add_auth(username,password)
        credential=await provider.async_get_or_create_credentials({"username":username})
        await hass.auth.async_link_user(admin,credential)

        http=HomeAssistantHTTP(hass,None,None,None,["127.0.0.1"],port,[],SSLProfile.MODERN_V4)
        hass.http=http
        http.app[KEY_HASS]=hass
        setup_cors(http.app,[])
        await async_setup_auth(hass,http.app)
        assert await websocket_api.async_setup(hass,{})
        assert await auth.async_setup(hass,{})
        assert await frontend.async_setup(hass,{})
        source=await Decisions.open(hass)
        hass.data[DOMAIN]=source
        await native.register(hass,source,sidebar=True)
        addon="0d79c5e8_pilotsuite"
        # Fixture models Supervisor's panel metadata only. The OAuth screen,
        # token exchange and WebSocket on this origin are native HA.
        frontend.async_register_built_in_panel(hass,"app",sidebar_title="PilotSuite",sidebar_icon="mdi:brain",
            frontend_url_path=addon,config={"addon":addon},require_admin=True)
        labels=lr.async_get(hass)
        root=labels.async_create("Habitus Zone").label_id
        tag=labels.async_create("Menu Fixture Scope").label_id
        area=ar.async_get(hass).async_create("Menu Fixture Scope",labels={tag})
        registry=er.async_get(hass)
        anchor=registry.async_get_or_create("binary_sensor","fixture","native_presence_0",
                                            suggested_object_id="native_presence_0")
        registry.async_update_entity(anchor.entity_id,area_id=area.id,labels={tag,root})
        hass.states.async_set(anchor.entity_id,"on",{"device_class":"occupancy"})
        runner=web.AppRunner(http.app)
        await runner.setup()
        await web.SockSite(runner,sock).start()
        print("PILOTSUITE_PROTOCOL:"+json.dumps({"port":port,"browser":{"username":username,"password":password}}),flush=True)
        try:
            await asyncio.to_thread(sys.stdin.read)
        finally:
            await runner.cleanup()
            await hass.async_stop()


if __name__=="__main__":
    asyncio.run(run())

"""Real pinned Core library HTTP/auth/service test without HA bootstrap.

Run with an *already installed* Python 3.14 Home Assistant Core 2026.12.2
environment. No package installation, component bootstrap/discovery, network
outside loopback, or household credentials or devices. The app uses genuine
HA middleware/view wrapping, registries, policy/ledger and service registry;
only the two light service handlers are inert in-memory fixture controls.
"""
import asyncio
from importlib.metadata import version
from pathlib import Path
import socket
import sys
import tempfile
from types import SimpleNamespace

from aiohttp import ClientSession,web
from homeassistant import loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.auth.models import TOKEN_TYPE_LONG_LIVED_ACCESS_TOKEN
from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.components.http.auth import async_setup_auth
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.config_entries import ConfigEntries
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import CONFIG_SCHEMA,DOMAIN,Decisions
from custom_components.pilotsuite_single_action.http_light_views import BASE,register_native_http_light_views,valid_origin
from custom_components.pilotsuite_single_action.native import NativeBindings,capable,current,workspace_listing


def seed(hass):
    labels=lr.async_get(hass)
    ancestor=labels.async_create("Habitus Zone").label_id
    tag=labels.async_create("Disposable HTTP Lab").label_id
    assert ancestor=="habitus_zone"
    area=ar.async_get(hass).async_create("Disposable HTTP Lab",labels={tag})
    registry=er.async_get(hass)
    zone=registry.async_get_or_create("binary_sensor","disposable","presence",
                                    suggested_object_id="disposable_http_presence")
    light=registry.async_get_or_create("light","disposable","light",
                                     suggested_object_id="disposable_http_light")
    other=registry.async_get_or_create("light","disposable","unassigned",
                                     suggested_object_id="disposable_http_unassigned")
    registry.async_update_entity(zone.entity_id,area_id=area.id,labels={ancestor,tag})
    registry.async_update_entity(light.entity_id,area_id=area.id,labels={tag})
    hass.states.async_set(zone.entity_id,"on",{"device_class":"occupancy"})
    for entry in (light,other):
        hass.states.async_set(entry.entity_id,"off",{"supported_features":0})
    return zone.entity_id,light.entity_id,other.entity_id


async def run():
    assert version("homeassistant")=="2026.12.2"
    with tempfile.TemporaryDirectory(prefix="ps-native-http-core-") as directory, socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
        origin=f"http://127.0.0.1:{port}"
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        dr.async_setup(hass)
        await dr.async_load(hass)
        await ar.async_load(hass)
        await lr.async_load(hass)
        hass.config_entries=ConfigEntries(hass,{})
        await hass.config_entries.async_initialize()
        await er.async_load(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user("Fixture operator",group_ids=[GROUP_ID_ADMIN])
        reader=await hass.auth.async_create_user("Fixture reader",group_ids=[GROUP_ID_READ_ONLY])
        refresh=await hass.auth.async_create_refresh_token(admin,client_id=origin+"/")
        read_refresh=await hass.auth.async_create_refresh_token(reader,client_id=origin+"/")
        long_refresh=await hass.auth.async_create_refresh_token(
            admin,client_name="Fixture long token",token_type=TOKEN_TYPE_LONG_LIVED_ACCESS_TOKEN)
        token=hass.auth.async_create_access_token(refresh)
        read_token=hass.auth.async_create_access_token(read_refresh)
        long_token=hass.auth.async_create_access_token(long_refresh)
        source=await Decisions.open(hass)
        hass.data[DOMAIN]=source
        peer=NativeBindings(hass)
        source.peer=peer
        zone,light,other=seed(hass)
        calls=[]
        async def submit(call):
            target=call.data.get("entity_id")
            assert target==light and call.context.user_id==admin.id
            assert source._guard.locked()
            calls.append((call.service,target,call.context.id))
            hass.states.async_set(target,"on" if call.service=="turn_on" else "off",
                                  {"supported_features":0},context=call.context)
        hass.services.async_register("light","turn_on",submit)
        hass.services.async_register("light","turn_off",submit)
        found=current(hass,zone,light)
        assert found, "synthetic zone member not found under actual native resolver"
        binding=found[0]
        for verb in ("turn_on","turn_off"):
            await hass.async_add_executor_job(source._ledger.change,"grant",
                source._key(admin.id,binding,verb))
            # Deliberately give the reader a ledger row; native HA ACL alone
            # must still refuse it, rather than passing due to the grant.
            await hass.async_add_executor_job(source._ledger.change,"grant",
                source._key(reader.id,binding,verb))

        http=HomeAssistantHTTP(hass,None,None,None,["127.0.0.1"],port,[],SSLProfile.MODERN_V4)
        hass.http=http
        http.app[KEY_HASS]=hass
        await async_setup_auth(hass,http.app)
        assert CONFIG_SCHEMA({DOMAIN:{"native_zones":True,"native_http_origin":origin}})[DOMAIN]["native_http_origin"]==origin
        assert not any(valid_origin(unsafe) for unsafe in (
            "http://ha.invalid","https://ha.invalid/path","https://ha.invalid:99999",
            "https://ha.invalid?","https://user@ha.invalid","https://ha.invalid\\evil"))
        assert not tuple(http.app.router.routes()),"default fixture has no enrolled routes"
        register_native_http_light_views(hass,source,peer,origin=origin,registry=er.async_get(hass),
            workspace_listing=workspace_listing,current=current,capable=capable,
            policy_read=POLICY_READ,policy_control=POLICY_CONTROL)
        runner=web.AppRunner(http.app)
        await runner.setup()
        site=web.SockSite(runner,sock)
        await site.start()
        try:
            async with ClientSession() as session:
                async with session.get(origin+BASE+"/openapi.json") as response:
                    spec=await response.json()
                    assert response.status==200 and response.headers["Cache-Control"]=="no-store"
                    assert spec["servers"]==[{"url":"/"}]
                    assert set(spec["paths"])=={BASE+"/"+op for op in ("inspect","preview","confirm")}
                    assert spec["security"]==[{"nativeSession":[]}]
                async def post(operation,data,bearer=token,origin_header=origin):
                    headers={"Origin":origin_header,"Sec-Fetch-Site":"same-origin"}
                    if bearer:
                        headers["Authorization"]="Bearer "+bearer
                    async with session.post(origin+BASE+"/"+operation,json=data,headers=headers) as response:
                        return response.status,(await response.json() if response.content_type=="application/json" else await response.text())

                entity={"zone":zone,"entity":light}
                assert (await post("inspect",entity,bearer=None))[0]==401
                assert (await post("inspect",entity,bearer="invalid"))[0]==401
                assert (await post("inspect",entity,bearer=read_token))[0]==403
                assert (await post("inspect",entity,bearer=long_token))[0]==403
                assert (await post("inspect",entity,origin_header="https://outside.invalid"))[0]==403
                assert (await post("inspect",{"zone":zone,"entity":other}))[0]==403
                assert not calls,"requests without exact authority must not change anything"

                async def preview(expected):
                    status,shown=await post("inspect",entity)
                    assert status==200 and shown["action"]==expected,shown
                    status,row=await post("preview",{k:shown[k] for k in
                        ("zone","entity","action","revision","reported")})
                    assert status==200 and row["status"]=="preview",row
                    return {**entity,"receipt":row["receipt"],"confirmed":True}

                for expected,desired in (("turn_on","on"),("turn_off","off")):
                    command=await preview(expected)
                    status,result=await post("confirm",command)
                    assert status==202 and result["status"]=="submitted",result
                    await hass.async_block_till_done()
                    assert hass.states.get(light).state==desired
                    assert hass.states.get(light).context.id==calls[-1][2]==result["context"]
                    assert calls[-1][:2]==(expected,light)
                    assert (await post("confirm",command))[0]==403
                assert len(calls)==2 and hass.states.get(other).state=="off"

                proof=await preview("turn_on")
                # Same user and native ACL, but live admin grant changed.
                await hass.async_add_executor_job(source._ledger.change,"revoke",
                                                   source._key(admin.id,binding,"turn_on"))
                assert (await post("confirm",proof))[0]==403
                assert len(calls)==2 and hass.states.get(light).state=="off"
                await hass.async_add_executor_job(source._ledger.change,"grant",
                                                   source._key(admin.id,binding,"turn_on"))
                proof=await preview("turn_on")
                hass.auth.async_remove_refresh_token(refresh)
                assert (await post("confirm",proof))[0]==401
                assert len(calls)==2 and hass.states.get(other).state=="off"
            print("PASS genuine Core HTTP auth, registry, policy/fence and native services; exact inert light on/off with readback, replay and revoked bearer/grant denied")
        finally:
            await runner.cleanup()
            await source._finish(None)
            await hass.async_block_till_done()
            await hass.async_stop()


if __name__=="__main__":
    async def bounded():
        async with asyncio.timeout(25):
            await run()
    asyncio.run(bounded())

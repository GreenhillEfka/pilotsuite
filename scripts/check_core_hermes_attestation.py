"""Actual pinned Core human WS sessions; synthetic distinct machine admission.

The product registration is absent. Only this disposable fixture overrides
the gate and supplies a designated fake App identity. It exercises real HA
refresh-token revocation and connection shutdown, not the Supervisor proxy or
a real Hermes provider.
"""
import asyncio
from contextlib import asynccontextmanager
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile
from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_USER
from homeassistant.components.network import network
from homeassistant.const import EVENT_CALL_SERVICE
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters
from pilotsuite.hermes_attestation_client import HermesAuthorityClient

REV='b'*64

@asynccontextmanager
async def connect(client,hass,user,origin):
    refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+"/")
    async with client.ws_connect(origin+"/api/websocket") as ws:
        assert (await ws.receive_json(timeout=10))["type"]=="auth_required"
        await ws.send_json({"type":"auth","access_token":hass.auth.async_create_access_token(refresh)})
        assert (await ws.receive_json(timeout=10))["type"]=="auth_ok"
        seq=0
        async def send(kind,payload):
            nonlocal seq
            seq+=1
            await ws.send_json({"id":seq,"type":kind,**payload})
            answer=await ws.receive_json(timeout=10)
            assert answer.get("id")==seq
            return answer.get("result") if answer.get("success") is True else None
        yield send,refresh

async def run():
    runtime=version("homeassistant");assert runtime in ("2026.12.2","2026.12.3")
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix="ps-hermes-attest-core-") as directory:
        shutil.copytree(ROOT/"custom_components"/DOMAIN,Path(directory)/"custom_components"/DOMAIN,
            ignore=shutil.ignore_patterns("__pycache__","*.pyc"))
        with socket.socket() as sock:sock.bind(("127.0.0.1",0));port=sock.getsockname()[1]
        origin=f"http://127.0.0.1:{port}"
        hass=await boot(directory,yaml_owned=True,port=port)
        try:
            from custom_components.pilotsuite_single_action import native_hermes_attestation as native
            source=hass.data[DOMAIN]
            # First human created by Core owns the instance; demoting an owner
            # by changing groups would not revoke admin. Use an ordinary admin.
            owner=await hass.auth.async_create_user("Fixture independent owner",group_ids=[GROUP_ID_ADMIN])
            human=await hass.auth.async_create_user("Fixture human admin",group_ids=[GROUP_ID_ADMIN])
            assert owner.is_owner and not human.is_owner
            other=await hass.auth.async_create_user("Fixture different admin",group_ids=[GROUP_ID_ADMIN])
            ordinary=await hass.auth.async_create_user("Fixture reader",group_ids=[GROUP_ID_USER])
            machine=await hass.auth.async_create_user("Fixture synthetic machine admission",group_ids=[GROUP_ID_ADMIN])
            async def machine_admission(connection):
                actual=await source._principal(connection)
                return native.AppIdentity(native.APP_SLUG,"c"*64) if actual and actual.id==machine.id else None
            assert not native.ATTESTATION_READY
            assert native.register_attestation_routes(hass,source,verify_app=machine_admission) is None
            calls=[];remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
            async with ClientSession() as client:
                async with connect(client,hass,machine,origin) as (machine_send,_):
                    assert await machine_send(DOMAIN+"/hermes_attest_open",{"actor":human.id,"revision":REV}) is None
                    native.ATTESTATION_READY=True
                    manager=native.register_attestation_routes(hass,source,verify_app=machine_admission)
                    assert manager is not None
                    bridge=HermesAuthorityClient(send=machine_send)
                    wanted=await bridge.open(actor=human.id,revision=REV);assert wanted
                    confirm={"challenge":wanted["challenge"],"revision":REV,"confirmed":True}
                    async with connect(client,hass,ordinary,origin) as (reader,_):
                        assert await reader(DOMAIN+"/hermes_attest_confirm",confirm) is None
                    async with connect(client,hass,human,origin) as (send,refresh):
                        assert await send(DOMAIN+"/hermes_attest_open",{"actor":human.id,"revision":REV}) is None
                        assert await send(DOMAIN+"/hermes_attest_confirm",confirm|{"confirmed":False}) is None
                        assert await send(DOMAIN+"/hermes_attest_confirm",confirm|{"revision":"d"*64}) is None
                        receipt=await send(DOMAIN+"/hermes_attest_confirm",confirm);assert receipt
                        assert refresh.id not in repr(receipt)
                        assert await send(DOMAIN+"/hermes_attest_confirm",confirm) is None
                        lease=await bridge.claim(receipt["token"]);assert lease
                        assert refresh.id not in repr(lease)
                        assert await bridge.current(human.id,REV)==lease
                        async with connect(client,hass,other,origin) as (foreign,_):
                            assert await foreign(DOMAIN+"/hermes_attest_verify",{"challenge":wanted["challenge"],
                                "revision":REV,"token":receipt["token"],"operation":"claim"}) is None
                        hass.auth.async_remove_refresh_token(refresh)
                        await hass.async_block_till_done()
                        assert await bridge.current(human.id,REV) is None
                    await bridge.close()
                    # Same actor's new real browser session requires a fresh
                    # explicit challenge; old receipt cannot follow it.
                    async with connect(client,hass,human,origin) as (send,_):
                        assert await send(DOMAIN+"/hermes_attest_confirm",confirm) is None
                        second=HermesAuthorityClient(send=machine_send)
                        new=await second.open(actor=human.id,revision=REV);assert new
                        receipt=await send(DOMAIN+"/hermes_attest_confirm",{"challenge":new["challenge"],
                            "revision":REV,"confirmed":True});assert receipt
                        assert await second.claim(receipt["token"])
                    await hass.async_block_till_done()
                    assert await second.current(human.id,REV) is None
                    await second.close()
                    assert not manager.rows
                    from check_core_hermes_manual_chain import prove_manual_chain
                    await prove_manual_chain(hass=hass,domain=DOMAIN,manager=manager,client=client,connect=connect,
                        machine_send=machine_send,human=human,other=other,ordinary=ordinary,origin=origin,directory=directory)
                    native.ATTESTATION_READY=False
            remove();assert calls==[],calls
        finally:await hass.async_stop()
    print(f"PASS actual Core {runtime} human refresh-session WS proof, replay/wrong actor/role, revoke and disconnect; simulated unique machine only, zero commands")

if __name__=="__main__":asyncio.run(asyncio.wait_for(run(),120))

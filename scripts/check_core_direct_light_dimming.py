"""Real pinned Core native inspect/parameter/confirm for one inert dimmable light.

No external device, real household or gate override; all writes are to the
disposable fixture. Opening/inspecting never calls the inert service.
"""
import asyncio
from contextlib import AsyncExitStack
from importlib.metadata import version
from pathlib import Path
import socket
import sys
import tempfile

from aiohttp import ClientSession, web
from homeassistant import config_entries, loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components import websocket_api as ws
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.components.http.cors import setup_cors
from homeassistant.core import HomeAssistant
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import DOMAIN, Decisions, native
from test_installed_core_native_http_light import seed


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    assert Path(native.__file__).resolve().parent == Path(__file__).resolve().parents[1]/'custom_components'/DOMAIN
    with tempfile.TemporaryDirectory(prefix='ps-direct-dim-route-') as directory, socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]; url=f'http://127.0.0.1:{port}'
        hass=HomeAssistant(directory); loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user('Fixture dim admin',group_ids=[GROUP_ID_ADMIN])
        reader=await hass.auth.async_create_user('Fixture dim reader',group_ids=[GROUP_ID_READ_ONLY])
        token=await hass.auth.async_create_refresh_token(admin,client_id=url+'/')
        read_token=await hass.auth.async_create_refresh_token(reader,client_id=url+'/')
        source=await Decisions.open(hass); hass.data[DOMAIN]=source
        zone,leaf,foreign=seed(hass)
        attrs={'supported_color_modes':['brightness'],'brightness':128,'color_mode':'brightness'}
        hass.states.async_set(leaf,'on',attrs)
        calls=[]
        async def submit(call):
            assert call.service=='turn_on' and call.data.get('entity_id')==leaf
            assert call.context.user_id==admin.id and call.data.get('brightness')==153
            calls.append(dict(call.data))
            hass.states.async_set(leaf,'on',{**attrs,'brightness':153},context=call.context)
        hass.services.async_register('light','turn_on',submit)
        http=HomeAssistantHTTP(hass,None,None,None,['127.0.0.1'],port,[],SSLProfile.MODERN_V4)
        hass.http=http; http.app[KEY_HASS]=hass; setup_cors(http.app,[])
        assert await ws.async_setup(hass,{})
        runner=web.AppRunner(http.app)
        try:
            await native.register(hass,source)
            binding,_=native.current(hass,zone,leaf)
            async def grant(op,actor=admin):
                async with source._guard:
                    await hass.async_add_executor_job(source._ledger.change,op,source._key(actor.id,binding,'set_brightness'))
            await runner.setup(); await web.SockSite(runner,sock).start()
            async with ClientSession() as session:
                async def connect(refresh):
                    client=await session.ws_connect(url+'/api/websocket')
                    assert (await client.receive_json(timeout=4))['type']=='auth_required'
                    await client.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await client.receive_json(timeout=4))['type']=='auth_ok'
                    return client
                async with AsyncExitStack() as stack:
                    client=await connect(token); stack.push_async_callback(client.close)
                    other=await connect(token); stack.push_async_callback(other.close)
                    denied=await connect(read_token); stack.push_async_callback(denied.close)
                    request=0
                    async def send(command,target=client,**fields):
                        nonlocal request
                        request+=1; await target.send_json({'id':request,'type':DOMAIN+'/'+command,**fields})
                        answer=await target.receive_json(timeout=4); assert answer['id']==request
                        return answer
                    async def inspect(target=client):
                        return await send('inspect',target=target,anchor=zone,entity=leaf)
                    async def prepare(target=client,entity=leaf,amount=60):
                        state=hass.states.get(entity)
                        return await send('parameter',target=target,anchor=zone,entity=entity,
                                          revision=binding.revision,reported=state.last_updated.isoformat(),
                                          action='set_brightness',amount=amount,undo=False)
                    def no_parameter(answer):
                        assert not answer['success'] or 'parameter' not in answer['result'], answer
                    no_parameter(await inspect())
                    assert not (await prepare())['success'] and not calls
                    await grant('grant')
                    await grant('grant',reader)
                    no_parameter(await inspect(denied))
                    assert not (await prepare(denied))['success']
                    assert not (await prepare(entity=foreign))['success']
                    hass.states.async_set(leaf,'off',{'supported_color_modes':['brightness']})
                    no_parameter(await inspect())
                    assert not (await prepare())['success']
                    hass.states.async_set(leaf,'on',{**attrs,'entity_id':[foreign]})
                    no_parameter(await inspect())
                    assert not (await prepare())['success']
                    hass.states.async_set(leaf,'on',attrs)
                    inspected=(await inspect())['result']
                    assert inspected['parameter']=='set_brightness' and inspected['brightness']==128
                    assert inspected['bounds']==[1,100,1]
                    proof=(await prepare())['result']['proof']
                    assert not calls
                    assert not (await send('confirm',target=other,proof=proof))['success'] and not calls
                    # A foreign-socket attempt never consumes the original proof.
                    answer=await send('confirm',proof=proof);assert answer['success'],answer
                    await hass.async_block_till_done()
                    assert len(calls)==1 and hass.states.get(leaf).attributes['brightness']==153
                    assert not (await send('confirm',proof=proof))['success']
                    proof=(await prepare(amount=55))['result']['proof']
                    await grant('revoke')
                    assert not (await send('confirm',proof=proof))['success']
                    no_parameter(await inspect())
                    assert len(calls)==1 and hass.states.get(foreign).state=='off'
        finally:
            await runner.cleanup(); await source._finish(None)
            await hass.async_block_till_done(); await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} exact direct dim60%=153; no writes on inspect/prepare, off/group/unassigned/ACL/no grant/revoke/foreign socket/replay denied')


if __name__=='__main__':
    asyncio.run(asyncio.wait_for(run(),60))

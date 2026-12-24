"""Real pinned Core single-setpoint +/- using one scoped observed request.

The climate service is an inert disposable fixture, never a household device.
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
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile
from homeassistant.util.unit_system import METRIC_SYSTEM, US_CUSTOMARY_SYSTEM

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import DOMAIN, Decisions, native
from test_installed_core_native_http_light import seed


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    assert Path(native.__file__).resolve().parent == Path(__file__).resolve().parents[1]/'custom_components'/DOMAIN
    with tempfile.TemporaryDirectory(prefix='ps-direct-climate-route-') as directory, socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]; url=f'http://127.0.0.1:{port}'
        hass=HomeAssistant(directory); loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user('Fixture climate admin',group_ids=[GROUP_ID_ADMIN])
        reader=await hass.auth.async_create_user('Fixture climate reader',group_ids=[GROUP_ID_READ_ONLY])
        token=await hass.auth.async_create_refresh_token(admin,client_id=url+'/')
        read_token=await hass.auth.async_create_refresh_token(reader,client_id=url+'/')
        source=await Decisions.open(hass); hass.data[DOMAIN]=source
        zone,_,_=seed(hass)
        registry=er.async_get(hass); anchor=registry.async_get(zone)
        tag=anchor.labels-{'habitus_zone'}
        leaf=registry.async_get_or_create('climate','disposable','thermostat',suggested_object_id='disposable_climate').entity_id
        registry.async_update_entity(leaf,area_id=anchor.area_id,labels=tag)
        foreign=registry.async_get_or_create('climate','disposable','foreign',suggested_object_id='disposable_foreign_climate').entity_id
        hass.config.units=METRIC_SYSTEM
        attrs={'supported_features':385,'min_temp':5,'max_temp':30,'temperature':26,'current_temperature':25.9}
        hass.states.async_set(leaf,'heat',attrs)
        hass.states.async_set(foreign,'heat',attrs)
        calls=[]
        async def submit(call):
            assert call.service=='set_temperature' and call.data.get('entity_id')==leaf
            assert call.context.user_id==admin.id
            calls.append(call.data['temperature'])
            state=hass.states.get(leaf)
            hass.states.async_set(leaf,state.state,{**state.attributes,'temperature':call.data['temperature']},context=call.context)
        hass.services.async_register('climate','set_temperature',submit)
        http=HomeAssistantHTTP(hass,None,None,None,['127.0.0.1'],port,[],SSLProfile.MODERN_V4)
        hass.http=http; http.app[KEY_HASS]=hass; setup_cors(http.app,[])
        assert await ws.async_setup(hass,{})
        runner=web.AppRunner(http.app)
        try:
            await native.register(hass,source)
            binding,_=native.current(hass,zone,leaf,_stock_climate=True)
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
                    denied=await connect(read_token); stack.push_async_callback(denied.close)
                    request=0
                    async def send(target=client,entity=leaf,**fields):
                        nonlocal request
                        request+=1; await target.send_json({'id':request,'type':DOMAIN+'/temperature',
                             'anchor':zone,'entity':entity,'revision':binding.revision,**fields})
                        answer=await target.receive_json(timeout=4); assert answer['id']==request
                        return answer
                    async def read():
                        answer=await send(); assert answer['success'],answer
                        return answer['result']
                    result=await read()
                    assert result['value']==26 and result['step']==.5 and result['unit']=='°C' and result['mode']=='heat'
                    assert not calls and not (await send(target=denied))['success']
                    assert not (await send(entity=foreign))['success']
                    assert not (await send(observed=result['observed'],temperature=27,step_direction=1))['success']
                    assert not (await send(step_direction=1))['success']
                    # Ambient variation does not change the target evidence.
                    hass.states.async_set(leaf,'heat',{**attrs,'current_temperature':26.1})
                    assert (await read())['observed']==result['observed']
                    answer=await send(observed=result['observed'],temperature=26.5,step_direction=1)
                    assert answer['success'],answer
                    await hass.async_block_till_done()
                    assert calls==[26.5]
                    assert not (await send(observed=result['observed'],temperature=26.5,step_direction=1))['success']
                    second=await read()
                    hass.states.async_set(leaf,'heat',{**attrs,'temperature':26.5,'target_temp_step':1})
                    assert not (await send(observed=second['observed'],temperature=26,step_direction=-1))['success']
                    exact=await read();assert exact['step']==1
                    # A different effective unit invalidates an otherwise identical target.
                    hass.config.units=US_CUSTOMARY_SYSTEM
                    assert not (await send(observed=exact['observed'],temperature=25.5,step_direction=-1))['success']
                    hass.states.async_set(leaf,'heat',{**attrs,'temperature':26.5})
                    fahrenheit=await read();assert fahrenheit['step']==1 and fahrenheit['unit']=='°F'
                    hass.config.units=METRIC_SYSTEM
                    hass.states.async_set(leaf,'heat',{**attrs,'temperature':26.5,'supported_features':387,
                         'target_temp_low':20,'target_temp_high':29})
                    assert not (await send())['success']
                    binding,_=native.current(hass,zone,leaf,_stock_climate=True)
                    ranged=await read();assert 'step' not in ranged
                    assert not (await send(observed=ranged['observed'],temperature=26,step_direction=-1))['success']
                    hass.states.async_set(leaf,'heat',{**attrs,'temperature':5})
                    binding,_=native.current(hass,zone,leaf,_stock_climate=True)
                    lower=await read()
                    assert not (await send(observed=lower['observed'],temperature=5,step_direction=-1))['success']
                    hass.states.async_set(leaf,'heat',{**attrs,'temperature':26.5})
                    fresh=await read()
                    answer=await send(observed=fresh['observed'],temperature=26,step_direction=-1)
                    assert answer['success'],answer
                    await hass.async_block_till_done()
                    assert calls==[26.5,26] and hass.states.get(foreign).attributes['temperature']==26
        finally:
            await runner.cleanup(); await source._finish(None)
            await hass.async_block_till_done(); await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} step fallback °C/°F, exact +/− one scoped write, stale step/unit, range/bounds/ACL/foreign denied')


if __name__=='__main__':
    asyncio.run(asyncio.wait_for(run(),60))

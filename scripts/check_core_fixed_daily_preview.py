"""Disposable Core only: actual loaded daily time configuration and native scoped topology."""
import asyncio
from datetime import datetime, timedelta, timezone
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile

from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY
from homeassistant.components.network import network
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from test_native_workspace_install_core import DOMAIN, ROOT, assert_disposable_modules, boot, enroll, no_adapters


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-fixed-daily-') as tmp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(tmp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        at=(datetime.now(timezone.utc)+timedelta(hours=3)).strftime('%H:%M:%S')
        def doc(key,triggers,**extra):
            return {'id':key,'alias':key,'triggers':triggers,'actions':[{'stop':'inert fixture'}],**extra}
        trigger={'trigger':'time','at':at}
        config=[doc('daily_exact',[trigger]),doc('daily_disabled',[trigger],initial_state=False),
                doc('daily_multiple',[trigger,{'trigger':'time','at':'00:12:34'}]),doc('daily_foreign',[trigger])]
        hass=await boot(tmp,port=port,fixture_automations=config)
        try:
            from custom_components.pilotsuite_single_action.parameters import native_component
            await enroll(hass,'native_workspace')
            admin=await hass.auth.async_create_user('Fixture daily administrator',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Fixture daily reader',group_ids=[GROUP_ID_READ_ONLY])
            labels=lr.async_get(hass);registry=er.async_get(hass)
            general=labels.async_create('Habitus Zone').label_id
            tag=labels.async_create('Fixture daily zone').label_id
            area=ar.async_get(hass).async_create('Fixture daily zone',labels={tag})
            zone=registry.async_get_or_create('binary_sensor','fixture_inert','daily_zone')
            registry.async_update_entity(zone.entity_id,area_id=area.id,labels={general,tag})
            anchor=zone.entity_id;hass.states.async_set(anchor,'on',{'device_class':'occupancy'})
            exact=registry.async_get_entity_id('automation','automation','daily_exact')
            for key in ('daily_exact','daily_disabled','daily_multiple'):
                entity=registry.async_get_entity_id('automation','automation',key)
                assert entity is not None,(key,list(registry.entities),hass.states.async_entity_ids('automation'))
                registry.async_update_entity(entity,labels={tag},area_id=area.id)
            assert native_component(hass,'automation').get_entity(exact).raw_config['triggers'][0]['at']==at
            calls=[];remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
            async with ClientSession() as session:
                async def login(user):
                    refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/')
                    ws=await session.ws_connect(origin+'/api/websocket')
                    assert (await ws.receive_json())['type']=='auth_required'
                    await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await ws.receive_json())['type']=='auth_ok';return ws
                async def read(ws,ident):
                    await ws.send_json({'id':ident,'type':DOMAIN+'/brain_topology','anchor':anchor})
                    result=await ws.receive_json(timeout=8);assert result['id']==ident
                    return result
                ws=await login(admin);limited=await login(reader)
                try:
                    result=await read(ws,1);assert result.get('success'),result
                    assert_disposable_modules(Path(tmp)/'custom_components'/DOMAIN,'','.native','.brain_topology')
                    rows={row['entity']:row for row in result['result']['rules']}
                    assert len(rows)==3 and set(row['entity'] for row in rows.values() if 'configured_next_time' in row)=={exact},rows
                    preview=rows[exact]['configured_next_time']
                    assert preview['zone']=='UTC' and datetime.fromisoformat(preview['at']).strftime('%H:%M:%S')==at,preview
                    assert datetime.fromisoformat(preview['at'])>datetime.now(timezone.utc)
                    assert preview['state_updated_at']==hass.states.get(exact).last_updated.isoformat()
                    assert not (await read(limited,1))['success']
                    registry.async_update_entity(exact,labels=set())
                    result=await read(ws,2);assert result.get('success') and all(row['entity']!=exact for row in result['result']['rules'])
                    assert not calls,calls
                finally:await ws.close();await limited.close();remove()
        finally:await hass.async_stop()
    print('PASS genuine Core '+version('homeassistant')+' loaded single daily literal, disabled/multiple/foreign/reader/withdrawn absent; no services')


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),75))

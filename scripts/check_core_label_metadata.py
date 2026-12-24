"""Disposable actual native label metadata WS; no household or device actions."""
import argparse
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile
from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY
from homeassistant.components.network import network
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr
from test_native_workspace_install_core import ROOT, DOMAIN, boot, enroll, assert_disposable_modules, no_adapters


async def run(expected_core):
    assert version('homeassistant') == expected_core
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-label-metadata-') as directory:
        component=Path(directory)/'custom_components'/DOMAIN
        shutil.copytree(ROOT/'custom_components'/DOMAIN,component,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=await boot(directory,port=port)
        try:
            await enroll(hass,'native_workspace')
            assert_disposable_modules(component,'','.native','.native_zone_label_edit')
            labels=lr.async_get(hass);original=labels.async_create('Fixture ordinary label',description='Before',icon='mdi:home',color='#001122')
            duplicate=labels.async_create('Other Label')
            area=ar.async_get(hass).async_create('Fixture area',labels={original.label_id})
            device=dr.async_get(hass).async_get_or_create(config_entry_id=next(iter(hass.config_entries.async_entries(DOMAIN))).entry_id,identifiers={('fixture','device')})
            device=dr.async_get(hass).async_update_device(device.id,labels={original.label_id})
            registry=er.async_get(hass);entity=registry.async_get_or_create('sensor','fixture','metadata',device_id=device.id)
            entity=registry.async_update_entity(entity.entity_id,labels={original.label_id})
            admin=await hass.auth.async_create_user('Fixture administrator',group_ids=[GROUP_ID_ADMIN])
            other=await hass.auth.async_create_user('Fixture other administrator',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Fixture reader',group_ids=[GROUP_ID_READ_ONLY])
            origin=f'http://127.0.0.1:{port}';events=[];services=[]
            hass.bus.async_listen(lr.EVENT_LABEL_REGISTRY_UPDATED,lambda event:events.append(dict(event.data)))
            hass.bus.async_listen('call_service',lambda event:services.append(event.data))
            def members():return (ar.async_get(hass).async_get_area(area.id).labels,dr.async_get(hass).async_get(device.id).labels,registry.async_get(entity.entity_id).labels)
            before_members=members()
            async with ClientSession() as session:
                async def login(user):
                    refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/');token=hass.auth.async_create_access_token(refresh)
                    ws=await session.ws_connect(origin+'/api/websocket');assert (await ws.receive_json())['type']=='auth_required';await ws.send_json({'type':'auth','access_token':token});assert (await ws.receive_json())['type']=='auth_ok';return ws
                seq=0
                async def command(ws,action,success=True,label_id=original.label_id,**kw):
                    nonlocal seq
                    seq+=1;await ws.send_json({'id':seq,'type':DOMAIN+'/label_metadata','label_id':label_id,'action':action,**kw});result=await ws.receive_json();assert result.get('id')==seq and result['success'] is success,(action,result);return result.get('result')
                first,second,foreign,read=await login(admin),await login(admin),await login(other),await login(reader)
                try:
                    inspect=await command(first,'inspect');assert inspect['metadata_protocol']==1 and inspect['name']==original.name and inspect['created_at'].endswith('+00:00') and len(inspect['created_at'].split('.')[1].split('+')[0])==6
                    change={'description':'Updated fixture','icon':'mdi:lightbulb','color':'#AABBCC'}
                    plan=await command(first,'preview',revision=inspect['revision'],changes=change)
                    assert plan['changes']==change
                    args=dict(revision=inspect['revision'],changes=change,preview=plan['preview'])
                    await command(read,'inspect',False)
                    await command(second,'save',False,**args);await command(foreign,'save',False,**args)
                    await command(first,'preview',False,revision=inspect['revision'],changes={'name':'otherlabel'})
                    await command(first,'preview',False,revision=inspect['revision'],changes={'description':'x'*513})
                    await command(first,'preview',False,revision=inspect['revision'],changes={'color':'invalid'})
                    assert labels.async_get_label(original.label_id) is original and members()==before_members and events==[]
                    saved=await command(first,'save',**args);await hass.async_block_till_done()
                    assert saved['label_id']==original.label_id and saved['name']==original.name and saved['created_at']==inspect['created_at'] and all(saved[key]==value for key,value in change.items())
                    assert saved['revision']!=inspect['revision'] and members()==before_members and events==[{'action':'update','label_id':original.label_id}]
                    await command(first,'save',False,**args)
                    # Changed untouched field invalidates full-row revision; consume stale proof.
                    plan=await command(first,'preview',revision=saved['revision'],changes={'description':'Later'})
                    labels.async_update(original.label_id,icon='mdi:door');await hass.async_block_till_done();count=len(events);changed=labels.async_get_label(original.label_id)
                    await command(first,'save',False,revision=saved['revision'],changes={'description':'Later'},preview=plan['preview'])
                    assert labels.async_get_label(original.label_id) is changed and len(events)==count
                    # Role revoke/regrant on the same connection cannot resurrect a proof.
                    current=await command(foreign,'inspect');plan=await command(foreign,'preview',revision=current['revision'],changes={'description':'Role stale'})
                    await hass.auth.async_update_user(other,group_ids=[GROUP_ID_READ_ONLY]);await command(foreign,'save',False,revision=current['revision'],changes={'description':'Role stale'},preview=plan['preview'])
                    await hass.auth.async_update_user(other,group_ids=[GROUP_ID_ADMIN]);await command(foreign,'save',False,revision=current['revision'],changes={'description':'Role stale'},preview=plan['preview'])
                    assert labels.async_get_label(original.label_id) is changed and len(events)==count and members()==before_members
                    # Genuine Core's normalization collision is rejected before mutation.
                    try:labels.async_update(original.label_id,name=' oThEr  LaBeL ')
                    except ValueError:pass
                    else:raise AssertionError('duplicate label name accepted')
                    assert labels.async_get_label(original.label_id) is changed and labels.async_get_label(duplicate.label_id) is duplicate
                    # Deliberate fixture-only delete/recreate of a separate unused label,
                    # same generated ID/name but distinct actual registry row/created_at.
                    unused=labels.async_create('Fixture recreate');cur=await command(first,'inspect',label_id=unused.label_id)
                    plan=await command(first,'preview',label_id=unused.label_id,revision=cur['revision'],changes={'description':'Old identity'})
                    labels.async_delete(unused.label_id);new=labels.async_create(unused.name);assert new.label_id==unused.label_id and new.created_at!=unused.created_at
                    await hass.async_block_till_done();count=len(events)
                    await command(first,'save',False,label_id=unused.label_id,revision=cur['revision'],changes={'description':'Old identity'},preview=plan['preview'])
                    assert labels.async_get_label(new.label_id) is new and len(events)==count and not services
                finally:
                    for ws in (first,second,foreign,read):await ws.close()
            print(f'Core {expected_core}: actual admin metadata route, exact identity/memberships, stale/recreated/session/role/nonadmin/invalid denied, one intended registry write, no service',flush=True)
        finally:await hass.async_stop()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--expected-core',required=True);asyncio.run(run(parser.parse_args().expected_core))

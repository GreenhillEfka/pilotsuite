"""Actual native media websocket with inert services, never real Sonos/network."""
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile

from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.components.media_player import MediaPlayerEntityFeature
from homeassistant.components.network import network
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters,enroll


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-sonos-scope-') as tmp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(tmp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        hass=await boot(tmp,port=port)
        try:
            await enroll(hass,'native_workspace')
            actor=await hass.auth.async_create_user('Synthetic admin',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Synthetic reader',group_ids=[GROUP_ID_READ_ONLY])
            labels=lr.async_get(hass);registry=er.async_get(hass);areas=ar.async_get(hass)
            marker=labels.async_create('Habitus Zone').label_id
            def zone(name):
                tag=labels.async_create(name).label_id;area=areas.async_create(name,labels={tag})
                anchor=registry.async_get_or_create('binary_sensor','fixture',name,suggested_object_id=name).entity_id
                registry.async_update_entity(anchor,area_id=area.id,labels={tag,marker})
                hass.states.async_set(anchor,'on',{'device_class':'occupancy'})
                return anchor,tag,area.id
            a,tag_a,area_a=zone('Fixture A')
            b,tag_b,area_b=zone('Fixture B')
            def player(name,area,marks,platform='sonos'):
                entity=registry.async_get_or_create('media_player',platform,name,suggested_object_id=name).entity_id
                registry.async_update_entity(entity,area_id=area,labels=set(marks))
                return entity
            target=player('exclusive',area_a,[tag_a])
            foreign=player('outside',area_b,[tag_b])
            shared=player('portable',area_a,[tag_a,tag_b])
            tv=player('television',area_a,[tag_a],'androidtv')
            mask=int(MediaPlayerEntityFeature.PLAY|MediaPlayerEntityFeature.PAUSE|MediaPlayerEntityFeature.SELECT_SOURCE|
                MediaPlayerEntityFeature.VOLUME_SET)
            def set_state(entity,group=None,*,include=True,source='Radio'):
                attrs={'supported_features':mask,'source':source,'source_list':['Radio','Streaming'],'volume_level':.2}
                if include:attrs['group_members']=group
                hass.states.async_set(entity,'playing',attrs)
                return hass.states.get(entity).last_updated.isoformat()
            original=set_state(target,[target]);set_state(foreign,[foreign]);set_state(shared,[shared]);set_state(tv,include=False)
            recorded=[]
            async def inert(call):recorded.append((call.service,dict(call.data),call.context.user_id))
            for service in ('media_play','media_pause','select_source','volume_set'):
                hass.services.async_register('media_player',service,inert)
            async with ClientSession() as session:
                async def login(user):
                    refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/')
                    connection=await session.ws_connect(origin+'/api/websocket')
                    assert (await connection.receive_json())['type']=='auth_required'
                    await connection.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await connection.receive_json())['type']=='auth_ok'
                    return connection
                seq=0
                async with await login(actor) as ws:
                    async def request(route,**fields):
                        nonlocal seq
                        seq+=1;await ws.send_json({'id':seq,'type':DOMAIN+'/'+route,**fields})
                        result=await ws.receive_json(timeout=8);assert result['id']==seq
                        return result
                    async def cmd(entity,anchor,kind,rev,**fields):
                        return await request('zone_media_command',anchor=anchor,entity=entity,kind=kind,revision=rev,**fields)
                    async def caps():
                        result=await request('workspace',anchor=a,include_device_scope=True)
                        assert result['success'],result
                        return result['result']['device_scope']['media_capabilities'][target]
                    for anchor in (a,b):
                        denied=await cmd(shared,anchor,'volume',hass.states.get(shared).last_updated.isoformat(),value=.4)
                        assert not denied['success'],denied
                    before=await caps();assert before['source'] and before['volume']
                    grouped=set_state(target,[foreign,target]);set_state(foreign,[foreign,target])
                    assert not (await cmd(target,a,'source',original,source='Streaming'))['success']
                    # Even a new timestamp (e.g. a retained source draft after
                    # regrouping) must not send a group-wide command.
                    denied=await cmd(target,a,'source',grouped,source='Streaming')
                    assert not denied['success'],(denied,recorded)
                    assert not (await cmd(target,a,'play',grouped))['success']
                    assert not (await cmd(target,a,'pause',grouped))['success']
                    assert not recorded
                    now=await caps()
                    assert now['volume'] and not any(now.get(kind) for kind in ('source','play','pause'))
                    assert (await cmd(target,a,'volume',grouped,value=.25))['success']
                    assert recorded==[('volume_set',{'entity_id':target,'volume_level':.25},actor.id)]
                    singleton=set_state(target,[target])
                    assert not (await cmd(target,a,'source',singleton,source='Streaming'))['success']  # reverse conflict
                    set_state(foreign,[foreign])
                    for members in (None,[],[foreign],[target,target]):
                        stamp=set_state(target,members)
                        assert not (await cmd(target,a,'pause',stamp))['success']
                    stamp=set_state(target,[target])
                    assert (await cmd(target,a,'source',stamp,source='Streaming'))['success']
                    assert (await cmd(tv,a,'source',hass.states.get(tv).last_updated.isoformat(),source='Streaming'))['success']
                    assert recorded==[('volume_set',{'entity_id':target,'volume_level':.25},actor.id),
                        ('select_source',{'entity_id':target,'source':'Streaming'},actor.id),
                        ('select_source',{'entity_id':tv,'source':'Streaming'},actor.id)]
                    assert registry.async_get(shared).area_id==area_a and registry.async_get(shared).labels=={tag_a,tag_b}
                async with await login(reader) as ws:
                    await ws.send_json({'id':1,'type':DOMAIN+'/zone_media_command','anchor':a,'entity':target,
                        'kind':'volume','revision':hass.states.get(target).last_updated.isoformat(),'value':.9})
                    assert not (await ws.receive_json(timeout=5))['success'] and len(recorded)==3
        finally:await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} native Sonos media group boundary: exclusive local volume, current singleton source, stale/foreign/reverse/unknown/shared denied; inert service only')


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),60))

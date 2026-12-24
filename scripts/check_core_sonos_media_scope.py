"""Actual native media websocket with inert services, never real Sonos/network."""
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import sys
import tempfile
from types import MappingProxyType

from aiohttp import ClientSession
from homeassistant import config_entries
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.components.media_player import MediaPlayerEntityFeature
from homeassistant.components.network import network
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.helpers.entity_component import DATA_INSTANCES
from homeassistant.components.universal.media_player import UniversalMediaPlayer
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters,enroll,assert_disposable_modules


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-sonos-scope-') as tmp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(tmp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        sys.path.insert(0,tmp)  # attest the exact disposable product even under CI PYTHONPATH
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        child_a='media_player.fixture_universal_child_a';child_b='media_player.fixture_universal_child_b'
        override={'action':'fixture_sink.record'}
        hass=await boot(tmp,port=port,fixture_media_players=[{'platform':'universal',
            'name':'Fixture Universal Actual','unique_id':'fixture_universal_actual','children':[child_a,child_b],
            'commands':{'media_pause':override,'turn_on':override,'volume_set':override}}])
        try:
            await enroll(hass,'native_workspace')
            assert_disposable_modules(Path(tmp)/'custom_components'/DOMAIN,'','.native','.media_command','.brain_device_scope')
            await hass.auth.async_create_user('Synthetic owner',group_ids=[GROUP_ID_ADMIN])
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
            aggregate=player('aggregate',area_a,[tag_a],'group')
            universal=player('universal',area_a,[tag_a],'universal')
            remote_tv=player('remote_tv',area_a,[tag_a],'androidtv_remote')
            mask=int(MediaPlayerEntityFeature.PLAY|MediaPlayerEntityFeature.PAUSE|MediaPlayerEntityFeature.SELECT_SOURCE|
                MediaPlayerEntityFeature.VOLUME_SET|MediaPlayerEntityFeature.VOLUME_STEP)
            def set_state(entity,group=None,*,include=True,source='Radio',feature_mask=mask,state='playing'):
                attrs={'supported_features':feature_mask,'source':source,'source_list':['Radio','Streaming'],'volume_level':.2}
                if include:attrs['group_members']=group
                hass.states.async_set(entity,state,attrs)
                return hass.states.get(entity).last_updated.isoformat()
            original=set_state(target,[target]);set_state(foreign,[foreign]);set_state(shared,[shared]);set_state(tv,include=False,feature_mask=int(MediaPlayerEntityFeature.PLAY|MediaPlayerEntityFeature.PAUSE|MediaPlayerEntityFeature.SELECT_SOURCE|MediaPlayerEntityFeature.VOLUME_STEP))
            set_state(aggregate,include=False,feature_mask=1024);set_state(universal,include=False,feature_mask=1024)
            set_state(remote_tv,include=False,feature_mask=1024)
            # Actual stock Universal YAML platform, no synthetic wrapper state.
            # Both potential children are inert original HA State objects, with
            # the active child explicitly in a foreign zone. Override is a
            # local fixture sink. Observe stock service calls BEFORE swapping
            # media services for the existing direct-player inert recorder.
            actual_universal=registry.async_get_entity_id('media_player','universal','fixture_universal_actual')
            assert actual_universal
            wrapper=registry.async_get(actual_universal)
            assert wrapper.platform=='universal' and wrapper.id
            stock=hass.data[DATA_INSTANCES]['media_player'].get_entity(actual_universal)
            assert isinstance(stock,UniversalMediaPlayer) and stock.entity_id==actual_universal
            assert stock._children==[child_a,child_b] and {'media_pause','turn_on','volume_set'}<=stock._cmds.keys()
            registry.async_update_entity(actual_universal,area_id=area_a,labels={tag_a})
            assert player('fixture_universal_child_a',area_b,[tag_b],'fixture')==child_a
            assert player('fixture_universal_child_b',area_a,[tag_a],'fixture')==child_b
            fullmask=mask|int(MediaPlayerEntityFeature.TURN_ON|MediaPlayerEntityFeature.TURN_OFF)
            def child_report(entity,state,title):
                hass.states.async_set(entity,state,{'supported_features':fullmask,'media_title':title,
                    'source':'Fixture Input','source_list':['Fixture Input','Other Input'],'volume_level':.31})
            child_report(child_a,'playing','Fixture Title');child_report(child_b,'paused','Other title')
            await hass.async_block_till_done()
            sample=hass.states.get(actual_universal)
            assert sample.state=='playing' and sample.attributes['active_child']==child_a and sample.attributes['media_title']=='Fixture Title'
            assert sample.attributes['source']=='Fixture Input' and sample.attributes['volume_level']==.31
            assert sample.attributes['supported_features']&fullmask==fullmask
            original_id=wrapper.id;override_calls=[];watched_calls=[]
            async def sink(call):override_calls.append(call.service)
            hass.services.async_register('fixture_sink','record',sink)
            remove_watch=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:watched_calls.append(event.data) if event.data.get('domain') in ('media_player','fixture_sink','remote') else None)
            recorded=[]
            async def inert(call):recorded.append((call.service,dict(call.data),call.context.user_id))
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
                    async def stock_request(kind,**fields):
                        nonlocal seq
                        seq+=1;await ws.send_json({'id':seq,'type':kind,**fields})
                        reply=await ws.receive_json(timeout=8);assert reply['id']==seq and reply.get('success'),reply
                        return reply['result']
                    # Confirm the existing read-only scope and actual stock
                    # original identity remain readable, not a surrogate modal.
                    result=(await request('workspace',anchor=a,include_device_scope=True))['result']['device_scope']
                    assert actual_universal in result['players']
                    assert result['media_capabilities'][actual_universal]=={'universal_read_only':True}
                    assert child_a not in result['players']
                    original_entry=await stock_request('config/entity_registry/get',entity_id=actual_universal)
                    assert original_entry['entity_id']==actual_universal and original_entry['platform']=='universal'
                    assert registry.async_get(actual_universal).id==original_id
                    states=await stock_request('get_states')
                    reported=next(row for row in states if row['entity_id']==actual_universal)
                    assert reported['state']=='playing' and reported['attributes']['media_title']=='Fixture Title'
                    assert reported['attributes']['source']=='Fixture Input' and reported['attributes']['volume_level']==.31
                    old_revision=sample.last_updated.isoformat()
                    async def refuse(kind,revision,**fields):
                        answer=await cmd(actual_universal,a,kind,revision,**fields)
                        assert not answer['success'] and answer['error']['code']=='unavailable',answer
                        await hass.async_block_till_done()
                        assert not watched_calls and not override_calls, (watched_calls,override_calls)
                    # Old direct clients submit these command shapes without
                    # the newly advertised read-only marker. Current exact
                    # native registry must still deny every supported kind.
                    direct_attempts=[('pause',{}),('play',{}),('volume',{'value':.4}),('source',{'source':'Other Input'}),
                        ('volume_up',{}),('volume_down',{}),('turn_off',{}),('turn_on',{}),
                        ('remote',{'key':'home','remote_entity':'remote.fixture','remote_registry_id':'a'*32})]
                    for kind,fields in direct_attempts:await refuse(kind,old_revision,**fields)
                    # Genuine child update changes the actual wrapper revision;
                    # even an old caller's retained revision remains denied.
                    child_report(child_a,'playing','Updated Fixture Title');await hass.async_block_till_done()
                    updated=hass.states.get(actual_universal)
                    assert updated.last_updated!=sample.last_updated and updated.attributes['media_title']=='Updated Fixture Title'
                    for kind,fields in direct_attempts:await refuse(kind,old_revision,**fields)
                    for kind,fields in direct_attempts:await refuse(kind,updated.last_updated.isoformat(),**fields)
                    child_report(child_a,'off','');child_report(child_b,'off','');await hass.async_block_till_done()
                    off=hass.states.get(actual_universal);assert off.state=='off' and off.attributes['supported_features']&int(MediaPlayerEntityFeature.TURN_ON)
                    await refuse('turn_on',off.last_updated.isoformat())
                    assert registry.async_get(actual_universal).id==original_id
                    assert (await request('workspace',anchor=a,include_device_scope=True))['result']['device_scope']['media_capabilities'][actual_universal]=={'universal_read_only':True}
                    remove_watch()
                    print('PASS actual stock Universal YAML wrapper, genuine child state & override config, original registry/state read; all nine direct kinds current/stale/off denied, no wrapper, child, override or remote service dispatch',flush=True)
                    # Existing exact direct player/Sonos/ADB checks retain their
                    # original inert handlers, installed only after stock test.
                    for service in ('media_play','media_pause','select_source','volume_set','volume_up','volume_down'):
                        hass.services.async_register('media_player',service,inert)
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
                    assert not (await cmd(target,a,'volume_up',grouped))['success']
                    assert not recorded
                    now=await caps()
                    assert now['volume'] and not any(now.get(kind) for kind in ('source','play','pause','volume_up','volume_down'))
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
                    tv_caps=(await request('workspace',anchor=a,include_device_scope=True))['result']['device_scope']['media_capabilities'][tv]
                    assert tv_caps['volume_up'] and tv_caps['volume_down'] and not tv_caps.get('volume')
                    tv_stamp=hass.states.get(tv).last_updated.isoformat()
                    assert not (await cmd(tv,b,'volume_up',tv_stamp))['success']
                    assert not (await cmd(tv,a,'volume_up',tv_stamp,value=.3))['success']
                    assert not (await cmd(tv,a,'volume_down','2025-01-01T00:00:00Z'))['success']
                    assert (await cmd(tv,a,'volume_up',tv_stamp))['success']
                    assert (await cmd(tv,a,'volume_down',tv_stamp))['success']
                    assert recorded[-2:]==[('volume_up',{'entity_id':tv},actor.id),('volume_down',{'entity_id':tv},actor.id)]
                    assert not (await cmd(tv,a,'volume',tv_stamp,value=.5))['success']
                    for feature_mask,state in ((0,'playing'),(1024,'off'),(1024,'standby'),(1024,'unavailable')):
                        tv_stamp=set_state(tv,include=False,feature_mask=feature_mask,state=state)
                        assert not (await cmd(tv,a,'volume_up',tv_stamp))['success']
                    for invalid in (aggregate,universal,target):
                        assert not (await cmd(invalid,a,'volume_up',hass.states.get(invalid).last_updated.isoformat()))['success']
                    for grouped in ([tv,foreign],[foreign],[]):
                        tv_stamp=set_state(tv,grouped,feature_mask=1024)
                        assert not (await cmd(tv,a,'volume_up',tv_stamp))['success']
                    tv_stamp=set_state(tv,include=False,feature_mask=1024)
                    set_state(foreign,[foreign,tv])
                    assert not (await cmd(tv,a,'volume_down',tv_stamp))['success']
                    blocked=(await request('workspace',anchor=a,include_device_scope=True))['result']['device_scope']['media_capabilities']
                    assert all(not blocked[entity].get('volume_up') for entity in (aggregate,universal,target,tv))
                    assert blocked[remote_tv]['volume_up']
                    assert (await cmd(remote_tv,a,'volume_down',hass.states.get(remote_tv).last_updated.isoformat()))['success']
                    assert recorded[-1]==('volume_down',{'entity_id':remote_tv},actor.id)
                    assert len(recorded)==6
                    assert registry.async_get(shared).area_id==area_a and registry.async_get(shared).labels=={tag_a,tag_b}
                    # Stock registry/actor/WS lifecycle with a deliberately
                    # ignored AndroidTV entry. Never start the ADB integration
                    # or contact a TV. The service transport is inert only.
                    adb_entry=config_entries.ConfigEntry(data={},domain='androidtv',source=config_entries.SOURCE_IGNORE,
                        version=1,minor_version=1,options={},subentries_data=None,discovery_keys=MappingProxyType({}),
                        title='Inert ADB fixture',unique_id='fixture_adb_registry_only')
                    await hass.config_entries.async_add(adb_entry)
                    assert adb_entry.state is config_entries.ConfigEntryState.NOT_LOADED
                    assert 'androidtv' not in hass.config.components
                    devices=dr.async_get(hass)
                    device=devices.async_get_or_create(config_entry_id=adb_entry.entry_id,
                        identifiers={('androidtv','fixture_adb_registry_only')},name='Inert ADB fixture')
                    device=devices.async_update_device(device.id,area_id=area_a,labels={tag_a})
                    adb=registry.async_get_or_create('media_player','androidtv','fixture_adb_player',
                        suggested_object_id='fixture_adb_player',config_entry=adb_entry,device_id=device.id).entity_id
                    registry.async_update_entity(adb,labels={tag_a})
                    assert registry.async_get(adb).area_id is None and devices.async_get(device.id).area_id==area_a
                    adb_stamp=set_state(adb,include=False,feature_mask=mask)
                    def register_remote(unique,suggested='fixture_adb_remote',**attrs):
                        row=registry.async_get_or_create('remote','androidtv',unique,suggested_object_id=suggested,
                            config_entry=adb_entry,device_id=device.id,**attrs)
                        hass.states.async_set(row.entity_id,'on',{})
                        return row
                    initial_remote=register_remote('fixture_remote_original')
                    assert initial_remote.labels==set() and initial_remote.area_id is None
                    remote_id=initial_remote.entity_id;opaque=initial_remote.id
                    remote_recorded=[]
                    async def remote_inert(call):remote_recorded.append((call.service,dict(call.data),call.context.user_id))
                    hass.services.async_register('remote','send_command',remote_inert)
                    async def adb_caps():
                        result=await request('workspace',anchor=a,include_device_scope=True)
                        assert result['success'],result
                        return result['result']['device_scope']['media_capabilities'].get(adb,{})
                    def expected(identity=opaque):return {'key':'home','remote_entity':remote_id,'remote_registry_id':identity}
                    async def denied_remote(**fields):
                        result=await cmd(adb,a,'remote',adb_stamp,**fields)
                        assert not result['success'],result
                        assert len(remote_recorded)==1,remote_recorded
                    async def withdrawn(identity):
                        await hass.async_block_till_done()
                        assert not (await adb_caps()).get('remote')
                        await denied_remote(**expected(identity))
                    await hass.async_block_till_done()
                    valid=(await adb_caps())['remote']
                    assert valid['entity']==remote_id and valid['registry_id']==opaque and valid['player']==adb and valid['anchor']==a
                    assert valid['authorized'] is True and 'home' in valid['keys'] and 'shell' not in valid['keys']
                    # No old App implicit binding and no wrong opaque target.
                    for fields in ({'key':'home'},{'key':'home','remote_entity':remote_id},
                                   expected('f'*32),expected()|{'remote_entity':'remote.other'},expected()|{'key':'shell'}):
                        assert not (await cmd(adb,a,'remote',adb_stamp,**fields))['success']
                    assert not (await cmd(adb,b,'remote',adb_stamp,**expected()))['success']
                    assert not (await cmd(adb,a,'remote','2025-01-01T00:00:00Z',**expected()))['success']
                    assert not remote_recorded
                    assert (await cmd(adb,a,'remote',adb_stamp,**expected()))['success']
                    assert remote_recorded==[('send_command',{'entity_id':remote_id,'command':['HOME']},actor.id)]
                    # A different stock registry identity can reuse the same entity
                    # ID. The old rendered binding must never dispatch to it.
                    registry.async_remove(remote_id);hass.states.async_remove(remote_id)
                    await hass.async_block_till_done()
                    replacement=register_remote('fixture_remote_replacement')
                    assert replacement.entity_id==remote_id and replacement.id!=opaque,(replacement,remote_id,opaque)
                    await hass.async_block_till_done()
                    replacement_id=replacement.id
                    assert (await adb_caps())['remote']['registry_id']==replacement_id
                    assert hass.states.get(adb).last_updated.isoformat()==adb_stamp
                    await denied_remote(**expected())
                    # Foreign/shared/disabled/moved/hidden peer are stock
                    # registry changes, not simulated permission booleans.
                    for tags in ({tag_b},{tag_a,tag_b}):
                        registry.async_update_entity(remote_id,labels=tags)
                        await withdrawn(replacement_id)
                    registry.async_update_entity(remote_id,labels=set(),disabled_by=er.RegistryEntryDisabler.USER)
                    await withdrawn(replacement_id)
                    registry.async_update_entity(remote_id,disabled_by=None);hass.states.async_set(remote_id,'on',{})
                    devices.async_update_device(device.id,area_id=area_b)
                    await withdrawn(replacement_id)
                    devices.async_update_device(device.id,area_id=area_a,labels={tag_a,tag_b})
                    await withdrawn(replacement_id)
                    devices.async_update_device(device.id,labels=set())
                    await withdrawn(replacement_id)  # neither remote nor native device assigned
                    registry.async_update_entity(remote_id,labels={tag_a})
                    await hass.async_block_till_done()
                    assert (await adb_caps())['remote']['registry_id']==replacement_id  # direct assignment still legal
                    registry.async_update_entity(remote_id,labels=set());devices.async_update_device(device.id,labels={tag_a})
                    peer=register_remote('fixture_remote_ambiguous','fixture_adb_peer',hidden_by=er.RegistryEntryHider.USER)
                    await withdrawn(replacement_id)
                    registry.async_remove(peer.entity_id);hass.states.async_remove(peer.entity_id)
                    second=registry.async_get_or_create('media_player','androidtv','fixture_second_player',
                        suggested_object_id='fixture_second_player',config_entry=adb_entry,device_id=device.id)
                    await withdrawn(replacement_id)
                    registry.async_remove(second.entity_id)
                    duplicate_owner=registry.async_get_or_create('binary_sensor','fixture','duplicate_owner',suggested_object_id='duplicate_owner')
                    registry.async_update_entity(duplicate_owner.entity_id,labels={tag_a,marker})
                    await withdrawn(replacement_id)
                    registry.async_remove(duplicate_owner.entity_id)
                    await hass.async_block_till_done()
                    assert (await adb_caps())['remote']['registry_id']==replacement_id
                    await hass.auth.async_update_user(actor,group_ids=[GROUP_ID_READ_ONLY]);await hass.async_block_till_done()
                    assert not actor.is_admin
                    await denied_remote(**expected(replacement_id))
                    await hass.auth.async_update_user(actor,group_ids=[GROUP_ID_ADMIN]);await hass.async_block_till_done()
                    assert actor.is_admin
                    assert (await adb_caps())['remote']['registry_id']==replacement_id
                    assert remote_recorded==[('send_command',{'entity_id':remote_id,'command':['HOME']},actor.id)]
                    assert len(recorded)==6  # original direct player and Sonos checks unchanged
                async with await login(reader) as ws:
                    await ws.send_json({'id':1,'type':DOMAIN+'/zone_media_command','anchor':a,'entity':target,
                        'kind':'volume','revision':hass.states.get(target).last_updated.isoformat(),'value':.9})
                    assert not (await ws.receive_json(timeout=5))['success'] and len(recorded)==6
                    await ws.send_json({'id':2,'type':DOMAIN+'/zone_media_command','anchor':a,'entity':adb,
                        'kind':'remote','revision':adb_stamp,**expected(replacement_id)})
                    assert not (await ws.receive_json(timeout=5))['success'] and len(remote_recorded)==1
        finally:await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} native Sonos media group boundary: exclusive local volume, current singleton source, stale/foreign/reverse/unknown/shared denied; inert service only, exact step-only TV up/down, no unsupported volume, aggregate/universal/reverse claims denied; actual stock registry/actor/WS exact expected ADB opaque remote, no old/replacement/foreign/shared/disabled/moved/duplicate/revoked action, one inert HOME only; ignored AndroidTV entry, no real device')


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),60))

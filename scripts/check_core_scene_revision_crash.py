"""Actual abrupt process termination around SQLite CAS, then scoped recovery.

Each child boots real pinned Core, binds loopback only, and uses disposable
private storage. Crash exit deliberately skips graceful Core cleanup.
"""
import asyncio
import json
from importlib.metadata import version
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile

from aiohttp import ClientSession
import probatio as vol
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.auth.permissions.const import POLICY_READ,POLICY_CONTROL
from homeassistant.components import websocket_api as ws
from homeassistant.components.network import network
from homeassistant.components.scene.const import DATA_COMPONENT
from homeassistant.core import Context
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters,enroll

CRASH_EXIT=73


async def child(phase,mode,root):
    network.async_load_adapters=no_adapters
    if phase=='setup':
        shutil.copytree(ROOT/'custom_components'/DOMAIN,root/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
    if phase=='setup':
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    else:port=json.loads((root/'fixture_ids.json').read_text())['port']
    origin=f'http://127.0.0.1:{port}'
    hass=await boot(str(root),yaml_owned=True,fixture_scene=True,port=port)
    try:
        from custom_components.pilotsuite_single_action import managed_scene_entry as scene_entry
        from custom_components.pilotsuite_single_action.managed_scene_ws import entry_enabled
        from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore
        from custom_components.pilotsuite_single_action.managed_scene_native_adapter import ManagedSceneNativeAdapter
        from custom_components.pilotsuite_single_action.managed_scene_revision import RevisionCoordinator,REVISION_EDIT_READY
        from custom_components.pilotsuite_single_action.native import current,workspace_listing
        assert not REVISION_EDIT_READY
        registry=er.async_get(hass);labels=lr.async_get(hass)
        store=ManagedSceneStore(root/'.storage')
        if phase=='setup':
            await hass.auth.async_create_user('Fixture Owner',group_ids=[GROUP_ID_ADMIN])
            actor=await hass.auth.async_create_user('Fixture Editor',group_ids=[GROUP_ID_ADMIN])
            await hass.auth.async_create_user('Fixture Other Admin',group_ids=[GROUP_ID_ADMIN])
            await hass.auth.async_create_user('Fixture Reader',group_ids=[GROUP_ID_READ_ONLY])
            base=labels.async_create('Habitus Zone').label_id;tag=labels.async_create('Crash Fixture Zone').label_id
            area=ar.async_get(hass).async_create('Crash Fixture Zone',labels={tag})
            anchor=registry.async_get_or_create('binary_sensor','fixture_inert','presence',suggested_object_id='crash_zone')
            lamp=registry.async_get_or_create('light','fixture_inert','lamp',suggested_object_id='crash_lamp')
            registry.async_update_entity(anchor.entity_id,area_id=area.id,labels={tag,base})
            registry.async_update_entity(lamp.entity_id,area_id=area.id,labels={tag})
            uid=(await hass.async_add_executor_job(store.add,anchor.entity_id,'Original',
                 {lamp.entity_id:{'state':'off'}},{lamp.entity_id:lamp.id})).uid
            await enroll(hass,'managed_scenes')
            entry=next(x for x in hass.config_entries.async_entries(DOMAIN) if x.unique_id==scene_entry.UNIQUE_ID)
            scene_id=registry.async_get_entity_id('scene',DOMAIN,uid)
            label=labels.async_create('Keep crash scene label').label_id
            registry.async_update_entity(scene_id,labels={label})
            (root/'fixture_ids.json').write_text(json.dumps(dict(uid=uid,anchor=anchor.entity_id,lamp=lamp.entity_id,
                actor=actor.id,entry=entry.entry_id,scene=scene_id,registry=registry.async_get(scene_id).id,label=label,port=port)))
            return
        ids=json.loads((root/'fixture_ids.json').read_text())
        lamp=registry.async_get(ids['lamp']);actor=await hass.auth.async_get_user(ids['actor'])
        assert actor and actor.is_admin and not actor.is_owner and entry_enabled(hass)
        hass.states.async_set(ids['anchor'],'on',{'device_class':'occupancy'})
        hass.states.async_set(ids['lamp'],'off',{'supported_color_modes':['brightness']})
        initial=hass.states.get(ids['lamp']);legacy=hass.states.get('scene.legacy_pilotsuite_scene')
        calls=[]
        async def never(call):calls.append(call);raise AssertionError('Crash recovery issued a device call')
        hass.services.async_register('light','turn_on',never);hass.services.async_register('light','turn_off',never)
        source=hass.data[DOMAIN]
        adapter=ManagedSceneNativeAdapter(hass,source,store,registry=registry,workspace_listing=workspace_listing,
            current=current,policy_read=POLICY_READ,policy_control=POLICY_CONTROL,enabled_check=lambda:entry_enabled(hass))
        coordinator=RevisionCoordinator(hass,adapter)
        runtime=hass.data[scene_entry.RUNTIME_KEY]
        record,=await hass.async_add_executor_job(store.list)
        assert registry.async_get(ids['scene']).id==ids['registry']
        assert registry.async_get(ids['scene']).labels=={ids['label']}
        if phase=='crash':
            assert record.revision==1 and runtime.revision_available(record)
            normal=adapter._run_storage
            async def crash_at_cas(write):
                # Journal already durably committed by confirm(). No finally,
                # no graceful Core shutdown, no write acknowledgement.
                journal,=await hass.async_add_executor_job(store.recovery_records)
                assert journal['old']==record
                if mode=='after':await normal(write)
                os._exit(CRASH_EXIT)
            adapter._run_storage=crash_at_cas
        else:
            assert record.revision==(2 if mode=='after' else 1)
            assert not runtime.revision_available(record)
            journal,=await hass.async_add_executor_job(store.recovery_records)
            assert journal['actor']==actor.id and journal['entry']==ids['entry']
            assert 'session' not in journal and 'receipt' not in journal
            entity=runtime.entities[record.uid];entity.async_set_context(Context(user_id=actor.id))
            try:await entity.async_activate()
            except HomeAssistantError:pass
            else:raise AssertionError('Crash-fenced scene was active')
        @ws.websocket_command({'type':DOMAIN+'/fixture_crash_edit_prepare'})
        @ws.require_admin
        @ws.async_response
        async def edit_prepare(_hass,conn,msg):
            conn.send_result(msg['id'],await coordinator.prepare(conn,anchor=ids['anchor'],uid=ids['uid'],
                name='Edited after crash',desired=[{'entity':ids['lamp'],'state':'on','brightness':128}]))
        @ws.websocket_command({'type':DOMAIN+'/fixture_crash_edit_confirm',vol.Required('receipt'):str})
        @ws.require_admin
        @ws.async_response
        async def edit_confirm(_hass,conn,msg):
            conn.send_result(msg['id'],await coordinator.confirm(conn,msg['receipt'],confirmed=True))
        @ws.websocket_command({'type':DOMAIN+'/fixture_crash_recover_prepare'})
        @ws.require_admin
        @ws.async_response
        async def recovery_prepare(_hass,conn,msg):
            conn.send_result(msg['id'],await coordinator.prepare_durable_recovery(conn,anchor=ids['anchor'],uid=ids['uid']))
        @ws.websocket_command({'type':DOMAIN+'/fixture_crash_recover_confirm',vol.Required('receipt'):str})
        @ws.require_admin
        @ws.async_response
        async def recovery_confirm(_hass,conn,msg):
            conn.send_result(msg['id'],await coordinator.recover(conn,msg['receipt'],confirmed=True))
        for callback in (edit_prepare,edit_confirm,recovery_prepare,recovery_confirm):ws.async_register_command(hass,callback)
        async with ClientSession() as session:
            async def authenticate(client,user):
                refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/')
                assert (await client.receive_json(timeout=4))['type']=='auth_required'
                await client.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                assert (await client.receive_json(timeout=4))['type']=='auth_ok'
            async with session.ws_connect(origin+'/api/websocket') as client:
                await authenticate(client,actor)
                seq=0
                async def send(command,**fields):
                    nonlocal seq
                    seq+=1;await client.send_json({'id':seq,'type':DOMAIN+'/fixture_crash_'+command,**fields})
                    answer=await client.receive_json(timeout=12);assert answer['id']==seq,answer
                    return answer.get('result')
                if phase=='crash':
                    ready=await send('edit_prepare');assert ready
                    await send('edit_confirm',receipt=ready[0])
                    raise AssertionError('Expected abrupt crash')
                # The existing global unclean-exit fence must not be bypassed.
                # This isolated instance has no household grants. Explicitly
                # invoke the EXISTING ordinary admin reset (not a scene action)
                # as a separate fixture step, never automatically in product.
                assert not source._active() and source._reset_allowed
                assert await send('recover_prepare') is None
                # The actual registered production catalog can read only the
                # editing owner's exact durable metadata while the global
                # fence still blocks ordinary workspace and recovery. No reset.
                async def catalog(connection,ident,anchor):
                    await connection.send_json({'id':ident,'type':DOMAIN+'/managed_scene_catalog','anchor':anchor})
                    answer=await connection.receive_json(timeout=8);assert answer['id']==ident
                    return answer
                async def own_catalog(anchor=ids['anchor']):
                    nonlocal seq
                    seq+=1;answer=await catalog(client,seq,anchor);assert answer['success'];return answer['result']
                # The actual HA frontend already receives registry display
                # entries and authorized states independently of PilotSuite.
                # This known isolated anchor represents a cold-start selection
                # hint, not a proof of access to the recovery journal.
                seq+=1;await client.send_json({'id':seq,'type':'config/entity_registry/list_for_display',
                    'entity_ids':[ids['anchor']]})
                display=await client.receive_json(timeout=4)
                assert display['id']==seq and display['success'],display
                ui_row,=display['result']['entities']
                assert ui_row['ei']==ids['anchor'] and 'habitus_zone' in ui_row['lb'] and not ui_row.get('hb'),ui_row
                seq+=1;await client.send_json({'id':seq,'type':'get_states'})
                states=await client.receive_json(timeout=4)
                assert states['id']==seq and states['success']
                candidate,=(state for state in states['result'] if state['entity_id']==ids['anchor'])
                assert candidate['attributes']['device_class']=='occupancy'
                assert not source._active() and source._reset_allowed and not calls
                before_files=tuple(path.read_bytes() for path in (store.path,source._ledger.path,source._ledger.fence))
                before_fences=dict(hass.data.get(scene_entry.REVISION_FENCE_KEY,{}));before_runtime=set(runtime.fenced)
                expected={'schema':'pilotsuite/managed-scene-catalog/1','authorized':True,'actor':actor.id,
                    'anchor':ids['anchor'],'status':'recovery_required','recovery':[{'zone':ids['anchor'],'uid':ids['uid'],
                    'entity':ids['scene'],'name':record.name,'previousRevision':1,'pendingRevision':2,'storedRevision':record.revision}]}
                assert await own_catalog()==expected
                assert await own_catalog('binary_sensor.foreign')=={'status':'unavailable'}
                users=await hass.auth.async_get_users()
                foreign_admin=next(x for x in users if x.name=='Fixture Other Admin')
                reader=next(x for x in users if x.name=='Fixture Reader')
                async with session.ws_connect(origin+'/api/websocket') as foreign:
                    await authenticate(foreign,foreign_admin)
                    assert (await catalog(foreign,1,ids['anchor']))['result']=={'status':'unavailable'}
                async with session.ws_connect(origin+'/api/websocket') as read_only:
                    await authenticate(read_only,reader)
                    denied=await catalog(read_only,1,ids['anchor']);assert not denied['success'] and 'result' not in denied
                registry.async_update_entity(ids['scene'],labels=set())
                assert await own_catalog()=={'status':'unavailable'}
                registry.async_update_entity(ids['scene'],labels={ids['label']})
                lamp_labels=frozenset(registry.async_get(ids['lamp']).labels)
                registry.async_update_entity(ids['lamp'],labels=set())
                assert await own_catalog()=={'status':'unavailable'}
                registry.async_update_entity(ids['lamp'],labels=lamp_labels)
                assert await own_catalog()==expected
                seq+=1;await client.send_json({'id':seq,'type':DOMAIN+'/workspace','anchor':ids['anchor']})
                denied=await client.receive_json(timeout=4);assert denied['id']==seq and not denied['success']
                assert await send('recover_prepare') is None
                assert before_files==tuple(path.read_bytes() for path in (store.path,source._ledger.path,source._ledger.fence))
                assert before_fences==hass.data.get(scene_entry.REVISION_FENCE_KEY,{}) and before_runtime==runtime.fenced
                assert not source._active() and source._reset_allowed and not runtime.revision_available(record) and not calls
                # Separate fixture-only test of the existing explicit admin reset.
                seq+=1;await client.send_json({'id':seq,'type':DOMAIN+'/reset_after_unclean'})
                reset=await client.receive_json(timeout=4)
                assert reset['id']==seq and reset['success'] and source._active(),reset
                assert not runtime.revision_available(record)
                other=next(x for x in await hass.auth.async_get_users() if x.name=='Fixture Other Admin')
                async with session.ws_connect(origin+'/api/websocket') as foreign:
                    await authenticate(foreign,other)
                    await foreign.send_json({'id':1,'type':DOMAIN+'/fixture_crash_recover_prepare'})
                    assert (await foreign.receive_json(timeout=4))['result'] is None
                ready=await send('recover_prepare');assert ready,ready
                assert ready[1]==('stored_reload_required' if mode=='after' else 'not_stored_reload_required')
                assert await send('recover_confirm',receipt=ready[0])==('saved_available' if mode=='after' else 'not_saved_original_available')
                assert await send('recover_confirm',receipt=ready[0])=='unavailable'
                assert await hass.async_add_executor_job(store.recovery_records)==()
                fresh=hass.data[scene_entry.RUNTIME_KEY];assert fresh is not runtime and fresh.revision_available(record)
                assert hass.data[DATA_COMPONENT].get_entity(ids['scene'])._record==record
                assert registry.async_get(ids['scene']).id==ids['registry'] and registry.async_get(ids['scene']).labels=={ids['label']}
                assert hass.states.get(ids['lamp']) is initial and hass.states.get('scene.legacy_pilotsuite_scene') is legacy
                assert not calls
    finally:
        await hass.async_stop()


def main():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    if len(sys.argv)>1:
        asyncio.run(asyncio.wait_for(child(sys.argv[1],sys.argv[2],Path(sys.argv[3])),90))
        return
    with tempfile.TemporaryDirectory(prefix='ps-scene-crash-') as root:
        for mode in ('before','after'):
            path=Path(root)/mode;path.mkdir()
            for phase in ('setup','crash','recover'):
                result=subprocess.run([sys.executable,__file__,phase,mode,str(path)],timeout=100)
                assert result.returncode==(CRASH_EXIT if phase=='crash' else 0),(phase,mode,result.returncode)
    print(f'PASS genuine Core {version("homeassistant")} abrupt pre/post CAS process exit, persistent quarantine, actual owner-only read-only catalog before reset, fresh same-owner scoped recovery and exact UID/label, zero device actions')


if __name__=='__main__':main()

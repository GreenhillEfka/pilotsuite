"""Actual pinned Core config-entry enrollment, actor WS, reload and uncertain CAS.

Fixture-only command registration; no household or external service.
"""
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile
from unittest.mock import patch

from aiohttp import ClientSession
import probatio as vol
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.auth.permissions.const import POLICY_READ,POLICY_CONTROL
from homeassistant.components import websocket_api as ws
from homeassistant.components.network import network
from homeassistant.components.scene.const import DATA_COMPONENT
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import Context
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters,enroll


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3')
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-scene-recovery-') as directory:
        root=Path(directory)
        shutil.copytree(ROOT/'custom_components'/DOMAIN,root/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        hass=await boot(directory,yaml_owned=True,fixture_scene=True,port=port)
        try:
            from custom_components.pilotsuite_single_action import managed_scene_entry as scene_entry
            from custom_components.pilotsuite_single_action.managed_scene_ws import entry_enabled
            from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore
            from custom_components.pilotsuite_single_action.managed_scene_native_adapter import ManagedSceneNativeAdapter
            from custom_components.pilotsuite_single_action.managed_scene_revision import RevisionCoordinator,REVISION_EDIT_READY
            from custom_components.pilotsuite_single_action.native import current,workspace_listing
            assert not REVISION_EDIT_READY
            source=hass.data[DOMAIN]
            await hass.auth.async_create_user('Fixture owner',group_ids=[GROUP_ID_ADMIN])
            actor=await hass.auth.async_create_user('Fixture non-owner admin',group_ids=[GROUP_ID_ADMIN])
            assert not actor.is_owner and actor.is_admin
            refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
            token=hass.auth.async_create_access_token(refresh)
            registry=er.async_get(hass);labels=lr.async_get(hass)
            base=labels.async_create('Habitus Zone').label_id;tag=labels.async_create('Recovery fixture').label_id
            area=ar.async_get(hass).async_create('Recovery fixture',labels={tag})
            anchor=registry.async_get_or_create('binary_sensor','fixture_inert','presence',suggested_object_id='recovery_zone')
            lamp=registry.async_get_or_create('light','fixture_inert','lamp',suggested_object_id='recovery_lamp')
            registry.async_update_entity(anchor.entity_id,area_id=area.id,labels={tag,base})
            registry.async_update_entity(lamp.entity_id,area_id=area.id,labels={tag})
            hass.states.async_set(anchor.entity_id,'on',{'device_class':'occupancy'})
            hass.states.async_set(lamp.entity_id,'off',{'supported_color_modes':['brightness']})
            initial=hass.states.get(lamp.entity_id);legacy=hass.states.get('scene.legacy_pilotsuite_scene')
            assert legacy is not None
            calls=[]
            async def no_call(call):
                calls.append(call);raise AssertionError('Scene edit emitted device action')
            hass.services.async_register('light','turn_on',no_call)
            hass.services.async_register('light','turn_off',no_call)
            store=ManagedSceneStore(root/'.storage')
            unrelated=await hass.async_add_executor_job(store.add,anchor.entity_id,'Unrelated owned scene',
                {lamp.entity_id:{'state':'off'}},{lamp.entity_id:lamp.id})
            # Genuine config-flow enrollment forwards the actual Scene platform.
            await enroll(hass,'managed_scenes')
            entry=next(e for e in hass.config_entries.async_entries(DOMAIN) if e.unique_id==scene_entry.UNIQUE_ID)
            assert entry.state is ConfigEntryState.LOADED and entry_enabled(hass)
            runtime=hass.data[scene_entry.RUNTIME_KEY]
            unrelated_id=registry.async_get_entity_id('scene',DOMAIN,unrelated.uid)
            assert unrelated_id
            entry_id=entry.entry_id
            label=labels.async_create('Preserve exact scene label').label_id
            other_identity=registry.async_get(unrelated_id).id
            adapter=ManagedSceneNativeAdapter(hass,source,store,registry=registry,workspace_listing=workspace_listing,
                current=current,policy_read=POLICY_READ,policy_control=POLICY_CONTROL,enabled_check=lambda:entry_enabled(hass))
            coordinator=RevisionCoordinator(hass,adapter)
            @ws.websocket_command({'type':DOMAIN+'/fixture_revision_recovery_prepare',
                vol.Required('state'):str,vol.Required('name'):str})
            @ws.require_admin
            @ws.async_response
            async def prepare(_hass,conn,msg):
                desired={'entity':lamp.entity_id,'state':msg['state']}
                if msg['state']=='on':desired['brightness']=128
                value=await coordinator.prepare(conn,anchor=anchor.entity_id,uid=original.uid,
                    name=msg['name'],desired=[desired])
                conn.send_result(msg['id'],value)
            @ws.websocket_command({'type':DOMAIN+'/fixture_revision_recovery_confirm',vol.Required('receipt'):str})
            @ws.require_admin
            @ws.async_response
            async def confirm(_hass,conn,msg):
                conn.send_result(msg['id'],await coordinator.confirm(conn,msg['receipt'],confirmed=True))
            @ws.websocket_command({'type':DOMAIN+'/fixture_revision_recovery_reload',vol.Required('receipt'):str})
            @ws.require_admin
            @ws.async_response
            async def recover(_hass,conn,msg):
                conn.send_result(msg['id'],await coordinator.recover(conn,msg['receipt'],confirmed=True))
            for callback in (prepare,confirm,recover):ws.async_register_command(hass,callback)
            # Inject failure at the boundary, before or after actual SQLite
            # commit. The production recovery never uses the write return.
            normal=adapter._run_storage
            async def uncertain_after(write):
                await normal(write)
                raise OSError('fixture lost post-commit acknowledgement')
            async def uncertain_before(write):
                raise OSError('fixture failed before commit')
            async with ClientSession() as session,session.ws_connect(origin+'/api/websocket') as client:
                assert (await client.receive_json(timeout=4))['type']=='auth_required'
                await client.send_json({'type':'auth','access_token':token})
                assert (await client.receive_json(timeout=4))['type']=='auth_ok'
                seq=0
                async def send(command,**fields):
                    nonlocal seq
                    seq+=1;await client.send_json({'id':seq,'type':DOMAIN+'/fixture_revision_recovery_'+command,**fields})
                    answer=await client.receive_json(timeout=12);assert answer['id']==seq,answer
                    return answer.get('result')
                async def native(command,**fields):
                    nonlocal seq
                    seq+=1;await client.send_json({'id':seq,'type':DOMAIN+'/'+command,**fields})
                    answer=await client.receive_json(timeout=12);assert answer['id']==seq and answer['success'],answer
                    return answer['result']
                # Ordinary production create-only route, not a seeded DB row
                # or a staged synthetic save receipt.
                review=await native('managed_scene_prepare',anchor=anchor.entity_id,name='Original scene',selected=[lamp.entity_id])
                assert review['status']=='ready',review
                create_receipt=review['receipt']
                saved=await native('managed_scene_confirm',anchor=anchor.entity_id,receipt=create_receipt,confirmed=True)
                assert saved['status']=='stored_registration_pending',saved
                await hass.async_block_till_done()
                original,=tuple(row for row in await hass.async_add_executor_job(store.list) if row.uid==saved['sceneUid'])
                scene_id=registry.async_get_entity_id('scene',DOMAIN,original.uid)
                assert scene_id and scene_id!=unrelated_id
                registry.async_update_entity(scene_id,labels={label})
                identity=registry.async_get(scene_id).id
                async def create_status():
                    return await native('managed_scene_status',anchor=anchor.entity_id,receipt=create_receipt)
                assert (await create_status())['status']=='available'
                assert await native('managed_scene_status',anchor='binary_sensor.foreign',receipt=create_receipt)=={'status':'unavailable'}
                assert (await native('managed_scene_confirm',anchor=anchor.entity_id,receipt=create_receipt,confirmed=True))['status']=='unavailable'
                assert original.revision==1 and not calls
                async def stored_record():
                    rows=await hass.async_add_executor_job(store.list)
                    assert len(rows)==2 and unrelated in rows
                    return next(row for row in rows if row.uid==original.uid)
                def verify_loaded(expected,old):
                    loaded=hass.data[scene_entry.RUNTIME_KEY];assert loaded is not old and loaded.entry_id==entry_id
                    assert entry.state is ConfigEntryState.LOADED and loaded.revision_available(expected)
                    entity=hass.data[DATA_COMPONENT].get_entity(scene_id)
                    assert entity is loaded.entities[original.uid] and entity._record==expected
                    assert registry.async_get(scene_id).id==identity and registry.async_get(scene_id).labels=={label}
                    assert registry.async_get(unrelated_id).id==other_identity
                    assert hass.data[DATA_COMPONENT].get_entity(unrelated_id)._record==unrelated
                    assert registry.async_get_entity_id('scene',DOMAIN,original.uid)==scene_id
                    assert hass.states.get(lamp.entity_id) is initial and hass.states.get('scene.legacy_pilotsuite_scene') is legacy
                    assert not calls
                    return loaded
                # While the original revision is still stored but fenced,
                # a live HA state/registry entry is NOT registration proof.
                ready=await send('prepare',state='on',name='Original still fenced');assert ready
                with patch.object(adapter,'_run_storage',uncertain_before):
                    assert await send('confirm',receipt=ready[0])=='not_stored_reload_required'
                assert await stored_record()==original
                assert not runtime.revision_available(original)
                assert (await create_status())['status']=='stored_registration_pending'
                assert await send('reload',receipt=ready[0])=='not_saved_original_available'
                runtime=verify_loaded(original,runtime)
                assert (await create_status())['status']=='available'
                ready=await send('prepare',state='on',name='Edited');assert ready
                with patch.object(adapter,'_run_storage',uncertain_after):
                    assert await send('confirm',receipt=ready[0])=='stored_reload_required'
                changed=await stored_record();assert changed.revision==2 and changed.name=='Edited'
                assert not runtime.revision_available(original)
                assert await create_status()=={'status':'unavailable'}
                old_entity=runtime.entities[original.uid];old_entity.async_set_context(Context(user_id=actor.id))
                try:await old_entity.async_activate()
                except HomeAssistantError:pass
                else:raise AssertionError('Old revision activated while fenced')
                assert await send('reload',receipt=ready[0])=='saved_available'
                runtime=verify_loaded(changed,runtime)
                assert await create_status()=={'status':'unavailable'}
                assert await send('reload',receipt=ready[0])=='unavailable'
                # Before-commit failure: exact original record, no rollback
                # write and explicit reload makes the unchanged revision usable.
                ready=await send('prepare',state='off',name='Not committed');assert ready
                with patch.object(adapter,'_run_storage',uncertain_before):
                    assert await send('confirm',receipt=ready[0])=='not_stored_reload_required'
                assert await stored_record()==changed
                assert await send('reload',receipt=ready[0])=='not_saved_original_available'
                runtime=verify_loaded(changed,runtime)
                # If both the acknowledgement and readback fail, no claim of
                # success. A later explicit recovery reads exact durable state.
                ready=await send('prepare',state='off',name='Readback later');assert ready
                with patch.object(adapter,'_run_storage',uncertain_after),patch.object(store,'list',side_effect=OSError('fixture readback unavailable')):
                    assert await send('confirm',receipt=ready[0])=='storage_unconfirmed_reload_required'
                later=await stored_record();assert later.revision==3
                assert await send('reload',receipt=ready[0])=='saved_available'
                runtime=verify_loaded(later,runtime)
                # Changed scope after a durable save denies reload. No silent
                # rollback or second save; retained cross-runtime quarantine.
                ready=await send('prepare',state='on',name='Pending authority');assert ready
                assert await send('confirm',receipt=ready[0])=='stored_reload_required'
                final=await stored_record();assert final.revision==4
                registry.async_update_entity(lamp.entity_id,labels=set())
                assert await send('reload',receipt=ready[0])=='recovery_required'
                assert hass.data[scene_entry.RUNTIME_KEY] is runtime
                assert not runtime.revision_available(later) and not calls
                assert await stored_record()==final
                # An unrelated administrator reload does not silently clear
                # the retained recovery fence, even if target scope returns.
                registry.async_update_entity(lamp.entity_id,labels={tag})
                assert await hass.config_entries.async_reload(entry_id)
                await hass.async_block_till_done()
                new_runtime=hass.data[scene_entry.RUNTIME_KEY]
                assert new_runtime is not runtime and not new_runtime.revision_available(final)
                blocked=new_runtime.entities[original.uid];blocked.async_set_context(Context(user_id=actor.id))
                try:await blocked.async_activate()
                except HomeAssistantError:pass
                else:raise AssertionError('Unreconciled revision activated after independent reload')
                assert not calls and hass.states.get(lamp.entity_id) is initial
            assert not REVISION_EDIT_READY
        finally:await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} scene enrollment and explicit reload: uncertain before/after commit exact reconciliation, stable UID/labels, no duplicate, changed scope denied, no save device action')


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),100))

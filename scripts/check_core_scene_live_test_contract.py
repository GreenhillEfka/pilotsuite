"""Pinned genuine Core, inert leaf only: dormant planner plus existing Executor.

This is NOT a registered scene-live-test route and deliberately does not claim
an atomic paired-grant dispatch implementation. The fixture controls the grant
sequence explicitly. The existing native single-leaf executor and original
in-session Undo witness supply the independent effect evidence.
"""
import asyncio
from importlib.metadata import version
import tempfile
from pathlib import Path
import sys

from homeassistant import loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.config_entries import ConfigEntries
from homeassistant.core import Context,HomeAssistant
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import DOMAIN,Decisions
from custom_components.pilotsuite_single_action.executor import Executor
from custom_components.pilotsuite_single_action.native import NativeBindings,capable,current
from custom_components.pilotsuite_single_action.native_turnon_undo import NativeTurnOnUndo
from custom_components.pilotsuite_single_action.managed_scene_save import Preview,ScopeBinding
from custom_components.pilotsuite_single_action.managed_scene_edited_draft import DraftCapability
from custom_components.pilotsuite_single_action.scene_live_test_contract import (TestLeaf,SceneTestReceipts,plan_scene_test,observe_scene_test)
from test_installed_core_native_http_light import seed


async def run():
    assert version('homeassistant')=='2026.12.2'
    with tempfile.TemporaryDirectory(prefix='ps-scene-test-contract-') as directory:
        hass=HomeAssistant(directory);loader.async_setup(hass);dr.async_setup(hass)
        await dr.async_load(hass);await ar.async_load(hass);await lr.async_load(hass)
        hass.config_entries=ConfigEntries(hass,{});await hass.config_entries.async_initialize();await er.async_load(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user('Fixture scene test operator',group_ids=[GROUP_ID_ADMIN])
        refresh=await hass.auth.async_create_refresh_token(admin,client_id='http://127.0.0.1/')
        hass.data['websocket_api']={}
        connection=ActiveConnection(None,hass,lambda _:None,admin,refresh,'127.0.0.1')
        source=await Decisions.open(hass);hass.data[DOMAIN]=source;peer=NativeBindings(hass);source.peer=peer
        zone,light,other=seed(hass);registry=er.async_get(hass)
        def attrs(power):return {'supported_features':0,'supported_color_modes':['onoff'],**({'color_mode':'onoff'} if power=='on' else {})}
        hass.states.async_set(light,'off',attrs('off'));calls=[]
        async def submit(call):
            target=call.data.get('entity_id');assert target==light and call.context.user_id==admin.id and source._guard.locked()
            calls.append((call.service,target,call.context.id));power='on' if call.service=='turn_on' else 'off'
            hass.states.async_set(target,power,attrs(power),context=call.context)
        hass.services.async_register('light','turn_on',submit);hass.services.async_register('light','turn_off',submit)
        binding,_=current(hass,zone,light)
        for verb in ('turn_on','turn_off'):
            await hass.async_add_executor_job(source._ledger.change,'grant',source._key(admin.id,binding,verb))
        witnesses=NativeTurnOnUndo();executor=Executor(source,peer.fence,turn_on_undo=witnesses)
        async def read_leaf():
            user=await source._principal(connection)
            if not user:return None
            found=current(hass,zone,light)
            if not found or found[0]!=binding:return None
            forward=await source.prepare(connection,binding,'turn_on');inverse=await source.prepare(connection,binding,'turn_off')
            if not forward or not inverse:return None
            reading=hass.states.get(light);row=registry.async_get(light)
            if reading is not found[1]:return None
            return TestLeaf(light,ScopeBinding(binding.registry_id,binding.revision),row.platform,reading,
                not row.disabled,not row.hidden_by,row.entity_category is None,
                user.permissions.check_entity(light,POLICY_READ),user.permissions.check_entity(light,POLICY_CONTROL),
                capable(hass,reading,'turn_on'),capable(hass,reading,'turn_off'),forward.epoch,inverse.epoch)
        desired=[{'entity':light,'state':'on'}]
        async def replan():
            leaf=await read_leaf()
            if not leaf:return None
            preview=Preview(admin.id,connection.refresh_token_id,zone,binding.revision,{light:leaf.binding},{light:{'state':'off'}})
            return plan_scene_test(preview,{light:DraftCapability(('onoff',),True,True)},desired,leaf)
        try:
            plan=await replan();assert plan and plan.display()['execution_available'] is False
            receipts=SceneTestReceipts(teststand=True)
            ticket=receipts.issue(connection,plan);assert await receipts.consume(connection,zone=zone,token=ticket.token,fingerprint=ticket.fingerprint,confirmed=False,replan=replan) is None
            assert not calls
            ticket=receipts.issue(connection,plan);approved=await receipts.consume(connection,zone=zone,token=ticket.token,fingerprint=ticket.fingerprint,confirmed=True,replan=replan)
            assert approved and not calls
            assert await receipts.consume(connection,zone=zone,token=ticket.token,fingerprint=ticket.fingerprint,confirmed=True,replan=replan) is None
            # Test fixture only: existing single-leaf native executor, no new
            # route. Production paired-grant admission remains unimplemented.
            proof=await executor.prepare(connection,binding,'turn_on',observed=approved.reported)
            answer=await executor.confirm(connection,proof,{'id':1});assert answer and answer.get('undo_candidate')
            await hass.async_block_till_done();live=await read_leaf();assert live
            match=observe_scene_test(approved,submission=answer,live=live,
                witness_matches=lambda key,scope,state:scope==approved.leaf.binding and witnesses.matches(key,connection,binding,state))
            assert match.status=='observed' and match.undo_witness_confirmed and len(calls)==1
            # Independent, separately explicit inverse in this inert fixture.
            assert witnesses.consume(answer['undo_candidate'],connection,binding,live.state)
            undo=await executor.prepare(connection,binding,'turn_off',observed=live.state,undo=True,expected_undo_epoch=live.inverse_epoch)
            restored=await executor.confirm(connection,undo,{'id':2});assert restored and restored['status']=='submitted'
            await hass.async_block_till_done();state=hass.states.get(light)
            assert state.state=='off' and state.context.id==restored['context'] and len(calls)==2
            assert await executor.confirm(connection,undo,{'id':3}) is None and hass.states.get(other).state=='off'
            plan=await replan();ticket=receipts.issue(connection,plan)
            await hass.async_add_executor_job(source._ledger.change,'revoke',source._key(admin.id,binding,'turn_off'))
            assert await receipts.consume(connection,zone=zone,token=ticket.token,fingerprint=ticket.fingerprint,confirmed=True,replan=replan) is None
            assert len(calls)==2
            print('PASS genuine Core private one-leaf scene test contract; existing scoped executor, independent witness, separate inverse, no replay')
        finally:
            await source._finish(None);await hass.async_block_till_done();await hass.async_stop()


if __name__=='__main__':asyncio.run(run())

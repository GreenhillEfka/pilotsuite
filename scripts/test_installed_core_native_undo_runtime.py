"""Genuine installed Core actors, state registry and services on an inert light."""
import asyncio
from dataclasses import replace
from pathlib import Path
import sys
import tempfile

from homeassistant import loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.config_entries import ConfigEntries
from homeassistant.core import Context,HomeAssistant
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import DOMAIN,Decisions
from custom_components.pilotsuite_single_action.executor import Executor
from custom_components.pilotsuite_single_action.native import NativeBindings,capable,current
from custom_components.pilotsuite_single_action.native_turnon_undo import NativeTurnOnUndo
from custom_components.pilotsuite_single_action.native_undo_range import PlannedLeaf
from custom_components.pilotsuite_single_action.native_undo_range_runtime import NativeRangeItem
from test_installed_core_native_http_light import seed


async def run():
    with tempfile.TemporaryDirectory(prefix='ps-native-undo-runtime-') as directory:
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        dr.async_setup(hass)
        await dr.async_load(hass)
        await ar.async_load(hass)
        await lr.async_load(hass)
        hass.config_entries=ConfigEntries(hass,{})
        await hass.config_entries.async_initialize()
        await er.async_load(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user('Fixture operator',group_ids=[GROUP_ID_ADMIN])
        refresh=await hass.auth.async_create_refresh_token(admin,client_id='http://127.0.0.1/')
        hass.data['websocket_api']={}
        connection=ActiveConnection(None,hass,lambda _:None,admin,refresh,'127.0.0.1')
        other_connection=ActiveConnection(None,hass,lambda _:None,admin,refresh,'127.0.0.1')
        source=await Decisions.open(hass)
        hass.data[DOMAIN]=source
        peer=NativeBindings(hass)
        source.peer=peer
        zone,light,other=seed(hass)
        calls=[]
        manual_context=[False]
        async def submit(call):
            target=call.data.get('entity_id')
            assert target==light and call.context.user_id==admin.id and source._guard.locked()
            calls.append((call.service,target,call.context.id))
            context=Context() if manual_context[0] and call.service=='turn_off' else call.context
            hass.states.async_set(target,'on' if call.service=='turn_on' else 'off',
                                  {'supported_features':0},context=context)
        hass.services.async_register('light','turn_on',submit)
        hass.services.async_register('light','turn_off',submit)
        binding,_=current(hass,zone,light)
        for verb in ('turn_on','turn_off'):
            await hass.async_add_executor_job(source._ledger.change,'grant',source._key(admin.id,binding,verb))
        witnesses=NativeTurnOnUndo()
        native=Executor(source,peer.fence,turn_on_undo=witnesses)
        adapter=NativeRangeItem(source,native,witnesses,resolve=current,capable=capable)
        key=source._key(admin.id,binding,'turn_off')
        async def native_on():
            state=hass.states.get(light)
            proof=await native.prepare(connection,binding,'turn_on',observed=state.last_updated)
            answer=await native.confirm(connection,proof,{'id':1})
            assert answer and answer.get('undo_candidate')
            await hass.async_block_till_done()
            current_state=hass.states.get(light)
            assert current_state.state=='on' and current_state.context.id==answer['context']
            epoch=await hass.async_add_executor_job(source._ledger.decision,key)
            return PlannedLeaf('action',light,current_state.last_changed,binding,current_state.last_updated,
                              epoch,current_state.context.id)
        try:
            row=await native_on()
            assert (await adapter.perform(other_connection,{'id':2},row)).rejected
            assert (await adapter.perform(connection,{'id':2},replace(row,grant_epoch=row.grant_epoch+1))).rejected
            assert len(calls)==1
            reply=await adapter.perform(connection,{'id':2},row)
            assert reply.observed_power=='off' and reply.observed_context==reply.submission_context==calls[-1][2]
            assert (await adapter.perform(connection,{'id':3},row)).rejected
            assert len(calls)==2 and hass.states.get(other).state=='off'
            row=await native_on()
            manual_context[0]=True
            reply=await adapter.perform(connection,{'id':4},row)
            assert reply.submission_context and reply.observed_power is None
            assert hass.states.get(light).context.id!=reply.submission_context
            assert len(calls)==4
            row=await native_on()
            await hass.async_add_executor_job(source._ledger.change,'revoke',key)
            assert (await adapter.perform(connection,{'id':5},row)).rejected and len(calls)==5
            print('PASS genuine Core executor exact actor/witness/epoch and independent context-matched readback; no replay/context drift')
        finally:
            await source._finish(None)
            await hass.async_block_till_done()
            await hass.async_stop()

if __name__=='__main__':
    asyncio.run(run())

"""Genuine installed Core WS, actors, policy and SQLite schema; inert lights only."""
import asyncio
import json
import logging
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace as NS

from homeassistant import loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.components.recorder.db_schema import Base,States,StatesMeta
from homeassistant.components.recorder.models import ulid_to_bytes_or_none
from homeassistant.config_entries import ConfigEntries
from homeassistant.core import Context,HomeAssistant
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr
from homeassistant.helpers.recorder import DATA_INSTANCE,get_instance
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import DOMAIN,Decisions
from custom_components.pilotsuite_single_action.executor import Executor
from custom_components.pilotsuite_single_action.native import NativeBindings,capable,current,workspace_listing
from custom_components.pilotsuite_single_action.native_turnon_undo import NativeTurnOnUndo
from custom_components.pilotsuite_single_action.native_undo_range_routes import register_native_undo_range
from test_installed_core_native_http_light import seed


async def run(*,mixed_only=False):
    with tempfile.TemporaryDirectory(prefix='ps-native-undo-range-ws-') as directory:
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
        received=[asyncio.Queue(),asyncio.Queue()]
        log=logging.getLogger('fixture')
        connection=ActiveConnection(log,hass,received[0].put_nowait,admin,refresh,'127.0.0.1')
        other_connection=ActiveConnection(log,hass,received[1].put_nowait,admin,refresh,'127.0.0.1')
        source=await Decisions.open(hass)
        hass.data[DOMAIN]=source
        peer=NativeBindings(hass)
        source.peer=peer
        zone,light,second=seed(hass)
        registry=er.async_get(hass)
        first=registry.async_get(light)
        registry.async_update_entity(second,area_id=first.area_id,labels=first.labels)
        lights={light,second}
        engine=create_engine('sqlite://')
        Base.metadata.create_all(engine)
        history=[]
        calls=[]
        manual_context=[False]
        mixed=[None]
        first_restorations=[]
        async def submit(call):
            target=call.data.get('entity_id')
            assert target in lights and call.context.user_id==admin.id and source._guard.locked()
            calls.append((call.service,target,call.context.id))
            wrong_context=call.service=='turn_off' and (manual_context[0] or
                (mixed[0]=='unconfirmed' and target==light))
            context=Context() if wrong_context else call.context
            hass.states.async_set(target,'on' if call.service=='turn_on' else 'off',
                                  {'supported_features':0},context=context)
            if mixed[0] and call.service=='turn_off' and target==second:
                first_restorations.append(hass.states.get(second))
                if mixed[0]=='changed':
                    # An independent relevant state write between range items,
                    # not a service call made by the range.
                    hass.states.async_set(light,'on',{'supported_features':0,'brightness':42},
                                          context=Context())
        hass.services.async_register('light','turn_on',submit)
        hass.services.async_register('light','turn_off',submit)
        bindings={entity:current(hass,zone,entity)[0] for entity in lights}
        for binding in bindings.values():
            for verb in ('turn_on','turn_off'):
                await hass.async_add_executor_job(source._ledger.change,'grant',source._key(admin.id,binding,verb))
        witnesses=NativeTurnOnUndo()
        native=Executor(source,peer.fence,turn_on_undo=witnesses)

        async def sqlite_exec(fn,*args):
            # Real native model queries, no Recorder background boot or home data.
            return fn(*args)
        hass.data[DATA_INSTANCE]=NS(get_session=lambda:Session(engine),async_add_executor_job=sqlite_exec)

        def scope(user,anchor):
            listing=workspace_listing(hass,registry,user,anchor)
            return {r['entity'] for r in listing['members']} if listing and anchor==zone else None

        async def read_history(anchor,scoped):
            assert anchor==zone and scoped==lights
            return {'zone':zone,'actions':history[:5]}

        options=dict(scope_for=scope,read_history=read_history,resolve=current,capable=capable)
        register_native_undo_range(hass,source,native,witnesses,**options)
        assert not connection.handlers
        register_native_undo_range(hass,source,native,witnesses,preview_enabled=True,**options)
        assert DOMAIN+'/zone_undo_range_preview' in connection.handlers
        assert DOMAIN+'/zone_undo_range_confirm' not in connection.handlers
        register_native_undo_range(hass,source,native,witnesses,preview_enabled=True,execute_enabled=True,**options)

        async def native_on(entity):
            old=hass.states.get(entity)
            proof=await native.prepare(connection,bindings[entity],'turn_on',observed=old.last_updated)
            answer=await native.confirm(connection,proof,{'id':1})
            assert answer and answer.get('undo_candidate')
            await hass.async_block_till_done()
            actual=hass.states.get(entity)
            at=actual.last_changed
            assert actual.state=='on' and actual.context.id==answer['context'] and at==actual.last_updated
            with Session(engine) as db:
                meta=db.query(StatesMeta).filter_by(entity_id=entity).one_or_none()
                if meta is None:
                    meta=StatesMeta(entity_id=entity)
                    db.add(meta);db.flush()
                off=States(metadata_id=meta.metadata_id,state='off',last_updated_ts=old.last_updated.timestamp())
                db.add(off);db.flush()
                db.add(States(metadata_id=meta.metadata_id,state='on',last_updated_ts=at.timestamp(),
                    old_state_id=off.state_id,context_id_bin=ulid_to_bytes_or_none(actual.context.id)))
                db.commit()
            history.insert(0,{'id':f'{entity}|{at.isoformat()}|off>on','at':at.isoformat()})

        async def ws(op,fields,*,other=False):
            conn,q=(other_connection,received[1]) if other else (connection,received[0])
            conn.async_handle({'type':DOMAIN+'/zone_undo_range_'+op,'id':conn.last_id+1,**fields})
            message=await asyncio.wait_for(q.get(),2)
            result=json.loads(message) if isinstance(message,(bytes,str)) else message
            assert result['success'],result
            return result['result']

        async def prepare():
            report=await ws('preview',{'anchor':zone,'ids':[row['id'] for row in history[:2]]})
            assert report['status']=='confirmation_ready' and report['execution_available']
            assert 'context' not in repr(report) and 'witness' not in repr(report)
            return dict(anchor=zone,receipt=report['receipt'],fingerprint=report['fingerprint'],confirmed=True)

        try:
            if mixed_only:
                for scenario in ('changed','unconfirmed'):
                    # Start each independent scenario with two different leaves
                    # switched on by the original native Executor.
                    mixed[0]=None
                    for entity in lights:
                        hass.states.async_set(entity,'off',{'supported_features':0},context=Context())
                    for entity in (light,second):
                        await native_on(entity)
                    ready=await prepare()
                    before=len(calls)
                    mixed[0]=scenario
                    report=await ws('confirm',ready)
                    assert report['status']=='stopped' and report['atomic'] is False
                    assert report['items']==[
                        {'id':history[0]['id'],'entity':second,'status':'restored'},
                        {'id':history[1]['id'],'entity':light,'status':scenario},
                    ]
                    sent=calls[before:]
                    assert [row[:2] for row in sent]==(
                        [('turn_off',second)] if scenario=='changed'
                        else [('turn_off',second),('turn_off',light)])
                    first=hass.states.get(second)
                    assert first is first_restorations[-1] and first.state=='off' and first.context.id==sent[0][2]
                    reading=hass.states.get(light)
                    if scenario=='changed':
                        assert reading.state=='on' and reading.attributes['brightness']==42
                    else:
                        assert reading.state=='off' and reading.context.id!=sent[-1][2]
                    assert (await ws('confirm',ready))['status']=='refused'
                    assert calls[before:]==sent and hass.states.get(second) is first
                print('PASS genuine range mixed outcomes: first stayed restored, changed second not sent; wrong-context second unconfirmed, no retry/compensation')
                return
            for entity in (light,second):await native_on(entity)
            ready=await prepare()
            assert len(calls)==2
            assert (await ws('confirm',ready,other=True))['status']=='refused'
            report=await ws('confirm',ready)
            assert report['status']=='restored' and report['atomic'] is False
            assert [r['entity'] for r in report['items']]==[second,light]
            assert all(hass.states.get(entity).state=='off' for entity in lights)
            assert (await ws('confirm',ready))['status']=='refused' and len(calls)==4
            for entity in (light,second):await native_on(entity)
            ready=await prepare()
            manual_context[0]=True
            report=await ws('confirm',ready)
            assert [r['status'] for r in report['items']]==['unconfirmed','not_attempted']
            assert len(calls)==7 and hass.states.get(light).state=='on'
            print('PASS genuine native WS range: two distinct witnessed leaves, single confirmation and replay refusal; drift stops remaining light')
        finally:
            get_instance.cache_clear()
            engine.dispose()
            await source._finish(None)
            await hass.async_block_till_done()
            await hass.async_stop()


if __name__=='__main__':
    asyncio.run(run(mixed_only=sys.argv[1:]==["--mixed-only"]))

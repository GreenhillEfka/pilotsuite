"""Genuine pinned HA response-only compare_afterrun, actual loaded rule/helper.

Synthetic Recorder rows are injected only at the significant-state executor.
The real native resolver and read-only service use exactly one presence anchor.
No household, real timer/number/light action, or suggestion is used.
"""
import argparse
import asyncio
from datetime import timedelta
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch
from aiohttp import ClientSession

from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_USER
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components import recorder
from homeassistant.components.network import network
from homeassistant.core import HomeAssistant,Context,SupportsResponse,callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.storage import Store
import probatio

from test_native_workspace_install_core import DOMAIN,ROOT,no_adapters,assert_disposable_modules

ANCHOR='binary_sensor.fixture_presence'
MOTION='binary_sensor.fixture_motion'
HELPER='input_number.fixture_afterrun'
TIMER='timer.fixture_afterrun'
RULE_KEY='pilot_fixture_afterrun'
PATH='action/0/choose/0/sequence/0'


async def run(expected_core):
    assert version('homeassistant')==expected_core
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-afterrun-action-core-') as directory:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(directory)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        # CI includes the checkout on PYTHONPATH. Core must load the
        # disposable package copied above, not the checkout namespace.
        sys.path.insert(0,directory)
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=HomeAssistant(directory);loader.async_setup(hass)
        start={'action':'timer.start','target':{'entity_id':TIMER},'data':{'duration':{'seconds':'{{ seconds }}'}}}
        def when(key):return [{'condition':'trigger','id':key}]
        doc={'id':RULE_KEY,'alias':'Fixture Afterrun Rule','mode':'restart',
            'triggers':[{'trigger':'state','entity_id':ANCHOR,'to':'off','id':'away'},
                        {'trigger':'state','entity_id':MOTION,'to':'on','id':'pulse'},
                        {'trigger':'event','event_type':'timer.finished','event_data':{'entity_id':TIMER},'id':'done'}],
            'variables':{'base':"{{ states('"+HELPER+"') | int }}",
                'seconds':"{{ base * 60 + (30 if is_state('"+MOTION+"', 'on') else 0) }}"},
            'actions':[{'choose':[{'conditions':when('away'),'sequence':[start]},
                                  {'conditions':when('done'),'sequence':[{'stop':'Fixture completed'}]}]},
                       {'if':when('pulse'),'then':[start]}]}
        lux_helper='input_number.fixture_rule_lux'
        lux_sensor='sensor.fixture_rule_lux'
        percent_helper='input_number.fixture_rule_percent'
        lux_doc={'id':'fixture_rule_lux','alias':'Fixture Rule Lux',
            'triggers':[{'trigger':'event','event_type':'pilot_rule_never_lux'}],
            'conditions':[{'condition':'numeric_state','entity_id':lux_sensor,'below':lux_helper}],
            'actions':[{'event':'pilot_rule_never_lux_action'}]}
        percent_doc={'id':'fixture_rule_percent','alias':'Fixture Rule Percent',
            'triggers':[{'trigger':'state','entity_id':percent_helper,'id':'target_changed'}],
            'actions':[{'event':'pilot_rule_never_percent_action'}]}
        config={'homeassistant':{'name':'Disposable R2 action','latitude':0,'longitude':0,'elevation':0,'time_zone':'UTC','unit_system':'metric'},
            'http':{'server_host':'127.0.0.1','server_port':port},'api':{},'websocket_api':{},'frontend':{},'config':{},
            DOMAIN:{'native_zones':True,'native_sidebar':False},
            'input_number':{'fixture_afterrun':{'min':5,'max':30,'step':1,'initial':10,'unit_of_measurement':'min'},
              'fixture_rule_lux':{'min':0,'max':200,'step':1,'initial':25,'unit_of_measurement':'lx'}},
            'timer':{'fixture_afterrun':{'duration':'00:10:00','restore':False}},'automation':[doc,lux_doc,percent_doc]}
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            admin=await hass.auth.async_create_user('Synthetic admin',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Synthetic reader',group_ids=[GROUP_ID_USER])
            # The reviewed percent-helper contract explicitly requires a
            # native storage-created (editable) InputNumber. YAML-created
            # input numbers advertise editable=False on both pinned Cores.
            # Use the same native authenticated create endpoint as the
            # existing protocol fixture, not a forged editable state.
            origin=f'http://127.0.0.1:{port}'
            refresh=await hass.auth.async_create_refresh_token(admin,client_id=origin+'/')
            token=hass.auth.async_create_access_token(refresh)
            async with ClientSession() as session,session.ws_connect(origin+'/api/websocket') as ws:
                assert (await ws.receive_json())['type']=='auth_required'
                await ws.send_json({'type':'auth','access_token':token})
                assert (await ws.receive_json())['type']=='auth_ok'
                await ws.send_json({'id':1,'type':'input_number/create','name':'Fixture Rule Percent',
                    'min':0,'max':100,'step':5,'initial':40,'unit_of_measurement':'%'})
                created=await ws.receive_json()
                assert created['success'],created
            await hass.async_block_till_done()
            percent_state=hass.states.get(percent_helper)
            assert percent_state and percent_state.attributes.get('editable') is True,percent_state
            assert float(percent_state.state)==40,percent_state
            registry=er.async_get(hass);labels=lr.async_get(hass)
            tag=labels.async_create('Fixture Afterrun').label_id;general=labels.async_create('Habitus Zone').label_id
            area=ar.async_get(hass).async_create('Fixture Afterrun',labels={tag})
            for entity,unique in ((ANCHOR,'fixture_presence'),(MOTION,'fixture_motion')):
                row=registry.async_get_or_create('binary_sensor','fixture',unique,suggested_object_id=entity.partition('.')[2])
                assert row.entity_id==entity
                registry.async_update_entity(entity,area_id=area.id,labels={tag,general} if entity==ANCHOR else {tag})
                hass.states.async_set(entity,'on' if entity==ANCHOR else 'off',{'device_class':'occupancy' if entity==ANCHOR else 'motion'})
            rule=registry.async_get_entity_id('automation','automation',RULE_KEY)
            assert all(registry.async_get(e) is not None for e in (rule,HELPER,TIMER))
            for entity in (rule,HELPER,TIMER):registry.async_update_entity(entity,area_id=area.id,labels={tag})
            control=labels.async_create('PilotSuite Control').label_id
            percent_role=labels.async_create('PilotSuite Light Target Percent').label_id
            assert control=='pilotsuite_control' and percent_role=='pilotsuite_light_target_percent'
            room=ar.async_get(hass).async_create('Fixture Afterrun subroom',labels={tag})
            lux_rule=registry.async_get_entity_id('automation','automation','fixture_rule_lux')
            percent_rule=registry.async_get_entity_id('automation','automation','fixture_rule_percent')
            sensor=registry.async_get_or_create('sensor','fixture','fixture_rule_lux',suggested_object_id='fixture_rule_lux')
            assert sensor.entity_id==lux_sensor
            registry.async_update_entity(lux_sensor,area_id=area.id,labels={tag})
            hass.states.async_set(lux_sensor,'20',{'device_class':'illuminance','unit_of_measurement':'lx'})
            registry.async_update_entity(lux_rule,area_id=area.id,labels={tag})
            registry.async_update_entity(lux_helper,area_id=area.id,labels={tag,control})
            registry.async_update_entity(percent_rule,area_id=room.id,labels={tag})
            registry.async_update_entity(percent_helper,area_id=room.id,labels={tag,control,percent_role})

            await hass.async_block_till_done()
            from custom_components.pilotsuite_single_action.native import current_afterrun,native_rule_context_snapshot
            assert_disposable_modules(Path(directory)/'custom_components'/DOMAIN,'','.native','.afterrun_trial_store')
            proof=current_afterrun(hass,admin,ANCHOR,rule,HELPER,PATH)
            assert proof and proof['baseline']==10 and proof['binding'][-1]==TIMER,proof
            assert hass.services.supports_response(DOMAIN,'compare_afterrun') is SupportsResponse.ONLY
            inputs={'anchor':ANCHOR,'rule':rule,'helper':HELPER,'path':PATH,'candidate':11}
            calls=[];actions=[];change=None
            @callback
            def listen(event):
                if event.data.get('domain') in ('timer','input_number','light','switch','scene','automation'):
                    actions.append(event.data)
            stop=hass.bus.async_listen('call_service',listen)
            assert hass.services.supports_response(DOMAIN,'get_zone_rule_context') is SupportsResponse.ONLY
            async def rule_context(selected,actor=admin.id,anchor=ANCHOR,parent=None):
                return await hass.services.async_call(DOMAIN,'get_zone_rule_context',{'anchor':anchor,'rule':selected},
                    blocking=True,return_response=True,context=Context(user_id=actor,parent_id=parent))
            for selected,helper,kind,value,unit in (
                (rule,HELPER,'afterrun_minutes',10,'min'),
                (lux_rule,lux_helper,'lux_condition',25,'lx'),
                (percent_rule,percent_helper,'percent_trigger',40,'%')):
                snapshot=native_rule_context_snapshot(hass,admin,ANCHOR,selected)
                assert snapshot is not None,('reviewed rule context not available',kind,selected)
                result=await rule_context(selected)
                assert result['status']=='configured' and result['coverage']=='reviewed_parameters_only' and result['enabled'] is True,result
                parameter,=result['parameters']
                assert (parameter['helper'],parameter['kind'],parameter['value'],parameter['unit'])==(helper,kind,value,unit),result
                assert not any(key in str(result) for key in ('config_revision','binding_revision','raw_config','history','context_id')),result
                if kind=='lux_condition':assert parameter['condition_sensor']==lux_sensor and parameter['condition_bound']=='below'
                if kind=='percent_trigger':assert parameter['role']=='state_trigger'
            for actor,selected,anchor in ((None,rule,ANCHOR),(reader.id,rule,ANCHOR),
                  (admin.id,lux_rule,'binary_sensor.foreign'),(admin.id,'automation.foreign',ANCHOR)):
                try:await rule_context(selected,actor,anchor)
                except HomeAssistantError:pass
                else:raise AssertionError('unauthorized rule context')
            try:await rule_context(rule,parent=Context().id)
            except HomeAssistantError:pass
            else:raise AssertionError('inherited human context treated as direct human')
            async with ClientSession() as session,session.ws_connect(origin+'/api/websocket') as ws:
                assert (await ws.receive_json())['type']=='auth_required'
                await ws.send_json({'type':'auth','access_token':token})
                assert (await ws.receive_json())['type']=='auth_ok'
                await ws.send_json({'id':1,'type':'call_service','domain':DOMAIN,'service':'get_zone_rule_context',
                    'service_data':{'anchor':ANCHOR,'rule':rule},'return_response':True})
                response=await ws.receive_json()
                assert response['success'] and response['result']['context']['parent_id'] is None,response
                assert response['result']['response']['rule']==rule,response
                # Existing authenticated metadata-only trial route, exact
                # native loaded helper and real Core Store (no helper service).
                trial_fields={key:inputs[key] for key in ('anchor','rule','helper','path')}
                serial=1
                async def trial(operation,legacy=False,**fields):
                    nonlocal serial
                    serial+=1
                    await ws.send_json({'id':serial,'type':DOMAIN+'/afterrun_trial',**trial_fields,
                                        'operation':operation,**({} if legacy else {'basis_protocol':1}),**fields})
                    answer=await ws.receive_json();assert answer['id']==serial,answer
                    return answer
                async def opened():
                    answer=await trial('open');assert answer['success'],answer
                    return answer['result']
                store=Store(hass,1,DOMAIN+'.afterrun_trials',private=False,read_only=True)
                old=await trial('open',legacy=True);assert old['success'] and old['result']=={'state':'basis_capability_required'},old
                first=await opened();basis=first['basis']
                assert not first['available'] and first['basis_protocol']==1 and basis['minutes']==10 and basis['grid']==[5,30,1],first
                assert not (await trial('start',legacy=True,candidate=11,days=2))['success'] # older App
                assert not (await trial('start',legacy=True,candidate=11,days=2,expected_basis=basis['digest']))['success']
                for invalid in (True,False,0,2,'1',None):
                    assert not (await trial('open',basis_protocol=invalid))['success']
                    assert not (await trial('start',candidate=11,days=2,expected_basis=basis['digest'],basis_protocol=invalid))['success']
                assert not (await trial('open',expected_basis=basis['digest']))['success']
                assert not (await trial('start',candidate=11,days=2,expected_basis='0'*64))['success']
                # Exact different session cannot reuse the old digest even
                # for the same administrator and unchanged helper.
                separate=await hass.auth.async_create_refresh_token(admin,client_id=origin+'/')
                async with session.ws_connect(origin+'/api/websocket') as other:
                    assert (await other.receive_json())['type']=='auth_required'
                    await other.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(separate)})
                    assert (await other.receive_json())['type']=='auth_ok'
                    await other.send_json({'id':1,'type':DOMAIN+'/afterrun_trial',**trial_fields,
                        'operation':'start','candidate':11,'days':2,'expected_basis':basis['digest'],'basis_protocol':1})
                    assert not (await other.receive_json())['success']
                attrs=hass.states.get(HELPER).attributes
                hass.states.async_set(HELPER,'12',attrs)
                assert not (await trial('start',candidate=11,days=2,expected_basis=basis['digest']))['success']
                hass.states.async_set(HELPER,'10',attrs)
                assert not (await trial('start',candidate=11,days=2,expected_basis=basis['digest']))['success'],'same value with changed reported UTC timestamp'
                basis=(await opened())['basis']
                registry.async_update_entity(MOTION,labels=set())
                assert not (await trial('start',candidate=11,days=2,expected_basis=basis['digest']))['success']
                registry.async_update_entity(MOTION,labels={tag})
                assert await store.async_load() is None,'invalidated or legacy attempts must not persist metadata'
                basis=(await opened())['basis'];expected=basis['digest']
                saved=await trial('start',candidate=11,days=2,expected_basis=expected)
                assert saved['success'] and saved['result']['baseline']==10 and saved['result']['candidate']==11,saved
                assert saved['result']['state']=='metadata_only' and saved['result']['applied'] is False
                assert saved['result']['observed_count']==0 and 'basis' not in saved['result'] and saved['result']['basis_protocol']==1
                legacy_active=await trial('open',legacy=True)
                assert legacy_active['success'] and legacy_active['result']=={k:v for k,v in saved['result'].items() if k!='basis_protocol'}
                before=await store.async_load();assert len(before['rows'])==1,before
                assert (await trial('start',candidate=11,days=2,expected_basis=expected))['result']==saved['result']
                assert not (await trial('start',candidate=11,days=3,expected_basis=expected))['success']
                assert await store.async_load()==before and hass.states.get(HELPER).state=='10'
                print(f'PASS genuine Core {expected_core}: current exact Nachlauf metadata basis, old client/session/stale timestamp/label denied without metadata, exact idempotent retry; no helper write')

            registry.async_update_entity(lux_helper,labels=set())
            try:await rule_context(lux_rule)
            except HomeAssistantError:pass
            else:raise AssertionError('revoked helper scope')
            registry.async_update_entity(lux_helper,labels={tag,control})
            # Inject a real fixture state change at the second authorization
            # await; the native service must discard the prior snapshot.
            from custom_components.pilotsuite_single_action import services as service_module
            original_scope=service_module._actor_scope
            attempts=0
            async def changed_scope(*args):
                nonlocal attempts
                attempts+=1
                if attempts==2:hass.states.async_set(lux_helper,'30',hass.states.get(lux_helper).attributes)
                return await original_scope(*args)
            with patch.object(service_module,'_actor_scope',side_effect=changed_scope):
                try:await rule_context(lux_rule)
                except HomeAssistantError:pass
                else:raise AssertionError('stale helper value returned')
            assert attempts==2
            hass.states.async_set(lux_helper,'25',hass.states.get(lux_helper).attributes)
            assert not actions,'rule context must not dispatch actions'

            async def recorder_executor(fn,h,start,end,entities,*args):
                assert set(entities)=={ANCHOR} and end-start==timedelta(hours=2)
                calls.append(tuple(entities))
                def row(minute,value,changed=None,restored=False):
                    dt=start+timedelta(minutes=minute)
                    return SimpleNamespace(entity_id=ANCHOR,state=value,last_updated=dt,
                        last_changed=dt if changed is None else start+timedelta(minutes=changed),
                        attributes={'device_class':'occupancy',**({'restored':True} if restored else {})})
                # Synthetic Recorder rows only; same-state changed last_changed
                # is a conservative continuity break, not inferred physical activity.
                data={ANCHOR:[row(-1,'on'),row(1,'off'),row(3,'off',changed=1),row(9,'on'),
                    row(10,'off'),row(11,'off'),row(11.5,'on'),
                    row(12,'off'),row(23,'on'),row(25,'off'),row(38,'on'),
                    row(40,'unknown'),row(41,'off'),row(42,'on',restored=True),row(43,'on'),row(44,'off')]}
                if change=='helper':
                    state=hass.states.get(HELPER)
                    hass.states.async_set(HELPER,'12',state.attributes)
                elif change=='scope':registry.async_update_entity(MOTION,labels=set())
                return data
            async def call(actor=admin.id,**overrides):
                return await hass.services.async_call(DOMAIN,'compare_afterrun',inputs|overrides,blocking=True,
                    return_response=True,context=Context(user_id=actor))
            with patch.object(recorder,'get_instance',return_value=SimpleNamespace(async_add_executor_job=recorder_executor)):
                result=await call()
                assert result['status']=='observed' and result['baseline']==10 and result['candidate']==11
                assert result['observed_return_gaps']==3 and result['known_gaps']==3 and result['initial_sample']
                assert result['coverage_confirmed'] is False and result['origin']=='unknown'
                assert [v['covered'] for v in result['variants']]==[1,1,1,2,2] and result['selected']['covered']==2
                assert not any(key in result for key in ('score','recommendation','timer','raw','config','replay'))
                assert len(calls)==1
                for actor,extra in ((None,{}),(reader.id,{}),(admin.id,{'helper':'input_number.foreign'}),
                    (admin.id,{'path':'action/1/then/9'}),(admin.id,{'candidate':True})):
                    try:await call(actor,**extra)
                    except (HomeAssistantError,probatio.Invalid):pass
                    else:raise AssertionError('unauthorized or invalid action returned data')
                assert len(calls)==1
                # A changed helper value, then changed timer-source membership,
                # invalidate the result while the exact Recorder read is in flight.
                change='helper'
                try:await call()
                except HomeAssistantError:pass
                else:raise AssertionError('stale helper exposed result')
                hass.states.async_set(HELPER,'10',hass.states.get(HELPER).attributes)
                change='scope'
                try:await call()
                except HomeAssistantError:pass
                else:raise AssertionError('revoked rule scope exposed result')
                assert len(calls)==3
                registry.async_update_entity(MOTION,labels={tag})
                # The actual scoped review reader sees identical Recorder
                # history, but no finite timer/action attestation. Do not
                # convert the observed intervals into a quality index.
                from custom_components.pilotsuite_single_action.afterrun_review import read_observed_native_review
                from custom_components.pilotsuite_single_action.afterrun_quality import QUALITY_EVIDENCE_READY
                assert QUALITY_EVIDENCE_READY is False
                change=None
                async def resolve(anchor,rule_id,helper,path):
                    return current_afterrun(hass,admin,anchor,rule_id,helper,path)
                review=await read_observed_native_review(hass,inputs,resolve=resolve,include_quality=True)
                observed=review['observed_return_gaps']
                assert observed['observed']==3 and observed['gaps']==3 and observed['initial_sample']
                assert [v['covered'] for v in observed['variants']]==[1,1,1,2,2] and observed['selected']['covered']==2
                assert review['quality']['status']=='evidence_source_unavailable'
                assert review['quality']['baseline'] is None and review['quality']['candidate'] is None
            await hass.async_block_till_done();stop()
            assert hass.states.get(TIMER).state=='idle' and not actions
        finally:
            try:await hass.async_stop()
            finally:sys.path.remove(directory)
    print(f'PASS genuine Core {expected_core} native compare_afterrun: exact loaded rule/helper, one Recorder anchor, no score/action, stale helper/scope denied')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--expected-core',choices=('2026.12.2','2026.12.3'),required=True)
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),60))

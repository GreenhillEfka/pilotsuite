"""Disposable true Core finite learning registration/lease smoke.

Tests normal production registration, with no forcing or monkeypatch of readiness.
Uses actual Core auth, config entry, WS, registry, Recorder and Store.
Default smoke starts/stops a genuine bounded observation early. Optional
--complete-window waits the entire production 900-second wall-clock window,
including one explicit inert fixture light command and a complete negative case.
"""
import argparse
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile
from time import monotonic
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from aiohttp import ClientSession
from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.network import network
from homeassistant.components.recorder import get_instance
from homeassistant.core import HomeAssistant, Context
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from homeassistant.helpers.storage import Store
from test_native_workspace_install_core import DOMAIN, ROOT, boot, choose_workspace, no_adapters


def exact_witness_connection(finite):
    """The active actor alone cannot prove the action's original connection."""
    from custom_components.pilotsuite_single_action.arrival_observation import Scope
    from custom_components.pilotsuite_single_action.manual_light_witnesses import ManualLightWitnesses
    here,other=object(),object()
    scope=Scope('same-actor','fixture-session','revision','binary_sensor.fixture',('light.fixture',))
    witnesses=finite.FiniteWitnesses(ManualLightWitnesses())
    witnesses.manager=SimpleNamespace(active=SimpleNamespace(scope=scope,connection=here),_allowed=lambda conn,wanted:conn is here and wanted==scope)
    start=datetime.now(timezone.utc);ctx=Context(user_id=scope.actor)
    receipt={'actor':scope.actor,'zone':scope.anchor,'entity':scope.lights[0],'context':ctx,'started':start}
    assert not witnesses.record_submitted(connection=other,**receipt)
    assert not witnesses.record_submitted(**receipt)
    assert witnesses.record_submitted(connection=here,**receipt)
    rows=witnesses.scoped_rows(actor=scope.actor,zone=scope.anchor,allowed_lights=frozenset(scope.lights),start=start,end=start+timedelta(seconds=1))
    assert len(rows)==1 and rows[0]['context_id']==ctx.id and 'session' not in rows[0]


async def run(expected_core,complete_window=False):
    assert version('homeassistant')==expected_core
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-finite-route-core-') as temp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(temp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=HomeAssistant(temp);loader.async_setup(hass)
        config={'homeassistant':{'name':'Disposable finite route','latitude':0,'longitude':0,'elevation':0,
            'time_zone':'UTC','unit_system':'metric'},'http':{'server_host':'127.0.0.1','server_port':port},
            'api':{},'websocket_api':{},'frontend':{},'config':{},
            'recorder':{'commit_interval':0,'auto_purge':False,'auto_repack':False}}
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            recorder=get_instance(hass);await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
            prompt=await choose_workspace(hass)
            assert prompt['type'] is FlowResultType.FORM
            from custom_components.pilotsuite_single_action import native_finite_learning as finite
            assert expected_core in finite.SUPPORTED_FINITE_CORE_VERSIONS
            if not complete_window:exact_witness_connection(finite)
            result=await hass.config_entries.flow.async_configure(prompt['flow_id'],{'confirm':True})
            assert result['type'] is FlowResultType.CREATE_ENTRY,result
            await hass.async_block_till_done()
            source=hass.data[DOMAIN]
            assert finite.finite_learning_supported(hass,source)
            assert not finite.finite_learning_supported(hass,source,core_version='2026.12.4')
            assert not finite.MOTION_PROPOSALS_READY
            admin=await hass.auth.async_create_user('Synthetic admin',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Synthetic reader',group_ids=[GROUP_ID_USER])
            labels=lr.async_get(hass);tag=labels.async_create('Fixture learning').label_id
            general=labels.async_create('Habitus Zone').label_id
            area=ar.async_get(hass).async_create('Fixture learning',labels={tag})
            registry=er.async_get(hass)
            anchor=registry.async_get_or_create('binary_sensor','fixture','learn_anchor',suggested_object_id='learn_anchor').entity_id
            calls=[]
            inert=None
            light_attrs={'supported_features':0}
            if complete_window:
                from homeassistant.components.light import LightEntity,ColorMode,DATA_COMPONENT
                class FixtureLight(LightEntity):
                    _attr_name='Fixture inert learning light'
                    _attr_unique_id='fixture_inert_learning_light'
                    _attr_supported_color_modes={ColorMode.ONOFF}
                    _attr_color_mode=ColorMode.ONOFF
                    _attr_is_on=False
                    _attr_should_poll=False
                    async def async_turn_on(self,**kwargs):
                        # Real HA light service dispatch to this inert local
                        # entity; the asynchronous effect follows submission.
                        calls.append(self._context.id)
                        await asyncio.sleep(.1)
                        self._attr_is_on=True;self.async_write_ha_state()
                    async def async_turn_off(self,**kwargs):
                        self._attr_is_on=False;self.async_write_ha_state()
                inert=FixtureLight()
                await hass.data[DATA_COMPONENT].async_add_entities([inert])
                await hass.async_block_till_done()
                light=inert.entity_id
                assert registry.async_get(light) is not None,light
            else:
                light=registry.async_get_or_create('light','fixture','learn_light',suggested_object_id='learn_light').entity_id
                hass.states.async_set(light,'off',light_attrs)
            registry.async_update_entity(anchor,area_id=area.id,labels={tag,general})
            registry.async_update_entity(light,area_id=area.id,labels={tag})
            # Inherited-only ordinary light may appear in inventory, but not
            # in finite consent roster. Keep genuine direct native membership.
            from homeassistant.helpers import device_registry as dr
            inherited_device=dr.async_get(hass).async_get_or_create(config_entry_id=source.workspace_entry_id,
                identifiers={('fixture','inherited_learning_device')},name='Fixture inherited only')
            dr.async_get(hass).async_update_device(inherited_device.id,labels={tag})
            inherited=registry.async_get_or_create('light','fixture','learn_inherited',suggested_object_id='learn_inherited',device_id=inherited_device.id).entity_id
            hass.states.async_set(inherited,'off',light_attrs)
            hass.states.async_set(anchor,'off',{'device_class':'occupancy'})
            await hass.async_block_till_done();await recorder.async_block_till_done()
            origin=f'http://127.0.0.1:{port}'
            async with ClientSession() as session:
                async def login(actor):
                    refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
                    ws=await session.ws_connect(origin+'/api/websocket')
                    assert (await ws.receive_json())['type']=='auth_required'
                    await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await ws.receive_json())['type']=='auth_ok'
                    return ws
                async def request(ws,ident,route='finite_learning',**args):
                    scope={} if route in {'review_grants','confirm_grants','confirm'} else {'anchor':anchor}
                    await ws.send_json({'id':ident,'type':DOMAIN+'/'+route,**scope,**args})
                    reply=await ws.receive_json();assert reply['id']==ident,reply
                    return reply
                async def ok(ws,ident,route='finite_learning',**args):
                    reply=await request(ws,ident,route,**args);assert reply['success'],reply
                    return reply['result']
                ws=await login(admin)
                try:
                    workspace=await ok(ws,1,'workspace',include_habitus_availability=True)
                    assert workspace.get('habitus_finite_learning') is True,workspace.keys()
                    assert inherited in {row['entity'] for row in workspace['members']}
                    assert inherited not in {row['entity'] for row in workspace['label_membership']['items']}
                    status=await ok(ws,2,operation='status');revision=status['revision']
                    assert status['status']=='available' and status['lights']==[light] and status['duration_seconds']==900
                    assert not (await request(ws,3,operation='start',revision=revision))['success']
                    assert not (await request(ws,4,operation='enroll',revision=revision,confirmed=False))['success']
                    status=await ok(ws,5,operation='enroll',revision=revision,confirmed=True)
                    assert status['status']=='enrolled' and status['summary']['windows']==0
                    assert 'observation_accounting' not in status['summary']
                    assert not (await request(ws,6,operation='start',revision='0'*64))['success']
                    enrolled_status=await ok(ws,7,operation='status')
                    accounting=enrolled_status['summary']['observation_accounting']
                    assert accounting['enrolled_lights']==1 and accounting['completed_windows']==accounting['accepted_arrival_episodes']==0,accounting
                    assert accounting['continuous_coverage']==accounting['performance_quality']=='unavailable'
                    assert 'score' not in accounting and 'recommend' not in accounting
                    if complete_window:
                        grant=await ok(ws,20,'review_grants',anchors=[anchor])
                        assert {r['action'] for r in grant['rows'] if r['entity']==light}=={'turn_on','turn_off'} and {r['entity'] for r in grant['rows']}<={light,inherited},grant['rows']
                        assert (await ok(ws,21,'confirm_grants',proof=grant['proof']))['status']=='granted'
                    ident=100
                    opened=monotonic()
                    started=await ok(ws,ident,operation='start',revision=revision)
                    assert started['status']=='observing' and started['summary']['windows']==0
                    if complete_window:
                        # Fixture state transitions are real Core events and
                        # persisted by its real SQLite Recorder. Only the
                        # single explicitly confirmed light command is manual.
                        end=datetime.fromisoformat(started['ends_at'])
                        print(f'Core {expected_core}: full window started; end={end.isoformat()}',flush=True)
                        async def step(entity,value):
                            attrs={'device_class':'occupancy'} if entity==anchor else light_attrs
                            if entity==light:
                                assert value=='off';await inert.async_turn_off()
                            else:hass.states.async_set(entity,value,attrs)
                            await hass.async_block_till_done()
                        await asyncio.sleep(.2);await step(anchor,'on')
                        inspected=await ok(ws,101,'inspect',entity=light)
                        assert inspected['value']=='off' and set(inspected['actions'])=={'turn_on','turn_off'},inspected['actions']
                        plan=await ok(ws,102,'preview',entity=light,revision=inspected['revision'],reported=inspected['reported'],action='turn_on')
                        receipt=await ok(ws,103,'confirm',proof=plan['proof'])
                        assert receipt['status']=='submitted',receipt['status']
                        await hass.async_block_till_done()
                        assert len(calls)==1 and hass.states.get(light).state=='on' and hass.states.get(light).context.id==calls[0]
                        print(f'Core {expected_core}: actual accepted inert light, exact effect confirmed',flush=True)
                        # Core WebSocketResponse has a 55s transport heartbeat.
                        # aiohttp only processes incoming ping frames while it
                        # receives. Unlike a browser, a sleeping test client
                        # will not process them. Use Core's official ping/pong
                        # command on the same connection at 30s intervals;
                        # no learning status polling or lease mutation.
                        next_id=104
                        async def heartbeat():
                            nonlocal next_id
                            await ws.send_json({'id':next_id,'type':'ping'})
                            answer=await ws.receive_json()
                            assert answer=={'id':next_id,'type':'pong'},answer
                            next_id+=1
                        await asyncio.sleep(31);await heartbeat();await step(anchor,'off');await step(light,'off')
                        await step(anchor,'on');await asyncio.sleep(31);await heartbeat();await step(anchor,'off')
                        await recorder.async_block_till_done()
                        print(f'Core {expected_core}: two complete arrival candidates (one witnessed / one no action); awaiting real window end with transport heartbeat only',flush=True)
                        remaining=(end-datetime.now(timezone.utc)).total_seconds()
                        assert remaining>0
                        while remaining>0:
                            await asyncio.sleep(min(30,remaining+1))
                            await heartbeat()
                            remaining=(end-datetime.now(timezone.utc)).total_seconds()
                        report=None
                        for _ in range(10):
                            report=await ok(ws,next_id,operation='status');next_id+=1
                            if report['status']!='observing':break
                            await asyncio.sleep(.5)
                        assert monotonic()-opened>=900,monotonic()-opened
                        assert report['status']=='enrolled',report
                        summary=report['summary']
                        assert summary['windows']==1 and summary['episodes']==2,summary
                        accounting=summary['observation_accounting']
                        assert accounting['completed_windows']==1 and accounting['accepted_arrival_episodes']==2,accounting
                        assert accounting['utc_day_allocated_episodes']+accounting['utc_day_unallocated_episodes']==2
                        assert accounting['continuous_coverage']==accounting['performance_quality']=='unavailable'
                        assert summary['per_light']==[{'entity':light,'attested_manual_arrivals':1}],summary
                        review=summary['review']['lights'][0]
                        assert review['manual']==1 and review['no_action']==1 and review['qualified_observations']==2
                        assert review['recommend'] is False and review['pattern_quality']['score'] is None
                        raw=await Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True).async_load()
                        [derived]=raw['profiles'].values()
                        assert derived['windows']==1 and derived['episodes']==2 and derived['lights']=={light:1}
                        assert set(derived)=={'enrolled','lights','windows','episodes','last_end','review'}
                        print(f'Core {expected_core}: genuine elapsed={monotonic()-opened:.2f}s; durable windows=1, arrivals=2, witnessed=1, no_action=1; quality withheld',flush=True)
                        # Cancelled/withdrawn windows must not change the durable denominator.
                        assert (await ok(ws,next_id,operation='start',revision=revision))['status']=='observing'
                        ident=next_id+1
                    else:
                        # Real socket close invalidates the run. The same
                        # authorized actor reconnects with a new session;
                        # persisted consent is not a replay of observation.
                        await ws.close();await hass.async_block_till_done()
                        ws=await login(admin)
                        reopened=await ok(ws,1,operation='status')
                        assert reopened['status']=='enrolled' and reopened['summary']['windows']==reopened['summary']['episodes']==0,reopened
                        assert reopened['revision']==revision
                        assert reopened['summary']['observation_accounting']['accepted_arrival_episodes']==0,reopened
                        assert (await ok(ws,2,operation='start',revision=revision))['status']=='observing'
                        ident=3
                    stopped=await ok(ws,ident,operation='stop',revision=revision)
                    expected_episodes=2 if complete_window else 0
                    expected_windows=1 if complete_window else 0
                    assert stopped['status']=='enrolled' and stopped['summary']['episodes']==expected_episodes
                    assert (await ok(ws,ident+1,operation='start',revision=revision))['status']=='observing'
                    registry.async_update_entity(light,labels=set());await hass.async_block_till_done()
                    assert not (await request(ws,ident+2,operation='status'))['success']
                    registry.async_update_entity(light,labels={tag});await hass.async_block_till_done()
                    assert (await ok(ws,ident+3,operation='status'))['status']=='incomplete'
                    assert (await ok(ws,ident+4,operation='start',revision=revision))['status']=='observing'
                    # No status request between loss and restoration: the real
                    # Core registry event itself must invalidate the window.
                    registry.async_update_entity(light,labels=set())
                    registry.async_update_entity(light,labels={tag})
                    await hass.async_block_till_done()
                    assert (await ok(ws,ident+5,operation='status'))['status']=='incomplete'
                    revoked=await ok(ws,ident+6,operation='revoke',revision=revision,confirmed=True)
                    assert revoked['status']=='available' and revoked['summary']['windows']==expected_windows
                    assert 'observation_accounting' not in revoked['summary']
                    after_revoke=await ok(ws,ident+7,operation='status')
                    assert 'observation_accounting' not in after_revoke['summary']
                    assert not (await request(ws,ident+8,operation='start',revision=revision))['success']
                    reader_ws=await login(reader)
                    try:assert not (await request(reader_ws,1,operation='status'))['success']
                    finally:await reader_ws.close()
                    assert hass.states.get(light).state=='off'
                    raw=await Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True).async_load()
                    assert len(raw['profiles'])==1 and all(row['episodes']==expected_episodes and row['windows']==expected_windows and row['enrolled'] is False for row in raw['profiles'].values())
                    assert len(calls)==int(complete_window)
                    if not complete_window:
                        # Re-enroll and start deliberately, then remove the whole
                        # native workspace while active. Core still owns route
                        # lifecycle but the revoked original source cannot serve.
                        re_enrolled=await ok(ws,ident+9,operation='enroll',revision=revision,confirmed=True)
                        assert re_enrolled['status']=='incomplete' and re_enrolled['summary']['windows']==0 and re_enrolled['summary']['episodes']==0
                        assert (await ok(ws,ident+10,operation='start',revision=revision))['status']=='observing'
                        await hass.config_entries.async_remove(source.workspace_entry_id)
                        await hass.async_block_till_done()
                        assert source.workspace_revoked and not source._serving()
                        assert not (await request(ws,ident+11,operation='status'))['success']
                        raw=await Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True).async_load()
                        assert all(row['episodes']==row['windows']==0 for row in raw['profiles'].values())
                finally:await ws.close()
        finally:await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: normal finite route, actual admin auth, consent, explicit 15m start, stop, stale scope, revoke'+('; genuine full-window durable denominator, exactly one explicit inert fixture command' if complete_window else ' and same-actor reconnect cannot replay observation; no learning/action'))


async def legacy_gate(expected_core):
    with tempfile.TemporaryDirectory(prefix='ps-finite-legacy-gate-') as temp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(temp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=await boot(temp,yaml_owned=True,port=port)
        try:
            from custom_components.pilotsuite_single_action import native_finite_learning as finite
            assert not finite.finite_learning_supported(hass,hass.data[DOMAIN])
            actor=await hass.auth.async_create_user('Synthetic legacy admin',group_ids=[GROUP_ID_ADMIN])
            origin=f'http://127.0.0.1:{port}'
            refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
            async with ClientSession() as session,session.ws_connect(origin+'/api/websocket') as ws:
                assert (await ws.receive_json())['type']=='auth_required'
                await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                assert (await ws.receive_json())['type']=='auth_ok'
                await ws.send_json({'id':1,'type':DOMAIN+'/finite_learning','anchor':'binary_sensor.fixture','operation':'status'})
                reply=await ws.receive_json()
                assert not reply['success'] and reply['error']['code']=='unknown_command',reply
        finally:await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: YAML-owned native workspace does not register finite learning route')


async def main(args):
    await run(args.expected_core,args.complete_window)
    if not args.complete_window:await legacy_gate(args.expected_core)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--expected-core',required=True)
    parser.add_argument('--complete-window',action='store_true')
    args=parser.parse_args()
    asyncio.run(asyncio.wait_for(main(args),990 if args.complete_window else 90))

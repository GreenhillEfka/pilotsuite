"""Genuine disposable Core test; dormant candidate enabled only inside this process."""
import argparse
import asyncio
from datetime import timedelta
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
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
import probatio

from test_native_workspace_install_core import DOMAIN,ROOT,no_adapters

ANCHOR='binary_sensor.fixture_presence'
MOTION='binary_sensor.fixture_motion'
HELPER='input_number.fixture_afterrun'
TIMER='timer.fixture_afterrun'
RULE_KEY='pilot_fixture_afterrun'
PATH='action/0/choose/0/sequence/0'


async def run(expected_core,*,multi=False,start_only=False,short_minus_two=False):
    assert version('homeassistant')==expected_core
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-afterrun-action-core-') as directory:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(directory)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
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
        baseline=5 if multi else 7 if short_minus_two else 10
        window_seconds=1095 if multi else 20 if short_minus_two else 3
        config={'homeassistant':{'name':'Disposable R2 action','latitude':0,'longitude':0,'elevation':0,'time_zone':'UTC','unit_system':'metric'},
            'http':{'server_host':'127.0.0.1','server_port':port},'api':{},'websocket_api':{},'frontend':{},'config':{},
            DOMAIN:{'native_zones':True,'native_sidebar':False},
            'input_number':{'fixture_afterrun':{'min':5,'max':30,'step':1,'initial':baseline,'unit_of_measurement':'min'}},
            'timer':{'fixture_afterrun':{'duration':f'00:{baseline:02}:00','restore':False}},'automation':[doc],
            'recorder':{'commit_interval':0,'auto_purge':False,'auto_repack':False}}
        from custom_components.pilotsuite_single_action import afterrun_paired_horizon as paired
        assert paired.SERVER_WINDOW_SECONDS==3600
        # Disposable fixture only: a short fixed server window proves
        # scheduling and seal boundaries, not completed long timer horizons.
        window_patch=patch.object(paired,'SERVER_WINDOW_SECONDS',window_seconds);window_patch.start()
        try:
            from custom_components.pilotsuite_single_action import native_afterrun_activation as activation
            assert activation.DEPARTURE_OBSERVATION_READY is False
            observed=[]
            if short_minus_two:
                from custom_components.pilotsuite_single_action import native_afterrun_departures as departures
                original_start=departures.start_departure_observation
                async def capture_actual(*args,**kwargs):
                    result=await original_start(*args,**kwargs)
                    observed.append(result);return result
                # Registration captures the actual function in a closure.
                # Test-only capture returns it unchanged, never synthesizes evidence.
                with patch.object(activation,'DEPARTURE_OBSERVATION_READY',True),patch.object(departures,'start_departure_observation',side_effect=capture_actual):
                    assert await async_from_config_dict(config,hass) is hass
            else:
                with patch.object(activation,'DEPARTURE_OBSERVATION_READY',True):
                    assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            await hass.auth.async_create_user('Synthetic fixture owner',group_ids=[GROUP_ID_ADMIN])
            admin=await hass.auth.async_create_user('Synthetic admin',group_ids=[GROUP_ID_ADMIN])
            assert not admin.is_owner
            reader=await hass.auth.async_create_user('Synthetic reader',group_ids=[GROUP_ID_USER])
            origin=f'http://127.0.0.1:{port}'
            actual_recorder=recorder.get_instance(hass)
            await asyncio.wait_for(actual_recorder.async_recorder_ready.wait(),10)
            registry=er.async_get(hass);labels=lr.async_get(hass)
            tag=labels.async_create('Fixture Afterrun').label_id;general=labels.async_create('Habitus Zone').label_id
            area=ar.async_get(hass).async_create('Fixture Afterrun',labels={tag})
            for entity,unique in ((ANCHOR,'fixture_presence'),(MOTION,'fixture_motion')):
                row=registry.async_get_or_create('binary_sensor','fixture',unique,suggested_object_id=entity.partition('.')[2])
                assert row.entity_id==entity
                registry.async_update_entity(entity,area_id=area.id,labels={tag,general} if entity==ANCHOR else {tag})
                hass.states.async_set(entity,'on' if entity==ANCHOR else 'off',{'device_class':'occupancy' if entity==ANCHOR else 'motion'})
            rule=registry.async_get_entity_id('automation','automation',RULE_KEY)
            for entity in (rule,HELPER,TIMER):registry.async_update_entity(entity,area_id=area.id,labels={tag})
            from custom_components.pilotsuite_single_action.afterrun_guard_choices import ROLES
            selection={}
            for n,(role,label) in enumerate(ROLES.items()):
                created=labels.async_create(label).label_id
                assert created==label
                guard=registry.async_get_or_create('binary_sensor','fixture','afterrun_guard_'+str(n)).entity_id
                registry.async_update_entity(guard,area_id=area.id,labels={tag,label})
                hass.states.async_set(guard,'off')
                selection[role]={'entity':guard,'clear_when':'off'}
            await hass.async_block_till_done();await actual_recorder.async_block_till_done()
            from custom_components.pilotsuite_single_action.native import current_afterrun
            proof=current_afterrun(hass,admin,ANCHOR,rule,HELPER,PATH)
            assert proof and proof['baseline']==baseline and proof['binding'][-1]==TIMER,proof
            scope={'anchor':ANCHOR,'rule':rule,'helper':HELPER,'path':PATH}
            actions=[]
            @callback
            def listen(event):
                if event.data.get('domain') in ('timer','input_number','light','switch','scene','automation'):
                    actions.append(event.data)
            unsub=hass.bus.async_listen('call_service',listen)
            async with ClientSession() as session:
                async def login(actor):
                    refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
                    channel=await session.ws_connect(origin+'/api/websocket')
                    assert (await channel.receive_json())['type']=='auth_required'
                    await channel.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await channel.receive_json())['type']=='auth_ok'
                    return channel,refresh
                channels=[];ident=0
                async def connect(actor):
                    ws,refresh=await login(actor);channels.append(ws);return ws,refresh
                async def call(ws,op,route='afterrun_departure_candidate',**extra):
                    nonlocal ident
                    ident+=1
                    await ws.send_json({'id':ident,'type':DOMAIN+'/'+route,'operation':op,**scope,**extra})
                    result=await ws.receive_json()
                    assert result['id']==ident,result
                    return result['result'] if result['success'] else None
                async def prepare(ws):
                    result=await call(ws,'prepare',candidate=baseline+1)
                    assert result and result['status']=='confirmation_required' and not result['active'],result
                    assert result['variants']==([6,7] if multi else [8,9,11,12]) and result['window_seconds']==window_seconds,result
                    return result['proof']
                async def start(ws,token):
                    result=await call(ws,'start',proof=token,confirmed=True)
                    assert result and result['status']=='observing' and not result['quality_available'],result
                    return result['proof']
                async def review(ws):
                    result=await call(ws,'preview','afterrun_guard_review',selection=selection)
                    assert result and result['status']=='review_only',result
                    confirmed=await call(ws,'confirm','afterrun_guard_review',proof=result['proof'],confirmed=True)
                    assert confirmed=={'status':'review_only','active':False},confirmed
                async def run_multi(owner):
                    # Lower bound for two disjoint 5 minute baseline, +2
                    # minute legal variant and 120s common tail is 1080s.
                    # Never shorten or overlap these two real opportunities.
                    from datetime import datetime,timezone
                    from time import monotonic
                    from homeassistant.components.automation.const import EVENT_AUTOMATION_TRIGGERED
                    from homeassistant.components.trace.util import async_get_trace
                    from custom_components.pilotsuite_single_action.afterrun_evidence import exact_timer_start
                    starts=[];finishes=[]
                    @callback
                    def rule_started(event):
                        if event.data.get('entity_id')==rule:starts.append(event)
                    @callback
                    def timer_finished(event):
                        if event.data.get('entity_id')==TIMER:finishes.append(event)
                    remove_run=hass.bus.async_listen(EVENT_AUTOMATION_TRIGGERED,rule_started)
                    remove_end=hass.bus.async_listen('timer.finished',timer_finished)
                    try:
                        await review(owner)
                        started=monotonic()
                        active=await start(owner,await prepare(owner))
                        async def ping():
                            nonlocal ident
                            ident+=1
                            await owner.send_json({'id':ident,'type':'ping'})
                            assert (await owner.receive_json())=={'id':ident,'type':'pong'}
                        async def wait_until(target):
                            while monotonic()<target:
                                await asyncio.sleep(min(20,max(0,target-monotonic())))
                                await ping()
                        async def departure(expected):
                            hass.states.async_set(ANCHOR,'off',{'device_class':'occupancy'})
                            cause=hass.states.get(ANCHOR).context.id
                            for _ in range(50):
                                await asyncio.sleep(.1)
                                matched=[event for event in starts if event.context.parent_id==cause]
                                if len(matched)==1 and hass.states.get(TIMER).state=='active':break
                            assert len(matched)==1 and hass.states.get(TIMER).state=='active',(
                                expected,len(starts),len(matched),hass.states.get(TIMER).state)
                            await hass.async_block_till_done()
                            raw=await async_get_trace(hass,'automation.'+proof['native_rule_id'],matched[0].data['run_id'])
                            timing=exact_timer_start(raw,timer=TIMER,baseline=5,expected_path=proof['path'])
                            assert timing and timing[1]==300,timing
                            deadline=datetime.fromisoformat(hass.states.get(TIMER).attributes['finishes_at']).timestamp()
                            assert 298<=deadline-timing[0]<=302
                            offset=monotonic()-(datetime.now(timezone.utc).timestamp()-timing[0])
                            return offset
                        first=await departure(1)
                        assert first-started<8
                        print('START genuine first actual 300s timer, fixed 1095s server window, all legal variants 6/7min',flush=True)
                        if start_only:
                            assert await call(owner,'cancel',proof=active)=={'status':'cancelled','active':False}
                            print('PASS genuine multi-opportunity fixture start only; no completed cohort or counts',flush=True)
                            return
                        await wait_until(first+390)
                        assert len(finishes)==1 and hass.states.get(TIMER).state=='idle',finishes
                        hass.states.async_set(ANCHOR,'on',{'device_class':'occupancy'})
                        await hass.async_block_till_done()
                        print('RETURN first opportunity ~390s; after 5/6min, before 7min',flush=True)
                        await wait_until(first+545)
                        second=await departure(2)
                        assert second-first>540 and second-started+540<1095
                        print('START second genuine independent opportunity >540s after first; no return planned',flush=True)
                        await wait_until(started+1105)
                        assert len(finishes)==2 and hass.states.get(TIMER).state=='idle'
                        assert hass.states.get(ANCHOR).state=='off' and hass.states.get(HELPER).state in ('5','5.0')
                        result=await call(owner,'finish',proof=active)
                        assert result and result['status']=='accounted',result
                        accounting=result['accounting'];common=accounting['common_horizons']
                        assert accounting['recorder_reconciled'] and accounting['trace_verified']==2 and accounting['departures']==2
                        assert common['status']=='common_horizons_complete_action_scope_unproven',common
                        assert (common['departures'],common['resolved'],common['returns'],common['no_observed_return_within_horizon'])==(2,2,1,1),common
                        assert common['variants']==[6,7] and common['window_seconds']==1095,common
                        assert common['counts']==[
                            {'minutes':5,'observed_returns_before_delay':0,'observed_returns_after_delay':1},
                            {'minutes':6,'observed_returns_before_delay':0,'observed_returns_after_delay':1},
                            {'minutes':7,'observed_returns_before_delay':1,'observed_returns_after_delay':0}],common
                        assert not common['quality_available'] and not common['action_scope_complete']
                        assert not accounting['quality_available'] and await call(owner,'finish',proof=active) is None
                        assert [(action['domain'],action['service']) for action in actions]==[('timer','start'),('timer','start')],actions
                        print(f'PASS genuine wall-clock two distinct all-variant opportunities in {monotonic()-started:.1f}s, completed common denominator, exact Recorder, no score or recommendation',flush=True)
                    finally:
                        remove_run();remove_end()
                async def run_short_minus_two(owner):
                    # Only actual disposable original rule/timer are driven.
                    # The 20s observer is a deliberately incomplete short
                    # probe; never claim a calibrated seven-minute cohort.
                    from datetime import datetime,timezone
                    from time import monotonic
                    from homeassistant.components.automation.const import EVENT_AUTOMATION_TRIGGERED
                    from homeassistant.components.trace.util import async_get_trace
                    from custom_components.pilotsuite_single_action.afterrun_evidence import exact_timer_start
                    from custom_components.pilotsuite_single_action.afterrun_quality import QUALITY_EVIDENCE_READY
                    assert QUALITY_EVIDENCE_READY is False and activation.DEPARTURE_OBSERVATION_READY is False
                    assert proof['baseline']==7 and proof['grid']==(5,30,1)
                    original_helper=hass.states.get(HELPER)
                    original_rule=registry.async_get(rule);original_timer=registry.async_get(TIMER)
                    starts=[];finishes=[]
                    @callback
                    def rule_started(event):
                        if event.data.get('entity_id')==rule:starts.append(event)
                    @callback
                    def timer_finished(event):
                        if event.data.get('entity_id')==TIMER:finishes.append(event)
                    remove_run=hass.bus.async_listen(EVENT_AUTOMATION_TRIGGERED,rule_started)
                    remove_end=hass.bus.async_listen('timer.finished',timer_finished)
                    try:
                        await review(owner)
                        prepared=await call(owner,'prepare',candidate=5)
                        assert prepared and prepared['status']=='confirmation_required' and not prepared['active'],prepared
                        assert prepared['baseline']==7 and prepared['candidate']==5 and prepared['variants']==[5,6,8,9] and prepared['window_seconds']==20
                        assert prepared['quality_available'] is False
                        assert not actions and hass.states.get(TIMER).state=='idle'
                        active=await start(owner,prepared['proof'])
                        observer,=observed;assert observer and observer.is_current()
                        assert not actions and hass.states.get(HELPER) is original_helper
                        started=monotonic()
                        # A real departure executes the existing HA rule, not
                        # the chosen minus-two comparison value.
                        hass.states.async_set(ANCHOR,'off',{'device_class':'occupancy'})
                        cause=hass.states.get(ANCHOR).context.id
                        async def wait_run(parent,count):
                            for _ in range(50):
                                await asyncio.sleep(.075)
                                matched=[event for event in starts if event.context.parent_id==parent]
                                if len(matched)==1 and len(actions)>=count:break
                            assert len(matched)==1 and len(actions)>=count, (starts,actions)
                            await hass.async_block_till_done()
                            raw=await async_get_trace(hass,'automation.'+proof['native_rule_id'],matched[0].data['run_id'])
                            return matched[0],raw
                        first,raw=await wait_run(cause,1)
                        timing=exact_timer_start(raw,timer=TIMER,baseline=7,expected_path=proof['path'])
                        assert timing and timing[1]==420,timing
                        first_deadline=datetime.fromisoformat(hass.states.get(TIMER).attributes['finishes_at']).timestamp()
                        assert 418<=first_deadline-timing[0]<=422 and hass.states.get(TIMER).state=='active'
                        assert observer.is_current() and not finishes
                        print('START genuine baseline 7 min / candidate 5 min, original HA trace 420s; no candidate apply',flush=True)
                        # The new ledger correctly retains a real return. It
                        # must not silently transform a retrigger into a fresh
                        # independent full-horizon departure or make a score.
                        hass.states.async_set(ANCHOR,'on',{'device_class':'occupancy'})
                        await hass.async_block_till_done();assert observer.is_current() and not finishes
                        assert datetime.now(timezone.utc).timestamp()<first_deadline
                        hass.states.async_set(MOTION,'on',{'device_class':'motion'})
                        pulse=hass.states.get(MOTION).context.id
                        second,raw=await wait_run(pulse,2)
                        retrigger=exact_timer_start(raw,timer=TIMER,baseline=7,expected_path='action/1/then/0')
                        assert retrigger and retrigger[1]==450 and second.context.id!=first.context.id,retrigger
                        assert datetime.now(timezone.utc).timestamp()<first_deadline and monotonic()-started<10
                        assert not observer.is_current(),'real original timer retrigger failed to invalidate observer'
                        assert await call(owner,'finish',proof=active) is None
                        assert await call(owner,'finish',proof=active) is None
                        assert not finishes and hass.states.get(TIMER).state=='active'
                        assert hass.states.get(HELPER) is original_helper and float(original_helper.state)==7
                        assert registry.async_get(rule) is original_rule and registry.async_get(TIMER) is original_timer
                        assert current_afterrun(hass,admin,ANCHOR,rule,HELPER,PATH)==proof
                        assert [(action['domain'],action['service']) for action in actions]==[('timer','start'),('timer','start')],actions
                        print(f'PASS genuine Core {expected_core}: baseline7 grid[5,30,1] / ±1·2, selected−2, exact original timer/helper unchanged, real early return retained, retrigger before natural deadline invalidated, no cohort/score/candidate apply',flush=True)
                    finally:
                        remove_run();remove_end()
                try:
                    owner,owner_token=await connect(admin);other,_=await connect(admin);read_only,_=await connect(reader)
                    if short_minus_two:
                        await run_short_minus_two(owner)
                        return
                    if multi:
                        await run_multi(owner)
                        return
                    assert await call(owner,'prepare',candidate=11) is None
                    assert await call(read_only,'prepare',candidate=11) is None
                    await review(owner)
                    assert (await call(owner,'status','afterrun_guard_review'))['active'] is False
                    ticket=await prepare(owner)
                    assert await call(other,'start',proof=ticket,confirmed=True) is None
                    assert await call(owner,'start',proof=ticket,confirmed=False) is None
                    assert await call(owner,'start',proof=ticket,confirmed=True) is None
                    ticket=await prepare(owner)
                    active=await start(owner,ticket)
                    assert await call(owner,'start',proof=ticket,confirmed=True) is None
                    assert await call(other,'finish',proof=active) is None
                    # Early client finish cannot manufacture a denominator.
                    assert await call(owner,'finish',proof=active) is None
                    assert await call(owner,'finish',proof=active) is None
                    active=await start(owner,await prepare(owner))
                    # The server seals independently at its fixed endpoint.
                    await asyncio.sleep(9) # beyond the endpoint's +5s seal tolerance
                    result=await call(owner,'finish',proof=active)
                    assert result and result['accounting']['recorder_reconciled'] and not result['accounting']['quality_available'],result
                    common=result['accounting']['common_horizons']
                    assert common['variants']==[8,9,11,12] and common['window_seconds']==3 and common['departures']==0,common
                    assert common['status']=='incomplete_common_horizons' and common['counts'] is None,common
                    assert await call(owner,'finish',proof=active) is None
                    ticket=await prepare(owner)
                    guard=next(iter(selection.values()))['entity']
                    original=registry.async_get(guard).labels
                    registry.async_update_entity(guard,labels={tag})
                    assert await call(owner,'start',proof=ticket,confirmed=True) is None
                    registry.async_update_entity(guard,labels=original)
                    active=await start(owner,await prepare(owner))
                    registry.async_update_entity(guard,labels={tag})
                    assert await call(owner,'finish',proof=active) is None
                    registry.async_update_entity(guard,labels=original)
                    ticket=await prepare(owner)
                    state=hass.states.get(HELPER)
                    hass.states.async_set(HELPER,'12',state.attributes)
                    assert await call(owner,'start',proof=ticket,confirmed=True) is None
                    hass.states.async_set(HELPER,'10',state.attributes)
                    await hass.async_block_till_done();await actual_recorder.async_block_till_done()
                    active=await start(owner,await prepare(owner))
                    await owner.close()
                    await hass.async_block_till_done()
                    # Another authentic session can start only with its own new explicit ticket.
                    active=await start(other,await prepare(other))
                    assert await call(other,'cancel',proof=active)=={'status':'cancelled','active':False}
                    active=await start(other,await prepare(other))
                    hass.auth.async_remove_refresh_token(owner_token)
                    # Revoking a different token cannot grant or revoke another session.
                    assert await call(other,'cancel',proof=active)=={'status':'cancelled','active':False}
                    revoked,revoked_token=await connect(admin)
                    active=await start(revoked,await prepare(revoked))
                    hass.auth.async_remove_refresh_token(revoked_token)
                    await hass.async_block_till_done()
                    active=await start(other,await prepare(other))
                    assert await call(other,'cancel',proof=active)=={'status':'cancelled','active':False}
                    active=await start(other,await prepare(other))
                    await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_USER])
                    assert await call(other,'finish',proof=active) is None
                    await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN])
                    await hass.async_block_till_done()
                    # Actor update event invalidates immediately, even after role restoration.
                    restored,_=await connect(admin)
                    active=await start(restored,await prepare(restored))
                    assert await call(restored,'cancel',proof=active)=={'status':'cancelled','active':False}
                    ticket=await prepare(restored)
                    registry.async_update_entity(MOTION,labels=set())
                    assert await call(restored,'start',proof=ticket,confirmed=True) is None
                    registry.async_update_entity(MOTION,labels={tag})
                    assert not actions,actions
                finally:
                    for channel in channels:await channel.close()
                    unsub()
        finally:
            window_patch.stop()
            await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: private afterrun activation, current native guarded review, exact actor/session and explicit once-only consent, no household commands')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--expected-core',choices=('2026.12.2','2026.12.3'),required=True)
    group=parser.add_mutually_exclusive_group()
    group.add_argument('--multi-opportunity',action='store_true',help='optional genuine 1095s server window; never ordinary CI')
    group.add_argument('--multi-start-only',action='store_true',help='actual first 300s timer start only; no completed cohort claim')
    group.add_argument('--short-minus-two',action='store_true',help='optional genuine baseline7 candidate5 early return/retrigger; no full timer horizon or production activation')
    args=parser.parse_args()
    asyncio.run(asyncio.wait_for(run(args.expected_core,multi=args.multi_opportunity or args.multi_start_only,
                                    start_only=args.multi_start_only,short_minus_two=args.short_minus_two),1200 if args.multi_opportunity else 60))

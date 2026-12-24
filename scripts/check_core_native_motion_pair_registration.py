"""Genuine native-config-entry pair qualification, not product readiness.

Only an explicitly selected disposable copied integration has its readiness
constant enabled. The committed product stays off. No fabricated time,
Recorder rows or household actions. --complete-window waits 900 real seconds.
"""
import argparse
import asyncio
import json
from secrets import token_urlsafe
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import sys
import tempfile
from time import monotonic

from aiohttp import ClientSession
from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.network import network
from homeassistant.components.recorder import get_instance
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant, Context
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from homeassistant.helpers.storage import Store
from test_native_workspace_install_core import DOMAIN, ROOT, choose_workspace, no_adapters, assert_disposable_modules


async def run(expected_core, complete, extra_boundaries=False, browser_probe=False, full_browser=False):
    assert version('homeassistant') == expected_core
    original=ROOT/'custom_components'/DOMAIN/'native_motion_proposal_source.py'
    data=original.read_bytes();marker=b'MOTION_PROPOSALS_READY=False'
    assert data.count(marker)==1
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-motion-pair-') as temp:
        copied=Path(temp)/'custom_components'/DOMAIN
        shutil.copytree(original.parent,copied,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        # Enable only the readiness gate of this disposable candidate. This is
        # expressly a qualification probe, not proof of deployed readiness.
        (copied/original.name).write_bytes(data.replace(marker,b'MOTION_PROPOSALS_READY=True'))
        sys.path.insert(0,temp)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=HomeAssistant(temp);loader.async_setup(hass)
        config={'homeassistant':{'name':'Disposable motion pair qualification','latitude':0,'longitude':0,'elevation':0,
            'time_zone':'UTC','unit_system':'metric'},'http':{'server_host':'127.0.0.1','server_port':port},
            'api':{},'websocket_api':{},'frontend':{},'config':{},
            'recorder':{'commit_interval':0,'auto_purge':False,'auto_repack':False}}
        if full_browser:
            config['light']={}
            config['scene']=[{'id':'route_arrival','name':'Route arrival fixture',
                              'entities':{'light.chain_fixture':{'state':'on','color_mode':'onoff'}}}]
            config['automation']=[{'id':'route_existing','alias':'Route existing fixture',
                'triggers':[{'trigger':'event','event_type':'isolated_route_never_fired'}],
                'actions':[{'action':'scene.turn_on','target':{'entity_id':'scene.route_arrival_fixture'}}]}]
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            recorder=get_instance(hass);await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
            prompt=await choose_workspace(hass)
            assert prompt['type'] is FlowResultType.FORM
            from custom_components.pilotsuite_single_action import native_finite_learning as finite
            assert finite.MOTION_PROPOSALS_READY is True
            result=await hass.config_entries.flow.async_configure(prompt['flow_id'],{'confirm':True})
            assert result['type'] is FlowResultType.CREATE_ENTRY,result
            await hass.async_block_till_done()
            assert_disposable_modules(copied,'','.native_finite_learning','.native_motion_proposal_source')
            assert finite.finite_learning_supported(hass,hass.data[DOMAIN])
            if extra_boundaries:
                owner=await hass.auth.async_create_user('Synthetic fixture owner',group_ids=[GROUP_ID_ADMIN])
                assert owner.is_owner
            admin=await hass.auth.async_create_user('Synthetic route administrator',group_ids=[GROUP_ID_ADMIN])
            if extra_boundaries:assert admin.is_admin and not admin.is_owner
            reader=await hass.auth.async_create_user('Synthetic route reader',group_ids=[GROUP_ID_USER])
            pair=('binary_sensor.route_anchor_a','binary_sensor.route_anchor_b')
            sensors=('binary_sensor.route_motion_a','binary_sensor.route_motion_b')
            registry,areas,labels=er.async_get(hass),ar.async_get(hass),lr.async_get(hass)
            marker_id=labels.async_create(name='Habitus Zone').label_id
            assert marker_id=='habitus_zone'
            tags=[];zone_areas=[]
            for i,(anchor,motion) in enumerate(zip(pair,sensors,strict=True)):
                tag=labels.async_create(name=f'Synthetic route zone {i}').label_id;tags.append(tag)
                area=areas.async_create(f'Synthetic route zone {i}',labels={tag}).id;zone_areas.append(area)
                for key,kind in ((anchor,'occupancy'),(motion,'motion')):
                    entry=registry.async_get_or_create('binary_sensor','route_fixture',key,
                        suggested_object_id=key.split('.',1)[1],original_device_class=kind)
                    assert entry.entity_id==key
                    registry.async_update_entity(key,area_id=area,labels={marker_id,tag} if key==anchor else {tag})
                    hass.states.async_set(key,'off',{'device_class':kind})
            if full_browser:
                from homeassistant.components.light import LightEntity,ColorMode,DATA_COMPONENT
                from custom_components.pilotsuite_single_action.scene_scope import native_scene
                from custom_components.pilotsuite_single_action.native import CONTROL_LABEL
                class ChainFixtureLight(LightEntity):
                    _attr_name='Chain fixture'
                    _attr_unique_id='chain_fixture'
                    _attr_supported_color_modes={ColorMode.ONOFF}
                    _attr_color_mode=ColorMode.ONOFF
                    _attr_is_on=False
                    _attr_should_poll=False
                    async def async_turn_on(self,**kwargs):raise AssertionError('No fixture light action permitted')
                    async def async_turn_off(self,**kwargs):raise AssertionError('No fixture light action permitted')
                inert=ChainFixtureLight()
                await hass.data[DATA_COMPONENT].async_add_entities([inert])
                await hass.async_block_till_done()
                leaf=inert.entity_id;assert leaf=='light.chain_fixture' and registry.async_get(leaf)
                fixture_scene='scene.route_arrival_fixture';fixture_rule='automation.route_existing_fixture'
                assert registry.async_get(fixture_scene) and registry.async_get(fixture_rule)
                control=labels.async_create(name='PilotSuite Control').label_id
                scene_label=labels.async_create(name='PilotSuite Zone Scene').label_id
                assert control==CONTROL_LABEL and scene_label=='pilotsuite_zone_scene'
                registry.async_update_entity(leaf,area_id=zone_areas[1],labels={tags[1],control})
                registry.async_update_entity(fixture_scene,area_id=zone_areas[1],labels={tags[1],control,scene_label})
                registry.async_update_entity(fixture_rule,area_id=zone_areas[1],labels={tags[1]})
                await hass.async_block_till_done()
                scene_binding=native_scene(hass,pair[1],fixture_scene,admin)
                assert scene_binding and scene_binding[2]==(leaf,),scene_binding
                assert hass.states.get(fixture_rule).attributes.get('id')=='route_existing'
            await hass.async_block_till_done();await recorder.async_block_till_done()
            calls=[];remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append({'data':event.data,'time':monotonic(),'context':event.context.id,'actor':event.context.user_id,'parent':event.context.parent_id}))
            origin=f'http://127.0.0.1:{port}'
            async with ClientSession() as session:
                async def login(actor):
                    refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
                    ws=await session.ws_connect(origin+'/api/websocket')
                    assert (await ws.receive_json())['type']=='auth_required'
                    await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await ws.receive_json())['type']=='auth_ok'
                    return ws,refresh.id
                ident=0
                async def request(ws,operation,**args):
                    nonlocal ident
                    ident+=1
                    await ws.send_json({'id':ident,'type':DOMAIN+'/finite_learning','anchor':pair[0],
                        'peer':pair[1],'operation':operation,**args})
                    answer=await ws.receive_json();assert answer['id']==ident,answer
                    return answer
                async def ok(ws,operation,**args):
                    answer=await request(ws,operation,**args);assert answer['success'],answer
                    return answer['result']
                ws,session_id=await login(admin);other,other_id=await login(admin);read_ws,reader_id=await login(reader)
                try:
                    assert session_id!=other_id
                    # Core 2026.12 migrates this nondefault loopback YAML HTTP
                    # port into a pending configuration with a five-minute
                    # rollback/restart timer. Confirm only the verified *test*
                    # endpoint through its official authenticated WS route.
                    async def http_config(kind):
                        nonlocal ident
                        ident+=1;await ws.send_json({'id':ident,'type':kind})
                        reply=await ws.receive_json();assert reply['id']==ident and reply['success'],reply
                        return reply.get('result')
                    pending=await http_config('http/config')
                    assert pending['active_config_type']=='pending' and pending['revert_at'],pending
                    assert pending['pending']['server_host']==['127.0.0.1'] and pending['pending']['server_port']==port,pending
                    await http_config('http/config/promote')
                    stable=await http_config('http/config')
                    assert stable['active_config_type']=='stable' and stable['pending'] is None and stable['revert_at'] is None,stable
                    assert stable['stable']['server_host']==['127.0.0.1'] and stable['stable']['server_port']==port,stable
                    print(f'Core {expected_core}: verified disposable HTTP endpoint promoted; no scheduled rollback',flush=True)
                    if browser_probe:
                        provider=next(p for p in hass.auth.auth_providers if p.type=='homeassistant')
                        username='isolated-motion-webkit';password=token_urlsafe(24)
                        await provider.async_add_auth(username,password)
                        credential=await provider.async_get_or_create_credentials({'username':username})
                        await hass.auth.async_link_user(admin,credential)
                        if (onboarding:=hass.data.get('onboarding')) is not None:onboarding.onboarded=True
                        def reply(payload):print('PILOTSUITE_PROTOCOL:'+json.dumps(payload),flush=True)
                        reply({'port':port,'version':expected_core,'browser':{'username':username,'password':password},
                               'pair':pair,'sensors':sensors,**({'scene':fixture_scene,'rule':fixture_rule,'leaf':leaf} if full_browser else {})})
                        contexts=[];observed=False
                        while line:=await asyncio.to_thread(sys.stdin.readline):
                            operation=json.loads(line)
                            if operation=={'operation':'stop'}:break
                            if full_browser and operation=={'operation':'observe'}:
                                assert not observed
                                observed=True;opened=monotonic()
                                async def pulse(key):
                                    await asyncio.sleep(.075);hass.states.async_set(key,'on',{'device_class':'motion'});await hass.async_block_till_done()
                                    await asyncio.sleep(.075);hass.states.async_set(key,'off',{'device_class':'motion'});await hass.async_block_till_done()
                                for key in (sensors[0],sensors[1],sensors[0],sensors[1],sensors[0]):await pulse(key)
                                await asyncio.sleep(62)
                                for key in (sensors[1],sensors[0],sensors[1],sensors[0],sensors[1],sensors[0],sensors[0]):await pulse(key)
                                while (remaining:=905-(monotonic()-opened))>0:await asyncio.sleep(min(30,remaining))
                                await recorder.async_block_till_done();await hass.async_block_till_done()
                                reply({'observed':True,'seconds':int(monotonic()-opened)})
                            elif full_browser and operation=={'operation':'audit-complete'}:
                                raw=await Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True).async_load()
                                [row]=raw['profiles'].values();review=row['review']
                                assert row['windows']==1 and row['enrolled'] is True and review['status']=='reconciled_observation',row
                                assert all(p['observed_follows']>=3 and p['distinct_minute_bins']>=2 for p in review['proposals']),review
                                assert any(p['counterexamples'] for p in review['proposals']),review
                                assert set((p['from'],p['to']) for p in review['proposals'])=={(pair[0],pair[1]),(pair[1],pair[0])},review
                                assert not calls,calls
                                assert hass.states.get(leaf).state=='off' and hass.states.get(pair[1]).state=='off'
                                assert original.read_bytes()==data
                                assert native_scene(hass,pair[1],fixture_scene,admin)[0]==scene_binding[0]
                                reply({'audit_complete':True,'windows':row['windows'],'proposals':len(review['proposals']),'services':len(calls)})
                            elif not full_browser and operation=={'operation':'interrupt'}:
                                for service in ('disable','enable'):
                                    context=Context();contexts.append(('recorder',service,context.id))
                                    await hass.services.async_call('recorder',service,blocking=True,context=context)
                                    await hass.async_block_till_done()
                                    assert recorder.enabled is (service=='enable')
                                reply({'interrupted':True,'recorder_enabled':recorder.enabled})
                            elif not full_browser and operation=={'operation':'audit'}:
                                raw=await Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True).async_load()
                                [row]=raw['profiles'].values()
                                assert row['windows']==0 and row['enrolled'] is False and row['review'] is None,row
                                assert sorted((event['data']['domain'],event['data']['service'],event['context']) for event in calls)==sorted(contexts),calls
                                assert original.read_bytes()==data
                                reply({'audit':True,'windows':row['windows'],'enrolled':row['enrolled'],'review':row['review'],
                                       'recorder_controls':len(contexts),'other_services':0})
                            else:raise AssertionError(operation)
                        return
                    status=await ok(ws,'status');revision=status['revision']
                    assert status['kind']=='route' and status['status']=='available' and status['pair']==list(pair) and status['sensors']==list(sensors) and status['duration_seconds']==900,status
                    assert not (await request(read_ws,'status'))['success']
                    assert not (await request(ws,'status',peer=pair[0]))['success']
                    assert not (await request(ws,'start',revision=revision))['success']
                    assert not (await request(ws,'enroll',revision=revision,confirmed=False))['success']
                    enrolled=await ok(ws,'enroll',revision=revision,confirmed=True)
                    assert enrolled['status']=='enrolled' and enrolled['summary']['windows']==0
                    assert not (await request(ws,'start',revision='0'*64))['success']
                    opened=monotonic();started=await ok(ws,'start',revision=revision)
                    assert started['status']=='observing' and started['summary']['windows']==0
                    end=datetime.fromisoformat(started['ends_at'])
                    assert 899 <= (end-datetime.now(timezone.utc)).total_seconds() <= 900
                    assert (await ok(other,'status'))['status']=='enrolled'
                    assert not (await request(other,'start',revision=revision))['success']
                    assert (await ok(ws,'status'))['status']=='observing'
                    print(f'Core {expected_core}: normal config-entry, real two-zone WS enrollment and 900s start; other session cannot start',flush=True)
                    async def heartbeat():
                        nonlocal ident
                        ident+=1;await ws.send_json({'id':ident,'type':'ping'})
                        assert await ws.receive_json()=={'id':ident,'type':'pong'}
                    async def pulse(key):
                        await asyncio.sleep(.075);hass.states.async_set(key,'on',{'device_class':'motion'});await hass.async_block_till_done()
                        await asyncio.sleep(.075);hass.states.async_set(key,'off',{'device_class':'motion'});await hass.async_block_till_done()
                    if complete:
                        for key in (sensors[0],sensors[1],sensors[0],sensors[1],sensors[0]):await pulse(key)
                        await asyncio.sleep(31);await heartbeat();await asyncio.sleep(31);await heartbeat()
                        for key in (sensors[1],sensors[0],sensors[1],sensors[0],sensors[1],sensors[0],sensors[0]):await pulse(key)
                        # Complete uncensored no-next interval. Keep the actual
                        # originating WS alive; no accelerated time/finish call.
                        while (remaining:=(end-datetime.now(timezone.utc)).total_seconds()+.75)>0:
                            await asyncio.sleep(min(30,remaining));await heartbeat()
                        for _ in range(10):
                            report=await ok(ws,'status')
                            if report['status']!='observing':break
                            await asyncio.sleep(.5)
                        assert monotonic()-opened>=900 and report['status']=='enrolled',report
                        review=report['summary']['review']
                        assert report['summary']['windows']==1 and review['status']=='reconciled_observation',report
                        assert all(row['observed_follows']>=3 and row['distinct_minute_bins']>=2 for row in review['proposals']),review
                        assert any(row['counterexamples'] for row in review['proposals']),review
                        print(f'Core {expected_core}: complete genuine 900-second reconciled route pair, both directional repetitions and counterexamples',flush=True)
                        assert (await ok(ws,'start',revision=revision))['status']=='observing'
                    windows=int(complete)
                    # Even if the label is restored before a status read,
                    # the original observation is invalidated on registry event.
                    registry.async_update_entity(sensors[0],labels=set())
                    registry.async_update_entity(sensors[0],labels={tags[0]})
                    await hass.async_block_till_done()
                    invalid=await ok(ws,'status')
                    assert invalid['status']=='incomplete' and invalid['summary']['windows']==windows and invalid['summary']['review'] is None,invalid
                    assert (await ok(ws,'start',revision=revision))['status']=='observing'
                    await ws.close();await hass.async_block_till_done();ws,session_id2=await login(admin)
                    assert session_id2!=session_id
                    reopened=await ok(ws,'status');assert reopened['status']=='enrolled' and reopened['summary']['windows']==windows and reopened['summary']['review'] is None,reopened
                    expected_services=[]
                    if extra_boundaries:
                        # Short independent negative cases; no observation is
                        # allowed to contribute any durable result. Only the
                        # deliberately invoked isolated Recorder controls are
                        # allowed service calls in this optional probe.
                        assert (await ok(ws,'start',revision=revision))['status']=='observing'
                        revoked_token=hass.auth.async_get_refresh_token(session_id2)
                        assert revoked_token is not None
                        hass.auth.async_remove_refresh_token(revoked_token)
                        await hass.async_block_till_done()
                        # No explicit close of the revoked connection before
                        # this assertion. The other still-authorized session
                        # can only start if the original active lease is gone.
                        assert (await ok(other,'start',revision=revision))['status']=='observing'
                        assert (await ok(other,'stop',revision=revision))['status']!='observing'
                        assert hass.auth.async_get_refresh_token(session_id2) is None
                        await ws.close();ws,session_id2=await login(admin)
                        token_status=await ok(ws,'status')
                        assert token_status['status']!='observing' and token_status['summary']['windows']==windows and token_status['summary']['review'] is None,token_status
                        assert (await ok(ws,'start',revision=revision))['status']=='observing'
                        await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_USER]);await hass.async_block_till_done()
                        assert not admin.is_admin
                        assert not (await request(ws,'status'))['success']
                        await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN]);await hass.async_block_till_done()
                        assert (await ok(other,'start',revision=revision))['status']=='observing','role loss invalidates original active lease before connection is closed'
                        assert (await ok(other,'stop',revision=revision))['status']!='observing'
                        await ws.close();ws,session_id2=await login(admin)
                        role_status=await ok(ws,'status')
                        assert role_status['status']!='observing' and role_status['summary']['windows']==windows and role_status['summary']['review'] is None,role_status
                        assert (await ok(ws,'start',revision=revision))['status']=='observing'
                        for service in ('disable','enable'):
                            context=Context()
                            expected_services.append(('recorder',service,context.id))
                            await hass.services.async_call('recorder',service,blocking=True,context=context)
                            await hass.async_block_till_done()
                            assert recorder.enabled is (service=='enable')
                        interrupted=await ok(ws,'status')
                        assert interrupted['status']=='incomplete' and interrupted['summary']['windows']==windows and interrupted['summary']['review'] is None,interrupted
                        print(f'Core {expected_core}: active token revocation, admin-role change, Recorder control, no completed window',flush=True)
                    assert (await ok(ws,'start',revision=revision))['status']=='observing'
                    revoked=await ok(ws,'revoke',revision=revision,confirmed=True)
                    assert revoked['status']=='available' and revoked['summary']['windows']==windows and revoked['summary']['review'] is None,revoked
                    assert not (await request(ws,'start',revision=revision))['success']
                    raw=await Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True).async_load()
                    [row]=raw['profiles'].values();assert set(row)=={'kind','enrolled','pair','windows','last_end','blocked','review'} and row['windows']==windows and row['enrolled'] is False
                    assert all(key not in repr(raw) for key in (*sensors,session_id,other_id,reader_id,session_id2))
                    # Callback scheduling order is not authority. Match each
                    # exact fixture-originated context once; nothing else.
                    assert sorted((row['data']['domain'],row['data']['service'],row['context']) for row in calls)==sorted(expected_services),calls
                finally:
                    await ws.close();await other.close();await read_ws.close();remove()
        finally:
            await hass.async_stop();sys.path.remove(temp)
    assert original.read_bytes()==data
    print(f'PASS genuine Core {expected_core}: normal pair boundary, exact consent/revocation/reconnect; '+('only two explicit fixture Recorder controls, no actuation' if extra_boundaries else 'zero services')+'; '+('full 900s Recorder window' if complete else 'smoke only, no completed window'),flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--expected-core',required=True,choices=('2026.12.2','2026.12.3'));parser.add_argument('--complete-window',action='store_true')
    parser.add_argument('--extra-boundaries',action='store_true');parser.add_argument('--browser-probe',action='store_true');parser.add_argument('--browser-complete-handover',action='store_true');args=parser.parse_args()
    assert sum((args.complete_window,args.extra_boundaries,args.browser_probe))<=1,'separate full zero-service witness from short Recorder control tests'
    assert not args.browser_complete_handover or args.browser_probe
    asyncio.run(asyncio.wait_for(run(args.expected_core,args.complete_window,args.extra_boundaries,args.browser_probe,args.browser_complete_handover),1080 if args.browser_complete_handover else 990 if args.complete_window else 180 if args.browser_probe else 90))

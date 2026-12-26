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
import sys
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


async def duration_fixture(hass,recorder,source,admin,reader,ws,login,ok,anchor,light,registry,tag,general,copied,port,expected_core):
    """Test-only private purpose owner: no product caller or persisted grant.

    The test's separate purpose lease owns lifecycle invalidation, not the
    disabled source seam by itself. All authority/transport and observations
    are genuine isolated Core; the purpose grant is explicitly fixture-local.
    """
    from homeassistant.auth import EVENT_USER_UPDATED,EVENT_USER_REMOVED
    from homeassistant.auth.const import GROUP_ID_READ_ONLY
    from homeassistant.auth.models import TOKEN_TYPE_NORMAL,User
    from homeassistant.auth.permissions.const import CAT_ENTITIES
    from aiohttp import WSMsgType
    from homeassistant.const import EVENT_CALL_SERVICE,EVENT_CORE_CONFIG_UPDATE
    from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED
    from homeassistant.core import callback
    from homeassistant.helpers.dispatcher import async_dispatcher_connect
    from time import time
    from custom_components.pilotsuite_single_action.arrival_observation import Scope,Episode
    from custom_components.pilotsuite_single_action.manual_light_witnesses import ManualLightWitnesses
    from custom_components.pilotsuite_single_action.native_reconciled_arrivals import start_reconciled_arrivals
    from custom_components.pilotsuite_single_action.presence_civil_hours import DurationPurpose,CompletedArrivalWindow
    from custom_components.pilotsuite_single_action.native import current
    from custom_components.pilotsuite_single_action.native_workspace_entry import is_workspace_entry
    from test_native_workspace_install_core import assert_disposable_modules
    assert_disposable_modules(copied,'','.native_finite_learning','.native_reconciled_arrivals','.presence_civil_hours')
    workspace_id=source.workspace_entry_id
    workspace=hass.config_entries.async_get_entry(workspace_id)
    assert is_workspace_entry(workspace) and hass.config.time_zone=='UTC'
    store=Store(hass,1,DOMAIN+'.finite_learning',private=True,read_only=True)
    assert await store.async_load() is None
    calls=[]
    remove_calls=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data.get('domain','?')))
    pending=[]
    ident=20000
    active_client=ws
    stock_group=await hass.auth.async_get_group(GROUP_ID_ADMIN)
    assert stock_group is not None and stock_group.system_generated
    assert not admin.is_owner and admin.id!=reader.id
    # This fixture proves the observable stock admin contract only. Direct
    # in-place private ACL mutations/expiry-setting ABA have no complete Core
    # event hook; no operational duration grant is implemented here.
    def stock_admin(principal):
        return (type(principal) is User and not principal.is_owner and principal.is_active
                and not principal.system_generated and principal.is_admin
                and len(principal.groups)==1 and principal.groups[0] is stock_group
                and stock_group.policy=={CAT_ENTITIES:True})
    assert stock_admin(admin)
    auth_events=(EVENT_USER_UPDATED,EVENT_USER_REMOVED)
    def auth_listener_counts():
        listeners=hass.bus.async_listeners()
        return tuple(listeners.get(event,0) for event in auth_events)
    baseline_auth_listeners=auth_listener_counts()

    async def stock_request(client,kind):
        nonlocal ident
        ident+=1
        await client.send_json({'id':ident,'type':kind})
        reply=await client.receive_json()
        assert reply['id']==ident and reply['success'],reply
        return reply.get('result')
    async def prove_stable_http(client):
        config=await stock_request(client,'http/config')
        if config['active_config_type']=='pending':
            assert config['pending']['server_host']==['127.0.0.1'] and config['pending']['server_port']==port
            await stock_request(client,'http/config/promote')
            config=await stock_request(client,'http/config')
        assert config['active_config_type']=='stable' and config['pending'] is None and config['revert_at'] is None
        assert config['stable']['server_host']==['127.0.0.1'] and config['stable']['server_port']==port

    async def actual_status(client):
        # Temporary pass-through only to identify the actual authenticated
        # server-side ActiveConnection for the private fixture purpose owner.
        # No auth replacement, no new route and no production wrapper persists.
        nonlocal ident
        seen=[]
        original=source._principal
        async def capture(connection):
            principal=await original(connection)
            if principal is not None and principal.id==admin.id:seen.append(connection)
            return principal
        source._principal=capture
        try:
            ident+=1
            reply=await ok(client,ident,operation='status')
        finally:source._principal=original
        assert seen and all(connection is seen[0] for connection in seen)
        connection=seen[0]
        principal=await original(connection)
        assert principal is not None and principal.id==admin.id and principal.is_admin
        assert reply['status']=='available' and reply['duration_seconds']==900 and reply['lights']==[light]
        assert 'duration' not in reply and 'summary' not in reply
        scope=Scope(admin.id,connection.refresh_token_id,reply['revision'],anchor,(light,))
        return connection,scope

    async def open_cut(client,grant=True,*,supported_stock=True):
        connection,scope=await actual_status(client)
        owner=registry.async_get(anchor)
        leaf=registry.async_get(light)
        binding=current(hass,anchor,light)[0]
        purpose=DurationPurpose(scope,workspace_id,owner.id,hass.config.time_zone)
        assert purpose.matches(scope)
        token=hass.auth.async_get_refresh_token(connection.refresh_token_id)
        assert token is not None and token.user.id==admin.id and token.token_type==TOKEN_TYPE_NORMAL
        initial_expiry=token.expire_at
        assert initial_expiry is not None and initial_expiry>time()+910
        cohort=None
        live=True
        opted_in=grant
        removers=[]
        reasons=[]
        subscription_key=('fixture-duration-purpose',id(purpose))

        @callback
        def withdraw(reason):
            nonlocal live
            if not live:return
            live=False
            reasons.append(reason)
            if cohort is not None:cohort.cancel()

        @callback
        def disconnected():
            withdraw('disconnect')
        @callback
        def actor_changed(event):
            if event.data.get('user_id')==scope.actor:withdraw('actor')
        @callback
        def registry_changed(event):
            # Revoke any selected anchor/leaf registry edit without relying
            # on a later read; restoration cannot re-admit the old cut.
            if event.data.get('entity_id') in (anchor,light):withdraw('registry')
        @callback
        def timezone_changed(event):
            if 'time_zone' in event.data:withdraw('timezone')
        @callback
        def workspace_changed(_change,entry):
            if entry.entry_id==workspace_id:withdraw('workspace')

        def same_scope(candidate):
            if not live or candidate!=scope:return False
            try:
                current_token=hass.auth.async_get_refresh_token(connection.refresh_token_id)
                principal=current_token.user if current_token else None
                if (current_token is not token or connection.refresh_token_id!=scope.session or connection.user.id!=scope.actor
                        or current_token.token_type!=TOKEN_TYPE_NORMAL or current_token.expire_at is None or current_token.expire_at<=time()
                        or principal.id!=scope.actor or not stock_admin(principal)
                        or current_token.expire_at<initial_expiry
                        or not source._active() or hass.config_entries.async_get_entry(workspace_id) is not workspace
                        or not is_workspace_entry(workspace)
                        or registry.async_get(anchor) is not owner or registry.async_get(light) is not leaf
                        or not all(principal.permissions.check_entity(entity,'read') for entity in (anchor,light))
                        or not principal.permissions.check_entity(light,'control')
                        or current(hass,anchor,light)[0]!=binding):
                    withdraw('scope');return False
                hass.auth.async_validate_refresh_token(current_token,connection.remote)
                return True
            except Exception:
                withdraw('scope');return False

        def purpose_lease(candidate):
            if (not opted_in or candidate is not purpose or hass.config.time_zone!=purpose.timezone_name
                    or not same_scope(scope)):
                withdraw('purpose');return False
            return live

        def set_consent(value):
            nonlocal opted_in
            opted_in=value
            if not value:withdraw('consent')

        def cleanup():
            nonlocal live
            live=False
            if cohort is not None:cohort.cancel()
            for remove in removers:remove()
            removers.clear()
            if connection.subscriptions.get(subscription_key) is disconnected:
                connection.subscriptions.pop(subscription_key)

        connection.subscriptions[subscription_key]=disconnected
        removers.extend([hass.bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED,registry_changed),
            hass.bus.async_listen(EVENT_CORE_CONFIG_UPDATE,timezone_changed),
            async_dispatcher_connect(hass,SIGNAL_CONFIG_ENTRY_CHANGED,workspace_changed),
            *(hass.bus.async_listen(event,actor_changed) for event in auth_events)])
        try:
            await recorder.async_block_till_done()
            cohort=start_reconciled_arrivals(hass,scope,opted_in=True,still_authorized=same_scope,
                witnesses=ManualLightWitnesses(),duration_purpose=purpose,duration_lease=purpose_lease)
            if grant and supported_stock:
                assert cohort is not None and cohort.end-cohort.start==timedelta(seconds=900)
                assert purpose_lease(purpose)
            else:assert cohort is None and reasons==(['purpose'] if not grant else ['scope'])
            return SimpleNamespace(cohort=cohort,purpose=purpose,lease=purpose_lease,consent=set_consent,
                                   cleanup=cleanup,reasons=reasons,scope=scope)
        except BaseException:
            cleanup();raise

    async def withdrawn(cut,reason):
        assert cut.reasons and cut.reasons[0]==reason,cut.reasons
        assert not cut.lease(cut.purpose)
        assert await cut.cohort.finish() is None  # immediate, then recheck after actual endpoint below
        pending.append((reason,cut.cohort))
        cut.cleanup()
        assert auth_listener_counts()==baseline_auth_listeners

    try:
        await prove_stable_http(active_client)
        denied=await open_cut(active_client,grant=False);denied.cleanup()
        assert auth_listener_counts()==baseline_auth_listeners
        # An admin with additional groups is outside this exact stock-only
        # purpose contract, even though the ordinary native admin path works.
        try:
            await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN,GROUP_ID_READ_ONLY])
            assert admin.is_admin and not stock_admin(admin)
            assert admin.permissions.check_entity(light,'control')
            denied=await open_cut(active_client,supported_stock=False);denied.cleanup()
            assert auth_listener_counts()==baseline_auth_listeners
        finally:
            await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN])
        assert stock_admin(admin)

        cut=await open_cut(active_client)
        unchanged={entity:hass.states.get(entity) for entity in (anchor,light)}
        # Unrelated stock user event must not invalidate this exact actor.
        old_name=reader.name
        try:
            await hass.auth.async_update_user(reader,name='Fixture unrelated update')
            assert cut.lease(cut.purpose) and not cut.reasons
        finally:await hass.auth.async_update_user(reader,name=old_name)
        assert cut.lease(cut.purpose) and not cut.reasons
        original_connection,original_scope=await actual_status(active_client)
        try:
            # Genuine stock role and ACL loss; no anchor/leaf edge, no
            # synthetic event, no direct mutation of auth-store objects.
            await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_READ_ONLY])
            assert not admin.is_admin and admin.permissions.check_entity(anchor,'read')
            assert not admin.permissions.check_entity(light,'control')
            assert cut.reasons==['actor'] and not cut.lease(cut.purpose)
        finally:await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN])
        assert stock_admin(admin) and admin.permissions.check_entity(light,'control')
        restored_connection,restored_scope=await actual_status(active_client)
        assert restored_connection is original_connection and restored_scope==original_scope==cut.scope
        assert all(hass.states.get(entity) is state for entity,state in unchanged.items())
        await withdrawn(cut,'actor')

        cut=await open_cut(active_client)
        revoked_session=cut.scope.session
        revoked_token=hass.auth.async_get_refresh_token(revoked_session)
        assert revoked_token is not None
        hass.auth.async_remove_refresh_token(revoked_token)
        assert hass.auth.async_get_refresh_token(revoked_session) is None
        # Stock transport's own revoke callback closes the exact socket.
        # No separate auth callback, forced client-close or token restore.
        message=await active_client.receive(timeout=10)
        assert message.type in (WSMsgType.CLOSE,WSMsgType.CLOSED,WSMsgType.CLOSING),message.type
        await hass.async_block_till_done()
        await withdrawn(cut,'disconnect')
        await active_client.close()
        active_client=await login(admin)
        _,new_scope=await actual_status(active_client)
        assert new_scope.actor==admin.id and new_scope.session!=revoked_session
        print(f'Core {expected_core}: stock role/ACL revoke-restore irreversibly denied despite exact restored scope; other actor unaffected; actual token removed and stock socket closed; unsupported extra policy denied',flush=True)
        cut=await open_cut(active_client)
        cut.consent(False);cut.consent(True)
        await withdrawn(cut,'consent')

        cut=await open_cut(active_client)
        old_session=cut.scope.session
        await active_client.close();await hass.async_block_till_done()
        await withdrawn(cut,'disconnect')
        active_client=await login(admin)
        new_connection,new_scope=await actual_status(active_client)
        assert new_scope.session!=old_session and new_scope.actor==admin.id

        cut=await open_cut(active_client)
        # Actual registry event and restoration before a single anchor edge.
        registry.async_update_entity(anchor,labels=set())
        registry.async_update_entity(anchor,labels={tag,general})
        await hass.async_block_till_done()
        await withdrawn(cut,'registry')

        cut=await open_cut(active_client)
        await hass.config.async_update(time_zone='Europe/Berlin')
        await hass.config.async_update(time_zone='UTC')
        await hass.async_block_till_done()
        assert hass.config.time_zone=='UTC'
        await withdrawn(cut,'timezone')

        cut=await open_cut(active_client)
        # Actual existing config entry changes and restores. No new entry,
        # no application install or household action in this disposable Core.
        assert hass.config_entries.async_update_entry(workspace,options={'fixture_duration_revoked':True})
        assert not source._serving()
        assert hass.config_entries.async_update_entry(workspace,options={})
        await hass.async_block_till_done()
        assert source._serving()
        await withdrawn(cut,'workspace')
        assert len(pending)==7
        print(f'Core {expected_core}: distinct disabled purpose rejected; seven early fixture leases irreversibly withdrawn; old finish receipts retained for post-end denial',flush=True)

        # The sole genuine complete window starts only after all older cuts
        # are canceled. No artificial clock, no light command, no service.
        opened=monotonic()
        valid=await open_cut(active_client)
        try:
            assert await valid.cohort.finish() is None
            print(f'Core {expected_core}: genuine private duration window started; end={valid.cohort.end.isoformat()}',flush=True)
            async def ping():
                nonlocal ident
                ident+=1;await active_client.send_json({'id':ident,'type':'ping'})
                assert await active_client.receive_json()=={'id':ident,'type':'pong'}
            async def wait(seconds):
                until=monotonic()+seconds
                while (remaining:=until-monotonic())>0:
                    await asyncio.sleep(min(25,remaining))
                    await ping()
            async def state(value):
                hass.states.async_set(anchor,value,{'device_class':'occupancy'})
                await hass.async_block_till_done()
                return hass.states.get(anchor).last_updated
            await asyncio.sleep(.2)
            first_on=await state('on');await wait(34);first_off=await state('off')
            await asyncio.sleep(.3)
            second_on=await state('on');await wait(34);second_off=await state('off')
            expected_on=((first_off-first_on)+(second_off-second_on))//timedelta(microseconds=1)
            assert expected_on>60_000_000 and hass.states.get(light).state=='off'
            await recorder.async_block_till_done()
            print(f'Core {expected_core}: two actual complete negative arrivals; waiting for real window endpoint with stock transport ping only',flush=True)
            remaining=(valid.cohort.end-datetime.now(timezone.utc)).total_seconds()
            assert remaining>0
            await wait(remaining+.4)
            assert monotonic()-opened>=900
            result=await valid.cohort.finish()
            assert type(result) is CompletedArrivalWindow and result.episodes==(Episode(()),Episode(())),result
            duration=result.duration
            assert duration.start_utc==valid.cohort.start and duration.end_utc==valid.cohort.end
            assert duration.binding==valid.purpose.aggregate_identity() and duration.timezone_name=='UTC'
            assert sum(row.present_microseconds for row in duration.civil_hours)==expected_on
            assert sum(row.absent_microseconds for row in duration.civil_hours)==900_000_000-expected_on
            assert all(key not in repr(duration) for key in (anchor,light,admin.id,valid.scope.session,valid.scope.revision))
            assert await valid.cohort.finish() is None
            for reason,old in pending:
                assert datetime.now(timezone.utc)>=old.end
                assert await old.finish() is None,reason
            assert await store.async_load() is None
            assert not calls,calls
            print(f'PASS genuine Core {expected_core}: elapsed={monotonic()-opened:.2f}s exact anchor ON={expected_on}us OFF={900_000_000-expected_on}us; two accepted arrivals, seven older canceled cuts denied after their actual endpoints, no schedule/action/Store or product activation',flush=True)
        finally:
            valid.cleanup()
            assert auth_listener_counts()==baseline_auth_listeners
    finally:
        remove_calls()
        if active_client is not ws:await active_client.close()


async def run(expected_core,complete_window=False,duration_window=False):
    assert version('homeassistant')==expected_core
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-finite-route-core-') as temp:
        copied=Path(temp)/'custom_components'/DOMAIN
        shutil.copytree(ROOT/'custom_components'/DOMAIN,copied,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        if duration_window:sys.path.insert(0,temp)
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
            if not complete_window and not duration_window:exact_witness_connection(finite)
            result=await hass.config_entries.flow.async_configure(prompt['flow_id'],{'confirm':True})
            assert result['type'] is FlowResultType.CREATE_ENTRY,result
            await hass.async_block_till_done()
            source=hass.data[DOMAIN]
            assert finite.finite_learning_supported(hass,source)
            assert not finite.finite_learning_supported(hass,source,core_version='2026.12.4')
            assert not finite.MOTION_PROPOSALS_READY
            if duration_window:
                owner_user=await hass.auth.async_create_user('Fixture distinct owner',group_ids=[GROUP_ID_ADMIN])
                assert owner_user.is_owner
            admin=await hass.auth.async_create_user('Synthetic admin',group_ids=[GROUP_ID_ADMIN])
            if duration_window:assert not admin.is_owner and admin.id!=owner_user.id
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
            # A parent label suggests a candidate in the editor. It cannot supply
            # zone controls, grants or membership in the finite consent roster.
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
                    if duration_window:
                        await duration_fixture(hass,recorder,source,admin,reader,ws,login,ok,anchor,light,registry,tag,general,copied,port,expected_core)
                        return
                    workspace=await ok(ws,1,'workspace',include_habitus_availability=True)
                    assert workspace.get('habitus_finite_learning') is True,workspace.keys()
                    members={row['entity'] for row in workspace['members']}
                    assert light in members and inherited not in members
                    review=(await ok(ws, 19, 'workspace', include_zone_membership_review=True))['zone_membership_review']
                    assert inherited in {row['entity'] for row in review['candidates']}
                    assert any(row['entity']==inherited and 'Gerät trägt das Zonen-Tag' in row['reason']
                               for row in review['suggestions'])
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
                        assert {r['action'] for r in grant['rows'] if r['entity']==light}=={'turn_on','turn_off'} and {r['entity'] for r in grant['rows']}=={light},grant['rows']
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
    await run(args.expected_core,args.complete_window,args.duration_window)
    if not args.complete_window and not args.duration_window:await legacy_gate(args.expected_core)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--expected-core',required=True)
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--complete-window',action='store_true')
    mode.add_argument('--duration-window',action='store_true',help='Test-only private duration source, one real 900s cut; no enrollment/API/Store')
    args=parser.parse_args()
    asyncio.run(asyncio.wait_for(main(args),1050 if args.duration_window else 990 if args.complete_window else 90))

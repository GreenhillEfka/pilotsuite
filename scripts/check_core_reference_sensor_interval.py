"""Private, opt-in, short real Core diagnostic; not a reference-hour producer.

Run only with the bundled exact test-only admission contract from 4a182d1.
No external source path or production route, observer, Store schema, household collection or hour is
enabled. Fixture reports are deliberately generated at a known test cadence;
ordinary HA sensors have no such attested cadence just from state_changed.
"""
import argparse
import asyncio
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from importlib.metadata import version
from math import isfinite
from pathlib import Path
import shutil
import socket
import tempfile
from time import monotonic

from aiohttp import ClientSession
from sqlalchemy import select
from homeassistant import loader
from homeassistant.auth import EVENT_USER_UPDATED, EVENT_USER_REMOVED
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.network import network
from homeassistant.components.recorder import get_instance, history
from homeassistant.components.recorder.db_schema import RecorderRuns
from homeassistant.const import EVENT_CALL_SERVICE, EVENT_STATE_CHANGED
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from homeassistant.helpers.event import async_track_state_change_event, async_track_state_report_event
from homeassistant.helpers.recorder import session_scope

from test_native_workspace_install_core import DOMAIN, ROOT, assert_disposable_modules, enroll, no_adapters

from reference_band_fixture_loader import load_contract

SECONDS = 4
# Only a known cadence in this synthetic diagnostic; never a source property
# inferred for real HA sensors or a future user enrollment default.
FIXTURE_MAX_REPORT_GAP = 1.0


async def run(contract):
    assert version('homeassistant')=='2026.12.3'
    network.async_load_adapters=no_adapters
    NumericState=contract['NumericState']
    NumericEdge=contract['NumericEdge']
    Scope=contract['SensorHourScope']
    Witness=contract['SensorHourWitness']
    with tempfile.TemporaryDirectory(prefix='ps-reference-interval-proof-') as tmp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(tmp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        hass=HomeAssistant(tmp);loader.async_setup(hass)
        config={'homeassistant':{'name':'Disposable reference interval','latitude':0,'longitude':0,'elevation':0,
                    'time_zone':'UTC','unit_system':'metric'},'http':{'server_host':'127.0.0.1','server_port':port},
                'api':{},'websocket_api':{},'frontend':{},'config':{},
                'recorder':{'commit_interval':0,'auto_purge':False,'auto_repack':False}}
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            recorder=get_instance(hass);await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
            await enroll(hass,'native_workspace')
            from custom_components.pilotsuite_single_action import native
            assert_disposable_modules(Path(tmp)/'custom_components'/DOMAIN,'','.native')
            actor=await hass.auth.async_create_user('Synthetic reference admin',group_ids=[GROUP_ID_ADMIN])
            token=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
            labels,registry=lr.async_get(hass),er.async_get(hass)
            marker=labels.async_create('Habitus Zone').label_id
            tag=labels.async_create('Fixture reference').label_id
            area=ar.async_get(hass).async_create('Fixture reference',labels={tag})
            def entity(domain,name,tags):
                row=registry.async_get_or_create(domain,'reference_fixture',name,suggested_object_id=name)
                registry.async_update_entity(row.entity_id,area_id=area.id,labels=tags)
                return row.entity_id
            anchor=entity('binary_sensor','reference_anchor',{marker,tag})
            sensor=entity('sensor','reference_temperature',{tag})
            foreign=entity('sensor','foreign_temperature',set())
            attrs={'device_class':'temperature','unit_of_measurement':'°C'}
            hass.states.async_set(anchor,'on',{'device_class':'occupancy'})
            hass.states.async_set(sensor,'20',attrs);hass.states.async_set(foreign,'99',attrs)
            await hass.async_block_till_done();await recorder.async_block_till_done()
            calls=[];remove_calls=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
            async with ClientSession() as session:
                ws=await session.ws_connect(origin+'/api/websocket')
                assert (await ws.receive_json())['type']=='auth_required'
                await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(token)})
                assert (await ws.receive_json())['type']=='auth_ok'
                await ws.send_json({'id':1,'type':DOMAIN+'/workspace','anchor':anchor,'include_history_sources':True})
                response=await ws.receive_json(timeout=8)
                assert response['success'],response
                scoped={row['entity'] for row in response['result']['history_sources']}
                assert sensor in scoped and foreign not in scoped,scoped
                def scope_now():
                    current=hass.auth.async_get_refresh_token(token.id)
                    row,zone=registry.async_get(sensor),registry.async_get(anchor)
                    if (ws.closed or current is None or current.user.id!=actor.id or not current.user.is_active
                            or not current.user.is_admin or current.user.system_generated or not row or not zone
                            or row.disabled or row.hidden_by or row.labels!={tag} or zone.labels!={tag,marker}
                            or row.area_id!=area.id or zone.area_id!=area.id
                            or not all(current.user.permissions.check_entity(key,POLICY_READ) for key in (sensor,anchor))):
                        return None
                    epoch=sha256(repr((row.id,row.entity_id,row.platform,row.unique_id,row.config_entry_id,
                        row.created_at,row.modified_at)).encode()).hexdigest()
                    revision=sha256(repr((epoch,zone.id,tuple(sorted(zone.labels)),area.id,tuple(sorted(row.labels)))).encode()).hexdigest()
                    return Scope(actor.id,token.id,anchor,sensor,row.id,epoch,'°C',revision)
                def numeric(state):
                    try:
                        if (state is None or state.entity_id!=sensor or state.attributes.get('unit_of_measurement')!='°C'
                                or state.attributes.get('restored') or state.attributes.get('assumed_state')):return None
                        value=float(state.state)
                        if not isfinite(value):return None
                        return NumericState(sensor,'°C',state.last_updated,value)
                    except (TypeError,ValueError,AttributeError):return None
                def recorder_current():
                    return (get_instance(hass) is recorder and recorder.is_running is True and recorder.enabled is True
                            and recorder.recording is True and EVENT_STATE_CHANGED not in recorder.exclude_event_types
                            and (recorder.entity_filter is None or recorder.entity_filter(sensor)))
                def live_run():
                    with session_scope(hass=hass,read_only=True) as db:
                        rows=db.execute(select(RecorderRuns.run_id,RecorderRuns.start,RecorderRuns.end,RecorderRuns.closed_incorrect)
                            .order_by(RecorderRuns.start.desc(),RecorderRuns.run_id.desc()).limit(2)).all()
                        if not rows or rows[0].end is not None or rows[0].closed_incorrect is not False:return None
                        if len(rows)>1 and (rows[1].end is None or rows[1].end>rows[0].start):return None
                        return rows[0].run_id,rows[0].start.replace(tzinfo=timezone.utc) if rows[0].start.utcoffset() is None else rows[0].start

                async def observe(*,opted_in,variant):
                    if opted_in is not True:return None
                    await hass.async_block_till_done();await recorder.async_block_till_done()
                    scope=scope_now();baseline=numeric(hass.states.get(sensor));run_id=await recorder.async_add_executor_job(live_run)
                    if not scope or not baseline or not run_id or not recorder_current():return None
                    wall=datetime.now(timezone.utc);end=wall+timedelta(seconds=SECONDS);tick=monotonic()
                    invalid=[];journal=[];reports=[];removers=[];previous=baseline
                    def authority():return scope_now()==scope and recorder_current()
                    @callback
                    def invalidate(_):invalid.append('lifecycle')
                    @callback
                    def registry_event(event):
                        if event.data.get('entity_id') in (anchor,sensor) or event.data.get('old_entity_id') in (anchor,sensor):
                            invalidate(event)
                    @callback
                    def actor_event(event):
                        if event.data.get('user_id')==actor.id:invalidate(event)
                    @callback
                    def changed(event):
                        nonlocal previous
                        old=numeric(event.data.get('old_state'));new=numeric(event.data.get('new_state'))
                        if not authority() or not old or not new or old!=previous or not wall<new.at<end:
                            invalid.append('edge');return
                        journal.append(NumericEdge(old,new));previous=new;reports.append(new.at)
                    @callback
                    def reported(event):
                        sample=numeric(event.data.get('new_state'));at=event.data.get('last_reported')
                        if not authority() or sample!=previous or not isinstance(at,datetime) or not wall<at<end:
                            invalid.append('report');return
                        reports.append(at)
                    @callback
                    def recorder_control(data):return data.get('domain')=='recorder'
                    removers.extend([async_track_state_change_event(hass,sensor,changed),
                        async_track_state_report_event(hass,sensor,reported),
                        hass.bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED,registry_event),
                        hass.bus.async_listen(ar.EVENT_AREA_REGISTRY_UPDATED,invalidate),
                        hass.bus.async_listen(lr.EVENT_LABEL_REGISTRY_UPDATED,invalidate),
                        hass.bus.async_listen(EVENT_USER_UPDATED,actor_event),
                        hass.bus.async_listen(EVENT_USER_REMOVED,actor_event),
                        hass.bus.async_listen(EVENT_CALL_SERVICE,invalidate,event_filter=recorder_control)])
                    try:
                        if variant=='early':
                            assert monotonic()-tick<SECONDS
                            return None
                        if variant=='registry':
                            registry.async_update_entity(sensor,labels=set())
                            registry.async_update_entity(sensor,labels={tag})
                            await hass.async_block_till_done()
                            assert invalid and not authority()
                            return None
                        if variant=='unit':
                            await asyncio.sleep(.05);hass.states.async_set(sensor,'21',{'unit_of_measurement':'°F'})
                            await hass.async_block_till_done()
                            assert invalid;return None
                        if variant=='unknown':
                            await asyncio.sleep(.05);hass.states.async_set(sensor,'unavailable',attrs)
                            await hass.async_block_till_done()
                            assert invalid;return None
                        # Actual state_changed on numeric change, and actual
                        # state_reported when the same state is sent again.
                        for i in range(10):
                            await asyncio.sleep(.35)
                            if variant=='dropout' and i>=2:continue
                            value='20' if i<3 else '21' if i<7 else '22'
                            hass.states.async_set(sensor,value,attrs)
                            hass.states.async_set(foreign,str(90+i),attrs)
                            await hass.async_block_till_done()
                        remaining=(end-datetime.now(timezone.utc)).total_seconds()
                        if remaining>0:await asyncio.sleep(remaining)
                        if variant=='dropout':
                            assert not invalid and reports
                            assert (end-reports[-1]).total_seconds()>FIXTURE_MAX_REPORT_GAP
                            return None # a still-valid HA state is not a report
                        assert not invalid and authority() and len(journal)==2 and len(reports)==10,(invalid,journal,reports)
                        assert abs((datetime.now(timezone.utc)-wall).total_seconds()-(monotonic()-tick))<.25
                        points=(wall,*reports,end)
                        assert max((b-a).total_seconds() for a,b in zip(points,points[1:]))<=FIXTURE_MAX_REPORT_GAP
                        final=numeric(hass.states.get(sensor));assert final==previous
                        async with asyncio.timeout(8):
                            if pending:=recorder.async_get_commit_future():await asyncio.shield(pending)
                            assert authority()
                            committed=await recorder.async_add_executor_job(history.get_significant_states,
                                hass,wall,end,[sensor],None,True,False,False,False,False)
                            end_run=await recorder.async_add_executor_job(live_run)
                        assert end_run==run_id and run_id[1]<=wall and not invalid and authority()
                        assert set(committed)=={sensor}
                        exact=tuple(numeric(row) for row in committed[sensor])
                        assert len(exact)==3 and None not in exact,exact
                        assert exact[0].value==baseline.value and exact[0].at in (baseline.at,wall),exact
                        assert exact[1:]==tuple(edge.after for edge in journal),exact
                        witness=Witness(scope,scope_now(),run_id[0],end_run[0],True,True,True,True,True,True,True,True)
                        # Even the successful known-cadence fixture cannot
                        # admit a 4-second sample as a complete hour.
                        assert contract['admit_sensor_hour'](witness,start=wall,end=end,baseline=baseline,
                            final=final,journal=tuple(journal),committed=exact) is None
                        print('ACTUAL 4s scope: 2 changed edges, 8 unchanged-state reports, 3 exact committed rows; no admitted hour',flush=True)
                        return True
                    finally:
                        for remove in removers:
                            with suppress(Exception):remove()
                assert await observe(opted_in=False,variant='good') is None
                assert await observe(opted_in=True,variant='early') is None
                assert await observe(opted_in=True,variant='good') is True
                hass.states.async_set(sensor,'20',attrs)
                assert await observe(opted_in=True,variant='dropout') is None
                hass.states.async_set(sensor,'20',attrs)
                assert await observe(opted_in=True,variant='unit') is None
                hass.states.async_set(sensor,'20',attrs)
                assert await observe(opted_in=True,variant='unknown') is None
                hass.states.async_set(sensor,'20',attrs)
                assert await observe(opted_in=True,variant='registry') is None
                await ws.close()
                assert await observe(opted_in=True,variant='good') is None
            remove_calls();assert not calls,calls
            # Existing finite-light/route Store is not read/written or migrated.
            assert not (Path(tmp)/'.storage'/(DOMAIN+'.finite_learning')).exists()
        finally:await hass.async_stop()
    print('PASS genuine .12.3 private diagnostic; explicit fixture opt-in, scope, dropout/unit/unknown/registry/disconnect denied; no durable hour, route or actions')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    asyncio.run(asyncio.wait_for(run(load_contract()),60))

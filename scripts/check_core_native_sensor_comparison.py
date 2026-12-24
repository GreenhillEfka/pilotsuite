"""Real disposable Core WS proof of the additive read-only sensor comparison.

Uses only inert synthetic States, real registry/device/area and HA user tokens.
No external data, real device, Recorder integration or service dispatch.
"""
import argparse
import asyncio
from datetime import datetime, timedelta, timezone
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile

from aiohttp import ClientSession, WSMsgType
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.components.network import network
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr
from homeassistant.auth.permissions.const import POLICY_READ
from test_native_workspace_install_core import DOMAIN, ROOT, assert_disposable_modules, boot, enroll, no_adapters


async def run(expected_core):
    assert version('homeassistant') == expected_core
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-sensor-compare-') as tmp:
        component=Path(tmp)/'custom_components'/DOMAIN
        shutil.copytree(ROOT/'custom_components'/DOMAIN,component,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        hass=await boot(tmp,port=port)
        try:
            await enroll(hass,'native_workspace')
            from custom_components.pilotsuite_single_action import native_sensor_comparison, sensor_comparison
            assert_disposable_modules(component,'','.native','.native_sensor_comparison','.sensor_comparison','.zone_activity_evidence')
            assert 'recorder' not in hass.config.components
            labels,registry,areas,devices=lr.async_get(hass),er.async_get(hass),ar.async_get(hass),dr.async_get(hass)
            marker=labels.async_create('Habitus Zone').label_id
            tag=labels.async_create('Fixture Office').label_id
            outside_tag=labels.async_create('Fixture Hall').label_id
            office=areas.async_create('Fixture Office',labels={tag})
            hall=areas.async_create('Fixture Hall',labels={outside_tag})
            cfg=hass.config_entries.async_entries(DOMAIN)[0]
            device=devices.async_get_or_create(config_entry_id=cfg.entry_id,identifiers={('fixture','peer')},name='Inert Peer')
            device=devices.async_update_device(device.id,area_id=office.id)
            def entity(domain,name,tags,area_id=None,device_id=None,kind=None,unit=None):
                extra={'original_device_class':kind,'unit_of_measurement':unit} if kind else {}
                row=registry.async_get_or_create(domain,'fixture_compare',name,suggested_object_id=name,original_name=name,**extra)
                row=registry.async_update_entity(row.entity_id,area_id=area_id,device_id=device_id,labels=tags)
                return row.entity_id
            anchor=entity('binary_sensor','fixture_office_anchor',{marker,tag},office.id)
            other_anchor=entity('binary_sensor','fixture_hall_anchor',{marker,outside_tag},hall.id)
            ref=entity('sensor','fixture_reference',{tag},office.id,kind='temperature',unit='°C')
            peer=entity('sensor','fixture_peer',{tag},device_id=device.id,kind='temperature',unit='°F')
            foreign=entity('sensor','fixture_foreign',{outside_tag},hall.id,kind='temperature',unit='°C')
            wrong_area=entity('sensor','fixture_wrong_area',{tag},hall.id,kind='temperature',unit='°C')
            missing=entity('sensor','fixture_missing',{tag},office.id,kind='temperature',unit='°C')
            humid=entity('sensor','fixture_humidity',{tag},office.id,kind='humidity',unit='%')
            def report(e,value,unit='°C',kind='temperature',age=0,**more):
                attrs={'device_class':kind,'unit_of_measurement':unit,'fixture_private':'not response',**more}
                hass.states.async_set(e,str(value),attrs,timestamp=(datetime.now(timezone.utc)-timedelta(seconds=age)).timestamp())
                return hass.states.get(e)
            hass.states.async_set(anchor,'on',{'device_class':'occupancy'})
            hass.states.async_set(other_anchor,'off',{'device_class':'occupancy'})
            report(ref,20);report(peer,68,'°F');report(foreign,99);report(wrong_area,42);report(humid,45,'%','humidity')
            await hass.async_block_till_done()
            assert registry.async_get(ref).area_id==office.id and registry.async_get(peer).area_id is None
            assert registry.async_get(peer).device_id==device.id and devices.async_get(device.id).area_id==office.id
            assert registry.async_get(ref).original_device_class=='temperature' and registry.async_get(peer).unit_of_measurement=='°F'
            assert registry.async_get(ref).id!=registry.async_get(peer).id
            # HA makes its first created user owner; create the admin first.
            other=await hass.auth.async_create_user('Synthetic comparison admin',group_ids=[GROUP_ID_ADMIN])
            actor=await hass.auth.async_create_user('Synthetic comparison member',group_ids=[GROUP_ID_USER])
            token=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
            second_token=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
            other_token=await hass.auth.async_create_refresh_token(other,client_id=origin+'/')
            assert not actor.is_admin and all(actor.permissions.check_entity(e,POLICY_READ) for e in (anchor,ref,peer))
            calls=[];remove_calls=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
            async with ClientSession() as session:
                async def connect(refresh):
                    ws=await session.ws_connect(origin+'/api/websocket')
                    assert (await ws.receive_json(timeout=8))['type']=='auth_required'
                    await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await ws.receive_json(timeout=8))['type']=='auth_ok'
                    return ws
                ws=await connect(token);other_ws=await connect(other_token);same_actor_ws=await connect(second_token)
                seq=0
                async def request(*,socket=ws,success=True,zone=anchor,**fields):
                    nonlocal seq
                    seq+=1;await socket.send_json({'id':seq,'type':DOMAIN+'/workspace','anchor':zone,**fields})
                    while True:
                        result=await socket.receive_json(timeout=8)
                        if result.get('id')==seq:
                            assert result['success'] is success,(fields,result)
                            return result.get('result') if success else result.get('error')
                def pair(choices):
                    return {role:{'entity':e,'proof':choices[e]['proof']} for role,e in (('reference',ref),('peer',peer))}
                async def choices(socket=ws):
                    result=await request(socket=socket,sensor_comparison_choices=True)
                    assert set(result)=={'sensor_comparison_choices'}
                    found={row['entity']:row for row in result['sensor_comparison_choices']['choices']}
                    assert set(found)=={ref,peer},found
                    assert all(set(row)=={'entity','kind','unit','proof'} for row in found.values())
                    assert all(len(row['proof'])==64 for row in found.values())
                    assert registry.async_get(peer).unique_id not in str(found) or peer.endswith(registry.async_get(peer).unique_id)
                    return found
                normal=await request();assert 'sensor_comparison' not in normal and 'sensor_comparison_choices' not in normal
                assert {ref,peer} <= {item['entity'] for item in normal['sensors']['items']}
                assert not any(row.get('kind')=='temperature' for row in normal['readings']), 'no synthetic singleton reference from comparison choices'
                def stable_normal(response):
                    # An ordinary selected-zone snapshot now has a changing
                    # evaluation timestamp. Its original fields and actual
                    # unchanged sensor evidence must still be identical.
                    copy=dict(response)
                    report=dict(copy.pop('sensor_report_times'))
                    assert report.pop('evaluated_at')
                    return copy,report
                selected=pair(await choices());assert stable_normal(await request())==stable_normal(normal),'optional choices do not mutate normal response'
                stamps={e:hass.states.get(e).last_reported.isoformat() for e in (ref,peer)}
                result=(await request(sensor_comparison=selected))['sensor_comparison']
                assert result['reference']=={'entity':ref,'value':20.0,'unit':'°C','last_reported':stamps[ref]},result
                assert result['peer']=={'entity':peer,'value':68.0,'unit':'°F','last_reported':stamps[peer]},result
                assert result['basis']=='ha_state_machine_reports_only' and result['location_basis']=='same_effective_registered_area'
                assert abs(result['difference_peer_minus_reference'])<1e-10 and result['comparison_unit']=='°C'
                assert 'not response' not in str(result);assert stable_normal(await request())==stable_normal(normal)
                for invalid in (foreign,wrong_area,missing,humid,'sensor.nonexistent'):
                    forged={**selected,'peer':{**selected['peer'],'entity':invalid}}
                    await request(success=False,sensor_comparison=forged)
                await request(success=False,sensor_comparison={**selected,'peer':{**selected['peer'],'proof':'0'*64}})
                await request(success=False,sensor_comparison=selected,zone=other_anchor)
                await request(success=False,sensor_comparison=selected,include_history_sources=True)
                await request(success=False,sensor_comparison_choices=True,sensor_comparison=selected)
                await request(success=False,socket=other_ws,sensor_comparison=selected)
                await request(success=False,socket=same_actor_ws,sensor_comparison=selected)
                assert pair(await choices(other_ws))!=selected and pair(await choices(same_actor_ws))!=selected
                # Explicit entity area overrides the device's current physical area.
                registry.async_update_entity(peer,area_id=hall.id);await hass.async_block_till_done()
                await request(success=False,sensor_comparison=selected)
                registry.async_update_entity(peer,area_id=None);await hass.async_block_till_done()
                assert pair(await choices())==selected
                # Known unit change on the same axis changes the proof, not sensor identity.
                report(peer,21,'°C');await hass.async_block_till_done()
                await request(success=False,sensor_comparison=selected)
                selected=pair(await choices());result=(await request(sensor_comparison=selected))['sensor_comparison']
                assert result['difference_peer_minus_reference']==1 and result['peer']['unit']=='°C'
                # State.last_reported supplied by genuine StateMachine, not simulated helper clock.
                stale=report(peer,22,'°C',age=301);await hass.async_block_till_done()
                assert stale.last_reported < datetime.now(timezone.utc)-timedelta(seconds=300)
                await request(success=False,sensor_comparison=selected)
                skew=report(peer,22,'°C',age=90);await hass.async_block_till_done()
                assert abs((hass.states.get(ref).last_reported-skew.last_reported).total_seconds())>60
                await request(success=False,sensor_comparison=selected)
                report(ref,20);report(peer,22,'°C',restored=True);await hass.async_block_till_done()
                await request(success=False,sensor_comparison=selected)
                report(peer,22,'°C');await hass.async_block_till_done()
                assert (await request(sensor_comparison=selected))['sensor_comparison']['difference_peer_minus_reference']==2
                # Exact same entity ID and values but changed native unique identity must fail old proof.
                registry.async_update_entity(peer,new_unique_id='fixture_peer_replaced');await hass.async_block_till_done()
                await request(success=False,sensor_comparison=selected);selected=pair(await choices())
                registry.async_update_entity(peer,labels={outside_tag});await hass.async_block_till_done()
                await request(success=False,sensor_comparison=selected)
                registry.async_update_entity(peer,labels={tag});await hass.async_block_till_done()
                selected=pair(await choices());await request(sensor_comparison=selected)
                # Revoke the actual refresh token. Server may proactively close the WS or reject the request.
                hass.auth.async_remove_refresh_token(token);await hass.async_block_till_done()
                try:
                    seq+=1;await ws.send_json({'id':seq,'type':DOMAIN+'/workspace','anchor':anchor,'sensor_comparison':selected})
                    for _ in range(3):
                        message=await ws.receive(timeout=8)
                        if message.type in (WSMsgType.CLOSE,WSMsgType.CLOSED,WSMsgType.ERROR):break
                        if message.type==WSMsgType.TEXT:
                            payload=message.json()
                            if payload.get('id')==seq:
                                assert payload.get('success') is False;break
                    else:raise AssertionError('No revocation result')
                except ConnectionResetError:pass
                assert hass.auth.async_get_refresh_token(token.id) is None
                for channel in (ws,other_ws,same_actor_ws):await channel.close()
            remove_calls();assert not calls,calls
            assert 'recorder' not in hass.config.components
            print(f'PASS genuine Core {expected_core}: user/session HMAC, exact registry/device area, actual State.last_reported, C/F comparison, foreign/missing/mismatch/old proofs and actual token revoke denied; unchanged ordinary workspace and zero service/Recorder')
        finally:
            await hass.async_stop()


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--core',required=True,choices=('2026.12.2','2026.12.3'))
    asyncio.run(run(parser.parse_args().core))

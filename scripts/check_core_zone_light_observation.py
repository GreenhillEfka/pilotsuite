"""Actual registered native workspace route and scoped reference observations.

Fresh local Core registry/states and fixture ACL, no household/Recorder/actions.
"""
import argparse
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch

from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY
from homeassistant.auth.models import Group
from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
from homeassistant.components.network import network
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr
from test_native_workspace_install_core import DOMAIN, ROOT, assert_disposable_modules, boot, enroll, no_adapters


def check_reference_classes(native):
    """Focused actual projector regression; inert registry/ACL and HA States."""
    from types import SimpleNamespace as N
    from homeassistant.core import State
    from homeassistant.components.sensor import SensorDeviceClass
    from homeassistant.const import UnitOfTemperature
    anchor='binary_sensor.reference_fixture';tag='fixture_zone';ref='sensor.reference_fixture'
    owner=N(entity_id=anchor,domain='binary_sensor',area_id='fixture_area',labels={'habitus_zone',tag})
    def candidate(entity=ref,*,original=None,override=None,unit=None,hidden=None,disabled=False,labels=None):
        return N(entity_id=entity,domain='sensor',labels={tag} if labels is None else labels,
                 disabled=disabled,hidden_by=hidden,device_class=override,original_device_class=original,unit_of_measurement=unit)
    def sample(entity,kind,unit):return State(entity,'21.5',{'device_class':kind,'unit_of_measurement':unit})
    def run(rows,states,*,only=None,denied=(),references_only=False):
        entries={row.entity_id:row for row in [owner,*rows]};lookups=[]
        registry=N(async_get=entries.get,entities=entries)
        hass=N(states=N(get=lambda entity:(lookups.append(entity),states.get(entity))[1]))
        user=N(permissions=N(check_entity=lambda entity,policy:entity not in denied and policy==POLICY_READ))
        with patch.object(native.ar,'async_get',return_value=N(async_get_area=lambda _:N(labels={tag}))), \
             patch.object(native.lr,'async_get',return_value=N(async_get_label=lambda _:True)):
            result=native.workspace_readings(hass,registry,user,anchor,only,references_only=references_only)
        return result,lookups
    humid=sample(ref,'humidity','%');temp=sample(ref,SensorDeviceClass.TEMPERATURE,UnitOfTemperature.CELSIUS)
    expected_humidity={'entity':ref,'kind':'humidity','value':21.5,'unit':'%','name':humid.name}
    expected_temp={'entity':ref,'kind':'temperature','value':21.5,'unit':'°C','name':temp.name}
    for unit in (None,'hPa','°C'):
        row=candidate(original='temperature',unit=unit)
        assert run([row],{ref:humid})==([],[ref]),'explicit contradictory class must withhold reference'
        assert run([row],{ref:humid},only={ref},references_only=True)==([],[ref])
    row=candidate(original='pressure',unit='hPa')
    assert run([row],{ref:humid})==([],[ref])
    row=candidate(original='temperature',override='humidity')
    assert run([row],{ref:humid})==([expected_humidity],[ref]),'effective override takes priority'
    row=candidate(original='humidity',override='temperature')
    assert run([row],{ref:humid})==([],[ref])
    # Missing metadata cannot be guessed. Valid live state remains usable. A
    # same-axis older unit can be converted by HA, not a class contradiction.
    for row in (candidate(),candidate(original='temperature',unit='°F'),candidate(original='temperature',unit='hPa')):
        assert run([row],{ref:temp})==([expected_temp],[ref])
    other='sensor.reference_alternate';alt=candidate(other,original='temperature',unit='°C');alternate=sample(other,'temperature','°C')
    good=candidate(original='temperature',unit='°C')
    assert run([good,alt],{ref:temp,other:alternate})==([],[ref,other])
    assert run([good,alt],{ref:temp,other:alternate},only={ref})==([expected_temp],[ref])
    assert run([good,alt],{ref:temp,other:alternate},denied={other})==([expected_temp],[ref])
    for disabled_alt in (candidate(other,hidden='user'),candidate(other,disabled=True),candidate(other,labels={'foreign'})):
        assert run([good,disabled_alt],{ref:temp,other:alternate})==([expected_temp],[ref])
    print('PASS focused native reference class: explicit conflict, override, old unit conversion, missing metadata, exact dashboard/ACL/no extra reads')


async def run(expected_core):
    assert version('homeassistant') == expected_core
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-light-observation-') as tmp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN, Path(tmp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
        origin = f'http://127.0.0.1:{port}'
        hass = await boot(tmp, port=port)
        try:
            await enroll(hass, 'native_workspace')
            actor = await hass.auth.async_create_user('Fixture admin', group_ids=[GROUP_ID_ADMIN])
            reader = await hass.auth.async_create_user('Fixture reader', group_ids=[GROUP_ID_READ_ONLY])
            labels,registry=lr.async_get(hass),er.async_get(hass)
            general=labels.async_create('Habitus Zone').label_id
            tag=labels.async_create('Fixture Light').label_id
            other_tag=labels.async_create('Fixture Foreign').label_id
            area=ar.async_get(hass).async_create('Fixture Light',labels={tag})
            other_area=ar.async_get(hass).async_create('Fixture Foreign',labels={other_tag})
            def seed(domain,name,area,marks,state,attrs,device_id=None,*,registry_metadata=None):
                row=registry.async_get_or_create(domain,'fixture_inert',name,suggested_object_id=name,device_id=device_id,
                    **(registry_metadata or {}))
                registry.async_update_entity(row.entity_id,labels=marks,**({'area_id':area.id} if not device_id else {}))
                hass.states.async_set(row.entity_id,state,attrs)
                return row.entity_id
            anchor=seed('binary_sensor','fixture_zone',area,{tag,general},'on',{'device_class':'occupancy'})
            foreign=seed('binary_sensor','fixture_foreign',other_area,{other_tag,general},'on',{'device_class':'occupancy'})
            lux=seed('sensor','fixture_lux',area,{tag},'0',{'device_class':'illuminance','unit_of_measurement':'lx'})
            coverage=seed('sensor','fixture_raumausleuchtung',area,{tag},'42',{'unit_of_measurement':'%'})
            other=seed('sensor','fixture_other_lux',other_area,{other_tag},'999',{'device_class':'illuminance','unit_of_measurement':'lx'})
            [entry]=hass.config_entries.async_entries(DOMAIN)
            device=dr.async_get(hass).async_get_or_create(config_entry_id=entry.entry_id,
                identifiers={('fixture','shared_meter')},name='Fixture shared meter')
            dr.async_get(hass).async_update_device(device.id,area_id=area.id)
            watts=seed('sensor','fixture_watts',area,{tag,other_tag},'0',{'device_class':'power','state_class':'measurement','unit_of_measurement':'W'},device.id)
            energy=seed('sensor','fixture_energy',area,{tag,other_tag},'1.25',{'device_class':'energy','state_class':'total_increasing','unit_of_measurement':'kWh'},device.id)
            unbound=seed('sensor','fixture_unbound_watts',area,{tag},'999',{'device_class':'power','unit_of_measurement':'W'})
            # Real HA permission evaluator with a disposable, unpersisted custom
            # fixture policy. This is not a request for a new production role.
            reader.groups=[Group(name='Fixture exact read',policy={'entities':{'entity_ids':{
                anchor:{'read':True},coverage:{'read':True},energy:{'read':True}}}})]
            assert reader.permissions.check_entity(anchor,POLICY_READ)
            assert not reader.permissions.check_entity(lux,POLICY_READ)
            assert not reader.permissions.check_entity(coverage,POLICY_CONTROL)
            from custom_components.pilotsuite_single_action import native
            from custom_components.pilotsuite_single_action.zone_light_observation import project_light_observation
            from custom_components.pilotsuite_single_action.zone_energy_observation import project_device_energy_observation
            from custom_components.pilotsuite_single_action.house_presence_observation import project_house_presence
            from custom_components.pilotsuite_single_action.house_weather_observation import WEATHER_LABEL,WEATHER_LABEL_NAME
            assert_disposable_modules(Path(tmp)/'custom_components'/DOMAIN, '', '.native', '.house_weather_observation')
            check_reference_classes(native)
            weather=seed('weather','fixture_house_weather',area,set(),'sunny',{},device.id)
            weather_other=seed('weather','fixture_other_weather',other_area,set(),'rainy',{})
            weather_reads=[]
            original_get=type(hass.states).get
            def tracked_get(machine,entity):
                if machine is hass.states and isinstance(entity,str) and entity.startswith('weather.'):weather_reads.append(entity)
                return original_get(machine,entity)
            observed=[];sensor_reads=[];listing_reads=[];calls=[]
            remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
            original=native.workspace_readings
            def tracked(*args,**kwargs):
                import sys
                caller=sys._getframe(1)
                upstream=caller.f_back
                if upstream.f_code.co_name=='tracked_listing':upstream=upstream.f_back
                observed.append((caller.f_code.co_name,upstream.f_code.co_name))
                return original(*args,**kwargs)
            original_sensors=native.workspace_sensors
            def tracked_sensors(*args,**kwargs):
                import sys
                caller=sys._getframe(1)
                upstream=caller.f_back
                if upstream.f_code.co_name=='tracked_listing':upstream=upstream.f_back
                sensor_reads.append((caller.f_code.co_name,upstream.f_code.co_name))
                return original_sensors(*args,**kwargs)
            original_listing=native.workspace_listing
            def tracked_listing(*args,**kwargs):
                import sys
                listing_reads.append((sys._getframe(1).f_code.co_name,args[3]))
                return original_listing(*args,**kwargs)
            async with ClientSession() as session:
                async def login(user):
                    refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/')
                    ws=await session.ws_connect(origin+'/api/websocket')
                    assert (await ws.receive_json())['type']=='auth_required'
                    await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await ws.receive_json())['type']=='auth_ok'
                    return ws
                async def rpc(ws,ident,**fields):
                    await ws.send_json({'id':ident,'type':DOMAIN+'/workspace',**fields})
                    answer=await ws.receive_json(timeout=8);assert answer['id']==ident
                    return answer
                async def selected(ws,ident,selected_anchor=anchor,*,include_raw=False,**fields):
                    before=len(observed);before_sensors=len(sensor_reads)
                    answer=await rpc(ws,ident,anchor=selected_anchor,**fields)
                    assert answer['success'],answer
                    value=answer['result'];assert value['light_observation']==project_light_observation(value['readings'])
                    # The ordinary workspace listing is revalidated after its
                    # scope await; admins also have the pre-existing finite
                    # learning capability scope check. No new caller/read.
                    expected=[('workspace_listing','workspace')]*2
                    if ws is admin_ws:expected.append(('workspace_listing','scope_for'))
                    assert observed[before:]==expected,observed[before:]
                    assert sensor_reads[before_sensors:]==expected,sensor_reads[before_sensors:]
                    assert 'presence_observation' not in value and 'weather_observation' not in value
                    if ident==4 and ws is admin_ws and selected_anchor==anchor:
                        assert all(row['kind']!='illuminance' for row in value['readings']),value['readings']
                        assert next(row for row in value['sensors']['items'] if row['entity']==lux)['state']=='-1'
                    if fields.get('include_device_scope'):
                        result=value['energy_observation']
                        if ws is admin_ws and ident in (104,105):
                            missing=next(row for row in value['sensors']['items'] if row['entity']==duplicate_meter)
                            assert missing['unit'] is None and missing['energy_candidate_dimensions']==['power'],missing
                            assert missing['state']==('unavailable' if ident==104 else 'unknown'),missing
                        assert result==project_device_energy_observation(value['sensors'],value['device_scope'])
                        return (result,value['sensors']) if include_raw else result
                    assert 'energy_observation' not in value
                    return value['light_observation']
                admin_ws=await login(actor);limited_ws=await login(reader)
                try:
                    with patch.object(native,'workspace_readings',tracked), patch.object(native,'workspace_sensors',tracked_sensors), patch.object(native,'workspace_listing',tracked_listing), patch.object(type(hass.states),'get',tracked_get):
                        result=await selected(admin_ws,1)
                        assert result['illuminance']=={'status':'observed','entity':lux,'unit':'lx','value':0.0}
                        assert result['coverage']=={'status':'observed','entity':coverage,'unit':'%','value':42.0}
                        assert other not in str(result)
                        limited=await selected(limited_ws,1)
                        assert limited['illuminance']=={'status':'unknown'} and limited['coverage']==result['coverage']
                        denied=await rpc(limited_ws,2,anchor=foreign)
                        assert denied['success'] is False and 'result' not in denied
                        # Display-only projected history uses the already
                        # revalidated readable sensor listing, not exclusive
                        # motion-learning scope and not an additional scan.
                        history_admin,history_reader=await login(actor),await login(reader)
                        try:
                            for ws,expected_shared,expected_calls in (
                                (history_admin,{watts,energy},4),(history_reader,{energy},3)):
                                before_history=len(sensor_reads)
                                answer=await rpc(ws,1,anchor=anchor,include_history_sources=True)
                                assert answer['success'],answer
                                scope=answer['result'];display=scope['display_history_sources']
                                assert display['schema']=='pilotsuite/display-history-sources/1' and display['anchor']==anchor
                                allowed={row['entity'] for row in display['items']}
                                assert allowed & {watts,energy}==expected_shared and other not in allowed
                                assert not {watts,energy}&{row['entity'] for row in scope['history_sources']}
                                assert display['items']==[{'entity':item['entity'],'unit':item['unit']} for item in scope['sensors']['items']]
                                assert len(sensor_reads[before_history:])==expected_calls and sum(caller=='workspace' for caller,_ in sensor_reads[before_history:])==1,sensor_reads[before_history:]
                            assert not (await rpc(history_reader,2,anchor=foreign,include_history_sources=True))['success']
                        finally:
                            await history_admin.close();await history_reader.close()
                        async def overview(ws,ident,expected_weather=None,weather_lookup=False,**fields):
                            before=len(listing_reads);before_sensor=len(sensor_reads);before_ref=len(observed);before_weather=len(weather_reads)
                            answer=await rpc(ws,ident,**fields)
                            assert answer['success'],answer
                            listing=answer['result']
                            assert 'light_observation' not in listing and 'energy_observation' not in listing
                            assert listing['presence_observation']==project_house_presence(listing['zones'])
                            assert listing_reads[before:]==[('workspace',None)]*(2 if fields.get('include_overview_context') else 1)
                            # No dashboard exists in this isolated fixture.
                            assert len(sensor_reads)==before_sensor and len(observed)==before_ref
                            expected={'basis':'explicit_native_house_weather_reference','status':'unknown'}
                            if expected_weather is not None:
                                expected={**expected,'status':'observed','entity':weather,'condition':expected_weather}
                            assert listing['weather_observation']==expected,listing['weather_observation']
                            assert weather_reads[before_weather:]==([weather] if expected_weather is not None or weather_lookup else []),weather_reads[before_weather:]
                            return listing['presence_observation']
                        admin_overview=await overview(admin_ws,2)
                        assert admin_overview=={'basis':'authorized_workspace_presence_anchors_only',
                            'status':'observed','visible_anchors':2,'present':2,'absent':0,'unknown':0}
                        duplicate=seed('sensor','fixture_second_lux',area,{tag},'17',{'device_class':'illuminance','unit_of_measurement':'lx'})
                        ambiguous=await selected(admin_ws,3)
                        assert ambiguous['illuminance']=={'status':'unknown'} and ambiguous['coverage']==result['coverage']
                        registry.async_update_entity(duplicate,labels=set())
                        hass.states.async_set(lux,'-1',{'device_class':'illuminance','unit_of_measurement':'lx'})
                        assert (await selected(admin_ws,4))['illuminance']=={'status':'unknown'}
                        hass.states.async_set(lux,'21.5',{'device_class':'illuminance','unit_of_measurement':'lux'})
                        assert (await selected(admin_ws,5))['illuminance']['unit']=='lux'
                        registry.async_update_entity(coverage,labels=set())
                        assert (await selected(admin_ws,6))['coverage']=={'status':'unknown'}
                        registry.async_update_entity(lux,labels=set())
                        gone=await selected(admin_ws,7)
                        assert gone['illuminance']==gone['coverage']=={'status':'unknown'}
                        metered=await selected(admin_ws,8,include_device_scope=True)
                        assert metered['devices']==[{'device_id':device.id,
                            'power':{'status':'observed','entity':watts,'unit':'W','value':0.,'semantics':'power_measurement'},
                            'energy':{'status':'observed','entity':energy,'unit':'kWh','value':1.25,'semantics':'cumulative_energy'}}],metered
                        assert unbound not in str(metered)
                        assert await selected(admin_ws,9,selected_anchor=foreign,include_device_scope=True)==metered
                        limited_energy=await selected(limited_ws,3,include_device_scope=True)
                        assert limited_energy['devices']==[{'device_id':device.id,'power':{'status':'unknown'},
                            'energy':metered['devices'][0]['energy']}],limited_energy
                        duplicate_meter=seed('sensor','fixture_duplicate_watts',area,{tag},'unknown',
                            {'device_class':'power','unit_of_measurement':'kW'},device.id,
                            registry_metadata={'original_device_class':'power','unit_of_measurement':'kW'})
                        assert (await selected(admin_ws,10,include_device_scope=True))['devices'][0]['power']=={'status':'unknown'}
                        registry.async_update_entity(duplicate_meter,labels=set())
                        registry.async_update_entity(energy,labels={other_tag})
                        assert (await selected(admin_ws,11,include_device_scope=True))['devices'][0]['energy']=={'status':'unknown'}
                        assert (await selected(limited_ws,4,include_device_scope=True))['devices']==[]
                        # Existing scoped state changes, not additional reads:
                        # units alone and wrong state class remain exact amounts.
                        registry.async_update_entity(energy,labels={tag,other_tag})
                        for ident,attrs in ((12,{'unit_of_measurement':'kWh'}),
                            (13,{'device_class':'energy','state_class':'measurement','unit_of_measurement':'kWh'}),
                            (14,{'device_class':'energy','state_class':'total','unit_of_measurement':'kWh'})):
                            hass.states.async_set(energy,'1.25',attrs)
                            item=(await selected(admin_ws,ident,include_device_scope=True))['devices'][0]['energy']
                            assert item['value']==1.25 and item['semantics']==('cumulative_energy' if ident==14 else 'energy_amount_cumulative_unknown'),item
                        # Live HA states are reported only for the already
                        # authorized visible anchor roster; unknown is not off.
                        hass.states.async_set(foreign,'off',{'device_class':'occupancy'})
                        assert (await overview(admin_ws,15))['absent']==1
                        hass.states.async_set(foreign,'on',{'device_class':'occupancy','restored':True})
                        assert (await overview(admin_ws,16,include_overview_context=True))=={
                            'basis':'authorized_workspace_presence_anchors_only','status':'partial',
                            'visible_anchors':2,'present':1,'absent':0,'unknown':1}
                        limited_presence=await overview(limited_ws,5)
                        assert limited_presence=={'basis':'authorized_workspace_presence_anchors_only',
                            'status':'observed','visible_anchors':1,'present':1,'absent':0,'unknown':0}
                        hass.states.async_set(anchor,'unavailable',{'device_class':'occupancy'})
                        assert (await overview(limited_ws,6))['status']=='unknown'
                        registry.async_update_entity(anchor,labels=set())
                        assert (await overview(limited_ws,7))['status']=='empty_visible_scope'
                        # Existing HA Label registry explicit human-style
                        # marker, no migration, no automatic reference choice.
                        reference=labels.async_create(WEATHER_LABEL_NAME)
                        assert reference.label_id==WEATHER_LABEL
                        await overview(admin_ws,17) # label exists but not directly assigned
                        dr.async_get(hass).async_update_device(device.id,labels={WEATHER_LABEL})
                        # Inheritance does not elect any weather source.
                        await overview(admin_ws,18)
                        registry.async_update_entity(weather,labels={WEATHER_LABEL})
                        await overview(admin_ws,19,expected_weather='sunny')
                        await overview(admin_ws,20,expected_weather='sunny',include_overview_context=True)
                        # Limited actor has no weather read; duplicate claims
                        # are ambiguous even when the actor cannot read both.
                        await overview(limited_ws,8)
                        registry.async_update_entity(weather_other,labels={WEATHER_LABEL})
                        await overview(admin_ws,21);await overview(limited_ws,9)
                        registry.async_update_entity(weather_other,labels=set())
                        hass.states.async_set(weather,'rainy',{'restored':True})
                        await overview(admin_ws,22,weather_lookup=True)
                        hass.states.async_set(weather,'unknown',{})
                        await overview(admin_ws,23,weather_lookup=True)
                        hass.states.async_set(weather,'cloudy',{})
                        await overview(admin_ws,24,expected_weather='cloudy')
                        registry.async_update_entity(weather,labels=set())
                        await overview(admin_ws,25)
                        async def choices(ws,ident,expected=None,**fields):
                            before=len(listing_reads);before_weather=len(weather_reads)
                            answer=await rpc(ws,ident,include_weather_choices=True,**fields)
                            assert len(weather_reads)==before_weather,weather_reads[before_weather:]
                            if expected is None:
                                assert answer['success'] is False and 'result' not in answer,answer
                                assert len(listing_reads)==before
                                return
                            assert answer['success'] and set(answer['result'])=={'weather_choices'},answer
                            value=answer['result']['weather_choices']
                            assert value['schema']=='pilotsuite/house-weather-choices/1' and value['status']=='observed'
                            assert value['label_status']==expected,value
                            assert {row['entity'] for row in value['items']}=={weather,weather_other}
                            assert {row['registry_id'] for row in value['items']}=={
                                registry.async_get(weather).id,registry.async_get(weather_other).id}
                            assert [row['entity'] for row in value['items'] if row['selected']]==([weather] if expected=='selected' else [])
                            assert listing_reads[before:]==[('workspace',None)]
                        await choices(admin_ws,26,'unassigned')
                        registry.async_update_entity(weather,labels={WEATHER_LABEL})
                        await choices(admin_ws,27,'selected')
                        registry.async_update_entity(weather_other,labels={WEATHER_LABEL})
                        await choices(admin_ws,28,'conflict')
                        await choices(limited_ws,10)
                        await choices(admin_ws,29,anchor=anchor)
                        await choices(admin_ws,30,include_overview_context=True)
                        registry.async_update_entity(weather,labels=set())
                        registry.async_update_entity(weather_other,labels=set())
                        # Explicit admin proof; no general registry update
                        # endpoint, no automatic label creation/transfer.
                        registry.async_update_entity(weather,labels={tag,other_tag})
                        async def weather_edit(ws,ident,entity=weather,success=True,**fields):
                            before=len(weather_reads)
                            await ws.send_json({'id':ident,'type':DOMAIN+'/weather_reference','entity':entity,
                                'registry_id':registry.async_get(entity).id,**fields})
                            answer=await ws.receive_json(timeout=8)
                            assert answer['id']==ident and answer['success'] is success,answer
                            assert len(weather_reads)==before
                            return answer.get('result')
                        inspected=await weather_edit(admin_ws,31,action='inspect')
                        assert inspected['assign_available'] and not inspected['present']
                        await weather_edit(admin_ws,32,action='save',present=True,revision=inspected['revision'],success=False)
                        preview=await weather_edit(admin_ws,33,action='preview',present=True,revision=inspected['revision'])
                        registry.async_update_entity(weather,labels={tag})
                        await weather_edit(admin_ws,34,action='save',present=True,revision=inspected['revision'],preview=preview['preview'],success=False)
                        assert registry.async_get(weather).labels=={tag}
                        registry.async_update_entity(weather,labels={tag,other_tag})
                        await weather_edit(admin_ws,35,action='save',present=True,revision=inspected['revision'],preview=preview['preview'],success=False)
                        current=await weather_edit(admin_ws,36,action='inspect')
                        # The stale proof was consumed even if a restored
                        # exact label set has an equivalent revision.
                        preview=await weather_edit(admin_ws,37,action='preview',present=True,revision=current['revision'])
                        await weather_edit(limited_ws,11,action='save',present=True,revision=current['revision'],
                                           preview=preview['preview'],success=False)
                        actor_other=await hass.auth.async_create_user('Fixture other admin',group_ids=[GROUP_ID_ADMIN])
                        other_ws=await login(actor_other)
                        try:
                            await weather_edit(other_ws,1,action='save',present=True,revision=current['revision'],
                                               preview=preview['preview'],success=False)
                            other_current=await weather_edit(other_ws,2,action='inspect')
                            other_preview=await weather_edit(other_ws,3,action='preview',present=True,revision=other_current['revision'])
                            await hass.auth.async_update_user(actor_other,group_ids=[GROUP_ID_READ_ONLY])
                            await weather_edit(other_ws,4,action='save',present=True,revision=other_current['revision'],
                                               preview=other_preview['preview'],success=False)
                            await hass.auth.async_update_user(actor_other,group_ids=[GROUP_ID_ADMIN])
                            await weather_edit(other_ws,5,action='save',present=True,revision=other_current['revision'],
                                               preview=other_preview['preview'],success=False)
                            assert (await weather_edit(other_ws,6,action='inspect'))['assign_available']
                        finally:await other_ws.close()
                        assert registry.async_get(weather).labels=={tag,other_tag}
                        assigned=await weather_edit(admin_ws,38,action='save',present=True,revision=current['revision'],preview=preview['preview'])
                        assert assigned['present'] and assigned['remove_available'] and not assigned['assign_available']
                        assert registry.async_get(weather).labels=={tag,other_tag,WEATHER_LABEL}
                        await weather_edit(admin_ws,39,action='save',present=True,revision=current['revision'],
                                           preview=preview['preview'],success=False)
                        occupied=await weather_edit(admin_ws,40,entity=weather_other,action='inspect')
                        assert not occupied['assign_available'] and not occupied['remove_available']
                        await weather_edit(admin_ws,41,entity=weather_other,action='preview',present=True,
                                           revision=occupied['revision'],success=False)
                        preview=await weather_edit(admin_ws,42,action='preview',present=False,revision=assigned['revision'])
                        registry.async_update_entity(weather_other,labels={WEATHER_LABEL})
                        await weather_edit(admin_ws,43,action='save',present=False,revision=assigned['revision'],
                                           preview=preview['preview'],success=False)
                        assert registry.async_get(weather).labels=={tag,other_tag,WEATHER_LABEL}
                        registry.async_update_entity(weather_other,labels=set())
                        await weather_edit(admin_ws,44,action='save',present=False,revision=assigned['revision'],
                                           preview=preview['preview'],success=False)
                        current=await weather_edit(admin_ws,45,action='inspect')
                        preview=await weather_edit(admin_ws,46,action='preview',present=False,revision=current['revision'])
                        removed=await weather_edit(admin_ws,47,action='save',present=False,revision=current['revision'],preview=preview['preview'])
                        assert not removed['present'] and removed['assign_available']
                        assert registry.async_get(weather).labels=={tag,other_tag}
                        await weather_edit(admin_ws,48,action='save',present=False,revision=current['revision'],
                                           preview=preview['preview'],success=False)
                        registry.async_update_entity(anchor,labels={general,tag})
                        hass.states.async_set(anchor,'on',{'device_class':'occupancy'})
                        for ident,attrs in (
                            (101,{'device_class':'power','state_class':'measurement','unit_of_measurement':'W'}),
                            (102,{'device_class':'power','unit_of_measurement':'W'}),
                            (103,{'unit_of_measurement':'W'})):
                            hass.states.async_set(watts,'-12.5',attrs)
                            hass.states.async_set(energy,'-7',{'device_class':'energy','state_class':'total','unit_of_measurement':'kWh'})
                            actual=(await selected(admin_ws,ident,include_device_scope=True))['devices'][0]
                            expect={'status':'observed','entity':watts,'unit':'W','value':-12.5,'semantics':'power_measurement'} if ident==101 else {'status':'unknown'}
                            assert actual['power']==expect and actual['energy']=={'status':'unknown'},actual
                        hass.states.async_set(watts,'0',{'device_class':'power','state_class':'measurement','unit_of_measurement':'W'})
                        hass.states.async_set(energy,'1.25',{'device_class':'energy','state_class':'total','unit_of_measurement':'kWh'})

                        # A missing/unavailable second power State cannot promote
                        # the other same-device sensor to singleton. Raw live
                        # units are unchanged and energy remains independent.
                        registry.async_update_entity(duplicate_meter,labels={tag})
                        hass.states.async_set(duplicate_meter,'unavailable',{})
                        unavailable=(await selected(admin_ws,104,include_device_scope=True))['devices'][0]
                        assert unavailable['power']=={'status':'unknown'} and unavailable['energy']['value']==1.25,unavailable
                        hass.states.async_remove(duplicate_meter)
                        removed=(await selected(admin_ws,105,include_device_scope=True))['devices'][0]
                        assert removed['power']=={'status':'unknown'} and removed['energy']['value']==1.25,removed
                        hass.states.async_set(duplicate_meter,'2',{'device_class':'power','unit_of_measurement':'kW'})
                        assert (await selected(admin_ws,106,include_device_scope=True))['devices'][0]['power']=={'status':'unknown'}
                        # Conflicting present power vs registry energy axis
                        # is not an observed reference in either dimension.
                        hass.states.async_set(duplicate_meter,'2',{'device_class':'energy','unit_of_measurement':'kWh'})
                        conflict=(await selected(admin_ws,107,include_device_scope=True))['devices'][0]
                        assert conflict['power']==conflict['energy']=={'status':'unknown'},conflict
                        registry.async_update_entity(duplicate_meter,labels=set())
                        exact=(await selected(admin_ws,108,include_device_scope=True))['devices'][0]
                        assert exact['power']['entity']==watts and exact['power']['unit']=='W' and exact['power']['value']==0
                        assert exact['energy']['entity']==energy and exact['energy']['value']==1.25

                        # Registry unit alone is still independent dimensional
                        # evidence; an explicit contradictory live class must
                        # withhold both affected axes, not promote a numeric row.
                        registry.async_update_entity(watts,original_device_class=None,device_class=None,unit_of_measurement='W')
                        registry.async_update_entity(energy,original_device_class=None,device_class=None,unit_of_measurement='kWh')
                        hass.states.async_set(watts,'4',{'device_class':'energy','unit_of_measurement':'W'})
                        wrong_power=(await selected(admin_ws,109,include_device_scope=True))['devices'][0]
                        assert wrong_power['power']==wrong_power['energy']=={'status':'unknown'},wrong_power
                        hass.states.async_set(watts,'0',{'unit_of_measurement':'W'})
                        hass.states.async_set(energy,'4',{'device_class':'power','unit_of_measurement':'kWh'})
                        wrong_energy=(await selected(admin_ws,110,include_device_scope=True))['devices'][0]
                        assert wrong_energy['power']==wrong_energy['energy']=={'status':'unknown'},wrong_energy
                        hass.states.async_set(energy,'1.25',{'unit_of_measurement':'kWh'})
                        generic=(await selected(admin_ws,111,include_device_scope=True))['devices'][0]
                        assert generic['power']['value']==0 and generic['power']['unit']=='W' and generic['power']['semantics']=='power_dimension_semantics_unknown',generic
                        assert generic['energy']['value']==1.25 and generic['energy']['unit']=='kWh' and generic['energy']['semantics']=='energy_amount_cumulative_unknown',generic

                        # Both explicit live-only inverse contradictions must
                        # fail closed even when the registry has no unit/class.
                        registry.async_update_entity(watts,unit_of_measurement=None)
                        registry.async_update_entity(energy,unit_of_measurement=None)
                        hass.states.async_set(watts,'0',{'device_class':'energy','unit_of_measurement':'W'})
                        live_wrong_power=(await selected(admin_ws,112,include_device_scope=True))['devices'][0]
                        assert live_wrong_power['power']==live_wrong_power['energy']=={'status':'unknown'}
                        hass.states.async_set(watts,'0',{'unit_of_measurement':'W'})
                        hass.states.async_set(energy,'0',{'device_class':'power','unit_of_measurement':'kWh'})
                        live_wrong_energy=(await selected(admin_ws,113,include_device_scope=True))['devices'][0]
                        assert live_wrong_energy['power']==live_wrong_energy['energy']=={'status':'unknown'}
                        hass.states.async_set(energy,'0',{'unit_of_measurement':'kWh'})
                        live_generic=(await selected(admin_ws,114,include_device_scope=True))['devices'][0]
                        assert live_generic['power']['value']==live_generic['energy']['value']==0

                        # Real registry-backed device meters with no registry
                        # unit/class: an explicit foreign live class makes only
                        # its recognized unit axis ambiguous. Keep the original
                        # raw State, unit, static scope and the independent meter.
                        meter_ids={e:registry.async_get(e).id for e in (watts,energy)}
                        for e in meter_ids:
                            row=registry.async_get(e)
                            assert row.device_id==device.id and row.labels=={tag,other_tag}
                            assert row.unit_of_measurement is row.original_device_class is row.device_class is None
                        baseline_calls=len(calls)
                        new_id=114;read_count=0
                        for entity,kind,unit,sibling,other_kind,other_unit,other_value in (
                            (watts,'power','W',energy,'energy','kWh','1.25'),
                            (energy,'energy','kWh',watts,'power','W','-12.5')):
                            other_semantics='cumulative_energy' if other_kind=='energy' else 'power_measurement'
                            sibling_attrs={'device_class':other_kind,'unit_of_measurement':other_unit,
                                'state_class':'total' if other_kind=='energy' else 'measurement'}
                            hass.states.async_set(sibling,other_value,sibling_attrs)
                            sibling_state=hass.states.get(sibling)
                            for cls in ('temperature','current','apparent_power',None,'',kind):
                                for raw in ('0','7'):
                                    attrs={'unit_of_measurement':unit,'state_class':'measurement' if kind=='power' else 'total'}
                                    if cls is not None:attrs['device_class']=cls
                                    hass.states.async_set(entity,raw,attrs)
                                    sample=hass.states.get(entity)
                                    new_id+=1
                                    projected,inventory=await selected(admin_ws,new_id,include_device_scope=True,include_raw=True)
                                    read_count+=1
                                    assert len(projected['devices'])==1 and projected['devices'][0]['device_id']==device.id
                                    both=projected['devices'][0]
                                    source=next(r for r in inventory['items'] if r['entity']==entity)
                                    assert (source['state'],source['unit'])==(raw,unit),source
                                    if cls not in (None,'',kind):
                                        assert source['energy_candidate_dimensions']==[kind],source
                                        assert source.get('energy_candidate_conflict') is True and 'device_class' not in source,source
                                        assert both[kind]=={'status':'unknown'},both
                                    else:
                                        assert 'energy_candidate_dimensions' not in source and not source.get('energy_candidate_conflict',False),source
                                        if cls!=kind:assert 'device_class' not in source,source
                                        semantics=('power_measurement' if kind=='power' else 'cumulative_energy') if cls==kind else (
                                            'power_dimension_semantics_unknown' if kind=='power' else 'energy_amount_cumulative_unknown')
                                        assert both[kind]=={'status':'observed','entity':entity,'unit':unit,'value':float(raw),'semantics':semantics},both
                                    assert both[other_kind]=={'status':'observed','entity':sibling,'unit':other_unit,
                                        'value':float(other_value),'semantics':other_semantics},both
                                    assert hass.states.get(entity) is sample and hass.states.get(sibling) is sibling_state
                                    for e,opaque in meter_ids.items():
                                        row=registry.async_get(e)
                                        assert row.id==opaque and row.device_id==device.id and row.labels=={tag,other_tag}
                                        assert row.unit_of_measurement is row.original_device_class is row.device_class is None
                        hass.states.async_set(watts,'0',{'device_class':'power','state_class':'measurement','unit_of_measurement':'W'})
                        hass.states.async_set(energy,'1.25',{'device_class':'energy','state_class':'total','unit_of_measurement':'kWh'})
                        new_id+=1
                        restored=(await selected(admin_ws,new_id,include_device_scope=True))['devices'][0]
                        assert restored['power']=={'status':'observed','entity':watts,'unit':'W','value':0.,'semantics':'power_measurement'}
                        assert restored['energy']=={'status':'observed','entity':energy,'unit':'kWh','value':1.25,'semantics':'cumulative_energy'}
                        assert read_count==24 and new_id==139 and len(calls)==baseline_calls
                        print(f'PASS genuine Core {expected_core}: 24 exact deliberate selected workspace energy-class observations plus one restored read; original registered device/State identity and raw units, foreign class unknown only on affected axis, classless/exact zero and positive, independent signed power/cumulative energy, exact existing read traces and zero services')

                        # Actual registry-backed candidates remain structural
                        # candidates when their present value/State disappears.
                        # The conventional explicit dashboard refs are still
                        # the pre-existing source restriction, not a new role.
                        classes=(('temperature','°C','temperatur','21.5'),
                                 ('humidity','%','luftfeuchtigkeit','42'),
                                 ('illuminance','lx','helligkeit','0'))
                        references={};alternates={}
                        for kind,unit,suffix,value in classes:
                            refs=seed('sensor',f'{tag}_{suffix}',area,{tag},value,
                                      {'device_class':kind,'unit_of_measurement':unit},
                                      registry_metadata={'original_device_class':kind,'unit_of_measurement':unit})
                            references[kind]=refs
                        async def candidates_read(ident,*,has_dashboard=False):
                            before=len(observed);before_sensors=len(sensor_reads)
                            answer=await rpc(admin_ws,ident,anchor=anchor)
                            assert answer['success'],answer
                            listing=answer['result']
                            assert listing['light_observation']==project_light_observation(listing['readings'])
                            # The existing two scoped listings and finite
                            # capability check remain. Dashboard reference
                            # restriction adds only its pre-existing read pass.
                            direct=[('workspace_listing','workspace')]*2
                            trace=observed[before:]
                            assert trace[:2]==direct and trace[-1]==('workspace_listing','scope_for'),trace
                            assert len(trace)==(4 if has_dashboard else 3),trace
                            if has_dashboard:assert trace[2][0]=='workspace',trace
                            assert sensor_reads[before_sensors:]==direct+[('workspace_listing','scope_for')]
                            return listing
                        one=await candidates_read(200)
                        assert {row['kind']:row['entity'] for row in one['readings']}==references,one['readings']
                        assert one['light_observation']['illuminance']['value']==0
                        for kind,unit,_,value in classes:
                            candidate=seed('sensor',f'fixture_alt_{kind}',area,{tag},'unavailable',
                                {'device_class':kind,'unit_of_measurement':unit},
                                registry_metadata={'original_device_class':kind,'unit_of_measurement':unit})
                            alternates[kind]=candidate
                        async def assert_ambiguous(ident,raw_state):
                            listing=await candidates_read(ident)
                            assert not any(row['kind'] in references for row in listing['readings']),listing['readings']
                            assert listing['light_observation']['illuminance']=={'status':'unknown'}
                            raw={row['entity']:row for row in listing['sensors']['items']}
                            assert all(key in raw for key in (*references.values(),*alternates.values()))
                            assert all(raw[key]['state']==raw_state for key in alternates.values()),raw
                        await assert_ambiguous(201,'unavailable')
                        for kind,unit,_,_ in classes:
                            hass.states.async_set(alternates[kind],'7',{'device_class':kind,'unit_of_measurement':unit})
                        await assert_ambiguous(202,'7')
                        for kind,_,_,_ in classes:
                            hass.states.async_remove(alternates[kind])
                        await assert_ambiguous(203,'unknown')
                        # Real disposable dashboard creation/save through HA
                        # WS; no production dashboard or user data involved.
                        async def dashboard_call(ident,command,**fields):
                            await admin_ws.send_json({'id':ident,'type':command,**fields})
                            answer=await admin_ws.receive_json(timeout=8)
                            assert answer['id']==ident and answer['success'],answer
                        await dashboard_call(204,'lovelace/dashboards/create',url_path='habitus-zonen',
                                            title='Fixture reference dashboard',show_in_sidebar=False)
                        await dashboard_call(205,'lovelace/config/save',url_path='habitus-zonen',
                            config={'views':[{'path':tag,'title':'Fixture',
                                'cards':[{'type':'entities','entities':list(references.values())}]}]})
                        await hass.async_block_till_done()
                        chosen=await candidates_read(206,has_dashboard=True)
                        assert chosen['readings_origin']=='existing_zone_summary',chosen
                        assert {row['kind']:row['entity'] for row in chosen['readings']}==references,chosen['readings']
                        assert chosen['light_observation']['illuminance']['value']==0
                        assert all(key in {row['entity'] for row in chosen['sensors']['items']} for key in alternates.values())
                        for kind,unit,_,_ in classes:
                            hass.states.async_set(alternates[kind],'7',{'device_class':kind,'unit_of_measurement':unit})
                        still=await candidates_read(207,has_dashboard=True)
                        assert still['readings']==chosen['readings'],still['readings']
                        # Core's str-enum metadata is an ordinary valid class
                        # and unit, not an unsupported or guessed kind.
                        from homeassistant.components.sensor import SensorDeviceClass
                        from homeassistant.const import UnitOfTemperature
                        hass.states.async_set(references['temperature'],'21.5',
                            {'device_class':SensorDeviceClass.TEMPERATURE,'unit_of_measurement':UnitOfTemperature.CELSIUS})
                        enum=await candidates_read(208,has_dashboard=True)
                        assert enum['readings']==chosen['readings'],enum['readings']
                        hass.states.async_set(references['illuminance'],'7',
                            {'device_class':'humidity','unit_of_measurement':'%'})
                        conflict=await candidates_read(209,has_dashboard=True)
                        assert {row['kind'] for row in conflict['readings']}=={'temperature'},conflict['readings']
                        assert conflict['light_observation']['illuminance']=={'status':'unknown'}
                        assert not calls,calls
                finally:
                    await admin_ws.close();await limited_ws.close();remove()
        finally:
            await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: authorized native explicit weather reference inspect/preview/confirm, visible presence-anchor, light and device energy projections, explicit unknown/empty scope, zero, duplicates, shared device, denied/revoked/foreign, exact existing reads, no actions')


async def run_yaml_weather(expected_core):
    """Same explicit direct marker in the existing YAML-owned workspace."""
    assert version('homeassistant') == expected_core
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-yaml-weather-') as tmp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(tmp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        hass=await boot(tmp,yaml_owned=True,port=port)
        try:
            from custom_components.pilotsuite_single_action.house_weather_observation import WEATHER_LABEL,WEATHER_LABEL_NAME
            assert_disposable_modules(Path(tmp)/'custom_components'/DOMAIN, '', '.native', '.house_weather_observation')
            assert not hass.config_entries.async_entries(DOMAIN)
            assert hass.data[DOMAIN]._serving()
            actor=await hass.auth.async_create_user('Fixture YAML admin',group_ids=[GROUP_ID_ADMIN])
            registry=er.async_get(hass);labels=lr.async_get(hass)
            label=labels.async_create(WEATHER_LABEL_NAME)
            assert label.label_id==WEATHER_LABEL
            entity=registry.async_get_or_create('weather','fixture_inert','yaml_house_weather').entity_id
            hass.states.async_set(entity,'fog',{})
            refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/')
            async with ClientSession() as session,session.ws_connect(origin+'/api/websocket') as ws:
                assert (await ws.receive_json())['type']=='auth_required'
                await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                assert (await ws.receive_json())['type']=='auth_ok'
                async def overview(ident):
                    await ws.send_json({'id':ident,'type':DOMAIN+'/workspace'})
                    answer=await ws.receive_json(timeout=8)
                    assert answer['id']==ident and answer['success'],answer
                    return answer['result']['weather_observation']
                assert (await overview(1))['status']=='unknown'
                async def edit(ident,**fields):
                    await ws.send_json({'id':ident,'type':DOMAIN+'/weather_reference','entity':entity,
                        'registry_id':registry.async_get(entity).id,**fields})
                    answer=await ws.receive_json(timeout=8)
                    assert answer['id']==ident and answer['success'],answer
                    return answer['result']
                inspected=await edit(2,action='inspect')
                preview=await edit(3,action='preview',present=True,revision=inspected['revision'])
                assigned=await edit(4,action='save',present=True,revision=inspected['revision'],preview=preview['preview'])
                assert assigned['present'] and registry.async_get(entity).labels=={WEATHER_LABEL}
                assert await overview(5)=={'basis':'explicit_native_house_weather_reference','status':'observed',
                                           'entity':entity,'condition':'fog'}
                preview=await edit(6,action='preview',present=False,revision=assigned['revision'])
                removed=await edit(7,action='save',present=False,revision=assigned['revision'],preview=preview['preview'])
                assert not removed['present'] and not registry.async_get(entity).labels
                assert (await overview(8))['status']=='unknown'
                await ws.send_json({'id':9,'type':DOMAIN+'/workspace','include_weather_choices':True})
                response=await ws.receive_json(timeout=8)
                assert response['success'] and response['id']==9,response
                choices=response['result']['weather_choices']
                assert choices['label_status']=='unassigned' and len(choices['items'])==1 and choices['items'][0]['entity']==entity,choices
        finally:await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: existing YAML-owned native workspace explicit weather reference assign/read/remove, no migration')


async def run_atmosphere(expected_core):
    """Actual loaded native static HA scene and existing dry difference."""
    assert version('homeassistant') == expected_core
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-rain-preview-') as tmp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(tmp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        hass=await boot(tmp,fixture_scene=True,port=port)
        try:
            from custom_components.pilotsuite_single_action.house_weather_observation import WEATHER_LABEL,WEATHER_LABEL_NAME,RAIN_SCENE_LABEL,RAIN_SCENE_LABEL_NAME,WORK_SCENE_LABEL,WORK_SCENE_LABEL_NAME
            from custom_components.pilotsuite_single_action import native
            await enroll(hass,'native_workspace')
            assert_disposable_modules(Path(tmp)/'custom_components'/DOMAIN, '', '.native', '.house_weather_observation')
            admin=await hass.auth.async_create_user('Fixture rain admin',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Fixture rain reader',group_ids=[GROUP_ID_READ_ONLY])
            labels=lr.async_get(hass);registry=er.async_get(hass)
            general=labels.async_create('Habitus Zone').label_id
            tag=labels.async_create('Fixture Rain Zone').label_id
            other_tag=labels.async_create('Fixture Other Zone').label_id
            area=ar.async_get(hass).async_create('Fixture Rain Zone',labels={tag})
            zone=registry.async_get_or_create('binary_sensor','fixture_inert','rain_zone')
            registry.async_update_entity(zone.entity_id,area_id=area.id,labels={general,tag})
            anchor=zone.entity_id
            hass.states.async_set(anchor,'on',{'device_class':'occupancy'})
            leaf=registry.async_get_or_create('light','fixture_inert','existing',suggested_object_id='existing')
            assert leaf.entity_id=='light.existing'
            registry.async_update_entity(leaf.entity_id,area_id=area.id,labels={tag})
            hass.states.async_set(leaf.entity_id,'on',{'supported_features':0,'supported_color_modes':['onoff'],'color_mode':'onoff'})
            [scene_state]=hass.states.async_all('scene')
            scene=scene_state.entity_id
            assert registry.async_get(scene) is not None,scene
            control=labels.async_create('PilotSuite Control').label_id
            scene_label=labels.async_create('PilotSuite Zone Scene').label_id
            rain_label=labels.async_create(RAIN_SCENE_LABEL_NAME)
            assert rain_label.label_id==RAIN_SCENE_LABEL
            weather_label=labels.async_create(WEATHER_LABEL_NAME)
            assert weather_label.label_id==WEATHER_LABEL
            registry.async_update_entity(scene,area_id=area.id,labels={tag,control,scene_label})
            weather=registry.async_get_or_create('weather','fixture_inert','rain_weather').entity_id
            registry.async_update_entity(weather,labels={WEATHER_LABEL})
            hass.states.async_set(weather,'rainy',{})
            reader.groups=[Group(name='Fixture rain scoped read',policy={'entities':{'entity_ids':{
                anchor:{'read':True},weather:{'read':True}}}})]
            assert reader.permissions.check_entity(weather,POLICY_READ)
            assert not reader.permissions.check_entity(scene,POLICY_READ)
            weather_reads=[];listing_reads=[];calls=[]
            remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
            original_get=type(hass.states).get
            def tracked_get(machine,entity):
                if machine is hass.states and isinstance(entity,str) and entity.startswith('weather.'):weather_reads.append(entity)
                return original_get(machine,entity)
            original_listing=native.workspace_listing
            def tracked_listing(*args,**kwargs):
                listing_reads.append(args[3]);return original_listing(*args,**kwargs)
            async with ClientSession() as session:
                async def login(user):
                    refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/')
                    ws=await session.ws_connect(origin+'/api/websocket')
                    assert (await ws.receive_json())['type']=='auth_required'
                    await ws.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await ws.receive_json())['type']=='auth_ok';return ws
                async def rpc(ws,ident,route='workspace',**fields):
                    await ws.send_json({'id':ident,'type':DOMAIN+'/'+route,'anchor':anchor,**fields})
                    answer=await ws.receive_json(timeout=8);assert answer['id']==ident
                    return answer
                async def suggest(ws,ident,condition=None,lookup=True):
                    before=len(weather_reads);before_listing=len(listing_reads)
                    answer=await rpc(ws,ident,include_atmosphere_preview=True)
                    assert answer['success'] and set(answer['result'])=={'atmosphere_preview'},answer
                    result=answer['result']['atmosphere_preview']
                    assert weather_reads[before:]==([weather] if lookup else [])
                    assert listing_reads[before_listing:]==[anchor,anchor],listing_reads[before_listing:]
                    if condition is None:
                        assert result=={'basis':'explicit_zone_rain_scene_reference','status':'no_suggestion'},result
                    else:
                        assert result['status']=='suggestion' and result['condition']==condition,result
                        assert result['preview']['type']==DOMAIN+'/scene_difference' and result['preview']['entity']==scene
                        assert set(result['preview'])=={'type','anchor','entity','revision'} and 'proof' not in result
                    return result
                async def intent(ws,ident,matched=False,choice='rain_atmosphere'):
                    before=len(weather_reads);before_listing=len(listing_reads)
                    answer=await rpc(ws,ident,include_intent_preview=choice)
                    assert answer['success'] and set(answer['result'])=={'intent_preview'},answer
                    result=answer['result']['intent_preview']
                    assert weather_reads[before:]==[] and listing_reads[before_listing:]==[anchor,anchor],listing_reads
                    none={'basis':'explicit_selected_zone_intent','intent':choice,'status':'no_suggestion'}
                    if not matched:assert result==none,result
                    else:
                        assert set(result)=={'basis','intent','status','name','preview'} and result['status']=='matched' and result['intent']==choice
                        assert result['preview']['entity']==scene and set(result['preview'])=={'type','anchor','entity','revision'},result
                    return result
                ws=await login(admin);limited=await login(reader)
                try:
                    with patch.object(type(hass.states),'get',tracked_get),patch.object(native,'workspace_listing',tracked_listing):
                        normal=await rpc(ws,1)
                        assert normal['success'] and 'atmosphere_preview' not in normal['result'] and not weather_reads
                        assert any(row['entity']==scene for row in normal['result']['scenes']),normal['result']['scenes']
                        await suggest(ws,2) # no explicit scene marker
                        registry.async_update_entity(scene,labels={tag,control,scene_label,RAIN_SCENE_LABEL})
                        result=await suggest(ws,3,'rainy')
                        preview=result['preview']
                        answer=await rpc(ws,4,'scene_difference',entity=scene,revision=preview['revision'])
                        assert answer['success'],answer
                        assert answer['result']['rows'][0]['entity']==leaf.entity_id
                        assert answer['result']['rows'][0]['status']=='changed',answer
                        assert 'proof' not in answer['result']
                        hass.states.async_set(weather,'pouring',{})
                        await suggest(ws,5,'pouring')
                        hass.states.async_set(weather,'sunny',{})
                        await suggest(ws,6)
                        hass.states.async_set(weather,'rainy',{})
                        duplicate=registry.async_get_or_create('scene','fixture_inert','another_rain_scene')
                        registry.async_update_entity(duplicate.entity_id,labels={tag,RAIN_SCENE_LABEL})
                        await suggest(ws,7)
                        registry.async_update_entity(duplicate.entity_id,labels={other_tag,RAIN_SCENE_LABEL})
                        await suggest(ws,8,'rainy')
                        await suggest(limited,1)
                        registry.async_update_entity(scene,labels={tag,control,RAIN_SCENE_LABEL})
                        await suggest(ws,9) # marker alone not an admitted scene
                        registry.async_update_entity(scene,labels={tag,control,scene_label,RAIN_SCENE_LABEL})
                        registry.async_update_entity(weather,labels=set())
                        await suggest(ws,10,lookup=False)
                        before=len(weather_reads)
                        denied=await rpc(ws,11,include_atmosphere_preview=True,include_device_scope=True)
                        assert not denied['success'] and len(weather_reads)==before
                        # Explicit manual intent works with no weather marker,
                        # never performs a weather read, and only returns the
                        # same admitted static scene dry descriptor.
                        chosen=await intent(ws,12,True)
                        answer=await rpc(ws,13,'scene_difference',entity=scene,revision=chosen['preview']['revision'])
                        assert answer['success'] and answer['result']['rows'][0]['status']=='changed'
                        await intent(limited,2)
                        registry.async_update_entity(duplicate.entity_id,labels={tag,RAIN_SCENE_LABEL})
                        await intent(ws,14)
                        registry.async_update_entity(duplicate.entity_id,labels={other_tag,RAIN_SCENE_LABEL})
                        await intent(ws,15,True)
                        registry.async_update_entity(scene,labels={tag,control,scene_label})
                        await intent(ws,16)
                        # Work is a distinct, explicitly assigned exact native label.
                        await intent(ws,19,choice='work') # missing label and assignment
                        work_label=labels.async_create(WORK_SCENE_LABEL_NAME)
                        assert work_label.label_id==WORK_SCENE_LABEL
                        await intent(ws,20,choice='work') # label alone not enough
                        registry.async_update_entity(scene,labels={tag,control,scene_label,WORK_SCENE_LABEL})
                        chosen=await intent(ws,21,True,choice='work')
                        answer=await rpc(ws,22,'scene_difference',entity=scene,revision=chosen['preview']['revision'])
                        assert answer['success'] and answer['result']['rows'][0]['status']=='changed'
                        await intent(ws,23) # work never substitutes for rain
                        await intent(limited,3,choice='work')
                        registry.async_update_entity(duplicate.entity_id,labels={tag,WORK_SCENE_LABEL})
                        await intent(ws,24,choice='work')
                        registry.async_update_entity(duplicate.entity_id,labels={other_tag,WORK_SCENE_LABEL})
                        await intent(ws,25,True,choice='work')
                        registry.async_update_entity(scene,labels={tag,control,scene_label})
                        await intent(ws,26,choice='work')
                        before=len(listing_reads)
                        assert not (await rpc(ws,17,include_intent_preview='rain_atmosphere',include_atmosphere_preview=True))['success']
                        assert not (await rpc(ws,18,include_intent_preview='unknown'))['success']
                        assert not (await rpc(ws,27,include_intent_preview='work',include_atmosphere_preview=True))['success']
                        assert len(listing_reads)==before and not calls,calls
                        assert hass.states.get(leaf.entity_id).state=='on'
                finally:await ws.close();await limited.close();remove()
        finally:await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: explicit rain/work markers + exact current weather + existing static scene dry difference; no scene/music/light execution')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expected-core',required=True,choices=('2026.12.2','2026.12.3'))
    parser.add_argument('--phase',choices=('normal','yaml','atmosphere','reference-class'))
    args=parser.parse_args()
    if args.phase=='reference-class':
        assert version('homeassistant')==args.expected_core
        sys.path.insert(0,str(ROOT))
        from custom_components.pilotsuite_single_action import native
        assert Path(native.__file__).resolve()==ROOT/'custom_components'/DOMAIN/'native.py'
        check_reference_classes(native)
    elif args.phase:
        fixture={'normal':run,'yaml':run_yaml_weather,'atmosphere':run_atmosphere}[args.phase]
        asyncio.run(asyncio.wait_for(fixture(args.expected_core),90))
    else:
        # Disposable Core installs must each load their own copied integration
        # modules. A second boot in the same interpreter retains the first
        # custom_components namespace and can silently test old module bytes.
        # Keep the existing combined 90-second deadline and surface failures.
        deadline=time.monotonic()+90
        for phase in ('normal','yaml','atmosphere'):
            subprocess.run([sys.executable,__file__,'--expected-core',args.expected_core,'--phase',phase],
                           check=True,timeout=max(0.1,deadline-time.monotonic()))

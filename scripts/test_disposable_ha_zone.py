"""Protocol acceptance against an actual, disposable Home Assistant Core.

CI-only. Temporary config and in-memory synthetic observations; no household
credentials, defaults/discovery or installed-system changes. PilotSuite uses its
unmodified HTTP/WS client, durable plans and publisher against real HA APIs.
"""
from __future__ import annotations

import asyncio
from copy import deepcopy
from dataclasses import replace
import hashlib
from datetime import UTC, datetime
import json
import logging
from pathlib import Path
import tempfile
import time
from unittest.mock import patch

import os
import sys

from pilotsuite.core.settings import Settings
from pilotsuite.core.organization import identity, same_identity, binding_view
from pilotsuite.core.selections import SelectionConflict
from pilotsuite.ha.client import READ_COMMANDS, HomeAssistantError
from pilotsuite.core.zone_presence import DEFAULTS
from pilotsuite.core.zone_presence_store import KEY
from pilotsuite.service import PilotSuiteService


async def wait_state(client, eid, expected):
    """Read-only settling: never replay a mutating command."""
    async with asyncio.timeout(10):
        while True:
            current = (await client.zone_output_states()).get(eid, {}).get('state')
            if current == expected:
                return
            await asyncio.sleep(.1)


async def main():
    logging.basicConfig(level=logging.WARNING)
    with tempfile.TemporaryDirectory(prefix='pilotsuite-actual-ha-') as temp:
        root = Path(temp)
        app_dir = root / 'app'
        app_dir.mkdir()
        child = await asyncio.create_subprocess_exec(
            os.environ['HA_PROTOCOL_PYTHON'],str(Path(__file__).with_name('disposable_ha_fixture.py')),
            '--zone-presence-existing-package',
            stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,
            stderr=None)

        async def receive():
            async with asyncio.timeout(180):
                while line:=await child.stdout.readline():
                    if line.startswith(b'PILOTSUITE_PROTOCOL:'):
                        return json.loads(line[len(b'PILOTSUITE_PROTOCOL:'):])
                raise RuntimeError('Disposable Home Assistant stopped without a response')

        async def fixture(value=None):
            child.stdin.write((json.dumps({'operation':'source','value':value})+'\n').encode())
            await child.stdin.drain()
            assert (await receive()).get('settled') is True

        service = None
        try:
            info=await receive()
            assert info.get('threshold_readback') is True
            print('ok - HA helper saved without dispatch; entry condition and measured threshold trigger used the new value',flush=True)
            port=info['port'];token=info.pop('token');source_id=info['source']
            service = PilotSuiteService(Settings(app_dir, app_dir/'options.json',
                golden_zone_area_ids=(info['area'],), supervisor_token=token,
                ha_ws_url=f'ws://127.0.0.1:{port}/api/websocket'))
            await service.selections.initialize()
            # The other process owns real HA; no app dependency is replaced or mocked.
            snapshot = await service.client.snapshot()
            await service.world.replace(snapshot)
            await service.zones.bootstrap((info['area'],))
            zone = (await service.zones.list())[0]
            zid = zone['zone_id']
            definition = {k:zone[k] for k in ('name','area_ids','extra_entity_ids','enabled','profile')}
            definition.update(name='Protocol Küche', enabled=True)
            await service.zones.save(definition, zid, zone['revision'])
            inv = await service.selection_inventory(zid)
            await service.selections.patch(zid, inv['revision'], {source_id:'relevant'})
            service._connected = service._stream_connected = True
            service._last_refresh_at = datetime.now(UTC).isoformat()
            spec = deepcopy(DEFAULTS)
            spec.update(grace_seconds=2, clear_seconds=0, sources=[{
                'entity_id':source_id, 'kind':'continuous', 'required':True,
                'max_age':0, 'group':source_id, 'can_start':True, 'active_states':['on']}])

            async def revision():
                return (await service.selection_inventory(zid))['revision']

            async def observe(value=None):
                await fixture(value)
                await service.world.replace(await service.client.snapshot())
                service._last_refresh_at = datetime.now(UTC).isoformat()
                async with service._projection_lock:
                    await service._zone_presence_tick_locked()

            # The stock historical installation is owned only by this isolated
            # fixture. No new PilotSuite timer or verified creation plan is
            # synthesized; every helper identity is independently read from Core.
            prefix='ps_'+hashlib.sha256(zid.encode()).hexdigest()[:12]+'_'
            e={role:domain+'.'+prefix+role for role,domain in (
                ('anwesenheit_intern','input_boolean'),('entscheidung_gueltig','input_boolean'),
                ('gueltig_bis','input_datetime'),('nachlauf','timer'))}
            existing_timer='timer.'+prefix+'fixture_existing_timer'
            assert info['version']=='2026.9.3' and info['area']==zid=='protocol_room'
            assert info['historical_presence_fixture']=={'roles':e,'existing_timer':existing_timer}

            async def registry_rows(client):
                result=await client.zone_output_registry()
                by_id={row['entity_id']:row for row in result}
                assert len(by_id)==len(result)
                return by_id

            async def collections(client,domain):
                result=await client.helper_collection(domain)
                by_id={row['id']:row for row in result}
                assert len(by_id)==len(result)
                return by_id

            registry_before=await registry_rows(service.client)
            timers_before=await collections(service.client,'timer')
            for eid in [*e.values(),existing_timer]:
                domain,name=eid.split('.',1)
                row=registry_before[eid]
                assert row['platform']==domain and row['unique_id']==name and row['disabled_by'] is None
                assert [other['entity_id'] for other in registry_before.values()
                        if same_identity(row,other)]==[eid]
            assert set(await collections(service.client,'input_boolean'))=={
                e[role].split('.',1)[1] for role in ('anwesenheit_intern','entscheidung_gueltig')}
            assert set(timers_before)=={e['nachlauf'].split('.',1)[1],existing_timer.split('.',1)[1]}
            initial=await service.client.zone_output_states()
            # input_datetime/list is not an admitted helper_collection;
            # its two capabilities come from the already supported State read.
            lease=initial[e['gueltig_bis']]['attributes']
            assert lease['editable'] is True and lease['has_date'] is True and lease['has_time'] is True
            for eid,duration in ((e['nachlauf'],'0:00:02'),(existing_timer,'0:03:00')):
                assert initial[eid]['state']=='idle'
                assert initial[eid]['attributes']['duration']==duration
                assert initial[eid]['attributes']['restore'] is True
                item=timers_before[eid.split('.',1)[1]]
                assert item['duration']==duration and item['restore'] is True

            # The still supported real Boolean create and reconnect must verify.
            config_before=await service.context.get(zid)
            single=await service.zone_package_preview(zid,{'revision':await revision(),
                        'helper_role':'presence_status','duration_seconds':None})
            result=await service.zone_package_apply(zid,single['id'],{'sha256':single['sha256'],'confirm':True})
            assert result['state']=='verified'
            eid=single['operations'][0]['entity_id']
            await wait_state(service.client,eid,'off')
            assert await service.context.get(zid)==config_before
            created=await registry_rows(service.client)
            assert set(created)-set(registry_before)=={eid}
            assert all(created[k]==v for k,v in registry_before.items())
            await service.client.close()
            await service.client.start()
            repeated=await service.zone_package_apply(zid,single['id'],{'sha256':single['sha256'],'confirm':True})
            assert repeated['state']=='verified' and repeated['write_repeated'] is False
            assert await registry_rows(service.client)==created

            # Legacy single timer creation now deliberately fails closed. The
            # spy records only categorical command names and forwards each
            # real command unchanged; no mocked transport or fabricated ACK.
            timer_plan=await service.zone_package_preview(zid,{'revision':await revision(),
                        'helper_role':'presence_timer','duration_seconds':180})
            assert len(timer_plan['operations'])==1
            timer_operation=timer_plan['operations'][0]
            timer_name=prefix+'bestand_presence_timer'
            assert (timer_operation['role'],timer_operation['domain'],timer_operation['name'],
                    timer_operation['entity_id'],timer_plan['details']['grace_seconds'])==(
                        'presence_timer','timer',timer_name,'timer.'+timer_name,180)
            assert timer_operation['entity_id'] not in created
            sender=service.client._command
            create=service.client.zone_create_storage_helper
            wire=[];creation_calls=[];creation_refusals=[]
            async def observed_send(socket,request_id,command):
                wire.append(command['type'])
                return await sender(socket,request_id,command)
            async def observed_create(*args,**kwargs):
                creation_calls.append((args,dict(kwargs)))
                try:
                    return await create(*args,**kwargs)
                except HomeAssistantError as error:
                    creation_refusals.append((type(error),str(error)))
                    raise
            with (patch.object(service.client,'_command',new=observed_send),
                  patch.object(service.client,'zone_create_storage_helper',new=observed_create)):
                denied=await service.zone_package_apply(zid,timer_plan['id'],
                                    {'sha256':timer_plan['sha256'],'confirm':True})
            # A different early error can also produce attention/unknown.
            # Require the actual timer method's one precise pre-wire refusal.
            assert creation_calls==[(('timer',timer_name),{'grace_seconds':180})]
            assert creation_refusals==[(HomeAssistantError,
                'Timeranlage nicht dauerhaft bestätigt; vorhandenen HA-Timer zuordnen.')]
            assert denied['state']=='attention'
            assert len(denied['operations'])==1 and denied['operations'][0]['outcome']=='unknown'
            assert not denied['operations'][0].get('receipt')
            assert 'config/entity_registry/list' in wire and set(wire)<=READ_COMMANDS and 'timer/create' not in wire
            assert await registry_rows(service.client)==created and await collections(service.client,'timer')==timers_before
            assert await service.context.get(zid)==config_before

            # Existing timer binding is mapping-only, then explicitly cleared
            # before the separate historical owned-package publisher fixture.
            await service.world.replace(await service.client.snapshot())
            mapping_wire=[];mapping_flows=[]
            sender=service.client._command
            template_flow=service.client._zone_template_flow
            async def observed_mapping_send(socket,request_id,command):
                mapping_wire.append(command['type'])
                return await sender(socket,request_id,command)
            async def observed_mapping_flow(*args,**kwargs):
                mapping_flows.append('template_flow')
                return await template_flow(*args,**kwargs)
            with (patch.object(service.client,'_command',new=observed_mapping_send),
                  patch.object(service.client,'_zone_template_flow',new=observed_mapping_flow)):
                mapped=await service.organization_save(zid,{'revision':await revision(),'timing':'timer',
                            'assignments':{'presence_timer':[existing_timer]},'confirm':True})
            assert mapping_wire==[] and mapping_flows==[]
            state=(await service.client.zone_output_states())[existing_timer]
            assert state['state']=='idle' and state['attributes']['duration']=='0:03:00'
            assert state['attributes']['restore'] is True
            assert mapped['saved'] is True and mapped['control_enabled'] is False
            mapped_cfg=await service.context.get(zid)
            assert mapped_cfg['organization']['assignments']['presence_timer']==[identity(created[existing_timer])]
            view=binding_view(mapped_cfg,await service.world.organization_catalog())
            assert view['authority']=='mapping_only' and view['assignments']['presence_timer'][0]['status']=='bound'
            with (patch.object(service.client,'_command',new=observed_mapping_send),
                  patch.object(service.client,'_zone_template_flow',new=observed_mapping_flow)):
                cleared=await service.organization_save(zid,{'revision':await revision(),'timing':'observe',
                            'assignments':{},'confirm':True})
            assert mapping_wire==[] and mapping_flows==[]
            state=(await service.client.zone_output_states())[existing_timer]
            assert state['state']=='idle' and state['attributes']['duration']=='0:03:00'
            assert state['attributes']['restore'] is True
            assert cleared['saved'] is True and cleared['control_enabled'] is False
            assert not (await service.context.get(zid))['organization']['assignments']
            assert await registry_rows(service.client)==created and await collections(service.client,'timer')==timers_before

            # Real canonical read-only service on its OWN temporary app DB,
            # same isolated Core, distinct zone identity: no occupied helper
            # collision masquerades as the timer preclaim guard.
            gate_dir=root/'canonical-denial';gate_dir.mkdir()
            gate=PilotSuiteService(replace(service.settings,data_dir=gate_dir,
                    options_path=gate_dir/'options.json',canonical_build=True))
            try:
                assert gate.client._read_only is True
                await gate.selections.initialize()
                await gate.world.replace(await gate.client.snapshot())
                gate_zone=await gate.zones.save({'name':'Protocol Gate','area_ids':[],
                            'extra_entity_ids':[source_id],'enabled':False,'profile':'observe'})
                gate_id=gate_zone['zone_id']
                gate_inv=await gate.selection_inventory(gate_id)
                await gate.selections.patch(gate_id,gate_inv['revision'],{source_id:'relevant'})
                await gate.zone_presence_configure(gate_id,{'revision':(await gate.selection_inventory(gate_id))['revision'],
                            'spec':spec,'mode':'compare'})
                for fields in ({'helper_role':'presence_timer','duration_seconds':180},{}):
                    gate_plan=await gate.zone_package_preview(gate_id,{'revision':(await gate.selection_inventory(gate_id))['revision'],**fields})
                    assert len(gate_plan['operations'])==(1 if fields else 5)
                    assert any(op['domain']=='timer' for op in gate_plan['operations'])
                    gate_wire=[];gate_sender=gate.client._command
                    async def observed_gate(socket,request_id,command):
                        gate_wire.append(command['type'])
                        return await gate_sender(socket,request_id,command)
                    with patch.object(gate.client,'_command',new=observed_gate):
                        try:
                            await gate.zone_package_apply(gate_id,gate_plan['id'],{'sha256':gate_plan['sha256'],'confirm':True})
                        except SelectionConflict as error:
                            assert str(error).startswith('Timeranlage nicht dauerhaft bestätigt.')
                        else:
                            raise AssertionError('canonical timer/package unexpectedly accepted')
                    assert gate_wire==[]
                    assert await gate.plans.organization_plan_get(gate_id,gate_plan['id'])==gate_plan
                    assert gate_plan['state']=='preview'
                    assert await registry_rows(gate.client)==created
                    assert (await gate.context.get(gate_id))[KEY]['package'] is None
            finally:
                await gate.client.close()
            print('ok 0 - real Boolean create/reconnect, existing timer mapping, legacy timer no-write and canonical preclaim refusal',flush=True)

            # The permitted real template config flow and exact independent
            # registry/metadata receipt give the fifth fixture-owned output.
            # The four other roles were loaded via actual Core storage above.
            await service.zone_presence_configure(zid,{'revision':await revision(),'spec':spec,'mode':'compare'})
            before_template=await registry_rows(service.client)
            e['sensor']='binary_sensor.protocol_kueche_anwesenheit'
            assert e['sensor'] not in before_template
            flow=await service.client.zone_create_binary_sensor(e['sensor'].split('.',1)[1],
                    e['anwesenheit_intern'],e['entscheidung_gueltig'],e['gueltig_bis'])
            entry=flow.get('result') or {}
            entry_id=(entry.get('entry_id') if isinstance(entry,dict) else None) or flow.get('entry_id')
            assert isinstance(entry_id,str) and entry_id
            actual=await registry_rows(service.client)
            assert set(actual)-set(before_template)=={e['sensor']}
            assert all(actual[k]==v for k,v in before_template.items())
            public=actual[e['sensor']]
            assert public['platform']=='template' and public['config_entry_id']==entry_id
            assert public['unique_id'] and public['disabled_by'] is None
            await service.client.zone_set_metadata(e['sensor'],name='Protocol Küche Anwesenheit',labels=public['labels'] or [])
            actual=await registry_rows(service.client);named=actual[e['sensor']]
            assert same_identity(identity(public),named) and named['name']=='Protocol Küche Anwesenheit'
            assert named['config_entry_id']==entry_id and named['disabled_by'] is None
            assert all(actual[k]==v for k,v in before_template.items())
            assert len(set(e.values()))==len(e)==5
            identities={role:identity(actual[entity]) for role,entity in e.items()}
            assert all(value['unique_id'] and value['platform'] for value in identities.values())

            # Setup of an already-existing owned publisher fixture in the
            # disposable app DB, using exactly the historical package shape.
            # No creation plan is marked verified or claimed by this setup.
            # Every output comes exclusively from the opt-in Core fixture or
            # its real template flow above; no foreign helper is adopted.
            package={'plan_id':'fixture_historical_presence_package','entities':e,'identities':identities}
            historical=deepcopy((await service.context.get(zid))[KEY])
            assert historical.get('package') is None and historical['mode']=='compare'
            existing_plans=await service.plans.organization_plans(zid)
            assert all(plan['id']!=package['plan_id'] and plan['kind']!='presence_package' for plan in existing_plans)
            historical['package']=package
            await service.context.save_zone_presence(zid,await revision(),historical)
            assert (await service.context.get(zid))[KEY]==historical
            assert await service.plans.organization_plans(zid)==existing_plans
            await wait_state(service.client,e['sensor'],'unavailable')
            print('ok 1 - four restored stock storage outputs and real template flow; existing publisher fixture, not new package creation',flush=True)

            await observe('on')
            await service.zone_presence_configure(zid, {'revision':await revision(), 'spec':spec, 'mode':'publish'})
            await observe()
            await service._zone_publish_all()
            await wait_state(service.client, e['sensor'], 'on')
            assert service._zone_views[zid]['publication'] == 'verified'
            await observe('off')
            deadline = service._zone_views[zid]['current']['deadline']
            await service._zone_publish_all()
            await wait_state(service.client, e['nachlauf'], 'active')
            await asyncio.sleep(max(0, deadline-time.time())+.25)
            await observe()
            await service._zone_publish_all()
            await wait_state(service.client, e['sensor'], 'off')
            print('ok 2 - real publisher: occupied, timer, grace expiry and public off', flush=True)

            await observe('on')
            await service._zone_publish_all()
            await wait_state(service.client, e['sensor'], 'on')
            await observe('unavailable')
            await service._zone_publish_all()
            await wait_state(service.client, e['sensor'], 'unavailable')
            assert (await service.client.zone_output_states())[e['anwesenheit_intern']]['state'] == 'on'
            print('ok 3 - input outage invalidates public sensor without false owner.off', flush=True)

            # Real labels/metadata; restoration uses the existing explicit inverse plan.
            for label in ('Protocol Room','Habitus Übersicht','Habitus Diagnose'):
                await service.client.zone_create_label(label)
            labels = await service.client.zone_labels()
            zone_label = next(l['label_id'] for l in labels if l['name']=='Protocol Room')
            before = next(r for r in await service.client.zone_output_registry() if r['entity_id']==source_id)
            op = await service.ontology_preview(zid, {'revision':await revision(), 'entity_id':source_id,
                'name':'Protocol · Presence', 'zone_label':zone_label, 'roles':['Habitus Übersicht'], 'target_entity_id':None})
            result = await service.ontology_apply(zid,op['id'],{'sha256':op['sha256'],'confirm':True})
            assert result['state'] == 'verified'
            inverse = await service.ontology_restore_preview(zid,op['id'],{'revision':await revision()})
            result = await service.ontology_apply(zid,inverse['id'],{'sha256':inverse['sha256'],'confirm':True})
            assert result['state'] == 'verified'
            after = next(r for r in await service.client.zone_output_registry() if r['entity_id']==source_id)
            assert (before['name'], before['labels']) == (after['name'], after['labels'])
            print('ok 4 - real name/label application and explicit rollback preserve registry identity', flush=True)

            # Fresh zone plus native label creation uses one durable metadata plan.
            # No household principal, actor, automation or existing assignment.
            from pilotsuite.core.zone_structure import setup_profile, KEY as STRUCTURE
            await service.world.replace(await service.client.snapshot())
            profile = setup_profile({'label_id':None, 'label_name':'Protocol New Zone',
                'entity_ids':[source_id], 'relevant_entity_ids':[]}, await service.client.zone_labels(),
                await service.world.organization_catalog())
            new_zone = await service.zones.save({'name':'Protocol New Zone','area_ids':[],
                'extra_entity_ids':[source_id],'enabled':False,'profile':'observe'}, setup=profile,relevant=[])
            structure_plan = await service.structure_label_preview(new_zone['zone_id'], {'revision':new_zone['revision']})
            args = {'sha256':structure_plan['sha256'],'confirm':True}
            linked = await service.ontology_apply(new_zone['zone_id'],structure_plan['id'],args)
            assert linked['state']=='verified', json.dumps(linked,default=str)
            assert linked['binding']['label_id'] in (await service.client.zone_registry_entry(source_id))['labels']
            cfg = await service.context.get(new_zone['zone_id'])
            assert cfg[STRUCTURE]['label_id']==linked['binding']['label_id']
            assert not (await service.ontology_apply(new_zone['zone_id'],structure_plan['id'],args))['write_repeated']
            from pilotsuite.core.zone_structure import verify_structure
            areas=await service.client.zone_structure_areas()
            assert info['area'] in {row['area_id'] for row in areas}
            verified=verify_structure(cfg[STRUCTURE],await service.client.zone_labels(),
                await service.client.zone_output_registry(),await service.client.zone_label_devices(),areas,[])
            assert verified['state']=='synchronized',json.dumps(verified)
            assert verified['control_accepted'] is False

            reverse = await service.ontology_restore_preview(new_zone['zone_id'],structure_plan['id'], {'revision':linked['binding']['revision']})
            restored = await service.ontology_apply(new_zone['zone_id'],reverse['id'],{'sha256':reverse['sha256'],'confirm':True})
            assert restored['state']=='verified', json.dumps(restored,default=str)
            assert linked['binding']['label_id'] not in (await service.client.zone_registry_entry(source_id))['labels']
            assert any(row['label_id']==linked['binding']['label_id'] for row in await service.client.zone_labels())
            print('ok 6 - native zone label create, entity metadata, atomic binding, no replay and metadata restore', flush=True)

            # A real client restart preserves the existing native helper identities.
            identities = deepcopy(package['identities'])
            await service.client.close()
            await service.client.start()
            rows = {r['entity_id']:r for r in await service.client.zone_output_registry()}
            assert all(same_identity(identities[k], rows[v]) for k,v in e.items())
            assert await collections(service.client,'timer')==timers_before
            assert not (await service.context.get(zid))['learning']
            print('ok 5 - reconnect preserves identity and learning remains unchanged', flush=True)
            print(json.dumps({'actual_homeassistant': info['version'], 'tests':7,
                'scope':'disposable Core APIs, not household or Supervisor principal attestation'}), flush=True)
        finally:
            if service is not None:
                await service.client.close()
            if child.returncode is None:
                child.stdin.write(b'{"operation":"stop"}\n')
                await child.stdin.drain()
                child.stdin.close()
                try:
                    await asyncio.wait_for(child.wait(),timeout=30)
                except TimeoutError:
                    child.terminate()
                    await asyncio.wait_for(child.wait(),timeout=10)


if __name__ == '__main__':
    from test_disposable_ha_trace import main as trace_main
    from test_disposable_ha_native_workspace import main as native_workspace_main
    from test_disposable_brain_recorder import main as brain_recorder_main
    problems=[]
    for label,test in [('zone protocol',main),('native trace',trace_main),
                       ('native workspace',native_workspace_main),('Brain Recorder',brain_recorder_main)]:
        try:
            asyncio.run(test())
        except Exception as error:
            error.add_note(label)
            problems.append(error)
    if problems:
        raise ExceptionGroup('Disposable Core failed acceptance',problems)

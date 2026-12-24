"""Start the candidate companion in real disposable Core; never dispatch to equipment."""
import asyncio
import json
import os
from pathlib import Path
from aiohttp import ClientSession


async def main():
    fixture=Path(__file__).with_name('disposable_ha_fixture.py')
    child=await asyncio.create_subprocess_exec(os.environ['HA_PROTOCOL_PYTHON'],str(fixture),'--native-zones',
        stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE)
    try:
        async with asyncio.timeout(180):
            while line:=await child.stdout.readline():
                if line.startswith(b'PILOTSUITE_PROTOCOL:'):
                    info=json.loads(line.partition(b':')[2]);break
            else:
                raise RuntimeError('No native companion startup receipt')
        token=info.pop('token')
        address=f"ws://127.0.0.1:{info['port']}/api/websocket"
        async with ClientSession() as session:
            async with session.ws_connect(address) as socket:
                assert (await socket.receive_json())['type']=='auth_required'
                await socket.send_json({'type':'auth','access_token':token})
                assert (await socket.receive_json())['type']=='auth_ok'
                seq=0
                async def read(kind, *, success=True, **fields):
                    nonlocal seq
                    seq+=1
                    await socket.send_json({'id':seq,'type':kind,**fields})
                    async with asyncio.timeout(10):
                        while True:
                            result=await socket.receive_json()
                            if result.get('id')==seq:
                                assert result.get('success') is success, (kind,result.get('error'))
                                return result['result'] if success else result['error']
                panels=await read('get_panels')
                assert panels['pilotsuite-zone']['config']['pilotsuite_control_protocol']>=2
                workspace='pilotsuite_single_action/workspace'
                home=await read(workspace)
                expected={row['anchor']:row['light'] for row in info['native']}
                assert len(expected)==13 and {row['anchor'] for row in home['zones']}==set(expected)
                visual={row['anchor']:row['visual_id'] for row in info['native']}
                assert len(set(visual.values()))==13
                assert {row['anchor']:row['visual_id'] for row in home['zones']}==visual
                for anchor,light in expected.items():
                    zone=await read(workspace,anchor=anchor)
                    assert zone['visual_id']==visual[anchor]
                    assert [row['entity'] for row in zone['members'] if row['entity'].startswith('light.')]==[light]
                    inspect=await read('pilotsuite_single_action/inspect',anchor=anchor,entity=light)
                    assert inspect['value']=='off' and not inspect.get('actions')
                lux=info['native_lux']
                prefix='pilotsuite_single_action/'
                # Actual manual helper membership and revision; label does not grant an action.
                manual_zone=await read(workspace,anchor=lux['anchor'],include_device_scope=True)
                manual=manual_zone['manual_lighting']
                assert manual['helper']==lux['manual_helper'] and manual['targets']==[lux['manual_light']]
                assert manual_zone['device_scope']['manual_lighting']==manual
                assert manual['control']['value']=='off' and len(manual['control']['revision'])==64
                manual_status=await read(prefix+'inspect',anchor=lux['anchor'],entity=lux['manual_helper'])
                assert manual_status['revision']==manual['control']['revision'] and manual_status['reported']==manual['control']['reported']
                assert manual_status['value']=='off' and not manual_status['actions']
                # Same real loaded automation and HA label/permission projection; no grant/write.
                helpers=await read(workspace,anchor=lux['anchor'],include_rule_parameters=True)
                conditions=[row for row in helpers['rule_parameters'] if row['entity']==lux['condition_helper']]
                condition,=conditions
                assert condition['kind']=='lux_condition' and condition['lx']==25 and condition['unit']=='lx'
                assert condition['rule']==lux['condition_rule'] and condition['condition_scope']=='global'
                assert condition['condition_index']==0 and condition['condition_sensor']==lux['sensor'] and condition['condition_bound']=='below'
                assert len(condition['config_revision'])==64 and len(condition['binding_revision'])==64
                topology=await read(prefix+'brain_topology',anchor=lux['anchor'])
                configured,=[row for row in topology['rules'] if row['entity']==lux['condition_rule']]
                group,=[row for row in configured['conditions'] if row['scope']=='global']
                assert group['items'][0]['below']==lux['condition_helper'] and group['items'][0]['entities']==[lux['sensor']]
                assert not any(row.get('kind')=='lux_condition' for row in helpers['rule_parameters'] if row['entity']==lux['helper'])
                ungranted=await read(prefix+'inspect',anchor=lux['anchor'],entity=lux['condition_helper'])
                assert float(ungranted['value'])==25 and not ungranted.get('parameter')
                scope={'anchor':lux['anchor'],'entity':lux['helper']}
                before=await read(prefix+'inspect',**scope)
                assert float(before['value'])==40 and before['unit']=='lx' and not before.get('parameter')
                await read(prefix+'change',operation='grant',user_id=lux['user'],zone_id=lux['anchor'],
                           registry_id=before['registry_id'],binding_revision=before['revision'],
                           member_id=lux['helper'],action='set_lux')
                ready=await read(prefix+'inspect',**scope)
                assert ready['parameter']=='set_lux' and ready['rule_parameter']['entity']==lux['rule']
                request={**scope,'revision':ready['revision'],'reported':ready['reported'],
                         'action':'set_lux','amount':50,'undo':False}
                proof=await read(prefix+'parameter',**request)
                receipt=await read(prefix+'confirm',proof=proof['proof'])
                after=await read(prefix+'inspect',**scope)
                assert receipt['status']=='submitted' and receipt['context']==after['context']
                assert float(after['value'])==50 and before['revision']==after['revision']
                assert (await read(prefix+'confirm',success=False,proof=proof['proof']))['code']=='refused'
                assert (await read(prefix+'parameter',success=False,**request))['code']=='unavailable'
                for anchor,light in expected.items():
                    assert (await read(prefix+'inspect',anchor=anchor,entity=light))['value']=='off'
                async def fixture_command(operation):
                    child.stdin.write((json.dumps({'operation':operation})+'\n').encode())
                    await child.stdin.drain()
                    async with asyncio.timeout(10):
                        line=await child.stdout.readline()
                        assert line.startswith(b'PILOTSUITE_PROTOCOL:')
                        return json.loads(line.partition(b':')[2])
                assert await fixture_command('native_lux_audit')=={'native_crossing':0}
                print('ok - paired Core companion; 13 exact native zone memberships; Lux save/readback and stale rejection; no lighting dispatch',flush=True)
                await read('input_number/create',name='Protocol Native Percentage',min=0,max=100,step=5,
                           initial=40,unit_of_measurement='%')
                percent=await fixture_command('link_native_percent')
                scope={'anchor':lux['anchor'],'entity':percent['helper']}
                before=await read(prefix+'inspect',**scope)
                assert before['unit']=='%' and not before.get('parameter') and float(before['value'])==40
                # Actual loaded literal % owner trigger; no new grant or action for this read.
                workspace_rows=await read(workspace,anchor=lux['anchor'],include_rule_parameters=True)
                percent_row,=[row for row in workspace_rows['rule_parameters'] if row['entity']==percent['helper']]
                assert percent_row['kind']=='percent_trigger' and percent_row['percent']==40 and percent_row['unit']=='%'
                assert percent_row['rule']==percent['rule'] and percent_row['binding_revision']==before['revision'] and len(percent_row['config_revision'])==64
                topology=await read(prefix+'brain_topology',anchor=lux['anchor'])
                owner,=[row for row in topology['rules'] if row['entity']==percent['rule']]
                assert [source for source in owner['sources'] if source.get('entity')==percent['helper']]==[{'kind':'state','entity':percent['helper']}]
                await read(prefix+'change',operation='grant',user_id=lux['user'],zone_id=lux['anchor'],
                           registry_id=before['registry_id'],binding_revision=before['revision'],
                           member_id=percent['helper'],action='set_percent')
                ready=await read(prefix+'inspect',**scope)
                assert ready['parameter']=='set_percent' and ready['rule_parameter']['entity']==percent['rule']
                request={**scope,'revision':ready['revision'],'reported':ready['reported'],
                         'action':'set_percent','amount':55,'undo':False}
                assert (await read(prefix+'parameter',success=False,**{**request,'amount':53}))['code']=='unavailable'
                proof=await read(prefix+'parameter',**request)
                assert await fixture_command('native_percent_audit')=={'percent_events':percent['baseline']}
                receipt=await read(prefix+'confirm',proof=proof['proof'])
                after=await read(prefix+'inspect',**scope)
                assert receipt['status']=='submitted' and receipt['context']==after['context']
                assert float(after['value'])==55 and before['revision']==after['revision']
                assert (await read(prefix+'confirm',success=False,proof=proof['proof']))['code']=='refused'
                assert await fixture_command('native_percent_audit')=={'percent_events':percent['baseline']+1}
                print('ok - percentage helper save and readback immediately fired exactly one native fixture rule event',flush=True)
                end=info['native_end']
                # The percent-helper fixture deliberately created a second
                # area with the same zone label. That must now fail closed for
                # zone-end, even though its exact script still has both roles.
                assert await read(prefix+'end_status',anchor=end['anchor'])=={'available':False}
                assert (await read(prefix+'end_preview',success=False,anchor=end['anchor']))['code']=='unavailable'
                assert await fixture_command('native_zone_end_audit')=={'end_events':0}
                script=await read('config/entity_registry/get',entity_id=end['script'])
                original=await read('config/entity_registry/get',entity_id=end['anchor'])
                subroom_helper=await read('config/entity_registry/get',entity_id=percent['helper'])
                areas=await read('config/area_registry/list')
                original_area,=[row for row in areas if row['area_id']==original['area_id']]
                duplicate,=[row for row in areas if row['area_id']==subroom_helper['area_id']]
                assert duplicate['name']=='Native Zone 00 Subroom' and duplicate['area_id']!=original_area['area_id']
                tag,=(set(original['labels'])&set(original_area['labels']))-{'habitus_zone'}
                assert {tag,'pilotsuite_control','pilotsuite_zone_end'}<=set(script['labels'])
                assert script['area_id']==original_area['area_id']
                assert {row['area_id'] for row in areas if tag in row['labels']}=={original_area['area_id'],duplicate['area_id']}
                # Retire only the test-created competing area tag after its
                # percent-helper checks. Preserve script identity and roles;
                # no permission, grant or script action is created here.
                remaining=set(duplicate['labels'])-{tag}
                restored_area=await read('config/area_registry/update',area_id=duplicate['area_id'],labels=sorted(remaining))
                assert restored_area['area_id']==duplicate['area_id'] and set(restored_area['labels'])==remaining
                assert {row['area_id'] for row in await read('config/area_registry/list') if tag in row['labels']}=={original_area['area_id']}
                reloaded=await read('config/entity_registry/get',entity_id=end['script'])
                assert (reloaded['id'],reloaded['entity_id'],reloaded['unique_id'],set(reloaded['labels']))==(
                    script['id'],script['entity_id'],script['unique_id'],set(script['labels']))
                assert await fixture_command('native_zone_end_audit')=={'end_events':0}
                print('ok - duplicate native area tag denied zone-end without grant or action; only fixture tag retired',flush=True)
                before=await read(prefix+'end_status',anchor=end['anchor'])
                assert before['available'] is False and before['entity']==end['script']
                assert (await read(prefix+'end_preview',success=False,anchor=end['anchor']))['code']=='unavailable'
                grant=before['grant_binding']
                assert grant['entity']==end['script'] and grant['registry']==script['id'] and grant['zone']==end['anchor']
                assert len(grant['revision'])==64
                decision={'user_id':end['user'],'zone_id':grant['zone'],'registry_id':grant['registry'],
                          'binding_revision':grant['revision'],'member_id':grant['entity'],'action':'end_zone'}
                await read(prefix+'change',operation='grant',**decision)
                assert (await read(prefix+'end_status',anchor=end['anchor']))['available'] is True
                proof=await read(prefix+'end_preview',anchor=end['anchor'])
                assert proof['entity']==end['script']
                assert await fixture_command('native_zone_end_audit')=={'end_events':0}
                # An identical live HA actor and credential on a different
                # native connection still cannot consume this proof. A Swagger
                # REST bearer likewise cannot replace the original socket.
                async with session.ws_connect(address) as second:
                    assert (await second.receive_json())['type']=='auth_required'
                    await second.send_json({'type':'auth','access_token':token})
                    assert (await second.receive_json())['type']=='auth_ok'
                    await second.send_json({'id':1,'type':prefix+'confirm','proof':proof['proof']})
                    denied=await second.receive_json(timeout=8)
                    assert denied.get('id')==1 and denied.get('success') is False,denied
                    assert denied['error']['code']=='refused',denied
                assert await fixture_command('native_zone_end_audit')=={'end_events':0}
                assert (await read(prefix+'confirm',proof=proof['proof']))['status']=='submitted'
                assert (await read(prefix+'confirm',success=False,proof=proof['proof']))['code']=='refused'
                assert await fixture_command('native_zone_end_audit')=={'end_events':1}
                pending=await read(prefix+'end_preview',anchor=end['anchor'])
                await read(prefix+'change',operation='revoke',**decision)
                assert (await read(prefix+'confirm',success=False,proof=pending['proof']))['code']=='refused'
                assert await fixture_command('native_zone_end_audit')=={'end_events':1}
                assert (await read(prefix+'end_preview',success=False,anchor=end['anchor']))['code']=='unavailable'
                print('ok - native zone-end role, no execution on preview, exact inert script once, and revoke enforced',flush=True)
    finally:
        if child.returncode is None:
            child.stdin.write(b'{"operation":"stop"}\n')
            await child.stdin.drain()
            child.stdin.close()
            try:
                await asyncio.wait_for(child.wait(),30)
            except TimeoutError:
                child.terminate()
                await child.wait()


if __name__=='__main__':
    asyncio.run(main())

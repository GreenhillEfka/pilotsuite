"""Real pinned Core native zone-end WS receipts, inert fixture scripts and reload."""
import argparse
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile

from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY
from homeassistant.components.network import network
from homeassistant.core import callback
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
import yaml
from types import SimpleNamespace
from homeassistant.components.lovelace.const import LOVELACE_DATA
from homeassistant.components.lovelace.dashboard import LovelaceStorage

from test_native_workspace_install_core import DOMAIN, ROOT, boot, no_adapters

NAME='fixture_original_end'
ENTITY='script.'+NAME
EVENT='pilotsuite_disposable_end_sentinel'


def scripts(marker):
    return {NAME:{'alias':'Disposable original end','sequence':[{'event':EVENT,'event_data':{'marker':marker}}]}}


async def run(expected_core):
    assert version('homeassistant')==expected_core
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-native-end-script-') as directory:
        path=Path(directory)
        shutil.copytree(ROOT/'custom_components'/DOMAIN,path/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        def write_script(marker):
            (path/'configuration.yaml').write_text(yaml.safe_dump({'script':scripts(marker)}),encoding='utf-8')
        write_script('original')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        base=f'http://127.0.0.1:{port}'
        hass=await boot(directory,yaml_owned=True,fixture_scripts=scripts('original'),port=port)
        calls=[]
        @callback
        def observe(event):calls.append(event.data['marker'])
        hass.bus.async_listen(EVENT,observe)
        try:
            from custom_components.pilotsuite_single_action import native, native_end_script_revision

            component_dir = (path / 'custom_components' / DOMAIN).resolve()
            for module in (native, native_end_script_revision):
                assert Path(module.__file__).resolve().parent == component_dir, (
                    'Core imported a non-disposable zone-end module', module.__file__)
            shutdown = native.shutdown
            loaded_end_script_revision = native_end_script_revision.loaded_end_script_revision
            admin=await hass.auth.async_create_user('Fixture zone admin',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Fixture zone reader',group_ids=[GROUP_ID_READ_ONLY])
            token=await hass.auth.async_create_refresh_token(admin,client_id=base+'/')
            readonly=await hass.auth.async_create_refresh_token(reader,client_id=base+'/')
            labels=lr.async_get(hass)
            common=labels.async_create('Habitus Zone').label_id
            tag=labels.async_create('Fixture End Zone').label_id
            role=labels.async_create('PilotSuite Zone End').label_id
            control=labels.async_create('PilotSuite Control').label_id
            usage=labels.async_create('Habitus Bedienung').label_id
            metadata=labels.async_create('Fixture Shared Metadata').label_id
            foreign=labels.async_create('Fixture Other Zone').label_id
            unmarked=labels.async_create('Fixture Unmarked Area').label_id
            assert (common,role,control)==('habitus_zone','pilotsuite_zone_end','pilotsuite_control')
            area=ar.async_get(hass).async_create('Fixture End Zone',labels={tag})
            registry=er.async_get(hass)
            anchor=registry.async_get_or_create('binary_sensor','fixture','fixture_end_zone',suggested_object_id='fixture_end_zone').entity_id
            registry.async_update_entity(anchor,area_id=area.id,labels={common,tag,metadata,usage})
            registry.async_update_entity(ENTITY,area_id=area.id,labels={role,control,tag,metadata,usage})
            other_area=ar.async_get(hass).async_create('Fixture Other Zone',labels={foreign})
            orphan_area=ar.async_get(hass).async_create('Fixture Unmarked Area',labels={unmarked})
            other_anchor=registry.async_get_or_create('binary_sensor','fixture','fixture_other_zone',suggested_object_id='fixture_other_zone').entity_id
            registry.async_update_entity(other_anchor,area_id=other_area.id,labels={common,foreign,metadata,usage})
            hass.states.async_set(other_anchor,'off',{'device_class':'occupancy'})
            dashboard=LovelaceStorage(hass,{'id':'fixture_habitus','url_path':'habitus-zonen','require_admin':True})
            await dashboard.async_save({'views':[{'path':tag,'cards':[{'name':'Zone beenden','tap_action':{'action':'perform-action','perform_action':ENTITY}}]}]})
            if LOVELACE_DATA not in hass.data:hass.data[LOVELACE_DATA]=SimpleNamespace(dashboards={})
            hass.data[LOVELACE_DATA].dashboards['habitus-zonen']=dashboard
            hass.states.async_set(anchor,'on',{'device_class':'occupancy'})
            await hass.async_block_till_done()
            row=registry.async_get(ENTITY)
            assert row.unique_id==NAME
            current=shutdown(hass,anchor)
            assert current and loaded_end_script_revision(hass,row)
            first=current[0];initial_content=loaded_end_script_revision(hass,row)
            async with ClientSession() as session:
                async def connect(refresh):
                    client=await session.ws_connect(base+'/api/websocket')
                    assert (await client.receive_json(timeout=4))['type']=='auth_required'
                    await client.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await client.receive_json(timeout=4))['type']=='auth_ok'
                    return client
                async with await connect(token) as client, await connect(token) as other, await connect(readonly) as denied:
                    counter=0
                    async def request(op,*,ws=client,ok=True,**fields):
                        nonlocal counter
                        counter+=1
                        await ws.send_json({'id':counter,'type':DOMAIN+'/'+op,**fields})
                        result=await ws.receive_json(timeout=5)
                        assert result['id']==counter and result['success'] is ok,(op,result)
                        return result.get('result',result.get('error'))
                    async def status():return await request('end_status',anchor=anchor)
                    async def preview(ok=True,ws=client):return await request('end_preview',anchor=anchor,ok=ok,ws=ws)
                    async def confirm(proof,ok=True,ws=client):return await request('confirm',proof=proof['proof'],ok=ok,ws=ws)
                    async def grant(op,found):
                        return await request('change',operation=op,user_id=admin.id,zone_id=found.zone_id,
                            registry_id=found.registry_id,binding_revision=found.revision,member_id=found.member_id,action='end_zone')
                    assert (await status())['available'] is False
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage})
                    await hass.async_block_till_done()
                    assert (await status())['dashboard_candidate']['entity']==ENTITY
                    review=await request('review_end_adoption',anchors=[anchor])
                    assert review['read_only'] and review['rows'][0]['status']=='explicit_role_not_verified',review
                    assert review['rows'][0]['registry_id']==row.id and review['rows'][0]['missing_roles']==[control,role]
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage} and calls==[]
                    await request('review_end_adoption',anchors=[anchor],ws=denied,ok=False)
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage,foreign})
                    await hass.async_block_till_done()
                    assert (await request('review_end_adoption',anchors=[anchor]))['rows'][0]['status']=='dashboard_action_not_verified'
                    assert calls==[]
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage,role,control,unmarked})
                    await hass.async_block_till_done()
                    assert shutdown(hass,anchor) is None
                    assert (await request('review_end_adoption',anchors=[anchor]))['rows'][0]['status']=='dashboard_action_not_verified'
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage,role,control})
                    ar.async_get(hass).async_update(orphan_area.id,labels={unmarked,tag})
                    await hass.async_block_till_done()
                    assert shutdown(hass,anchor) is None
                    assert (await request('review_end_adoption',anchors=[anchor]))['rows'][0]['status']=='dashboard_action_not_verified'
                    ar.async_get(hass).async_update(orphan_area.id,labels={unmarked})
                    await hass.async_block_till_done()
                    assert calls==[]
                    assert (await request('review_end_adoption',anchors=[anchor]))['rows'][0]['status']=='explicit_grant_required'
                    await preview(ok=False)
                    async def adopt(operation,proof=None,ws=client,ok=True,**overrides):
                        args={'anchor':anchor,'entity':ENTITY,'registry_id':row.id,'operation':operation,**overrides}
                        if proof is not None:args['proof']=proof
                        return await request('end_adoption',ws=ws,ok=ok,**args)
                    # A still-active old grant must not silently revive if its
                    # exact role labels were previously removed.
                    await grant('grant',first)
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage})
                    await hass.async_block_till_done()
                    assert (await adopt('preview'))['status']=='prior_grant_review_required'
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage} and calls==[]
                    await request('stop')
                    await adopt('preview',ws=denied,ok=False)
                    assert (await adopt('preview',registry_id='foreign-registry'))['status']=='changed'
                    labels.async_delete(role);await hass.async_block_till_done()
                    assert (await adopt('preview'))['status']=='required_labels_missing'
                    assert labels.async_create('PilotSuite Zone End').label_id==role
                    duplicate=registry.async_get_or_create('script','script','fixture_shadow_end',suggested_object_id='fixture_shadow_end').entity_id
                    registry.async_update_entity(duplicate,labels={tag,role},hidden_by=er.RegistryEntryHider.USER)
                    await hass.async_block_till_done()
                    assert (await adopt('preview'))['status']=='changed'
                    registry.async_remove(duplicate)
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage}
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage,foreign})
                    await hass.async_block_till_done()
                    assert (await adopt('preview'))['status']=='changed'
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage})
                    await hass.async_block_till_done()
                    plan=await adopt('preview');assert plan['status']=='preview',plan
                    assert plan['missing_roles']==[control,role] and calls==[]
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage}
                    assert (await adopt('confirm',plan['proof'],ws=other))['status']=='changed'
                    await request('stop')
                    assert (await adopt('confirm',plan['proof']))['status']=='changed'
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage}
                    assert (await adopt('confirm',plan['proof']))['status']=='changed'
                    plan=await adopt('preview');assert plan['status']=='preview'
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage,control})
                    await hass.async_block_till_done()
                    assert (await adopt('confirm',plan['proof']))['status']=='changed'
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage,control}
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage})
                    await hass.async_block_till_done()
                    plan=await adopt('preview');assert plan['status']=='preview'
                    await hass.async_add_executor_job(write_script,'adoption-preview-changed')
                    await hass.services.async_call('script','reload',{},blocking=True);await hass.async_block_till_done()
                    assert loaded_end_script_revision(hass,registry.async_get(ENTITY))!=initial_content
                    assert (await adopt('confirm',plan['proof']))['status']=='changed'
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage}
                    await hass.async_add_executor_job(write_script,'original')
                    await hass.services.async_call('script','reload',{},blocking=True);await hass.async_block_till_done()
                    assert loaded_end_script_revision(hass,registry.async_get(ENTITY))==initial_content
                    plan=await adopt('preview');assert plan['status']=='preview'
                    original_update=registry.async_update_entity
                    def refused_update(entity_id,**kwargs):
                        if entity_id==ENTITY and 'labels' in kwargs:raise RuntimeError('fixture role write refused')
                        return original_update(entity_id,**kwargs)
                    registry.async_update_entity=refused_update
                    try:assert (await adopt('confirm',plan['proof']))['status']=='roles_unconfirmed'
                    finally:registry.async_update_entity=original_update
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage} and calls==[]
                    plan=await adopt('preview');assert plan['status']=='preview'
                    source=hass.data[DOMAIN];original_change=source._change
                    async def stop_between_roles_and_grant(connection,operation,*args,**kwargs):
                        if kwargs.get('expected_epoch') is not None:
                            await original_change(connection,'stop')
                        return await original_change(connection,operation,*args,**kwargs)
                    source._change=stop_between_roles_and_grant
                    try:
                        assert (await adopt('confirm',plan['proof']))['status']=='roles_adopted_grant_unconfirmed'
                    finally:source._change=original_change
                    assert registry.async_get(ENTITY).labels=={tag,metadata,usage,role,control}
                    assert (await status())['available'] is False and calls==[]
                    assert (await adopt('preview'))['status']=='changed' # no automatic regrant
                    # Fresh explicit setup is permitted only after roles are
                    # deliberately removed again in this disposable fixture.
                    registry.async_update_entity(ENTITY,labels={tag,metadata,usage,control})
                    await hass.async_block_till_done()
                    plan=await adopt('preview');assert plan['status']=='preview' and plan['missing_roles']==[role]
                    result=await adopt('confirm',plan['proof']);assert result['status']=='adopted',result
                    assert registry.async_get(ENTITY).id==row.id and registry.async_get(ENTITY).labels=={tag,metadata,usage,role,control}
                    assert (await adopt('confirm',plan['proof']))['status']=='changed'
                    assert loaded_end_script_revision(hass,registry.async_get(ENTITY))==initial_content
                    assert (await request('review_end_adoption',anchors=[anchor]))['rows'][0]['status']=='grant_present' and calls==[]
                    assert (await status())['available'] is True
                    # Even a same-named service replacement must not receive
                    # a later confirmation for the original ScriptEntity.
                    replaced=await preview()
                    native_registration=hass.services.async_services_for_domain('script')[NAME]
                    async def substitute(_call):calls.append('wrong-handler')
                    hass.services.async_register('script',NAME,substitute)
                    assert shutdown(hass,anchor) is None
                    await confirm(replaced,ok=False);assert calls==[]
                    hass.services.async_register('script',NAME,native_registration.job.target,
                        schema=native_registration.schema,supports_response=native_registration.supports_response)
                    assert (await status())['available'] is True
                    await preview(ok=False,ws=denied)
                    received=await preview();assert calls==[]
                    await confirm(received,ok=False,ws=other);assert calls==[]
                    assert (await confirm(received))['status']=='submitted'
                    await hass.async_block_till_done();assert calls==['original']
                    await confirm(received,ok=False)
                    # Changed loaded script, unchanged role labels and registry
                    # ID. The old grant must not authorize the new content.
                    ticket=await preview();await hass.async_add_executor_job(write_script,'changed')
                    await hass.services.async_call('script','reload',{},blocking=True)
                    await hass.async_block_till_done()
                    fresh=registry.async_get(ENTITY)
                    assert fresh.id==row.id and fresh.labels==row.labels and fresh.unique_id==row.unique_id
                    second=shutdown(hass,anchor)[0]
                    assert second.registry_id==first.registry_id and second.revision!=first.revision
                    await confirm(ticket,ok=False);assert calls==['original']
                    assert (await status())['available'] is False
                    await preview(ok=False)
                    # Re-enrollment is explicit. Revoking a separately issued
                    # ticket cannot trigger the newly reviewed script either.
                    await grant('grant',second);ticket=await preview();await grant('revoke',second)
                    await confirm(ticket,ok=False);assert calls==['original']
                    assert (await adopt('preview'))['status']=='changed' # roles already present; no regrant
                    await grant('grant',second);ticket=await preview()
                    assert (await confirm(ticket))['status']=='submitted'
                    await hass.async_block_till_done();assert calls==['original','changed']
                    assert hass.states.get(anchor).state=='on' # no real automation/device effects
        finally:
            await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: original adoption exact role/epoch/actor, prior-grant and partial-stop rejection, stale content, duplicate/foreign/reader/revoke/no replay; distinct inert execution only')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expected-core',choices=('2026.12.2','2026.12.3'),default='2026.12.2')
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),90))

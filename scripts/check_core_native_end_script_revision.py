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
            assert (common,role,control)==('habitus_zone','pilotsuite_zone_end','pilotsuite_control')
            area=ar.async_get(hass).async_create('Fixture End Zone',labels={tag})
            registry=er.async_get(hass)
            anchor=registry.async_get_or_create('binary_sensor','fixture','fixture_end_zone',suggested_object_id='fixture_end_zone').entity_id
            registry.async_update_entity(anchor,area_id=area.id,labels={common,tag})
            registry.async_update_entity(ENTITY,area_id=area.id,labels={role,control,tag})
            hass.states.async_set(anchor,'on',{'device_class':'occupancy'})
            await hass.async_block_till_done()
            row=registry.async_get(ENTITY)
            assert row.unique_id==NAME
            current=shutdown(hass,anchor)
            assert current and loaded_end_script_revision(hass,row)
            first=current[0]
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
                    await preview(ok=False);await grant('grant',first)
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
                    await grant('grant',second);ticket=await preview()
                    assert (await confirm(ticket))['status']=='submitted'
                    await hass.async_block_till_done();assert calls==['original','changed']
                    assert hass.states.get(anchor).state=='on' # no real automation/device effects
        finally:
            await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: loaded original script change invalidates native grant and pending receipt, foreign socket/reader/revoke/no replay, inert events only')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expected-core',choices=('2026.12.2','2026.12.3'),default='2026.12.2')
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),90))

"""Genuine pinned HA platform/permissions/entry lifecycle, fake local inference.

Readiness is overridden only inside this disposable process. The candidate
continues to advertise no AI Task entity until release review passes this gate.
"""
import asyncio
from importlib.metadata import version
import json
from pathlib import Path
import shutil
import tempfile
from unittest.mock import patch

import probatio
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_USER,GROUP_ID_READ_ONLY
from homeassistant.components.ai_task import AITaskEntityFeature,GenDataTask,GenDataTaskResult,async_generate_data
from homeassistant.components.ai_task.const import DATA_COMPONENT,DATA_PREFERENCES
from homeassistant.components.conversation import ChatLog,SystemContent,UserContent
from homeassistant.components.frontend import async_panel_exists
from homeassistant.components.network import network
from homeassistant.config_entries import SOURCE_USER,ConfigEntryState
from homeassistant.core import Context
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from test_native_workspace_install_core import DOMAIN,PANEL,ROOT,boot,no_adapters


async def run():
    runtime=version('homeassistant');assert runtime in ('2026.12.2','2026.12.3'),runtime
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-local-ai-core-') as directory:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(directory)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        hass=await boot(directory)
        try:
            from custom_components.pilotsuite_single_action import ai_data_inference_entry as enrollment
            from custom_components.pilotsuite_single_action import ai_data_inference as inference
            from custom_components.pilotsuite_single_action.native_ai_task_contract import TaskUnavailable
            assert enrollment.PLATFORM_READY is False
            initial=await hass.config_entries.flow.async_init(DOMAIN,context={'source':SOURCE_USER})
            assert initial['type'] is FlowResultType.MENU and 'ai_data_inference' not in initial['menu_options']
            hass.config_entries.flow.async_abort(initial['flow_id'])
            enrollment.PLATFORM_READY=True  # disposable fixture only
            flow=hass.config_entries.flow
            first=await flow.async_init(DOMAIN,context={'source':SOURCE_USER})
            assert 'ai_data_inference' in first['menu_options']
            prompt=await flow.async_configure(first['flow_id'],{'next_step_id':'ai_data_inference'})
            assert prompt['type'] is FlowResultType.FORM
            fields={'host':'192.168.11.20','model':'gemma3:4b','global_confirm':True,'local_inference_confirm':True}
            rejected=await flow.async_configure(prompt['flow_id'],fields|{'global_confirm':False})
            assert rejected['type'] is FlowResultType.FORM and not hass.config_entries.async_entries(DOMAIN)
            result=await flow.async_configure(prompt['flow_id'],fields)
            assert result['type'] is FlowResultType.CREATE_ENTRY
            await hass.async_block_till_done()
            entry,=hass.config_entries.async_entries(DOMAIN);ident=entry.entry_id
            assert entry.state is ConfigEntryState.LOADED and not async_panel_exists(hass,PANEL)
            registry=er.async_get(hass)
            rows=er.async_entries_for_config_entry(registry,ident)
            assert len(rows)==1 and rows[0].domain=='ai_task';entity_id=rows[0].entity_id
            data_entity=hass.data[DATA_COMPONENT].get_entity(entity_id)
            assert data_entity.supported_features==AITaskEntityFeature.GENERATE_DATA
            assert data_entity.available and hass.states.get(entity_id).state!='unavailable'
            preferences=hass.data[DATA_PREFERENCES].as_dict();assert not preferences['gen_data_entity_id']
            await hass.auth.async_create_user('Fixture owner',group_ids=[GROUP_ID_ADMIN])
            user=await hass.auth.async_create_user('Fixture ordinary user',group_ids=[GROUP_ID_USER])
            assert not user.is_owner and not user.is_admin
            reader=await hass.auth.async_create_user('Fixture reader',group_ids=[GROUP_ID_READ_ONLY])
            from custom_components.pilotsuite_single_action import ai_task as platform
            requests=[];hold=asyncio.Event();release=asyncio.Event();wait=False
            async def fake_request(profile,body):
                assert profile.host==fields['host'] and profile.model==fields['model']
                requests.append(body)
                if wait:hold.set();await release.wait()
                return json.dumps({'model':profile.model,'done':True,'done_reason':'stop',
                    'response':json.dumps({name:True if field['type']=='boolean' else 'Synthetic value' for name,field in body['format']['properties'].items()}) if 'format' in body else 'Synthetic answer'}).encode()
            async def fake_generate(profile,task,*,current):
                return await inference.generate_local_data(profile,task,current=current,request=fake_request)
            schema=probatio.Schema({probatio.Required('ready'):bool})
            with patch.object(platform,'generate_local_data',fake_generate),patch('aiohttp.ClientSession.post',side_effect=AssertionError('unexpected real local inference')):
                try:await async_generate_data(hass,entity_id=entity_id,task_name='Fixture',instructions='Synthetic task',structure=schema)
                except HomeAssistantError:pass
                else:raise AssertionError('contextless task accepted')
                for context in (Context(user_id=user.id),Context(user_id=user.id)):
                    response=await async_generate_data(hass,entity_id=entity_id,task_name='Never forwarded',instructions='Synthetic task',structure=schema,context=context)
                    assert type(response) is GenDataTaskResult and response.data=={'ready':True}
                assert len(requests)==2 and all(r['prompt']=='Synthetic task' and r['format']['additionalProperties'] is False for r in requests)
                text=await async_generate_data(hass,entity_id=entity_id,task_name='Private task name',instructions='Synthetic text',context=Context(user_id=user.id))
                assert text.data=='Synthetic answer' and 'format' not in requests[-1]
                args={'entity_id':entity_id,'task_name':'Never forwarded private name','instructions':'Synthetic service',
                      'structure':{'ready':{'required':True,'selector':{'boolean':{}}},
                                   'label':{'required':True,'selector':{'text':{}}}}}
                response=await hass.services.async_call('ai_task','generate_data',args,blocking=True,return_response=True,context=Context(user_id=user.id))
                assert response['data']=={'ready':True,'label':'Synthetic value'}
                assert requests[-1]['prompt']=='Synthetic service' and requests[-1]['format']['additionalProperties'] is False
                count=len(requests)
                for invalid in (args|{'structure':{'ready':{'required':False,'selector':{'boolean':{}}}}},
                    args|{'structure':{'label':{'required':True,'selector':{'text':{'multiple':True}}}}},
                    args|{'structure':{'label':{'required':True,'description':'Not forwarded','selector':{'text':{}}}}}):
                    try:await hass.services.async_call('ai_task','generate_data',invalid,blocking=True,return_response=True,context=Context(user_id=user.id))
                    except HomeAssistantError:pass
                    else:raise AssertionError('unsupported selector accepted')
                try:await hass.services.async_call('ai_task','generate_data',args,blocking=True,return_response=True,context=Context(user_id=reader.id))
                except HomeAssistantError:pass
                else:raise AssertionError('read-only caller accepted')
                assert len(requests)==count
                # Genuine task/schema/ChatLog projection must deny dropped constraints,
                # attachments, tool APIs, extra fields and non-fresh chat history.
                log=ChatLog(hass=hass,conversation_id='synthetic',content=[SystemContent(content='Never sent'),UserContent('Synthetic task')])
                for invalid_schema in (probatio.Schema({'ready':bool}),probatio.Schema({probatio.Required('ready',default=True):bool}),
                                       probatio.Schema({probatio.Required('ready'):int}),probatio.Schema({probatio.Required('ready'):bool},extra=probatio.ALLOW_EXTRA)):
                    try:platform.project(GenDataTask(name='fixture',instructions='Synthetic task',structure=invalid_schema),log)
                    except TaskUnavailable:pass
                    else:raise AssertionError('unsupported schema accepted')
                for bad in (GenDataTask(name='fixture',instructions='Synthetic task',attachments=[object()]),
                            GenDataTask(name='fixture',instructions='Synthetic task',llm_api=object())):
                    try:platform.project(bad,log)
                    except TaskUnavailable:pass
                    else:raise AssertionError('tools/attachments accepted')
                wait=True
                pending=asyncio.create_task(async_generate_data(hass,entity_id=entity_id,task_name='Fixture',instructions='Late task',context=Context(user_id=user.id)))
                await asyncio.wait_for(hold.wait(),10)
                assert await hass.config_entries.async_unload(ident)
                release.set()
                try:await pending
                except HomeAssistantError:pass
                else:raise AssertionError('unloaded task returned result')
                assert enrollment.DATA_KEY not in hass.data
                assert await hass.config_entries.async_setup(ident)
                await hass.async_block_till_done()
                assert er.async_entries_for_config_entry(registry,ident)[0].entity_id==entity_id
                assert hass.data[DATA_PREFERENCES].as_dict()==preferences and not async_panel_exists(hass,PANEL)
                assert await hass.config_entries.async_unload(ident)
            enrollment.PLATFORM_READY=False
        finally:await hass.async_stop()
    print(f'PASS genuine Core {runtime} opt-in global native data-only task lifecycle, contextless denied and ordinary caller, strict schema, late unload denial, stable entity and unchanged defaults (fake transport only)')


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),90))

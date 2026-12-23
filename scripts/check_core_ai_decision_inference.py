"""Genuine pinned HA evaluate service / configuration / entity lifecycle.

Only the disposable fixture overrides both gates. Fake local inference; no
provider credentials, household data, image generation or device service.
"""
import asyncio
from importlib.metadata import version
import json
from pathlib import Path
import shutil
import tempfile
from unittest.mock import patch

from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY,GROUP_ID_USER
from homeassistant.components.ai_task import (AITaskEntityFeature,EvaluationTask,EvaluationTaskResult,
    NoulAnswer,ChoiceAnswer,ScoreAnswer,async_evaluate,async_generate_data,async_generate_image)
from homeassistant.components.ai_task.const import DATA_COMPONENT,DATA_PREFERENCES
from homeassistant.components.frontend import async_panel_exists
from homeassistant.components.network import network
from homeassistant.config_entries import SOURCE_USER,ConfigEntryState
from homeassistant.core import Context
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from test_native_workspace_install_core import DOMAIN,PANEL,ROOT,boot,no_adapters

async def run():
    core=version('homeassistant');assert core in ('2026.12.2','2026.12.3')
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-local-decision-core-') as directory:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(directory)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        hass=await boot(directory)
        try:
            from custom_components.pilotsuite_single_action import ai_decision_inference_entry as decision
            from custom_components.pilotsuite_single_action import ai_data_inference_entry as data_entry
            from custom_components.pilotsuite_single_action import ai_decision_inference as inference
            from custom_components.pilotsuite_single_action.ai_local_task_runtime import public_local_tasks
            assert decision.PLATFORM_READY is False and data_entry.PLATFORM_READY is False
            flow=hass.config_entries.flow
            initial=await flow.async_init(DOMAIN,context={'source':SOURCE_USER})
            assert initial['type'] is FlowResultType.MENU
            assert not {'ai_decision_inference','ai_data_inference'}&set(initial['menu_options'])
            flow.async_abort(initial['flow_id'])
            decision.PLATFORM_READY=data_entry.PLATFORM_READY=True
            async def enroll(step,fields):
                first=await flow.async_init(DOMAIN,context={'source':SOURCE_USER})
                assert step in first['menu_options']
                form=await flow.async_configure(first['flow_id'],{'next_step_id':step});assert form['type'] is FlowResultType.FORM
                if step=='ai_decision_inference':
                    rejected=await flow.async_configure(form['flow_id'],fields|{'decision_estimates_confirm':False})
                    assert rejected['type'] is FlowResultType.FORM
                result=await flow.async_configure(form['flow_id'],fields)
                assert result['type'] is FlowResultType.CREATE_ENTRY
                await hass.async_block_till_done()
            common={'host':'192.168.11.20','model':'gemma3:4b','global_confirm':True,'local_inference_confirm':True}
            await enroll('ai_data_inference',common)
            fields=common|{'model':'gemma3:12b','decision_estimates_confirm':True}
            await enroll('ai_decision_inference',fields)
            entries={entry.unique_id:entry for entry in hass.config_entries.async_entries(DOMAIN)}
            assert set(entries)=={data_entry.UNIQUE_ID,decision.UNIQUE_ID}
            data,entry=entries[data_entry.UNIQUE_ID],entries[decision.UNIQUE_ID]
            registry=er.async_get(hass)
            assert all(e.state is ConfigEntryState.LOADED for e in entries.values())
            rows=er.async_entries_for_config_entry(registry,entry.entry_id)
            assert len(rows)==1 and rows[0].domain=='ai_task';entity_id=rows[0].entity_id
            data_id,=(r.entity_id for r in er.async_entries_for_config_entry(registry,data.entry_id))
            assert data_id!=entity_id and not async_panel_exists(hass,PANEL)
            native=hass.data[DATA_COMPONENT].get_entity(entity_id)
            data_native=hass.data[DATA_COMPONENT].get_entity(data_id)
            assert native.supported_features==AITaskEntityFeature.EVALUATE and native.available
            assert data_native.supported_features==AITaskEntityFeature.GENERATE_DATA and data_native.available
            preferences=hass.data[DATA_PREFERENCES].as_dict();assert not preferences['evaluate_entity_id'] and not preferences['allow_automatic_evaluation']
            admin=await hass.auth.async_create_user('Fixture administrator',group_ids=[GROUP_ID_ADMIN])
            user=await hass.auth.async_create_user('Fixture ordinary user',group_ids=[GROUP_ID_USER])
            reader=await hass.auth.async_create_user('Fixture reader',group_ids=[GROUP_ID_READ_ONLY])
            profiles=public_local_tasks(hass,admin)
            assert profiles==[{'capability':'generate_data','status':'available','entity':data_id},
                {'capability':'generate_image','status':'provider_missing'},
                {'capability':'evaluate','status':'available','entity':entity_id}],profiles
            from custom_components.pilotsuite_single_action import ai_task as platform
            questions={'likely':{'type':'noul','instructions':'Likely yes?'},'choice':{'type':'choice','instructions':'Pick', 'criteria':{'a':'A','b':'B'}},
                'score':{'type':'score','instructions':'Rate','criteria':['low','medium','high']}}
            state={'synthetic':True};answer={'likely':0.75,'choice':{'choice':'b','probabilities':{'a':0.25,'b':0.75}},'score':[0.25,0.25,0.5]}
            expected={'answers':{'likely':{'type':'noul','noul':0.75},'choice':{'type':'choice','choice':'b','probabilities':{'a':0.25,'b':0.75}},
                'score':{'type':'score','score':1.25,'probabilities':[0.25,0.25,0.5]}}}
            requests=[];hold=asyncio.Event();release=asyncio.Event();wait=False
            async def fake_request(profile,body):
                assert profile.host==fields['host'] and profile.model==fields['model']
                requests.append(body)
                if wait:hold.set();await release.wait()
                return json.dumps({'model':profile.model,'done':True,'done_reason':'stop','response':json.dumps(answer)}).encode()
            async def fake_evaluate(profile,task,*,current):
                return await inference.evaluate_local(profile,task,current=current,request=fake_request)
            args={'entity_id':entity_id,'task_name':'Never forwarded private name','state':state,'questions':questions}
            with patch.object(platform,'evaluate_local',fake_evaluate),patch('aiohttp.ClientSession.post',side_effect=AssertionError('unexpected real local inference')):
                for context in (None,Context(user_id=user.id)):
                    response=await async_evaluate(hass,**args,context=context)
                    assert type(response) is EvaluationTaskResult and response.as_dict()==expected
                    assert type(response.answers['likely']) is NoulAnswer and type(response.answers['choice']) is ChoiceAnswer and type(response.answers['score']) is ScoreAnswer
                # Actual user-facing native response-only service route.
                response=await hass.services.async_call('ai_task','evaluate',args,blocking=True,return_response=True,context=Context(user_id=user.id))
                assert response==expected and len(requests)==3
                assert all(json.loads(body['prompt'].split('\n',1)[1])=={'state':state,'questions':questions} and 'Never forwarded' not in body['prompt'] for body in requests)
                for bad in (lambda:async_evaluate(hass,**args,context=Context(user_id=reader.id)),
                    lambda:async_evaluate(hass,**(args|{'state':None})),
                    lambda:async_evaluate(hass,**(args|{'entity_id':data_id})),
                    lambda:async_generate_data(hass,entity_id=entity_id,task_name='Data',instructions='Denied'),
                    lambda:async_generate_image(hass,entity_id=entity_id,task_name='Image',instructions='Denied'),
                    lambda:async_generate_image(hass,entity_id=data_id,task_name='Image',instructions='Denied'),
                    lambda:native._async_evaluate(EvaluationTask('Denied',questions,state,attachments=[object()]))):
                    try:await bad()
                    except HomeAssistantError:pass
                    else:raise AssertionError('unsupported or unauthorized invocation succeeded')
                assert len(requests)==3
                wait=True;pending=asyncio.create_task(async_evaluate(hass,**args))
                await asyncio.wait_for(hold.wait(),10)
                assert await hass.config_entries.async_unload(entry.entry_id)
                release.set()
                try:await pending
                except HomeAssistantError:pass
                else:raise AssertionError('unloaded task returned result')
                assert decision.DATA_KEY not in hass.data and data_entry.DATA_KEY in hass.data and data_native.available
                assert await hass.config_entries.async_setup(entry.entry_id);await hass.async_block_till_done()
                assert er.async_entries_for_config_entry(registry,entry.entry_id)[0].entity_id==entity_id
                assert hass.data[DATA_PREFERENCES].as_dict()==preferences and not async_panel_exists(hass,PANEL)
                assert await hass.config_entries.async_unload(entry.entry_id)
                assert await hass.config_entries.async_unload(data.entry_id)
            decision.PLATFORM_READY=data_entry.PLATFORM_READY=False
        finally:await hass.async_stop()
    print(f'PASS genuine Core {core} separate native data/evaluate entities, exact evaluate service, all question types, ordinary/system permissions and late unload; independent fake models, no defaults or device calls')

if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),90))

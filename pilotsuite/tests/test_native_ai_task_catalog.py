"""Synthetic stock-entity contracts only; no provider credentials or invocation."""
import ast
from datetime import datetime,timezone
import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace as N
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import AsyncMock, Mock

native=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
package=ModuleType('ps_ai_task_catalog_fixture'); package.__path__=[str(native)];sys.modules[package.__name__]=package
catalogue=importlib.import_module(package.__name__+'.native_ai_task_catalog')
contract=importlib.import_module(package.__name__+'.native_ai_task_contract')


class TaskBase: pass


def fixture(*,evaluate=False):
    domain='openai_conversation';loaded=object();subentry=N(subentry_id='subentry-eval' if evaluate else 'subentry-data',subentry_type='ai_task_evaluate' if evaluate else 'ai_task_data')
    entry=N(entry_id='entry-fixture',domain=domain,state=loaded,disabled_by=None,data={'secret':'never-public'},modified_at=datetime(2026,1,1,tzinfo=timezone.utc))
    entity_id='ai_task.fixture_eval' if evaluate else 'ai_task.fixture_data'
    row=N(id='registry-eval' if evaluate else 'registry-data',entity_id=entity_id,platform=domain,disabled_by=None,hidden_by=None,
          config_entry_id=entry.entry_id,config_subentry_id=subentry.subentry_id,unique_id=subentry.subentry_id,name='Fixture provider',original_name=None)
    cls=type('OpenAIEvaluationEntity' if evaluate else 'OpenAITaskEntity',(TaskBase,),{'__module__':'homeassistant.components.openai_conversation.ai_task'})
    entity=cls();entity.available=True;entity.entity_id=entity_id;entity.entry=entry;entity.subentry=subentry;entity.unique_id=subentry.subentry_id;entity.supported_features=10 if evaluate else 7
    state=N(entity_id=entity_id,state='unknown',attributes={'supported_features':entity.supported_features})
    actor=N(is_admin=True,is_active=True,system_generated=False,id='fixture-admin')
    return dict(row=row,entry=entry,subentry=subentry,entity=entity,state=state,actor=actor,can_read=lambda *_:True,ai_task_type=TaskBase,loaded_state=loaded)


class CandidateTests(TestCase):
    def test_exact_flags_and_no_credential_or_execution_grant(self):
        data=catalogue.stock_candidate(**fixture());evaluation=catalogue.stock_candidate(**fixture(evaluate=True))
        self.assertEqual(data.capabilities,('generate_data','generate_image'))
        self.assertEqual(evaluation.capabilities,('evaluate',))
        self.assertEqual(set(data.public()),{'entity','provider','title','capabilities'})
        self.assertNotIn('secret',str(data.public()));self.assertNotIn(data.identity.registry_id,str(data.public()))
        self.assertFalse(data.identity.reviewed_data_only)
        self.assertFalse(contract._valid_binding(contract.ApprovedBinding('fixture-admin','ai_task.pilotsuite',data.identity,'fixture-generation')))
        choices={'generate_data':data.identity.entity_id,'generate_image':None,'evaluate':evaluation.identity.entity_id}
        self.assertEqual(catalogue.checked_draft((data,evaluation),choices),{'status':'draft','selected':choices,'execution_available':False})
        for bad in ('default','ai_task.pilotsuite','ai_task.fixture_eval'):
            self.assertIsNone(catalogue.checked_draft((data,evaluation),choices|{'generate_data':bad}))

    def test_reject_foreign_unloaded_hidden_stale_flags_or_inactive_actor(self):
        for field,key,value in [('row','platform','pilotsuite_single_action'),('row','hidden_by','user'),('row','disabled_by','user'),
                                ('entry','state',object()),('entity','entry',object()),('entity','subentry',object()),
                                ('entity','available',False),('entity','supported_features',15),('state','state','unavailable'),
                                ('actor','is_admin',False),('actor','is_active',False),('actor','system_generated',True)]:
            args=fixture();setattr(args[field],key,value);self.assertIsNone(catalogue.stock_candidate(**args),(field,key))
        self.assertIsNone(catalogue.stock_candidate(**(fixture()|{'can_read':lambda *_:False})))


class RouteTests(IsolatedAsyncioTestCase):
    async def test_exact_handler_only_reads_catalogue_and_checks_draft(self):
        node=next(n for n in ast.walk(ast.parse((native/'native.py').read_text())) if isinstance(n,ast.AsyncFunctionDef) and n.name=='ai_task_catalogue')
        node.decorator_list=[]
        actor=N(id='fixture-admin');principal=AsyncMock(return_value=actor)
        ns={'__package__':package.__name__,'hass':object(),'self_admin':principal,'source':object()}
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(native/'native.py'),'exec'),ns)
        candidate=catalogue.stock_candidate(**fixture());connection=N(refresh_token_id='fixture-session',send_error=Mock(),send_result=Mock())
        from unittest.mock import patch
        binder=importlib.import_module(package.__name__+'.native_ai_task_binding')
        with patch.object(catalogue,'visible_stock_tasks',return_value=(candidate,)) as read, patch.object(binder,'current_workspace',return_value=None):
            await ns['ai_task_catalogue'](None,connection,{'id':1})
            self.assertEqual(connection.send_result.call_args.args[1],{'status':'catalogue','execution_available':False,'candidates':[candidate.public()],'persistence_available':False,
                'local_profiles':[{'capability':'generate_data','status':'not_enabled'},{'capability':'generate_image','status':'provider_missing'},{'capability':'evaluate','status':'not_enabled'}]})
            draft={'generate_data':candidate.identity.entity_id,'generate_image':None,'evaluate':None}
            await ns['ai_task_catalogue'](None,connection,{'id':2,'choices':draft})
            self.assertEqual(connection.send_result.call_args.args[1]['status'],'draft')
            read.return_value=()
            await ns['ai_task_catalogue'](None,connection,{'id':3,'choices':draft})
            self.assertEqual(connection.send_error.call_args.args[1],'changed')
            principal.side_effect=[actor,N(id='other')]
            await ns['ai_task_catalogue'](None,connection,{'id':4})
            self.assertEqual(connection.send_error.call_args.args[1],'changed');self.assertEqual(read.call_count,3)

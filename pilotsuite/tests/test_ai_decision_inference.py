"""Credential-free synthetic decision tasks; no real inference or HA actions."""
import asyncio
import importlib
import json
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

package=types.ModuleType('fixture_ai_decisions');package.__path__=[str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action')];sys.modules[package.__name__]=package
inference=importlib.import_module(package.__name__+'.ai_decision_inference')
enrollment=importlib.import_module(package.__name__+'.ai_decision_inference_entry')
transport=importlib.import_module(package.__name__+'.ai_data_inference')
contract=importlib.import_module(package.__name__+'.native_ai_task_contract')

class DecisionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.data={'kind':inference.KIND,'host':'192.168.11.20','model':'gemma3:4b','global_confirm':True,
            'local_inference_confirm':True,'decision_estimates_confirm':True}
        self.profile=inference.profile_from_data(self.data)
        self.questions={'likely':{'type':'noul','instructions':'Likely yes?'},
            'choose':{'type':'choice','instructions':'Which?', 'criteria':{'a':'A','b':'B'}},
            'scale':{'type':'score','instructions':'Rate', 'criteria':['Low','Medium','High']}}
        self.state={'fixture':['synthetic',2,True,None]};self.task=inference.project_decision(self.questions,self.state)
        self.answer={'likely':0.75,'choose':{'choice':'b','probabilities':{'a':0.25,'b':0.75}},'scale':[0.25,0.25,0.5]}
        self.expected={'likely':{'type':'noul','noul':0.75},'choose':{'type':'choice','choice':'b','probabilities':{'a':0.25,'b':0.75}},
            'scale':{'type':'score','score':1.25,'probabilities':[0.25,0.25,0.5]}}
        self.calls=[];self.active=True

    def reply(self,answer=None,**extra):return json.dumps({'model':self.profile.model,'done':True,'done_reason':'stop',
        'response':json.dumps(self.answer if answer is None else answer),**extra}).encode()

    async def test_separate_enrollment_and_gates(self):
        self.assertIsNotNone(self.profile)
        self.assertIsNone(inference.profile_from_data(self.data|{'kind':transport.KIND}))
        self.assertIsNone(transport.profile_from_data(self.data))
        for field in ('global_confirm','local_inference_confirm','decision_estimates_confirm'):
            self.assertIsNone(inference.profile_from_data(self.data|{field:False}))
        for invalid in ({'host':'8.8.8.8'},{'host':'hermes.local'},{'host':'10.0.0.2:8443'},{'model':'x:cloud'},{'api_key':'secret'}):
            self.assertIsNone(inference.profile_from_data(self.data|invalid))
        entry=types.SimpleNamespace(unique_id=enrollment.UNIQUE_ID,version=1,data=self.data)
        self.assertTrue(enrollment.valid_entry(entry));self.assertFalse(await enrollment.setup_entry(None,entry))
        self.assertFalse(enrollment.Runtime(None,entry).current());self.assertIs(enrollment.PLATFORM_READY,False)

    async def test_exact_input_and_output(self):
        async def fake(profile,body):self.calls.append(body);return self.reply()
        result=await inference.evaluate_local(self.profile,self.task,current=lambda:self.active,request=fake)
        self.assertEqual(result,self.expected);body,=self.calls
        self.assertEqual(set(body),{'model','prompt','stream','raw','think','options','format'})
        self.assertEqual(json.loads(body['prompt'].split('\n',1)[1]),{'state':self.state,'questions':self.questions})
        self.assertFalse(body['format']['additionalProperties'])
        self.assertEqual(body['format']['properties']['scale']['minItems'],3)
        self.assertEqual(body['format']['properties']['choose']['properties']['choice']['enum'],['a','b'])
        self.assertIs(body['raw'],True);self.assertIs(body['think'],False)
        self.assertNotIn('tools',body);self.assertNotIn('images',body);self.assertNotIn('context',body)
        # No mutation of caller's state after receipt projection.
        self.state['fixture'].append('changed');self.questions['scale']['criteria'].append('new')
        self.assertNotIn('changed',body['prompt']);self.assertEqual(inference.checked_reply(self.profile,self.task,self.reply()),self.expected)

    def test_bad_questions_state_and_attachments(self):
        candidates=[({},self.state,None),({'x':{'type':'noul','instructions':'','extra':1}},self.state,None),
            ({'x':{'type':'choice','instructions':'x','criteria':{'a':'A'}}},self.state,None),
            ({'x':{'type':'score','instructions':'x','criteria':['a']}},self.state,None),
            ({'x':{'type':'score','instructions':'x','criteria':['a',3]}},self.state,None),
            (self.questions,None,None),(self.questions,{'x':float('nan')},None),(self.questions,{'x':object()},None),
            (self.questions,{'x':{1:'bad'}},None),(self.questions,'x'*4097,None),(self.questions,self.state,[object()]),
            (self.questions,self.state,{'path':'x'}),(self.questions,[[[[[[['deep']]]]]]],None)]
        for q,state,attachments in candidates:
            with self.assertRaises(contract.TaskUnavailable):inference.project_decision(q,state,attachments)

    def test_no_repair_or_guessing_for_wrong_model_and_answers(self):
        a=self.answer
        bad=[a|{'likely':True},a|{'likely':'0.75'},a|{'likely':-0.1},a|{'likely':1.01},a|{'likely':float('nan')},
            a|{'choose':{'choice':'a','probabilities':{'a':.25,'b':.75}}},
            a|{'choose':{'choice':'c','probabilities':{'a':.25,'b':.75}}},
            a|{'choose':{'choice':'b','probabilities':{'a':.25,'b':.5}}},
            a|{'choose':{'choice':'b','probabilities':{'a':.25,'b':.75,'c':0}}},
            a|{'choose':{'choice':'b','probabilities':{'a':.25,'b':.75},'tool':'x'}},
            a|{'scale':[.25,.25]},a|{'scale':[.25,.25,.25]},a|{'scale':[0,0,True]},a|{'action':'light.turn_on'},
            {'likely':.75,'choose':a['choose']}]
        for answer in bad:
            with self.assertRaises(contract.TaskUnavailable):inference.checked_reply(self.profile,self.task,self.reply(answer))
        for raw in [self.reply(model='other:model'),self.reply(done=False),self.reply(done_reason='length'),
                    self.reply(tool_calls=[]),self.reply(thinking='extra'),self.reply(response='{"likely":0,"likely":1}'),b'x'*65537]:
            with self.assertRaises(contract.TaskUnavailable):inference.checked_reply(self.profile,self.task,raw)

    async def test_late_revocation_timeout_cancel_no_retry(self):
        async def stale(profile,body):self.calls.append(body);self.active=False;return self.reply()
        with self.assertRaises(contract.TaskUnavailable):await inference.evaluate_local(self.profile,self.task,current=lambda:self.active,request=stale)
        self.assertEqual(len(self.calls),1);self.active=True
        async def slow(profile,body):self.calls.append(body);await asyncio.sleep(10)
        with patch.object(inference,'_TIMEOUT',.01):
            with self.assertRaises(contract.TaskUnavailable):await inference.evaluate_local(self.profile,self.task,current=lambda:self.active,request=slow)
        task=asyncio.create_task(inference.evaluate_local(self.profile,self.task,current=lambda:self.active,request=slow))
        await asyncio.sleep(0);task.cancel()
        with self.assertRaises(asyncio.CancelledError):await task
        self.assertEqual(len(self.calls),3)

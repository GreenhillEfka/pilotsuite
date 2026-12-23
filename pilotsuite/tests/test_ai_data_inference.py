"""Synthetic credential-free local provider transport; no actual requests."""
import asyncio
import importlib.util
import json
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]/'custom_components'/'pilotsuite_single_action'
package=types.ModuleType('fixture_ai_data');package.__path__=[str(ROOT)]
with patch.dict(sys.modules,{'fixture_ai_data':package}):
    from fixture_ai_data import ai_data_inference as inference, ai_data_inference_entry as enrollment
    from fixture_ai_data.native_ai_task_contract import DataTask,Field,TaskUnavailable


class LocalDataTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.data={'kind':inference.KIND,'host':'192.168.11.20','model':'gemma3:4b',
                   'global_confirm':True,'local_inference_confirm':True}
        self.profile=inference.profile_from_data(self.data)
        self.task=DataTask('Synthetic explicit text',(Field('title','string'),Field('ready','boolean')))
        self.active=True;self.calls=[]

    def reply(self,text='{"title":"Fixture","ready":true}',**changes):
        return json.dumps({'model':self.profile.model,'done':True,'done_reason':'stop','response':text,**changes}).encode()

    def test_profile_only_exact_local_and_two_confirmations(self):
        self.assertEqual(self.profile.url,'http://192.168.11.20:11434/api/generate')
        for host in ['8.8.8.8','169.254.169.254','127.0.0.1:11434','192.168.001.001','localhost','::1','https://10.0.0.2','10.0.0.2/x','10.0.0.0','224.0.0.1','172.32.0.1']:
            self.assertIsNone(inference.profile_from_data(self.data|{'host':host}),host)
        for model in ['gemma3','gemma3:cloud','https://model:tag','user/model:tag','remote:latest','x:y,z']:
            self.assertIsNone(inference.profile_from_data(self.data|{'model':model}),model)
        for key in ['global_confirm','local_inference_confirm']:
            self.assertIsNone(inference.profile_from_data(self.data|{key:False}))
        self.assertIsNone(inference.profile_from_data(self.data|{'api_key':'secret'}))

    async def test_dormant_gate_cannot_register_even_with_valid_profile(self):
        entry=types.SimpleNamespace(unique_id=enrollment.UNIQUE_ID,version=1,data=self.data)
        self.assertTrue(enrollment.valid_entry(entry));self.assertIs(enrollment.PLATFORM_READY,False)
        self.assertFalse(await enrollment.setup_entry(None,entry))
        runtime=enrollment.Runtime(None,entry);runtime.attached=True
        self.assertFalse(runtime.current());self.assertFalse(runtime.current(loading=True))

    async def test_exact_payload_and_no_fallback(self):
        async def fake(profile,body):self.calls.append((profile,body));return self.reply()
        answer=await inference.generate_local_data(self.profile,self.task,current=lambda:self.active,request=fake)
        self.assertEqual(answer,{'title':'Fixture','ready':True})
        self.assertEqual(self.calls,[(self.profile,{'model':'gemma3:4b','prompt':'Synthetic explicit text','raw':True,'stream':False,'think':False,'options':{'num_predict':2048},'format':{'type':'object','properties':{'title':{'type':'string'},'ready':{'type':'boolean'}},'required':['title','ready'],'additionalProperties':False}})])
        self.calls.clear()
        for task in [DataTask('x',(Field('count','integer'),)),DataTask('x',attachments=('file',)),DataTask('x',llm_api=object()),DataTask('x'*4097)]:
            with self.assertRaises(TaskUnavailable):await inference.generate_local_data(self.profile,task,current=lambda:self.active,request=fake)
        self.assertEqual(self.calls,[])
        async def text(profile,body):
            self.assertNotIn('format',body);return self.reply('Synthetic answer')
        self.assertEqual(await inference.generate_local_data(self.profile,DataTask('Text'),current=lambda:True,request=text),'Synthetic answer')

    def test_strict_results(self):
        bad=[self.reply('{"title":"x","ready":"true"}'),self.reply('{"title":"x","ready":1}'),
             self.reply('{"title":"x","title":"y","ready":true}'),self.reply('{"title":"x","ready":NaN}'),
             self.reply('{"title":"x","ready":true,"tool":"y"}'),self.reply(done=False),self.reply(done_reason='length'),
             self.reply(model='other:tag'),self.reply(tool_calls=[]),self.reply(thinking='extra'),self.reply(total_duration=True),self.reply(context=[True]),self.reply(created_at=1),
             b'{"model":"gemma3:4b","model":"gemma3:4b"}',self.reply().replace(b'\"stop\"',b'\"stop\", \"total_duration\":1e999'),b'x'*65537,b'\xff']
        for response in bad:
            with self.assertRaises(TaskUnavailable):inference.checked_reply(self.profile,self.task,response)

    async def test_deadline_cancellation_revocation(self):
        async def stale(profile,body):self.calls.append(body);self.active=False;return self.reply()
        with self.assertRaises(TaskUnavailable):await inference.generate_local_data(self.profile,self.task,current=lambda:self.active,request=stale)
        self.assertEqual(len(self.calls),1);self.active=True
        async def blocked(profile,body):self.calls.append(body);await asyncio.sleep(10)
        with patch.object(inference,'_TIMEOUT',.01):
            with self.assertRaises(TaskUnavailable):await inference.generate_local_data(self.profile,self.task,current=lambda:self.active,request=blocked)
        running=asyncio.create_task(inference.generate_local_data(self.profile,self.task,current=lambda:self.active,request=blocked))
        await asyncio.sleep(0);running.cancel()
        with self.assertRaises(asyncio.CancelledError):await running
        self.assertEqual(len(self.calls),3)

    async def test_transport_no_proxy_redirect_or_inherited_credentials(self):
        owner=self
        class Response:
            status=200;content_type='application/json';headers={};content_length=None
            @property
            def content(self):return self
            async def iter_chunked(self,size):yield owner.reply()
            async def __aenter__(self):return self
            async def __aexit__(self,*args):pass
        response=Response()
        class Session:
            def __init__(self,**kwargs):
                owner.assertIs(kwargs['trust_env'],False);owner.assertIs(kwargs['auto_decompress'],False)
                owner.assertNotIn('auth',kwargs);owner.assertNotIn('headers',kwargs)
            async def __aenter__(self):return self
            async def __aexit__(self,*args):pass
            def post(self,url,**kwargs):
                owner.assertEqual(url,owner.profile.url);owner.assertIs(kwargs['allow_redirects'],False)
                owner.assertNotIn('proxy',kwargs);owner.assertEqual(set(kwargs['headers']),{'Accept','Accept-Encoding'})
                owner.calls.append(kwargs['json']);return response
        with patch('aiohttp.ClientSession',Session):
            self.assertEqual(await inference.direct_local_request(self.profile,{}),self.reply())
            response.status=302
            with self.assertRaises(TaskUnavailable):await inference.direct_local_request(self.profile,{})
            response.status=200;response.content_length=65537
            with self.assertRaises(TaskUnavailable):await inference.direct_local_request(self.profile,{})
        self.assertEqual(len(self.calls),3)

"""Gated product source: closed native receipt and exact shared transport."""
import asyncio
from enum import Enum
from pathlib import Path
import sys
from types import ModuleType,SimpleNamespace as N
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
COMPONENT=ROOT/'custom_components/pilotsuite_single_action'
PACKAGE='fixture_native_hermes'
KEY='not-a-real-fixture-password-123'
MODEL='hermes-agent'
TEXT='Synthetic current prompt only'
class State(Enum):
    LOADED=1
    NOT_LOADED=2

def module(name,**kwargs):
    m=ModuleType(name);m.__dict__.update(kwargs);return m


class NativeHermesDirect(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.modules=patch.dict(sys.modules,{
            PACKAGE:module(PACKAGE,__path__=[str(COMPONENT)]),
            'homeassistant.config_entries':module('homeassistant.config_entries',ConfigEntryState=State),
            'homeassistant.const':module('homeassistant.const',__version__='2026.12.3',EVENT_HOMEASSISTANT_STOP='stop')})
        self.modules.start();self.addCleanup(self.modules.stop)
        self.entry=__import__(PACKAGE+'.native_hermes_entry',fromlist=[''])
        self.direct=__import__(PACKAGE+'.native_hermes_direct',fromlist=[''])
        self.gate=self.entry.gate
        self.user=N(id='actor',is_admin=True,is_active=True,system_generated=False)
        self.conn=N(user=self.user,refresh_token_id='refresh',subscriptions={'auth':lambda:None})
        self.foreign=N(user=self.user,refresh_token_id='different',subscriptions={'auth':lambda:None})
        async def principal(conn):return conn.user if conn.refresh_token_id else None
        self.source=N(native_workspace_active=True,_active=lambda:True,_principal=principal)
        # Historical record deliberately conflicts; never provision a new credential.
        data={'kind':self.entry.KIND,'model':MODEL,'password':KEY,'ca':'','generation':'a'*32}
        self.record=N(domain=self.entry.DOMAIN,unique_id=self.entry.UNIQUE_ID,version=1,
            options={},disabled_by=None,data=data,state=State.LOADED,entry_id='one')
        self.rows=[]
        self.profile_options={'styx_hermes_catalog_url':'https://homeassistant.local:8443',
            'styx_hermes_catalog_key':KEY,'styx_hermes_catalog_ca':'',
            'styx_hermes_manual_enabled':True,'styx_hermes_manual_profile':MODEL}
        self.app_options=__import__(PACKAGE+'.native_hermes_options',fromlist=[''])
        self.profile_calls=[]
        async def profile_reader(hass,source,current):
            if not self.entry.available(hass,source) or self.rows or not await current():return None
            self.profile_calls.append('profile')
            result=self.app_options.profile_from_options(self.profile_options)
            return result if await current() and not self.rows else None
        self.reader=profile_reader
        self.reader_patch=patch.object(self.app_options,'read_app_profile',side_effect=profile_reader)
        self.reader_patch.start();self.addCleanup(self.reader_patch.stop)
        async def executor(fn,*args):return fn(*args)
        self.hass=N(data={self.entry.DOMAIN:self.source},config_entries=N(async_entries=lambda _:self.rows),
            loop=asyncio.get_running_loop(),async_add_executor_job=executor)
        self.manager=self.direct.NativeHermes(self.hass,self.source)
        self.addCleanup(self.manager.close)
        self.payload={'model':MODEL,'text':TEXT,'request_id':'a'*32,'confirmed_agent':True}

    async def test_default_gate_no_registration_provisioning_or_dispatch(self):
        self.assertIs(self.gate.NATIVE_HERMES_READY,False)
        self.assertIsNone(self.direct.register_native_hermes(self.hass,self.source))
        self.assertFalse(any(hasattr(self.entry,name) for name in ('current_profile','provision','from_data')))
        self.assertFalse(await self.entry.setup_entry(self.hass,self.record))
        self.assertEqual(await self.manager.status(self.conn),{'status':'authority_unavailable'})
        self.assertEqual(await self.manager.prepare(self.conn,self.payload),{'status':'authority_unavailable'})
        self.assertEqual(self.manager.rows,{})

    async def test_app_config_primary_conflicts_and_explicit_alias(self):
        with patch.object(self.gate,'NATIVE_HERMES_READY',True):
            self.assertEqual(await self.manager.status(self.conn),{'status':'configured','model':MODEL})
            self.rows.append(self.record)
            self.assertEqual(await self.manager.status(self.conn),{'status':'legacy_conflict'})
            self.assertFalse(await self.entry.setup_entry(self.hass,self.record))
            self.rows.clear();self.rows.append(N(unique_id='wrong',data={'kind':self.entry.KIND}))
            self.assertEqual(await self.manager.status(self.conn),{'status':'legacy_conflict'})
            self.rows.clear()
            for change,status in (({'styx_hermes_manual_enabled':False},'manual_disabled'),
                                  ({'styx_hermes_manual_profile':''},'model_unselected'),
                                  ({'styx_hermes_catalog_key':''},'not_configured')):
                with patch.dict(self.profile_options,change):
                    self.assertEqual(await self.manager.status(self.conn),{'status':status})
                    self.assertEqual(await self.manager.prepare(self.conn,self.payload),{'status':'authority_unavailable'})
            self.assertFalse(self.rows)

    async def test_closed_receipt_exact_wire_and_no_replay(self):
        calls=[]
        async def read(req):
            calls.append(('GET',req.origin,req.path,req.authorization))
            return 200,{'object':'list','data':[{'id':MODEL}]}
        async def complete(req):
            calls.append(('POST',req.origin,req.model,req.key,req.text))
            return 200,{'object':'chat.completion','model':MODEL,'choices':[{'index':0,'finish_reason':'stop',
                'message':{'role':'assistant','content':'Fixture answer'}}]}
        transport=N(read=read,complete=complete)
        with patch.object(self.gate,'NATIVE_HERMES_READY',True),patch.object(self.direct,'fixed_manual_transport',return_value=transport):
            self.assertEqual(await self.manager.prepare(self.conn,self.payload|{'confirmed_agent':False}),{'status':'authority_unavailable'})
            self.user.is_admin=False
            self.assertEqual(await self.manager.prepare(self.conn,self.payload),{'status':'authority_unavailable'})
            self.user.is_admin=True
            prepared=await self.manager.prepare(self.conn,self.payload);token=prepared['receipt']
            self.assertEqual(set(prepared),{'status','receipt'});self.assertNotIn(KEY,repr(prepared))
            body=self.payload|{'receipt':token}
            for conn,changed in ((self.foreign,{}),(self.conn,{'text':'Changed'}),(self.conn,{'model':'wrong'}),(self.conn,{'confirmed_agent':False})):
                self.assertEqual(await self.manager.send(conn,body|changed),{'status':'authority_unavailable'})
            self.assertEqual(calls,[])
            self.assertEqual(await self.manager.send(self.conn,body),{'status':'answered','provider':'hermes_agent','model':MODEL,
                'text':'Fixture answer','agent_side_effects_unknown':True})
            self.assertEqual(calls,[('GET','https://homeassistant.local:8443','/v1/models','Bearer '+KEY),
                ('POST','https://homeassistant.local:8443',MODEL,KEY,TEXT)])
            self.assertEqual(await self.manager.send(self.conn,body),{'status':'authority_unavailable'})
            self.assertEqual(await self.manager.prepare(self.foreign,self.payload),{'status':'authority_unavailable'})
            self.assertEqual(len(calls),2);self.assertEqual(self.manager.rows,{})

    async def test_role_config_withdraw_and_disconnect_between_awaits(self):
        for i,phase in enumerate(('role_get','config_get','withdraw_get','role_post','disconnect_post')):
            self.user.is_admin=True;self.conn.refresh_token_id='refresh'
            self.conn.subscriptions={'auth':lambda:None}
            self.profile_options['styx_hermes_catalog_key']=KEY
            calls=[];token=None
            async def read(req):
                calls.append('GET')
                if phase=='role_get':self.user.is_admin=False
                if phase=='config_get':self.profile_options['styx_hermes_catalog_key']=KEY+'-changed'
                if phase=='withdraw_get':self.manager.withdraw(self.conn,token)
                return 200,{'object':'list','data':[{'id':MODEL}]}
            async def complete(req):
                calls.append('POST')
                if phase=='role_post':self.user.is_admin=False
                if phase=='disconnect_post':
                    callback=self.conn.subscriptions[self.manager.marker+(token,)];callback();self.conn.subscriptions.clear()
                return 200,{'object':'chat.completion','model':MODEL,'choices':[{'index':0,'finish_reason':'stop',
                    'message':{'role':'assistant','content':'Must not be delivered'}}]}
            with patch.object(self.gate,'NATIVE_HERMES_READY',True),patch.object(self.direct,'fixed_manual_transport',return_value=N(read=read,complete=complete)):
                body=self.payload|{'request_id':f'{i+1:032x}'}
                token=(await self.manager.prepare(self.conn,body))['receipt']
                self.assertEqual(await self.manager.send(self.conn,body|{'receipt':token}),{'status':'authority_unavailable'},phase)
                self.assertEqual(calls,['GET'] if phase.endswith('_get') else ['GET','POST'],phase)
                self.assertEqual(self.manager.rows,{});self.assertFalse(self.manager.busy)

    async def test_native_credential_flow_is_retired_not_an_alternate(self):
        import ast
        tree=ast.parse((COMPONENT/'config_flow.py').read_text())
        cls=next(node for node in tree.body if isinstance(node,ast.ClassDef) and node.name=='PilotSuiteConfigFlow')
        step=next(node for node in cls.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='async_step_native_hermes')
        scope={};exec(compile(ast.Module(body=[step],type_ignores=[]),str(COMPONENT/'config_flow.py'),'exec'),scope)
        flow=N(async_abort=lambda **kw:kw['reason'])
        with patch.object(self.gate,'NATIVE_HERMES_READY',True):
            self.assertEqual(await scope['async_step_native_hermes'](flow,{'password':KEY}),'native_hermes_unavailable')
            self.assertFalse(await self.entry.setup_entry(self.hass,self.record))

    async def test_send_consumed_before_first_await_and_withdraw_held_options(self):
        started=asyncio.Event();release=asyncio.Event();calls=[]
        async def delayed(hass,source,current):
            self.assertTrue(await current());calls.append('source');started.set();await release.wait()
            return self.app_options.profile_from_options(self.profile_options) if await current() else None
        with patch.object(self.gate,'NATIVE_HERMES_READY',True):
            prepared=await self.manager.prepare(self.conn,self.payload);token=prepared['receipt']
            with patch.object(self.app_options,'read_app_profile',side_effect=delayed):
                future=asyncio.create_task(self.manager.send(self.conn,self.payload|{'receipt':token}))
                await asyncio.wait_for(started.wait(),1)
                self.assertTrue(self.manager.rows[token].used);self.assertTrue(self.manager.busy)
                self.assertEqual(await self.manager.send(self.conn,self.payload|{'receipt':token}),{'status':'authority_unavailable'})
                self.assertEqual(calls,['source'])
                self.assertEqual(self.manager.withdraw(self.conn,token),{'status':'withdrawn'})
                release.set();self.assertEqual(await future,{'status':'authority_unavailable'})
                self.assertFalse(self.manager.busy);self.assertEqual(self.manager.rows,{})

    async def test_explicit_catalogue_does_not_send_or_select(self):
        calls=[]
        async def read(req):
            calls.append((req.method,req.path,req.authorization))
            return 200,{'object':'list','data':[{'id':'one'},{'id':'two'}]}
        with patch.object(self.gate,'NATIVE_HERMES_READY',True),patch.object(self.direct,'fixed_local_catalogue_transport',return_value=N(read=read)):
            self.profile_options['styx_hermes_manual_enabled']=False
            self.profile_options['styx_hermes_manual_profile']=''
            self.assertEqual(await self.manager.catalogue(self.conn),{'status':'connected','models':['one','two']})
            self.assertEqual(calls,[('GET','/v1/models','Bearer '+KEY)])
            self.assertEqual(self.profile_options['styx_hermes_manual_profile'],'');self.assertEqual(self.rows,[])
            self.assertEqual(await self.manager.prepare(self.conn,self.payload),{'status':'authority_unavailable'})
            self.user.is_admin=False
            self.assertEqual(await self.manager.catalogue(self.conn),{'status':'authority_unavailable'})
            self.assertEqual(len(calls),1)

    async def test_catalogue_rejects_all_other_option_secret_aliases(self):
        self.profile_options['styx_hermes_manual_enabled']=False
        self.profile_options['styx_hermes_manual_profile']=''
        fields=('styx_assist_key','styx_assist_hermes_key','styx_litellm_key')
        with patch.object(self.gate,'NATIVE_HERMES_READY',True):
            for field in fields:
                for synthetic in ('fixture-unrelated-password','x'):
                    for alias in (synthetic,'pre-'+synthetic,synthetic+'-post'):
                        calls=[]
                        async def read(req):
                            calls.append((req.method,req.path,req.authorization=='Bearer '+KEY))
                            return 200,{'object':'list','data':[{'id':'ordinary'},{'id':alias}]}
                        with patch.dict(self.profile_options,{field:synthetic}),patch.object(
                                self.direct,'fixed_local_catalogue_transport',return_value=N(read=read)):
                            result=await self.manager.catalogue(self.conn)
                        self.assertEqual(result,{'status':'unavailable'})
                        self.assertEqual(calls,[('GET','/v1/models',True)])
                        self.assertEqual(self.manager.rows,{})
                        self.assertFalse(self.manager.busy)
            async def safe(req):
                return 200,{'object':'list','data':[{'id':'safe-model'}]}
            with patch.dict(self.profile_options,dict.fromkeys(fields,'fixture-other-password')),patch.object(
                    self.direct,'fixed_local_catalogue_transport',return_value=N(read=safe)):
                self.assertEqual(await self.manager.catalogue(self.conn),{'status':'connected','models':['safe-model']})

    async def test_held_catalogue_requires_same_other_options_and_live_actor(self):
        field='styx_assist_key'
        self.profile_options['styx_hermes_manual_enabled']=False
        self.profile_options['styx_hermes_manual_profile']=''
        with patch.object(self.gate,'NATIVE_HERMES_READY',True):
            for phase in ('rotate','remove','add','role','refresh'):
                self.user.is_admin=True;self.conn.refresh_token_id='refresh'
                self.profile_options.pop(field,None)
                if phase!='add':self.profile_options[field]='fixture-original-other'
                calls=[];entered=asyncio.Event();release=asyncio.Event()
                async def read(req):
                    calls.append((req.method,req.path));entered.set()
                    await release.wait()
                    return 200,{'object':'list','data':[{'id':'fixture-new-other'},{'id':'ordinary'}]}
                with patch.object(self.direct,'fixed_local_catalogue_transport',return_value=N(read=read)):
                    future=asyncio.create_task(self.manager.catalogue(self.conn))
                    await asyncio.wait_for(entered.wait(),1)
                    if phase in ('rotate','add'):self.profile_options[field]='fixture-new-other'
                    elif phase=='remove':self.profile_options.pop(field)
                    elif phase=='role':self.user.is_admin=False
                    elif phase=='refresh':self.conn.refresh_token_id='other-refresh'
                    release.set()
                    self.assertEqual(await future,{'status':'authority_unavailable'},phase)
                self.assertEqual(calls,[('GET','/v1/models')],phase)
                self.assertEqual(self.manager.rows,{})
                self.assertFalse(self.manager.busy)

    async def test_other_option_change_retires_prepared_prompt(self):
        with patch.object(self.gate,'NATIVE_HERMES_READY',True):
            prepared=await self.manager.prepare(self.conn,self.payload)
            self.assertEqual(prepared['status'],'prepared')
            self.profile_options['styx_litellm_key']='fixture-unrelated-secret'
            with patch.object(self.direct,'fixed_manual_transport') as factory:
                self.assertEqual(await self.manager.send(self.conn,self.payload|{'receipt':prepared['receipt']}),
                                 {'status':'authority_unavailable'})
                factory.assert_not_called()
            self.assertEqual(self.manager.rows,{})

    async def test_manual_reply_rejects_other_option_passwords_without_retry_or_redaction(self):
        fields=('styx_assist_key','styx_assist_hermes_key','styx_litellm_key')
        attempts=[(field,secret,answer) for field in fields
                  for secret in ('fixture-separate-password','x','A'*512,'fïxture-秘密')
                  for answer in (secret,'Unicode ☺ '+secret,secret+' trailing text')]
        attempts.append((fields[2],'A'*512,'Z'*(4000-512)+'A'*512))
        with patch.object(self.gate,'NATIVE_HERMES_READY',True):
            for i,(field,secret,answer) in enumerate(attempts):
                calls=[]
                async def read(req):
                    calls.append(('GET',req.path,req.authorization=='Bearer '+KEY))
                    return 200,{'object':'list','data':[{'id':MODEL}]}
                async def complete(req):
                    calls.append(('POST',req.model,req.key==KEY,req.text==TEXT))
                    return 200,{'object':'chat.completion','model':MODEL,'choices':[{'index':0,'finish_reason':'stop',
                        'message':{'role':'assistant','content':answer}}]}
                transport=N(read=read,complete=complete)
                body=self.payload|{'request_id':f'{i+1:032x}'}
                with patch.dict(self.profile_options,{field:secret}),patch.object(
                        self.direct,'fixed_manual_transport',return_value=transport):
                    prepared=await self.manager.prepare(self.conn,body)
                    self.assertEqual(prepared['status'],'prepared')
                    result=await self.manager.send(self.conn,body|{'receipt':prepared['receipt']})
                    self.assertEqual(result,{'status':'outcome_unconfirmed'})
                    self.assertEqual(await self.manager.send(self.conn,body|{'receipt':prepared['receipt']}),
                                     {'status':'authority_unavailable'})
                self.assertEqual(calls,[('GET','/v1/models',True),('POST',MODEL,True,True)])
                self.assertFalse(self.manager.busy)
                self.assertEqual(self.manager.rows,{})
            with patch.dict(self.profile_options,{fields[0]:'fixture-separate-password'}),patch.object(
                    self.direct,'fixed_manual_transport',return_value=transport):
                answer='A legitimate answer without an excluded value'
                body=self.payload|{'request_id':'f'*32}
                prepared=await self.manager.prepare(self.conn,body)
                self.assertEqual(await self.manager.send(self.conn,body|{'receipt':prepared['receipt']}),
                    {'status':'answered','provider':'hermes_agent','model':MODEL,'text':answer,
                     'agent_side_effects_unknown':True})

    async def test_manual_held_reply_stays_denied_after_other_password_rotation(self):
        field='styx_assist_hermes_key'
        self.profile_options[field]='fixture-original-other'
        entered=asyncio.Event();release=asyncio.Event();calls=[]
        async def read(req):
            calls.append('GET');return 200,{'object':'list','data':[{'id':MODEL}]}
        async def complete(req):
            calls.append('POST');entered.set();await release.wait()
            return 200,{'object':'chat.completion','model':MODEL,'choices':[{'index':0,'finish_reason':'stop',
                'message':{'role':'assistant','content':'fixture-rotated-other'}}]}
        with patch.object(self.gate,'NATIVE_HERMES_READY',True),patch.object(
                self.direct,'fixed_manual_transport',return_value=N(read=read,complete=complete)):
            prepared=await self.manager.prepare(self.conn,self.payload)
            future=asyncio.create_task(self.manager.send(self.conn,self.payload|{'receipt':prepared['receipt']}))
            await asyncio.wait_for(entered.wait(),1)
            self.profile_options[field]='fixture-rotated-other'
            release.set()
            self.assertEqual(await future,{'status':'authority_unavailable'})
            self.assertEqual(calls,['GET','POST'])
            self.assertEqual(self.manager.rows,{})
            self.assertFalse(self.manager.busy)

    async def test_reader_cannot_infer_busy_or_lock_options(self):
        with patch.object(self.gate,'NATIVE_HERMES_READY',True):
            self.user.is_admin=False
            for busy in (False,True):
                self.manager.busy=busy
                self.assertEqual(await self.manager.status(self.conn),{'status':'authority_unavailable'})
                self.assertEqual(await self.manager.catalogue(self.conn),{'status':'authority_unavailable'})
                self.assertEqual(await self.manager.prepare(self.conn,self.payload),{'status':'authority_unavailable'})
                self.assertFalse(self.manager.options_busy)
                self.assertEqual(self.profile_calls,[])
            self.manager.busy=False

    async def test_exact_mirror(self):
        for name in ('hermes_models_contract.py','hermes_catalog_tls.py','hermes_manual_chat.py','hermes_native_contract.py'):
            self.assertEqual((COMPONENT/'hermes_transport'/name).read_bytes(),(ROOT/'pilotsuite/pilotsuite/core'/name).read_bytes())


class AppMigrationGate(unittest.IsolatedAsyncioTestCase):
    async def test_exact_single_catalogue_branch_and_dormant_native_view(self):
        from aiohttp import web
        from tempfile import TemporaryDirectory
        from pilotsuite.chat_api import register_chat
        from pilotsuite.core import hermes_native_contract as gate
        self.assertIs(gate.NATIVE_HERMES_READY,False)
        with TemporaryDirectory() as folder:
            for ready,legacy in ((False,False),(False,True),(True,False),(True,True)):
                options=Path(folder)/'options.json';options.write_text('{"styx_hermes_catalog_key":"'+(KEY if legacy else '')+'"}')
                settings=N(canonical_build=True,data_dir=Path(folder),options_path=options,ollama_cloud_models=(),hermes_catalog_configured=legacy,hermes_legacy_cleared=not legacy)
                app=web.Application()
                with patch.object(gate,'NATIVE_HERMES_READY',ready):
                    register_chat(app,settings,ROOT/'pilotsuite/pilotsuite/web',None)
                paths={resource.canonical for resource in app.router.resources()}
                self.assertEqual('/api/v1/chat/hermes-models' in paths,not ready)
                self.assertEqual('/api/v1/chat/hermes-manual' in paths,not ready)
                self.assertIn('/api/v1/chat/settings',paths)
                self.assertIn('/api/v1/chat',paths)
                page=next(route.handler for route in app.router.routes() if route.resource.canonical=='/chat' and route.method=='GET')
                html=(await page(None)).text
                if ready:
                    self.assertIn('id="styx-hermes-legacy" hidden',html)
                    self.assertNotIn('id="styx-hermes-native" hidden',html)
                    self.assertIn('data-styx-native-hermes="app-config"',html)
                else:
                    self.assertIn('id="styx-hermes-native" hidden',html)
                    self.assertNotIn('data-styx-native-hermes=',html)


    async def test_old_key_absence_is_distinct_from_valid_catalogue(self):
        import json
        from tempfile import TemporaryDirectory
        from pilotsuite.core.settings import Settings,legacy_hermes_cleared
        with TemporaryDirectory() as folder:
            options=Path(folder)/'options.json'
            env={'PILOTSUITE_CANONICAL_BUILD':'1','PILOTSUITE_DATA_DIR':folder,'PILOTSUITE_OPTIONS':str(options)}
            with patch.dict('os.environ',env):
                self.assertFalse(Settings.load().hermes_legacy_cleared)
                for raw,cleared in (
                    ('{}',True),
                    ('{"styx_hermes_catalog_key":""}',True),
                    (json.dumps({'styx_hermes_catalog_key':KEY}),False),
                    (json.dumps({'styx_hermes_catalog_url':'https://wrong.invalid','styx_hermes_catalog_key':KEY}),False),
                    ('{"styx_hermes_catalog_key":"short"}',False),
                    ('{"styx_hermes_catalog_key":" "}',False),
                    ('{"styx_hermes_catalog_key":null}',False),
                    ('{"styx_hermes_catalog_key":"old","styx_hermes_catalog_key":""}',False),
                    ('malformed',False), ('[]',False), ('',False), ('{"other":NaN}',False)):
                    options.write_text(raw)
                    self.assertEqual(Settings.load().hermes_legacy_cleared,cleared,raw)
                    self.assertEqual(legacy_hermes_cleared(options),cleared,raw)
                # A valid startup removal receipt cannot outrun a later edit
                # of the old config before rendering the owning Settings view.
                from aiohttp import web
                from pilotsuite.chat_api import register_chat
                from pilotsuite.core import hermes_native_contract as gate
                options.write_text('{}')
                settings=Settings.load()
                self.assertTrue(settings.hermes_legacy_cleared)
                app=web.Application()
                with patch.object(gate,'NATIVE_HERMES_READY',True):
                    register_chat(app,settings,ROOT/'pilotsuite/pilotsuite/web',None)
                options.write_text('{"styx_hermes_catalog_key":"short"}')
                page=next(route.handler for route in app.router.routes() if route.resource.canonical=='/chat' and route.method=='GET')
                self.assertIn('data-styx-native-hermes="app-config"',(await page(None)).text)

"""Pure exact Native media witness adversarial tests, no HA I/O."""
from datetime import datetime, timezone, timedelta
from enum import IntFlag
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
import unittest
import ast
import asyncio
HERE=Path(__file__).resolve().parent
MODULE=HERE.parent/'media_command.py' if (HERE.parent/'media_command.py').exists() else HERE.parents[1]/'custom_components/pilotsuite_single_action/media_command.py'
M=run_path(str(MODULE))
class Feature(IntFlag):PAUSE=1;MUTE=8;STOP=4096;PLAY=16384
class Loop:
    def __init__(self):self.now=1
    def time(self):return self.now
    def call_at(self,*args):return SimpleNamespace(cancel=lambda:None)
class Test(unittest.TestCase):
    def setUp(self):
        self.loop=Loop();self.cache=M['MediaCommandWitnesses'](self.loop)
        self.owner=SimpleNamespace(entity_id='binary_sensor.demo')
        self.entry=SimpleNamespace(entity_id='media_player.demo')
        stamp=datetime(2026,12,25,2,44,11,349341,tzinfo=timezone.utc)
        self.state=SimpleNamespace(entity_id=self.entry.entity_id,state='playing',last_updated=stamp,last_updated_timestamp=stamp.timestamp(),
            context=SimpleNamespace(id='context'),attributes={'supported_features':Feature.PAUSE|Feature.PLAY})
        self.scope=(object(),'actor','session',self.owner.entity_id,self.entry.entity_id)
    def issue(self,state=None,kinds=('pause','play')):
        return self.cache.issue(self.scope,self.owner,self.entry,state or self.state,kinds,Feature)
    def match(self,receipt,**kw):
        row=self.cache.take(kw.get('scope',self.scope),kw.get('token',receipt['token']))
        return self.cache.matches(row,kw.get('owner',self.owner),kw.get('entry',self.entry),
            kw.get('state',self.state),kw.get('kind','pause'),kw.get('revision',receipt['revision']),Feature)
    def test_exact_full_timestamp_and_context(self):
        receipt=self.issue();self.assertEqual(receipt['revision'],'2026-12-25T02:44:11.349341+00:00')
        self.assertEqual(receipt['native_ms'],int(self.state.last_updated_timestamp*1000));self.assertTrue(self.match(receipt))
        self.assertFalse(self.match(receipt),'same still-current receipt cannot be replayed')
        for fields in ({'revision':'2026-12-25T02:44:11.349Z'},{'kind':'volume'},
                       {'revision':(self.state.last_updated+timedelta(microseconds=1)).isoformat()}):
            prior=self.issue();self.assertFalse(self.match(prior,**fields));self.assertFalse(self.match(prior),'same-scope invalid use consumes')
        receipt=self.issue();self.state.context.id='different';self.assertFalse(self.match(receipt))
        self.state.context.id='context';self.assertFalse(self.match(receipt))
    def test_scope_and_registry(self):
        receipt=self.issue()
        for i in range(5):
            scope=list(self.scope);scope[i]=object() if i==0 else 'foreign';self.assertFalse(self.match(receipt,scope=tuple(scope)))
        self.assertFalse(self.match(receipt,token='0'*64))
        self.assertTrue(self.match(receipt),'foreign attempts cannot burn the real receipt')
        receipt=self.issue();self.assertFalse(self.match(receipt,owner=SimpleNamespace(entity_id=self.owner.entity_id)));self.assertFalse(self.match(receipt))
        receipt=self.issue();self.assertFalse(self.match(receipt,entry=SimpleNamespace(entity_id=self.entry.entity_id)));self.assertFalse(self.match(receipt))
    def test_actual_state_object_new_even_same_micros_denied_and_fresh(self):
        receipt=self.issue();replacement=SimpleNamespace(**vars(self.state));self.assertFalse(self.match(receipt,state=replacement))
        fresh=self.issue(replacement);self.assertFalse(self.match(receipt));self.assertTrue(self.match(fresh,state=replacement))
    def test_malformed_and_expiry(self):
        old=self.issue();self.loop.now+=60;self.assertFalse(self.match(old));self.assertFalse(self.cache.rows)
        original=self.state.last_updated_timestamp;self.state.last_updated_timestamp=original+1;self.assertIsNone(self.issue())
        self.state.last_updated_timestamp=original;self.state.attributes['supported_features']=True;self.assertIsNone(self.issue())
        self.state.attributes['supported_features']=Feature.PAUSE;self.state.attributes['restored']='false';self.assertIsNone(self.issue())
    def test_actual_handler_denied_principal_retires_only_owned_receipt(self):
        # Extract the real typed handler body (not a reimplemented policy).
        source_path=MODULE.with_name('native.py')
        module=ast.parse(source_path.read_text())
        handler=next(node for node in ast.walk(module) if isinstance(node,ast.AsyncFunctionDef) and node.name=='zone_media_command')
        handler.decorator_list=[]
        async def denied(_connection):return None
        class Connection:
            user=SimpleNamespace(id='actor')
            refresh_token_id='session'
            def __init__(self):self.errors=[]
            def send_error(self,*args):self.errors.append(args)
        actual=Connection();foreign=Connection()
        self.scope=(actual,'actor','session',self.owner.entity_id,self.entry.entity_id)
        receipt=self.issue()
        ns={'source':SimpleNamespace(_principal=denied),'media_witnesses':self.cache}
        exec(compile(ast.Module(body=[handler],type_ignores=[]),str(source_path),'exec'),ns)
        msg={'id':1,'entity':self.entry.entity_id,'anchor':self.owner.entity_id,
             'kind':'pause','revision':receipt['revision'],'native_media_witness':receipt['token']}
        asyncio.run(ns['zone_media_command'](None,foreign,msg))
        self.assertEqual(foreign.errors,[(1,'unavailable','Not confirmed')])
        self.assertIn(receipt['token'],self.cache.rows)
        asyncio.run(ns['zone_media_command'](None,actual,msg))
        self.assertEqual(actual.errors,[(1,'unavailable','Not confirmed')])
        self.assertNotIn(receipt['token'],self.cache.rows)
        self.assertFalse(self.match(receipt),'restored principal cannot reuse the observed-denied receipt')
    def test_actual_stop_handler_exact_witness_and_direct_provider(self):
        module=ast.parse(MODULE.with_name('native.py').read_text())
        handler=next(node for node in ast.walk(module) if isinstance(node,ast.AsyncFunctionDef) and node.name=='zone_media_command')
        handler.decorator_list=[]
        features=next(node for node in ast.walk(module) if isinstance(node,ast.Assign) and
                      any(isinstance(t,ast.Name) and t.id=='media_features' for t in node.targets))
        self.assertIn('stop',[k.value for k in features.value.keys])
        self.entry.platform='androidtv'
        self.state.attributes['supported_features']=Feature.STOP
        self.owner.entity_id='binary_sensor.demo'
        user=SimpleNamespace(id='actor',is_admin=True,permissions=SimpleNamespace(check_entity=lambda *_:True))
        async def principal(_):return user
        calls=[]
        async def spy(*args,**kw):calls.append((args,kw))
        service=SimpleNamespace(has_service=lambda *a:a==('media_player','media_stop'),async_call=spy)
        class Connection:
            user=SimpleNamespace(id='actor')
            refresh_token_id='session'
            def __init__(self):self.replies=[]
            def send_error(self,*args):self.replies.append(('error',args))
            def send_result(self,*args):self.replies.append(('result',args))
        connection=Connection()
        self.scope=(connection,'actor','session',self.owner.entity_id,self.entry.entity_id)
        other=[]
        registry=SimpleNamespace(async_get=lambda key:{self.owner.entity_id:self.owner,self.entry.entity_id:self.entry}.get(key))
        ns=dict(M,source=SimpleNamespace(_principal=principal),media_witnesses=self.cache,
            media_scope=lambda actor,anchor:[self.entry.entity_id] if actor is user and anchor==self.owner.entity_id else [],
            hass=SimpleNamespace(states={self.entry.entity_id:self.state},services=service),
            er=SimpleNamespace(async_get=lambda _:registry),POLICY_CONTROL='control',Context=lambda **kw:kw,
            registered_media_states=lambda _: [self.state,*other],sonos_states=lambda _: [self.state,*other],MediaPlayerEntityFeature=Feature,
            media_features={'stop':Feature.STOP})
        exec(compile(ast.Module(body=[handler],type_ignores=[]),str(MODULE),'exec'),ns)
        def invoke(receipt,**extra):
            connection.replies.clear()
            message={'id':1,'entity':self.entry.entity_id,'anchor':self.owner.entity_id,'kind':'stop',
                     'revision':receipt['revision'],'native_media_witness':receipt['token'],**extra}
            asyncio.run(ns['zone_media_command'](None,connection,message))
            return connection.replies[0][0]
        receipt=self.issue(kinds=('stop',));self.assertEqual(invoke(receipt),'result')
        self.assertEqual(calls,[(('media_player','media_stop',{'entity_id':self.entry.entity_id}),
                                 {'blocking':True,'context':{'user_id':'actor'}})])
        self.assertEqual(invoke(receipt),'error')
        for platform in ('universal','sonos','group','androidtv_remote'):
            self.entry.platform=platform;self.assertEqual(invoke(self.issue(kinds=('stop',))),'error')
        self.entry.platform='androidtv'
        other.append(SimpleNamespace(entity_id='media_player.peer',attributes={'group_members':[self.entry.entity_id]}))
        self.assertEqual(invoke(self.issue(kinds=('stop',))),'error');other.clear()
        self.assertEqual(invoke(self.issue(kinds=('stop',)),value=0),'error')
        self.assertEqual(invoke(self.issue(kinds=('stop',)),revision='2026-12-25T02:44:11.349Z'),'error')
        self.assertEqual(len(calls),1)

    def test_exact_ordinary_action_unchanged(self):
        features={'pause':1,'play':16384}
        self.assertEqual(M['media_command']('pause',None,self.state,self.state.last_updated.isoformat(),features,trusted_feature_type=Feature),('media_pause',{}))
        self.assertIsNone(M['media_command']('pause',None,self.state,'2026-12-25T02:44:11.349Z',features,trusted_feature_type=Feature))
    def test_exact_mute_handler_sonos_singleton_current_boolean_and_receipt(self):
        module=ast.parse(MODULE.with_name('native.py').read_text())
        handler=next(node for node in ast.walk(module) if isinstance(node,ast.AsyncFunctionDef) and node.name=='zone_media_command')
        handler.decorator_list=[]
        self.entry.platform='sonos'
        self.state.attributes.update(supported_features=Feature.MUTE,group_members=[self.entry.entity_id],is_volume_muted=False)
        user=SimpleNamespace(id='actor',is_admin=True,permissions=SimpleNamespace(check_entity=lambda *_:True))
        async def principal(_):return user
        calls=[]
        async def spy(*args,**kw):calls.append((args,kw))
        service=SimpleNamespace(has_service=lambda *a:a==('media_player','volume_mute'),async_call=spy)
        class Connection:
            user=SimpleNamespace(id='actor')
            refresh_token_id='session'
            def __init__(self):self.replies=[]
            def send_error(self,*args):self.replies.append(('error',args))
            def send_result(self,*args):self.replies.append(('result',args))
        connection=Connection()
        self.scope=(connection,'actor','session',self.owner.entity_id,self.entry.entity_id)
        other=[];allowed=[self.entry.entity_id]
        registry=SimpleNamespace(async_get=lambda key:{self.owner.entity_id:self.owner,self.entry.entity_id:self.entry}.get(key))
        ns=dict(M,source=SimpleNamespace(_principal=principal),media_witnesses=self.cache,
            media_scope=lambda actor,anchor:allowed if actor is user and anchor==self.owner.entity_id else [],
            hass=SimpleNamespace(states={self.entry.entity_id:self.state},services=service),
            er=SimpleNamespace(async_get=lambda _:registry),POLICY_CONTROL='control',Context=lambda **kw:kw,
            registered_media_states=lambda _: [self.state,*other],sonos_states=lambda _: [self.state,*other],
            MediaPlayerEntityFeature=Feature,media_features={'mute':Feature.MUTE})
        exec(compile(ast.Module(body=[handler],type_ignores=[]),str(MODULE),'exec'),ns)
        def invoke(receipt,**extra):
            connection.replies.clear()
            message={'id':1,'entity':self.entry.entity_id,'anchor':self.owner.entity_id,'kind':'mute',
                'muted':True,'revision':receipt['revision'],'native_media_witness':receipt['token'],**extra}
            asyncio.run(ns['zone_media_command'](None,connection,message))
            return connection.replies[0][0]
        def issue():return self.issue(kinds=('mute',))
        receipt=issue();self.assertIsNotNone(receipt)
        # No new public receipt field or changed existing facts.
        self.assertEqual(set(receipt),{'entity','revision','native_ms','context','facts','token'})
        self.assertEqual(len(receipt['facts']),6)
        self.assertEqual(invoke(receipt),'result')
        self.assertEqual(invoke(receipt),'error')
        self.state.attributes['is_volume_muted']=True
        self.assertEqual(invoke(issue(),muted=False),'result')
        self.assertEqual(calls,[(('media_player','volume_mute',{'entity_id':self.entry.entity_id,'is_volume_muted':desired}),
                                 {'blocking':True,'context':{'user_id':'actor'}}) for desired in (True,False)])
        self.state.attributes['is_volume_muted']=False
        for extra in ({'muted':False},{'muted':1},{'muted':None},{'value':1},{'source':'x'},
                      {'key':'select'},{'revision':'2026-12-25T02:44:11.349Z'},{'kind':'pause'}):
            self.assertEqual(invoke(issue(),**extra),'error')
        for platform in ('androidtv','androidtv_remote','group','universal'):
            receipt=issue();self.entry.platform=platform
            self.assertEqual(invoke(receipt),'error');self.entry.platform='sonos'
        for group in (None,[],['media_player.peer'],[self.entry.entity_id,'media_player.peer']):
            receipt=issue();self.state.attributes['group_members']=group
            self.assertEqual(invoke(receipt),'error');self.state.attributes['group_members']=[self.entry.entity_id]
        receipt=issue();other.append(SimpleNamespace(entity_id='media_player.peer',attributes={'group_members':[self.entry.entity_id]}))
        self.assertEqual(invoke(receipt),'error');other.clear()
        receipt=issue();allowed.clear()
        self.assertEqual(invoke(receipt),'error');allowed.append(self.entry.entity_id)
        self.assertEqual(invoke(receipt),'error')
        receipt=issue();self.state.attributes['is_volume_muted']=True
        self.assertEqual(invoke(receipt,muted=False),'error','same object changed Boolean must not use old receipt')
        self.assertEqual(len(calls),2)

if __name__=='__main__':unittest.main()

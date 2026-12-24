"""Deterministic deadline tests with deliberately undelivered cleanup timers; no HA effects."""
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace as N
import unittest
from unittest.mock import patch

PKG='ps_aftercheck_deadline_fixture'
ROOT=Path(__file__).resolve().parents[2]/'custom_components'/'pilotsuite_single_action'
REG=N(EVENT_ENTITY_REGISTRY_UPDATED='entity_registry',EVENT_AREA_REGISTRY_UPDATED='area_registry',
      EVENT_LABEL_REGISTRY_UPDATED='label_registry',EVENT_DEVICE_REGISTRY_UPDATED='device_registry')
STUBS={'homeassistant.auth':N(EVENT_USER_UPDATED='user_updated',EVENT_USER_REMOVED='user_removed'),
       'homeassistant.auth.models':N(TOKEN_TYPE_NORMAL='normal'),
       'homeassistant.components.homeassistant.scene':N(EVENT_SCENE_RELOADED='scene_reloaded'),
       'homeassistant.helpers':N(area_registry=REG,device_registry=REG,entity_registry=REG,label_registry=REG),
       'homeassistant.const':N(EVENT_HOMEASSISTANT_STOP='stop',EVENT_STATE_CHANGED='state_changed'),
       'homeassistant.core':N(callback=lambda fn:fn), PKG:N(),
       PKG+'.scene_leaf_identity':N(single_leaf=lambda *_:True),
       PKG+'.zone_scene_snapshot':N(compare_loaded_light_scene=lambda *_:None)}
SPEC=importlib.util.spec_from_file_location(PKG+'.native_scene_aftercheck',ROOT/'native_scene_aftercheck.py')
M=importlib.util.module_from_spec(SPEC)
with patch.dict(sys.modules,STUBS):
    sys.modules[SPEC.name]=M;SPEC.loader.exec_module(M)


class Timer:
    def __init__(self,delay,run):self.delay,self.run,self.cancelled=delay,run,False
    def cancel(self):self.cancelled=True


class Fixture:
    def __init__(self):
        self.now=100.;self.listeners=[];self.timers=[]
        def listen(event,fn):
            entry=(event,fn);self.listeners.append(entry)
            return lambda:self.listeners.remove(entry) if entry in self.listeners else None
        def schedule(delay,run):
            timer=Timer(delay,run);self.timers.append(timer);return timer
        self.hass=N(bus=N(async_listen=listen,async_listen_once=listen),loop=N(call_later=schedule))
        self.conn=type('Connection',(),{})();self.conn.subscriptions={}
        self.binding='scene-one';self.context=N(id='context-sent',user_id='actor',parent_id=None)
        state=N(state='off',last_changed=datetime(2026,1,1,tzinfo=timezone.utc),context=N(id='old'))
        self.scope=M._Scope('actor','session',self.binding,'digest',object(),(M._Leaf(N(member_id='light.one'),'on',state),))
        self.check=M.NativeSceneAftercheck(self.hass,None,registry=None,resolve=None,scene_snapshot=None,clock=lambda:self.now)
        self.check._scope=lambda *_:self.scope
    def arm(self):
        self.observation_id=self.check.arm(self.conn,self.binding,'proof')
        return self.observation_id
    def begin(self):return self.check.begin(self.conn,self.binding,'proof',self.context)
    def review(self):return self.check.review(self.conn,self.binding,self.observation_id)
    def complete(self,at):
        record=self.begin();assert record is not None
        self.check.submitted(self.conn,record,True)
        self.now=at
        self.check._finish(self.conn,record)
        return record


class Deadlines(unittest.TestCase):
    def test_exact_opaque_receipt_supersession_and_foreign_socket(self):
        f=Fixture();first=f.arm();self.assertRegex(first,r'^[a-f0-9]{32}$')
        self.assertNotEqual(first,'proof');self.assertNotEqual(first,f.context.id)
        self.assertEqual(f.review(),{'status':'unknown'}) # no submitted run
        record=f.complete(103.)
        self.assertEqual(f.review()['aftercheck_id'],first)
        other=type('Connection',(),{})();other.subscriptions={}
        for connection,reference in ((other,first),(f.conn,None),(f.conn,'proof'),(f.conn,'0'*32)):
            self.assertEqual(f.check.review(connection,f.binding,reference),{'status':'unknown'})
        self.assertEqual(f.check.review(f.conn,'other-scene',first),{'status':'unknown'})
        self.assertIs(f.check.records[f.conn],record)
        second=f.arm();self.assertNotEqual(second,first);fresh=f.complete(106.)
        f.check.discard_review(f.conn,first)
        self.assertIs(f.check.records[f.conn],fresh)
        self.assertEqual(f.check.review(f.conn,f.binding,first),{'status':'unknown'})
        self.assertEqual(f.review()['aftercheck_id'],second)
        f.check.discard_review(f.conn,second);self.assertEqual(f.review(),{'status':'unknown'})

    def test_rejected_arm_or_current_scope_loss_never_yields_receipt(self):
        self.assertFalse(M.SCENE_AFTERCHECK_READY)
        f=Fixture();f.check._scope=lambda *_:None
        self.assertIsNone(f.arm());self.assertFalse(f.check.records)
        f=Fixture();reference=f.arm();record=f.begin();f.check.submitted(f.conn,record,True)
        self.assertEqual(f.review(),{'status':'collecting','aftercheck_id':reference})
        f.check._scope=lambda *_:None
        self.assertEqual(f.review(),{'status':'unknown'});self.assertFalse(f.check.records)
        f=Fixture();f.arm();f.complete(103.)
        f.check._changed_actor(N(data={'user_id':'actor'}))
        self.assertEqual(f.review(),{'status':'unknown'});self.assertFalse(f.check.records)

    def test_arm_deadline_without_timer_delivery(self):
        for elapsed,allowed in ((9.999,True),(10.,False),(10.001,False)):
            with self.subTest(elapsed=elapsed):
                f=Fixture();self.assertTrue(f.arm());f.now+=elapsed
                self.assertEqual(f.begin() is not None,allowed)
                if not allowed:
                    self.assertFalse(f.check.records);self.assertFalse(f.conn.subscriptions)
                    self.assertTrue(f.timers[0].cancelled)
                    self.assertFalse(f.check.invalidators)

    def test_retention_measured_from_capture_end_not_delayed_finish(self):
        f=Fixture();self.assertTrue(f.arm());record=f.complete(130.)
        self.assertTrue(record.complete)
        self.assertEqual(f.timers[-1].delay,32.) # begin 100, capture-end 102, retention-end 162
        f.now=161.999;self.assertIn('rows',f.review())
        f.now=162.;self.assertEqual(f.review(),{'status':'unknown'})
        self.assertFalse(f.check.records);self.assertFalse(f.conn.subscriptions);self.assertFalse(f.check.invalidators)
        f.now=162.001;self.assertEqual(f.review(),{'status':'unknown'})

    def test_late_finish_or_unfinished_capture_at_retention_deadline(self):
        for at in (162.,162.001):
            f=Fixture();self.assertTrue(f.arm());record=f.complete(at)
            self.assertFalse(record.complete);self.assertEqual(f.review(),{'status':'unknown'});self.assertFalse(f.check.records)
        f=Fixture();self.assertTrue(f.arm());record=f.begin();f.check.submitted(f.conn,record,True)
        f.now=162.;self.assertEqual(f.review(),{'status':'unknown'});self.assertFalse(f.check.records)
        f.check._finish(f.conn,record);self.assertFalse(record.complete)



class SceneCapabilityTests(unittest.TestCase):
    def setUp(self):
        self.fixture=Fixture()
        self.check=self.fixture.check
        self.check.source=N(_active=lambda:True)
        self.anchor='binary_sensor.anchor';self.entity='scene.original';self.leaf='light.fixture'
        self.allowed={(self.anchor,'read'),*( (entity,policy) for entity in (self.entity,self.leaf) for policy in ('read','control'))}
        self.actor=N(id='actor',is_admin=True,is_active=True,system_generated=False,
                     permissions=N(check_entity=lambda entity,policy:(entity,policy) in self.allowed))
        self.conn=self.fixture.conn;self.conn.user=self.actor;self.conn.refresh_token_id='session'
        self.row=N(id='r',entity_id=self.entity,domain='scene',platform='homeassistant',disabled=False,hidden_by=None,unique_id='original-id')
        self.binding=N(zone_id=self.anchor,member_id=self.entity,registry_id='r',revision='rev')
        self.state=N(entity_id=self.entity,state='2026-01-01T00:00:00+00:00',attributes={'id':'original-id'})
        self.sceneClass=type('HomeAssistantScene',(),{})
        self.loaded=self.sceneClass()
        self.loaded.hass=self.fixture.hass;self.loaded.entity_id=self.entity;self.loaded.available=True
        self.loaded.registry_entry=self.row;self.loaded.unique_id='original-id';self.loaded.from_service=False
        self.loaded.scene_config=N(states={self.leaf:object()})
        self.fixture.hass.data={'scene-platform':N(entities={self.entity:self.loaded})}
        self.stubs={'homeassistant.auth.permissions.const':N(POLICY_CONTROL='control',POLICY_READ='read'),
                    'homeassistant.components.homeassistant.scene':N(DATA_PLATFORM='scene-platform',HomeAssistantScene=self.sceneClass)}

    def supported(self,**kwargs):
        with patch.dict(sys.modules,self.stubs):
            return self.check.preview_supported(**({'connection':self.conn,'principal':self.actor,'session':'session',
                'anchor':self.anchor,'claim':(self.row,self.binding,self.state,(self.leaf,))}|kwargs))

    def test_gate_and_current_human_scope_no_arm_or_queries(self):
        self.assertFalse(self.supported())
        with patch.object(M,'SCENE_AFTERCHECK_READY',True):
            self.assertTrue(self.supported())
            self.assertFalse(self.check.records);self.assertEqual(self.check.invalidators,[])
            self.assertEqual(len(self.fixture.listeners),1,'only existing observer shutdown hook')
            self.assertEqual(self.fixture.timers,[]);self.assertEqual(self.conn.subscriptions,{})
            self.assertFalse(self.supported(session='other'))
            self.assertFalse(self.supported(anchor='binary_sensor.foreign'))
            self.allowed.remove((self.leaf,'control'));self.assertFalse(self.supported());self.allowed.add((self.leaf,'control'))
            for field,value in (('is_admin',False),('is_active',False),('system_generated',True)):
                old=getattr(self.actor,field);setattr(self.actor,field,value)
                self.assertFalse(self.supported());setattr(self.actor,field,old)
            self.conn.user=N(id='different',is_admin=True,is_active=True,system_generated=False)
            self.assertFalse(self.supported())

    def test_loaded_original_only_no_service_copy_foreign_or_malformed(self):
        with patch.object(M,'SCENE_AFTERCHECK_READY',True):
            for field,bad in (('from_service',True),('registry_entry',object()),('unique_id','other'),
                              ('entity_id','scene.other'),('available',False),('hass',object()),('scene_config',N(states={'light.other':None}))):
                saved=getattr(self.loaded,field);setattr(self.loaded,field,bad)
                self.assertFalse(self.supported(),field);setattr(self.loaded,field,saved)
            self.state.attributes['restored']=True;self.assertFalse(self.supported());del self.state.attributes['restored']
            self.state.attributes['id']='other';self.assertFalse(self.supported());self.state.attributes['id']='original-id'
            self.row.hidden_by='user';self.assertFalse(self.supported());self.row.hidden_by=None
            self.assertFalse(self.supported(claim=(self.row,self.binding,self.state,(self.leaf,self.leaf))))
            self.assertFalse(self.supported(claim=(self.row,self.binding,self.state,('switch.fixture',))))
            self.assertTrue(self.supported(),'contract hint does not inspect/execute leaf live state')

    def test_actual_workspace_handler_marks_only_fresh_original_before_dashboard_merge(self):
        import ast,asyncio,types
        from copy import deepcopy
        source=ROOT/'native.py';tree=ast.parse(source.read_text())
        register=next(node for node in tree.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='register')
        fn=next(node for node in register.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='workspace');fn.decorator_list=[]
        original={'entity':self.entity,'name':'Original','revision':'rev','targets':1}
        dashboard={'entity':'scene.dashboard','name':'Dashboard','revision':'dash','from_dashboard':True}
        copy={'entity':'scene.copy','name':'Copy','revision':'copy','targets':1,'copy':True}
        dry={'entity':'scene.mixed','name':'Mixed','revision':'dry','dry_only':True}
        baseline={'zone':'Office','presence':'on','members':[],'readings':[],'sensors':{'items':[],'truncated':False},
                  'scenes':[original,copy],'dry_scenes':[dry]}
        calls=[];results=[];hass=self.fixture.hass
        self.conn.send_error=lambda *args:results.append(('error',args))
        self.conn.send_result=lambda *args:results.append(('result',args))
        async def principal(_):calls.append('principal');return self.actor
        def listing(h,r,u,a,**kw):
            calls.append('fresh_claims' if 'scene_aftercheck_claims' in kw else 'ordinary')
            if 'scene_aftercheck_claims' in kw:kw['scene_aftercheck_claims'].extend([
              (self.row,self.binding,self.state,(self.leaf,))])
            if 'sensor_report_sources' in kw:kw['sensor_report_sources'].update(rows=[],entities={},ids={})
            return deepcopy(baseline)
        async def rooms(*a,**kw):calls.append('dashboard');return [],None,[deepcopy(dashboard)],()
        observer=self.check
        reg=N(async_get=lambda entity:self.row if entity==self.entity else None)
        pkg=types.ModuleType('ps_aftercheck_workspace_capability_fixture');pkg.__path__=[str(ROOT)]
        ns={'__package__':pkg.__name__,'source':observer.source,'hass':hass,'scene_aftercheck':observer,'executor':N(scene_aftercheck=observer),
            'er':N(async_get=lambda _:reg),'lr':N(async_get=lambda _:N(async_get_label=lambda _:None)),
            'workspace_listing':listing,'existing_subrooms':rooms,'POLICY_READ':'read','MANUAL_LIGHTING_LABEL':'manual',
            'CORE_VERSION':'2026.12.3',
            'workspace_rule_parameters':lambda *a:[],'managed_scenes':N(writable=lambda _:False),
            'afterrun_cap_source':None,'witness_buffer':None,'finite_learning':None,'timeline_run_preview':False,
            'global_zone_status':None,'scene_device_setup':None,'visual_instance_metadata':lambda *a:{},
            'selectable_presentation':lambda _:None}
        ns['source']=N(_active=lambda:True,_principal=principal)
        observer.source=ns['source']
        exec(compile(ast.Module(body=[fn],type_ignores=[]),str(source),'exec'),ns)
        util=N(dt=N(utcnow=lambda:datetime(2026,1,1,tzinfo=timezone.utc)))
        async def invoke(msg):await ns['workspace'](hass,self.conn,{'id':1,'type':'workspace','anchor':self.anchor,**msg})
        with patch.dict(sys.modules,{**self.stubs,pkg.__name__:pkg,'homeassistant.util':util}):
            asyncio.run(invoke({}));assert results[-1][0]=='result'
            ordinary=results[-1][1][1]
            self.assertNotIn('aftercheck_preview_supported',str(ordinary))
            self.assertIs(ordinary['departure_review_supported'],True)
            with patch.object(M,'SCENE_AFTERCHECK_READY',True):
                calls.clear();asyncio.run(invoke({}));self.assertEqual(results[-1][0],'result')
                marked=results[-1][1][1]
                self.assertEqual(calls,['principal','ordinary','dashboard','principal','fresh_claims'])
                self.assertIs(marked['scenes'][0].pop('aftercheck_preview_supported'),True)
                self.assertEqual(marked,ordinary,'all original fields unchanged')
                calls.clear();asyncio.run(invoke({'include_habitus_availability':True}))
                self.assertNotIn('aftercheck_preview_supported',str(results[-1][1][1]));self.assertNotIn('fresh_claims',calls)
                self.assertNotIn('departure_review_supported',results[-1][1][1])
                # Same observer object but disconnected from the actual executor.
                ns['executor'].scene_aftercheck=None;asyncio.run(invoke({}))
                self.assertNotIn('aftercheck_preview_supported',str(results[-1][1][1]))
                ns['executor'].scene_aftercheck=observer
                async def changed_session(*a,**kw):self.conn.refresh_token_id='new';return [],None,[dashboard],()
                ns['existing_subrooms']=changed_session;asyncio.run(invoke({}))
                self.assertNotIn('aftercheck_preview_supported',str(results[-1][1][1]))
        self.assertFalse(observer.records);self.assertEqual(self.conn.subscriptions,{})

if __name__=='__main__':unittest.main()

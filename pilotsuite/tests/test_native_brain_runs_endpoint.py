"""Exercise the actual scoped brain_runs handler with realistic Core-shaped traces.

This is not a disposable HA proof; the pinned HA fixture independently calls
that handler with an inert real timer/actuator and real automation trace.
"""
import ast
import copy
from collections import OrderedDict
from datetime import timedelta
from pathlib import Path
from runpy import run_path
import sys
from types import ModuleType, SimpleNamespace as N
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
NATIVE=ROOT/'custom_components/pilotsuite_single_action/native.py'
ROOT_PACKAGE='custom_components.pilotsuite_single_action'
PROOF=run_path(str(NATIVE.with_name('brain_provenance.py')))


def mod(name, **attrs):
    m=ModuleType(name);m.__dict__.update(attrs);return m


class BrainRunsEndpointTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        fixture_type=run_path(str(Path(__file__).with_name('test_native_brain_active_path.py')))['ActivePathTests']
        self.fixture=fixture_type();self.fixture.setUp()
        fixture=self.fixture
        self.anchor=fixture.binding.anchor;self.rule=fixture.binding.rule
        def state(entity, raw):
            value=dict(raw,entity_id=entity)
            if isinstance(raw.get('context'),dict):value['context']=N(**raw['context'])
            return N(**value)
        self.states={entity:state(entity,raw) for entity,raw in fixture.states.items()}
        self.states[self.anchor]=N(entity_id=self.anchor,state='on',attributes={'device_class':'occupancy'})
        self.states[self.rule]=N(entity_id=self.rule,state='on',last_changed=fixture.enabled_since,attributes={'id':fixture.binding.native_rule_id,
            'last_triggered':fixture.now-timedelta(hours=2)})
        def row(entity,platform):return N(entity_id=entity,domain=entity.split('.')[0],platform=platform,
            unique_id=fixture.binding.native_rule_id if entity==self.rule else entity,area_id='zone-area',device_id=None,
            labels={'habitus_zone','zone'} if entity==self.anchor else {'zone'},disabled=False,hidden_by=None)
        rows={entity:row(entity,platform) for entity,platform in ((self.anchor,'fixture'),(fixture.motion,'fixture'),
            (self.rule,'automation'),(fixture.timer,'timer'),(fixture.light,'fixture'))}
        self.rows=rows;self.registry=N(entities=rows,async_get=rows.get)
        self.no_read=set();self.no_control=set()
        self.user=N(id='fixture-admin',is_admin=True,permissions=N(check_entity=lambda entity,policy:
            entity not in (self.no_control if policy=='control' else self.no_read)))
        self.restore_count=0;self.trace_reads=[];self.revoked=False
        async def principal(_):return self.user
        async def restore(_):
            self.restore_count+=1
            if self.revoked:self.user.is_admin=False
        async def trace(_hass,key,run_id):
            self.trace_reads.append((key,run_id));return fixture.trace
        self.candidate=N(context=N(id='run-context'),run_id='a'*32,as_extended_dict=lambda:fixture.trace,
                         as_short_dict=lambda:{'timestamp':{'start':fixture.when},'run_id':'a'*32,'script_execution':'finished'})
        self.runs=OrderedDict([('a'*32,self.candidate)])
        self.hass=N(states=self.states,data={'trace':{'automation.'+fixture.binding.native_rule_id:N(runs=self.runs)}})
        class StockAutomation:
            pass
        self.StockAutomation=StockAutomation
        self.runtimes={}
        self.add_runtime(self.rule,fixture.config)
        topology=run_path(str(NATIVE.with_name('brain_topology.py')))
        source=N(_principal=principal,_active=lambda:True)
        packages={name:mod(name,__path__=[]) for name in ('homeassistant','homeassistant.components','homeassistant.components.trace',
            'homeassistant.util','custom_components',ROOT_PACKAGE)}
        dt=mod('homeassistant.util.dt',utcnow=lambda:fixture.now,parse_datetime=lambda _value:None)
        modules={**packages,'homeassistant.components.trace.const':mod('homeassistant.components.trace.const',DATA_TRACE='trace'),
            'homeassistant.components.trace.util':mod('homeassistant.components.trace.util',async_restore_traces=restore,async_get_trace=trace),
            'homeassistant.components.automation.entity':mod('homeassistant.components.automation.entity',AutomationEntity=self.StockAutomation),
            ROOT_PACKAGE+'.brain_topology':mod(ROOT_PACKAGE+'.brain_topology',**{k:v for k,v in topology.items() if not k.startswith('__')}),
            'homeassistant.util.dt':dt,ROOT_PACKAGE+'.brain_provenance':mod(ROOT_PACKAGE+'.brain_provenance',**{k:v for k,v in PROOF.items() if not k.startswith('__')}),
            ROOT_PACKAGE+'.parameters':mod(ROOT_PACKAGE+'.parameters',native_component=lambda _hass,domain:
                N(get_entity=self.runtimes.get) if domain=='automation' else None)}
        self.module_patch=patch.dict(sys.modules,modules);self.module_patch.start();self.addCleanup(self.module_patch.stop)
        tree=ast.parse(NATIVE.read_text());names={'bounded_native_trace_runs','recent_native_trace_candidates','native_brain_trace_bindings','native_active_paths','brain_runs','native_overview_active_paths','brain_overview_active_paths','historical_pin_basis'}
        nodes=[]
        for node in ast.walk(tree):
            if isinstance(node,(ast.AsyncFunctionDef,ast.FunctionDef)) and node.name in names:
                node=copy.deepcopy(node);node.decorator_list=[];nodes.append(node)
        self.assertEqual(len(nodes),8)
        area=N(id='zone-area',labels={'zone'});ns={'__package__':ROOT_PACKAGE,'hass':self.hass,'source':source,
            'er':N(async_get=lambda _:self.registry),'ar':N(async_get=lambda _:N(async_get_area=lambda _:area)),
            'lr':N(async_get=lambda _:N(async_get_label=lambda key:key=='zone')),'dr':N(async_get=lambda _:N(async_get=lambda _:None)),
            'POLICY_READ':'read','POLICY_CONTROL':'control','CORE_VERSION':'2026.12.3','historical_pin_key':b'k'*32}
        self.roster=[self.anchor]
        ns['workspace_listing']=lambda _hass,_registry,user,_anchor: {'zones':[{'anchor':key} for key in self.roster if user.permissions.check_entity(key,'read')]}
        ns['OVERVIEW_ACTIVE_PATHS_READY']=False;ns['HISTORICAL_PIN_READY']=False
        self.timer_identity_result=None;self.timer_identity_invocations=[]
        def passive(hass,registry,rows,anchor,user,*,captured_states,identities_out):
            self.timer_identity_invocations.append((anchor,captured_states))
            if self.timer_identity_result=='malformed':raise ValueError('bad identity')
            if self.timer_identity_result is None:return None
            identities_out.update(schema='pilotsuite/passive-timer-identities/1',anchor=anchor,items=[self.timer_identity_result],truncated=False)
            return {'schema':'pilotsuite/passive-original-timers/1','anchor':anchor,
                    'items':[{'entity':self.fixture.timer,'name':'Fixture','state':'active'}],'truncated':False}
        ns['native_passive_timer_helpers']=passive
        exec(compile(ast.Module(body=nodes,type_ignores=[]),str(NATIVE),'exec'),ns);self.ns=ns

    def add_runtime(self,entity,config):
        runtime=self.StockAutomation()
        runtime.hass=self.hass;runtime.entity_id=entity
        runtime.registry_entry=self.rows[entity];runtime.unique_id=self.rows[entity].unique_id
        runtime.is_on=True;runtime.raw_config=config
        self.runtimes[entity]=runtime
        return runtime

    async def query(self, anchor=None, **options):
        result={}
        conn=N(refresh_token_id='fixture-session',send_result=lambda _id,payload:result.update(success=True,result=payload),
               send_error=lambda _id,code,_message:result.update(success=False,code=code))
        await self.ns['brain_runs'](self.hass,conn,{'id':1,'anchor':anchor or self.anchor,**options})
        return result

    async def test_optin_historical_pin_held_revision_and_identity(self):
        fixture=self.fixture;self.states[self.rule].attributes['last_triggered']=fixture.when
        self.rows[self.anchor].id='a'*32;self.rows[self.rule].id='b'*32
        class StockAutomation:
            pass
        runtime=StockAutomation();runtime.hass=self.hass;runtime.entity_id=self.rule
        runtime.registry_entry=self.rows[self.rule];runtime.unique_id=fixture.binding.native_rule_id
        runtime.is_on=True;runtime.raw_config=copy.deepcopy(fixture.trace['config'])
        topology=run_path(str(NATIVE.with_name('brain_topology.py')))
        yaml=run_path(str(NATIVE.with_name('automation_yaml.py')))
        modules={
            'homeassistant.components.automation.entity':mod('homeassistant.components.automation.entity',AutomationEntity=StockAutomation),
            ROOT_PACKAGE+'.brain_topology':mod(ROOT_PACKAGE+'.brain_topology',**{k:v for k,v in topology.items() if not k.startswith('__')}),
            ROOT_PACKAGE+'.automation_yaml':mod(ROOT_PACKAGE+'.automation_yaml',revision=yaml['revision']),
            ROOT_PACKAGE+'.parameters':mod(ROOT_PACKAGE+'.parameters',native_component=lambda _hass,domain:
                N(get_entity=lambda entity:runtime if entity==self.rule else None) if domain=='automation' else None)}
        with patch.dict(sys.modules,modules):
            regular=await self.query();self.assertTrue(regular['success'])
            self.assertNotIn('historical_pin_revision',regular['result']['runs'][0])
            matching=await self.query(historical_pin_rule=self.rule)
            self.assertTrue(matching['success']);marked,=matching['result']['runs']
            self.assertRegex(marked.pop('historical_pin_revision'),r'^[0-9a-f]{64}$')
            self.assertEqual(marked,regular['result']['runs'][0])
            self.assertEqual(matching['result']['active_paths'],regular['result']['active_paths'])
            trace_module=sys.modules['homeassistant.components.trace.util']
            original=trace_module.async_get_trace
            async def held(*args):
                raw=await original(*args)
                runtime.raw_config={**runtime.raw_config,'alias':'new loaded revision'}
                return raw
            with patch.object(trace_module,'async_get_trace',held):
                changed=await self.query(historical_pin_rule=self.rule)
            self.assertTrue(changed['success'])
            self.assertEqual(changed['result']['runs'],regular['result']['runs'])
            self.assertNotIn('historical_pin_revision',(await self.query(historical_pin_rule='automation.foreign'))['result']['runs'][0])
            self.assertEqual(self.restore_count,4)
            self.assertEqual(len(self.trace_reads),4)

            # Staged UI must supply the live exact nonce on both reads; the
            # old at-read proof above remains an independent default contract.
            runtime.raw_config=copy.deepcopy(fixture.trace['config'])
            valid=True;nonce='b'*32
            self.ns['HISTORICAL_PIN_READY']=True
            self.ns['pin_watch_current']=lambda _conn,msg,expected=None:valid and msg.get('historical_pin_nonce')==nonce and msg.get('historical_pin_rule')==self.rule
            for options in ({'historical_pin_rule':self.rule},{'historical_pin_rule':self.rule,'historical_pin_nonce':'a'*32}, {'historical_pin_nonce':nonce}):
                self.assertFalse((await self.query(**options))['success'])
            self.assertEqual(self.restore_count,4);self.assertEqual(len(self.trace_reads),4)
            staged=await self.query(historical_pin_rule=self.rule,historical_pin_nonce=nonce)
            self.assertTrue(staged['success']);self.assertIn('historical_pin_revision',staged['result']['runs'][0])
            async def revoked_during_read(*args):
                nonlocal valid
                raw=await original(*args);valid=False;return raw
            with patch.object(trace_module,'async_get_trace',revoked_during_read):
                denied=await self.query(historical_pin_rule=self.rule,historical_pin_nonce=nonce)
            self.assertFalse(denied['success']);self.assertEqual(denied['code'],'unavailable')
            self.assertEqual(await self.query(),regular)

    async def test_old_trace_can_still_prove_current_timer_output_context(self):
        observed=await self.query()
        self.assertTrue(observed['success']);self.assertEqual(observed['result']['runs'],[])
        proof,=observed['result']['active_paths']
        self.assertEqual((proof['timer'],proof['light'],proof['rule']),(self.fixture.timer,self.fixture.light,self.rule))
        self.assertEqual(self.restore_count,1);self.assertEqual(self.trace_reads,[])
        # Actual manual state/context drift must withdraw current evidence.
        self.states[self.fixture.light].context=N(id='manual')
        self.assertEqual((await self.query())['result']['active_paths'],[])

    async def test_changed_loaded_trigger_preserves_only_redacted_overview(self):
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        fixture=self.fixture;other='binary_sensor.other'
        self.rows[other]=N(**{**vars(self.rows[fixture.motion]),'entity_id':other,'unique_id':other})
        self.states[other]=N(**{**vars(self.states[fixture.motion]),'entity_id':other})
        self.assertEqual(len((await self.query())['result']['active_paths']),1)
        before=(await self.overview())['result']
        fixture.config['triggers'][0]['entity_id']=other
        self.assertEqual((await self.query())['result']['active_paths'],[])
        self.assertEqual((await self.overview())['result'],before)
        witness,=before['zones'][0]['paths']
        self.assertNotIn('rule',witness);self.assertNotIn('input',witness)
        self.assertEqual(self.trace_reads,[])
        self.states[fixture.light].context=N(id='manual')
        self.assertEqual((await self.overview())['result']['zones'][0]['paths'],[])

    async def test_current_path_requires_stock_loaded_identity(self):
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        runtime=self.runtimes[self.rule]
        self.assertEqual(len((await self.query())['result']['active_paths']),1)
        class Impostor(self.StockAutomation):
            pass
        other=Impostor();other.__dict__.update(vars(runtime))
        self.runtimes[self.rule]=other
        self.assertEqual((await self.query())['result']['active_paths'],[])
        self.assertEqual((await self.overview())['result']['zones'][0]['paths'],[])
        self.runtimes[self.rule]=runtime
        for key,bad in (('hass',None),('entity_id','automation.other'),
                        ('registry_entry',copy.copy(runtime.registry_entry)),('unique_id','wrong'),('is_on',False)):
            with self.subTest(key=key):
                value=getattr(runtime,key);setattr(runtime,key,bad)
                self.assertEqual((await self.query())['result']['active_paths'],[])
                setattr(runtime,key,value)

    async def test_shared_iterator_also_reads_one_recent_native_receipt(self):
        self.states[self.rule].attributes['last_triggered']=self.fixture.when
        observed=await self.query()
        self.assertTrue(observed['success']);self.assertEqual(len(observed['result']['active_paths']),1)
        self.assertEqual(len(observed['result']['runs']),1)
        self.assertEqual(self.trace_reads,[('automation.'+self.fixture.binding.native_rule_id,'a'*32)])
        self.assertEqual(self.restore_count,1)

    async def test_disabled_or_uncertain_current_rule_withdraws_only_live_proof(self):
        state=self.states[self.rule]
        state.attributes['last_triggered']=self.fixture.when
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        self.assertEqual(len((await self.query())['result']['active_paths']),1)
        self.assertEqual(len((await self.overview())['result']['zones'][0]['paths']),1)
        for value,changes in (
            ('off',{}),('unknown',{}),('unavailable',{}),('on',{'restored':True}),
            ('on',{'assumed_state':True}),('on',{'assumed_state':'false'}),('on',{'restored':None}),
            ('on',{'entity_id':'automation.other'})
        ):
            with self.subTest(value=value,changes=changes):
                state.state=value
                state.entity_id=changes.get('entity_id',self.rule)
                state.attributes={'id':self.fixture.binding.native_rule_id,'last_triggered':self.fixture.when,
                                  **{key:val for key,val in changes.items() if key!='entity_id'}}
                selected=await self.query()
                self.assertTrue(selected['success'])
                self.assertEqual(selected['result']['active_paths'],[])
                self.assertEqual(len(selected['result']['runs']),1,'retained historical trace is still authorized')
                summary=await self.overview()
                self.assertTrue(summary['success'])
                self.assertEqual(summary['result']['zones'][0]['paths'],[])
        # A confirmed current enabled rule with exact identity remains eligible.
        state.state='on';state.entity_id=self.rule
        state.attributes={'id':self.fixture.binding.native_rule_id,'last_triggered':self.fixture.when,'restored':False}
        self.assertEqual(len((await self.query())['result']['active_paths']),1)
        self.assertEqual(len((await self.overview())['result']['zones'][0]['paths']),1)

    async def test_reenable_does_not_revive_old_attested_path_but_new_trigger_does(self):
        state=self.states[self.rule];state.attributes['last_triggered']=self.fixture.when
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        self.assertEqual(len((await self.query())['result']['active_paths']),1)
        state.state='off';state.last_changed=self.fixture.when+timedelta(milliseconds=5)
        self.assertEqual((await self.query())['result']['active_paths'],[])
        state.state='on';state.last_changed=self.fixture.when+timedelta(milliseconds=6)
        for enabled_since in (state.last_changed,self.fixture.triggered,None,self.fixture.triggered.replace(tzinfo=None)):
            state.last_changed=enabled_since
            selected=await self.query()
            self.assertEqual(selected['result']['active_paths'],[])
            self.assertEqual(len(selected['result']['runs']),1)
            self.assertEqual((await self.overview())['result']['zones'][0]['paths'],[])
        # A genuinely later, different trigger and output context is eligible
        # while the already acknowledged enable interval remains unchanged.
        fixture=self.fixture;state.last_changed=fixture.when+timedelta(milliseconds=6)
        new_trigger=fixture.when+timedelta(milliseconds=7)
        new_start=fixture.when+timedelta(milliseconds=8)
        new_action=fixture.when+timedelta(milliseconds=9)
        raw=fixture.trace;raw['timestamp']['start']=new_start
        raw['context']={'id':'new-context','parent_id':'new-trigger'}
        incoming=raw['trace']['trigger/0'][0]['changed_variables']['trigger']['to_state']
        incoming.update(last_changed=new_trigger,context={'id':'new-trigger'})
        for index,entity in enumerate((fixture.timer,fixture.light)):
            raw['trace'][f'action/{index}'][0]['timestamp']=new_action
            self.states[entity].context=N(id='new-context')
            self.states[entity].last_updated=self.states[entity].last_changed=new_action+timedelta(milliseconds=1)
        self.candidate.context=N(id='new-context')
        selected=await self.query();self.assertEqual(len(selected['result']['active_paths']),1)
        self.assertEqual(selected['result']['active_paths'][0]['timer_context'],'new-context')
        self.assertEqual(len((await self.overview())['result']['zones'][0]['paths']),1)

    async def test_live_projection_reuses_existing_scoped_rule_state_lookup(self):
        class CountedStates(dict):
            def get(self, entity, *args):
                if entity==self.rule: self.rule_reads+=1
                return super().get(entity,*args)
        states=CountedStates(self.states);states.rule=self.rule;states.rule_reads=0
        self.hass.states=states
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        result=await self.overview()
        self.assertEqual(len(result['result']['zones'][0]['paths']),1)
        self.assertEqual(states.rule_reads,1,'no separate rule state lookup for aggregate live readiness')
        states.rule_reads=0
        scoped={}
        bindings=self.ns['native_brain_trace_bindings'](self.hass,self.registry,self.user,self.anchor,rule_states=scoped)
        self.assertEqual(states.rule_reads,1)
        self.assertEqual(len(self.ns['native_active_paths'](self.hass,self.registry,self.user,self.anchor,bindings,
                         self.fixture.now,rule_states=scoped)),1)
        self.assertEqual(states.rule_reads,1,'live projection uses exact synchronous binding state')

    async def test_selected_live_path_only_carries_exact_identity_from_captured_proof_state(self):
        fixture=self.fixture;self.states[self.rule].attributes['last_triggered']=fixture.when
        identity={'anchor':self.anchor,'entity':fixture.timer,'registry_id':'a'*32,
                  'owner_registry_id':'b'*32,'area_id':'zone-area','label_id':'zone'}
        self.timer_identity_result=identity
        selected=await self.query()
        self.assertEqual(selected['result']['active_paths'][0]['timer_identity'],identity)
        self.assertNotIn('timer_identity',selected['result']['runs'][0])
        key,captured=self.timer_identity_invocations[-1]
        self.assertEqual(key,self.anchor);self.assertEqual(set(captured),{fixture.timer})
        self.assertIs(captured[fixture.timer],self.states[fixture.timer])
        count=len(self.timer_identity_invocations)
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        aggregate=await self.overview()
        self.assertEqual(len(aggregate['result']['zones'][0]['paths']),1)
        self.assertNotIn('timer_identity',aggregate['result']['zones'][0]['paths'][0])
        self.assertEqual(len(self.timer_identity_invocations),count,'aggregate never performs sidecar validation')
        self.timer_identity_result=None
        selected=await self.query();self.assertEqual(len(selected['result']['active_paths']),1)
        self.assertNotIn('timer_identity',selected['result']['active_paths'][0])
        self.timer_identity_result='malformed'
        selected=await self.query();self.assertEqual(len(selected['result']['active_paths']),1)
        self.assertNotIn('timer_identity',selected['result']['active_paths'][0])
        count=len(self.timer_identity_invocations)
        self.states[fixture.timer].state='idle'
        selected=await self.query();self.assertEqual(selected['result']['active_paths'],[])
        self.assertEqual(len(self.timer_identity_invocations),count,'no identity from idle or historical evidence')

    async def test_live_timer_capture_adds_no_state_get(self):
        class CountedStates(dict):
            def get(self,entity,*args):
                self.reads.append(entity);return super().get(entity,*args)
        states=CountedStates(self.states);states.reads=[];self.hass.states=states
        rules={};bindings=self.ns['native_brain_trace_bindings'](self.hass,self.registry,self.user,self.anchor,rule_states=rules)
        def project(**kwargs):
            return self.ns['native_active_paths'](self.hass,self.registry,self.user,self.anchor,bindings,
                    self.fixture.now,rule_states=rules,**kwargs)
        states.reads=[];plain=project();before=list(states.reads)
        states.reads=[];captured={};self.assertEqual(project(timer_witnesses=captured),plain)
        self.assertEqual(states.reads,before,'capturing timer proof does not read state twice')
        self.assertIs(captured[self.fixture.timer],states[self.fixture.timer])
        # Ambiguous current pair is not an identity claim.
        self.runs['c'*32]=N(context=N(id='run-context'),run_id='c'*32,as_extended_dict=lambda:self.fixture.trace)
        captured={};self.assertEqual(project(timer_witnesses=captured),[])
        self.assertEqual(captured,{})

    async def test_ambiguous_context_and_budget_fail_closed(self):
        self.runs['c'*32]=N(context=N(id='run-context'),run_id='c'*32,as_extended_dict=lambda:self.fixture.trace)
        self.assertEqual((await self.query())['result']['active_paths'],[])
        self.runs.pop('c'*32)
        for i in range(24):self.runs[str(i)]=N(context=N(id=f'decoy-{i}'))
        self.assertEqual(len(list(self.ns['bounded_native_trace_runs'](self.hass,self.fixture.binding))),24)
        self.assertEqual((await self.query())['result']['active_paths'],[])

    async def test_duplicate_same_output_context_in_other_native_rule_is_not_attributed(self):
        other='automation.foreign_rule';uid='another-native-rule'
        self.rows[other]=N(**{**vars(self.rows[self.rule]),'entity_id':other,'unique_id':uid})
        self.states[other]=N(entity_id=other,state='on',last_changed=self.fixture.enabled_since,attributes={'id':uid,'last_triggered':self.fixture.now-timedelta(hours=2)})
        other_raw=copy.deepcopy(self.fixture.trace);other_raw['item_id']=uid;other_raw['run_id']='d'*32
        self.add_runtime(other,other_raw['config'])
        other_candidate=N(context=N(id='run-context'),run_id='d'*32,as_extended_dict=lambda:other_raw)
        self.hass.data['trace']['automation.'+uid]=N(runs=OrderedDict([('d'*32,other_candidate)]))
        self.assertEqual((await self.query())['result']['active_paths'],[])
        # A stale input edge may still have coarse evidence for this same
        # pair. It must not unblock another rule's attribution of that pair.
        self.runtimes[other].raw_config=copy.deepcopy(other_raw['config'])
        self.runtimes[other].raw_config['triggers'][0]['entity_id']='binary_sensor.changed'
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        self.assertEqual((await self.query())['result']['active_paths'],[])
        self.assertEqual((await self.overview())['result']['zones'][0]['paths'],[])

    async def test_denied_foreign_revoked_and_missing_trace_are_not_active(self):
        self.no_control.add(self.fixture.light)
        self.assertEqual((await self.query())['result']['active_paths'],[])
        self.no_control.clear();self.no_read.add(self.anchor)
        self.assertFalse((await self.query())['success']);self.no_read.clear()
        self.assertFalse((await self.query('binary_sensor.foreign'))['success'])
        self.revoked=True;self.assertFalse((await self.query())['success'])
        self.revoked=False;self.user.is_admin=True;self.hass.data.clear()
        self.assertFalse((await self.query())['success'])

    async def overview(self, anchors=None):
        result={}
        conn=N(send_result=lambda _id,payload:result.update(success=True,result=payload),
               send_error=lambda _id,code,_message:result.update(success=False,code=code))
        await self.ns['brain_overview_active_paths'](self.hass,conn,{'id':1,'anchors':anchors or [self.anchor]})
        return result

    async def test_overview_gate_scope_and_current_witness_only(self):
        self.assertFalse((await self.overview())['success']);self.assertEqual(self.restore_count,0)
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        other='binary_sensor.unverified'
        self.roster.append(other)
        self.assertFalse((await self.overview())['success'])
        self.assertFalse((await self.overview([self.anchor,self.anchor]))['success'])
        count=self.restore_count
        result=await self.overview([self.anchor,other])
        self.assertTrue(result['success']);self.assertEqual(self.restore_count,count+1)
        self.assertEqual(self.trace_reads,[])
        current,unknown=result['result']['zones']
        self.assertEqual(current['status'],'observed')
        path,=current['paths']
        self.assertEqual(path['output'],self.fixture.light)
        self.assertNotIn('rule',path);self.assertNotIn('input',path)
        self.assertEqual(unknown,{'anchor':other,'status':'unverified','paths':[]})
        self.no_control.add(self.fixture.light)
        observed=await self.overview([self.anchor,other])
        self.assertEqual(observed['result']['zones'][0]['paths'],[])
        self.no_read.add(self.anchor)
        self.assertFalse((await self.overview([self.anchor,other]))['success'])
        self.no_read.clear();self.revoked=True
        self.assertFalse((await self.overview([self.anchor,other]))['success'])

    async def test_overview_two_distinct_native_scopes_share_one_restore(self):
        fixture=self.fixture
        alias={entity:entity+'_alt' for entity in (self.anchor,self.rule,fixture.motion,fixture.timer,fixture.light)}
        alias.update({fixture.binding.native_rule_id:'unique-alt','run-context':'run-alt','a'*32:'b'*32})
        def rewrite(value):
            if isinstance(value,str):return alias.get(value,value)
            if isinstance(value,dict):return {key:rewrite(item) for key,item in value.items()}
            if isinstance(value,list):return [rewrite(item) for item in value]
            return value
        second_trace=rewrite(fixture.trace)
        for entity in (self.anchor,self.rule,fixture.motion,fixture.timer,fixture.light):
            key=alias[entity]
            self.rows[key]=N(**{**vars(self.rows[entity]),'entity_id':key,'area_id':'alt-area',
                'unique_id':alias.get(self.rows[entity].unique_id,self.rows[entity].unique_id),
                'labels':{'habitus_zone','other'} if entity==self.anchor else {'other'}})
            attrs=rewrite(vars(self.states[entity]))
            if getattr(self.states[entity],'context',None):attrs['context']=N(id='run-alt')
            self.states[key]=N(**attrs)
        self.ns['ar']=N(async_get=lambda _:N(async_get_area=lambda area:N(labels={'zone'} if area=='zone-area' else {'other'})))
        self.ns['lr']=N(async_get=lambda _:N(async_get_label=lambda key:key in ('zone','other')))
        self.add_runtime(alias[self.rule],second_trace['config'])
        self.hass.data['trace']['automation.unique-alt']=N(runs=OrderedDict([('b'*32,N(context=N(id='run-alt'),
            run_id='b'*32,as_extended_dict=lambda:second_trace))]))
        self.roster.append(alias[self.anchor])
        self.ns['OVERVIEW_ACTIVE_PATHS_READY']=True
        result=await self.overview(self.roster)
        self.assertTrue(result['success'],result)
        self.assertEqual(self.restore_count,1);self.assertEqual(self.trace_reads,[])
        rows=result['result']['zones']
        self.assertEqual([row['paths'][0]['output'] for row in rows],[fixture.light,alias[fixture.light]])
        self.rows[alias[fixture.light]].labels=set()
        rows=(await self.overview(self.roster))['result']['zones']
        self.assertEqual(len(rows[0]['paths']),1);self.assertEqual(rows[1]['paths'],[])

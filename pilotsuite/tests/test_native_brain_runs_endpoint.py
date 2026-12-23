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
        self.states[self.rule]=N(entity_id=self.rule,state='on',attributes={'id':fixture.binding.native_rule_id,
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
        source=N(_principal=principal,_active=lambda:True)
        packages={name:mod(name,__path__=[]) for name in ('homeassistant','homeassistant.components','homeassistant.components.trace',
            'homeassistant.util','custom_components',ROOT_PACKAGE)}
        dt=mod('homeassistant.util.dt',utcnow=lambda:fixture.now,parse_datetime=lambda _value:None)
        modules={**packages,'homeassistant.components.trace.const':mod('homeassistant.components.trace.const',DATA_TRACE='trace'),
            'homeassistant.components.trace.util':mod('homeassistant.components.trace.util',async_restore_traces=restore,async_get_trace=trace),
            'homeassistant.util.dt':dt,ROOT_PACKAGE+'.brain_provenance':mod(ROOT_PACKAGE+'.brain_provenance',**{k:v for k,v in PROOF.items() if not k.startswith('__')}),
            ROOT_PACKAGE+'.parameters':mod(ROOT_PACKAGE+'.parameters',native_component=lambda _hass,domain:
                N(get_entity=lambda entity:N(raw_config=fixture.config) if entity in self.rows and self.rows[entity].domain=='automation' else None) if domain=='automation' else None)}
        self.module_patch=patch.dict(sys.modules,modules);self.module_patch.start();self.addCleanup(self.module_patch.stop)
        tree=ast.parse(NATIVE.read_text());names={'bounded_native_trace_runs','recent_native_trace_candidates','native_brain_trace_bindings','native_active_paths','brain_runs','native_overview_active_paths','brain_overview_active_paths'}
        nodes=[]
        for node in ast.walk(tree):
            if isinstance(node,(ast.AsyncFunctionDef,ast.FunctionDef)) and node.name in names:
                node=copy.deepcopy(node);node.decorator_list=[];nodes.append(node)
        self.assertEqual(len(nodes),7)
        area=N(labels={'zone'});ns={'__package__':ROOT_PACKAGE,'hass':self.hass,'source':source,
            'er':N(async_get=lambda _:self.registry),'ar':N(async_get=lambda _:N(async_get_area=lambda _:area)),
            'lr':N(async_get=lambda _:N(async_get_label=lambda key:key=='zone')),'dr':N(async_get=lambda _:N(async_get=lambda _:None)),
            'POLICY_READ':'read','POLICY_CONTROL':'control'}
        self.roster=[self.anchor]
        ns['workspace_listing']=lambda _hass,_registry,user,_anchor: {'zones':[{'anchor':key} for key in self.roster if user.permissions.check_entity(key,'read')]}
        ns['OVERVIEW_ACTIVE_PATHS_READY']=False
        exec(compile(ast.Module(body=nodes,type_ignores=[]),str(NATIVE),'exec'),ns);self.ns=ns

    async def query(self, anchor=None):
        result={}
        conn=N(send_result=lambda _id,payload:result.update(success=True,result=payload),
               send_error=lambda _id,code,_message:result.update(success=False,code=code))
        await self.ns['brain_runs'](self.hass,conn,{'id':1,'anchor':anchor or self.anchor})
        return result

    async def test_old_trace_can_still_prove_current_timer_output_context(self):
        observed=await self.query()
        self.assertTrue(observed['success']);self.assertEqual(observed['result']['runs'],[])
        proof,=observed['result']['active_paths']
        self.assertEqual((proof['timer'],proof['light'],proof['rule']),(self.fixture.timer,self.fixture.light,self.rule))
        self.assertEqual(self.restore_count,1);self.assertEqual(self.trace_reads,[])
        # Actual manual state/context drift must withdraw current evidence.
        self.states[self.fixture.light].context=N(id='manual')
        self.assertEqual((await self.query())['result']['active_paths'],[])

    async def test_shared_iterator_also_reads_one_recent_native_receipt(self):
        self.states[self.rule].attributes['last_triggered']=self.fixture.when
        observed=await self.query()
        self.assertTrue(observed['success']);self.assertEqual(len(observed['result']['active_paths']),1)
        self.assertEqual(len(observed['result']['runs']),1)
        self.assertEqual(self.trace_reads,[('automation.'+self.fixture.binding.native_rule_id,'a'*32)])
        self.assertEqual(self.restore_count,1)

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
        self.states[other]=N(entity_id=other,state='on',attributes={'id':uid,'last_triggered':self.fixture.now-timedelta(hours=2)})
        other_raw=copy.deepcopy(self.fixture.trace);other_raw['item_id']=uid;other_raw['run_id']='d'*32
        other_candidate=N(context=N(id='run-context'),run_id='d'*32,as_extended_dict=lambda:other_raw)
        self.hass.data['trace']['automation.'+uid]=N(runs=OrderedDict([('d'*32,other_candidate)]))
        self.assertEqual((await self.query())['result']['active_paths'],[])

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
        sys.modules[ROOT_PACKAGE+'.parameters'].native_component=lambda _hass,domain: N(get_entity=lambda entity:
            N(raw_config=fixture.config if entity==self.rule else second_trace['config'])) if domain=='automation' else None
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

from pathlib import Path
from runpy import run_path
import unittest
from datetime import datetime, timezone
from types import MappingProxyType, SimpleNamespace as N, ModuleType
from unittest.mock import patch
import ast,asyncio,sys

topology=run_path(str(Path(__file__).resolve().parents[2] /
                      'custom_components/pilotsuite_single_action/brain_topology.py'))
project=topology['configured_topology']


class NativeTopology(unittest.TestCase):
    def test_literal_temporal_and_nested_targets_but_not_dynamic_or_private(self):
        config={'triggers':[{'trigger':'state','entity_id':['sensor.visible','sensor.private']},
                            {'trigger':'time','at':'01:23:45'},
                            {'trigger':'event','event_type':'private_event'},
                            {'trigger':'numeric_state','entity_id':'{{ not_a_target }}'}],
                'actions':[{'choose':[{'conditions':[],'sequence':[{'action':'light.turn_on',
                    'target':{'entity_id':['light.in_zone','light.other_zone']},'data':{'secret':'never'}}]}],
                    'default':[{'action':'switch.turn_on','target':{'area_id':'entire_house'}}]},
                    {'action':'{{ template }}','target':{'entity_id':'light.fake'}},
                    {'service':'scene.turn_on','target':{'entity_id':'scene.recipe'}}]}
        data=project(config,lambda entity:entity!='sensor.private')
        self.assertEqual(data,{'sources':[{'kind':'event'},{'kind':'state','entity':'sensor.visible'},{'kind':'time'}],
            'targets':['light.in_zone','light.other_zone','scene.recipe'],'incomplete':True,
            'steps':[{'path':'action/0/choose/0/sequence/0','targets':['light.in_zone','light.other_zone']},
                     {'path':'action/0/default/0','targets':[]},{'path':'action/1','targets':[]},
                     {'path':'action/2','targets':['scene.recipe']}]})
        self.assertNotIn('private_event',str(data))
        self.assertNotIn('01:23:45',str(data))

    def test_bounded_and_no_hidden_nested_expansion(self):
        self.assertIsNone(project({'trigger':[],'action':[{}]*513},lambda _:True))
        self.assertEqual(project({'trigger':[],'action':[{'action':'light.turn_on','data':{
            'entity_id':'light.not_a_declared_target'}}]},lambda _:True),
            {'sources':[],'targets':[],'incomplete':True,'steps':[{'path':'action/0','targets':[]}]})

    def test_conditions_project_only_whitelisted_configuration_in_scope(self):
        projected=project({'triggers':[],'conditions':[{'condition':'and','conditions':[
            {'condition':'numeric_state','entity_id':'sensor.lux','below':'input_number.threshold','above':2},
            {'condition':'state','entity_id':['sensor.visible','sensor.private'],'state':'off'},
            {'condition':'time','after':'07:21:38','alias':'confidential_alias'}]}],
            'actions':[{'choose':[{'conditions':[{'condition':'template','value_template':'secret'},
                {'condition':'state','entity_id':'binary_sensor.motion','state':'on'},
                {'condition':'state','entity_id':'sensor.person','state':'custom-secret'}],
                'sequence':[]}]}]},lambda entity:entity!='sensor.private')
        self.assertEqual(projected['conditions'],[
            {'scope':'global','items':[{'kind':'and','children':[
                {'kind':'numeric_state','entities':['sensor.lux'],'above':2,'below':'input_number.threshold'},
                {'kind':'state'},{'kind':'time'}]}]},
            {'scope':'action/0/choose/0','items':[{'kind':'template'},
                 {'kind':'state','entities':['binary_sensor.motion'],'state':'on'},
                 {'kind':'state','entities':['sensor.person']}]}])
        self.assertTrue(projected['conditions_incomplete'])
        for private in ('private','confidential_alias','07:21:38','secret'):
            self.assertNotIn(private,str(projected))

    def test_partial_duration_or_match_is_not_presented_as_complete(self):
        projected=project({'triggers':[],'conditions':[{'condition':'state','entity_id':'binary_sensor.motion',
            'state':'on','for':{'minutes':5},'match':'any'}],'actions':[]},lambda entity:True)
        self.assertTrue(projected['conditions_incomplete'])
        self.assertEqual(projected['conditions'][0]['items'],
                         [{'kind':'state','entities':['binary_sensor.motion'],'state':'on'}])

    def test_disabled_and_attribute_conditions_are_not_rendered_as_normal_matches(self):
        projected=project({'trigger':[],'condition':[{'condition':'numeric_state','enabled':False,
            'entity_id':'sensor.disabled','below':41}, {'condition':'state','entity_id':'sensor.entity',
            'attribute':'secret_attribute','state':'on'}],'action':[]},lambda _:True)
        self.assertEqual(projected['conditions'][0]['items'],
            [{'kind':'disabled'},{'kind':'state','entities':['sensor.entity']}])
        self.assertTrue(projected['conditions_incomplete'])
        self.assertNotIn('secret_attribute',str(projected))

    def test_scoped_timer_start_only(self):
        data=project({'triggers':[],'actions':[
            {'action':'timer.start','target':{'entity_id':['timer.ours','timer.foreign','timer.private']}},
            {'action':'timer.cancel','target':{'entity_id':'timer.cancel_only'}},
            {'action':'timer.start','target':{'entity_id':'{{ not_a_literal }}'}}]},
            lambda entity:entity!='timer.private',lambda entity:entity!='timer.foreign')
        self.assertEqual(data['timer_targets'],['timer.ours'])
        self.assertEqual(data['steps'][0]['targets'],['timer.ours'])
        self.assertNotIn('timer.cancel_only',str(data))

    def test_cross_zone_requires_one_readable_owner_and_two_exact_labels(self):
        resolve=topology['verified_target_zone']
        known={'work','hall','bath'}
        owners={'work':['binary_sensor.work'],'hall':['binary_sensor.hall'],'bath':[None]}
        self.assertEqual(resolve({'hall','hue'},{'hall'},known,owners),'binary_sensor.hall')
        self.assertIsNone(resolve({'hall'},{'work'},known,owners))
        self.assertIsNone(resolve({'hall','bath'},{'hall'},known,owners))
        self.assertIsNone(resolve({'bath'},{'bath'},known,owners))
        self.assertIsNone(resolve({'hall'},{'hall'},known,dict(owners,hall=['binary_sensor.hall',None])))
        self.assertIsNone(resolve({'hall'},{'unmapped'},known,owners))


class RuleOperation(unittest.TestCase):
    def setUp(self):
        self.normalize=topology['project_rule_operation']

    def test_exact_counts_are_reported_without_execution_claims(self):
        samples=(
            ('on',{'mode':'single','current':0},{'mode':'single','reported_runs':0}),
            ('off',{'mode':'single','current':1},{'mode':'single','reported_runs':1}),
            ('on',{'mode':'restart','current':2},{'mode':'restart','reported_runs':2}),
            ('off',{'mode':'restart','current':1},{'mode':'restart','reported_runs':1}),
            ('on',{'mode':'parallel','current':3,'max':5},{'mode':'parallel','reported_runs':3,'configured_max':5}),
            ('off',{'mode':'queued','current':3,'max':3},{'mode':'queued','reported_runs':3,'configured_max':3}),
            ('on',{'mode':'queued','current':0,'max':1},{'mode':'queued','reported_runs':0,'configured_max':1}),
        )
        for state,attrs,expected in samples:
            with self.subTest(state=state,attrs=attrs):
                self.assertEqual(self.normalize(state,attrs),expected)
        sample={'mode':'queued','current':2,'max':10,'restored':False,'assumed_state':False,
                'last_triggered':'private','id':'private-id','friendly_name':'private-name'}
        original=dict(sample)
        self.assertEqual(self.normalize('on',sample),{'mode':'queued','reported_runs':2,'configured_max':10})
        self.assertEqual(sample,original)

    def test_unknown_stale_or_non_stock_forms_are_not_zero(self):
        normal={'mode':'single','current':0}
        for state in ('unknown','unavailable','ON','',None,False,1):
            with self.subTest(state=state):self.assertIsNone(self.normalize(state,normal))
        for attrs in (None,[],(),{},dict(mode='queued'),dict(current=0),dict(mode='other',current=0)):
            with self.subTest(attrs=attrs):self.assertIsNone(self.normalize('on',attrs))
        for key in ('restored','assumed_state'):
            for value in (True,None,0,1,'false',[]):
                with self.subTest(key=key,value=value):
                    self.assertIsNone(self.normalize('on',{**normal,key:value}))
        for invalid in (False,True,'0','1',0.0,1.5,-1,None,2**53):
            with self.subTest(current=invalid):
                self.assertIsNone(self.normalize('on',{'mode':'restart','current':invalid}))
        self.assertIsNone(self.normalize('on',{'mode':'single','current':2}))
        for mode in ('single','restart'):
            for maximum in (None,1,7):
                self.assertIsNone(self.normalize('on',{'mode':mode,'current':0,'max':maximum}))

    def test_capacity_is_exact_and_safe_for_json_number_transport(self):
        for mode in ('queued','parallel'):
            for maximum in (False,True,'5',5.0,None,0,-1,2**53):
                self.assertIsNone(self.normalize('on',{'mode':mode,'current':0,'max':maximum}))
            self.assertIsNone(self.normalize('on',{'mode':mode,'current':0}))
            self.assertIsNone(self.normalize('off',{'mode':mode,'current':6,'max':5}))
            self.assertEqual(self.normalize('on',{'mode':mode,'current':2**53-1,'max':2**53-1}),
                             {'mode':mode,'reported_runs':2**53-1,'configured_max':2**53-1})


class LoadedRuleOperation(unittest.TestCase):
    def setUp(self):
        class Automation:pass
        class Script:pass
        self.automation=Automation;self.script=Script
        self.hass=N()
        self.entry=N(entity_id='automation.fixture',domain='automation',platform='automation',hidden_by=None,
            disabled=False,unique_id='fixture-id',id='registry-id',area_id='zone',device_id=None,labels={'tag'})
        self.state=N(entity_id=self.entry.entity_id,state='off',last_updated=datetime(2026,12,24,tzinfo=timezone.utc),
            attributes=MappingProxyType({'id':'fixture-id','mode':'queued','current':3,'max':5,'private':'never'}))
        self.runtime=Automation();self.runtime.hass=self.hass;self.runtime.registry_entry=self.entry
        self.runtime.entity_id=self.entry.entity_id;self.runtime.unique_id=self.entry.unique_id;self.runtime.is_on=False
        self.runtime.action_script=Script();self.runtime.raw_config={'trigger':[],'action':[]};self.runtime.referenced_blueprint=None
        self.runtime.action_script.script_mode='queued';self.runtime.action_script.runs=3
        self.runtime.action_script.supports_max=True;self.runtime.action_script.max_runs=5
        self.project=topology['loaded_rule_operation']

    def read(self,**kwargs):
        return self.project(self.runtime,self.entry,self.state,**({'hass':self.hass,'automation_type':self.automation,
            'script_type':self.script,'editor_id':self.entry.unique_id}|kwargs))

    def test_exact_mappingproxy_queued_off_nonzero_and_restart(self):
        self.assertEqual(self.read(),{'mode':'queued','reported_runs':3,'configured_max':5,
            'state_updated_at':'2026-12-24T00:00:00+00:00'})
        self.assertNotIn('private',str(self.read()))
        self.state.attributes=MappingProxyType({'id':'fixture-id','mode':'restart','current':2})
        script=self.runtime.action_script;script.script_mode='restart';script.runs=2;script.supports_max=False
        self.assertEqual(self.read(),{'mode':'restart','reported_runs':2,'state_updated_at':'2026-12-24T00:00:00+00:00'})
        for mode in ('single','parallel'):
            script.script_mode=mode;script.runs=1;script.supports_max=(mode=='parallel')
            self.state.attributes=MappingProxyType(dict(id='fixture-id',mode=mode,current=1,**({'max':5} if mode=='parallel' else {})))
            self.assertEqual(self.read()['reported_runs'],1)
            self.assertEqual('configured_max' in self.read(),mode=='parallel')

    def test_fail_closed_runtime_mismatch_bad_identity_and_counts(self):
        script=self.runtime.action_script
        for field,bad in (('script_mode','restart'),('runs',2),('runs',True),('supports_max',False),
                          ('supports_max',1),('max_runs',True),('max_runs',4)):
            old=getattr(script,field);setattr(script,field,bad)
            self.assertIsNone(self.read(),field);setattr(script,field,old)
        self.runtime.action_script=N(script_mode='queued',runs=3,supports_max=True,max_runs=5)
        self.assertIsNone(self.read());self.runtime.action_script=script
        for name,value in [('registry_entry',object()),('unique_id','other'),('is_on',True),('hass',object()),('entity_id','automation.other')]:
            prior=getattr(self.runtime,name);setattr(self.runtime,name,value)
            self.assertIsNone(self.read(),name);setattr(self.runtime,name,prior)
        for key,bad in [('hidden_by','user'),('disabled',True),('platform','other'),('domain','sensor')]:
            prior=getattr(self.entry,key);setattr(self.entry,key,bad)
            self.assertIsNone(self.read(),key);setattr(self.entry,key,prior)
        for value in (None,'other','',True):
            self.assertIsNone(self.read(editor_id=value))
        self.assertIsNone(self.read(automation_type=N));self.assertIsNone(self.read(script_type=N))

    def test_native_timeclip_uses_original_stock_float_not_rounded_datetime(self):
        raw=1798126054.6919997
        self.state.last_updated_timestamp=raw
        self.state.last_updated=datetime.fromtimestamp(raw,timezone.utc)
        self.assertEqual(self.state.last_updated.isoformat(),'2026-12-24T15:27:34.692000+00:00')
        self.assertEqual(self.read()['native_state_updated_ms'],1798126054691)
        self.assertNotEqual(int(self.state.last_updated.timestamp()*1000),self.read()['native_state_updated_ms'])
        # Raw milliseconds are optional and independently validated. Inexact
        # or unsupported input never supplies a Native witness; App's exact
        # existing UTC timestamp remains available.
        for malformed in (True,False,None,'1798126054.6919997',float('nan'),float('inf'),float('-inf'),0,-1,10**1000,8640000000001,1798126054.6909997):
            self.state.last_updated_timestamp=malformed
            result=self.read();self.assertIsNotNone(result,repr(malformed));self.assertNotIn('native_state_updated_ms',result)
            self.assertEqual(result['state_updated_at'],self.state.last_updated.isoformat())
        self.state.last_updated_timestamp=raw
        self.state.last_updated=datetime(2026,12,24,tzinfo=timezone.utc)
        self.assertNotIn('native_state_updated_ms',self.read())
        self.state.last_updated_timestamp=1798156800
        self.state.last_updated=datetime.fromtimestamp(self.state.last_updated_timestamp,timezone.utc)
        self.assertEqual(self.read()['native_state_updated_ms'],1798156800000)

    def test_bad_state_and_timestamp_and_no_state_read(self):
        original=self.state.attributes
        for key,bad in [('id','other'),('mode','single'),('current',False),('max',3.0),
                        ('restored',True),('restored',None),('assumed_state',0)]:
            self.state.attributes=MappingProxyType({**original,key:bad});self.assertIsNone(self.read(),key)
        self.state.attributes=original
        self.state.state='unavailable';self.assertIsNone(self.read());self.state.state='off'
        self.state.last_updated=datetime(2026,12,24);self.assertIsNone(self.read())
        self.state.last_updated=datetime(2026,12,24,tzinfo=timezone.utc)
        class NoReads:
            @property
            def states(self):raise AssertionError('no additional State lookup')
        self.hass=NoReads();self.runtime.hass=self.hass
        self.assertEqual(self.read()['reported_runs'],3)

    def test_real_handler_sidecar_preserves_rule_shape_and_cached_reads(self):
        source=Path(__file__).resolve().parents[2]/'custom_components'/'pilotsuite_single_action'/'native.py'
        tree=ast.parse(source.read_text())
        register=next(node for node in tree.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='register')
        fn=next(node for node in register.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='brain_topology')
        fn.decorator_list=[]
        area=N(id='zone',labels={'tag'})
        anchor=N(entity_id='binary_sensor.anchor',id='anchor-reg',area_id=area.id,domain='binary_sensor',
            labels={'habitus_zone','tag'},disabled=False,hidden_by=None)
        presence=N(entity_id=anchor.entity_id,state='on',attributes={'device_class':'presence'})
        self.state.name='Fixture rule'
        self.state.last_updated_timestamp=self.state.last_updated.timestamp()
        rows={anchor.entity_id:anchor,self.entry.entity_id:self.entry};states={anchor.entity_id:presence,self.entry.entity_id:self.state}
        reads=[];outputs=[];op_calls=[];control=True
        def read(id):reads.append(id);return states.get(id)
        def control_read(id,policy):return control or policy!='control'
        self.hass.states=N(get=read);self.hass.config=N(time_zone='UTC')
        reg=N(entities=rows,async_get=rows.get)
        areas=N(async_get_area=lambda id:area if id==area.id else None,async_list_areas=lambda:[area])
        user=N(permissions=N(check_entity=control_read))
        async def principal(_):return user
        conn=N(refresh_token_id='fixture',send_result=lambda _,value:outputs.append(value),
            send_error=lambda *args:outputs.append({'error':args}))
        pkg=ModuleType('ps_rule_operation_handler_fixture');pkg.__path__=[]
        def module(name,**attrs):
            m=ModuleType(name);m.__dict__.update(attrs);return m
        enabled=True
        def operation(*args,**kwargs):
            op_calls.append(kwargs.get('editor_id'))
            return self.project(*args,**kwargs) if enabled else None
        mod_topology=module(pkg.__name__+'.brain_topology',**{k:v for k,v in topology.items() if not k.startswith('__') and k!='loaded_rule_operation'},loaded_rule_operation=operation)
        modules={pkg.__name__:pkg,pkg.__name__+'.brain_topology':mod_topology,
            pkg.__name__+'.parameters':module(pkg.__name__+'.parameters',native_component=lambda *a:N(get_entity=lambda id:self.runtime)),
            'homeassistant.components.automation.entity':module('homeassistant.components.automation.entity',AutomationEntity=self.automation),
            'homeassistant.helpers.script':module('homeassistant.helpers.script',Script=self.script)}
        ns={'__package__':pkg.__name__,'hass':self.hass,'CORE_VERSION':'2026.12.3','HISTORICAL_PIN_READY':True,
            'self_admin':principal,'pin_watch_current':lambda *a:object(),'historical_pin_basis':lambda *a:None,
            'er':N(async_get=lambda _:reg),'ar':N(async_get=lambda _:areas),'lr':N(async_get=lambda _:N(async_get_label=lambda _:True)),
            'dr':N(async_get=lambda _:N()),'datetime':datetime,'timezone':timezone,'POLICY_READ':'read','POLICY_CONTROL':'control'}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),str(source),'exec'),ns)
        async def ask(**extra):await ns['brain_topology'](self.hass,conn,{'id':1,'anchor':anchor.entity_id,**extra})
        with patch.dict(sys.modules,modules):
            enabled=False;asyncio.run(ask());baseline=outputs[-1];baseline_reads=reads[:]
            enabled=True;reads.clear();asyncio.run(ask());actual=outputs[-1]
            self.assertEqual(reads,baseline_reads,'sidecar must not add State.get')
            self.assertEqual(actual['rules'],baseline['rules'])
            self.assertEqual(actual['feedback_review'],baseline['feedback_review'])
            self.assertEqual(actual['rule_operations'],{'schema':'pilotsuite/rule-operations/1',
                'rows':{self.entry.entity_id:self.read()}})
            op_calls.clear();asyncio.run(ask(historical_pin_rule=self.entry.entity_id,historical_pin_nonce='a'*32))
            self.assertEqual(op_calls,[]);self.assertNotIn('rule_operations',outputs[-1])
            self.assertEqual(outputs[-1]['rules'],baseline['rules'],'historical structural rule shape unchanged')
            for pin_fields in ({'historical_pin_rule':''},{'historical_pin_nonce':'a'*32},{'historical_pin_nonce':''}):
                op_calls.clear();reads.clear();asyncio.run(ask(**pin_fields))
                self.assertEqual(op_calls,[],pin_fields);self.assertNotIn('rule_operations',outputs[-1])
                self.assertEqual(outputs[-1]['rules'],baseline['rules'],pin_fields)
                self.assertEqual(reads,baseline_reads,pin_fields)
            control=False;asyncio.run(ask());self.assertNotIn('rule_operations',outputs[-1])
            self.assertNotIn('editor_id',outputs[-1]['rules'][0])


class FixedDaily(unittest.TestCase):
    def projected(self,at,now,zone='Europe/Berlin',**row):
        return topology['project_fixed_daily']({'triggers':[{'trigger':'time','at':at,**row}]},
                                              datetime.fromisoformat(now),zone)
    def test_strict_next_and_midnight(self):
        for now, expected in [('2026-12-24T05:00:00+00:00','2026-12-24T07:30:00+00:00'),
                             ('2026-12-24T07:30:00+00:00','2026-12-25T07:30:00+00:00'),
                             ('2026-12-24T23:59:00+00:00','2026-12-25T07:30:00+00:00')]:
            self.assertEqual(self.projected('08:30',now)['at'],expected)
        self.assertEqual(self.projected('00:00:01','2026-12-24T23:00:00+00:00')['at'],'2026-12-24T23:00:01+00:00')
    def test_dst_unknown(self):
        self.assertIsNone(self.projected('02:30','2026-03-29T00:00:00+00:00'))
        self.assertIsNone(self.projected('02:30','2026-10-25T00:00:00+00:00'))
        self.assertIsNone(self.projected('02:30','2026-10-25T00:40:00+00:00'))
        self.assertEqual(self.projected('02:30','2026-10-25T01:40:00+00:00')['at'],'2026-10-26T01:30:00+00:00')
    def test_unknown_literal_forms(self):
        for at in ('2:30','24:00','sensor.time',['02:30'],'{{ helper }}',None):
            self.assertIsNone(self.projected(at,'2026-12-24T00:00:00+00:00'))
        for row in ({'enabled':False},{'weekday':['mon']},{'platform':'time'},{'alias':'{{ hidden }}'}):
            self.assertIsNone(self.projected('02:30','2026-12-24T00:00:00+00:00',**row))
        self.assertIsNone(self.projected('02:30','2026-12-24T00:00:00+00:00','bad'))
        p=topology['project_fixed_daily']; now=datetime(2026,12,24,tzinfo=timezone.utc)
        self.assertIsNone(p({'trigger':[{'platform':'time','at':'06:00'}]*2},now,'UTC'))
        self.assertEqual(p({'trigger':[{'platform':'time','at':'06:00','id':'clock'}]},now,'UTC')['at'],'2026-12-24T06:00:00+00:00')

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

    def test_exact_numeric_trigger_comparisons_keep_source_edges_and_clause_ordinals(self):
        def rule(triggers, readable=lambda entity: True):
            return project({'triggers':triggers,'actions':[{'action':'light.turn_on',
                'target':{'entity_id':'light.fixture'}}]},readable)
        subject='sensor.room_lux'
        lower={'trigger':'numeric_state','entity_id':subject,'below':30}
        upper={'platform':'numeric_state','entity_id':[subject],'above':300}
        bounded={'trigger':'numeric_state','entity_id':subject,'above':-2.125,'below':30,'id':'private-id','alias':'private-alias'}
        one=rule([lower]);two=rule([upper]);both=rule([lower,{'trigger':'state','entity_id':subject,'enabled':False},upper,bounded])
        self.assertEqual(one['trigger_comparisons'],[{'index':0,'entity':subject,'below':30}])
        self.assertEqual(two['trigger_comparisons'],[{'index':0,'entity':subject,'above':300}])
        self.assertEqual(both['trigger_comparisons'],[{'index':0,'entity':subject,'below':30},
            {'index':2,'entity':subject,'above':300},{'index':3,'entity':subject,'above':-2.125,'below':30}])
        stable=lambda value:{key:row for key,row in value.items() if key!='trigger_comparisons'}
        self.assertEqual(stable(one),stable(two))
        self.assertEqual(stable(one),stable(both))
        self.assertEqual(both['sources'],[{'kind':'numeric_state','entity':subject}])
        self.assertEqual(both['targets'],['light.fixture'])
        self.assertEqual(both['steps'],[{'path':'action/0','targets':['light.fixture'],'configured_operation':'turn_on'}])
        self.assertNotIn('private-id',str(both));self.assertNotIn('private-alias',str(both))
        calls=[];rule([lower],lambda entity:(calls.append(entity) or True))
        self.assertEqual(calls,[subject,'light.fixture'])

    def test_numeric_trigger_comparisons_withhold_nonliteral_or_not_admitted(self):
        subject='sensor.room_lux'
        base={'trigger':'numeric_state','entity_id':subject,'below':30}
        variants=[dict(base,enabled=False),dict(base,enabled='true'),dict(base,entity_id='sensor.private'),
            dict(base,entity_id=[subject,'sensor.private']),dict(base,entity_id=[subject,subject]),
            dict(base,entity_id='input_number.other'),dict(base,below='input_number.threshold'),
            dict(base,above='{{ secret }}'),dict(base,below=True),dict(base,below=float('nan')),
            dict(base,below=float('inf')),dict(base,below=1e13),dict(base,above=31),
            dict(base,attribute='secret'),dict(base,for_='3'),dict(base,**{'for':{'minutes':2}}),
            dict(base,value_template='{{ secret }}'),dict(base,platform='numeric_state'),
            {'trigger':'numeric_state','entity_id':subject},{'trigger':'state','entity_id':subject,'below':30}]
        for row in variants:
            with self.subTest(row=row):
                value=project({'triggers':[row],'actions':[]},lambda entity:entity!='sensor.private')
                self.assertNotIn('trigger_comparisons',value)
        value=project({'triggers':[base],'actions':[]},lambda entity:False)
        self.assertNotIn('trigger_comparisons',value)
        self.assertEqual(value['sources'],[])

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

    def test_configured_action_ordinals_remain_numeric_across_pages(self):
        def action(i):return {'action':'light.turn_on','target':{'entity_id':f'light.step_{i}'}}
        for count in (9,10,12,24):
            with self.subTest(count=count):
                report=project({'trigger':[],'action':[action(i) for i in range(count)]},lambda _:True)
                self.assertEqual(report['steps'],[{'path':f'action/{i}','targets':[f'light.step_{i}'],'configured_operation':'turn_on'} for i in range(count)])
                self.assertEqual(report['targets'],sorted(f'light.step_{i}' for i in range(count)))
                self.assertFalse(report['incomplete'])
                self.assertEqual([step['path'] for step in report['steps'][8:16]],[f'action/{i}' for i in range(8,min(count,16))])

    def test_nested_choose_and_sequence_ordinals_are_numeric_without_reordering_keywords(self):
        def action(branch,i):return {'action':'light.turn_on','target':{'entity_id':f'light.b{branch}_s{i}'}}
        branches=[{'conditions':[],'sequence':[action(branch,i) for i in range(12 if branch==2 else 1)]} for branch in range(12)]
        config={'trigger':[],'action':[{'choose':branches,'default':[action(12,0),action(12,1)]},
                 {'if':[],'then':[action(13,0)],'else':[action(14,0)]}]}
        report=project(config,lambda _:True)
        wanted=[{'path':f'action/0/choose/{branch}/sequence/{i}','targets':[f'light.b{branch}_s{i}'],'configured_operation':'turn_on'} for branch in range(12) for i in range(12 if branch==2 else 1)]
        wanted += [{'path':'action/0/default/0','targets':['light.b12_s0'],'configured_operation':'turn_on'},{'path':'action/0/default/1','targets':['light.b12_s1'],'configured_operation':'turn_on'},
                   {'path':'action/1/else/0','targets':['light.b14_s0'],'configured_operation':'turn_on'},{'path':'action/1/then/0','targets':['light.b13_s0'],'configured_operation':'turn_on'}]
        self.assertEqual(report['steps'],wanted)
        self.assertEqual(report['targets'],sorted(step['targets'][0] for step in wanted))
        self.assertFalse(report['incomplete'])
        self.assertEqual(next(i for i,step in enumerate(report['steps']) if step['path']=='action/0/choose/2/sequence/10'),12)

    def test_explicit_disabled_trigger_and_action_subtree_are_not_possible_paths(self):
        def action(entity,enabled=True):return {'action':'light.turn_on','target':{'entity_id':entity},'enabled':enabled}
        checked=[]
        data=project({'trigger':[{'trigger':'state','entity_id':'binary_sensor.disabled','enabled':False},
                                 {'trigger':'state','entity_id':'binary_sensor.enabled'}],
                      'action':[{'choose':[{'conditions':[],'sequence':[action('light.disabled',False),action('light.enabled')]}],
                                 'default':[action('light.default')]},
                                {'sequence':[action('light.disabled_child')],'enabled':False}]},
                     lambda entity:checked.append(entity) or True)
        self.assertEqual(data['sources'],[{'kind':'state','entity':'binary_sensor.enabled'}])
        self.assertEqual(data['targets'],['light.default','light.enabled'])
        self.assertEqual(data['steps'],[{'path':'action/0/choose/0/sequence/1','targets':['light.enabled'],'configured_operation':'turn_on'},
                                       {'path':'action/0/default/0','targets':['light.default'],'configured_operation':'turn_on'}])
        self.assertFalse(any('disabled' in entity for entity in checked))

    def test_configured_binary_operations_distinguish_same_target_without_data_or_control(self):
        def action(operation,entity='light.fixture',**extra):return {'action':operation,'target':{'entity_id':entity},**extra}
        calls=[]
        report=project({'triggers':[],'actions':[
            action('light.turn_on'),action('light.turn_off'),
            action('switch.turn_off','switch.fixture'),
            action('light.turn_on','light.private'),
            action('light.turn_on',data={'brightness':0,'secret':'never'}),
            action('light.turn_off',['light.fixture','light.other']),
            action('light.turn_on','switch.fixture'),
            action('light.turn_on',service='light.turn_off'),
            action('light.turn_off',enabled=False),
            action('{{ secret }}'),action('light.toggle'),
            action('light.turn_on',enabled='true'),
            {'choose':[{'conditions':[],'sequence':[action('light.turn_off')]}]}]},
            lambda entity:calls.append(entity) or entity!='light.private')
        projected={step['path']:step for step in report['steps']}
        self.assertEqual(projected['action/0'],{'path':'action/0','targets':['light.fixture'],'configured_operation':'turn_on'})
        self.assertEqual(projected['action/1'],{'path':'action/1','targets':['light.fixture'],'configured_operation':'turn_off'})
        self.assertEqual(projected['action/2']['configured_operation'],'turn_off')
        self.assertEqual(projected['action/12/choose/0/sequence/0']['configured_operation'],'turn_off')
        for path in ('action/3','action/4','action/5','action/6','action/7','action/9','action/10','action/11'):
            self.assertNotIn('configured_operation',projected[path],path)
        self.assertNotIn('action/8',projected)
        self.assertNotIn('private',str(report));self.assertNotIn('secret',str(report));self.assertNotIn('brightness',str(report))
        self.assertEqual(calls.count('light.private'),1)
        self.assertEqual(calls.count('light.fixture'),8) # Existing readable pass only; operation projection must not repeat it.

    def test_literal_targetless_delay_step_matches_existing_confirmed_run(self):
        source,condition='binary_sensor.synthetic_source','binary_sensor.synthetic_guard'
        timer,light='timer.synthetic','light.synthetic'
        rule,anchor='automation.synthetic','binary_sensor.synthetic_zone'
        config={'triggers':[{'trigger':'state','entity_id':source,'to':'on'}],
                'conditions':[{'condition':'state','entity_id':condition,'state':'on'}],
                'actions':[{'action':'timer.start','target':{'entity_id':timer}},
                           {'action':'light.turn_on','target':{'entity_id':light}},
                           {'delay':'00:00:10','alias':'private-delay-description'}]}
        reads=[];timer_reads=[]
        report=project(config,lambda entity:reads.append(entity) or True,
                       lambda entity:timer_reads.append(entity) or entity==timer)
        self.assertEqual(report['sources'],[{'kind':'state','entity':source}])
        self.assertEqual(report['conditions'],[{'scope':'global','items':[{'kind':'state','entities':[condition],'state':'on'}]}])
        self.assertEqual(report['targets'],[light,timer]);self.assertEqual(report['timer_targets'],[timer])
        self.assertEqual(report['steps'],[{'path':'action/0','targets':[timer]},
            {'path':'action/1','targets':[light],'configured_operation':'turn_on'},
            {'path':'action/2','targets':[],'configured_operation':'delay'}])
        self.assertFalse(report['incomplete']);self.assertEqual(reads,[condition,source,timer,light]);self.assertEqual(timer_reads,[timer])
        self.assertNotIn('private-delay-description',str(report));self.assertNotIn('00:00:10',str(report))
        # Same existing scoped run receipt; this is a reached historical step,
        # not a claim that the delay is current, conditions passed or a device acted.
        proof=run_path(str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/brain_provenance.py'))
        binding=proof['BrainBinding'](anchor,rule,'synthetic',frozenset({source,condition}));run_id='a'*32
        raw={'domain':'automation','item_id':'synthetic','run_id':run_id,'state':'stopped','script_execution':'finished',
             'last_step':'action/2','context':{'id':'synthetic-run','parent_id':'synthetic-trigger'},
             'trace':{'trigger/0':[{'path':'trigger/0','changed_variables':{'trigger':{'platform':'state','entity_id':source,
                'to_state':{'entity_id':source,'context':{'id':'synthetic-trigger'}}}}}],
                'action/2':[{'path':'action/2','result':{'delay':10.0,'done':True}}]}}
        receipt=proof['project_trace'](raw,binding,run_id,lambda _entity:self.fail('delay must not resolve a device'))
        self.assertEqual(receipt,{'status':'confirmed_run','input':source,'rule':rule,'action_path':'action/2',
            'action_dispatch':'unconfirmed','effect':'unconfirmed'})
        self.assertEqual([step for step in report['steps'] if step['path']==receipt['action_path']], [{'path':'action/2','targets':[],'configured_operation':'delay'}])

    def test_literal_delay_steps_use_existing_paths_without_new_targets(self):
        def delay(value,**extra):return {'delay':value,**extra}
        rule={'triggers':[],'actions':[
            delay(0),delay(1.5),delay('3.25'),delay('1:02:03.5'),delay({'hours':0,'minutes':2,'seconds':'1.5','milliseconds':10}),
            {'choose':[{'conditions':[{'condition':'state','entity_id':'binary_sensor.guard','state':'on'}],
                'sequence':[delay(1,enabled=False),delay('00:00:02',alias='private',continue_on_error=True,note='private-note'),
                {'action':'light.turn_off','target':{'entity_id':'light.fixture'}}]}],
             'default':[delay({'seconds':1})]},
            {'if':[],'then':[delay('0:02')],'else':[delay('0:03')]},
            {'repeat':{'count':2,'sequence':[delay(1)]}}]}
        reads=[];report=project(rule,lambda entity:reads.append(entity) or True)
        expected=['action/0','action/1','action/2','action/3','action/4', 'action/5/choose/0/sequence/1',
                  'action/5/choose/0/sequence/2','action/5/default/0','action/6/else/0','action/6/then/0','action/7/repeat/sequence/0']
        self.assertEqual([row['path'] for row in report['steps']],expected)
        self.assertEqual(report['targets'],['light.fixture']);self.assertEqual(reads,['binary_sensor.guard','light.fixture'])
        self.assertEqual(report['conditions'][0]['scope'],'action/5/choose/0')
        for row in report['steps']:
            if row['path']=='action/5/choose/0/sequence/2':
                self.assertEqual(row,{'path':row['path'],'targets':['light.fixture'],'configured_operation':'turn_off'})
            else:self.assertEqual(row,{'path':row['path'],'targets':[],'configured_operation':'delay'})
        self.assertFalse(report['incomplete']);self.assertNotIn('private',str(report))

    def test_unresolved_delay_is_not_a_literal_path_or_an_access_request(self):
        variants=[{'delay':'{{ private_template }}'}, {'delay':{'seconds':'{{ private_template }}'}},
                  {'delay':{}},{'delay':{'private_unit':2}},{'delay':True},{'delay':-1},{'delay':float('inf')},
                  {'delay':float('nan')},{'delay':'-00:00:01'},{'delay':'00:99:10'},{'delay':{'seconds':True}},
                  {'delay':{'seconds':-5}},{'delay':1,'enabled':'{{ private_enabled }}'},
                  {'delay':1,'continue_on_error':'private'},{'delay':1,'target':{'entity_id':'light.private'}},
                  {'delay':1,'alias':object()},{'delay':'x'*65}]
        for item in variants:
            with self.subTest(item=item):
                result=project({'triggers':[],'actions':[item]},lambda entity:self.fail('no delay entity reads'))
                self.assertEqual(result,{'sources':[],'targets':[],'steps':[],'incomplete':True})
        result=project({'triggers':[],'actions':[{'delay':'{{ private }}','enabled':False}]},lambda entity:self.fail('disabled delay read'))
        self.assertEqual(result,{'sources':[],'targets':[],'steps':[],'incomplete':False})

    def test_delay_paths_share_existing_sixty_four_step_budget_without_evicting_targets(self):
        action=lambda i:{'action':'light.turn_on','target':{'entity_id':f'light.fixture_{i}'}}
        result=project({'triggers':[],'actions':[{'delay':1}]+[action(i) for i in range(64)]},lambda _entity:True)
        self.assertEqual([row['path'] for row in result['steps']],[f'action/{i}' for i in range(1,65)])
        self.assertEqual(len(result['targets']),64);self.assertTrue(result['incomplete'])
        result=project({'triggers':[],'actions':[{'delay':1}]+[action(i) for i in range(63)]+[{'delay':2}]},lambda _entity:True)
        self.assertEqual([row['path'] for row in result['steps']],[f'action/{i}' for i in range(64)])
        self.assertEqual(len(result['targets']),63);self.assertTrue(result['incomplete'])
        result=project({'triggers':[],'actions':[{'delay':1}]*65},lambda entity:self.fail('targetless delay read'))
        self.assertEqual(result,{'sources':[],'targets':[],'steps':[{'path':f'action/{i}','targets':[],'configured_operation':'delay'} for i in range(64)],'incomplete':True})

    def test_explicit_configured_delay_descriptor_uses_only_stock_literal_duration(self):
        from datetime import timedelta
        # This is a pure injected stand-in for the stock validator, not a
        # second production duration interpreter. A parser sees only retained
        # exact literal steps, not templates or raw rule configuration.
        values=[0,1.5,'00:00:10',{'minutes':2,'milliseconds':10},'0.000001','2','3','4','5','6']
        expected=[timedelta(),timedelta(seconds=1.5),timedelta(seconds=10),timedelta(minutes=2,milliseconds=10),
                  timedelta(microseconds=1),timedelta(days=366),timedelta(seconds=-1),None,object(),ValueError]
        calls=[]
        def stock(value):
            calls.append(value);result=expected[values.index(value)]
            if result is ValueError:raise ValueError('synthetic-private-diagnostic')
            return result
        report=project({'triggers':[],'actions':[{'delay':value} for value in values]+[
            {'delay':'{{ private_template }}'}, {'delay':0,'enabled':False}]},lambda entity:self.fail('delay read'),delay_duration=stock)
        wanted=[{'path':f'action/{i}','targets':[],'configured_operation':'delay',
                 **({'configured_delay_ms':ms} if ms is not None else {})}
                for i,ms in enumerate((0,1500,10000,120010,None,None,None,None,None,None))]
        self.assertEqual(report,{'sources':[],'targets':[],'steps':wanted,'incomplete':True})
        self.assertEqual(calls,values);self.assertNotIn('private',str(report))
        # Old/unavailable stock projection has the explicit type only, never
        # duration guessed from the raw literal by the pure topology model.
        self.assertEqual(project({'triggers':[],'actions':[{'delay':1}]},lambda _:False)['steps'],
                         [{'path':'action/0','targets':[],'configured_operation':'delay'}])

    def test_delay_duration_parser_is_bounded_by_preserved_step_budget(self):
        from datetime import timedelta
        action=lambda i:{'action':'light.turn_on','target':{'entity_id':f'light.fixture_{i}'}}
        calls=[]
        report=project({'triggers':[],'actions':[{'delay':1}]+[action(i) for i in range(63)]+[{'delay':2}]},
                       lambda _:True,delay_duration=lambda value:(calls.append(value) or timedelta(seconds=value)))
        self.assertEqual(calls,[1]);self.assertEqual(report['steps'][0],{'path':'action/0','targets':[],
            'configured_operation':'delay','configured_delay_ms':1000})
        self.assertEqual(len(report['steps']),64);self.assertEqual(len(report['targets']),63);self.assertTrue(report['incomplete'])

    def test_static_conditional_waits_show_only_qualified_kind_and_timeout(self):
        from datetime import timedelta
        classified=[]; durations=[]
        def stock_kind(row):
            classified.append(row)
            return next(key for key in ('wait_template','wait_for_trigger') if key in row)
        def stock_duration(value):
            durations.append(value)
            if value==0:return timedelta(0)
            if value==1.5:return timedelta(seconds=1.5)
            if value=={'seconds':2}:return timedelta(seconds=2)
            if value==0.000001:return timedelta(microseconds=1)
            if value==40000000:return timedelta(seconds=value)
            raise ValueError('synthetic private parser diagnostic')
        template={'wait_template':'{{ private_body }}','alias':'never-copy-opaque-name'}
        trigger={'wait_for_trigger':{'trigger':'state','entity_id':'binary_sensor.private','to':'on'}}
        sublist={'wait_for_trigger':[{'triggers':[{'platform':'event','event_type':'private_event'},
                 {'trigger':'state','entity_id':'sensor.private','enabled':False}]}]}
        actions=[{**template,'timeout':0}, {'choose':[{'conditions':[],'sequence':[
                 {**trigger,'timeout':1.5},{**sublist,'timeout':{'seconds':2}},
                 {**template,'timeout':'{{ private_timeout }}'}]}]},
                 {**trigger,'continue_on_timeout':False}, {**template,'timeout':0.000001},
                 {**template,'timeout':40000000},{**template,'timeout':-1},
                 {**template,'timeout':True},{**template,'timeout':{'private':3}}]
        cfg={'trigger':[],'action':actions}
        def forbidden(entity):self.fail('opaque conditional wait must not read '+str(entity))
        report=project(cfg,forbidden,forbidden,delay_duration=stock_duration,configured_aliases=True,
                       wait_classifier=stock_kind)
        expected=[('action/0','wait_template',0),('action/1/choose/0/sequence/0','wait_for_trigger',1500),
                  ('action/1/choose/0/sequence/1','wait_for_trigger',2000),
                  ('action/1/choose/0/sequence/2','wait_template',None),
                  ('action/2','wait_for_trigger','absent'),('action/3','wait_template',None),
                  ('action/4','wait_template',None),('action/5','wait_template',None),
                  ('action/6','wait_template',None),('action/7','wait_template',None)]
        self.assertEqual(report,{'sources':[],'targets':[],'steps':[
            {'path':path,'targets':[],'configured_operation':kind,
             **({'configured_timeout_unresolved':True,'configured_timeout_policy':'default_continue'} if ms is None else
                 {} if ms=='absent' else {'configured_timeout_ms':ms,'configured_timeout_policy':'default_continue'})} for path,kind,ms in expected],
             'incomplete':True})
        self.assertEqual(len(classified),10)
        self.assertEqual(durations,[0,1.5,{'seconds':2},0.000001,40000000])
        self.assertNotIn('private',str(report));self.assertNotIn('never-copy',str(report))
        self.assertEqual(project(cfg,forbidden,forbidden)['steps'],[])
        # A classifier is not an entitlement to a literal scalar: parser
        # absent, invalid or mismatched remains unknown, without coercion.
        self.assertEqual(project({'trigger':[],'action':[{**template,'timeout':0}]},forbidden,
            wait_classifier=stock_kind)['steps'][0]['configured_timeout_unresolved'],True)
        self.assertEqual(project({'trigger':[],'action':[template]},forbidden,
            wait_classifier=lambda _: 'delay')['steps'],[])
        self.assertEqual(project({'trigger':[],'action':[template]},forbidden,
            wait_classifier=lambda _:None)['steps'],[])

    def test_configured_wait_timeout_policy_uses_exact_bool_or_stock_default_only(self):
        from datetime import timedelta
        classified=[];parsed=[]
        def classify(row):
            key=next(key for key in ('wait_template','wait_for_trigger') if key in row)
            classified.append(key);return key
        def duration(value):
            parsed.append(value);return timedelta(seconds=value)
        def forbidden(entity):self.fail('opaque conditional wait dependency read')
        for action in ({'wait_template':'{{ synthetic_private_template }}'},
                       {'wait_for_trigger':{'trigger':'state','entity_id':'sensor.synthetic_private'}}):
            kind=next(iter(action))
            rows=[{**action,'timeout':0,'continue_on_timeout':True},
                  {**action,'timeout':2.5,'continue_on_timeout':False},
                  {**action,'timeout':1},
                  {**action,'timeout':'{{ synthetic_private_timeout }}','continue_on_timeout':False},
                  {**action,'timeout':'{{ synthetic_private_timeout }}'},
                  {**action,'timeout':'{{ synthetic_private_timeout }}','continue_on_timeout':True},
                  action,{**action,'continue_on_timeout':False},{**action,'continue_on_timeout':True}]
            expected=[{'configured_timeout_ms':0,'configured_timeout_policy':'continue'},
                      {'configured_timeout_ms':2500,'configured_timeout_policy':'abort'},
                      {'configured_timeout_ms':1000,'configured_timeout_policy':'default_continue'},
                      {'configured_timeout_unresolved':True,'configured_timeout_policy':'abort'},
                      {'configured_timeout_unresolved':True,'configured_timeout_policy':'default_continue'},
                      {'configured_timeout_unresolved':True,'configured_timeout_policy':'continue'},
                      {},{},{}]
            classified.clear();parsed.clear()
            got=project({'trigger':[],'action':rows},forbidden,forbidden,delay_duration=duration,
                        wait_classifier=classify,configured_aliases=True)
            self.assertEqual(got,{'steps':[{'path':f'action/{i}','targets':[],'configured_operation':kind,**extra}
                                           for i,extra in enumerate(expected)],
                                  'sources':[],'targets':[],'incomplete':True})
            self.assertEqual(classified,[kind]*len(rows));self.assertEqual(parsed,[0,2.5,1])
            self.assertNotIn('synthetic_private',str(got))
            # Non-boolean continuation values are not coerced or evaluated.
            # The existing closure rejects those rows before kind/timeout.
            classified.clear();parsed.clear()
            bad=[{**action,'timeout':1,'continue_on_timeout':value} for value in
                 (0,1,'true','false','yes','{{ synthetic_private_policy }}',None,{},[])]
            rejected=project({'trigger':[],'action':bad},forbidden,forbidden,
                             delay_duration=duration,wait_classifier=classify)
            self.assertEqual(rejected,{'steps':[],'sources':[],'targets':[],'incomplete':True})
            self.assertEqual(classified,[]);self.assertEqual(parsed,[])
            # Timeout parser absent means unresolved timing, not unknown policy.
            unresolved=project({'trigger':[],'action':[{**action,'timeout':1,'continue_on_timeout':False}]},
                               forbidden,wait_classifier=classify)['steps']
            self.assertEqual(unresolved,[{'path':'action/0','targets':[],'configured_operation':kind,
                'configured_timeout_unresolved':True,'configured_timeout_policy':'abort'}])

    def test_opaque_wait_admission_preserves_legacy_steps_and_bounded_stock_calls(self):
        from datetime import timedelta
        waits=[{'wait_template':''},{'wait_template':True},{'wait_template':'x'*4097},
               {'wait_template':'ok','wait_for_trigger':{'trigger':'state'}},
               {'wait_template':'ok','continue_on_timeout':'true'},
               {'wait_template':'ok','continue_on_error':0},
               {'wait_template':'ok','enabled':'{{ private }}'},
               {'wait_template':'ok','enabled':False},
               {'wait_template':'ok','alias':42},{'wait_template':'ok','note':'x'*4097},
               {'wait_template':'ok','target':{'entity_id':'light.private'}},
               {'wait_template':'ok','variables':{}},
               {'wait_for_trigger':[]},{'wait_for_trigger':[{'trigger':'state'}]*33},
               {'wait_for_trigger':{}},{'wait_for_trigger':{'trigger':'state','platform':'state'}},
               {'wait_for_trigger':{'trigger':'{{ private }}'}},
               {'wait_for_trigger':{'triggers':[{'triggers':[{'trigger':'state'}]}]}},
               {'wait_for_trigger':{'triggers':[{'trigger':'state'}],'alias':'mixed'}},
               {'wait_for_trigger':{'trigger':'state',**{str(i):i for i in range(32)}}},
               {'wait_for_trigger':{'trigger':'state','x'*129:True}}]
        calls=[];reads=[]
        def emit(actions):
            return project({'trigger':[],'action':actions},lambda id:(reads.append(id) or True),
                delay_duration=lambda value:(calls.append(('duration',value)) or timedelta(seconds=value)),
                wait_classifier=lambda row:(calls.append(('classifier',next(iter(row)))) or 'wait_template'),
                configured_aliases=True)
        self.assertEqual(emit(waits)['steps'],[])
        self.assertEqual(calls,[]);self.assertEqual(reads,[])
        ordinary={'action':'light.turn_on','target':{'entity_id':'light.fixture'},'alias':'Light'}
        result=emit([{**ordinary,'wait_template':'opaque'}, {'event':'fixture','wait_template':'opaque'}])
        self.assertEqual(result['steps'],[
            {'path':'action/0','targets':['light.fixture']},{'path':'action/1','targets':[]}])
        self.assertEqual(calls,[]);self.assertEqual(reads,['light.fixture'])
        # Previously admitted service/event and literal delay outrank new
        # opaque waits even when the latter appear earlier in configuration.
        safe={'wait_template':'{{ private }}','timeout':7}
        result=emit([safe]*4+[{'delay':2,'alias':'Delay'}]+[ordinary]*62)
        self.assertEqual(len(result['steps']),64);self.assertTrue(result['incomplete'])
        self.assertEqual(result['steps'][0],{'path':'action/0','targets':[],
            'configured_operation':'wait_template','configured_timeout_ms':7000,'configured_timeout_policy':'default_continue'})
        self.assertEqual(result['steps'][1],{'path':'action/4','targets':[],
            'configured_operation':'delay','configured_delay_ms':2000,'configured_alias':'Delay'})
        self.assertEqual(calls,[('duration',2),('classifier','wait_template'),('duration',7)])
        self.assertEqual(sum(row.get('configured_alias')=='Light' for row in result['steps']),62)
        calls.clear()
        report=emit([{'choose':[{'conditions':[],'sequence':[safe]}],'enabled':False},safe]+
            [{'event':'fixture'}]*64)
        self.assertEqual(len(report['steps']),64);self.assertTrue(report['incomplete']);self.assertEqual(calls,[])

    def test_static_step_alias_is_optional_bounded_display_only(self):
        def action(name,entity='light.fixture',operation='turn_on',**extra):
            return {'action':'light.'+operation,'target':{'entity_id':entity},'alias':name,**extra}
        config={'triggers':[{'trigger':'state','entity_id':'sensor.fixture','alias':'not-a-step'}],
                'actions':[action('  Flurlicht  '),action('Flurlicht',operation='turn_off'),
                     {'choose':[{'conditions':[],'alias':'not-a-leaf','sequence':[
                         {'delay':2,'alias':'Kurze Pause','note':'dont-copy-note'},
                         action('灯 '+('😀'*93)),action('Unreachable','light.hidden',enabled=False)]}],
                      'alias':'not-a-step-parent'},
                     {'action':'scene.turn_on','target':{'entity_id':'scene.fixture'},'alias':'Szenenname',
                      'data':{},'metadata':{},'note':'dont-copy-scene-note'}]}
        reads=[]
        def ask(enabled):
            return project(config,lambda entity:(reads.append(entity) or True),configured_aliases=enabled)
        plain=ask(False);baseline_reads=reads[:];reads.clear();adopted=ask(True)
        self.assertEqual(reads,baseline_reads)
        self.assertEqual([step.get('configured_alias') for step in adopted['steps']],
                         ['Flurlicht','Flurlicht','Kurze Pause','灯 '+('😀'*93),'Szenenname'])
        self.assertEqual([step['path'] for step in adopted['steps']],
                         ['action/0','action/1','action/2/choose/0/sequence/0','action/2/choose/0/sequence/1','action/3'])
        self.assertEqual(adopted['steps'][0]['configured_operation'],'turn_on')
        self.assertEqual(adopted['steps'][1]['configured_operation'],'turn_off')
        self.assertEqual(adopted['steps'][2]['configured_operation'],'delay')
        stripped={**adopted,'steps':[{key:value for key,value in step.items() if key!='configured_alias'} for step in adopted['steps']]}
        self.assertEqual(stripped,plain)
        self.assertEqual(plain,project(config,lambda _:True))
        self.assertNotIn('not-a-',str(adopted));self.assertNotIn('dont-copy-note',str(adopted))
        self.assertNotIn('dont-copy-scene-note',str(adopted))
        self.assertNotIn('Unreachable',str(adopted));self.assertNotIn('light.hidden',str(adopted))

    def test_alias_withholds_unreadable_dynamic_invalid_and_nonprojected_rows(self):
        def direct(alias,entity='light.fixture',**extra):
            return {'action':'light.turn_on','target':{'entity_id':entity},'alias':alias,**extra}
        rejected=['', ' '*96, 'a'*97, '😀'*97, 'control\x00', 'line\n', 'C1\x85', 'DEL\x7f',
                  'bidi\u202e', 'isolate\u2066', 'zero-width\u200b','separator\u2028',
                  'surrogate\ud800','{{ secret }}','{% if hidden %}','{# private #}','secret }}',
                  object(),True,{'text':'secret'},['private']]
        actions=[direct(value) for value in rejected]
        actions += [direct('not-private-target','light.private'),
                    direct('not-partial',['light.fixture','light.private']),
                    direct('not-area',target={'area_id':'hidden'}),
                    direct('not-opaque-service',action='{{ private_service }}'),
                    direct('not-ambiguous-service',service='light.turn_off'),
                    direct('not-unknown-data',data={'entity_id':'light.private'}),
                    direct('not-opaque-metadata',metadata={'synthetic':'private'}),
                    direct('not-malformed-note',note=object()),
                    direct('not-bad-enabled',enabled='true'),
                    direct('not-disabled',enabled=False),
                    {'event':'fixture','alias':'not-event-details'},
                    {'delay':'{{ private_delay }}','alias':'not-dynamic-wait'},
                    {'delay':1,'alias':'not-disabled-wait','enabled':False},
                    {'sequence':[direct('not-disabled-child')],'enabled':False}]
        config={'trigger':[],'action':actions}
        reads=[]
        plain=project(config,lambda entity:(reads.append(entity) or entity!='light.private'))
        baseline=reads[:];reads.clear()
        adopted=project(config,lambda entity:(reads.append(entity) or entity!='light.private'),configured_aliases=True)
        self.assertEqual(reads,baseline);self.assertEqual(adopted,plain)
        self.assertNotIn('configured_alias',str(adopted));self.assertNotIn('not-',str(adopted))

    def test_alias_budget_selected_after_existing_service_and_delay_step_budget(self):
        config={'trigger':[],'action':[{'delay':1,'alias':'Warten'}]+[
            {'action':'light.turn_on','target':{'entity_id':f'light.fixture_{i}'},'alias':'a'*96}
            for i in range(63)]+[{'delay':2,'alias':'never-admitted'}]}
        report=project(config,lambda _:True,configured_aliases=True)
        self.assertEqual(len(report['steps']),64);self.assertEqual(len(report['targets']),63)
        self.assertEqual(report['steps'][0]['configured_alias'],'Warten')
        self.assertEqual(sum('configured_alias' in step for step in report['steps']),64)
        self.assertNotIn('never-admitted',str(report));self.assertTrue(report['incomplete'])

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
        reads=[];outputs=[];op_calls=[];duration_calls=[];kind_calls=[];control=True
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
        from datetime import timedelta
        def stock_duration(value):
            duration_calls.append(value)
            if value=='00:00:10':return timedelta(seconds=10)
            raise ValueError('synthetic private diagnostic')
        def stock_kind(row):
            kind_calls.append(next(key for key in ('wait_template','wait_for_trigger') if key in row))
            return kind_calls[-1]
        def operation(*args,**kwargs):
            op_calls.append(kwargs.get('editor_id'))
            return self.project(*args,**kwargs) if enabled else None
        mod_topology=module(pkg.__name__+'.brain_topology',**{k:v for k,v in topology.items() if not k.startswith('__') and k!='loaded_rule_operation'},loaded_rule_operation=operation)
        modules={pkg.__name__:pkg,pkg.__name__+'.brain_topology':mod_topology,
            pkg.__name__+'.parameters':module(pkg.__name__+'.parameters',native_component=lambda *a:N(get_entity=lambda id:self.runtime)),
            'homeassistant.components.automation.entity':module('homeassistant.components.automation.entity',AutomationEntity=self.automation),
            'homeassistant.helpers.script':module('homeassistant.helpers.script',Script=self.script),
            'homeassistant.helpers.config_validation':module('homeassistant.helpers.config_validation',positive_time_period=stock_duration,determine_script_action=stock_kind)}
        ns={'__package__':pkg.__name__,'hass':self.hass,'CORE_VERSION':'2026.12.3','HISTORICAL_PIN_READY':True,
            'self_admin':principal,'pin_watch_current':lambda *a:object(),'historical_pin_basis':lambda *a:None,
            'er':N(async_get=lambda _:reg),'ar':N(async_get=lambda _:areas),'lr':N(async_get=lambda _:N(async_get_label=lambda _:True)),
            'dr':N(async_get=lambda _:N()),'datetime':datetime,'timezone':timezone,'vol':N(Invalid=ValueError),'POLICY_READ':'read','POLICY_CONTROL':'control'}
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
            # Exact stock loaded rule, even disabled, gets a static wait
            # duration via the normal topology response without any new State
            # or control claim. Same-revision pin structural equality remains.
            control=True;duration_calls.clear();reads.clear()
            self.runtime.raw_config={'trigger':[],'action':[{'delay':'00:00:10','alias':'  Kurze Pause  '},{'delay':'{{ private }}','alias':'private-template-label'}]}
            asyncio.run(ask());delayed=outputs[-1]
            self.assertEqual(delayed['rules'][0]['steps'],[{'path':'action/0','targets':[],
                'configured_operation':'delay','configured_delay_ms':10000,'configured_alias':'Kurze Pause'}])
            self.assertEqual(duration_calls,['00:00:10']);self.assertEqual(reads,baseline_reads)
            duration_calls.clear();reads.clear();asyncio.run(ask(historical_pin_rule=self.entry.entity_id,historical_pin_nonce='b'*32))
            self.assertEqual(outputs[-1]['rules'],delayed['rules']);self.assertEqual(duration_calls,['00:00:10']);self.assertEqual(reads,baseline_reads)
            self.runtime.raw_config['action'].append({'wait_template':'{{ private }}','timeout':'00:00:10','alias':'private'})
            kind_calls.clear();duration_calls.clear();reads.clear();asyncio.run(ask());conditional=outputs[-1]
            self.assertEqual(conditional['rules'][0]['steps'][-1],{'path':'action/2','targets':[],
                'configured_operation':'wait_template','configured_timeout_ms':10000,'configured_timeout_policy':'default_continue'})
            self.assertEqual(kind_calls,['wait_template']);self.assertEqual(duration_calls,['00:00:10']*2)
            self.assertEqual(reads,baseline_reads)
            kind_calls.clear();duration_calls.clear();reads.clear();asyncio.run(ask(historical_pin_rule=self.entry.entity_id,historical_pin_nonce='b'*32))
            self.assertEqual(outputs[-1]['rules'],conditional['rules']);self.assertEqual(kind_calls,['wait_template'])
            self.assertEqual(duration_calls,['00:00:10']*2);self.assertEqual(reads,baseline_reads)
            ns['CORE_VERSION']='2026.12.2';kind_calls.clear();asyncio.run(ask());self.assertEqual(kind_calls,[])
            self.assertEqual(outputs[-1]['rules'][0]['steps'],delayed['rules'][0]['steps'])
            ns['CORE_VERSION']='2026.12.3'
            # No literal scalar from nonmatching runtime/registry identity.
            self.runtime.registry_entry=object();duration_calls.clear();kind_calls.clear();asyncio.run(ask())
            self.assertEqual(kind_calls,[]);self.assertEqual(duration_calls,[]);self.assertEqual(outputs[-1]['rules'][0]['steps'],
                [{'path':'action/0','targets':[],'configured_operation':'delay'}])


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

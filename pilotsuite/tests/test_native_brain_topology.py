from pathlib import Path
from runpy import run_path
import unittest
from datetime import datetime, timezone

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

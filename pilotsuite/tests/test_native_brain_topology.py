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

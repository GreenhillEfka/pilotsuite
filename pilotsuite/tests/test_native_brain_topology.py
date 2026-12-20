from pathlib import Path
from runpy import run_path
import unittest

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

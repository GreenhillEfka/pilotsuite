import importlib.util
from pathlib import Path
import unittest

path=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/habitus_views.py'
spec=importlib.util.spec_from_file_location('test_habitus_views_module',path)
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class SubroomTest(unittest.TestCase):
    def test_only_exact_existing_scene_buttons(self):
        def tap(action='scene.turn_on',**target):
            return {'tap_action':{'action':'perform-action','perform_action':action,'target':target}}
        views=[{'path':'zone','cards':[tap(entity_id='scene.mine'),tap(entity_id=['scene.all']),
                                  tap('script.turn_on',entity_id='scene.untrusted'),tap(entity_id='scene.wide',area_id='zone')]},
               {'path':'zone-config','cards':[tap(entity_id='scene.settings')]},
               {'path':'zone-stranger','cards':[tap(entity_id='scene.somewhere')]}]
        self.assertEqual(module.existing_scene_calls({'views':views},'habitus-zonen','zone'),
                         [('zone','scene.mine'),('zone-config','scene.settings')])

    def test_summary_reads_existing_parent_values_only(self):
        doc={'views':[{'path':'zone','cards':[{'entity':'sensor.zone_temperatur'},
            {'entity':'sensor.remote_luftfeuchtigkeit'},{'entity':'sensor.zone_raumausleuchtung'}]},
            {'path':'zone-child','cards':[{'entity':'sensor.zone_luftfeuchtigkeit'}]}]}
        self.assertEqual(module.zone_summary_refs(doc,'zone'),
                         {'sensor.zone_temperatur','sensor.zone_raumausleuchtung'})

    def test_explicit_child_only_no_commands_or_guessing(self):
        main={'path':'zone','cards':[
            {'tap_action':{'navigation_path':'/habitus-zonen/zone-side'}},
            {'tap_action':{'navigation_path':'/habitus-zonen/zone-config'}},
            {'tap_action':{'navigation_path':'https://example.com/habitus-zonen/zone-away'}}]}
        child={'path':'zone-side','title':'Teilraum','cards':[
            {'entity':'sensor.temperature'},{'entities':['light.local',{'entity':'vacuum.local'}]},
            {'entity':'climate.local'},{'tap_action':{'action':'perform-action','perform_action':'scene.turn_on',
                                                    'target':{'entity_id':'scene.local'}}},
            {'content':'input_text.secret'}]}
        config={'views':[main,child,{'path':'zone-config'},{'path':'zone-unlinked'}]}
        self.assertEqual(module.subrooms(config,'habitus-zonen','zone'),[
            {'path':'zone-side','name':'Teilraum','references':['climate.local','light.local','scene.local','sensor.temperature','vacuum.local']}])
        self.assertEqual(module.subrooms(config,'wrong','zone'),[])
        config['views'].append(child)
        self.assertEqual(module.subrooms(config,'habitus-zonen','zone'),[])

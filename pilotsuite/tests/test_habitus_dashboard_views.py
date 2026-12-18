import importlib.util
from pathlib import Path
import unittest

path=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/habitus_views.py'
spec=importlib.util.spec_from_file_location('test_habitus_views_module',path)
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class SubroomTest(unittest.TestCase):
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

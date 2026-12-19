from pathlib import Path
from runpy import run_path
import unittest

mod=run_path(str(Path(__file__).resolve().parents[2] /
                 'custom_components/pilotsuite_single_action/dashboard_thresholds.py'))


class DashboardThreshold(unittest.TestCase):
    def test_existing_lux_spelling_and_native_validation(self):
        grid=mod['bounded_grid']({'unit_of_measurement':'Lux','min':0,'max':200,'step':.25},'45')
        self.assertEqual(grid[0],'lx')
        self.assertEqual(mod['requested_value'](grid,55.25),55.25)
        for value in (45,55.2,-1,205,True,'55',float('nan')):
            self.assertIsNone(mod['requested_value'](grid,value))

    def test_switch_choice_and_native_state_reference(self):
        grid=mod['boolean_grid']('off')
        self.assertEqual(mod['requested_value'](grid,1),1)
        self.assertIsNone(mod['requested_value'](grid,0))
        self.assertIsNone(mod['boolean_grid']('unknown'))
        helper='input_boolean.actual'
        self.assertEqual(mod['reference_kind']({'triggers':[{'trigger':'state','entity_id':helper}]},
                                                 helper,'switch',lambda _:False),'change_trigger')

    def test_configuration_readers_are_distinguished_from_opaque_mentions(self):
        helper='input_number.actual'
        doc={'triggers':[{'trigger':'numeric_state','entity_id':'sensor.light','below':helper}]}
        self.assertEqual(mod['reference_kind'](doc,helper,'lx',lambda e:e=='sensor.light'),'crossing')
        self.assertEqual(mod['reference_kind'](doc,helper,'lx',lambda _:False),'unverified')
        self.assertIsNone(mod['reference_kind']({'value':'input_number.actual_other'},helper,'lx',lambda _:True))
        self.assertEqual(mod['reference_kind']({'value_template':"{{ states('input_number.actual') }}"},helper,'lx',lambda _:True),'unverified')

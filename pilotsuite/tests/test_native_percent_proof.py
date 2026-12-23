"""An illumination target is neither a Lux threshold nor lamp brightness."""
from copy import deepcopy
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import unittest

PATH=Path(__file__).resolve().parents[2]/'custom_components'/'pilotsuite_single_action'/'percent_proof.py'
spec=spec_from_file_location('percent_proof',PATH)
proof=module_from_spec(spec); spec.loader.exec_module(proof)


class PercentProofTests(unittest.TestCase):
    helper='input_number.fixture_target'

    def sources(self):
        return [('automation.fixture_owner','rule_registry','native_rule',
            {'id':'native_rule','triggers':[{'trigger':'state','entity_id':self.helper,'id':'target_changed'}]},True),
            ('script.fixture_consumer','script_registry','native_script',
            {'sequence':[{'variables':{'reference':"{{ states('input_number.fixture_target') }}",'opaque':'not returned'}}]},False),
            ('script.other_target','other_registry','other_script',
            {'sequence':[{'variables':{'reference':'input_number.fixture_target_other'}}]},False)]

    def test_exact_native_scope_and_digests_only(self):
        result=proof.consumer_proof(self.helper,self.sources())
        self.assertEqual(result['owner'],'automation.fixture_owner')
        self.assertEqual(result['consumers'],['automation.fixture_owner','script.fixture_consumer'])
        self.assertNotIn('not returned',repr(result))
        changed=self.sources()
        changed[1][3]['sequence'][0]['variables']['opaque']='new revision'
        self.assertNotEqual(proof.consumer_proof(self.helper,changed),result)

    def test_scope_and_rule_drift_fail_closed(self):
        for change in ({'trigger':'numeric_state'}, {'entity_id':[self.helper]}, {'to':'80'}, {'enabled':False}):
            rows=deepcopy(self.sources());rows[0][3]['triggers'][0].update(change)
            self.assertIsNone(proof.consumer_proof(self.helper,rows))
        rows=self.sources()
        self.assertIsNone(proof.consumer_proof(self.helper,[*rows,rows[0]]))
        missing=(rows[1][0],None,*rows[1][2:]); self.assertIsNone(proof.consumer_proof(self.helper,[rows[0],missing]))
        row=rows[0]; row[3]['use_blueprint']={'path':'fixture.yaml'}
        self.assertIsNone(proof.consumer_proof(self.helper,rows))

    def test_native_percent_grid(self):
        native={'unit_of_measurement':'%','editable':True,'min':0,'max':100,'step':5}
        self.assertEqual(proof.grid(native,'75.0'),[0,100,5])
        self.assertIsNone(proof.grid(native,77))
        self.assertIsNone(proof.grid(native,'unavailable'))
        self.assertIsNone(proof.grid({**native,'unit_of_measurement':'lx'},75))
        self.assertIsNone(proof.grid({**native,'editable':False},75))

    def test_exact_owner_trigger_projection_not_downstream_target(self):
        evidence=proof.consumer_proof(self.helper,self.sources())
        evidence['scope']=['zone','parent_area','helper_registry','subroom',['zone-tag'],['zone-tag','pilotsuite_control']]
        native={'unit_of_measurement':'%','editable':True,'min':0,'max':100,'step':5}
        rev='a'*64
        def project(result,attrs=native,observed='40',binding_revision=rev):
            return proof.trigger_projection(result,helper=self.helper,attrs=attrs,observed=observed,binding_revision=binding_revision)
        self.assertEqual(project(evidence),{'kind':'percent_trigger','percent':40,'unit':'%',
            'config_revision':evidence['revisions'][0][3],'binding_revision':rev})
        self.assertIsNone(project({**evidence,'scope':None}))
        self.assertIsNone(project({**evidence,'owner':'automation.foreign'}))
        self.assertIsNone(project({**evidence,'revisions':[]}))
        self.assertIsNone(project({**evidence,'consumers':['automation.fixture_owner']}))
        self.assertIsNone(project(evidence,observed='41'))
        self.assertIsNone(project(evidence,attrs={**native,'editable':False}))
        self.assertIsNone(project(evidence,binding_revision='unknown'))

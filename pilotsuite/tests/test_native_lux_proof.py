import importlib.util
from copy import deepcopy
from pathlib import Path
import unittest

p=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/lux_proof.py'
spec=importlib.util.spec_from_file_location('fixture_lux_proof',p)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

H='input_number.kitchen_lux'
S='sensor.kitchen_lux'
D={'id':'1','triggers':[{'trigger':'numeric_state','entity_id':S,'below':H}],'actions':[]}


class LuxTests(unittest.TestCase):
    def proof(self,d):
        return m.declared_bound(d,config_key='1',helper=H,sensors={S})
    def test_exact_native_reference_and_revision(self):
        self.assertEqual(self.proof(D)[:4],('triggers',0,'below',S))
        edited=deepcopy(D);edited['alias']='another'
        self.assertNotEqual(self.proof(D)[4],self.proof(edited)[4])
        self.assertIsNone(self.proof(dict(D,id='different')))
    def test_refuse_indirect_fixed_shared_or_foreign(self):
        for extras in ({'below':24},{'below':"{{ states('"+H+"') }}"},{'value_template':'x'},
                       {'attribute':'lux'},{'entity_id':'sensor.foreign'},{'enabled':False}):
            d=deepcopy(D);d['triggers'][0].update(extras)
            self.assertIsNone(self.proof(d))
        self.assertIsNone(self.proof(dict(D,conditions=[{'condition':'numeric_state','entity_id':S,'below':H}])))
        self.assertIsNone(self.proof(dict(D,trigger=D['triggers'])))
        self.assertIsNone(self.proof(dict(D,use_blueprint={})))
    def test_grid(self):
        a={'min':0,'max':100,'step':5,'unit_of_measurement':'lx'}
        self.assertEqual(m.grid(a,'25.0'),(0,100,5,25))
        for invalid in (dict(a,step=0.1),dict(a,unit_of_measurement='%'),dict(a,max=float('inf'))):
            self.assertIsNone(m.grid(invalid,'25.0'))

    def test_only_exact_top_level_condition_detail(self):
        attrs={'min':0,'max':100,'step':5,'unit_of_measurement':'lx'}
        rev='a'*64
        def evidence(doc):
            proof=self.proof(doc)
            return ('automation.kitchen',S,'rule-id','sensor-id',*proof) if proof else None
        def project(result,**kwargs):
            return m.condition_projection(result,helper=H,attrs=kwargs.get('attrs',attrs),observed=kwargs.get('observed','25'),binding_revision=kwargs.get('rev',rev))
        condition={'id':'1','triggers':[],'conditions':[{'condition':'numeric_state','entity_id':S,'below':H}],'actions':[]}
        bound=evidence(condition);row=project(bound)
        self.assertEqual(row,{'kind':'lux_condition','lx':25,'unit':'lx','condition_scope':'global','condition_index':0,
            'condition_sensor':S,'condition_bound':'below','config_revision':bound[-1],'binding_revision':rev})
        self.assertIsNone(project(evidence(D))) # exact trigger proof is not a condition shortcut
        self.assertIsNone(project(bound[:-2]+('sensor.foreign',bound[-1])))
        self.assertIsNone(project(bound,observed='26'))
        self.assertIsNone(project(bound,rev='not-a-revision'))
        self.assertIsNone(project(None))

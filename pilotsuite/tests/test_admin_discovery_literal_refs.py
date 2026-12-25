"""Pure configured-reference hints; never loaded authority or execution."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import unittest

SOURCE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/brain_topology.py'
SPEC=importlib.util.spec_from_file_location('brain_topology',SOURCE)
MODULE=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)
EMPTY={'refs':(),'incomplete':True}

class LiteralDiscoveryReferences(unittest.TestCase):
    def test_exact_direct_pairs(self):
        config={'triggers':[{'trigger':'state','entity_id':'binary_sensor.motion'},{'trigger':'numeric_state','entity_id':['sensor.lux','sensor.lux'],'below':20}], 'conditions':[{'condition':'state','entity_id':'input_boolean.occupied','state':'on'}], 'actions':[{'action':'light.turn_on','target':{'entity_id':['light.local','light.other']}},{'service':'switch.turn_off','target':{'entity_id':'switch.out'}}]}
        before=deepcopy(config)
        expected={'refs':(('trigger','binary_sensor.motion'),('trigger','sensor.lux'),('condition','input_boolean.occupied'),('target','light.local'),('target','light.other'),('target','switch.out')),'incomplete':False}
        self.assertEqual(MODULE.literal_discovery_refs(config),expected)
        self.assertEqual(MODULE.literal_discovery_refs(config),expected)
        self.assertEqual(config,before)
        self.assertEqual(MODULE.literal_discovery_refs(dict(config,variables={'opaque':'{{ value }}'})),dict(expected,incomplete=True))
    def test_disabled_dynamic_indirect_and_malformed_omitted(self):
        config={'trigger':[{'platform':'state','entity_id':'sensor.valid'},{'trigger':'state','entity_id':'sensor.disabled','enabled':False},{'trigger':'state','entity_id':'sensor.bad','enabled':1},{'trigger':'numeric_state','entity_id':'sensor.bad','below':'sensor.threshold'},{'trigger':'state','entity_id':'sensor.attribute','attribute':'x'},{'trigger':'state','entity_id':'sensor.for','for':1},{'trigger':'state','entity_id':'sensor.dynamic','to':'{{ value }}'},{'trigger':'device','entity_id':'sensor.device'},{'trigger':'state','entity_id':'{{ subject }}'}], 'conditions':[{'condition':'state','entity_id':'sensor.templated','state':'on','value_template':'{{value}}'},{'condition':'or','conditions':[{'condition':'state','entity_id':'sensor.nested','state':'on'}]}], 'action':[{'service':'light.turn_on','target':{'entity_id':'light.valid'}},{'action':'light.turn_on','target':{'entity_id':'light.disabled'},'enabled':False},{'action':'light.turn_on','target':{'area_id':'kitchen'}},{'action':'light.turn_on','target':{'entity_id':'switch.wrong'}},{'action':'script.turn_on','target':{'entity_id':'script.indirect'}},{'action':'light.turn_on','target':{'entity_id':'light.data'},'data':{'brightness':5}},{'choose':[{'conditions':[],'sequence':[{'action':'light.turn_on','target':{'entity_id':'light.nested'}}]}]},{'service':'light.turn_on','target':{'entity_id':'{{ subject }}'}},{'service':'light.turn_on','action':'light.turn_off','target':{'entity_id':'light.ambiguous'}}]}
        self.assertEqual(MODULE.literal_discovery_refs(config),{'refs':(('trigger','sensor.valid'),('target','light.valid')),'incomplete':True})
    def test_bounded_or_ambiguous_sections(self):
        legacy={'trigger':[{'platform':'state','entity_id':'sensor.test'}],'condition':{'condition':'numeric_state','entity_id':'sensor.test','above':1},'action':[{'service':'scene.turn_on','target':{'entity_id':'scene.test'}}]}
        self.assertEqual(MODULE.literal_discovery_refs(legacy),{'refs':(('trigger','sensor.test'),('condition','sensor.test'),('target','scene.test')),'incomplete':False})
        cases=[None,{},dict(legacy,triggers=[]),dict(legacy,actions=[]),dict(legacy,conditions=[]),dict(legacy,trigger=[legacy['trigger'][0]]*65)]
        for config in cases:
            with self.subTest(config=type(config).__name__):self.assertEqual(MODULE.literal_discovery_refs(config),EMPTY)
        excessive={'trigger':[{'platform':'state','entity_id':[f'sensor.n_{i}' for i in range(start,min(129,start+32))]} for start in range(0,129,32)],'action':[]}
        self.assertEqual(MODULE.literal_discovery_refs(excessive),EMPTY)
    def test_scene_literal_members_only(self):
        valid=['light.local','switch.other']
        self.assertEqual(MODULE.literal_discovery_scene_members(valid,list(reversed(valid))),{'refs':(('scene_member','light.local'),('scene_member','switch.other')),'incomplete':False})
        for saved,reported in [(valid,['light.local']),(valid,['light.local','light.local']),(valid+['light.local'],valid),([],[]),(['{{ member }}'],['{{ member }}']),({'light.local':'on'},['light.local']),([f'light.n_{i}' for i in range(129)],[f'light.n_{i}' for i in range(129)])]:
            with self.subTest():self.assertEqual(MODULE.literal_discovery_scene_members(saved,reported),EMPTY)

    def test_malformed_leaf_is_bounded_and_plain(self):
        class LooksEmpty:
            def __eq__(self,other):raise AssertionError('no foreign equality')
        giant={f'field_{i}':None for i in range(1000)}
        config={'triggers':[{'trigger':LooksEmpty(),'entity_id':'sensor.test'},dict(giant,trigger='state',entity_id='sensor.test')],
                'actions':[{'action':'light.turn_on','target':{'entity_id':'light.test'},'data':LooksEmpty()},
                           {'action':'light.turn_on','target':dict(giant,entity_id='light.test')}]}
        self.assertEqual(MODULE.literal_discovery_refs(config),EMPTY)

if __name__=='__main__':unittest.main()

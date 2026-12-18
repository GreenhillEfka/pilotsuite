import unittest
from pilotsuite.core.light_rule_evidence import switch_evidence


class EvidenceTest(unittest.TestCase):
    def test_used_guard_and_sensor_trigger_show_separately(self):
        helper='input_boolean.dynamic'
        guard={'condition':'state','entity_id':helper,'state':'off'}
        doc={'triggers':[{'trigger':'state','entity_id':helper,'to':'on'}],
             'actions':[{'choose':[{'conditions':[{'condition':'or','conditions':[guard]}],'sequence':[]}]},
                        {'variables':{'guard':guard}}, {'if':[dict(guard,enabled=False)],'then':[]}]}
        self.assertEqual(switch_evidence(doc,{helper}),[
            {'helper':helper,'reference':'guard','state':'off','count':1},
            {'helper':helper,'reference':'trigger','state':'on','count':1}])

    def test_no_role_inference_or_outside_reference(self):
        doc={'condition':[{'condition':'state','entity_id':'input_boolean.scene','state':'off'},
                          {'condition':'template','value_template':"{{ is_state('input_boolean.mood', 'on') }}"}]}
        self.assertEqual(switch_evidence(doc,{'input_boolean.mood'}),[])
        self.assertNotIn('role',switch_evidence(doc,{'input_boolean.scene'})[0])

    def test_mixed_dialect_or_truncation_not_guessed(self):
        guard={'condition':'state','entity_id':'input_boolean.dynamic','state':'off'}
        self.assertEqual(switch_evidence({'conditions':[guard],'condition':[guard]},{guard['entity_id']}),[])
        self.assertEqual(switch_evidence({'conditions':[guard]*2001},{guard['entity_id']}),[])

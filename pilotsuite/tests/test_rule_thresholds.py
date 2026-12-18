import unittest
from pilotsuite.core.rule_thresholds import threshold_sources


class RuleThresholdsTest(unittest.TestCase):
    def test_existing_helper_is_one_source_for_two_bounds(self):
        helper='input_number.shared'
        doc={'triggers':[{'trigger':'numeric_state','entity_id':'sensor.lux','above':helper}],
             'conditions':[{'condition':'numeric_state','entity_id':'sensor.lux','below':helper}]}
        receipt=threshold_sources(doc,{helper,'sensor.lux'})
        self.assertEqual([(r['source'],r['helper']) for r in receipt],[('existing_helper',helper)]*2)

    def test_literal_and_only_exact_in_zone_helper(self):
        doc={'trigger':[{'platform':'numeric_state','entity_id':'sensor.lux','above':70,'below':'input_number.outside'},
                        {'platform':'numeric_state','entity_id':'sensor.lux','above':"{{ states('input_number.lux') }}",'below':False}],
             'conditions':[{'condition':'template','value_template':"{{ states('input_number.lux') }}"}]}
        receipt=threshold_sources(doc,{'input_number.lux','sensor.lux'})
        self.assertEqual([r['source'] for r in receipt],['literal','unconfirmed','unconfirmed','unconfirmed'])
        self.assertEqual(receipt[0]['value'],70)
        self.assertNotIn('outside',repr(receipt))
        self.assertNotIn('input_number.lux',repr(receipt))

    def test_ambiguous_mixed_dialect_is_not_guessed(self):
        doc={'trigger':[{'platform':'numeric_state','entity_id':'sensor.lux','above':70}],
             'triggers':[{'trigger':'numeric_state','entity_id':'sensor.lux','above':100}]}
        self.assertEqual(threshold_sources(doc,set()),[])

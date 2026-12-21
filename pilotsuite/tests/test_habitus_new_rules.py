from datetime import datetime, timezone
import unittest

from pilotsuite.habitus_light_review import LightOpportunity
from pilotsuite.habitus_new_rules import RuleFootprint, propose_zone_lights

A,B,X = 'light.a','light.b','light.unassigned'
CTX = 'arrival:low_lux'


def row(day,targets=(A,B,X),origin='manual',complete=True):
    return LightOpportunity(datetime(2026,12,day,19,tzinfo=timezone.utc),frozenset({A,B,X}),
                            tuple((target,origin) for target in targets),complete)


def evaluate(rows,rules=(),complete=True,extras=(X,)):
    return propose_zone_lights(context=CTX,zone_lights=(A,B),extra_read_scope=extras,episodes=rows,
                               existing_rules=rules,rule_inventory_complete=complete)


class NewHabitRuleTest(unittest.TestCase):
    def test_multi_target_and_explicit_mapping_only(self):
        rows=[row(3,(B,)),row(1),row(2),row(4)]
        out=evaluate(rows)
        pattern,=out['patterns']
        self.assertEqual(pattern['targets'],[A,B])
        self.assertEqual(pattern['status'],'proposal')
        self.assertEqual(len(pattern['counterexamples']),1)
        self.assertEqual(out['unassigned'][0]['entity_id'],X)
        self.assertEqual(evaluate(rows,extras=())['unassigned'],[])

    def test_covering_and_conflicting_rules(self):
        rows=[row(1),row(2),row(3)]
        exact=RuleFootprint('automation.demo',CTX,frozenset({A,B}),True)
        conflict=RuleFootprint('automation.conflict',None,frozenset({B}),False)
        self.assertEqual(evaluate(rows,[exact])['patterns'][0]['status'],'already_covered')
        self.assertEqual(evaluate(rows,[conflict])['patterns'][0]['status'],'possible_conflict')
        self.assertEqual(evaluate(rows,complete=False)['patterns'][0]['status'],'inventory_incomplete')
        self.assertEqual(evaluate(rows,[RuleFootprint('automation.unknown',None,None,None)])['patterns'][0]['status'],
                         'inventory_incomplete')

    def test_holdout_and_duplicates(self):
        rows=[row(1),row(2),row(3)]
        for extra in [row(4,origin='automation'),row(4,complete=False),row(3,(A,))]:
            self.assertEqual(evaluate([*rows,extra])['patterns'],[])
        self.assertEqual(len(evaluate([*rows,row(3)])['patterns'][0]['hits']),3)

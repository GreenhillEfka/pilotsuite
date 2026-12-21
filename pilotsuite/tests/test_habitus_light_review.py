import unittest
from datetime import datetime, timezone

from pilotsuite.habitus_light_review import LightOpportunity, added_light_evidence


def episode(day, origin='manual', complete=True):
    return LightOpportunity(datetime(2026, 12, day, 19, tzinfo=timezone.utc),
                            frozenset({'light.extra', 'light.covered'}),
                            (('light.extra', origin),) if origin else (), complete)


def evaluate(rows, groups=None):
    if groups is None:
        groups = {'light.group': ('light.nested',), 'light.nested': ('light.covered',)}
    return added_light_evidence(zone_lights={'light.extra', 'light.covered', *groups},
                                rule_targets=('light.group',), group_members=groups, episodes=rows)


class LightEvidenceTest(unittest.TestCase):
    def test_duplicates_and_existing_group_do_not_inflate_evidence(self):
        rows = [episode(1), episode(2), episode(3)]
        lights = evaluate([*rows, rows[1]])['lights']
        self.assertEqual(list(lights), ['light.extra'])
        self.assertTrue(lights['light.extra']['recommend'])
        self.assertEqual(len(lights['light.extra']['manual']), 3)

    def test_group_scope_unknown_or_cyclic_fails_closed(self):
        for expansion in [(), ('light.group',)]:
            self.assertEqual(evaluate([], {'light.group': expansion})['status'], 'unresolved_rule_scope')

    def test_origins_coverage_and_no_action_are_separate(self):
        result = evaluate([episode(1), episode(2, 'automation'), episode(3, 'unknown'),
                           episode(4, complete=False), episode(5, None)])['lights']['light.extra']
        self.assertEqual([len(result[key]) for key in ('manual', 'automation', 'ambiguous', 'no_action')],
                         [1, 1, 2, 1])
        self.assertFalse(result['recommend'])

    def test_latest_counterexample_or_unknown_prevents_promotion(self):
        for last in [episode(4, None), episode(4, complete=False)]:
            self.assertFalse(evaluate([episode(1), episode(2), episode(3), last])['lights']['light.extra']['recommend'])

    def test_conflicting_episode_is_ambiguous(self):
        result = evaluate([episode(1), episode(1, 'automation')])['lights']['light.extra']
        self.assertEqual(len(result['ambiguous']), 1)
        self.assertEqual(result['manual'], [])

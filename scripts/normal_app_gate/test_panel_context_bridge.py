#!/usr/bin/env python3
"""Inert orchestration canary; no HA, browser, native or fixture execution."""
import copy
import unittest
from unittest.mock import patch

import contract
import panel_context_bridge as bridge


class SourceBridge(unittest.TestCase):
    def setUp(self):
        self.plan = bridge.load_plan()
        self.semantic = contract.load()
        self.ordinary = contract.load_ordinary(self.semantic)

    def test_exact_existing_four_commands(self):
        rows = bridge.quality_commands(self.plan, self.ordinary)
        self.assertEqual([x['id'] for x in rows], list(bridge.QUALITY_IDS))
        self.assertEqual([x['context'] for x in rows], ['archived-native', 'current-app', 'current-app', 'current-app'])
        self.assertEqual(rows[0]['argv'], ('python', '-B', 'scripts/sync_app_panel_assets.py', '--check'))
        self.assertEqual(rows[3]['expectedMethods'], 10)
        self.assertFalse(any('--write' in r['argv'] for r in rows))

    def test_no_replaced_command_mode_or_context(self):
        for field, value in [('command', 'python scripts/sync_app_panel_assets.py --write'),
                             ('executionContext', 'current-app'), ('artifactDelivery', True)]:
            o = copy.deepcopy(self.ordinary)
            row = next(r for r in o['sourceQualityCommands'] if r['id'] == bridge.QUALITY_IDS[0])
            row[field] = value
            with self.assertRaises(ValueError):
                bridge.quality_commands(self.plan, o)

    def test_source_pins_and_quality10_distinct(self):
        o = copy.deepcopy(self.ordinary)
        row = next(r for r in o['sourceQualityCommands'] if r['id'] == bridge.QUALITY_IDS[3])
        row['expectedMethods'] = 4
        with self.assertRaises(ValueError):
            bridge.quality_commands(self.plan, o)
        o = copy.deepcopy(self.ordinary)
        row = next(r for r in o['sourceQualityCommands'] if r['id'] == bridge.QUALITY_IDS[2])
        row['sourcePins']['scripts/sync_app_panel_assets.py'] = '0' * 64
        with self.assertRaises(ValueError):
            bridge.quality_commands(self.plan, o)

    def test_stale_foundation_cannot_enter_any_context(self):
        stale = {**self.semantic, 'appGeneration': '0' * 64}
        with self.assertRaises(ValueError):
            bridge.require_exact_future_source(self.plan, stale)
        with self.assertRaises((ValueError, OSError)):
            bridge.verify_context(self.plan, self.semantic, '/not-qualified/source-custody.json', 'current-app')
        # A coherent exact source shape still cannot enter a Git object
        # reader when the shared actual repository preflight denies it.
        with patch.object(bridge.custody,'qualified_repo',side_effect=ValueError('HOLD_METADATA')) as qualify,patch.object(bridge.custody,'git') as reader:
            with self.assertRaisesRegex(ValueError,'HOLD_METADATA'):
                bridge.require_exact_future_source(self.plan,self.semantic)
            qualify.assert_called_once();reader.assert_not_called()

    def test_existing_runner_bound_command_and_exact_post_recheck(self):
        # In-memory custody stand-in only; the actual foundation above is HOLD.
        first = {'workspace': '/inert', 'inventorySHA256': 'a' * 64, 'candidateCommit': 'b' * 40}
        with patch.object(bridge, 'verify_context', return_value=first) as verify:
            bound = bridge.bind_quality_command(self.plan, self.semantic, 'inert-receipt', bridge.QUALITY_IDS[0])
            self.assertFalse(bound['normalGateAuthorized'])
            self.assertEqual(bridge.recheck_quality_command(self.plan, self.semantic, bound), first)
            self.assertEqual([c.args[-1] for c in verify.call_args_list], ['archived-native', 'archived-native'])
        with patch.object(bridge, 'verify_context', return_value={**first, 'inventorySHA256': 'c' * 64}):
            with self.assertRaises(ValueError):
                bridge.recheck_quality_command(self.plan, self.semantic, bound)
        with self.assertRaises(ValueError):
            bridge.bind_quality_command(self.plan, self.semantic, 'inert-receipt', 'other-command')


if __name__ == '__main__':
    unittest.main()

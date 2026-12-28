#!/usr/bin/env python3
"""Inert ordinary-source binding canaries; never launch a fixture child."""
import collections
import copy
import hashlib
import subprocess
import unittest
from unittest.mock import patch

import contract
import ordinary_context as bridge


class OrdinarySource(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.semantic = contract.load()
        cls.rows = bridge.describe_all(cls.semantic)

    def test_exact_205_plus_setup_and_source_prerequisites(self):
        ordinary = contract.load_ordinary(self.semantic)
        ids = [r['id'] for r in ordinary['occurrences']]
        self.assertEqual(list(self.rows)[:205], ids)
        self.assertEqual(collections.Counter(self.rows[i]['job'] for i in ids), {'mobile-webkit': 69, 'browser': 18, 'protocol': 118})
        self.assertEqual(collections.Counter(self.rows[i]['context'] for i in ids), {'current-app': 34, 'archived-native': 155, 'mixed-comparator': 16})
        self.assertEqual(len(self.rows), 210)
        self.assertTrue(all(not r['normalGateAuthorized'] and not r['artifactDelivery'] for r in self.rows.values()))

    def test_current_archived_mixed_existing_contexts(self):
        current = self.rows['mobile-webkit:ordinary-08:001']
        archive = self.rows['mobile-webkit:ordinary-11:015']
        mixed = self.rows['protocol:ordinary-05:001']
        self.assertEqual((current['context'], archive['context'], mixed['context']), ('current-app', 'archived-native', 'mixed-comparator'))
        self.assertEqual(current['argv'], ('node', 'scripts/test_legacy_habitus_app_ingress.cjs'))
        self.assertEqual(current['collector'], 'ci_check')
        self.assertEqual(current['envSet']['PILOTSUITE_TEST_VERSION_ATTESTATION'], 'modern')
        self.assertEqual(current['envSet']['PILOTSUITE_LEGACY_HABITUS_VIEWPORT'], '320')
        self.assertIn('NOT_AUTHENTICATED_DIRECT_PROOF', current['scope'])
        self.assertEqual(archive['argv'], ('node', 'scripts/test_native_zone_controls_browser.cjs'))
        self.assertEqual(mixed['argv'], ('python', 'scripts/test_disposable_ha_zone.py'))
        self.assertEqual(mixed['coreVersion'], '2026.9.3')
        self.assertEqual(mixed['envSet']['HA_PROTOCOL_PYTHON'], '.ha-protocol-env/bin/python')

    def test_literal_env_unset_and_occurrence_order(self):
        r = self.rows['protocol:ordinary-14:057']
        self.assertEqual(r['envUnset'], ('PYTHONPATH',))
        self.assertNotIn('PYTHONPATH', r['envSet'])
        self.assertEqual(r['argv'], ('.ha-wrapper-env/bin/python', 'scripts/check_core_label_metadata.py', '--expected-core', '2026.12.2'))
        self.assertEqual(r['collector'], 'ci_check')
        self.assertEqual(self.rows['browser:ordinary-14:009']['envSet']['PILOTSUITE_ZONE_TEST_INGRESS'], '1')
        self.assertNotIn('PILOTSUITE_ZONE_TEST_INGRESS', self.rows['browser:ordinary-14:008']['envSet'])
        self.assertEqual(sum('PILOTSUITE_SCREENSHOTS' in r['envSet'] for r in self.rows.values()), 5)

    def test_setup_and_recorder_exact_two_methods_each(self):
        setup, recorder = self.rows[bridge.SETUP], self.rows[bridge.RECORDER]
        self.assertEqual(setup['requiredMethods'], ('test_only_one_automation_and_untrusted_yaml_is_rejected', 'test_revision_diff_and_private_nonoverwriting_backup'))
        self.assertEqual(recorder['requiredMethods'], ('test_scoped_raw_rows_seed_rearm_user_and_budget', 'test_active_recorder_epoch_drops_pre_restart_seeds'))
        self.assertTrue(setup['noSkip'] and recorder['noSkip'])
        self.assertEqual(recorder['envSet']['PILOTSUITE_REQUIRE_CORE_RECORDER'], '1')

    def test_archive_git_and_paired_single_are_explicit_hold(self):
        ids = [i for i, r in self.rows.items() if r['requiresArchivedGitCheckout']]
        self.assertEqual(len(ids), 7)
        self.assertIn(bridge.ARCHIVE, self.rows['mobile-webkit:ordinary-25:065']['argv'])
        self.assertNotIn('$CANDIDATE_SHA', self.rows['mobile-webkit:ordinary-25:065']['argv'])
        for ident in ids + list(bridge.PAIR_IDS):
            with self.assertRaises(ValueError):
                bridge.bind(self.semantic, ident, '/inert/source-custody.json')
        p = bridge.paired_wait(self.semantic, bridge.PAIR)
        self.assertTrue(p['waitBoth'] and p['combinedActualStatusRequired'])
        self.assertEqual([r['id'] for r in p['children']], list(bridge.PAIR_IDS))
        with self.assertRaises(ValueError):
            bridge.bind_pair(self.semantic, bridge.PAIR, ['/same/path', '/same/path'])

    def test_no_unknown_command_or_semantic_reclassification(self):
        with self.assertRaises(ValueError):
            bridge.describe(self.semantic, 'node arbitrary.js')
        p = copy.deepcopy(self.semantic)
        p['ordinaryOccurrenceCounts']['protocol'] = 1
        with self.assertRaises(ValueError):
            bridge.describe_all(p)

    def test_three_inert_before_after_contexts_and_changed_custody(self):
        ids = ['mobile-webkit:ordinary-08:001', 'mobile-webkit:ordinary-11:015', 'protocol:ordinary-05:001']
        for ident in ids:
            row = self.rows[ident]
            # This tests the exact existing-runner binding API only, not a
            # qualified workspace, product child or terminal receipt.
            meta = {'workspace': '/inert/' + row['context'], 'context': row['context'],
                    'candidateCommit': 'a' * 40, 'inventorySHA256': 'b' * 64}
            with patch.object(bridge, '_verify_context', return_value=meta) as verify:
                bound = bridge.bind(self.semantic, ident, '/inert/source-custody.json')
                self.assertEqual(bridge.recheck(self.semantic, bound), meta)
                self.assertEqual([call.args[-1]['context'] for call in verify.call_args_list], [row['context']] * 2)
                self.assertFalse(bound['normalGateAuthorized'])
            with patch.object(bridge, '_verify_context', return_value={**meta, 'inventorySHA256': 'c' * 64}):
                with self.assertRaises(ValueError):
                    bridge.recheck(self.semantic, bound)
        with self.assertRaises((ValueError, OSError, subprocess.CalledProcessError)):
            bridge.bind(self.semantic, ids[0], '/unqualified/source-custody.json')

    def test_two_inert_pair_contexts_before_after(self):
        a, b = '/inert/a/source-custody.json', '/inert/b/source-custody.json'
        def inert(_semantic, receipt, row):
            return {'workspace': str(receipt) + '/workspace', 'context': row['context'], 'candidateCommit': 'a' * 40}
        with patch.object(bridge, '_verify_context', side_effect=inert):
            bound = bridge.bind_pair(self.semantic, bridge.PAIR, [a, b])
            self.assertEqual(bridge.recheck(self.semantic, bound), bound['before'])
        with patch.object(bridge, '_verify_context', return_value={'workspace': '/same', 'candidateCommit': 'a' * 40}):
            with self.assertRaises(ValueError):
                bridge.bind_pair(self.semantic, bridge.PAIR, [a, b])

    def test_ordinary_default_177_list_unchanged(self):
        raw = subprocess.check_output(['bash', 'scripts/check_candidate_webkit_acceptance.sh', '--list'], cwd=bridge.ROOT)
        self.assertEqual(len(raw.splitlines()), 177)
        self.assertEqual(hashlib.sha256(raw).hexdigest(), self.semantic['runnerRosterSHA256'])
        self.assertEqual(hashlib.sha256(raw).hexdigest(), '7d8f4029d8b4ca4e3aa300cfdab01d8874b3530b251584a8e3713f4ca918de75')


if __name__ == '__main__':
    unittest.main()

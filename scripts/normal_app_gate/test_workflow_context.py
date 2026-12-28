#!/usr/bin/env python3
"""Static source and inert binding canaries; no workflow/product execution."""
import collections,copy,hashlib,subprocess,unittest
from unittest.mock import patch
import contract,ordinary_context as ordinary,workflow_context as bridge

class SourceWorkflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.semantic=contract.load();cls.plan=bridge.workflow_plan(cls.semantic);cls.steps=cls.plan['ordinarySteps']
    def test_exact_job_occurrence_partition(self):
        self.assertEqual(self.plan['jobIds'],tuple(contract.JOB_IDS));self.assertEqual(len(self.steps),42);self.assertEqual(len(self.plan['originalSteps']),94)
        members=[m for s in self.steps.values() for m in s['members']];self.assertEqual(len(members),210);self.assertEqual(len({m['id'] for m in members}),210);self.assertEqual({m['id'] for m in members},set(ordinary.describe_all(self.semantic)))
        self.assertEqual(collections.Counter(m['context'] for m in members),{'current-app':34,'archived-native':160,'mixed-comparator':16});self.assertTrue(all(not m['normalGateAuthorized'] for m in members));self.assertFalse(self.plan['normalGateAuthorized'])
    def test_source_controls_and_expansion(self):
        v=self.steps['mobile-webkit:step-08'];w=self.steps['browser:step-14'];self.assertEqual(v['aggregation'],'EXISTING_CI_CHECK_FINISH_ALL_14_VERSION_CASES');self.assertEqual(len(v['members']),14);self.assertEqual(w['aggregation'],'EXISTING_CI_CHECK_FINISH_ALL_4_WIDTH_INGRESS_CASES');self.assertEqual(len(w['members']),4)
        self.assertEqual(v['originalGuard'],"${{ !cancelled() && steps.webkit_ready.outcome == 'success' }}");self.assertEqual(w['originalGuard'],"${{ !cancelled() && steps.chromium_ready.outcome == 'success' }}")
        self.assertEqual(self.steps['protocol:step-19']['controls'],(bridge.COLLECT,bridge.CHECK,bridge.FINISH));self.assertEqual(self.steps['protocol:step-14']['originalStepEnv'],{'PYTHONPATH':'.:pilotsuite'})
    def test_archive_prerequisites_before_children_no_delivery(self):
        a=self.steps['mobile-webkit:step-23'];b=self.steps['mobile-webkit:step-25'];self.assertEqual([m['id'] for m in a['members'][:2]],['mobile-webkit:ordinary-23:wiki-source','mobile-webkit:ordinary-23:openapi-source']);self.assertEqual(a['originalStepEnv'],{'HA_PROTOCOL_PYTHON':'.ha-webkit-env/bin/python','PYTHONPATH':'pilotsuite'});self.assertTrue(all(m['sourceBindingHolds']==() and m['context']=='archived-native' for m in a['members'][:2]))
        self.assertEqual([m['id'] for m in b['members'][:2]],['mobile-webkit:ordinary-25:archive-checkout','mobile-webkit:ordinary-25:archive-native-zip-local-build']);self.assertTrue(all(m['context']=='archived-native' and m['sourceBindingHolds']==('HOLD_ARCHIVED_GIT_AND_LOCAL_NATIVE_PACKAGE_CONTEXT',) for m in b['members']));self.assertEqual(len(b['members']),7);self.assertEqual(self.plan['originalSteps']['mobile-webkit:step-27']['disposition'],'FORBIDDEN_NATIVE_INSTALLABLE_ARTIFACT_DELIVERY');self.assertFalse(self.plan['nativeArtifactDelivery'])
    def test_exact_step23_source_parent_env_and_qualified_slot(self):
        rows=contract.load_ordinary(self.semantic)
        for ident in sorted(ordinary.STEP23_SOURCE_PREREQUISITES):
            row=next(r for r in rows['sourcePrerequisites'] if r['id']==ident);d=ordinary.describe(self.semantic,ident)
            self.assertEqual(d['envSet'],{'HA_PROTOCOL_PYTHON':'.ha-webkit-env/bin/python','PYTHONPATH':'pilotsuite'})
            self.assertEqual(d['toolchainSlots'],('python','.ha-webkit-env/bin/python'));self.assertEqual(d['coreVersion'],'2026.12.3')
            self.assertEqual(d['context'],'archived-native');self.assertEqual(d['sourceOrigin'],'archive');self.assertFalse(d['artifactDelivery']);self.assertFalse(d['normalGateAuthorized'])
            self.assertIn('QUALIFIED_EXTERNAL_TOOLCHAIN_AND_PROCESS_COLLECTOR',d['runtimeHolds'])
            for change in ({'stepEnv':{}},{'stepEnv':{'HA_PROTOCOL_PYTHON':'.ha-protocol-env/bin/python','PYTHONPATH':'pilotsuite'}},{'stepEnv':{'HA_PROTOCOL_PYTHON':'.ha-webkit-env/bin/python','PYTHONPATH':'.:pilotsuite'}},{'coreVersion':'2026.12.2'}):
                with self.assertRaises(ValueError):ordinary._describe({**row,**change},rows['supportPins'])
            inert={'occurrence':d,'receipt':'/inert/source-custody.json','before':{'context':'archived-native'},'normalGateAuthorized':False}
            with patch.object(ordinary,'bind',return_value=inert) as b,patch.object(ordinary,'recheck',return_value=inert['before']):
                bound=bridge.bind_step_member(self.semantic,'mobile-webkit:step-23',ident,'/inert/source-custody.json');b.assert_called_once_with(self.semantic,ident,'/inert/source-custody.json')
                self.assertEqual(bridge.recheck_step_member(self.semantic,bound),inert['before']);self.assertFalse(bound['normalGateAuthorized'])

    def test_setup_recorder_pair(self):
        setup=self.steps['mobile-webkit:step-09']['members'][0];rec=self.steps['protocol:step-14']['members'][-1];self.assertEqual(setup['id'],ordinary.SETUP);self.assertEqual(rec['id'],ordinary.RECORDER);self.assertTrue(setup['noSkip'] and rec['noSkip']);self.assertEqual(len(setup['requiredMethods']),2);self.assertEqual(len(rec['requiredMethods']),2)
        pair=self.steps['protocol:step-27'];self.assertEqual(pair['aggregation'],'BOTH_ORIGINAL_CHILD_WAIT_COMBINED_STATUS');self.assertEqual(tuple(m['id'] for m in pair['members']),ordinary.PAIR_IDS);self.assertIn('wait "$first" || combined=1',pair['controls']);self.assertIn('wait "$second" || combined=1',pair['controls'])
    def test_existing_ready_source_handoffs_not_step_acceptance(self):
        for key,ident in [('mobile-webkit:step-08','mobile-webkit:ordinary-08:001'),('mobile-webkit:step-11','mobile-webkit:ordinary-11:015'),('protocol:step-05','protocol:ordinary-05:001')]:
            row=ordinary.describe(self.semantic,ident);inert={'occurrence':row,'receipt':'/inert/source-custody.json','before':{'context':row['context']},'normalGateAuthorized':False}
            with patch.object(ordinary,'bind',return_value=inert) as b,patch.object(ordinary,'recheck',return_value=inert['before']) as r:
                result=bridge.bind_step_member(self.semantic,key,ident,'/inert/source-custody.json');self.assertEqual(bridge.recheck_step_member(self.semantic,result),inert['before']);self.assertFalse(result['normalGateAuthorized']);b.assert_called_once_with(self.semantic,ident,'/inert/source-custody.json');r.assert_called_once_with(self.semantic,inert)
                modified=copy.deepcopy(result);modified['occurrenceId']='browser:ordinary-08:002'
                with self.assertRaises(ValueError):bridge.recheck_step_member(self.semantic,modified)
    def test_cross_step_external_output_archive_pair_denied(self):
        with patch.object(ordinary,'bind') as b:
            for key,ident in [('browser:step-08','browser:ordinary-07:001'),('browser:step-07','browser:ordinary-07:001'),('mobile-webkit:step-24','mobile-webkit:ordinary-23:wiki-source'),('mobile-webkit:step-25','mobile-webkit:ordinary-25:065'),('protocol:step-27',ordinary.PAIR_IDS[0]),('mobile-webkit:step-27','mobile-webkit:ordinary-25:065')]:
                with self.assertRaises(ValueError):bridge.bind_step_member(self.semantic,key,ident,'/inert/source-custody.json')
            b.assert_not_called()
        pair={'group':ordinary.paired_wait(self.semantic,ordinary.PAIR),'receipts':('a','b'),'normalGateAuthorized':False}
        with patch.object(ordinary,'bind_pair',return_value=pair) as op,patch.object(ordinary,'recheck',return_value='inert'):
            bound=bridge.bind_paired_step(self.semantic,'protocol:step-27',['a','b']);self.assertEqual(bridge.recheck_step_member(self.semantic,bound),'inert');op.assert_called_once_with(self.semantic,ordinary.PAIR,['a','b'])
            with self.assertRaises(ValueError):bridge.bind_paired_step(self.semantic,'protocol:step-26',['a','b'])
    def test_raw_workflow_semantic_mutation_denied(self):
        with self.assertRaises(ValueError):bridge.parse_source(b'jobs: {}\njobs: {}\n')
        with patch.object(contract,'git',return_value=b'jobs: {}\n'):
            with self.assertRaises(ValueError):bridge.workflow_plan(self.semantic)
        altered=copy.deepcopy(self.semantic);altered['ordinaryOccurrenceCounts']['protocol']=1
        with self.assertRaises(ValueError):bridge.workflow_plan(altered)
        with self.assertRaises(ValueError):bridge.describe_step(self.semantic,'container:step-03')
    def test_existing_default177_unchanged(self):
        raw=subprocess.check_output(['bash','scripts/check_candidate_webkit_acceptance.sh','--list'],cwd=ordinary.ROOT);self.assertEqual(len(raw.splitlines()),177);self.assertEqual(hashlib.sha256(raw).hexdigest(),self.semantic['runnerRosterSHA256'])

if __name__=='__main__':unittest.main()

#!/usr/bin/env python3
"""Inert outer receipt-integrity canary; no actual product/CI receipts."""
import collections
import copy
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import contract
import normal_gate as gate


def digest(label):
    return hashlib.sha256(('INERT_CANARY_NOT_ACTUAL_RECEIPT:' + label).encode()).hexdigest()


class OuterSource(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p = contract.load()
        cls.coverage = gate.required_coverage(cls.p)
        cls.candidate = 'a' * 40  # deliberately synthetic, not an available commit
        cls.tree = 'b' * 40
        cls.run_id = 12345678
        cls.attempt = 2
        cls.needs = {key: {'result': 'success'} for key in gate.JOBS}
        cls.jobs = [dict(name=name,id=101+i,run_id=cls.run_id,run_attempt=cls.attempt,
                         head_sha=cls.candidate,status='completed',conclusion='success')
                    for i,(job,name) in enumerate(gate.JOBS.items())]
        cls.binding = gate.official_binding(cls.p,cls.candidate,cls.tree,cls.run_id,cls.attempt,cls.needs,cls.jobs)
        cls.seals = {key:digest('component:'+key) for key in cls.coverage}
        cls.unit_manifest = digest('unit-manifest')
        # Synthetic verdict shape, never invoke or claim actual unit proof.
        cls.unit = {'status':'STRUCTURE_COMPLETE_NOT_NORMAL_GATE','normalGateAuthorized':False,'releaseAuthorized':False,
                    'failed':0,'held':0,'commandsFailed':0,'commandsHeld':0,'archiveFailed':0,'baselineFailed':0,
                    'knownHistoricalDiagnosticRed':1,'archivePassed':32,'archiveRequired':32,'currentHistoricalMapped':13}
        entries=[]
        for key,spec in cls.coverage.items():
            job=spec['job']
            row={**spec,'key':key,'jobId':cls.binding['jobIds'][job]}
            for field in ('runId','runAttempt','candidateCommit','candidateTree','appTree','appGeneration','archiveCommit','archiveTree','archiveNativeTree'):
                row[field]=cls.binding[field]
            row.update(sourceTree=cls.binding['archiveTree'] if spec['sourceOrigin']=='archive' else cls.tree,
                       actualMethodCount=spec['expectedMethodCount'],beforeInventorySha256=digest('inventory:'+spec['context']),
                       afterInventorySha256=digest('inventory:'+spec['context']),componentSealSha256=cls.seals[key],
                       rawLogSha256=digest('raw:'+key),exitCode=0,signal=None,timedOut=False,skipCount=0,cleanupConfirmed=True)
            entries.append(row)
        cls.index={'schema':gate.SCHEMA,'binding':cls.binding,'entries':entries,'unitSealSha256':cls.seals[gate.UNIT],
                   'unitManifestSha256':cls.unit_manifest}

    def validate(self,index=None,seals=None,unit=None,binding=None):
        raw=json.dumps(self.index if index is None else index,sort_keys=True,separators=(',',':')).encode()
        return gate.verify_index_structure(self.p,self.binding if binding is None else binding,raw,gate.sha(raw),
                                           self.seals if seals is None else seals,self.unit if unit is None else unit,
                                           self.unit_manifest,self.seals[gate.UNIT])

    def test_exact_existing_catalogues_and_explicit_current_hold(self):
        self.assertEqual(len(self.coverage),self.p['normalOuterKnownCoverageCount'])
        self.assertEqual(collections.Counter(r['job'] for r in self.coverage.values()),
                         {'test':1+len(contract.load_ordinary(self.p)['sourceQualityCommands']),'container':1,'browser':18,'mobile-webkit':237,'source':1,'protocol':118})
        result=self.validate()
        self.assertEqual(result['status'],'STRUCTURE_COMPLETE_NORMAL_RUNTIME_HOLD')
        self.assertFalse(result['normalGateAuthorized'] or result['releaseAuthorized'])
        self.assertEqual(len(result['pendingCurrentModes']),3)
        self.assertIn('current-1280-brain-partial-house-overview',self.coverage)
        self.assertEqual(len(result['remainingHolds']),30)
        self.assertEqual(result['knownCurrentFixtureSourceHolds'],[])
        resolved=self.p['resolvedCurrentFixtureSourceHolds'][0]
        self.assertEqual(len(resolved['ids']),6)
        self.assertEqual(resolved['status'],'SOURCE_REVIEWED_TEMPERATURE_WITNESS_RUNTIME_HOLD')
        self.assertEqual(self.p['currentFixtureBaseSource']['publicEquivalentCommit'],'f37fa064569d70f5aecbf8b350542f663140503d')
        self.assertEqual(self.p['currentFixtureBaseSource']['status'],'EXACT_SOURCE_PREVIEW_RUNTIME_HOLD')
        self.assertTrue(self.p['publicFixtureEquivalentSource']['actualFinalPublicHeadAncestryRequired'])
        self.assertEqual(self.p['priorLabelFixtureEquivalentSource']['publicCommit'],'39283b1c91ac43efecc995bc742719db787be5aa');self.assertEqual(self.p['currentFixtureBaseSource']['privateReviewedCommit'],'c025bb4ca3d4a4b9ca90ebf077c1360739a0dcd1');self.assertEqual(self.p['currentFixtureBaseSource']['tree'],'eadf720faf351b6594a42de4e2d2b5627d12aa05')
        self.assertFalse(self.p['publicFixtureEquivalentSource']['runtimeVerified'])
        self.assertEqual(result['unitCurrentSourceRosterRequirement']['requiredFinalEntries'],542)
        hue=result['requiredSupplementalHueCoveragePending']
        self.assertEqual(len(hue),12)
        self.assertTrue(all(r['requiredForNormalGate'] and not r['legacyEquivalence'] and r['receiptContractStatus'].startswith('HOLD') for r in hue))
        self.assertTrue({r['id'] for r in hue}<=set(self.coverage))
        self.assertEqual(len(result['supplementalHueReceiptSourcePreview']['bindings']),12)
        self.assertFalse(result['supplementalHueReceiptSourcePreview']['runtimeVerified'])
        self.assertEqual((result['currentExecutions'],result['currentPhysicalIds']),(61,62))

    def test_supplemental_hue_distinct_source_binding_missing_or_foreign_receipts_denied(self):
        pairs=gate.supplemental_hue_coverage(self.p)
        self.assertEqual(len(pairs),12)
        for key,proof in pairs:
            self.assertEqual(self.coverage[key],{'job':'mobile-webkit','context':'current-app','sourceOrigin':'current','proofIds':[proof],'expectedMethodCount':None})
        for change in (
            lambda p:p['supplementalHueReceiptSourcePreview']['bindings'][0].update(checkerId='current-handoff-320-1280'),
            lambda p:p['supplementalHueReceiptSourcePreview']['bindings'][0]['argv'].append('--foreign'),
            lambda p:p['supplementalHueReceiptSourcePreview']['bindings'].pop(),
            lambda p:p['supplementalHueTelemetrySourcePreview']['normalOnlyToolOverride'].update(reviewedResolverCommit='f'*40),
            lambda p:p['supplementalHueTelemetrySourcePreview'].update(normalSourcePins=p['supplementalHueTelemetrySourcePreview']['rawFixtureSourcePins']),
            lambda p:p['supplementalHueReceiptSourcePreview'].update(sourceContractSHA256='f'*64),
            lambda p:p['supplementalHueReceiptSourcePreview'].update(labelSourceMapSHA256='f'*64),
            lambda p:p['supplementalHueReceiptSourcePreview'].update(currentCumulativeRawSourceMapSHA256='f'*64),
            lambda p:p['supplementalHueTelemetrySourcePreview'].update(currentCumulativeRawSourceMapSHA256='f'*64),
            lambda p:p['currentFixtureBaseSource'].update(tree='f'*40),
            lambda p:p['currentFixtureBaseSource'].update(publicEquivalentCommit='f'*40),
        ):
            mutated=copy.deepcopy(self.p);change(mutated)
            with self.assertRaises(ValueError):gate.supplemental_hue_coverage(mutated)
        for key,proof in pairs:
            for field,value in (('proofIds',['current-handoff-320-1280']),('context','archived-native'),('sourceOrigin','archive')):
                index=copy.deepcopy(self.index);next(r for r in index['entries'] if r['key']==key)[field]=value
                with self.assertRaises(ValueError):self.validate(index=index)
        index=copy.deepcopy(self.index);index['entries']=[r for r in index['entries'] if r['key']!=pairs[0][0]]
        with self.assertRaises(ValueError):self.validate(index=index)

    def test_private_context_pilot_workflow_exact_commit_opt_in_without_old_step_changes(self):
        import workflow_context as workflow
        preview=self.p['contextPilotSourcePreview']
        self.assertFalse(preview['actualGuardVariableChanged'] or preview['runtimeVerified'] or preview['normalGateAuthorized'] or preview['releaseAuthorized'])
        self.assertEqual(self.p['currentFixtureBaseSource']['publicEquivalentCommit'],'f37fa064569d70f5aecbf8b350542f663140503d')
        current=(gate.ROOT/'.github/workflows/ci.yml').read_bytes()
        roster=self.p['unitRosterQualificationSourcePreview']
        start_roster=current.index(b'      - name: Set up exact App Python for opt-in Unit roster qualification\n')
        end_roster=current.index(b'\n  container:\n',start_roster)
        appended=current[start_roster:end_roster];prior=current[:start_roster]+current[end_roster:]
        self.assertEqual(contract.hashlib.sha256(current).hexdigest(),roster['prospectiveWorkflowSHA256'])
        self.assertEqual(contract.hashlib.sha256(appended).hexdigest(),roster['appendedWorkflowBlockSHA256'])
        self.assertEqual(contract.hashlib.sha256(prior).hexdigest(),roster['previousPilotWorkflowSHA256'])
        full=workflow.parse_source(current);before=workflow.parse_source(prior)
        self.assertEqual({k:v for k,v in full.items() if k!='jobs'},{k:v for k,v in before.items() if k!='jobs'})
        self.assertEqual(list(full['jobs']),contract.JOB_IDS)
        self.assertEqual({k:v for k,v in full['jobs'].items() if k!='test'},{k:v for k,v in before['jobs'].items() if k!='test'})
        self.assertEqual({k:v for k,v in full['jobs']['test'].items() if k!='steps'},{k:v for k,v in before['jobs']['test'].items() if k!='steps'})
        roster_steps=full['jobs']['test']['steps'];prior_steps=before['jobs']['test']['steps'];self.assertEqual((len(prior_steps),len(roster_steps)),(15,19));self.assertEqual(roster_steps[:15],prior_steps)
        extra_roster=roster_steps[15:];self.assertEqual([x['id'] for x in extra_roster],['unit_roster_python','unit_roster_node','unit_roster_dependencies','unit_roster_qualification'])
        expected_guard="${{ !cancelled() && github.event_name == 'pull_request' && github.repository == 'GreenhillEfka/pilotsuite' && github.event.pull_request.head.repo.full_name == 'GreenhillEfka/pilotsuite' && vars.PILOTSUITE_UNIT_ROSTER_SHA == github.event.pull_request.head.sha && vars.PILOTSUITE_CONTEXT_PILOT_SHA != github.event.pull_request.head.sha }}"
        self.assertEqual(roster['workflowOptInGuard'],expected_guard);self.assertEqual(extra_roster[0]['if'],expected_guard)
        prior_outcomes=[]
        for step in extra_roster[1:]:
            prior_outcomes.append(extra_roster[len(prior_outcomes)]['id'])
            self.assertEqual(step['if'],expected_guard[:-3]+''.join(" && steps."+key+".outcome == 'success'" for key in prior_outcomes)+' }}')
        self.assertEqual(extra_roster[0]['with'],{'python-version':'3.14.11','architecture':'x64','check-latest':'false'})
        self.assertEqual(extra_roster[1]['with'],{'node-version':'24.24.0','architecture':'x64','check-latest':'false','package-manager-cache':'false'})
        self.assertEqual(extra_roster[2]['run'],'python -m pip install --disable-pip-version-check --no-cache-dir --requirement pilotsuite/requirements.txt PyYAML==6.0.3')
        launch_roster=extra_roster[3]['run'];self.assertEqual(extra_roster[3]['timeout-minutes'],'33');self.assertEqual(launch_roster.count('--qualify-roster'),1);self.assertNotIn('--run-pilot',launch_roster)
        self.assertIn('shutil.rmtree(root.name,dir_fd=parentfd)',launch_roster);self.assertIn('os.O_NOFOLLOW',launch_roster);self.assertIn('UNIT_ROSTER_PRIVATE_SCRATCH_CLEANUP_CONFIRMED',launch_roster);self.assertTrue(launch_roster.rstrip().endswith('exit 1'))
        self.assertIn('if [[ "$roster_child_returned" != 1 ]]',launch_roster);self.assertIn('HOLD_UNIT_ROSTER_PRIVATE_SCRATCH_RETAINED',launch_roster)
        self.assertLess(launch_roster.index('roster_child_returned=0'),launch_roster.index('--qualify-roster'));self.assertGreater(launch_roster.index('roster_child_returned=1'),launch_roster.index('[[ "$rc" == 0 ]]'))
        self.assertLess(launch_roster.index('assert canonical(handoff)==canonical(expected)'),launch_roster.index('os.fchmod(dirfd,0o700)'))
        self.assertIn("'--cleanup-run-id',run_id,'--cleanup-run-attempt',run_attempt",launch_roster)
        self.assertIn('start_new_session=True',launch_roster);self.assertIn('child.wait(timeout=32*60)',launch_roster);self.assertIn('assert result==1',launch_roster);self.assertIn('unit-roster-parent-exit.json',launch_roster)
        self.assertEqual(roster['cleanupHandoffSchema'],'pilotsuite-unit-roster-private-cleanup-handoff/1');self.assertTrue(roster['cleanupRequiresActualParentReturn']);self.assertTrue(roster['unsafeCleanupRetention'])
        self.assertEqual(roster['cleanupParentExitSchema'],'pilotsuite-unit-roster-parent-exit/2');self.assertTrue(roster['cleanupRequiresCompletionHeldHandoff'])
        supervisor=launch_roster.split("<<'PY' || rc=$?\n",1)[1].split('\nPY\n',1)[0];cleanup=launch_roster.split("<<'PY'\n",1)[1].split('\nPY\n',1)[0]
        self.assertLess(supervisor.index("absent(evidencefd,'unit-roster-cleanup-handoff.json')"),supervisor.index('subprocess.Popen'));self.assertLess(supervisor.index('assert result==1'),supervisor.index("handoff_raw,handoff,handoff_identity=document"));self.assertLess(supervisor.index("assert canonical(handoff)==canonical(expected)"),supervisor.index("fd=os.open('unit-roster-parent-exit.json'"))
        for field in ('heldHandoffSha256','heldHandoffIdentity','heldBaselineCaptureSha256','evidenceIdentity'):
            self.assertIn(field,supervisor);self.assertIn(field,cleanup)
        self.assertLess(cleanup.index('assert canonical(parent_exit)==canonical(expected_parent)'),cleanup.index('os.fchmod(dirfd,0o700)'));self.assertLess(cleanup.index('final_raw,_,final_identity=held_document'),cleanup.index('os.fchmod(dirfd,0o700)'))
        self.assertFalse(any('upload-artifact' in step.get('uses','') or step.get('continue-on-error') for step in extra_roster))
        self.assertFalse(any(roster[k] for k in ('actualGuardVariableChanged','runtimeVerified','normalGateAuthorized','releaseAuthorized','methodPlanQualified','rawEvidencePrinted','rawArtifactDelivery')))
        self.assertTrue(roster['actualOwnedTempCleanupRequired']);self.assertEqual(roster['registeredOwners'],{'legacyPythonDiscovery':337,'legacyNode':195,'currentPythonDiscovery':337,'currentNode':201,'opaqueCommandsNotMethods':4})
        current=prior
        # The private intermediate commit is provenance, not a required
        # object in a future full public checkout. Recover the exact prior
        # workflow bytes by removing just the four reviewed pilot steps.
        start=current.index(b'      - name: Set up exact App Python for opt-in context qualification\n')
        end=current.index(b'      - name: Check frontend syntax and selection model\n',start)
        original=current[:start]+current[end:]
        self.assertEqual(contract.hashlib.sha256(original).hexdigest(),preview['priorDraftWorkflowSHA256'])
        self.assertEqual(contract.hashlib.sha256(current).hexdigest(),preview['prospectiveWorkflowSHA256'])
        a=workflow.parse_source(original);b=workflow.parse_source(current)
        self.assertEqual({k:v for k,v in a.items() if k!='jobs'},{k:v for k,v in b.items() if k!='jobs'})
        self.assertEqual(list(a['jobs']),list(b['jobs']))
        for key in a['jobs']:
            if key!='test':self.assertEqual(a['jobs'][key],b['jobs'][key])
        old=a['jobs']['test']['steps'];new=b['jobs']['test']['steps'];self.assertEqual((len(old),len(new)),(11,15))
        self.assertEqual(old[:6],new[:6]);self.assertEqual(old[6:],new[10:])
        self.assertEqual({k:v for k,v in a['jobs']['test'].items() if k!='steps'},{k:v for k,v in b['jobs']['test'].items() if k!='steps'})
        extra=new[6:10]
        fixed_guard="${{ github.event_name == 'pull_request' && github.repository == 'GreenhillEfka/pilotsuite' && github.event.pull_request.head.repo.full_name == 'GreenhillEfka/pilotsuite' && vars.PILOTSUITE_CONTEXT_PILOT_SHA == github.event.pull_request.head.sha }}"
        self.assertEqual(preview['workflowOptInGuard'],fixed_guard)
        self.assertTrue(all(x['if']==fixed_guard and 'continue-on-error' not in x for x in extra))
        self.assertEqual(extra[0]['uses'],'actions/setup-python@v6');self.assertEqual(extra[0]['with'],{'python-version':'3.14.11','architecture':'x64','check-latest':'false'})
        self.assertEqual(extra[1]['uses'],'actions/setup-node@v6');self.assertEqual(extra[1]['with'],{'node-version':'24.24.0','architecture':'x64','check-latest':'false','package-manager-cache':'false'})
        self.assertEqual(extra[2]['run'],'python -m pip install --disable-pip-version-check --no-cache-dir --requirement pilotsuite/requirements.txt PyYAML==6.0.3')
        launch=extra[3]['run'];self.assertEqual(launch.count('--run-pilot'),1);self.assertNotIn('--check-qualification',launch)
        self.assertIn('/usr/bin/env -i PATH=',launch);self.assertIn('GIT_NO_LAZY_FETCH=1',launch);self.assertIn('/usr/bin/rmdir -- "$pilot_launch/home" "$pilot_launch/tmp" "$pilot_launch"',launch)
        self.assertIn('"$PILOT_SELECTED_SHA" == "$CANDIDATE_SHA"',launch);self.assertIn('"$PILOT_SELECTED_SHA" == "$PILOT_PR_HEAD_SHA"',launch)
        self.assertFalse(any('upload-artifact' in x.get('uses','') for x in extra))
        import context_pilot as pilot
        self.assertEqual([x['id'] for x in preview['fixedCases']],['legacy-version','legacy-panel','current-version','current-panel','archive-wiki','mixed-geometry'])
        self.assertEqual([x['id'] for x in preview['fixedCases']],list(pilot.CASES))
        mixed=preview['fixedCases'][-1];self.assertEqual(mixed['physicalContext'],'mixed-comparator');self.assertEqual(mixed['path'],pilot.GEOMETRY);self.assertEqual(mixed['ownerSHA256'],pilot.PINS[pilot.GEOMETRY]);self.assertEqual(mixed['sourceOrigin'],'current');self.assertEqual(mixed['manifestColumn'],'currentSha256');self.assertEqual(mixed['kind'],'node-test');self.assertEqual(mixed['requiredActualTerminals'],2)
        self.assertEqual(mixed['dependencyPins'],{path:{'sourceOrigin':origin,'sha256':pin} for path,(origin,pin) in pilot.MIXED_PINS.items()});self.assertTrue(mixed['fullCombinedInventoryBeforeAfterRequired']);self.assertEqual(mixed['archiveNativeTree'],self.p['archiveCustody']['nativeComparatorTree'])
        self.assertTrue(all(x['status'].startswith('HOLD') for x in preview['fixedCases']))
        self.assertFalse(any(x['id'] in self.coverage for x in preview['fixedCases']))
        self.assertEqual(sum(len(x['steps']) for x in a['jobs'].values()),93);self.assertEqual(sum(len(x['steps']) for x in b['jobs'].values()),97)

    def test_existing_official_six_exact_run_attempt_head_and_success(self):
        for field,value in [('run_attempt',self.attempt+1),('head_sha','c'*40),('run_id',self.run_id+1),('conclusion','failure'),('status','queued'),('id',102)]:
            rows=copy.deepcopy(self.jobs);rows[0][field]=value
            with self.assertRaises(ValueError):
                gate.official_binding(self.p,self.candidate,self.tree,self.run_id,self.attempt,self.needs,rows)
        needs=copy.deepcopy(self.needs);needs['browser']['result']='skipped'
        with self.assertRaises(ValueError):
            gate.official_binding(self.p,self.candidate,self.tree,self.run_id,self.attempt,needs,self.jobs)
        with self.assertRaises(ValueError):
            gate.official_binding(self.p,self.candidate,self.tree,self.run_id,self.attempt,self.needs,self.jobs[:-1])

    def test_partial_current_subset_duplicate_or_missing_proof_key_rejected(self):
        for change in ('missing','duplicate','physical'):
            index=copy.deepcopy(self.index)
            current=next(r for r in index['entries'] if r['key']=='current-handoff-320-1280')
            if change=='missing':index['entries'].remove(current)
            elif change=='duplicate':index['entries'][-1]=current
            else:current['proofIds']=current['proofIds'][:1]
            with self.assertRaises(ValueError):self.validate(index=index)

    def test_stale_wrong_context_and_archive_substitution_rejected(self):
        for field,value in [('context','current-app'),('sourceOrigin','current'),('sourceTree',self.tree),
                            ('runAttempt',self.attempt+1),('candidateCommit','c'*40),('jobId',101),
                            ('afterInventorySha256',digest('wrong custody'))]:
            index=copy.deepcopy(self.index)
            row=next(r for r in index['entries'] if r['key']=='mobile-webkit:ordinary-11:015')
            row[field]=value
            with self.assertRaises(ValueError):self.validate(index=index)
        index=copy.deepcopy(self.index);index['binding']['runAttempt']=True
        with self.assertRaises(ValueError):self.validate(index=index)

    def test_no_actual_failure_skip_timeout_signal_or_cleanup_waiver(self):
        for field,value in [('exitCode',1),('exitCode',False),('signal','SIGTERM'),('skipCount',1),('timedOut',True),('cleanupConfirmed',False),('rawLogSha256','0'*64)]:
            index=copy.deepcopy(self.index);index['entries'][0][field]=value
            with self.assertRaises(ValueError):self.validate(index=index)
        index=copy.deepcopy(self.index);next(r for r in index['entries'] if r['key']==gate.ordinary_context.SETUP)['actualMethodCount']=1
        with self.assertRaises(ValueError):self.validate(index=index)

    def test_exact_external_seals_and_no_inert_unit_credit(self):
        seals=dict(self.seals);seals.pop(next(iter(seals)))
        with self.assertRaises(ValueError):self.validate(seals=seals)
        seals=dict(self.seals);keys=list(seals);seals[keys[0]]=seals[keys[1]]
        with self.assertRaises(ValueError):self.validate(seals=seals)
        for field,value in [('failed',1),('held',1),('commandsHeld',1),('knownHistoricalDiagnosticRed',0),('normalGateAuthorized',True)]:
            unit={**self.unit,field:value}
            with self.assertRaises(ValueError):self.validate(unit=unit)
        raw=json.dumps(self.index).encode()
        with self.assertRaises(ValueError):
            gate.verify_index_structure(self.p,self.binding,raw,digest('stale'),self.seals,self.unit,self.unit_manifest,self.seals[gate.UNIT])
        with self.assertRaises(ValueError):gate.decode(b'{"schema":1,"schema":2}')

    def test_actual_local_preview_cannot_qualify_full_source(self):
        with self.assertRaises((ValueError, OSError)):
            gate.verify_local_source(self.p,self.candidate,self.tree)

    def test_private_fixture_source_never_enters_actual_runtime_custody(self):
        unknown=copy.deepcopy(self.p)
        unknown['currentFixtureBaseSource'].update(publicEquivalentCommit=None,status='EXACT_PRIVATE_SOURCE_PREVIEW_PUBLIC_EQUIVALENCE_RUNTIME_HOLD')
        with patch.object(gate,'exact_semantic'),patch.object(gate.custody,'qualified_repo') as bound,patch.object(gate.subprocess,'run') as proc:
            with self.assertRaisesRegex(ValueError,'HOLD_PUBLIC_FIXTURE_EQUIVALENCE_UNVERIFIED'):
                gate.verify_local_source(unknown,self.candidate,self.tree)
            bound.assert_not_called();proc.assert_not_called()
        # Even the verified public source reference cannot substitute for
        # actual final candidate ancestry. No actual source materialization
        # or workflow verification occurs for this synthetic negative.
        import types
        with patch.object(gate.custody,'qualified_repo',side_effect=ValueError('HOLD_METADATA')) as qualify,patch.object(gate.custody,'git') as reader,patch.object(gate.custody,'commit_tree') as commit,patch.object(gate.contract,'verify_source') as source,patch.object(gate.subprocess,'run') as proc:
            with self.assertRaisesRegex(ValueError,'HOLD_METADATA'):gate.verify_local_source(self.p,self.candidate,self.tree)
            qualify.assert_called_once()
            for forbidden in (reader,commit,source,proc):forbidden.assert_not_called()
        with patch.object(gate.custody,'qualified_repo'),patch.object(gate.custody,'git',return_value=(self.candidate+'\n').encode()),patch.object(gate.custody,'commit_tree',return_value=self.tree),patch.object(gate.contract,'verify_source'),patch.object(gate.subprocess,'run',side_effect=[types.SimpleNamespace(returncode=n) for n in (0,0,1)]) as proc,patch.object(gate,'verify_app_workflow_source') as workflow:
            with self.assertRaises(ValueError):gate.verify_local_source(self.p,self.candidate,self.tree)
            self.assertEqual(proc.call_count,3)
            first=proc.call_args_list[0];self.assertIn('--no-ext-diff',first.args[0]);self.assertIn('--no-textconv',first.args[0])
            self.assertEqual(first.kwargs['env'],gate.custody.local_git_environment())
            self.assertEqual(proc.call_args.args[0][-2:],[self.p['currentFixtureBaseSource']['publicEquivalentCommit'],self.candidate])
            workflow.assert_not_called()


if __name__ == '__main__':
    unittest.main()

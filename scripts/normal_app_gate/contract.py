#!/usr/bin/env python3
"""Source-only normal App transition contract. A component subset is never a full gate."""
import argparse,collections,hashlib,json,re,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
MANIFEST=Path(__file__).with_name('semantic-contract.json')
ORDINARY=Path(__file__).with_name('ordinary-occurrences.json')
SHA='8a5358cad4f4862c1435437a927b0f73c1952e542eeb43b451d76a3157033eae'
JOB_IDS=['test','container','browser','mobile-webkit','source','protocol']
CONTEXTS={'current-app','archived-native','mixed-comparator'}

def require(value):
    if not value:raise ValueError('normal semantic contract mismatch')

def strict(pairs):
    d=dict(pairs);require(len(d)==len(pairs));return d

def load():
    raw=MANIFEST.read_bytes();require(hashlib.sha256(raw).hexdigest()==SHA)
    p=json.loads(raw,object_pairs_hook=strict)
    require(p['schema']=='pilotsuite-normal-app-semantic-contract/1' and p['status']=='SOURCE_PREVIEW_NOT_NORMAL_RELEASE_GATE' and p['requiredJobIds']==JOB_IDS)
    rows=p['legacyIdentities'];ids={r['identity']:r for r in rows};require(len(rows)==len(ids)==215)
    require(collections.Counter(r['step'] for r in rows)=={11:1,14:35,15:177,19:2})
    require(collections.Counter(r['retiredPremise'] for r in rows)=={None:90,'ONE_APP_NO_SECOND_LOGIN':124,'NATIVE_HANDOFF_TOPOLOGY_RETIRED':1})
    current={x['id']:x for x in p['currentExecutions']};retained={x['id']:x for x in p['retainedComponents']}
    require(len(current)==len(p['currentExecutions'])==61 and len(retained)==len(p['retainedComponents'])==90 and not set(current)&set(retained))
    require(sum(len(x['currentCaseIds']) for x in current.values())==62)
    supplemental=p['supplementalCurrentCoverage']
    require(len(supplemental)==1 and supplemental[0]['id']=='current-1280-brain-partial-house-overview' and supplemental[0]['currentCaseIds']==['1280:--brain-partial --house-overview'] and supplemental[0]['status']=='SOURCE_READY_RUNTIME_HOLD_NOT_EQUIVALENCE')
    require(set(supplemental[0]['remainingHoldIds'])=={'HOUSE-PARITY','BRAIN-ACTIVE-PATHS'})
    extra_ids={r['id'] for r in supplemental};extra_cases={i for r in supplemental for i in r['currentCaseIds']}
    require(extra_ids<=set(current) and all(current[r['id']]['currentCaseIds']==r['currentCaseIds'] for r in supplemental))
    require(collections.Counter(x['executionContext'] for x in retained.values())=={'current-app':9,'archived-native':26,'mixed-comparator':55})
    require(collections.Counter(x['executionContext'] for x in retained.values() if x['identity'].startswith('step15:'))=={'current-app':6,'archived-native':24,'mixed-comparator':55})
    require(len(p['remainingHolds'])==30 and set(p['unconfirmedCurrentProofContractIds'])==set(p['remainingHolds'])-{'NATIVE-COMPONENT-UNCHANGED'})
    for r in rows:
        wanted=set(current) if r['retiredPremise'] else set(retained)
        require(r['historicalBody']=='PRESERVE_NO_SKIP' and r['executionIds'] and set(r['executionIds'])<=wanted and r['remainingHoldIds'] and set(r['remainingHoldIds'])<=p['remainingHolds'].keys())
        if not r['retiredPremise']:
            require(len(r['executionIds'])==1 and retained[r['executionIds'][0]]['identity']==r['identity'])
        else:
            require(r['currentCaseIds'] and set(r['currentCaseIds'])<={case for eid in r['executionIds'] for case in current[eid]['currentCaseIds']})
    require({eid for r in rows for eid in r['executionIds']}==(set(current)-extra_ids)|set(retained))
    require({case for r in rows for case in r['currentCaseIds']}=={case for r in current.values() for case in r['currentCaseIds']}-extra_cases)
    require({r['id'] for r in current.values() if r.get('sourceRequalificationStatus')=='V13_EXACT_DIAGNOSTIC_SOURCE_REVIEWED_RUNTIME_HOLD'}==set(p['v13SelectedCurrentSourceIds']) and len(p['v13SelectedCurrentSourceIds'])==12)
    require(all(r['sourceRequalificationStatus'] in ('V13_EXACT_DIAGNOSTIC_SOURCE_REVIEWED_RUNTIME_HOLD','V13_CURRENT_SOURCE_REQUALIFICATION_HOLD') for r in current.values()))
    require(all(re.fullmatch(r'[0-9a-f]{64}',r['scriptSHA256']) and r['executionContext'] in CONTEXTS and r['script'] in r['argv'] for r in retained.values()))
    require(len(p['additionalMobileSteps'])==19)
    ordinary=load_ordinary(p)
    require(len(p['currentModeAdditionsPending'])==3)
    # Reviewed exact six-mode local Temperature module witness fixes the
    # previous source-only routing gap, not an actual runtime receipt.
    require(p['knownCurrentFixtureSourceHolds']==[])
    resolved=p['resolvedCurrentFixtureSourceHolds'];require(len(resolved)==1 and resolved[0]['status']=='SOURCE_REVIEWED_TEMPERATURE_WITNESS_RUNTIME_HOLD')
    prior={f'current-{w}-current-mini-stock' for w in (320,1280)}|{f'current-{w}-brain-effect-switch-current-mini-stock' for w in (320,1280)}
    labels={'current-1280-zone-label-original-current-mini-stock','current-1280-zone-label-save-current-mini-stock'}
    require(set(resolved[0]['previousHold']['ids'])==prior and resolved[0]['previousHold']['status']=='HOLD_CURRENT_MINI_TEMPERATURE_HISTORY_MODULE_ROUTE_SOURCE_REVIEW')
    require(set(resolved[0]['ids'])==prior|labels and len(resolved[0]['ids'])==6)
    require(all(current[i]['sourceRequalificationStatus']=='V13_CURRENT_SOURCE_REQUALIFICATION_HOLD' and current[i]['receiptContractStatus'].startswith('HOLD') for i in resolved[0]['ids']))
    unit=p['unitCurrentSourceRosterRequirement'];require(unit['protectedPriorManifestEntries']==537 and unit['requiredFinalEntries']==542 and len(set(unit['newCurrentEntryPaths']))==5 and unit['status'].startswith('HOLD'))
    # Hue's new twelve current-width journeys are additional required proof,
    # never legacy equivalence, and never an already verified current receipt.
    hue=p['requiredSupplementalHueCoveragePending'];modes=('--scene-hue-activate','--scene-hue-aftercheck','--scene-hue-aftercheck-stale','--scene-hue-aftercheck-malformed','--scene-hue-aftercheck-revoked','--hue-original-device')
    expected_hue={(w,m) for w in (320,1280) for m in modes}
    require(len(hue)==12 and {(r['width'],r['mode']) for r in hue}==expected_hue)
    require(all(r['id']==f"current-{r['width']}-{r['mode'][2:]}-current-mini-stock" and r['requiredArgs']==['--main-app',r['mode'],'--current-mini-stock'] and r['requiredForNormalGate'] is True and r['legacyEquivalence'] is False and r['receiptContractStatus']=='HOLD_HUE_SUPPLEMENTAL_STRICT_PROOF_SCHEMA_AND_QUALIFIED_RUNTIME' for r in hue))
    require(not {r['id'] for r in hue}&(set(current)|set(retained)))
    require(p['ordinaryOccurrenceCounts']=={'mobile-webkit':69,'browser':18,'protocol':118,'webkitSetupMethods':2,'nativeRecorderMethods':2})
    require(p['status']=='SOURCE_PREVIEW_NOT_NORMAL_RELEASE_GATE' and all(x['receiptContractStatus'].startswith('HOLD') for x in current.values()))
    a=p['archiveCustody'];require(a['archiveCommit']=='6afcf3a2e47b0e628ff87d8761f41c8edcd399b3' and a['archiveTree']=='f72bd8ad9b3d85697ab723425037af64d375ba1a' and a['nativeComparatorTree']=='e1bbd2dd339f15c5360abead2e58590e87a30429')
    return p

def retain_roster(p,raw,context):
    require(context in CONTEXTS and hashlib.sha256(raw).hexdigest()==p['runnerRosterSHA256'])
    names=raw.decode('ascii').splitlines()
    expected=[r['identity'].split(':',1)[1] for r in p['legacyIdentities'] if r['step']==15]
    require(names==expected and len(names)==len(set(names))==177)
    kept={r['identity'].split(':',1)[1] for r in p['retainedComponents'] if r['identity'].startswith('step15:') and r['executionContext']==context}
    filtered=[n for n in names if n in kept];require(len(filtered)==len(kept));return filtered

def load_ordinary(p):
    raw=ORDINARY.read_bytes();require(hashlib.sha256(raw).hexdigest()==p['ordinaryOccurrencesSHA256'])
    o=json.loads(raw,object_pairs_hook=strict)
    require(o['schema']=='pilotsuite-ordinary-source-occurrences/1' and o['status']=='SOURCE_ONLY_COLLECTORS_AND_RUNTIME_HOLD')
    require(o['ordinaryWorkflowSHA256']==p['ordinaryWorkflowSHA256'] and o['originCommit']==p['fixturePreviewBaseCommit'])
    rows=o['occurrences'];require(len(rows)==len({r['id'] for r in rows})==205)
    require(collections.Counter(r['job'] for r in rows)=={'mobile-webkit':69,'browser':18,'protocol':118})
    expected={'mobile-webkit':{'current-app':15,'mixed-comparator':11,'archived-native':43},
              'browser':{'current-app':17,'archived-native':1},
              'protocol':{'current-app':2,'mixed-comparator':5,'archived-native':111}}
    require(all(collections.Counter(r['executionContext'] for r in rows if r['job']==job)==counts for job,counts in expected.items()))
    require(collections.Counter(r['coreVersion'] for r in rows if r['job']=='protocol')=={'2026.9.3':1,'2026.12.2':70,'2026.12.3':47})
    require(sum(len(r.get('requiredMethods',[])) for r in rows)==2)
    require(len(o['webkitSetup']['requiredMethods'])==2 and o['webkitSetup']['executionContext']=='archived-native')
    require(all(r['status']=='HOLD_EXACT_CONTEXT_AND_TERMINAL_RECEIPT' and r['script'] in r['sourcePins'] and
                r['sourceOrigin']==('archive' if r['executionContext']=='archived-native' else 'current') for r in rows))
    require(all(r['artifactDelivery'] is False for r in rows))
    return o


def repo_git(*args,data=None):
    from archive_git_context import local_git_environment
    return subprocess.check_output(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),*args],env=local_git_environment(),input=data,stderr=subprocess.PIPE)


def git(tree,path):
    require(re.fullmatch('[a-f0-9]{40}',tree))
    return repo_git('show',tree+':'+path)


def pin_sets(p):
    # The same path may have a different exact version in current vs archive.
    # Never overwrite a contradictory pin inside one origin.
    current,archived={},{}
    def merge(target,values):
        for path,digest in values.items():
            require(re.fullmatch(r'[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*',path) and
                    not any(x in ('.','..','.git') for x in path.split('/')) and re.fullmatch('[a-f0-9]{64}',digest))
            require(path not in target or target[path]==digest)
            target[path]=digest
    merge(current,p['sharedDirectFixturePins'])
    roster=p['unitRosterQualificationSourcePreview']
    require(roster['status']=='SOURCE_PREVIEW_ACTUAL_ROSTER_REVIEW_REQUIRED_NOT_PLAN_OR_GATE' and roster['schema']=='pilotsuite-unit-method-roster-qualification/1')
    require(all(roster[k] is False for k in ('actualGuardVariableChanged','runtimeVerified','normalGateAuthorized','releaseAuthorized','methodPlanQualified','rawEvidencePrinted','rawArtifactDelivery')))
    require(roster['cleanupHandoffSchema']=='pilotsuite-unit-roster-private-cleanup-handoff/1' and roster['cleanupParentExitSchema']=='pilotsuite-unit-roster-parent-exit/2' and all(roster[k] is True for k in ('cleanupRequiresActualParentReturn','cleanupRequiresCompletionHeldHandoff','unsafeCleanupRetention')))
    require(set(roster['sourcePins'])=={'scripts/normal_app_gate/'+name for name in ('unit_baseline_capture.py','unit_baseline_node.cjs','test_unit_baseline_capture.py','unit_baseline_qualification.py','test_unit_baseline_qualification.py')})
    merge(current,roster['sourcePins'])
    for row in p['currentExecutions']:merge(current,row['sourcePins'])
    for row in p['retainedComponents']:
        target=archived if row['executionContext']=='archived-native' else current
        merge(target,{row['script']:row['scriptSHA256']})
        if 'childFixture' in row:merge(target,{row['childFixture']['path']:row['childFixture']['sha256']})
    o=load_ordinary(p)
    for row in [*o['occurrences'],o['webkitSetup'],*o['sourcePrerequisites'],*o['sourceQualityCommands']]:
        merge(archived if row['sourceOrigin']=='archive' else current,row['sourcePins'])
    merge(current,o['supportPins']['current']);merge(archived,o['supportPins']['archive'])
    require({'current':len(current),'archive':len(archived)}==p['sourcePinCounts'])
    return current,archived


def check_blob_pins(tree,pins):
    require(re.fullmatch('[a-f0-9]{40}',tree))
    # A single bounded local Git batch avoids hundreds of redundant process
    # launches per custody check. Exact distinct path, type, byte count and
    # SHA are still checked, and no lazy fetch or replace-ref is used.
    names=sorted(pins)
    raw=repo_git('cat-file','--batch',data=''.join(tree+':'+name+'\n' for name in names).encode('ascii'))
    offset=0
    for name in names:
        end=raw.find(b'\n',offset);require(end>offset)
        fields=raw[offset:end].split();require(len(fields)==3 and re.fullmatch(rb'[a-f0-9]{40}',fields[0]) and fields[1]==b'blob' and fields[2].isdigit())
        size=int(fields[2]);offset=end+1;require(0<=size<=32*1024*1024 and offset+size<len(raw) and raw[offset+size:offset+size+1]==b'\n')
        content=raw[offset:offset+size];offset+=size+1
        require(hashlib.sha1(f'blob {size}\0'.encode('ascii')+content).hexdigest()==fields[0].decode('ascii'))
        require(hashlib.sha256(content).hexdigest()==pins[name])
    require(offset==len(raw))


def verify_source(p,tree):
    require(re.fullmatch('[a-f0-9]{40}',tree) and repo_git('cat-file','-t',tree)==b'tree\n')
    archive=p['archiveCustody']['archiveCommit'];archive_tree=p['archiveCustody']['archiveTree']
    require(repo_git('rev-parse',archive+'^{tree}').decode('ascii').strip()==archive_tree)
    origin=p['fixturePreviewBaseCommit'];require(repo_git('rev-parse',origin+'^{tree}').decode('ascii').strip()==p['fixturePreviewBaseTree'])
    current_base=p['currentFixtureBaseSource']
    # Source-only preview may be a reviewed private fixture tree not yet
    # published. Never pretend that the private commit is a public equivalent.
    if current_base['publicEquivalentCommit'] is None:
        require(current_base['status']=='EXACT_PRIVATE_SOURCE_PREVIEW_PUBLIC_EQUIVALENCE_RUNTIME_HOLD')
        fixture_commit=current_base['privateReviewedCommit']
    else:
        require(current_base['status']=='EXACT_SOURCE_PREVIEW_RUNTIME_HOLD')
        fixture_commit=current_base['publicEquivalentCommit']
        binding=p['publicFixtureEquivalentSource']
        require(binding['publicCommit']==fixture_commit and binding['privateReviewedCommit']==current_base['privateReviewedCommit']
                and binding['tree']==current_base['tree'] and binding['appTree']==p['appTree']
                and binding['actualFinalPublicHeadAncestryRequired'] is True and binding['runtimeVerified'] is False)
        require(repo_git('rev-parse',fixture_commit+'^').decode('ascii').strip()==binding['publicParent'])
    require(type(fixture_commit) is str and re.fullmatch('[a-f0-9]{40}',fixture_commit))
    require(repo_git('cat-file','-t',fixture_commit)==b'commit\n')
    require(repo_git('rev-parse',fixture_commit+'^{tree}').decode('ascii').strip()==current_base['tree'])
    require(repo_git('rev-parse',fixture_commit+':pilotsuite').decode('ascii').strip()==p['appTree'])
    require(hashlib.sha256(git(origin,'.github/workflows/ci.yml')).hexdigest()==p['ordinaryWorkflowSHA256'])
    require(git(tree,'scripts/normal_app_gate/semantic-contract.json')==MANIFEST.read_bytes())
    require(git(tree,'scripts/normal_app_gate/ordinary-occurrences.json')==ORDINARY.read_bytes())
    current,archived=pin_sets(p)
    check_blob_pins(tree,current);check_blob_pins(archive,archived)
    app_tree=repo_git('rev-parse',tree+':pilotsuite').decode('ascii').strip()
    require(app_tree==p['appTree'])
    return len(current)+len(archived)

def blockers(p,tree):
    # This gate preview deliberately has no release-authority or fabricated
    # positive normal-gate verdict while semantic/context prerequisites remain.
    out=[]
    listing=repo_git('ls-tree',tree,'--','custom_components','hacs.json')
    if listing:out.append('APP_ONLY_ROOT_RETIREMENT')
    try:
        intent=json.loads(git(tree,'docs/RELEASE_INTENT.json'),object_pairs_hook=strict)
        if intent.get('schema')!='pilotsuite-release-intent/2' or intent.get('target')!='app-only':out.append('SCHEMA2_EXACT_PUBLIC_APP_INTENT')
    except (ValueError,subprocess.CalledProcessError):out.append('SCHEMA2_EXACT_PUBLIC_APP_INTENT')
    if b'pilotsuite-native-installable' in git(tree,'.github/workflows/ci.yml'):out.append('NO_NATIVE_INSTALLABLE_UPLOAD')
    out.append('APP_ONLY_PRIVATE_WORKFLOW_CONTEXT_AND_ACTUAL_COLLECTOR_QUALIFICATION_HOLD')
    out.append('ORDINARY_FIVE_SCREENSHOT_CONTEXT_QUALIFIED_CAPTURE_OUTPUT_CUSTODY_AND_EXISTING_UX_SINK_HOLD')
    out.append('FIXED_CONTEXT_PILOT_SOURCE_ONLY_FINAL_PUBLIC_EQUIVALENCE_QUALIFIED_ACTUAL_PROCESS_CUSTODY_HOLD')
    out.extend(['FULL_NONSHALLOW_SOURCE_CUSTODY','ARCHIVED_NATIVE_SOURCE_AND_TEST_CONTEXT_CUSTODY','EXACT_CURRENT_AND_HISTORICAL_RECEIPT_COVERAGE','ORDINARY_205_OCCURRENCE_AND_SETUP_METHOD_RECEIPTS','UNIT_OCCURRENCE_PRODUCER_AND_AGGREGATE_HOLD','CURRENT_APP_OWNED_SOURCE_QUALITY_RECEIPTS'])
    out.extend(p['unconfirmedCurrentProofContractIds'])
    out.extend('CURRENT_RECEIPT_SCHEMA:'+r['id'] for r in p['currentExecutions'] if r['receiptContractStatus'].startswith('HOLD'))
    out.extend('CURRENT_MODE_PENDING:'+m for m in p['currentModeAdditionsPending'])
    out.extend('CURRENT_FIXTURE_SOURCE_HOLD:'+i for r in p['knownCurrentFixtureSourceHolds'] for i in r['ids'])
    if p['currentFixtureBaseSource']['publicEquivalentCommit'] is None:out.append('CURRENT_FIXTURE_PUBLIC_EQUIVALENCE_UNVERIFIED')
    else:out.append('CURRENT_FIXTURE_PUBLIC_EQUIVALENCE_BOUND_FINAL_PUBLIC_HEAD_ANCESTRY_QUALIFIED_RUNTIME_HOLD')
    out.extend('CURRENT_REQUIRED_HUE_SUPPLEMENTAL_PROOF:'+r['id'] for r in p['requiredSupplementalHueCoveragePending'])
    out.append('CURRENT_FAMILY_7B39_LABEL_PUBLIC_FIXTURE_SOURCE_BOUND_ACTUAL_RECEIPTS_AND_FINAL_PUBLIC_HEAD_ANCESTRY_HOLD')
    out.append('UNIT_CURRENT_542_ENTRY_MANIFEST_AND_ACTUAL_OCCURRENCE_HOLD')
    out.extend('ADDITIONAL_MOBILE_STEP:'+r['name'] for r in p['additionalMobileSteps'])
    return out

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    modes=parser.add_mutually_exclusive_group(required=True)
    modes.add_argument('--retained-roster',choices=sorted(CONTEXTS))
    modes.add_argument('--verify-source',metavar='TREE')
    modes.add_argument('--require-normal-ready',metavar='TREE')
    args=parser.parse_args()
    try:
        p=load()
        if args.retained_roster:
            for n in retain_roster(p,sys.stdin.buffer.read(),args.retained_roster):print(n)
            return 0
        tree=args.verify_source or args.require_normal_ready;count=verify_source(p,tree)
        if args.verify_source:
            print(f'SOURCE CONTRACT only: {count} exact pinned files, 215 stable identities, 61 current executions/62 width IDs (one supplemental),90 retained and 205 supplemental commands. Not release acceptance.')
            return 0
        print('NORMAL GATE HOLD: required current and retained historical receipt equivalence not complete.')
        for name in blockers(p,tree):print('[normal-hold] '+name)
        return 1
    except (ValueError,KeyError,TypeError,UnicodeError,OSError,subprocess.CalledProcessError):
        print('HOLD: exact normal semantic source/roster contract not verified.',file=sys.stderr)
        return 1

if __name__=='__main__':raise SystemExit(main())

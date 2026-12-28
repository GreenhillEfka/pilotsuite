#!/usr/bin/env python3
"""Outer normal-gate source preflight only, never a release authorizer.

Reuse existing component manifests, official exact job validator and unit
verifier. The common qualified collector still owns actual process/receipt
production and independently verified raw seals. No child is executed here.
"""
import argparse
import collections
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys

import contract
import custody
import ordinary_context

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from app_release_intent import JOBS, checked_jobs, verify_app_workflow_source  # existing official guards

HEX = re.compile(r'[a-f0-9]{64}')
OID = re.compile(r'[a-f0-9]{40}')
UNIT = 'test:qualified-unit-bundle'
CONTAINER = 'container:existing-official-job'
SOURCE = 'source:existing-official-job'
SCHEMA = 'pilotsuite-normal-outer-receipt-index/1'
ENTRY_FIELDS = {'key','job','jobId','runId','runAttempt','candidateCommit','candidateTree','appTree','appGeneration',
                'archiveCommit','archiveTree','archiveNativeTree','sourceTree','context','sourceOrigin','proofIds',
                'expectedMethodCount','actualMethodCount','beforeInventorySha256','afterInventorySha256',
                'componentSealSha256','rawLogSha256','exitCode','signal','timedOut','skipCount','cleanupConfirmed'}
BINDING_FIELDS = {'runId','runAttempt','candidateCommit','candidateTree','appTree','appGeneration',
                  'archiveCommit','archiveTree','archiveNativeTree','semanticSha256','ordinarySha256','jobIds'}
INDEX_FIELDS = {'schema','binding','entries','unitSealSha256','unitManifestSha256'}


def require(ok):
    if not ok:
        raise ValueError('HOLD_NORMAL_OUTER_INTEGRITY')


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def hex64(value):
    return type(value) is str and HEX.fullmatch(value) and value != '0' * 64


def oid(value):
    return type(value) is str and OID.fullmatch(value) and value != '0' * 40


def exact_semantic(p):
    require(p == contract.load() and list(JOBS) == contract.JOB_IDS)


def supplemental_hue_coverage(p):
    """Twelve distinct source-bound obligations; never actual Hue proof."""
    import current_hue_supplemental_receipts as hue
    preview = p['supplementalHueReceiptSourcePreview']
    overlay = p['supplementalHueTelemetrySourcePreview']
    base = p['currentFixtureBaseSource']
    raw = (ROOT / 'scripts/normal_app_gate/current-hue-supplemental-proof-contract.json').read_bytes()
    require(sha(raw) == preview['sourceContractSHA256'] == hue.CONTRACT_SHA)
    source, by = hue.load_contract(raw)
    require(preview['status']=='EXACT_PRIVATE_HUE_SUPPLEMENTAL_SOURCE_SHAPES_PUBLIC_FIXTURE_EQUIVALENCE_BOUND_FINAL_HEAD_ANCESTRY_QUALIFIED_RUNTIME_HOLD'
            and preview['runtimeVerified'] is False and preview['normalGateAuthorized'] is False and preview['releaseAuthorized'] is False)
    require(preview['privateReviewedCommit']==source['materializedFixtureCommit']==overlay['privateReviewedCommit']==base['privateReviewedCommit']
            and preview['tree']==source['materializedFixtureTree']==overlay['tree']==base['tree'])
    require(preview['publicFixtureEquivalentCommit']==base['publicEquivalentCommit']
            ==p['publicFixtureEquivalentSource']['publicCommit'] and base['status']=='EXACT_SOURCE_PREVIEW_RUNTIME_HOLD')
    require(source['app']['tree']==p['appTree'] and source['app']['generation']==p['appGeneration'])
    require(source['postTelemetryPinOverlaySHA256']==preview['sourcePinOverlaySHA256']==overlay['sourcePinOverlaySHA256'])
    require(source['materializedPinMapSHA256']==preview['currentCumulativeRawSourceMapSHA256']==overlay['currentCumulativeRawSourceMapSHA256']==p['publicFixtureEquivalentSource']['sourceMapSHA256'])
    require(source['previousLabelMaterializedFixture']['sourceMapSHA256']==preview['labelSourceMapSHA256']==overlay['labelSourceMapSHA256'])
    require(preview['labPrerequisite']==source['labPrerequisite'])
    raw_pins={k:v['sha256'] for k,v in source['sourceFixturePins'].items()}
    normal_pins=overlay['normalSourcePins']
    require(raw_pins==overlay['rawFixtureSourcePins'] and len(raw_pins)==13 and set(raw_pins)==set(normal_pins))
    require(preview['rawFixturePinsSHA256']==sha(hue.shared.canonical(raw_pins)) and preview['normalSourcePinsSHA256']==sha(hue.shared.canonical(normal_pins)))
    override=overlay['normalOnlyToolOverride'];path=override['path']
    require(path=='scripts/check_app_direct_lab.cjs' and {k for k in raw_pins if raw_pins[k]!=normal_pins[k]}=={path}
            and override['rawFixtureSHA256']==raw_pins[path] and override['normalSHA256']==normal_pins[path]
            and override['reviewedResolverCommit']=='55de47853d3d3e8da293498af107c7e9477e353b'
            and override['reviewedResolverTree']=='1b9d63709f2481d2e0dba5a43e68997dc9954ec6')
    require(all(p['sharedDirectFixturePins'][k]==v for k,v in normal_pins.items()))
    checker_paths=('current-hue-supplemental-inert-specimens.json','current-hue-supplemental-proof-contract.json',
                   'current_hue_supplemental_receipts.py','test_current_hue_supplemental_receipts.py')
    require(preview['sourceCheckerPins']=={f'scripts/normal_app_gate/{k}':sha((ROOT/'scripts/normal_app_gate'/k).read_bytes()) for k in checker_paths})
    bindings=[];pairs=[]
    for row in p['requiredSupplementalHueCoveragePending']:
        width,mode=row['width'],row['mode'];require(type(width) is int and width in hue.WIDTHS and mode in hue.MODES)
        ident=hue.identity(width,mode);spec=by[ident]
        require(row['id']==f"current-{width}-{mode[2:]}-current-mini-stock" and row['requiredForNormalGate'] is True
                and row['legacyEquivalence'] is False and row['receiptContractStatus'].startswith('HOLD')
                and row['requiredArgs']==spec['argv'][-3:] and spec['argv']==hue.argv(width,mode)
                and spec['status']=='SUPPLEMENTAL_RUNTIME_HOLD')
        bindings.append({'outerId':row['id'],'checkerId':ident,'width':width,'mode':mode,'argv':spec['argv'],
                         'status':'HOLD_QUALIFIED_ACTUAL_HUE_RUNTIME_RECEIPT'})
        pairs.append((row['id'],ident))
    require(hue.shared.exact_typed(preview['bindings'],bindings))
    require(len(pairs)==len({a for a,_ in pairs})==len({b for _,b in pairs})==12 and {b for _,b in pairs}==set(by))
    old={r['id'] for r in [*p['currentExecutions'],*p['retainedComponents']]}
    require(not old&({a for a,_ in pairs}|{b for _,b in pairs}))
    return tuple(pairs)


def required_coverage(p):
    """One unique outer key per existing component; never derive method IDs."""
    exact_semantic(p)
    ordinary = contract.load_ordinary(p)
    rows = {}
    def add(key, job, context, origin, proof_ids=(), method_count=None):
        require(key not in rows and job in JOBS)
        rows[key] = {'job': job, 'context': context, 'sourceOrigin': origin,
                     'proofIds': list(proof_ids), 'expectedMethodCount': method_count}
    for key, row in ordinary_context.describe_all(p).items():
        job = row['job'] or 'mobile-webkit'  # four existing source prerequisites
        methods = row['requiredMethods']
        add(key, job, row['context'], row['sourceOrigin'], methods, len(methods) if methods else None)
    for row in ordinary['sourceQualityCommands']:
        add(row['id'], 'test', row['executionContext'], row['sourceOrigin'], method_count=row.get('expectedMethods'))
    for row in p['retainedComponents']:
        context = row['executionContext']
        add(row['id'], 'mobile-webkit', context, 'archive' if context == 'archived-native' else 'current', [row['identity']])
    for row in p['currentExecutions']:
        require(row['receiptContractStatus'].startswith('HOLD'))
        add(row['id'], 'mobile-webkit', 'current-app', 'current', row['currentCaseIds'])
    for key, checker_id in supplemental_hue_coverage(p):
        add(key, 'mobile-webkit', 'current-app', 'current', [checker_id])
    # The existing unit verifier owns actual method/cardinality and opaque
    # command union. Container and reproducible-source keep their original
    # job-level evidence, not synthetic product/component method identities.
    add(UNIT, 'test', 'unit-paired-aggregate', 'paired')
    add(CONTAINER, 'container', 'current-checkout', 'current')
    add(SOURCE, 'source', 'current-checkout', 'current')
    require(len(p['legacyIdentities']) == 215 and len(p['currentExecutions']) == 61 and len(p['retainedComponents']) == 90)
    supplemental={r['id'] for r in p['supplementalCurrentCoverage']}
    require({eid for r in p['legacyIdentities'] for eid in r['executionIds']} ==
            ({r['id'] for r in p['currentExecutions']}-supplemental) | {r['id'] for r in p['retainedComponents']})
    require(len(rows) == p['normalOuterKnownCoverageCount'] and set(r['job'] for r in rows.values()) == set(JOBS))
    return rows


def official_binding(p, candidate, tree, run_id, attempt, needs, job_rows):
    """Reuse the existing verifier of trusted official job-row projection.

    This cannot authenticate caller-provided GitHub data. The qualified outer
    caller supplies official needs/jobs for this exact run and attempt.
    """
    exact_semantic(p)
    require(oid(candidate) and oid(tree))
    ids = checked_jobs(needs, job_rows, run_id, attempt, candidate)
    a = p['archiveCustody']
    return {'runId': run_id, 'runAttempt': attempt, 'candidateCommit': candidate,
            'candidateTree': tree, 'appTree': p['appTree'], 'appGeneration': p['appGeneration'],
            'archiveCommit': a['archiveCommit'], 'archiveTree': a['archiveTree'],
            'archiveNativeTree': a['nativeComparatorTree'], 'semanticSha256': contract.SHA,
            'ordinarySha256': p['ordinaryOccurrencesSHA256'], 'jobIds': ids}


def verify_local_source(p, candidate, tree):
    """Real source preflight: current shallow preview cannot satisfy custody."""
    exact_semantic(p)
    fixture=p['currentFixtureBaseSource']
    public=fixture['publicEquivalentCommit']
    # The source-only trace may explicitly bind an unpublished private
    # fixture tree. Actual normal qualification MUST first bind its reviewed
    # public equivalent; a private commit is never a substitute.
    if type(public) is not str or OID.fullmatch(public) is None or fixture['status']!='EXACT_SOURCE_PREVIEW_RUNTIME_HOLD':
        raise ValueError('HOLD_PUBLIC_FIXTURE_EQUIVALENCE_UNVERIFIED')
    require(ROOT==custody.ROOT)
    custody.qualified_repo()
    require(custody.git('rev-parse', 'HEAD').decode().strip() == candidate and custody.commit_tree(candidate) == tree)
    require(subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),'--no-optional-locks','-c','core.fsmonitor=false','diff','--quiet','--no-ext-diff','--no-textconv','HEAD','--'],env=custody.local_git_environment(),check=False).returncode == 0)
    contract.verify_source(p, tree)
    require(subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),'merge-base','--is-ancestor',p['archiveCustody']['archiveCommit'],candidate],env=custody.local_git_environment(),check=False).returncode == 0)
    require(subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),'merge-base','--is-ancestor',public,candidate],env=custody.local_git_environment(),check=False).returncode == 0)
    require(not custody.git('ls-tree', tree, '--', 'custom_components', 'hacs.json'))
    verify_app_workflow_source(ROOT, candidate)
    for rel in ('scripts/normal_app_gate/normal_gate.py','scripts/normal_app_gate/ordinary_context.py',
                'scripts/normal_app_gate/panel_context_bridge.py','scripts/normal_app_gate/panel_styx_context.cjs'):
        require((ROOT / rel).read_bytes() == custody.git('show', candidate + ':' + rel))


def exact_unit_bundle(binding, bundle_root, trusted_unit_seal):
    """Delegate the actual protected method/opaque-command bundle verifier.

    Only the final committed, exact source-qualified unit verifier may run.
    Current isolated preview lacks that source; its structural checks and
    receipt schema are not reimplemented here. The unit source manifest pins
    the frozen pre-support product/fixture base; the external final binding
    and common source verification must preserve exact occurrence bytes.
    """
    require(hex64(trusted_unit_seal))
    rel = 'scripts/normal_unit_gate_preview/verify_receipts.py'
    manifest_rel = 'scripts/normal_unit_gate_preview/entrypoints.json'
    for name in (rel, manifest_rel, 'scripts/normal_unit_gate_preview/transition-policy.json'):
        path = ROOT / name
        require(path.is_file() and path.resolve() == path and path.read_bytes() == custody.git('show', binding['candidateCommit'] + ':' + name))
    path = ROOT / rel
    spec = importlib.util.spec_from_file_location('pilotsuite_existing_verified_unit_receipts', path)
    require(spec is not None and spec.loader is not None)
    unit = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(unit)
    manifest_raw = (ROOT / manifest_rel).read_bytes()
    manifest_sha = sha(manifest_raw)
    require(manifest_sha == unit.MANIFEST_SHA)
    manifest = unit.decode(manifest_raw)
    unit.validate_manifest(manifest)
    frozen = manifest['candidate']
    require(frozen['appGeneration'] == binding['appGeneration'] and custody.commit_tree(frozen['commit']) == frozen['tree'])
    require(subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),'merge-base','--is-ancestor',frozen['commit'],binding['candidateCommit']],env=custody.local_git_environment(),check=False).returncode == 0)
    require(custody.git('rev-parse',frozen['commit']+':pilotsuite').decode().strip() == binding['appTree'])
    require(manifest['archive']['commit'] == binding['archiveCommit'] and manifest['archive']['tree'] == binding['archiveTree'])
    # The frozen occurrence source is a real pre-support ancestor, not a
    # self-referential final commit/tree. Every current occurrence byte
    # still matches the final official candidate, including changed entries.
    contract.check_blob_pins(binding['candidateTree'],{r['path']:r['currentSha256'] for r in manifest['rows']})
    # Exact old paired baseline and archive are independently real ancestors;
    # use existing blob-pin checks, never substitute current copies for old.
    for side in ('legacy','archive'):
        origin = manifest[side]
        require(custody.commit_tree(origin['commit']) == origin['tree'])
        require(subprocess.run(['git','--no-replace-objects','--no-lazy-fetch','-C',str(ROOT),'merge-base','--is-ancestor',origin['commit'],binding['candidateCommit']],env=custody.local_git_environment(),check=False).returncode == 0)
        pin_field = side + 'Sha256'
        contract.check_blob_pins(origin['tree'],{r['path']:r[pin_field] for r in manifest['rows'] if r[pin_field] is not None})
    result = unit.verify_bundle(Path(bundle_root), trusted_unit_seal)
    return result, manifest_sha


def require_unit_structure(result):
    # Preserve the known historical four-way diagnostic RED as recorded by
    # the existing verifier. No synthetic count/skip is converted to pass.
    require(result['status'] == 'STRUCTURE_COMPLETE_NOT_NORMAL_GATE' and
            result['normalGateAuthorized'] is False and result['releaseAuthorized'] is False)
    for key in ('failed','held','commandsFailed','commandsHeld','archiveFailed','baselineFailed'):
        require(type(result[key]) is int and result[key] == 0)
    require(type(result['knownHistoricalDiagnosticRed']) is int and result['knownHistoricalDiagnosticRed'] == 1)
    require(type(result['archivePassed']) is int and result['archivePassed'] == result['archiveRequired'])
    require(type(result['currentHistoricalMapped']) is int and result['currentHistoricalMapped'] > 0)


def decode(raw):
    require(type(raw) is bytes and 0 < len(raw) <= 8 * 1024 * 1024)
    def reject_constant(_):
        raise ValueError('HOLD_NORMAL_OUTER_INTEGRITY')
    return json.loads(raw.decode('utf-8','strict'),object_pairs_hook=contract.strict,parse_constant=reject_constant)


def verify_index_structure(p, binding, raw_index, trusted_index_sha, verified_component_seals, unit_result,
                           verified_unit_manifest_sha, verified_unit_seal):
    """Exact sealed external component index; *structure* only, not runtime.

    Verified component seals and actual normalized raw/exit records must be
    supplied by independently qualified existing component collectors. This
    function never authenticates arbitrary supplied proof or marks a run green.
    """
    require(hex64(trusted_index_sha) and sha(raw_index) == trusted_index_sha)
    index = decode(raw_index)
    require(type(index) is dict and set(index) == INDEX_FIELDS and index['schema'] == SCHEMA)
    require(type(binding) is dict and set(binding) == BINDING_FIELDS and custody.encoded(index['binding']) == custody.encoded(binding))
    expected = required_coverage(p)
    require(binding['semanticSha256'] == contract.SHA and binding['ordinarySha256'] == p['ordinaryOccurrencesSHA256'])
    require(oid(binding['candidateCommit']) and oid(binding['candidateTree']) and binding['appTree'] == p['appTree'] and binding['appGeneration'] == p['appGeneration'])
    a = p['archiveCustody']
    require((binding['archiveCommit'],binding['archiveTree'],binding['archiveNativeTree']) == (a['archiveCommit'],a['archiveTree'],a['nativeComparatorTree']))
    require(type(binding['runId']) is int and binding['runId'] > 0 and type(binding['runAttempt']) is int and binding['runAttempt'] > 0)
    job_ids = binding['jobIds']
    require(type(job_ids) is dict and set(job_ids) == set(JOBS) and all(type(v) is int and v > 0 for v in job_ids.values()) and len(set(job_ids.values())) == 6)
    require(type(verified_component_seals) is dict and set(verified_component_seals) == set(expected) and all(hex64(h) for h in verified_component_seals.values()) and len(set(verified_component_seals.values())) == len(expected))
    require(type(index['entries']) is list and len(index['entries']) == len(expected))
    require(hex64(verified_unit_seal) and index['unitSealSha256'] == verified_unit_seal and verified_component_seals[UNIT] == verified_unit_seal)
    require(hex64(verified_unit_manifest_sha) and index['unitManifestSha256'] == verified_unit_manifest_sha)
    require_unit_structure(unit_result)
    observed = set()
    for row in index['entries']:
        require(type(row) is dict and set(row) == ENTRY_FIELDS)
        key = row['key'];require(key in expected and key not in observed);observed.add(key)
        spec = expected[key]
        for field in ('job','context','sourceOrigin','proofIds','expectedMethodCount'):
            require(row[field] == spec[field])
        require(type(row['jobId']) is int and row['jobId'] == job_ids[row['job']] and type(row['runId']) is int and type(row['runAttempt']) is int)
        for field in ('runId','runAttempt','candidateCommit','candidateTree','appTree','appGeneration','archiveCommit','archiveTree','archiveNativeTree'):
            require(row[field] == binding[field])
        # An archived proof is explicitly from the pinned archive tree; a
        # mixed/current proof is from the final App source context (mixed
        # additionally contains the verified historical comparator inventory).
        require(row['sourceTree'] == (binding['archiveTree'] if spec['sourceOrigin'] == 'archive' else binding['candidateTree']))
        require(hex64(row['beforeInventorySha256']) and row['afterInventorySha256'] == row['beforeInventorySha256'])
        require(row['componentSealSha256'] == verified_component_seals[key] and hex64(row['rawLogSha256']))
        require(type(row['exitCode']) is int and row['exitCode'] == 0 and row['signal'] is None and row['timedOut'] is False and row['cleanupConfirmed'] is True)
        require(type(row['skipCount']) is int and row['skipCount'] == 0)
        count = spec['expectedMethodCount']
        require(row['actualMethodCount'] is None if count is None else type(row['actualMethodCount']) is int and row['actualMethodCount'] == count)
    require(observed == set(expected))
    # This is deliberately not a replacement for the qualified actual
    # collector/parser. Current pending modes and unresolved semantic holds
    # are tracked explicitly and cannot disappear from a successful index.
    return {'status':'STRUCTURE_COMPLETE_NORMAL_RUNTIME_HOLD','coveredKeys':len(observed),
            'officialJobIds':len(job_ids),'currentExecutions':len(p['currentExecutions']),
            'currentPhysicalIds':sum(len(x['currentCaseIds']) for x in p['currentExecutions']),
            'pendingCurrentModes':list(p['currentModeAdditionsPending']),
            'requiredSupplementalHueCoveragePending':p['requiredSupplementalHueCoveragePending'],
            'supplementalHueReceiptSourcePreview':p['supplementalHueReceiptSourcePreview'],
            'currentFamilyReceiptSourcePreview':p['currentFamilyReceiptSourcePreview'],
            'knownCurrentFixtureSourceHolds':p['knownCurrentFixtureSourceHolds'],
            'unitCurrentSourceRosterRequirement':p['unitCurrentSourceRosterRequirement'],
            'remainingHolds':list(p['remainingHolds']), 'normalGateAuthorized':False,'releaseAuthorized':False}


def preflight(p, candidate, tree, run_id, attempt, needs, job_rows, raw_index,
              trusted_index_sha, verified_component_seals, unit_bundle_root, trusted_unit_seal):
    """Future qualified outer caller, currently fail closed on actual source.

    This is still only structural/source preflight. Existing official source
    and unit verifiers are invoked, never replaced; the common external
    collector must actually qualify the per-component seals before calling.
    """
    binding = official_binding(p, candidate, tree, run_id, attempt, needs, job_rows)
    verify_local_source(p, candidate, tree)
    unit_result, unit_manifest_sha = exact_unit_bundle(binding, unit_bundle_root, trusted_unit_seal)
    return verify_index_structure(p,binding,raw_index,trusted_index_sha,verified_component_seals,
                                  unit_result,unit_manifest_sha,trusted_unit_seal)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument('--verify-source', action='store_true')
    modes.add_argument('--require-runtime', action='store_true')
    args = parser.parse_args()
    try:
        p = contract.load()
        rows = required_coverage(p)
        counts = collections.Counter(r['job'] for r in rows.values())
        print(json.dumps({'status':'SOURCE_ONLY_NORMAL_RUNTIME_HOLD','knownOuterCoverage':len(rows),
                          'perJob':dict(counts),'legacyIdentities':215,'currentExecutions':61,'currentPhysicalIds':62,
                          'retainedComponents':90,'ordinaryOccurrences':205,'pendingCurrentModes':p['currentModeAdditionsPending'],
                          'requiredSupplementalHueCoveragePending':p['requiredSupplementalHueCoveragePending'],
            'supplementalHueReceiptSourcePreview':p['supplementalHueReceiptSourcePreview'],
            'currentFamilyReceiptSourcePreview':p['currentFamilyReceiptSourcePreview'],
                          'knownCurrentFixtureSourceHolds':p['knownCurrentFixtureSourceHolds'],'publicFixtureEquivalenceStatus':p['currentFixtureBaseSource']['status'],'unitCurrentSourceRosterRequirement':p['unitCurrentSourceRosterRequirement'],
                          'normalGateAuthorized':False,'releaseAuthorized':False},sort_keys=True))
        if args.verify_source:
            return 0
        return 1
    except (ValueError,TypeError,KeyError,OSError,UnicodeError,subprocess.CalledProcessError):
        print('HOLD: exact normal outer source/receipt integrity not verified.',file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())

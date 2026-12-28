#!/usr/bin/env python3
"""Closed command-context adapter for the existing ordinary gate runner.

No subprocess execution, shell evaluation, new scheduler or aggregate. The
qualified common runner/ci_collect owns actual child environment, raw exit,
logs, timeout, cleanup, method receipts and the paired wait. This preview
binds the already reviewed occurrence ID, argv, context and expected custody.
"""
import argparse
import collections
import hashlib
from pathlib import Path
import re
import shlex
import sys

import contract
import custody

ROOT = Path(__file__).resolve().parents[2]
PAIR = 'protocol:ordinary-27:both-children-and-combined-status'
PAIR_IDS = ('protocol:ordinary-27:117', 'protocol:ordinary-27:118')
SETUP = 'mobile-webkit:ordinary-09:setup-yaml'
RECORDER = 'protocol:ordinary-14:067'
STEP23_SOURCE_PREREQUISITES = {'mobile-webkit:ordinary-23:wiki-source','mobile-webkit:ordinary-23:openapi-source'}
STEP23_SOURCE_ENV = {'HA_PROTOCOL_PYTHON':'.ha-webkit-env/bin/python','PYTHONPATH':'pilotsuite'}
ARCHIVE = '6afcf3a2e47b0e628ff87d8761f41c8edcd399b3'
PROGRAMS = {'node', 'python', '.ha-webkit-env/bin/python', '.ha-wrapper-env/bin/python', '.ha-core123-env/bin/python', 'bash'}
STEP_ENV = {
    'PILOTSUITE_BROWSER_ENGINE': {'webkit'}, 'PYTHON': {'python'},
    'HA_PROTOCOL_PYTHON': {'.ha-webkit-env/bin/python', '.ha-protocol-env/bin/python'},
    'PYTHONPATH': {'pilotsuite', '.:pilotsuite'}, 'PILOTSUITE_SCREENSHOTS': {'ui-review'},
    'CANDIDATE_SHA': {'${{ github.event.pull_request.head.sha || github.sha }}'},
}
INLINE_ENV = {
    'PILOTSUITE_TEST_VERSION_ATTESTATION': {'modern', 'modern-no-build', 'different', 'legacy', 'unknown', 'version-only', 'protocol-only'},
    'PILOTSUITE_LEGACY_HABITUS_VIEWPORT': {'320', '1280'}, 'PILOTSUITE_BROWSER_ENGINE': {'webkit'},
    'PILOTSUITE_ZONE_DETAIL_WIDTH': {'390', '1440'}, 'PILOTSUITE_ZONE_TEST_INGRESS': {'1'},
    'PILOTSUITE_REQUIRE_CORE_RECORDER': {'1'}, 'PYTHONPATH': {'pilotsuite/tests:pilotsuite'},
}
TOKEN = re.compile(r'[A-Za-z0-9_./:-]+')
ACTUAL_REQUIREMENTS = ('exactCandidateAndArchive', 'sourceCustodyBeforeAfter', 'qualifiedToolchainAndDependencies',
                       'actualChildExitSignalTimeout', 'actualPrivateRawLogSHA256', 'confirmedCleanup')


def require(ok):
    if not ok:
        raise ValueError('HOLD_ORDINARY_CONTEXT_INTEGRITY')


def catalog(ordinary):
    """Immutable manifest only: 205 ordinary occurrences + separate setup and prerequisites."""
    rows = ordinary['occurrences']
    require(len(rows) == 205 and len({r['id'] for r in rows}) == 205)
    require(collections.Counter(r['job'] for r in rows) == {'mobile-webkit': 69, 'browser': 18, 'protocol': 118})
    all_rows = [*rows, ordinary['webkitSetup'], *ordinary['sourcePrerequisites']]
    result = {r['id']: r for r in all_rows}
    require(len(result) == len(all_rows) == 210 and ordinary['webkitSetup']['id'] == SETUP)
    require(tuple(r['id'] for r in rows if r.get('parallelWaitGroup') == PAIR) == PAIR_IDS)
    return result


def _describe(row, support):
    """Decode the reviewed literal shell form into typed argv/env only.

    This is called ONLY after the SHA-pinned contract lookup. No command
    string or arbitrary caller arguments are accepted by the public adapter.
    """
    ident, ctx, origin = row['id'], row['executionContext'], row['sourceOrigin']
    require(ctx in custody.CONTEXTS and origin == ('archive' if ctx == 'archived-native' else 'current'))
    require(row['artifactDelivery'] is False)
    env = dict(row.get('stepEnv', {}))
    require(all(key in STEP_ENV and val in STEP_ENV[key] for key, val in env.items()))
    tokens = shlex.split(row['command'], posix=True)
    inline = {}
    while tokens and '=' in tokens[0]:
        key, val = tokens.pop(0).split('=', 1)
        require(key in INLINE_ENV and val in INLINE_ENV[key] and key not in inline)
        inline[key] = val
    env.update(inline)
    collect = 'ci_check' if tokens[:1] == ['ci_check'] else 'single'
    if collect == 'ci_check':
        tokens.pop(0)
    unset = ()
    if tokens[:3] == ['env', '-u', 'PYTHONPATH']:
        del tokens[:3]
        env.pop('PYTHONPATH', None)
        unset = ('PYTHONPATH',)
    pair = row.get('parallelWaitGroup')
    if pair is not None:
        require(pair == PAIR and ident in PAIR_IDS and collect == 'single' and tokens[-1:] == ['&'])
        tokens.pop()
        collect = 'paired_wait'
    else:
        require('&' not in tokens and ident not in PAIR_IDS)
    archive_git = row.get('requiresArchivedGitCheckout', False)
    if archive_git:
        require(ctx == 'archived-native' and row['effectiveArchiveCandidateSHA'] == ARCHIVE)
        tokens = [ARCHIVE if t == '$CANDIDATE_SHA' else t for t in tokens]
        if 'CANDIDATE_SHA' in env:
            env['CANDIDATE_SHA'] = ARCHIVE
    else:
        require('CANDIDATE_SHA' not in env)
    require(tokens and tokens[0] in PROGRAMS and all(TOKEN.fullmatch(t) and '..' not in t.split('/') for t in tokens))
    program = tokens[0]
    script = row.get('script')
    if ident == SETUP:
        require(tokens == ['.ha-webkit-env/bin/python', '-m', 'unittest', 'discover', '-s', 'pilotsuite/tests', '-p', 'test_automation_yaml.py', '-v'])
        require(script == 'pilotsuite/tests/test_automation_yaml.py')
    elif ident == RECORDER:
        require(tokens == ['.ha-wrapper-env/bin/python', '-m', 'unittest', 'test_native_afterrun_recorder'])
        require(script == 'pilotsuite/tests/test_native_afterrun_recorder.py' and env['PILOTSUITE_REQUIRE_CORE_RECORDER'] == '1')
    else:
        require(len(tokens) >= 2)
        if script is not None:
            require(tokens[1] == script)
        else:
            # Four explicit existing archive source prerequisites; no caller
            # may use a generic shell or script path on the adapter.
            require(ident in {'mobile-webkit:ordinary-23:wiki-source', 'mobile-webkit:ordinary-23:openapi-source',
                              'mobile-webkit:ordinary-25:archive-checkout', 'mobile-webkit:ordinary-25:archive-native-zip-local-build'} and tokens[1] in row['sourcePins'])
            script = tokens[1]
        require(script.startswith('scripts/'))
    require(program != 'bash' or ident == 'mobile-webkit:ordinary-25:archive-checkout')
    require(script in row['sourcePins'])
    version = row.get('coreVersion')
    require(version is None or version in {'2026.9.3', '2026.12.2', '2026.12.3'})
    if program == '.ha-wrapper-env/bin/python':
        require(version == '2026.12.2')
    if program in {'.ha-webkit-env/bin/python', '.ha-core123-env/bin/python'}:
        require(version == '2026.12.3')
    if '--expected-core' in tokens:
        require(tokens[tokens.index('--expected-core') + 1] == version)
    if archive_git:
        require(env=={'CANDIDATE_SHA':ARCHIVE} and version=='2026.12.3')
    if ident in STEP23_SOURCE_PREREQUISITES:
        # Exact original workflow parent, including the archive-relative
        # Python import root and the original .12.3 Core toolchain slot.
        require(ctx=='archived-native' and collect=='single' and program=='python' and env==STEP23_SOURCE_ENV and version=='2026.12.3')
    methods = tuple(row.get('requiredMethods', []))
    require((len(methods) == 2 and row.get('noSkip') is True) if ident in {SETUP, RECORDER} else not methods and not row.get('noSkip'))
    pins = dict(row['sourcePins'])
    if collect == 'ci_check':
        pin = support[origin]['scripts/ci_collect.sh']
        require('scripts/ci_collect.sh' not in pins or pins['scripts/ci_collect.sh'] == pin)
        pins['scripts/ci_collect.sh'] = pin
    holds = ['QUALIFIED_EXTERNAL_TOOLCHAIN_AND_PROCESS_COLLECTOR']
    if archive_git:
        holds.append('EXACT_ARCHIVED_GIT_CHECKOUT_AND_LOCAL_NATIVE_PACKAGE_ONLY')
    if 'PILOTSUITE_SCREENSHOTS' in env:
        holds.append('QUALIFIED_OUTSIDE_IMMUTABLE_ROOT_SYNTHETIC_SCREENSHOT_DIRECTORY')
    if pair:
        holds.append('BOTH_ORIGINAL_CHILD_PROCESSES_AND_AGGREGATE_WAIT')
    if methods:
        holds.append('ACTUAL_EXACT_METHOD_INVENTORY_AND_NO_SKIP_RECEIPTS')
    # The V3 workspace has no .git, local venv, node_modules or output
    # directory. The caller must qualify outside-root tools/output bindings;
    # retain original argv/env in the descriptor and never silently omit them.
    slots = [program]
    for key in ('PYTHON', 'HA_PROTOCOL_PYTHON'):
        if key in env and env[key] not in slots:
            slots.append(env[key])
    if row.get('job') in {'mobile-webkit', 'browser'} and program == 'node':
        holds.append('PINNED_BROWSER_AND_PLAYWRIGHT_DEPENDENCY_CUSTODY')
    return {'id': ident, 'job': row.get('job'), 'step': row['ordinaryStep'], 'context': ctx, 'sourceOrigin': origin,
            'sourcePins': pins, 'wholeStepSHA256': row.get('wholeStepSHA256'), 'scope': row.get('scope'),
            'originalCommand': row['command'], 'argv': tuple(tokens), 'envSet': env, 'envUnset': unset,
            'collector': collect, 'coreVersion': version, 'toolchainSlots': tuple(slots),
            'requiredMethods': methods, 'noSkip': bool(methods), 'parallelWaitGroup': pair,
            'requiresArchivedGitCheckout': bool(archive_git), 'artifactDelivery': False,
            'runtimeHolds': tuple(holds), 'actualReceiptRequirements': ACTUAL_REQUIREMENTS, 'normalGateAuthorized': False}


def describe_all(semantic):
    require(semantic == contract.load())
    ordinary = contract.load_ordinary(semantic)
    rows = catalog(ordinary)
    return {ident: _describe(row, ordinary['supportPins']) for ident, row in rows.items()}


def describe(semantic, occurrence_id):
    # Public interface is a single exact manifest ID, not arbitrary argv/env.
    require(type(occurrence_id) is str)
    rows = describe_all(semantic)
    require(occurrence_id in rows)
    return rows[occurrence_id]


def paired_wait(semantic, group_id):
    require(group_id == PAIR)
    rows = describe_all(semantic)
    pair = tuple(rows[ident] for ident in PAIR_IDS)
    require(tuple(r['coreVersion'] for r in pair) == ('2026.12.2', '2026.12.3') and
            all(r['collector'] == 'paired_wait' and r['context'] == 'archived-native' for r in pair))
    return {'id': PAIR, 'children': pair, 'waitBoth': True, 'combinedActualStatusRequired': True, 'normalGateAuthorized': False}


def _verify_context(semantic, receipt, row):
    receipt = Path(receipt)
    work = receipt.parent / 'workspace'
    meta = custody.verify(semantic, receipt, row['context'], work)
    require(meta['workspace'] == str(work) and meta['context'] == row['context'])
    require(meta['artifactDelivery'] is False and meta['runtimeAcceptance'] is False)
    for rel in ('scripts/normal_app_gate/ordinary_context.py', 'scripts/normal_app_gate/ordinary-occurrences.json', 'scripts/ci_collect.sh'):
        require((ROOT / rel).read_bytes() == custody.git('show', meta['candidateCommit'] + ':' + rel))
    for rel, digest in row['sourcePins'].items():
        file = work / custody.safe_path(rel)
        require(hashlib.sha256(file.read_bytes()).hexdigest() == digest)
    return meta


def bind(semantic, occurrence_id, receipt):
    """Typed binding for existing common collector, not runnable command credit."""
    row = describe(semantic, occurrence_id)
    # V3 source materialization intentionally has no Git metadata or writable
    # local native package. Keep these seven occurrences explicit HOLD until
    # the existing archive-Git/package path is separately qualified.
    require(not row['requiresArchivedGitCheckout'] and row['collector'] != 'paired_wait')
    before = _verify_context(semantic, receipt, row)
    return {'occurrence': row, 'receipt': str(receipt), 'before': before, 'normalGateAuthorized': False}


def bind_pair(semantic, group_id, receipts):
    """Both exact original processes, isolated custody roots, no single-child credit."""
    pair = paired_wait(semantic, group_id)
    require(type(receipts) in (tuple, list) and len(receipts) == 2 and str(receipts[0]) != str(receipts[1]))
    before = tuple(_verify_context(semantic, receipt, row) for receipt, row in zip(receipts, pair['children'], strict=True))
    require(before[0]['candidateCommit'] == before[1]['candidateCommit'] and before[0]['workspace'] != before[1]['workspace'])
    return {'group': pair, 'receipts': tuple(map(str, receipts)), 'before': before, 'normalGateAuthorized': False}


def recheck(semantic, bound):
    """Confirm identical before/after source. Actual raw/exit are external."""
    expected = bind_pair(semantic, bound['group']['id'], bound['receipts']) if 'group' in bound else bind(semantic, bound['occurrence']['id'], bound['receipt'])
    require(expected == bound)
    return expected['before']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument('--verify-source', action='store_true')
    modes.add_argument('--require-runtime', action='store_true')
    args = parser.parse_args()
    try:
        semantic = contract.load()
        rows = describe_all(semantic)
        require(len(rows) == 210 and sum(len(r['requiredMethods']) for r in rows.values()) == 4)
        require(sum(r['requiresArchivedGitCheckout'] for r in rows.values()) == 7)
        require(sum('PILOTSUITE_SCREENSHOTS' in r['envSet'] for r in rows.values()) == 5)
        paired_wait(semantic, PAIR)
        if args.verify_source:
            print('ORDINARY SOURCE ONLY: 205 occurrences, setup two methods, four source prerequisites, two original paired children; no runtime credit.')
            return 0
        print('HOLD: qualified external ordinary context/toolchain/process/method receipt collector not activated.', file=sys.stderr)
        return 1
    except (ValueError, KeyError, TypeError, UnicodeError, OSError):
        print('HOLD: exact ordinary command/context source contract not verified.', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())

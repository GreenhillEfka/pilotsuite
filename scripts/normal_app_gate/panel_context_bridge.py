#!/usr/bin/env python3
"""Narrow source/command binding for the split historical and current panel checks.

This is a source preview for the EXISTING normal runner, not an execution CLI.
The parent collector owns actual process/toolchain qualification, raw logs,
receipts and cleanup. No current/native source is generated or overwritten.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import contract
import custody

ROOT = Path(__file__).resolve().parents[2]
PLAN = Path(__file__).with_name('panel-context-bridge-source.json')
PLAN_SHA = 'c29668ed3e1bb59a10ee00c46e679f1231dd6ac9f30e0156e4e040cf51632284'
NODE_PRODUCER = 'scripts/normal_unit_gate_preview/produce_node.cjs'
NODE_PRODUCER_SHA = '25c0c55dae41359c95f52a0bb045d8211ce031e0deb2cfdd7c99765d5f492413'
QUALITY_IDS = (
    'test:archive-original-panel-sync',
    'test:current-app-owned-panel',
    'test:current-app-identity',
    'test:current-app-identity-methods',
)
STYX_ENTRY = 'pilotsuite/tests/native_styx_contextual_temperature_draft.test.cjs'


def require(ok):
    if not ok:
        raise ValueError('HOLD_PANEL_CONTEXT_INTEGRITY')


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def load_plan():
    raw = PLAN.read_bytes()
    require(sha(raw) == PLAN_SHA)
    plan = json.loads(raw, object_pairs_hook=contract.strict)
    require(plan['schema'] == 'pilotsuite-panel-context-bridge-source-plan/1')
    require(plan['runtimeAcceptance'] is False and plan['artifactDelivery'] is False)
    require(plan['archiveFullOriginalFixture']['wholeOriginalFixture'] == STYX_ENTRY)
    require(plan['currentMethodClassification']['fixture'] == STYX_ENTRY)
    return plan


def quality_commands(plan, ordinary):
    """Use the already registered source-quality commands, no new command IDs."""
    rows = {r['id']: r for r in ordinary['sourceQualityCommands']}
    require(len(rows) == len(ordinary['sourceQualityCommands']))
    out = []
    for key, source in zip(QUALITY_IDS, plan['sourceCommands'], strict=True):
        registered = rows[key]
        argv = source['command']
        require(argv[:2] == ['python', '-B'])
        # -B keeps immutable custody roots free of new pyc files; the original
        # mode/script/arguments and all source assertions are unchanged.
        require(registered['command'] == ' '.join([argv[0], *argv[2:]]))
        require(registered['executionContext'] == source['context'])
        require(registered.get('expectedMethods') == source.get('expectedMethods'))
        require(registered['sourceOrigin'] == ('archive' if source['context'] == 'archived-native' else 'current'))
        require(registered['artifactDelivery'] is False and registered['sourceOnly'] is True)
        origin = plan['archivedComparatorSource' if source['context'] == 'archived-native' else 'currentProductSource']
        require(all(origin['sourcePins'].get(path) == digest for path, digest in registered['sourcePins'].items()))
        out.append({'id': key, 'context': source['context'], 'argv': tuple(argv),
                    'expectedMethods': source.get('expectedMethods')})
    return tuple(out)


def require_exact_future_source(plan, semantic):
    """No old App generation or unqualified producer can enter a run context."""
    archive, current = plan['archivedComparatorSource'], plan['currentProductSource']
    a = semantic['archiveCustody']
    require((a['archiveCommit'], a['archiveTree'], a['nativeComparatorTree']) ==
            (archive['commit'], archive['tree'], archive['nativeTree']))
    require((semantic['appTree'], semantic['appGeneration']) == (current['appTree'], current['appGeneration']))
    # Use the same metadata-first actual custody boundary before the
    # producer's first Git object read, never qualify an alternate/partial
    # checkout via an independent panel source path.
    require(ROOT == custody.ROOT)
    custody.qualified_repo()
    producer = ROOT / NODE_PRODUCER
    require(producer.is_file() and producer.resolve() == producer and sha(producer.read_bytes()) == NODE_PRODUCER_SHA)
    require(custody.git('show', 'HEAD:' + NODE_PRODUCER) == producer.read_bytes())
    # The caller's exact committed tool and all immutable source roots still
    # need qualification; existence of this producer is never a runtime pass.
    return True


def verify_context(plan, semantic, receipt, context):
    """Bind only reviewed context roles; reuse the full V3 before/after verifier."""
    require(context in {'current-app', 'archived-native', 'mixed-comparator'})
    require_exact_future_source(plan, semantic)
    receipt = Path(receipt)
    cwd = receipt.parent / 'workspace'
    meta = custody.verify(semantic, receipt, context, cwd)
    for rel in ('scripts/normal_app_gate/panel-context-bridge-source.json',
                'scripts/normal_app_gate/panel_context_bridge.py',
                'scripts/normal_app_gate/panel_styx_context.cjs'):
        require((ROOT / rel).read_bytes() == custody.git('show', meta['candidateCommit'] + ':' + rel))
    archive, current = plan['archivedComparatorSource'], plan['currentProductSource']
    require(meta['workspace'] == str(cwd) and meta['context'] == context)
    require(meta['archiveCommit'] == archive['commit'] and meta['archiveTree'] == archive['tree'])
    require(meta['archiveNativeTree'] == archive['nativeTree'])
    require(meta['appTree'] == current['appTree'] and meta['appGeneration'] == current['appGeneration'])
    require(meta['artifactDelivery'] is False and meta['runtimeAcceptance'] is False)
    # Full V3 verifies every blob/mode, including the native comparator
    # subtree. These exact additional declarations bind the reviewed split.
    origin = archive if context == 'archived-native' else current
    pins = dict(origin['sourcePins'])
    if context == 'mixed-comparator':
        pins.update({path: digest for path, digest in archive['sourcePins'].items() if path.startswith('custom_components/')})
    for path, digest in pins.items():
        file = cwd / custody.safe_path(path)
        require(sha(file.read_bytes()) == digest)
    return meta


def bind_quality_command(plan, semantic, receipt, command_id):
    """Exact per-command arguments and pre-run custody, for existing collector.

    This function does not execute a child or manufacture its exit/terminal.
    The common runner executes its fixed argv with the qualified interpreter,
    captures raw bytes/status, and calls recheck_quality_command below.
    """
    commands = {r['id']: r for r in quality_commands(plan, contract.load_ordinary(semantic))}
    require(command_id in commands)
    command = commands[command_id]
    before = verify_context(plan, semantic, receipt, command['context'])
    return {'command': command, 'before': before, 'receipt': str(receipt),
            'planSha256': PLAN_SHA, 'normalGateAuthorized': False}


def recheck_quality_command(plan, semantic, bound):
    """Require exact same full source inventory after the observed child."""
    expected = bind_quality_command(plan, semantic, bound['receipt'], bound['command']['id'])
    require(expected == bound)
    return expected['before']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument('--verify-source', action='store_true')
    modes.add_argument('--require-runtime', action='store_true')
    args = parser.parse_args()
    try:
        plan = load_plan()
        semantic = contract.load()
        commands = quality_commands(plan, contract.load_ordinary(semantic))
        counts = plan['currentMethodClassification']
        require(len(commands) == 4 and len(counts['historicalMethodMappings']) == 12 and len(counts['selectedCurrentAppMethods']) == 22)
        if args.verify_source:
            print('PANEL CONTEXT SOURCE ONLY: four existing quality commands, archived original31 and mixed current22; no runtime credit.')
            return 0
        require_exact_future_source(plan, semantic)
        # Even with a future exact repin, this preview cannot authorize an
        # actual run without the common qualified process and receipt runner.
        print('HOLD: qualified common panel-context process/receipt collection not activated.', file=sys.stderr)
        return 1
    except (ValueError, KeyError, TypeError, UnicodeError, OSError):
        print('HOLD: exact panel context source/producer/candidate not verified.', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())

"""Fixed two-clock passive comparison through the two existing HTTP readers."""
import asyncio
from dataclasses import replace
from typing import Any
import unittest
from unittest.mock import AsyncMock, patch

import test_bound_run as support
from pilotsuite.service import PilotSuiteService
from pilotsuite.core import scoped_chat_evidence as evidence
from pilotsuite.core.scoped_chat_evidence import EvidenceRow

AS_OF = '2026-11-20T10:05:05Z'
KNOWN = '2026-11-20T10:30:00Z'
REPORT = '2026-11-20T10:05:04Z'
OPEN = '2026-11-20T10:05:03Z'


class ComparisonSource(support.LocalRunSource):
    async def seed(self, service):
        await super().seed(service)
        self.view = replace(self.view, as_of=AS_OF, known_at=KNOWN)
        # This fixture can also run untouched against the product seed for RED.
        if hasattr(evidence, 'PassiveWindow'):
            self.view = replace(self.view, passive_window=evidence.PassiveWindow(3, 5, 6, 2))
        self.edit = lambda rows: rows
        self.reported = 'off'
        self.reverse = False

    async def read(self, view, candidate):
        rows = list(await super().read(view, candidate))
        for i, row in enumerate(tuple(rows)):
            if row.kind == 'device_report' and row.run_id == candidate.run_id:
                rows[i] = replace(row, at=REPORT, known_at=KNOWN, data={**row.data, 'value': self.reported})
            if row.kind == 'trace':
                rows.append(EvidenceRow('expected-' + candidate.run_id, 'expected_device_report', view.scope,
                    candidate.at, {'target': view.device, 'value': 'off', 'trace_ref': row.ref,
                                   'rule_revision': view.rule_revision, 'attestation': 'fixture_exact'},
                    event_ref=candidate.event_ref, run_id=candidate.run_id))
        edited = self.edit(rows)
        return tuple(reversed(edited) if self.reverse else edited)


class PassiveComparisonTests(unittest.IsolatedAsyncioTestCase):
    service: PilotSuiteService
    start = support.BoundRunTests.start
    ask = support.BoundRunTests.ask
    inspector = support.BoundRunTests.inspector

    async def asyncSetUp(self):
        self.source = ComparisonSource()
        self.client = await self.start(brain_evidence_source=self.source)
        await self.source.seed(self.service)
        self.path = f'/api/v1/zones/{self.source.zone}/organization/run-evidence'
        self.base = {'view': self.source.view.id, 'revision': self.source.view.revision}

    async def read_pair(self, model='qwen3:0.6b'):
        selection = {**self.base, 'selected_at': support.AT}
        responses = (await self.inspector(selection), await self.ask(self.client, selection, model=model))
        for response in responses:
            self.assertEqual(response.status, 200, await response.text())
        first, second = [(await r.json())['evidence_view'] for r in responses]
        self.assertEqual(first, second)
        return first

    async def test_two_clock_verdicts_equal_on_reload_and_model_switch(self):
        provider = AsyncMock(side_effect=AssertionError('inference is not part of the passive reader'))
        with patch('pilotsuite.chat_api.HouseChat._json', provider):
            for state, status in (('off', 'matched'), ('on', 'deviation')):
                with self.subTest(state=state):
                    self.source.reported = state
                    self.source.view = replace(self.source.view, revision=f'run-catalog-{status}')
                    self.base['revision'] = self.source.view.revision
                    first = await self.read_pair()
                    self.assertEqual(first.get('run_id'), 'run-1', first)
                    self.assertEqual(first['physical_effect'], 'unconfirmed')
                    self.assertEqual(first['passive_comparison'], {
                        'status': status, 'as_of': AS_OF, 'known_at': KNOWN,
                        'rule_revision': self.source.view.rule_revision, 'expected': 'off', 'reported': state,
                        'target': 'light.lab_room', 'reported_at': REPORT,
                        'window': {'opens_at': OPEN, 'closes_at': AS_OF},
                        'source_refs': {'trigger': 'motion-1', 'trace': 'trace-run-1',
                                        'expectation': 'expected-run-1', 'report': 'reported-run-1'},
                        'source_age_seconds': {'trace': 5, 'report': 1},
                    })
                    before = len(self.source.reads)
                    for path, name in ((self.path, 'views'), ('/api/v1/chat/brain', 'evidence_views')):
                        response = await self.client.get(path)
                        self.assertEqual(response.status, 200)
                        self.assertIn(support.AT, next(x for x in (await response.json())[name]
                                                      if x['view'] == self.base['view'])['times'])
                    self.assertEqual(len(self.source.reads), before)
                    self.source.reverse = True
                    self.assertEqual(await self.read_pair('qwen2.5:1.5b'), first)
                    self.source.reverse = False
            provider.assert_not_awaited()
        self.assertEqual([c.run_id for c in self.source.reads], ['run-1'] * 8)
        for name in ('organization_set_name', 'call_bounded_service', 'helper_create_timer', 'helper_delete_timer'):
            getattr(self.service.client, name).assert_not_awaited()

    async def test_no_verdict_when_evidence_is_missing_ambiguous_stale_or_not_yet_known(self):
        def change(kind, **edits):
            return lambda rows: [replace(row, **edits) if row.kind == kind else row for row in rows]

        def omit(kind):
            return lambda rows: [row for row in rows if row.kind != kind]

        def extra(kind, **edits):
            return lambda rows: rows + [replace(row, **edits) for row in rows if row.kind == kind
                                       and row.run_id == 'run-1']

        manual = lambda rows: rows + [EvidenceRow('hand-1', 'manual_override', self.source.view.scope, REPORT,
            {'target': 'light.lab_room', 'value': 'active'}, event_ref='motion-1', run_id='run-1')]
        cases = (
            ('missing trigger', omit('sensor'), {}, 'trigger_open'),
            ('missing trace', omit('trace'), {}, 'trace_open'),
            ('wrong trace revision', change('trace', data={'rule_revision': 'other-revision'}), {}, 'trace_open'),
            ('trace conflicts with gap', lambda rows: rows + [EvidenceRow('trace-gap', 'gap', self.source.view.scope,
                support.AT, {'source': 'trace', 'reason': 'trace_missing'}, event_ref='motion-1', run_id='run-1')], {}, 'trace_open'),
            ('duplicate trace', extra('trace'), {}, 'trace_open'),
            ('second trace', extra('trace', ref='another-trace'), {}, 'trace_open'),
            ('old trace', lambda rows: rows, {'passive_window': evidence.PassiveWindow(3, 5, 4, 2)}, 'trace_stale'),
            ('future trace', change('trace', at='2026-11-20T10:05:06Z'), {}, 'trace_open'),
            ('missing expectation', omit('expected_device_report'), {}, 'expectation_open'),
            ('duplicate expectation', extra('expected_device_report', ref='another-soll'), {}, 'expectation_open'),
            ('incorrect target', change('expected_device_report', data={'value': 'off', 'target': 'light.other'}), {}, 'expectation_open'),
            ('missing report', omit('device_report'), {}, 'report_open'),
            ('late knowledge', change('device_report', known_at='2026-11-20T10:30:01Z'), {}, 'report_open'),
            ('future report', change('device_report', at='2026-11-20T10:05:06Z'), {}, 'report_open'),
            ('old report', change('device_report', at=support.AT), {}, 'report_stale'),
            ('duplicate report', extra('device_report'), {}, 'report_open'),
            ('contradictory report', extra('device_report', ref='report-conflict', data={'device': 'light.lab_room', 'value': 'off'}), {}, 'report_open'),
            ('manual priority', manual, {}, 'manual_priority'),
            ('window pending', lambda rows: rows, {'as_of': REPORT}, 'window_pending'),
            ('window missing', lambda rows: rows, {'passive_window': None}, 'basis_missing'),
            ('foreign run only', change('device_report', run_id='foreign'), {}, 'report_open'),
            ('other room only', change('device_report', scope=replace(self.source.view.scope, area_id='other')), {}, 'report_open'),
        )
        view = self.source.view
        self.source.reported = 'on'  # tempting but insufficient to declare a deviation
        for i, (case, edit, basis, reason) in enumerate(cases):
            with self.subTest(case=case):
                self.source.view = replace(view, revision=f'negative-{i}', **basis)
                self.base['revision'] = self.source.view.revision
                self.source.edit = edit
                proof = await self.read_pair()
                comparison = proof.get('passive_comparison', {})
                self.assertEqual((comparison.get('status'), comparison.get('reason')), ('not_checked', reason))
                self.assertNotIn('source_refs', comparison)
                self.assertNotIn('reported', comparison)
                self.assertEqual(proof['physical_effect'], 'unconfirmed')
                self.assertFalse(any(row['ref'] in ('nearby-report', 'expected-run-1') for row in proof['evidence']))
                if case in ('late knowledge', 'future report', 'foreign run only', 'other room only'):
                    self.assertNotIn('reported-run-1', [row['ref'] for row in proof['evidence']])

    async def test_time_basis_cannot_be_supplied_by_the_client_or_select_an_ineligible_run(self):
        base = self.source.view
        for request in (self.inspector, lambda sel: self.ask(self.client, sel)):
            bad = await request({**self.base, 'selected_at': support.AT, 'as_of': AS_OF})
            self.assertEqual(bad.status, 400)
        for settings in ({'as_of': '2026-11-20T10:30:01Z'}, {'passive_window': evidence.PassiveWindow(5, 3, 6, 2)}):
            self.source.view = replace(base, **settings)
            self.assertEqual((await self.read_pair())['status'], 'stale_context')
        self.source.view = replace(base, as_of=support.AT)
        for request in (self.inspector, lambda sel: self.ask(self.client, sel)):
            hidden = await request({**self.base, 'selected_at': support.LATER})
            self.assertEqual((await hidden.json())['evidence_view']['status'], 'selection_required')
        self.assertEqual(self.source.reads, [])

    async def test_stale_replaced_and_mid_read_never_leak_comparison(self):
        proof = await self.read_pair()
        self.assertEqual(proof.get('passive_comparison', {}).get('status'), 'matched')
        base = self.source.view
        before = len(self.source.reads)
        self.source.registry_data['revision'] = 'replaced-registry'
        stale = await self.read_pair()
        self.assertEqual(stale['status'], 'stale_context')
        self.assertEqual(len(self.source.reads), before)
        self.source.registry_data['revision'] = 'registry-1'
        registry: dict[str, Any] = self.source.registry_data
        signal = next(x for x in registry['entities'] if x['entity_id'] == support.SIGNAL)
        identity = signal['unique_id']
        signal['unique_id'] = 'replacement-at-same-entity-id'
        replaced = await self.read_pair()
        self.assertEqual((replaced['status'], replaced['reason'], replaced['evidence']), ('binding_open', 'identity_replaced', []))
        self.assertNotIn('passive_comparison', replaced)
        self.assertNotIn('run_id', replaced)
        self.assertEqual(len(self.source.reads), before)
        signal['unique_id'] = identity
        for method in (lambda sel: self.inspector(sel), lambda sel: self.ask(self.client, sel)):
            self.source.view = base

            async def change_basis():
                self.source.view = replace(base, as_of=REPORT, revision='changed-in-flight')

            self.source.before_return = change_basis
            response = await method({**self.base, 'selected_at': support.AT})
            discarded = (await response.json())['evidence_view']
            self.assertEqual(discarded, stale)
        self.assertEqual(len(self.source.reads) - before, 2)
        self.assertEqual(stale['evidence'], [])
        for key in ('run_id', 'event_ref', 'passive_comparison'):
            self.assertNotIn(key, stale)

    async def test_daily_deviation_links_only_an_independent_matching_case(self):
        self.source.view = replace(self.source.view, as_of='2026-11-20T10:05:06Z')
        self.source.reported = 'on'
        counterpart = 'run-other'
        case_mode = 'matched'

        def edit(rows):
            adjusted = []
            for row in rows:
                if row.run_id == counterpart:
                    if row.kind == 'device_report':
                        value = 'off' if case_mode == 'matched' else 'on'
                        row = replace(row, data={**row.data, 'value': value})
                    if row.kind == 'expected_device_report' and case_mode == 'different_expectation':
                        row = replace(row, data={**row.data, 'value': 'on'})
                    if row.kind == 'trace' and case_mode == 'missing_trace':
                        continue
                adjusted.append(row)
            return adjusted

        self.source.edit = edit
        path = f'/api/v1/zones/{self.source.zone}/daily-brief'

        async def sample():
            response = await self.client.get(path)
            self.assertEqual(200, response.status, await response.text())
            return (await response.json())['passive']

        result = await sample()
        deviation, matched = result['cases']
        self.assertEqual(('deviation', 'matched'), (deviation['status'], matched['status']))
        self.assertEqual({'status': 'matched', 'selected_at': support.LATER,
                          'reported_at': REPORT, 'source_refs': {
                              'trigger': 'motion-other', 'trace': 'trace-run-other',
                              'expectation': 'expected-run-other', 'report': 'reported-run-other'},
                          }, deviation.get('counterexample'))
        self.assertNotIn('counterexample', matched)
        pin = deviation['draft_pin']
        for case_mode, expected_status in (('different_expectation', 'matched'), ('missing_trace', 'not_checked')):
            with self.subTest(case_mode=case_mode):
                deviation, other = (await sample())['cases']
                self.assertEqual(expected_status, other['status'])
                self.assertEqual({'status': 'not_observed'}, deviation.get('counterexample'))
                self.assertEqual(pin, deviation['draft_pin'])
        for name in ('organization_set_name', 'call_bounded_service', 'helper_create_timer', 'helper_delete_timer'):
            getattr(self.service.client, name).assert_not_awaited()

    async def test_daily_window_timeout_does_not_publish_already_read_run(self):
        completed = []
        read = self.source.read

        async def delayed(view, candidate):
            if candidate.run_id == 'run-other':
                await asyncio.Event().wait()
            rows = await read(view, candidate)
            completed.append(candidate.run_id)
            return rows

        with patch.object(self.source, 'read', delayed), patch.object(evidence, 'READ_TIMEOUT', 0.5):
            response = await self.client.get(f'/api/v1/zones/{self.source.zone}/daily-brief')
        self.assertEqual(response.status, 200, await response.text())
        self.assertEqual(completed, ['run-1'])
        self.assertEqual((await response.json())['passive'], {'status': 'source_interrupted'})

    async def test_daily_read_rejects_zone_revision_changed_mid_read(self):
        async def change_zone():
            self.source.before_return = None
            zone = next(z for z in await self.service.zones.list() if z['zone_id'] == self.source.zone)
            definition = {key: zone[key] for key in ('name', 'area_ids', 'extra_entity_ids', 'profile')}
            updated = await self.service.zones.save({**definition, 'enabled': False}, zone['zone_id'], zone['revision'])
            self.assertEqual(zone['revision'] + 1, updated['revision'])

        self.source.before_return = change_zone
        response = await self.client.get(f'/api/v1/zones/{self.source.zone}/daily-brief')
        body = await response.json()
        self.assertEqual(409, response.status, body)
        self.assertNotIn('candidate', body)
        self.assertNotIn('passive', body)

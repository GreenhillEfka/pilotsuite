"""A runtime Recorder coverage change, with unchanged catalog and retained rows."""
from dataclasses import replace
import unittest

from pilotsuite.core.scoped_chat_evidence import EvidenceRow
from pilotsuite.service import PilotSuiteService
import test_bound_run as bound

START = '2026-11-20T10:00:00Z'
END = '2026-11-20T10:30:00Z'
AT, LATER = bound.AT, bound.LATER


class CoverageSource(bound.LocalRunSource):
    def __init__(self):
        super().__init__()
        self.attestation = None
        self.covered_from = START
        self.history_reads = []

    def catalog(self):
        (run,) = super().catalog()
        return run, replace(run, id='presence-history', kind='history_30m', rule_id=None,
                            rule_revision=None, device=None, candidates=(), window=(START, END, 'UTC'))

    async def read(self, view, candidate):
        left = self.covered_from
        if candidate is None:
            self.history_reads.append(left)
            return (
                EvidenceRow('room-coverage', 'coverage', view.scope, END,
                            {'source': 'fixture_history', 'start': left, 'end': END}),
                EvidenceRow('room-start', 'start_state', view.scope, '2026-11-20T09:59:59Z', {'value': 'on'}),
                EvidenceRow('motion-1', 'state_change', view.scope, AT, {'value': 'off'}),
                EvidenceRow('motion-other', 'state_change', view.scope, LATER, {'value': 'off'}),
            )
        rows = await super().read(view, candidate)
        # The source still has retained rows; they do not constitute Recorder coverage.
        if not left <= candidate.at < END:
            return (*rows, EvidenceRow('room-coverage-gap', 'gap', view.scope, candidate.at,
                                       {'source': 'recorder', 'reason': 'outside_coverage'},
                                       known_at=END, event_ref=candidate.event_ref, run_id=candidate.run_id))
        return rows


class CoverageTransitionTests(unittest.IsolatedAsyncioTestCase):
    service: PilotSuiteService
    start = bound.BoundRunTests.start
    ask = bound.BoundRunTests.ask
    chat = bound.BoundRunTests.chat
    inspector = bound.BoundRunTests.inspector

    async def asyncSetUp(self):
        self.source = CoverageSource()
        self.client = await self.start(brain_evidence_source=self.source)
        await self.source.seed(self.service)
        self.path = f'/api/v1/zones/{self.source.zone}/organization/run-evidence'
        self.base = {'view': 'presence-run', 'revision': 'run-catalog-1'}

    async def evidence(self, response):
        self.assertEqual(response.status, 200, await response.text())
        return await response.json()

    async def test_coverage_loss_rejects_retained_selected_rows_without_neighbor_fallback(self):
        selection = {**self.base, 'selected_at': AT}
        initial = await self.evidence(await self.inspector(selection))
        initial_chat = await self.evidence(await self.chat(selection))
        view = initial['evidence_view']
        self.assertEqual(initial_chat['evidence_view'], view)
        self.assertEqual((view['status'], view['run_id'], view['event_ref']), ('partial', 'run-1', 'motion-1'))
        self.assertEqual([row['ref'] for row in view['evidence']], ['motion-1', 'reported-run-1'])
        self.assertEqual((view['synapse'], view['physical_effect']), ('static', 'unconfirmed'))
        original_catalog = self.source.catalog()
        self.source.covered_from = LATER
        self.assertEqual(self.source.catalog(), original_catalog)
        for read in (self.inspector, self.chat):
            rejected = await self.evidence(await read(selection))
            gap = rejected['evidence_view']
            self.assertEqual((gap['evidence'], gap['claims'], gap['synapse'], gap['physical_effect']),
                             ([], {}, 'static', 'unconfirmed'))
            self.assertEqual((gap['status'], gap['reason']), ('selection_required', 'outside_coverage'))
            self.assertNotIn('run_id', gap)
            self.assertNotIn('rule_revision', gap)
            self.assertIn('Recorder-Abdeckung', rejected['answer'])
        self.assertEqual([c.run_id for c in self.source.reads], ['run-1'] * 4)
        neighbor = (await self.evidence(await self.inspector({**selection, 'selected_at': LATER})))['evidence_view']
        self.assertEqual([r['ref'] for r in neighbor['evidence']], ['motion-other', 'reported-run-other'])
        self.source.covered_from = START
        for read, original in ((self.inspector, initial), (self.chat, initial_chat)):
            self.assertEqual((await self.evidence(await read()))['evidence_view']['status'], 'selection_required')
            self.assertEqual(await self.evidence(await read(selection)), original)
        self.assertEqual([c.run_id for c in self.source.reads], ['run-1'] * 4 + ['run-other', 'run-1', 'run-1'])

    async def test_history_shows_same_source_gap_and_keeps_neighbor_at_coverage_boundary(self):
        selection = {**self.base, 'view': 'presence-history'}

        async def history():
            view = (await self.evidence(await self.chat(selection)))['evidence_view']
            self.assertEqual((view.get('kind'), view['synapse'], view['physical_effect']),
                             ('history_30m', 'static', 'unconfirmed'), view)
            self.assertEqual(view['scope']['zone_id'], self.source.zone)
            return view['history']

        initial = await history()
        self.assertEqual(initial['coverage']['status'], 'full')
        self.assertEqual([row['id'] for row in initial['changes']], ['motion-1', 'motion-other'])
        self.source.covered_from = LATER
        gap = await history()
        self.assertEqual((gap['coverage']['status'], gap['coverage']['start']), ('partial', LATER))
        self.assertEqual(gap['gaps'], {'coverage': {'reason': 'partial_coverage'}})
        self.assertEqual([row['id'] for row in gap['changes']], ['motion-other'])
        self.source.covered_from = START
        self.assertEqual(await history(), initial)
        self.assertEqual(self.source.reads, [])
        self.assertEqual(self.source.history_reads, [START, LATER, START])

    async def test_bound_evidence_does_not_require_a_model_selection(self):
        for selection in (
            {**self.base, 'view': 'presence-history'},
            {**self.base, 'selected_at': AT},
        ):
            with self.subTest(selection=selection):
                expected = await self.evidence(await self.chat(selection))
                body = await self.evidence(await self.ask(self.client, selection, model=''))
                self.assertEqual(body, {**expected, 'model': ''})

    async def test_no_model_selection_does_not_bypass_styx_boundaries(self):
        selection = {**self.base, 'selected_at': AT}
        payload = {'mode': 'local', 'model': '', 'scoped_evidence': selection,
                   'messages': [{'role': 'user', 'content': 'Was ist belegt?'}]}
        endpoint = '/api/v1/chat'
        header = {'X-PilotSuite-Chat': '1'}
        for extra in ({'mode': 'cloud', 'cloud_consent': True}, {'cloud_consent': True},
                      {'model': 'arbitrary'}, {'brain': {}}, {'archive': {}}):
            response = await self.client.post(endpoint, headers=header, json={**payload, **extra})
            self.assertEqual(response.status, 400, await response.text())
        self.assertEqual((await self.client.post(endpoint, json=payload)).status, 403)
        self.assertEqual((await self.client.post(endpoint, json=payload, headers={
            **header, 'Sec-Fetch-Site': 'cross-site'})).status, 403)
        del payload['scoped_evidence']
        response = await self.client.post(endpoint, headers=header, json=payload)
        self.assertEqual(response.status, 400, await response.text())
        self.assertEqual(self.source.reads, [])
        self.assertEqual(self.source.history_reads, [])

    async def test_bound_history_is_not_an_inspector_run(self):
        catalog = await self.evidence(await self.client.get(self.path))
        self.assertEqual([row['view'] for row in catalog['views']], ['presence-run'])
        chat_catalog = await self.evidence(await self.client.get('/api/v1/chat/brain'))
        [history] = [row for row in chat_catalog['evidence_views'] if row['view'] == 'presence-history']
        self.assertNotIn('automation_id', history)
        denied = await self.evidence(await self.inspector({**self.base, 'view': 'presence-history'}))
        self.assertEqual(denied['evidence_view']['status'], 'stale_context')
        self.assertEqual(self.source.history_reads, [])

    async def test_bound_history_checks_the_saved_source_before_read(self):
        self.source.registry_data['revision'] = 'registry-changed'
        denied = await self.evidence(await self.chat({**self.base, 'view': 'presence-history'}))
        self.assertEqual(denied['evidence_view']['status'], 'stale_context')
        self.assertEqual(self.source.history_reads, [])

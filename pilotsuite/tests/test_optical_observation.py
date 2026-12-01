"""Synthetic optical observations through the existing bound HTTP readers."""
from dataclasses import replace
import unittest
from unittest.mock import AsyncMock, patch

import test_bound_run as bound
from test_passive_comparison import AS_OF, KNOWN, ComparisonSource
import test_passive_comparison as comparison
from pilotsuite.core import scoped_chat_evidence as evidence
from pilotsuite.service import PilotSuiteService

SOURCE = 'fixture.optics.room-meter-1'
MEASURED = '2026-11-20T10:05:02Z'
CASES = ('valid', 'missing', 'stale', 'foreign_source', 'foreign_zone', 'foreign_run',
         'wrong_unit', 'wrong_kind', 'wrong_quantity', 'invalid_value', 'invalid_quality',
         'duplicate', 'future', 'late_knowledge', 'no_trigger', 'zero')


class OpticalSource(ComparisonSource):
    async def seed(self, service):
        await super().seed(service)
        self.reported = 'on'
        self.select_case('valid')

    def select_case(self, case):
        if case not in CASES:
            raise ValueError('unknown case')
        self.case = case
        self.view = replace(self.view, revision='optical-' + case)
        # The same fixture runs on the unchanged product pin for RED.
        if 'optical_basis' in evidence.EvidenceView.__dataclass_fields__:
            self.view = replace(self.view, optical_basis=evidence.OpticalBasis(SOURCE, 4))

    async def read(self, view, candidate):
        rows = await super().read(view, candidate)
        case = self.case
        if case == 'missing':
            return rows
        if case == 'no_trigger':
            rows = tuple(r for r in rows if r.kind != 'sensor')
        data = dict(source_id=SOURCE, quantity='illuminance', unit='lx', value='187.5',
                    quality='valid', attestation='fixture_exact')
        data.update({
            'foreign_source': {'source_id': 'fixture.optics.other-meter'},
            'wrong_unit': {'unit': '%'}, 'wrong_quantity': {'quantity': 'brightness'},
            'invalid_value': {'value': 'NaN'}, 'invalid_quality': {'quality': 'unavailable'},
            'zero': {'value': '0'},
        }.get(case, {}))
        row = evidence.EvidenceRow('lux-' + case, 'optical_sample', view.scope, MEASURED, data,
                                   KNOWN, candidate.event_ref, candidate.run_id)
        edits = {
            'stale': {'at': '2026-11-20T10:05:00Z'},
            'foreign_zone': {'scope': replace(view.scope, zone_revision=view.scope.zone_revision + 1)},
            'foreign_run': {'run_id': 'run-other'}, 'wrong_kind': {'kind': 'configuration'},
            'future': {'at': '2026-11-20T10:05:06Z'},
            'late_knowledge': {'known_at': '2026-11-20T10:30:01Z'},
        }
        row = replace(row, **edits.get(case, {}))
        return (*rows, row, replace(row, ref='another-lux')) if case == 'duplicate' else (*rows, row)


class OpticalObservationTests(unittest.IsolatedAsyncioTestCase):
    service: PilotSuiteService
    start = bound.BoundRunTests.start
    ask = bound.BoundRunTests.ask
    inspector = bound.BoundRunTests.inspector
    read_pair = comparison.PassiveComparisonTests.read_pair

    async def asyncSetUp(self):
        self.source = OpticalSource()
        self.client = await self.start(brain_evidence_source=self.source)
        await self.source.seed(self.service)
        self.path = f'/api/v1/zones/{self.source.zone}/organization/run-evidence'
        self.base = {'view': self.source.view.id, 'revision': self.source.view.revision}

    async def select(self, case):
        self.source.select_case(case)
        self.base['revision'] = self.source.view.revision
        return await self.read_pair()

    async def test_native_lux_has_its_own_reference_and_does_not_change_the_binary_comparison(self):
        inference = AsyncMock(side_effect=AssertionError('unexpected inference'))
        with patch('pilotsuite.chat_api.HouseChat._json', inference):
            view = await self.read_pair()
        inference.assert_not_awaited()
        self.assertEqual(view.get('optical_observation'), dict(
            status='observed', source_id=SOURCE, quantity='illuminance', unit='lx', value=187.5,
            measured_at=MEASURED, as_of=AS_OF, age_seconds=3, max_age_seconds=4,
            evidence_ref='lux-valid'))
        [sample] = [r for r in view['evidence'] if r['kind'] == 'optical_sample']
        self.assertEqual((sample['scope'], sample['ref'], sample['timestamp']),
                         (view['scope'], 'lux-valid', MEASURED))
        self.assertEqual(view['claims']['optical_observed'], ['lux-valid'])
        self.assertEqual(view['claims']['light_reports_on'], ['reported-run-1'])
        self.assertEqual(view['passive_comparison']['status'], 'deviation')
        self.assertEqual(view['passive_comparison']['source_refs']['expectation'], 'expected-run-1')
        self.assertEqual(view['physical_effect'], 'unconfirmed')

    async def test_gaps_never_promote_reported_on_to_an_optical_measurement(self):
        for case in CASES[1:-2]:
            with self.subTest(case=case):
                view = await self.select(case)
                self.assertEqual(view.get('optical_observation'), {'status': 'open'})
                self.assertNotIn('optical_observed', view['claims'])
                self.assertNotIn('optical_sample', {r['kind'] for r in view['evidence']})
                self.assertEqual(view['claims']['light_reports_on'], ['reported-run-1'])
                self.assertEqual(view['physical_effect'], 'unconfirmed')
        self.assertEqual(len(self.source.reads), 2 * len(CASES[1:-2]))
        for name in ('organization_set_name', 'call_bounded_service', 'helper_create_timer', 'helper_delete_timer'):
            getattr(self.service.client, name).assert_not_awaited()

    async def test_optical_sample_is_not_a_trigger_or_trace_and_zero_is_measurable(self):
        view = await self.select('no_trigger')
        self.assertEqual(view.get('optical_observation', {}).get('status'), 'observed')
        self.assertEqual(view['synapse'], 'static')
        self.assertEqual(view['claims'], {'optical_observed': ['lux-no_trigger']})
        self.assertEqual(view['physical_effect'], 'unconfirmed')
        zero = await self.select('zero')
        self.assertEqual(zero.get('optical_observation', {}).get('value'), 0)

    async def test_catalog_selection_and_scope_do_not_grant_additional_reads(self):
        for path, key in ((self.path, 'views'), ('/api/v1/chat/brain', 'evidence_views')):
            response = await self.client.get(path)
            self.assertEqual(response.status, 200)
            [view] = [v for v in (await response.json())[key] if v['view'] == self.base['view']]
            self.assertIn(bound.AT, view['times'])
            self.assertNotIn('optical_observation', view)
            self.assertNotIn('optical_basis', view)
        selection = {**self.base, 'selected_at': bound.AT}
        for extra in ({'optical_basis': {'source_id': SOURCE}}, {'source_id': SOURCE}):
            for response in (await self.inspector({**selection, **extra}),
                             await self.ask(self.client, {**selection, **extra})):
                self.assertEqual(response.status, 400, await response.text())
        result = await self.inspector(selection, automation='automation.foreign')
        self.assertEqual(result.status, 200)
        body = await result.json()
        self.assertEqual(body['evidence_view']['status'], 'stale_context')
        self.assertNotIn('optical_observation', body.get('evidence_view', {}))
        self.assertEqual(self.source.reads, [])

    async def test_optical_rows_cannot_opt_themselves_in_or_survive_a_context_change(self):
        self.source.view = replace(self.source.view, optical_basis=None)
        view = await self.read_pair()
        self.assertNotIn('optical_observation', view)
        self.assertNotIn('optical_sample', {r['kind'] for r in view['evidence']})
        for endpoint in ('inspector', 'chat'):
            with self.subTest(endpoint=endpoint):
                self.source.select_case('valid')
                self.base['revision'] = self.source.view.revision

                async def invalidate_catalog():
                    self.source.select_case('foreign_zone')

                self.source.before_return = invalidate_catalog
                selection = {**self.base, 'selected_at': bound.AT}
                response = (await self.inspector(selection) if endpoint == 'inspector'
                            else await self.ask(self.client, selection))
                self.assertEqual(response.status, 200)
                stale = (await response.json())['evidence_view']
                self.assertEqual((stale['status'], stale['evidence']), ('stale_context', []))
                self.assertNotIn('optical_observation', stale)
        self.assertEqual(len(self.source.reads), 4)

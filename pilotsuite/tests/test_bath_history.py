"""Executable L3 projection checks against the reviewed synthetic L1 matrix."""
import json
import unittest
from pathlib import Path
from typing import Any

from pilotsuite.core.bath_history import project_history_30m


class BathHistoryTests(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).with_name('fixtures') / 'bath_evidence_v1.json'
        self.matrix = json.loads(path.read_text(encoding='utf-8'))

    def arguments(self, case_id='history-complete') -> dict[str, Any]:
        case = next(case for case in self.matrix['cases'] if case['id'] == case_id)
        scopes = self.matrix['scopes']
        rows = {ref: dict(self.matrix['evidence'][ref]) for ref in case['inputs']}
        for row in rows.values():
            row['scope'] = dict(scopes[row['scope']])
        return dict(selection=dict(scopes[case['scope']]), rows=rows,
                    display_timezone=self.matrix['display_timezone'],
                    known_at=case['known_at'], **case['window'])

    def test_l1_complete_keeps_start_report_separate_from_ordered_changes(self):
        result = project_history_30m(**self.arguments())
        self.assertEqual(result['status'], 'supported')
        self.assertEqual(result['scope'], self.matrix['scopes']['manual'])
        self.assertEqual(result['start_state']['id'], 'hist-start')
        self.assertEqual(result['start_state']['value'], 'off')
        self.assertEqual([row['id'] for row in result['changes']], ['hist-left', 'hist-off'])
        self.assertEqual(result['coverage']['id'], 'hist-full')
        self.assertEqual(result['coverage']['status'], 'full')
        self.assertEqual(result['gaps'], {})
        self.assertEqual(result['source'], 'fixture_history')
        self.assertEqual(result['mode'], 'simulation')
        self.assertEqual(result['synapse'], 'static')
        self.assertEqual(result['physical_effect'], 'unconfirmed')
        self.assertEqual(result['window']['start'], '2026-11-20T10:00:00Z')
        self.assertEqual(result['window']['end_local'], '2026-11-20T11:30:00+01:00')
        self.assertEqual(result['known_at'], result['window']['end'])
        self.assertEqual(result['start_state']['at'], '2026-11-20T09:59:59Z')
        self.assertEqual(result['changes'][0]['at_local'], '2026-11-20T11:00:00+01:00')

    def test_l1_partial_keeps_covered_change_and_both_explicit_gaps(self):
        result = project_history_30m(**self.arguments('history-partial'))
        self.assertEqual(result['status'], 'partial')
        self.assertIsNone(result['start_state'])
        self.assertEqual([row['id'] for row in result['changes']], ['hist-off'])
        coverage = result['coverage']
        self.assertEqual((coverage['id'], coverage['status']), ('hist-part', 'partial'))
        self.assertEqual((coverage['start_local'], coverage['end_local']),
                         ('2026-11-20T11:04:00+01:00', '2026-11-20T11:20:00+01:00'))
        self.assertEqual([(source, gap['id'], gap['reason']) for source, gap in result['gaps'].items()],
                         [('start_state', 'gap-start', 'not_observed'),
                          ('coverage', 'gap-cover', 'partial_coverage')])

    def test_no_recorder_fallback_when_fixture_coverage_is_missing(self):
        args = self.arguments()
        args['rows']['hist-full']['source'] = 'ha-mcp:recorder'
        result = project_history_30m(**args)
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(result['gaps'], {'coverage': {'reason': 'coverage_missing'}})
        self.assertEqual(result['changes'], [])
        self.assertIsNone(result['coverage'])
        self.assertEqual(result['start_state']['id'], 'hist-start')

    def test_discard_foreign_zone_area_signal_zone_revision_and_room_revision(self):
        keys = {'zone_id': 'other', 'area_id': 'bad', 'signal': 'binary_sensor.other',
                'zone_revision': 8, 'room_revision': 3}
        for key, wrong in keys.items():
            with self.subTest(key=key):
                args = self.arguments()
                for row in args['rows'].values():
                    row['scope'][key] = wrong
                result = project_history_30m(**args)
                self.assertEqual(result['status'], 'partial')
                self.assertEqual(result['changes'], [])
                self.assertIsNone(result['coverage'])
                self.assertIsNone(result['start_state'])

    def test_neighbouring_area_can_project_its_own_scope_but_never_mix(self):
        args = self.arguments()
        selected = dict(self.matrix['scopes']['light'])
        args['selection'] = selected
        args['rows']['bad-coverage'] = dict(args['rows']['hist-full'], scope=dict(selected))
        args['rows']['bad-change'] = dict(args['rows']['hist-off'], scope=dict(selected))
        result = project_history_30m(**args)
        self.assertEqual(result['scope']['area_id'], 'bad')
        self.assertEqual([row['id'] for row in result['changes']], ['bad-change'])
        self.assertEqual(result['gaps'], {'start_state': {'reason': 'not_observed'}})

    def test_edges_of_partial_coverage_and_stable_order_on_same_second(self):
        args = self.arguments('history-partial')
        for ref, at in [('prior', '10:03:59'), ('left-z', '10:04:00'), ('left-a', '10:04:00'),
                        ('last', '10:19:59'), ('right', '10:20:00')]:
            args['rows'][ref] = dict(args['rows']['hist-off'], at=f'2026-11-20T{at}Z')
        result = project_history_30m(**args)
        self.assertEqual([row['id'] for row in result['changes']],
                         ['left-a', 'left-z', 'hist-off', 'last'])
        args['rows'] = dict(reversed(list(args['rows'].items())))
        self.assertEqual(project_history_30m(**args), result)

    def test_start_report_must_strictly_precede_window(self):
        args = self.arguments()
        args['rows']['hist-start']['at'] = args['start']
        result = project_history_30m(**args)
        self.assertIsNone(result['start_state'])
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(result['gaps'], {'start_state': {'reason': 'not_observed'}})
        self.assertNotIn('hist-start', [row['id'] for row in result['changes']])

    def test_knowledge_cutoff_is_inclusive_even_though_event_end_is_exclusive(self):
        args = self.arguments()
        args['rows']['hist-off']['known_at'] = args['known_at']
        result = project_history_30m(**args)
        self.assertEqual([row['id'] for row in result['changes']], ['hist-left', 'hist-off'])
        self.assertEqual(result['changes'][1]['known_at'], args['known_at'])
        for ref in ('hist-off', 'hist-start'):
            args['rows'][ref]['known_at'] = '2026-11-20T10:30:01Z'
        result = project_history_30m(**args)
        self.assertIsNone(result['start_state'])
        self.assertEqual([row['id'] for row in result['changes']], ['hist-left'])

    def test_invalid_window_knowledge_or_source_time_are_rejected(self):
        for field, value in [('end', '2026-11-20T10:31:00Z'), ('start', '2026-11-20T10:00:01Z'),
                             ('known_at', '2026-11-20T10:29:59Z'),
                             ('start', '2026-11-20T10:00:00+00:00'),
                             ('start', '2026-11-31T10:00:00Z'),
                             ('display_timezone', 'No/Such-Zone')]:
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                project_history_30m(**dict(self.arguments(), **{field: value}))
        for field, value in [('at', '2026-11-20T10:06Z'), ('known_at', '2026-11-20T10:05:59Z')]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                args = self.arguments()
                args['rows']['hist-off'][field] = value
                project_history_30m(**args)

    def test_fall_back_hour_uses_offset_to_keep_local_order_unambiguous(self):
        args = self.arguments()
        args.update(start='2026-10-25T00:45:00Z', end='2026-10-25T01:15:00Z',
                    known_at='2026-10-25T01:15:00Z')
        args['rows']['hist-full'].update(start=args['start'], end=args['end'], at=args['end'])
        args['rows']['hist-start']['at'] = '2026-10-25T00:44:59Z'
        args['rows']['hist-left']['at'] = '2026-10-25T00:55:00Z'
        args['rows']['hist-off']['at'] = '2026-10-25T01:05:00Z'
        result = project_history_30m(**args)
        self.assertEqual([r['at_local'] for r in result['changes']],
                         ['2026-10-25T02:55:00+02:00', '2026-10-25T02:05:00+01:00'])

    def test_history_does_not_borrow_trace_or_device_reports(self):
        args = self.arguments()
        for ref in ('protect', 'light-on', 'wc-off', 'gap-light', 'exit-config'):
            args['rows'][ref] = dict(self.matrix['evidence'][ref], scope=dict(args['selection']))
        self.assertEqual(project_history_30m(**args), project_history_30m(**self.arguments()))

    def test_invalid_history_kind_does_not_crash_projection(self):
        args = self.arguments()
        args['rows']['other'] = dict(args['rows']['hist-off'], kind=[])
        self.assertEqual(project_history_30m(**args), project_history_30m(**self.arguments()))

    def test_irrelevant_source_cannot_invalidate_bound_history_via_its_timestamp(self):
        args = self.arguments()
        args['rows']['foreign-gap'] = dict(args['rows']['hist-full'], kind='gap', source='trace', at=None)
        args['rows']['foreign-coverage'] = dict(args['rows']['hist-full'], source='ha-mcp:recorder', at=None)
        self.assertEqual(project_history_30m(**args), project_history_30m(**self.arguments()))

    def test_invalid_revision_is_rejected_even_if_it_compares_equal_to_an_int(self):
        args = self.arguments()
        args['selection']['room_revision'] = True
        with self.assertRaises(ValueError):
            project_history_30m(**args)

    def test_ambiguous_start_or_coverage_is_not_arbitrarily_selected(self):
        for ref in ('hist-start', 'hist-full'):
            with self.subTest(ref=ref), self.assertRaises(ValueError):
                args = self.arguments()
                args['rows']['other'] = dict(args['rows'][ref])
                project_history_30m(**args)

    def test_conflicting_gap_and_coverage_are_not_published_as_full(self):
        args = self.arguments()
        args['rows']['gap-cover'] = self.arguments('history-partial')['rows']['gap-cover']
        with self.assertRaises(ValueError):
            project_history_30m(**args)

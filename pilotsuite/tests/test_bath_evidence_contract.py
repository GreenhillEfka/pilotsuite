"""Executable conformance checks for the synthetic L1 matrix, not a runtime reader."""
import json
from copy import deepcopy
from datetime import timedelta
from pathlib import Path
import unittest
from zoneinfo import ZoneInfo

from pilotsuite.core.brain_replay import FIELDS, parse_replay, replay_reply, timestamp, validate_replay_rows

FIXTURE = Path(__file__).with_name('fixtures') / 'bath_evidence_v1.json'


class BathEvidenceContractTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(FIXTURE.is_file(), 'L1 evidence fixture is missing')
        self.matrix = json.loads(FIXTURE.read_text(encoding='utf-8'))
        self.cases = {case['id']: case for case in self.matrix['cases']}
        self.evidence = self.matrix['evidence']

    def test_matrix_covers_each_question_with_supported_and_incomplete_cases(self):
        matrix = self.matrix
        self.assertEqual(matrix['schema'], 'pilotsuite-bath-evidence-v1')
        self.assertEqual(matrix['mode'], 'simulation')
        self.assertEqual(len(self.cases), len(matrix['cases']))
        self.assertEqual({case['question_id'] for case in matrix['cases']},
                         {'light_why', 'history_30m', 'leaving_rule', 'fan_why'})
        self.assertEqual(set(matrix['questions']), {case['question_id'] for case in matrix['cases']})
        self.assertEqual(set(matrix['zone']['areas']), {'bad', 'toilette'})
        for question in matrix['questions']:
            with self.subTest(question=question):
                cases = [case for case in matrix['cases'] if case['question_id'] == question]
                self.assertTrue({'supported', 'partial'} <= {c['expected']['status'] for c in cases})
                for case in cases:
                    self.assertTrue(case['expected']['claims'], case['id'])
                    self.assertTrue(case['forbidden'], case['id'])

    def check_scope(self, key):
        s = self.matrix['scopes'][key]
        z = self.matrix['zone']
        self.assertEqual(s['zone_id'], z['zone_id'], 'foreign zone')
        self.assertIs(type(s['zone_revision']), int)
        self.assertEqual(s['zone_revision'], z['zone_revision'], 'stale zone revision')
        self.assertIn(s['area_id'], z['areas'])
        self.assertIs(type(s['room_revision']), int)
        self.assertEqual(s['room_revision'], z['areas'][s['area_id']]['room_revision'], 'stale room revision')
        self.assertRegex(s['signal'], r'^binary_sensor\.[a-z0-9_]+$')
        return s

    def check_case(self, c):
        """Independent fixture oracle; no new product behavior or source access."""
        primary = self.check_scope(c['scope'])
        related = c.get('related_scope')
        if related:
            self.assertEqual(c['question_id'], 'light_why')
            self.assertNotEqual(self.check_scope(related)['area_id'], primary['area_id'])
        ids = c['inputs']
        self.assertEqual(len(ids), len(set(ids)))
        rows = {ref: self.evidence[ref] for ref in ids}
        for r in rows.values():
            self.check_scope(r['scope'])
            expected_scope = related if r['kind'] == 'manual_input' else c['scope']
            self.assertEqual(r['scope'], expected_scope, 'wrong area or signal')
            timestamp(r['at'])
        claims = {}

        def claim(code, ref):
            claims.setdefault(code, []).append(ref)

        q = c['question_id']
        if q == 'history_30m':
            start, end = (timestamp(c['window'][k]) for k in ('start', 'end'))
            self.assertEqual(end - start, timedelta(minutes=30))
            known = timestamp(c['known_at'])
            self.assertEqual(known, end)
            covered = [(ref, r) for ref, r in rows.items() if r['kind'] == 'coverage']
            (coverage_ref, coverage), = covered
            self.assertEqual(coverage['source'], 'fixture_history')
            left, right = (timestamp(coverage[k]) for k in ('start', 'end'))
            self.assertTrue(start <= left < right <= end)
            self.assertEqual(timestamp(coverage['at']), known)
            full = (left, right) == (start, end)
            claim('fixture_window_covered' if full else 'partial_coverage', coverage_ref)
            start_refs = []
            for ref, r in sorted(rows.items(), key=lambda item: (timestamp(item[1]['at']), item[0])):
                at = timestamp(r['at'])
                if r['kind'] == 'state_change':
                    self.assertIn(r['value'], {'on', 'off', 'unknown', 'unavailable'})
                    learned = timestamp(r.get('known_at', r['at']))
                    self.assertLessEqual(at, learned)
                    if left <= at < right and learned <= known:
                        claim('ordered_changes', ref)
                elif r['kind'] == 'start_state':
                    self.assertLess(at, start, 'start state must precede window')
                    self.assertIn(r['value'], {'on', 'off'})
                    start_refs.append(ref)
                    claim('start_was_reported', ref)
                elif r['kind'] == 'gap':
                    gap = (r['source'], r['reason'])
                    self.assertIn(gap, {('start_state', 'not_observed'), ('coverage', 'partial_coverage')})
                    claim('start_unknown' if r['source'] == 'start_state' else 'partial_coverage', ref)
                else:
                    self.assertEqual(r['kind'], 'coverage')
            self.assertLessEqual(len(start_refs), 1)
            self.assertEqual('start_unknown' in claims, not start_refs)
            self.assertEqual('partial_coverage' in claims, not full)
            if not full:
                self.assertEqual(len(claims['partial_coverage']), 2)
            status = 'supported' if full and start_refs else 'partial'
        elif q == 'leaving_rule':
            at, known = timestamp(c['as_of']), timestamp(c['known_at'])
            self.assertLessEqual(at, known)
            gap_codes = {('recorder', 'unavailable'): 'recorder_unavailable',
                         ('trace', 'not_requested'): 'trace_not_requested',
                         ('configuration', 'stale_rule'): 'selected_rule_stale'}
            for ref, r in rows.items():
                if r['kind'] == 'configuration':
                    self.assertEqual(r['rule_id'], c['rule_id'])
                    self.assertTrue(r['policy'].strip())
                    if (r['rule_revision'] == c['rule_revision'] and timestamp(r['at']) <= at
                            and timestamp(r.get('known_at', r['at'])) <= known
                            and (r['valid_until'] is None or at < timestamp(r['valid_until']))):
                        claim('configured_policy', ref)
                else:
                    self.assertEqual(r['kind'], 'gap')
                    claim(gap_codes[r['source'], r['reason']], ref)
            self.assertLessEqual(len(claims.get('configured_policy', [])), 1, 'ambiguous configuration')
            status = 'supported' if 'configured_policy' in claims else 'partial'
            self.assertEqual('selected_rule_stale' in claims, status == 'partial')
        elif 'candidates' in c:
            self.assertFalse(rows)
            self.assertIsNone(c['selected_event'], 'no automatic selection')
            self.assertIsNone(c['selected_run'], 'no automatic selection')
            ordered = []
            for candidate in c['candidates']:
                ref = candidate['event_ref']
                r = self.evidence[ref]
                self.assertEqual((r['scope'], r['kind']), (c['scope'], 'sensor'))
                ordered.append((timestamp(r['at']), ref))
            self.assertGreaterEqual(len(ordered), 2)
            self.assertEqual(len(ordered), len({at for at, _ in ordered}), 'ambiguous displayed time')
            runs = [candidate['run_id'] for candidate in c['candidates']]
            self.assertTrue(all(runs))
            self.assertEqual(len(runs), len(set(runs)), 'ambiguous run identity')
            for _, ref in sorted(ordered):
                claim('choose_time_explicitly', ref)
            status = 'selection_required'
        else:
            event = rows[c['selected_event']]
            self.assertEqual((event['kind'], event['value']), ('sensor', 'on'))
            self.assertTrue(c['selected_run'])
            at = timestamp(event['at'])
            branch_codes = {'light_why': {'shower_protection'},
                            'fan_why': {'normal_afterrun', 'safety_cutoff'}}[q]
            traces = []
            for ref, r in rows.items():
                if r['kind'] == 'sensor':
                    self.assertEqual(ref, c['selected_event'])
                    claim('sensor_on', ref)
                elif r['kind'] == 'trace':
                    for field in ('rule_id', 'rule_revision'):
                        self.assertEqual(r[field], c[field], 'wrong historical rule')
                    self.assertEqual(r['run_id'], c['selected_run'], 'wrong run')
                    self.assertEqual(r['trigger_ref'], c['selected_event'], 'wrong triggering event')
                    self.assertEqual(r['attestation'], 'fixture_exact', 'unattested trace')
                    self.assertRegex(r['action_path'], r'^action/\d+(?:/(?:choose|sequence)/\d+)*$')
                    self.assertTrue(at <= timestamp(r['at']) <= at + timedelta(minutes=5))
                    self.assertIn(r['branch'], branch_codes)
                    traces.append(ref)
                    claim(r['branch'] + '_branch', ref)
                elif r['kind'] == 'manual_input':
                    self.assertTrue(related)
                    self.assertEqual(r['value'], 'off_requested')
                    claim('manual_off_requested', ref)
                elif r['kind'] == 'device_report':
                    domain, state = ('light', 'on') if q == 'light_why' else ('fan', 'off')
                    self.assertTrue(r['device'].startswith(domain + '.'))
                    self.assertEqual(r['value'], state)
                    claim(f'{domain}_reports_{state}', ref)
                else:
                    self.assertEqual((r['kind'], r['source']), ('gap', 'trace'))
                    self.assertIn(r['reason'], {'trace_missing', 'incomplete_trace'})
                    claim('cause_open', ref)
            self.assertLessEqual(len(traces), 1)
            self.assertEqual('cause_open' in claims, not traces)
            status = 'supported' if traces else 'partial'

        self.assertEqual(c['expected'], {'status': status, 'claims': claims, 'physical_effect': 'unconfirmed'})
        self.assertFalse(set(claims).intersection(c['forbidden']))
        self.assertIn('physical_effect_confirmed', c['forbidden'])

    def test_matrix_claims_have_exact_scope_and_typed_sources(self):
        for case in self.cases.values():
            with self.subTest(case=case['id']):
                self.check_case(case)

    def test_scope_mismatches_rejected(self):
        for field, value, reason in [('zone_id', 'hz_foreign', 'foreign zone'),
                                     ('zone_revision', 6, 'stale zone revision'),
                                     ('room_revision', 1, 'stale room revision')]:
            with self.subTest(field=field):
                scope = self.matrix['scopes']['manual']
                prior = scope[field]
                scope[field] = value
                try:
                    with self.assertRaisesRegex(AssertionError, reason):
                        self.check_case(self.cases['history-complete'])
                finally:
                    scope[field] = prior
        self.evidence['hist-off']['scope'] = 'fan'
        with self.assertRaisesRegex(AssertionError, 'wrong area or signal'):
            self.check_case(self.cases['history-complete'])

    def test_an_exact_timestamp_cannot_replace_trace_binding(self):
        trace = self.evidence['fan-safety-trace']
        original = deepcopy(trace)
        for field, value, reason in [('run_id', 'lab-fan-10', 'wrong run'),
                                     ('trigger_ref', 'fan-normal-event', 'wrong triggering event'),
                                     ('rule_revision', 'fixture-fan-r0', 'wrong historical rule'),
                                     ('attestation', 'time_match', 'unattested trace')]:
            with self.subTest(field=field):
                trace.update(original)
                trace[field] = value
                with self.assertRaisesRegex(AssertionError, reason):
                    self.check_case(self.cases['fan-safety'])

    def test_unselected_candidates_cannot_be_published_as_a_run(self):
        case = self.cases['light-choose-time']
        case['selected_event'] = 'shower-1'
        with self.assertRaisesRegex(AssertionError, 'no automatic selection'):
            self.check_case(case)
        case['selected_event'] = None
        shower_2 = self.evidence['shower-2']
        original = shower_2['at']
        shower_2['at'] = self.evidence['shower-1']['at']
        with self.assertRaisesRegex(AssertionError, 'ambiguous displayed time'):
            self.check_case(case)
        shower_2['at'] = original
        shower_2['scope'] = 'fan'
        with self.assertRaises(AssertionError):
            self.check_case(case)

    def test_windows_exclude_right_edge_and_late_knowledge(self):
        case = self.cases['history-complete']
        self.assertEqual(timestamp(case['window']['end']).astimezone(
            ZoneInfo(self.matrix['display_timezone'])).isoformat(), '2026-11-20T11:30:00+01:00')
        self.check_case(case)  # right edge exists as input but not as a claim
        self.evidence['hist-off']['known_at'] = '2026-11-20T10:30:01Z'
        case['expected']['claims']['ordered_changes'] = ['hist-left']
        self.check_case(case)
        self.evidence['hist-start']['at'] = case['window']['start']
        with self.assertRaisesRegex(AssertionError, 'start state must precede window'):
            self.check_case(case)

    def test_stale_revision_cannot_substitute_current_config(self):
        case = self.cases['exit-stale-revision']
        case['expected']['claims']['configured_policy'] = ['exit-config']
        with self.assertRaises(AssertionError):
            self.check_case(case)

    def test_selected_why_evidence_projects_to_existing_replay_types(self):
        for id_ in ('light-protected', 'light-no-trace', 'fan-normal', 'fan-safety', 'fan-unbound'):
            with self.subTest(case=id_):
                case = self.cases[id_]
                selected = self.evidence[case['selected_event']]
                replay = parse_replay({**{k: v for k, v in self.check_scope(case['scope']).items() if k in FIELDS},
                                       'mode': self.matrix['mode'], 'timestamp': selected['at'],
                                       'rule_revision': case['rule_revision']})
                kinds = {'sensor': 'sensor', 'trace': 'trace', 'device_report': 'device'}
                rows = [{'kind': kinds[r['kind']], 'timestamp': r['at'], 'source': 'lab:l1:' + ref,
                         'text': r.get('branch', r.get('value'))}
                        for ref in case['inputs'] if (r := self.evidence[ref])['kind'] in kinds]
                self.assertEqual(validate_replay_rows(replay, rows), rows)
                reply = replay_reply(replay, 'supported', rows)['brain']
                trace = case['expected']['status'] == 'supported'
                self.assertEqual(reply['synapse'], 'trace_confirmed' if trace else 'static')
                self.assertEqual({r['kind'] for r in reply['evidence']},
                                 {'sensor', 'device', 'trace'} if trace else {'sensor', 'device'})

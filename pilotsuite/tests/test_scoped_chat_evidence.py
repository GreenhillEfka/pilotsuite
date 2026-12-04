"""Product HTTP tests for the read-only scoped Styx turn (no HA or model)."""
import os
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from scoped_bath_fixture import BathSource
from scoped_kitchen_fixture import KitchenSource


class ScopedEvidenceTests(unittest.IsolatedAsyncioTestCase):
    async def start(self, **kwargs):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        with patch.dict(os.environ, {'PILOTSUITE_DATA_DIR': str(root),
                                     'PILOTSUITE_OPTIONS': str(root / 'absent.json')}, clear=True):
            config = replace(Settings.load(), chat_enabled=True, supervisor_token='',
                             ingress_allowed_peers=('127.0.0.1',), ha_ws_url='ws://127.0.0.1:1',
                             golden_zone_area_ids=(), ollama_port=1)
        app = create_app(config, **kwargs)
        self.service = app[SERVICE_KEY]
        return await self.enterAsyncContext(TestClient(TestServer(app, host='127.0.0.1')))

    async def ask(self, client, evidence, **overrides):
        return await client.post('/api/v1/chat', headers={'X-PilotSuite-Chat': '1'}, json={
            'mode': 'local', 'model': 'qwen3:0.6b',
            'messages': [{'role': 'user', 'content': 'Warum blieb das Licht an?'}],
            'scoped_evidence': evidence, **overrides,
        })

    async def test_scoped_turn_without_injection_never_falls_back(self):
        client = await self.start()
        response = await self.ask(client, {'view': 'light', 'revision': '1',
                                           'selected_at': '2026-11-20T10:05:00Z'})
        self.assertEqual(response.status, 503)
        self.assertEqual((await response.json())['evidence_view']['status'], 'unavailable')
        catalog = await (await client.get('/api/v1/chat/brain')).json()
        self.assertNotIn('evidence_views', catalog)

    async def fixture(self, case_id):
        source = BathSource(case_id)
        client = await self.start(brain_evidence_source=source)
        zone = await self.service.zones.save(dict(name='Beliebiger Anzeigename', area_ids=['A', 'B'],
                                                  extra_entity_ids=[], enabled=True, profile='observe'))
        source.bind(zone, areas={'bad': 'A', 'toilette': 'B'})
        return client, source, zone

    async def scoped(self, client, source, *, selected_at=None, **kwargs):
        request = {'view': source.view.id, 'revision': source.view.revision}
        if selected_at is not None:
            request['selected_at'] = selected_at
        question = source.fixture['questions'][source.case['question_id']]
        response = await self.ask(client, request, messages=[{'role':'user','content': question}], **kwargs)
        self.assertEqual(response.status, 200, await response.text())
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        return await response.json()

    def assert_case(self, body, source, *, trace):
        expected = source.case['expected']
        view = body['evidence_view']
        self.assertEqual(view['status'], expected['status'])
        self.assertEqual(view['claims'], expected['claims'])
        self.assertEqual(view['physical_effect'], expected['physical_effect'])
        self.assertEqual(view['synapse'], 'trace_confirmed' if trace else 'static')
        self.assertEqual({row['ref'] for row in view['evidence']},
                         {ref for ids in expected['claims'].values() for ref in ids})
        self.assertNotIn('archive', body)
        self.assertNotIn('brain', body)

    async def test_timeline_open_requires_a_current_recorder_event(self):
        from bound_kitchen_fixture import BoundKitchenSource

        source = BoundKitchenSource()
        client = await self.start(brain_evidence_source=source)
        await source.seed(self.service)
        why, history = source.views
        selector = dict(view=history.id, revision=history.revision)
        result = await (await self.ask(client, selector)).json()
        selection = result['evidence_view']['run_links']['kit-automatic-event']['selection']
        original = source.read

        async def without_event(view, candidate):
            rows = await original(view, candidate)
            if view == history:
                return tuple(row for row in rows if row.ref != 'kit-automatic-event')
            return rows

        source.read = without_event
        source.reads.clear()
        response = await self.ask(client, selection)
        self.assertEqual(response.status, 200)
        evidence = (await response.json())['evidence_view']
        self.assertEqual(evidence['status'], 'stale_context')
        self.assertEqual(evidence['evidence'], [])
        self.assertEqual(source.reads, [(history.id, None)])
        direct = {key: value for key, value in selection.items() if key != 'timeline_event'}
        self.assertEqual((await (await self.ask(client, direct)).json())['evidence_view']['status'], 'supported')

    async def test_bound_off_request_trace_gap_survives_a_contradictory_trace(self):
        from bound_kitchen_fixture import BoundKitchenSource

        source = BoundKitchenSource()
        client = await self.start(brain_evidence_source=source)
        await source.seed(self.service)
        why, history = source.views
        original = source.read

        async def contradictory(view, candidate):
            rows = await original(view, candidate)
            if view == why and candidate.run_id == 'lab-run-recorder':
                trace = next(row for row in rows if row.ref == 'kit-automatic-trace')
                rows += (replace(trace, ref='kit-recorder-contradiction', at='2026-11-20T10:16:01Z',
                                 event_ref=candidate.event_ref, run_id=candidate.run_id,
                                 data=dict(trace.data, run_id=candidate.run_id, trigger_ref=candidate.event_ref)),)
            return rows

        source.read = contradictory
        result = await (await self.ask(client, dict(view=history.id, revision=history.revision))).json()
        selection = result['evidence_view']['run_links']['kit-recorder-event']['selection']
        result = await (await self.ask(client, selection)).json()
        evidence = result['evidence_view']
        self.assertEqual(evidence['status'], 'partial')
        self.assertEqual(evidence['synapse'], 'static')
        self.assertNotIn('rule_revision', evidence)
        self.assertEqual(evidence['claims']['cause_open'], ['kit-recorder-gap'])
        self.assertEqual(evidence['claims']['light_reports_off'], ['kit-recorder-report'])
        self.assertIn('Die Ursache bleibt offen.', result['answer'])

    async def test_history_projection_uses_scoped_http_for_complete_and_partial_windows(self):
        for case_id, count in [('history-complete', 2), ('history-partial', 1)]:
            with self.subTest(case=case_id):
                client, source, _ = await self.fixture(case_id)
                views = (await (await client.get('/api/v1/chat/brain')).json())['evidence_views']
                self.assertEqual([(v['kind'], v['scope']['area_id'], v['times']) for v in views],
                                 [('history_30m', 'B', [])])
                view = (await self.scoped(client, source))['evidence_view']
                history = view['history']
                self.assertEqual(view['synapse'], 'static')
                self.assertEqual(history['window']['start_local'], '2026-11-20T11:00:00+01:00')
                self.assertEqual(len(history['changes']), count)
                self.assertEqual(history['start_state'] is None, count == 1)
                self.assertEqual(view['status'], 'partial' if count == 1 else 'supported')
                self.assertEqual({r['ref'] for r in view['evidence']},
                                 {ref for refs in source.case['expected']['claims'].values() for ref in refs})
                self.assertTrue(all(r['scope']['area_id'] == 'B' for r in view['evidence']))

    async def test_history_with_invalid_knowledge_time_fails_closed(self):
        client, source, _ = await self.fixture('history-complete')
        source.rows = tuple(replace(row, known_at='') if row.ref == 'hist-left' else row for row in source.rows)
        response = await self.ask(client, {'view': source.view.id, 'revision': source.view.revision})
        self.assertEqual(response.status, 503)
        view = (await response.json())['evidence_view']
        self.assertEqual(view['evidence'], [])
        self.assertEqual(view['synapse'], 'static')

    async def test_exact_light_trace_keeps_hand_request_sensor_and_device_distinct(self):
        client, source, _ = await self.fixture('light-protected')
        at = source.view.candidates[0].at
        body = await self.scoped(client, source, selected_at=at)
        self.assert_case(body, source, trace=True)
        self.assertIn('Duschschutz', body['answer'])
        self.assertIn('Aus wurde angefordert', body['answer'])
        self.assertIn('Das Licht meldete „an“', body['answer'])
        self.assertIn('Physische Wirkung ist nicht belegt', body['answer'])
        rows = {row['kind']: row for row in body['evidence_view']['evidence']}
        self.assertEqual(rows['manual_input']['scope']['area_id'], 'B')
        self.assertEqual(rows['device_report']['scope']['area_id'], 'A')
        self.assertEqual(rows['sensor']['timestamp'], at)
        self.assertEqual(body['evidence_view']['selected_at'], at)

    async def test_light_without_trace_preserves_reports_and_leaves_cause_open(self):
        client, source, _ = await self.fixture('light-no-trace')
        body = await self.scoped(client, source, selected_at=source.view.candidates[0].at)
        self.assert_case(body, source, trace=False)
        self.assertIn('Warum das Licht an blieb, ist offen', body['answer'])
        self.assertNotIn('Duschschutz', body['answer'])

    async def test_fan_uses_selected_normal_or_safety_trace_not_report(self):
        for case_id, wording, forbidden in (('fan-normal', 'regulären Nachlauf', 'Sicherheitsabschaltung'),
                                             ('fan-safety', 'Sicherheitsabschaltung', 'regulären Nachlauf'),
                                             ('fan-unbound', 'Ursache bleibt offen', 'Sicherheitsabschaltung')):
            with self.subTest(case=case_id):
                client, source, _ = await self.fixture(case_id)
                body = await self.scoped(client, source, selected_at=source.view.candidates[0].at)
                self.assert_case(body, source, trace=case_id != 'fan-unbound')
                self.assertIn(wording, body['answer'])
                self.assertNotIn(forbidden, body['answer'])
                self.assertIn('Der Lüfter meldete „aus“', body['answer'])

    async def test_config_rule_only_even_without_recorder_or_trace(self):
        client, source, _ = await self.fixture('exit-config-only')
        body = await self.scoped(client, source)
        self.assert_case(body, source, trace=False)
        self.assertIn('Beim Verlassen startet der Nachlauf', body['answer'])
        self.assertIn('sofern der Duschschutz nicht aktiv ist und keine Handbedienung Vorrang hat', body['answer'])
        self.assertIn('keine Aussage über eine Ausführung', body['answer'])
        self.assertEqual(body['evidence_view']['rule_revision'], 'fixture-exit-r2')
        # No explicit revision in a reviewed view means resolve current at as_of.
        source.update(rule_revision=None, revision='2')
        self.assert_case(await self.scoped(client, source), source, trace=False)

    async def test_config_stale_revision_never_substitutes_current_policy(self):
        client, source, _ = await self.fixture('exit-stale-revision')
        body = await self.scoped(client, source)
        self.assert_case(body, source, trace=False)
        self.assertIn('ausgewählte Regelrevision ist veraltet', body['answer'])
        self.assertNotIn('Beim Verlassen startet', body['answer'])
        self.assertNotIn('rule_revision', body['evidence_view'])

    async def test_config_reports_missing_or_ambiguous_known_revision(self):
        client, source, _ = await self.fixture('exit-config-only')
        config = source.rows[0]
        source.rows = (replace(config, known_at='2026-11-20T10:30:01Z'),)
        source.update(revision='2')
        body = await self.scoped(client, source)
        self.assertEqual(body['evidence_view']['evidence'], [])
        self.assertEqual(body['evidence_view']['status'], 'partial')
        self.assertIn('keine gültige Regelrevision', body['answer'])
        source.rows = (replace(config, data={**config.data, 'valid_until': source.view.as_of}),)
        source.update(revision='3')
        self.assertEqual((await self.scoped(client, source))['evidence_view']['claims'], {})
        source.rows = (config, replace(config, ref='competing', data={**config.data, 'rule_revision': 'competing'}))
        source.update(revision='4')
        body = await self.scoped(client, source)
        self.assertEqual(body['evidence_view']['evidence'], [])
        self.assertEqual(body['evidence_view']['status'], 'partial')
        self.assertIn('mehrere gültige Konfigurationen', body['answer'])

    async def test_catalog_offers_only_sorted_times_before_explicit_selection(self):
        client, source, zone = await self.fixture('light-choose-time')
        times = [source.fixture['evidence'][ref]['at']
                 for ref in source.case['expected']['claims']['choose_time_explicitly']]
        response = await client.get('/api/v1/chat/brain')
        self.assertEqual(response.status, 200)
        [view] = (await response.json())['evidence_views']
        self.assertEqual(set(view), {'view', 'revision', 'kind', 'scope', 'times', 'subject'})
        self.assertEqual(view['subject'], 'light')
        self.assertEqual(view['times'], times)
        self.assertEqual(source.reads, [])
        body = await self.scoped(client, source)
        self.assertEqual(body['evidence_view']['status'], source.case['expected']['status'])
        self.assertEqual(body['evidence_view']['claims'], {})
        self.assertEqual(body['evidence_view']['evidence'], [])
        self.assertEqual(source.reads, [])

        # Deliberately mix a second run into the source frame; only the chosen run may surface.
        first = BathSource('light-protected')
        first.bind(zone, areas={'bad': 'A', 'toilette': 'B'})
        second = source.view.candidates[0]
        source.rows = (*first.rows, replace(first.rows[1], ref=second.event_ref, at=second.at,
                                            event_ref=second.event_ref, run_id=second.run_id))
        source.update(revision='2')
        [view] = (await (await client.get('/api/v1/chat/brain')).json())['evidence_views']
        self.assertEqual(view['revision'], '2')
        body = await self.scoped(client, source, selected_at=times[1])
        self.assertEqual(body['evidence_view']['claims'], {'sensor_on': [second.event_ref]})
        self.assertEqual(body['evidence_view']['synapse'], 'static')
        self.assertEqual(source.reads[0][1], second)

    async def test_two_runs_at_same_time_cannot_be_selected_by_that_time(self):
        client, source, _ = await self.fixture('light-choose-time')
        first, second = source.view.candidates
        source.update(candidates=(first, replace(second, at=first.at)), revision='2')
        [view] = (await (await client.get('/api/v1/chat/brain')).json())['evidence_views']
        self.assertEqual(view['times'], [])
        body = await self.scoped(client, source, selected_at=first.at)
        self.assertEqual(body['evidence_view']['status'], 'selection_required')
        self.assertEqual(body['evidence_view']['evidence'], [])
        self.assertEqual(source.reads, [])

    async def test_nearby_or_conflicting_trace_never_replaces_exact_binding(self):
        client, source, _ = await self.fixture('light-protected')
        manual, sensor, trace, device = source.rows
        alternatives = [replace(trace, data={**trace.data, field: value}) for field, value in (
            ('trigger_ref', 'same-time-other-event'), ('run_id', 'other-run'),
            ('rule_id', 'other-rule'), ('rule_revision', 'different-revision'),
            ('action_path', ''), ('attestation', 'timing_only'))]
        alternatives.extend((replace(trace, scope=replace(trace.scope, room_revision=600)),
                             replace(trace, scope=replace(trace.scope, signal='binary_sensor.replaced')),
                             replace(trace, scope=replace(trace.scope, zone_id='outside-zone')),
                             replace(trace, known_at='2026-11-20T10:30:01Z')))
        frames = [(alternative,) for alternative in alternatives] + [
            (trace, replace(trace, ref='competing')),
            (trace, trace, replace(trace, ref='competing')),
        ]
        for generation, candidates in enumerate(frames, start=2):
            with self.subTest(generation=generation):
                source.rows = (manual, sensor, device, *candidates)
                source.update(revision=str(generation))
                result = (await self.scoped(client, source, selected_at=sensor.at))['evidence_view']
                self.assertEqual(result['status'], 'partial')
                self.assertEqual(result['synapse'], 'static')
                self.assertEqual({row['ref'] for row in result['evidence']}, {manual.ref, sensor.ref, device.ref})

    async def test_expired_catalog_version_and_cloud_or_mixed_turns_read_nothing(self):
        client, source, _ = await self.fixture('light-protected')
        old = {'view': source.view.id, 'revision': '1', 'selected_at': source.view.candidates[0].at}
        source.update(revision='2')
        self.assertEqual((await (await self.ask(client, old)).json())['evidence_view']['status'], 'stale_context')
        valid = {**old, 'revision': '2'}
        for overrides in ({'mode': 'cloud', 'cloud_consent': True}, {'brain': {}}, {'archive': {}},
                          {'cloud_consent': True}):
            self.assertEqual((await self.ask(client, valid, **overrides)).status, 400)
        self.assertEqual((await self.ask(client, {**valid, 'selected_at': '2026-11-20T10:05:00+00:00'})).status, 400)
        self.assertEqual(source.reads, [])

    async def test_zone_or_source_change_during_read_discards_original_evidence(self):
        for change in ('zone', 'source'):
            with self.subTest(change=change):
                client, source, zone = await self.fixture('light-protected')

                async def invalidate():
                    if change == 'zone':
                        await self.service.zones.save(dict(name='Revised', area_ids=['A'], extra_entity_ids=[],
                                                          enabled=True, profile='observe'),
                                                      zone['zone_id'], zone['revision'])
                    else:
                        source.update(revision='2')

                source.before_return = invalidate
                body = await self.scoped(client, source, selected_at=source.view.candidates[0].at)
                self.assertEqual(body['evidence_view']['status'], 'stale_context')
                self.assertEqual(body['evidence_view']['evidence'], [])
                self.assertEqual(body['evidence_view']['synapse'], 'static')
                self.assertNotIn('Duschschutz', body['answer'])

    async def test_read_timeout_is_a_bounded_unavailable_turn(self):
        client, source, _ = await self.fixture('exit-config-only')

        async def unavailable():
            raise TimeoutError('source-only details')

        source.before_return = unavailable
        response = await self.ask(client, {'view': source.view.id, 'revision': source.view.revision})
        self.assertEqual(response.status, 503)
        body = await response.json()
        self.assertEqual(body['evidence_view']['status'], 'unavailable')
        self.assertEqual(body['evidence_view']['evidence'], [])
        self.assertNotIn('source-only details', body['answer'])

    async def test_bad_adapter_value_error_does_not_leak_to_browser(self):
        client, source, _ = await self.fixture('exit-config-only')

        async def invalid():
            raise ValueError('source-only details')

        source.before_return = invalid
        response = await self.ask(client, {'view': source.view.id, 'revision': source.view.revision})
        self.assertEqual(response.status, 503)
        self.assertNotIn('source-only details', await response.text())

    async def kitchen(self):
        source = KitchenSource()
        client = await self.start(brain_evidence_source=source)
        definition = dict(extra_entity_ids=[], enabled=True, profile='observe')
        zone = await self.service.zones.save(dict(definition, name='Anzeigename A', area_ids=['A']))
        other = await self.service.zones.save(dict(definition, name='Anzeigename B', area_ids=['B']))
        source.bind(zone, other, area='A', foreign_area='B')
        return client, source, zone

    async def test_off_request_separates_guard_decision_ownership_command_and_report(self):
        client, source, _ = await self.kitchen()
        selection = {'view': 'kitchen-off-request', 'revision': '1'}
        times = [f'2026-11-20T10:{minute}:00Z' for minute in ('02', '05', '08', '12', '16', '21')]
        report = await (await client.get('/api/v1/chat/brain')).json()
        self.assertEqual(report['evidence_views'][0]['times'], times)
        self.assertEqual(report['evidence_views'][0]['topic'], 'off_request')
        for patch_ in ({}, {'selected_at': '2026-11-20T10:03:00Z'}):
            unset = (await (await self.ask(client, {**selection, **patch_})).json())['evidence_view']
            self.assertEqual((unset['status'], unset['evidence'], unset['synapse']), ('selection_required', [], 'static'))
        stale = (await (await self.ask(client, {**selection, 'revision': '0', 'selected_at': times[0]})).json())['evidence_view']
        self.assertEqual((stale['status'], stale['evidence'], stale['synapse']), ('stale_context', [], 'static'))
        self.assertEqual(source.reads, [])

        cases = (
            ('early', 'off_request_too_early_branch', 'zu früh', 'on'),
            ('superseded', 'off_request_superseded_branch', 'überholt', 'on'),
            ('manual', 'manual_priority_branch', 'Handvorrang', 'on'),
            ('automatic', 'automatic_off_branch', 'Aus-Auftrag ausgelöst', 'off'),
            ('recorder', None, 'Ursache bleibt offen', 'off'),
            ('foreign', None, 'Ursache bleibt offen', None),
        )
        for at, (case, branch, words, device) in zip(times, cases, strict=True):
            with self.subTest(case=case):
                response = await self.ask(client, {**selection, 'selected_at': at})
                self.assertEqual(response.status, 200)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                body = await response.json()
                view = body['evidence_view']
                expected = {'sensor_off': [f'kit-{case}-event']}
                if branch:
                    expected[branch] = [f'kit-{case}-trace']
                if device:
                    expected[f'light_reports_{device}'] = [f'kit-{case}-report']
                if case == 'recorder':
                    expected['cause_open'] = ['kit-recorder-gap']
                self.assertEqual(view['claims'], expected)
                self.assertCountEqual([r['ref'] for r in view['evidence']], [i for refs in expected.values() for i in refs])
                self.assertTrue(all(r['scope']['area_id'] == 'A' for r in view['evidence']))
                self.assertEqual(view['status'], 'supported' if branch else 'partial')
                self.assertEqual(view['synapse'], 'trace_confirmed' if branch else 'static')
                self.assertEqual(view['physical_effect'], 'unconfirmed')
                self.assertIn(words, body['answer'])
                self.assertIn('Physische Wirkung ist nicht belegt', body['answer'])
                self.assertNotIn('brain', body)
                self.assertNotIn('archive', body)

    async def test_off_request_and_history_share_exact_state_source(self):
        client, _, _ = await self.kitchen()
        at = '2026-11-20T10:12:00Z'
        why = (await (await self.ask(client, {'view': 'kitchen-off-request', 'revision': '1',
                                             'selected_at': at})).json())['evidence_view']
        history = (await (await self.ask(client, {'view': 'kitchen-history', 'revision': '1'})).json())['evidence_view']
        ref = 'kit-automatic-event'
        [event] = [r for r in history['history']['changes'] if r['at'] == at]
        self.assertEqual(event['id'], ref)
        status = ('supported', 'static', 'unconfirmed')
        self.assertEqual(tuple(history[k] for k in ('status', 'synapse', 'physical_effect')), status)
        self.assertFalse(any(r['kind'] in ('trace', 'device_report') for r in history['evidence']))
        for view in (why, history):
            rows = [r for r in view['evidence'] if r['ref'] == ref]
            self.assertEqual(len(rows), 1)
            row = rows[0]
            self.assertEqual((row['source'], row['timestamp'], row['kind'], row['scope']),
                             (f'fixture:{ref}', at, 'state_change', history['scope']))

    async def test_off_request_rejects_unbound_target_or_wrong_historical_rule(self):
        client, source, _ = await self.kitchen()
        original = source.rows
        for revision, (field, wrong) in enumerate((('target', None), ('target', 'light.lab_other'),
                                                    ('rule_revision', 'fixture-vacancy-r1'),
                                                    ('trigger_ref', 'same-time-foreign-event')), start=2):
            with self.subTest(field=field, wrong=wrong):
                source.rows = tuple(replace(row, data={**row.data, field: wrong})
                                    if row.ref == 'kit-automatic-trace' else row for row in original)
                why, history = source.catalog()
                source.views = (replace(why, revision=str(revision)), history)
                response = await self.ask(client, {'view': why.id, 'revision': str(revision),
                                                   'selected_at': '2026-11-20T10:12:00Z'})
                body = await response.json()
                view = body['evidence_view']
                self.assertEqual((view['status'], view['synapse']), ('partial', 'static'))
                self.assertEqual(view['claims'], {'sensor_off': ['kit-automatic-event'],
                                                  'light_reports_off': ['kit-automatic-report']})
                self.assertNotIn('Automatikbesitz', body['answer'])
                self.assertIn('Regelspur', body['answer'])

    async def test_off_request_never_reads_after_scope_was_revised(self):
        client, source, zone = await self.kitchen()
        await self.service.zones.save(dict(name='A2', area_ids=['A'], extra_entity_ids=[],
                                           enabled=True, profile='observe'), zone['zone_id'], zone['revision'])
        catalog = (await (await client.get('/api/v1/chat/brain')).json())['evidence_views']
        self.assertEqual(catalog, [])
        old = {'view': 'kitchen-off-request', 'revision': '1', 'selected_at': '2026-11-20T10:12:00Z'}
        view = (await (await self.ask(client, old)).json())['evidence_view']
        self.assertEqual((view['status'], view['evidence'], view['synapse']), ('stale_context', [], 'static'))
        self.assertEqual(source.reads, [])

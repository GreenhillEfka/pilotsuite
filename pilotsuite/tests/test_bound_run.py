"""One explicit stored presence-role path, exercised through both HTTP surfaces."""
from copy import deepcopy
from collections.abc import Awaitable, Callable
from dataclasses import asdict, replace
from types import MappingProxyType
import unittest

from organization_support import SAMPLE, payload, seed
from pilotsuite.service import PilotSuiteService
from pilotsuite.core.organization import fingerprint
from pilotsuite.core.scoped_chat_evidence import Candidate, EvidenceRow, EvidenceView, Scope
import test_scoped_chat_evidence as support

AT = '2026-11-20T10:05:00Z'
LATER = '2026-11-20T10:05:01Z'
AUTOMATION = 'automation.legacy_presence'
SIGNAL = 'binary_sensor.room_motion'


class LocalRunSource:
    def __init__(self):
        self.reads = []
        self.before_return: Callable[[], Awaitable[None]] | None = None
        self.attestation: str | None = 'fixture_exact'
        self.trace_revision: str | None = None
        self.trace_overrides: dict[str, str | None] = {}
        self.recorder_only_at: str | None = None
        self.same_time = False

    async def seed(self, service):
        registry = await seed(service)
        zone = await service.zones.save(dict(name='Synthetischer Teilraum', area_ids=['room', 'other'],
                                              extra_entity_ids=[], enabled=True, profile='observe'))
        self.zone = zone['zone_id']
        self.saved = await service.organization_save(self.zone, payload(zone['revision']))
        profile = (await service.context.get(self.zone))['organization']
        revision = self.saved['revision']
        self.registry_data = dict(ha_instance='fixture-ha', revision='registry-1', complete=True,
                                  entities=list(deepcopy(registry).values()))
        self.scope = Scope(self.zone, revision, 'room', revision, SIGNAL)
        self.view = EvidenceView('presence-run', 'run-catalog-1', 'why', self.scope, SAMPLE['id'],
                                 fingerprint(SAMPLE), '2026-11-20T10:30:00Z', device='light.lab_room')
        # Keep the same test runnable at the old HTTP baseline for the RED receipt.
        if 'binding' in EvidenceView.__dataclass_fields__:
            from pilotsuite.core.bound_run import Binding, Identity
            self.view = replace(self.view, binding=Binding('fixture-ha', 'registry-1', fingerprint(profile),
                Identity(SIGNAL, 'homekit_controller', 'hardware-motion'),
                Identity(AUTOMATION, 'automation', 'synthetic-presence')))
        self.record_traces(self.view)

    def record_traces(self, basis):
        """Fixture authoring only. A subsequent read cannot re-stamp these rows."""
        binding = basis.binding
        revision = fingerprint({'profile_revision': binding.profile_hash,
                                'signal_identity': asdict(binding.signal)}) if binding else None
        self._recorded_traces = {run: EvidenceRow('trace-' + run, 'trace', basis.scope, at,
            MappingProxyType(dict(attestation='fixture_exact', rule_id=basis.rule_id, rule_revision=basis.rule_revision,
                run_id=run, trigger_ref=event, action_path='action/0', branch='presence_evaluated', binding_revision=revision)),
            event_ref=event, run_id=run)
            for at, event, run in ((AT, 'motion-1', 'run-1'), (LATER, 'motion-other', 'run-other'))}

    def registry(self):
        return deepcopy(self.registry_data)

    def catalog(self) -> tuple[EvidenceView, ...]:
        return (replace(self.view, candidates=(Candidate(AT, 'motion-1', 'run-1'),
                    Candidate(AT if self.same_time else LATER, 'motion-other', 'run-other'))),)

    async def read(self, view, candidate):
        self.reads.append(candidate)
        if self.before_return:
            await self.before_return()
        def row(ref, kind, **data):
            return EvidenceRow(ref, kind, view.scope, candidate.at, data,
                               event_ref=candidate.event_ref, run_id=candidate.run_id)
        rows = [row(candidate.event_ref, 'sensor', value='off'),
                row('reported-' + candidate.run_id, 'device_report', device=view.device, value='on')]
        recorded = self._recorded_traces.get(candidate.run_id)
        if self.attestation is not None and recorded and recorded.at != self.recorder_only_at:
            trace = dict(recorded.data, attestation=self.attestation)
            if self.trace_revision is not None:
                trace['rule_revision'] = self.trace_revision
            rows.append(replace(recorded, data={**trace, **self.trace_overrides}))
        # A valid-looking adjacent-frame stimulus must not be merged into this frame.
        if candidate.at == AT:
            rows.append(EvidenceRow('nearby-report', 'device_report', view.scope, LATER,
                        {'device': view.device, 'value': 'off'}, event_ref='motion-other', run_id='run-other'))
        return tuple(rows)


class BoundRunTests(unittest.IsolatedAsyncioTestCase):
    service: PilotSuiteService
    start = support.ScopedEvidenceTests.start
    ask = support.ScopedEvidenceTests.ask

    async def asyncSetUp(self):
        self.source = LocalRunSource()
        self.client = await self.start(brain_evidence_source=self.source)
        await self.source.seed(self.service)
        self.path = f'/api/v1/zones/{self.source.zone}/organization/run-evidence'
        self.base = {'view': 'presence-run', 'revision': 'run-catalog-1'}

    async def inspector(self, selection=None, automation=AUTOMATION):
        return await self.client.post(self.path, headers={'X-PilotSuite-Chat':'1'},
            json={'automation_id': automation, 'selection': self.base if selection is None else selection})

    async def chat(self, selection=None, question='Warum blieb das Licht an?'):
        return await self.ask(self.client, self.base if selection is None else selection,
                              messages=[{'role':'user','content':question}])

    async def test_same_selected_run_and_refs_on_both_surfaces(self):
        catalog = await self.client.get(self.path)
        self.assertEqual(catalog.status, 200, await catalog.text())
        [option] = (await catalog.json())['views']
        self.assertEqual((option['automation_id'], option['times']), (AUTOMATION, [AT, LATER]))
        questions = ['Was ist bei der Anwesenheitsregel passiert?', 'Weshalb meldete die Lampe weiterhin an?']
        for response in [await self.inspector(), *[await self.chat(question=q) for q in questions]]:
            view = (await response.json())['evidence_view']
            self.assertEqual((view['status'], view['evidence'], view['synapse']), ('selection_required', [], 'static'))
        self.assertEqual(self.source.reads, [])
        explicit = {**self.base, 'selected_at': AT}
        responses = [await self.inspector(explicit), *[await self.chat(explicit, q) for q in questions]]
        self.assertTrue(all(response.status == 200 for response in responses))
        views = [(await response.json())['evidence_view'] for response in responses]
        for view in views:
            self.assertEqual(view, views[0])
            self.assertEqual((view['run_id'], view['event_ref'], view['rule_revision']),
                             ('run-1', 'motion-1', fingerprint(SAMPLE)))
            self.assertEqual({r['ref'] for r in view['evidence']}, {'motion-1', 'reported-run-1', 'trace-run-1'})
            self.assertEqual((view['synapse'], view['physical_effect']), ('trace_confirmed', 'unconfirmed'))
        later = (await (await self.inspector({**self.base, 'selected_at': LATER})).json())['evidence_view']
        self.assertEqual(later['run_id'], 'run-other')
        self.assertEqual([c.run_id for c in self.source.reads], ['run-1'] * 3 + ['run-other'])

    async def test_binding_failures_deny_before_read_and_distinguish_reason(self):
        data = self.source.registry_data
        original = deepcopy(data)
        edits = (
            ('identity_replaced', lambda r: next(e for e in r['entities'] if e['entity_id'] == SIGNAL).update(unique_id='replacement')),
            ('identity_ambiguous', lambda r: r['entities'].append(dict(next(e for e in r['entities'] if e['entity_id'] == SIGNAL), entity_id='binary_sensor.copy'))),
            ('source_missing', lambda r: r.update(entities=[e for e in r['entities'] if e['entity_id'] != SIGNAL])),
            ('registry_incomplete', lambda r: r.update(complete=False)),
            ('stale_context', lambda r: r.update(revision='registry-2')),
            ('registry_instance_mismatch', lambda r: r.update(ha_instance='different-fixture')),
        )
        for reason, edit in edits:
            with self.subTest(reason=reason):
                self.source.registry_data = deepcopy(original)
                edit(self.source.registry_data)
                for response in (await self.inspector({**self.base, 'selected_at': AT}),
                                 await self.chat({**self.base, 'selected_at': AT})):
                    view = (await response.json())['evidence_view']
                    self.assertEqual(view.get('reason', view['status']), reason)
                    self.assertEqual((view['evidence'], view['synapse']), ([], 'static'))
                    self.assertNotIn('run_id', view)
        self.assertEqual(self.source.reads, [])

    async def test_same_time_and_unknown_time_do_not_auto_select(self):
        self.source.same_time = True
        for at in (AT, LATER):
            for response in (await self.inspector({**self.base, 'selected_at': at}),
                             await self.chat({**self.base, 'selected_at': at})):
                self.assertEqual((await response.json())['evidence_view']['status'], 'selection_required')
        self.assertEqual(self.source.reads, [])

    async def test_binding_change_while_reading_discards_evidence(self):
        async def change():
            change = payload(self.source.saved['revision'])
            change['assignments']['presence_sources'] = ['binary_sensor.room_door']
            await self.service.organization_save(self.source.zone, change)
        self.source.before_return = change
        view = (await (await self.chat({**self.base, 'selected_at': AT})).json())['evidence_view']
        self.assertEqual(view['status'], 'stale_context')
        self.assertEqual((view['evidence'], view['synapse']), ([], 'static'))
        self.assertNotIn('run_id', view)
        self.assertEqual(len(self.source.reads), 1)

    async def test_unattested_trace_retains_report_without_cause_or_pulse(self):
        selection = {**self.base, 'selected_at': AT}
        for self.source.attestation, self.source.trace_revision in (
                (None, None), ('incomplete', None), ('fixture_exact', 'wrong-historical-revision')):
            for response in (await self.inspector(selection), await self.chat(selection)):
                body = await response.json()
                view = body['evidence_view']
                self.assertEqual((view['status'], view['synapse'], view['physical_effect']),
                                 ('partial', 'static', 'unconfirmed'))
                self.assertEqual({row['ref'] for row in view['evidence']}, {'motion-1', 'reported-run-1'})
                self.assertNotIn('rule_revision', view)
                self.assertIn('Die Ursache bleibt offen.', body['answer'])

    async def test_presence_trace_cannot_inherit_missing_or_wrong_historical_profile_or_signal(self):
        selection = {**self.base, 'selected_at': AT}
        binding = self.source.view.binding
        assert binding is not None
        fields = {'profile_revision': binding.profile_hash, 'signal_identity': asdict(binding.signal)}
        cases = [{'rule_revision': None}, {'rule_revision': 'different-historical-rule'}, {'binding_revision': None},
                 *[{'binding_revision': fingerprint({**fields, key: 'different-historical-value'})} for key in fields]]
        for overrides in cases:
            with self.subTest(overrides=overrides):
                self.source.trace_overrides = overrides
                for response in (await self.inspector(selection), await self.chat(selection)):
                    body = await response.json()
                    view = body['evidence_view']
                    self.assertEqual((view['status'], view['synapse']), ('partial', 'static'))
                    self.assertEqual({row['ref'] for row in view['evidence']}, {'motion-1', 'reported-run-1'})
                    self.assertNotIn('historical_binding', view)
                    self.assertIn('Die Ursache bleibt offen.', body['answer'])

    async def test_stale_catalog_and_wrong_automation_are_not_substituted(self):
        selection = {**self.base, 'selected_at': AT}
        stale = {**selection, 'revision': 'catalog-obsolete'}
        for response in [await self.inspector(stale), await self.chat(stale),
                         await self.inspector(selection, automation='automation.audit_01')]:
            view = (await response.json())['evidence_view']
            self.assertEqual((view['status'], view['evidence'], view['synapse']), ('stale_context', [], 'static'))
            self.assertNotIn('run_id', view)
        self.assertEqual(self.source.reads, [])

    async def test_fixture_reuses_original_trace_when_catalog_rule_revision_changes(self):
        selection = {**self.base, 'selected_at': AT}
        original = (await (await self.inspector(selection)).json())['evidence_view']
        self.assertEqual(original['synapse'], 'trace_confirmed')
        self.source.view = replace(self.source.view, rule_revision='later-rule-revision')
        moved = (await (await self.inspector(selection)).json())['evidence_view']
        self.assertEqual((moved['run_id'], moved['synapse']), ('run-1', 'static'))
        self.assertNotIn('historical_binding', moved)

    async def test_structural_contract_and_new_read_boundary(self):
        body = {'revision': self.source.saved['revision'], 'automation_ids': [AUTOMATION]}
        path = self.path.replace('/run-evidence', '/analyze')
        self.assertEqual((await self.client.post(path, json={**body, 'selected_at': AT})).status, 400)
        report = await self.client.post(path, json=body)
        self.assertEqual(report.status, 200)
        self.assertNotIn('evidence_view', await report.json())
        body = {'automation_id': AUTOMATION, 'selection': {**self.base, 'selected_at': AT}}
        self.assertEqual((await self.client.post(self.path, json=body)).status, 403)
        response = await self.client.post(self.path, json=body, headers={
            'X-PilotSuite-Chat': '1', 'Sec-Fetch-Site': 'cross-site'})
        self.assertEqual(response.status, 403)
        self.assertEqual(self.source.reads, [])
        self.assertEqual(getattr(self.service.client.organization_set_name, 'await_count'), 0)
        self.assertEqual(getattr(self.service.client.call_bounded_service, 'await_count'), 0)

    async def test_default_has_no_bound_inspector_or_fallback(self):
        client = await self.start()
        self.assertEqual((await client.get(self.path)).status, 404)
        self.assertEqual((await client.post(self.path, json={})).status, 404)
        self.assertNotIn('assets/organization.js', await (await client.get('/')).text())
        response = await self.ask(client, {**self.base, 'selected_at': AT})
        self.assertEqual(response.status, 503)
        self.assertEqual((await response.json())['evidence_view']['status'], 'unavailable')

    async def test_explicit_bound_source_cannot_downgrade_to_unbound_projection(self):
        self.source.view = replace(self.source.view, binding=None)
        response = await self.chat({**self.base, 'selected_at': AT})
        view = (await response.json())['evidence_view']
        self.assertEqual((view['status'], view['evidence'], view['synapse']), ('stale_context', [], 'static'))
        self.assertEqual(self.source.reads, [])

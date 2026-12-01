"""Independent synthetic Whirlpool source and shared product HTTP regression."""
from copy import deepcopy
from dataclasses import replace
from datetime import UTC, datetime
import unittest
from unittest.mock import AsyncMock

from pilotsuite.core.bound_run import Binding, Identity
from pilotsuite.core.organization import fingerprint
from pilotsuite.core.scoped_chat_evidence import Candidate, EvidenceRow, EvidenceView, Scope
from pilotsuite.service import PilotSuiteService
import test_scoped_chat_evidence as support


AT = '2026-11-20T18:20:00Z'
DECISION_AT = '2026-11-20T18:20:02Z'
AUTOMATION = 'automation.fixture_whirlpool'
SIGNAL = 'binary_sensor.fixture_whirlpool_request'
DEVICE = 'switch.fixture_whirlpool'
RULE = 'fixture-whirlpool-policy'
REVISION = 'fixture-whirlpool-r7'
QUESTION = 'Warum lief der Whirlpool-Ablauf nicht?'


class WhirlpoolSource:
    def __init__(self, case='blocked'):
        self.case = case
        self.reads = []

    async def seed(self, service):
        entries = [dict(entity_id=eid, name=name, platform=platform, unique_id=uid,
                        area_id='spa_lab', disabled_by=None)
                   for eid, name, platform, uid in ((SIGNAL, 'Synthetisches Startsignal', 'template', 'fixture-spa-request'),
                                                   (AUTOMATION, 'Synthetischer Whirlpool-Ablauf', 'automation', RULE))]
        self.registry_data = dict(ha_instance='fixture-whirlpool-ha', revision='registry-1', complete=True,
                                  entities=entries)
        await service.world.replace(dict(areas=[dict(area_id='spa_lab', name='Whirlpool-Labor'),
                                                 dict(area_id='other_lab', name='Fremdlabor')],
            entities=entries, states=[dict(entity_id=e['entity_id'], state='on', attributes={}) for e in entries]))
        service._connected = service._stream_connected = True
        service._last_refresh_at = datetime.now(UTC).isoformat()
        async def read(entity_id):
            return deepcopy(next(e for e in entries if e['entity_id'] == entity_id))
        service.client.organization_registry = AsyncMock(side_effect=read)
        for method in ('organization_set_name', 'call_bounded_service', 'helper_create_timer', 'helper_delete_timer'):
            setattr(service.client, method, AsyncMock(side_effect=AssertionError('No writes in the lab')))
        await service._derive()
        async def zone(name, area):
            return await service.zones.save(dict(name=name, area_ids=[area], extra_entity_ids=[], enabled=True, profile='observe'))
        home = await zone('Whirlpool-Labor', 'spa_lab')
        foreign = await zone('Fremdlabor', 'other_lab')
        self.zone = home['zone_id']
        self.foreign_scope = Scope(foreign['zone_id'], foreign['revision'], 'other_lab', foreign['revision'], SIGNAL)
        saved = await service.organization_save(self.zone, dict(revision=home['revision'], timing='observe',
            assignments=dict(presence_sources=[SIGNAL], presence_automations=[AUTOMATION]), confirm=True))
        profile = (await service.context.get(self.zone))['organization']
        scope = Scope(self.zone, saved['revision'], 'spa_lab', saved['revision'], SIGNAL)
        self.view = EvidenceView('whirlpool-start', 'catalog-' + self.case, 'why', scope, RULE, REVISION,
            '2026-11-20T18:25:00Z', candidates=(Candidate(AT, 'spa-request', 'spa-window'),),
            device=DEVICE, topic='whirlpool_start', binding=Binding('fixture-whirlpool-ha', 'registry-1',
                fingerprint(profile), Identity(SIGNAL, 'template', 'fixture-spa-request'), Identity(AUTOMATION, 'automation', RULE)))

    def registry(self):
        return deepcopy(self.registry_data)

    def catalog(self):
        return (self.view,)

    async def read(self, view, candidate):
        self.reads.append(candidate)
        event = dict(event_ref=candidate.event_ref, run_id=candidate.run_id)
        trigger = EvidenceRow(candidate.event_ref, 'sensor', view.scope, candidate.at, {'value': 'on'}, **event)
        ref = 'spa-block' if self.case == 'blocked' else 'decoy-' + self.case
        decision = EvidenceRow(ref, 'trace', view.scope, DECISION_AT,
            dict(attestation='fixture_exact', rule_id=RULE, rule_revision=REVISION, run_id=candidate.run_id,
                 trigger_ref=candidate.event_ref, action_path='action/0', branch='start_blocked', target=DEVICE), **event)
        if self.case == 'blocked':
            return trigger, decision
        if self.case == 'foreign':
            return trigger, replace(decision, scope=self.foreign_scope)
        if self.case == 'revision':
            return trigger, replace(decision, data={**decision.data, 'rule_revision': 'fixture-whirlpool-r6'})
        if self.case == 'wrong-target':
            return trigger, replace(decision, data={**decision.data, 'target': 'switch.fixture_other'})
        if self.case == 'inactive-request':
            return replace(trigger, data={'value': 'off'}), decision
        if self.case == 'contradiction':
            return trigger, decision, EvidenceRow('spa-trace-gap', 'gap', view.scope, DECISION_AT,
                dict(source='trace', reason='trace_missing'), **event)
        if self.case == 'missing':
            return (trigger,)
        raise ValueError('Unknown synthetic case')


class WhirlpoolDiagnosisTests(unittest.IsolatedAsyncioTestCase):
    service: PilotSuiteService
    start = support.ScopedEvidenceTests.start
    ask = support.ScopedEvidenceTests.ask

    async def scenario(self, case):
        self.source = WhirlpoolSource(case)
        self.client = await self.start(brain_evidence_source=self.source)
        await self.source.seed(self.service)
        self.path = f'/api/v1/zones/{self.source.zone}/organization/run-evidence'
        self.selection = dict(view=self.source.view.id, revision=self.source.view.revision, selected_at=AT)

    async def both(self, selection):
        a = await self.client.post(self.path, headers={'X-PilotSuite-Chat': '1'},
            json=dict(automation_id=AUTOMATION, selection=selection))
        b = await self.ask(self.client, selection, messages=[dict(role='user', content=QUESTION)])
        for response in (a, b):
            self.assertEqual(response.status, 200, await response.text())
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
        one, two = await a.json(), await b.json()
        self.assertEqual(one['evidence_view'], two['evidence_view'])
        self.assertEqual(one['answer'], two['answer'])
        return one['evidence_view'], one['answer']

    async def test_attested_block_has_own_revision_and_timestamp_on_both_surfaces(self):
        await self.scenario('blocked')
        catalog = await (await self.client.get(self.path)).json()
        self.assertEqual([(v['topic'], v['automation_id'], v['times']) for v in catalog['views']],
                         [('whirlpool_start', AUTOMATION, [AT])])
        view, answer = await self.both(self.selection)
        self.assertEqual((view['status'], view['synapse'], view['physical_effect'], view['rule_revision']),
                         ('supported', 'trace_confirmed', 'unconfirmed', REVISION))
        self.assertEqual(view['claims'], {'sensor_on': ['spa-request'], 'start_blocked_branch': ['spa-block']})
        trigger, branch = view['evidence']
        self.assertEqual((trigger['timestamp'], branch['timestamp'], branch['kind']), (AT, DECISION_AT, 'trace'))
        self.assertEqual(branch['scope'], view['scope'])
        self.assertEqual(branch['source'], 'fixture:spa-block')
        self.assertIn(REVISION, branch['text'])
        self.assertIn('action/0', branch['text'])
        self.assertIn('Der Regelzweig sperrte den Start', answer)
        self.assertIn('Physische Wirkung ist nicht belegt.', answer)

    async def test_only_a_matching_uncontradicted_decision_explains_the_run(self):
        for case in ('missing', 'foreign', 'revision', 'wrong-target', 'contradiction'):
            with self.subTest(case=case):
                await self.scenario(case)
                view, answer = await self.both(self.selection)
                self.assertEqual((view['status'], view['synapse'], view['physical_effect']),
                                 ('partial', 'static', 'unconfirmed'))
                self.assertNotIn('rule_revision', view)
                self.assertEqual([r['ref'] for r in view['evidence']],
                                 ['spa-request', 'spa-trace-gap'] if case == 'contradiction' else ['spa-request'])
                self.assertIn('Die Ursache bleibt offen.', answer)
                self.assertIn('Ob der Ablauf ausgeführt wurde, ist nicht belegt.', answer)
                self.assertNotIn('sperrte den Start', answer)
                self.assertEqual(len(self.source.reads), 2)

    async def test_stale_catalog_revision_and_wrong_inspector_zone_deny_before_source_read(self):
        await self.scenario('blocked')
        view, _ = await self.both({**self.selection, 'revision': 'obsolete'})
        foreign_path = self.path.replace(self.source.zone, self.source.foreign_scope.zone_id)
        wrong_zone = await self.client.post(foreign_path, headers={'X-PilotSuite-Chat': '1'},
            json=dict(automation_id=AUTOMATION, selection=self.selection))
        self.assertEqual(wrong_zone.status, 200)
        self.assertEqual(view, (await wrong_zone.json())['evidence_view'])
        self.assertEqual((view['status'], view['evidence'], self.source.reads), ('stale_context', [], []))

    async def test_inactive_request_cannot_anchor_a_start_decision(self):
        await self.scenario('inactive-request')
        view, answer = await self.both(self.selection)
        self.assertEqual((view['status'], view['evidence']), ('partial', []))
        self.assertNotIn('rule_revision', view)
        self.assertIn('Ob der Ablauf ausgeführt wurde, ist nicht belegt.', answer)

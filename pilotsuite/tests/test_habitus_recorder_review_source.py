from datetime import datetime, timedelta, timezone
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from pilotsuite.habitus_action_provenance import ActionWitness
from pilotsuite.habitus_light_evidence_file import AuthorizedLightScope
from pilotsuite.habitus_light_review import added_light_evidence
from pilotsuite.habitus_recorder_review_source import (
    BoundRecorderReport, ScopedRecorderWindow, bind_recorder_review_source,
)


class RecorderReviewSourceTests(IsolatedAsyncioTestCase):
    def setUp(self):
        self.scope = AuthorizedLightScope('binary_sensor.example','automation.presence','r1')
        self.start = datetime(2026,12,21,8,tzinfo=timezone.utc)
        self.at = self.start + timedelta(minutes=5)
        self.end = self.start + timedelta(minutes=10)
        self.lights = frozenset({'light.a','light.gap'})
        self.rows = {'edges':[dict(entity='light.a',at=self.at.isoformat(),before='off',after='on',
                                   context_id='ctx')],'incomplete_entities':['light.gap']}

    async def evaluate(self, witnesses=()):
        window = ScopedRecorderWindow(self.start,self.end,self.lights,self.rows,witnesses)
        report = BoundRecorderReport(self.scope,self.lights,frozenset(),{},(window,))
        loader = AsyncMock(return_value=report)
        reader = bind_recorder_review_source(loader)
        self.assertIsNone(await reader(AuthorizedLightScope('binary_sensor.example','automation.presence','r2')))
        evidence = await reader(self.scope)
        result = added_light_evidence(zone_lights=evidence.zone_lights,rule_targets=evidence.rule_targets,
                                      group_members=evidence.group_members,episodes=evidence.episodes)
        return result['lights']

    async def test_recorder_is_ambiguous_and_gap_is_not_a_counterexample(self):
        output = await self.evaluate()
        self.assertEqual(len(output['light.a']['ambiguous']),1)
        self.assertFalse(output['light.a']['manual'])
        self.assertFalse(output['light.a']['automation'])
        self.assertFalse(output['light.gap']['no_action'])

    async def test_exact_independent_witness_can_identify_origin(self):
        output = await self.evaluate((ActionWitness(self.at,'light.a','ctx','manual'),))
        self.assertEqual(len(output['light.a']['manual']),1)
        self.assertFalse(output['light.a']['recommend'])

    async def test_native_wire_witness_requires_original_recorder_context_and_unrestored_state(self):
        witness={'at':self.at.isoformat(),'entity':'light.a','context_id':'ctx','origin':'manual'}
        positive=await self.evaluate((witness,))
        self.assertEqual(len(positive['light.a']['manual']),1)
        edge=self.rows['edges'][0]
        edge.pop('context_id')
        missing=await self.evaluate((witness,))
        self.assertFalse(missing['light.a']['manual'])
        self.assertEqual(len(missing['light.a']['ambiguous']),1)
        edge.update(context_id='ctx',restored=True)
        restored=await self.evaluate((witness,))
        self.assertFalse(restored['light.a']['manual'])
        self.assertEqual(len(restored['light.a']['ambiguous']),1)

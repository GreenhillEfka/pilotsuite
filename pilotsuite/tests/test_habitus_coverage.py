from datetime import datetime, timedelta, timezone
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock
from pilotsuite.habitus_action_provenance import LightStateEdge, ActionWitness
from pilotsuite.habitus_coverage import ArrivalBoundary, IndependentCoverage, ObservedLightWindow, qualified_lights
from pilotsuite.habitus_light_evidence_file import AuthorizedLightScope
from pilotsuite.habitus_light_review import added_light_evidence
from pilotsuite.habitus_recorder_review_source import ScopedRecorderWindow, BoundRecorderReport, bind_recorder_review_source


class CoverageQualificationTests(IsolatedAsyncioTestCase):
    start=datetime(2026,12,1,8,tzinfo=timezone.utc)
    scope=AuthorizedLightScope('binary_sensor.example','automation.presence','r1')
    lamp='light.fixture'; eligible=frozenset({lamp})

    def episode(self, day, *, witness=True, coverage=False, action=True):
        start=self.start+timedelta(days=day); at=start+timedelta(seconds=30); end=start+timedelta(minutes=2)
        edge=LightStateEdge(at,self.lamp,'off','on','ctx')
        rows={'edges':[dict(entity=self.lamp,at=at.isoformat(),before='off',after='on',context_id='ctx')] if action else [],'incomplete_entities':[]}
        proof=IndependentCoverage(self.scope,start,end,(ObservedLightWindow(self.lamp,'off','on' if action else 'off',(edge,) if action else ()),),ArrivalBoundary(self.scope.anchor,start,'off','on'))
        return ScopedRecorderWindow(start,end,self.eligible,rows,(ActionWitness(at,self.lamp,'ctx','manual'),) if witness and action else (),proof if coverage else None)

    async def evaluate(self, windows):
        loader=AsyncMock(return_value=BoundRecorderReport(self.scope,self.eligible,frozenset(),{},tuple(windows)))
        evidence=await bind_recorder_review_source(loader)(self.scope)
        return added_light_evidence(zone_lights=evidence.zone_lights,rule_targets=evidence.rule_targets,
                                    group_members=evidence.group_members,episodes=evidence.episodes)['lights'][self.lamp]

    async def test_observed_manual_is_not_training_or_absence(self):
        report=await self.evaluate([self.episode(day) for day in range(3)]+[self.episode(3,action=False)])
        self.assertEqual(len(report['manual']),3);self.assertEqual(report['no_action'],[])
        self.assertEqual(report['qualified_observations'],0);self.assertFalse(report['recommend'])
        self.assertEqual(len(report['ambiguous']),1)

    async def test_independent_attestation_allows_training_holdout_not_false_absence(self):
        report=await self.evaluate([self.episode(day,coverage=True) for day in range(3)])
        self.assertEqual(report['qualified_observations'],3);self.assertTrue(report['recommend'])
        report=await self.evaluate([self.episode(day,coverage=True) for day in range(3)]+[self.episode(3,coverage=True,action=False)])
        self.assertEqual(len(report['no_action']),1);self.assertFalse(report['recommend'])
        report=await self.evaluate([self.episode(day,coverage=True,witness=False) for day in range(3)])
        self.assertEqual(report['manual'],[]);self.assertFalse(report['recommend'])

    def test_bad_scope_bounds_order_end_or_gap_never_qualifies(self):
        win=self.episode(0,coverage=True);proof=win.coverage;w=proof.windows[0];edge=w.transitions[0]
        from dataclasses import replace
        for bad in (replace(proof,scope=AuthorizedLightScope(self.scope.anchor,self.scope.rule,'other')),
                    replace(proof,start=proof.start-timedelta(seconds=1)),
                    replace(proof,arrival=replace(proof.arrival,anchor='binary_sensor.foreign')),
                    replace(proof,arrival=replace(proof.arrival,before='on')),
                    replace(proof,windows=(replace(w,initial='on'),)),
                    replace(proof,windows=(replace(w,final='off'),)),
                    replace(proof,windows=(replace(w,transitions=(edge,edge)),)),
                    replace(proof,windows=(replace(w,transitions=(replace(edge,restored=True),)),)),
                    replace(proof,windows=(replace(w,transitions=()),)),
                    replace(proof,windows=(w,w))):
            self.assertEqual(qualified_lights(bad,scope=self.scope,start=win.start,end=win.end,eligible=self.eligible,edges=[edge]),frozenset())
        self.assertEqual(qualified_lights(proof,scope=self.scope,start=win.start,end=win.end,eligible=frozenset(),edges=[edge]),frozenset())

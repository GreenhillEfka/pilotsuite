"""Observed anchor-only Recorder comparisons; no causal claims or commands."""
from copy import deepcopy
from datetime import datetime,timedelta,timezone
import importlib
from pathlib import Path
import sys
import types
import unittest
from test_afterrun_evidence import fixture,PATH

package=types.ModuleType('fixture_afterrun_observed')
package.__path__=[str(Path(__file__).resolve().parents[2]/'custom_components'/'pilotsuite_single_action')]
sys.modules[package.__name__]=package
compare=importlib.import_module(package.__name__+'.afterrun_return_gaps').recorded_return_gaps
review=importlib.import_module(package.__name__+'.afterrun_review')


class ObservedGaps(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        _,proof=fixture();self.proof=dict(binding=proof['binding'],baseline=10,grid=(5,30,1),config=proof['config'],native_rule_id='demo',path=PATH)
        self.anchor,self.rule,_,self.helper,_=self.proof['binding']
        self.start=datetime(2026,1,1,tzinfo=timezone.utc);self.end=self.start+timedelta(hours=2)
        self.request=dict(anchor=self.anchor,rule=self.rule,helper=self.helper,path=PATH,candidate=11)
        self.rows=[self.row(-1,'on'),self.row(1,'off'),self.row(9,'on'),self.row(12,'off'),self.row(23,'on'),self.row(25,'off'),self.row(38,'on')]

    def row(self,minute,state,*,changed=None,entity=None,attrs=None):
        at=self.start+timedelta(minutes=minute)
        return types.SimpleNamespace(entity_id=entity or self.anchor,state=state,last_updated=at,
            last_changed=at if changed is None else self.start+timedelta(minutes=changed),
            attributes={'device_class':'presence'} if attrs is None else attrs)

    def run_compare(self,rows=None,grid=(5,30,1),candidate=11):
        return compare(self.anchor,{self.anchor:self.rows if rows is None else rows},self.start,self.end,baseline=10,grid=grid,candidate=candidate)

    def test_exact_five_durations_and_no_timer_inference(self):
        report=self.run_compare();self.assertEqual(report['observed'],3)
        self.assertEqual([x['covered'] for x in report['variants']],[1,1,1,2,2]);self.assertEqual(report['selected'],{'minutes':11,'eligible':True,'covered':2})
        self.assertEqual(report['gaps'],0);self.assertTrue(report['initial_sample']);self.assertEqual(report['source'],'ha_recorder')
        self.assertFalse(any(key in report for key in ('score','recommendation','timer','quality','energy')))
        restricted=self.run_compare(grid=(8,12,2),candidate=12)
        self.assertEqual([x['covered'] for x in restricted['variants']],[1,None,1,None,2])

    def test_unknown_restore_seed_open_tail_duplicate_and_chronology(self):
        rows=[self.row(0,'off'),self.row(3,'on'),self.row(4,'off'),self.row(6,'unknown'),self.row(7,'on'),
              self.row(8,'off'),self.row(10,'on',attrs={'device_class':'presence','restored':True}),self.row(12,'on'),
              self.row(13,'off'),self.row(15,'on'),self.row(15,'off'),self.row(16,'on'),
              self.row(20,'off'),self.row(21,'off',changed=20),self.row(29,'on'),self.row(30,'off')]
        got=self.run_compare(rows);self.assertEqual(got['observed'],1);self.assertEqual(got['gaps'],3)
        self.assertEqual([x['covered'] for x in got['variants']],[0,1,1,1,1]);self.assertTrue(got['initial_sample'])
        empty=self.run_compare([self.row(2,'off'),self.row(3,'on')]);self.assertEqual(empty['observed'],0)
        self.assertFalse(empty['initial_sample']);self.assertTrue(all(x['covered'] is None for x in empty['variants']))
        for malformed in ([self.row(2,'on'),self.row(1,'off')],[self.row(2,'on',entity='binary_sensor.foreign')],[self.row(2,'on',changed=3)],[self.row(121,'on')],[self.row(1,'on')]*1501):
            self.assertIsNone(self.run_compare(malformed))

    def test_same_state_new_last_changed_breaks_observed_gap(self):
        for changed in (1,3):
            with self.subTest(changed=changed):
                rows=[self.row(-1,'on'),self.row(1,'off'),self.row(3,'off',changed=changed),self.row(9,'on'),
                      self.row(12,'off'),self.row(23,'on')]
                report=self.run_compare(rows)
                self.assertEqual(report['observed'],2 if changed==1 else 1)
                self.assertEqual(report['gaps'],0 if changed==1 else 1)
                self.assertEqual(report['variants'][2]['covered'],1 if changed==1 else 0)
                self.assertEqual(report['selected']['covered'],2 if changed==1 else 1)
        seeded=[self.row(-1,'on'),self.row(1,'on',changed=1),self.row(3,'off'),self.row(9,'on')]
        result=self.run_compare(seeded)
        self.assertEqual((result['observed'],result['gaps']),(1,1))

    async def test_bound_native_request_only_observed_and_late_change_discarded(self):
        calls=[]
        async def resolve(*args):return deepcopy(self.proof)
        async def no_cases(_):return None
        async def observed(proof):calls.append(proof['binding']);return {self.anchor:self.rows},self.start,self.end
        result=await review.read_afterrun_review(self.request,resolve=resolve,read_cases=no_cases,read_observed=observed)
        self.assertEqual(calls,[self.proof['binding']]);self.assertEqual(result['replay'],{'counts':{},'eligible':0,'sufficient_coverage':False})
        self.assertEqual(result['observed_return_gaps']['observed'],3)
        for key,new in [('baseline',12),('grid',(5,28,1)),('helper_reported','changed')]:
            before=deepcopy(self.proof)
            async def stale(proof):self.proof[key]=new;return {self.anchor:self.rows},self.start,self.end
            self.assertIsNone(await review.read_afterrun_review(self.request,resolve=resolve,read_cases=no_cases,read_observed=stale))
            self.proof=before
        async def missing(_):raise RuntimeError('Recorder unavailable')
        result=await review.read_afterrun_review(self.request,resolve=resolve,read_cases=no_cases,read_observed=missing)
        self.assertIsNone(result['observed_return_gaps']);self.assertFalse(result['replay']['sufficient_coverage'])

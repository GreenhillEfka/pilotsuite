"""Public response-only observed return projection: no raw/score leakage."""
from copy import deepcopy
from datetime import datetime,timedelta,timezone
import importlib
from pathlib import Path
import sys
import types
import unittest

package=types.ModuleType('fixture_afterrun_action');package.__path__=[str(Path(__file__).resolve().parents[2]/'custom_components'/'pilotsuite_single_action')];sys.modules[package.__name__]=package
projection=importlib.import_module(package.__name__+'.afterrun_action_projection')
gaps=importlib.import_module(package.__name__+'.afterrun_return_gaps')

class AfterrunActionProjection(unittest.TestCase):
    def setUp(self):
        self.anchor='binary_sensor.fixture';self.start=datetime(2026,1,1,tzinfo=timezone.utc);self.end=self.start+timedelta(hours=2)
        self.request=dict(anchor=self.anchor,rule='automation.fixture',helper='input_number.fixture',path='action/0/choose/0/sequence/0',candidate=11)
        def row(minute,state):
            at=self.start+timedelta(minutes=minute);return types.SimpleNamespace(entity_id=self.anchor,state=state,last_updated=at,last_changed=at,attributes={'device_class':'presence'})
        self.rows=[row(-1,'on'),row(1,'off'),row(9,'on'),row(12,'off'),row(23,'on')]
        self.reply={**self.request,'baseline':10,'replay':{'counts':{},'eligible':0,'sufficient_coverage':False},
            'observed_return_gaps':gaps.recorded_return_gaps(self.anchor,{self.anchor:self.rows},self.start,self.end,baseline=10,grid=(5,30,1),candidate=11)}
    def test_exact_bounded_response(self):
        result=projection.project_observed_comparison(self.reply,self.request)
        self.assertEqual(result['status'],'observed');self.assertEqual(result['observed_return_gaps'],2)
        self.assertEqual([row['covered'] for row in result['variants']],[1,1,1,2,2])
        self.assertEqual(result['selected']['covered'],2);self.assertFalse(result['coverage_confirmed'])
        self.assertFalse(any(key in result for key in ('score','recommendation','config','replay','raw','rule','helper','start','end')))
    def test_stale_malformed_or_unsupported_claim_refused(self):
        for modify in (
            lambda r:r.update(candidate=12),
            lambda r:r['replay'].update(eligible=1),
            lambda r:r['observed_return_gaps'].update(score=9),
            lambda r:r['observed_return_gaps'].update(initial_sample=0),
            lambda r:r['observed_return_gaps']['variants'][0].update(covered=True),
            lambda r:r['observed_return_gaps']['variants'][0].update(covered=2),
            lambda r:r['observed_return_gaps']['selected'].update(covered=1),
            lambda r:r['observed_return_gaps'].update(end=self.start.isoformat()),
            lambda r:r['observed_return_gaps'].update(grid=[5,30,0]),
        ):
            changed=deepcopy(self.reply);modify(changed);self.assertIsNone(projection.project_observed_comparison(changed,self.request))
    def test_zero_cases_are_null_not_false_negative_evidence(self):
        self.reply['observed_return_gaps']=gaps.recorded_return_gaps(self.anchor,{},self.start,self.end,baseline=10,grid=(5,30,1),candidate=11)
        result=projection.project_observed_comparison(self.reply,self.request)
        self.assertEqual(result['observed_return_gaps'],0)
        self.assertIsNone(result['selected']['covered'])
        self.assertTrue(all(v['covered'] is None for v in result['variants']))

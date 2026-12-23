"""Scoped independent-window proof, repetition and explicit counterexamples."""
import importlib
from datetime import datetime,timedelta,timezone
from pathlib import Path
import sys
from types import ModuleType,SimpleNamespace
import unittest

package=ModuleType("route_proposal_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action")]
sys.modules[package.__name__]=package
proposals=importlib.import_module(package.__name__+".brain_motion_proposals")
reconcile=importlib.import_module(package.__name__+".arrival_recorder_reconciliation")
routes=importlib.import_module(package.__name__+".brain_motion_routes")

class ProposalTests(unittest.TestCase):
    def fixture(self):
        start=datetime(2026,12,22,tzinfo=timezone.utc)
        end=start+timedelta(minutes=5)
        ids=("a","b")
        assignment={k:routes.Place(k.upper()) for k in ids}
        baseline=dict.fromkeys(ids,"off")
        rows={k:[SimpleNamespace(entity_id=k,state="off",attributes={},last_updated=start)] for k in ids}
        journal=[]
        # Bidirectional repeated pairs in distinct minutes, plus same-side,
        # timeout and right-censored examples.
        offsets=[(10,"a"),(20,"b"),(30,"a"),(70,"b"),(80,"a"),(90,"b"),
                 (100,"a"),(110,"a"),(170,"b"),(180,"a"),(190,"b"),(200,"a"),(290,"b")]
        final=baseline.copy()
        for seconds,key in offsets:
            for t,value in [(seconds,"on"),(seconds+1,"off")]:
                at=start+timedelta(seconds=t)
                journal.append(reconcile.ArrivalStateEdge(key,at,final[key],value))
                final[key]=value
                rows[key].append(SimpleNamespace(entity_id=key,state=value,attributes={},last_updated=at))
        return assignment,start,end,baseline,final,journal,rows

    def test_scoped_repeated_both_directions(self):
        answer=proposals.reconciled_motion_proposals(*self.fixture())
        self.assertEqual(answer["status"],"reconciled_observation",answer)
        by={row["from"]:row for row in answer["proposals"]}
        self.assertEqual((by["A"]["observed_follows"],by["A"]["counterexamples"]),(4,3))
        self.assertEqual((by["B"]["observed_follows"],by["B"]["counterexamples"],by["B"]["censored"]),(5,0,1))
        self.assertNotIn("a",by)
        self.assertEqual(by["A"]["next_analysis"],"review_existing_zone_rules")
        self.assertNotIn("score",str(answer))
    def test_missing_data_or_disagreement_no_proposal(self):
        args=self.fixture()
        args[-1]["a"].pop(2)
        self.assertEqual(proposals.reconciled_motion_proposals(*args)["proposals"],[])
        args=self.fixture()
        args[-1]["b"][2].attributes={"restored":True}
        self.assertEqual(proposals.reconciled_motion_proposals(*args)["proposals"],[])
    def test_inadequate_scope_and_one_direction_no_proposal(self):
        args=list(self.fixture())
        args[0]["b"]=routes.Place("A")
        self.assertEqual(proposals.reconciled_motion_proposals(*args)["proposals"],[])
        args=list(self.fixture())
        for key in ("a","b"):args[-1][key]=args[-1][key][:1]
        args[-2]=[]
        self.assertEqual(proposals.reconciled_motion_proposals(*args)["status"],"repetition_insufficient")
    def test_absence_of_attestation_never_suggests(self):
        self.assertEqual(proposals.unavailable_motion_proposals()["status"],"coverage_unverified")
        self.assertEqual(proposals.unavailable_motion_proposals()["proposals"],[])

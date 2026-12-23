"""Finite sufficient statistics use the same threshold as canonical scorer."""
from datetime import datetime,timedelta,timezone
import importlib
from pathlib import Path
import sys
from types import ModuleType
from unittest import TestCase

from pilotsuite.habitus_light_review import LightOpportunity,added_light_evidence

ROOT=Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action"
package=ModuleType("finite_review_fixture");package.__path__=[str(ROOT)];sys.modules[package.__name__]=package
manager=importlib.import_module(package.__name__+".finite_learning_sessions")
review=importlib.import_module(package.__name__+".finite_learning_review")
arrival=importlib.import_module(package.__name__+".arrival_observation")
rules=importlib.import_module(package.__name__+".finite_rule_targets")

ANCHOR="binary_sensor.demo"
LIGHT="light.extra"
COVERED="light.covered"
SCOPE=arrival.Scope("actor","session","a"*64,ANCHOR,(COVERED,LIGHT),(LIGHT,))

def when(day,hour=12):return datetime(2026,1,day,hour,tzinfo=timezone.utc)

def add(profile,day,manual=True,scope=SCOPE,hour=12):
    start=when(day,hour)
    return manager.add_window(profile,scope,(arrival.Episode((LIGHT,) if manual else ()),),start,start+timedelta(minutes=15))


class FiniteReviewTests(TestCase):
    def assert_decision_parity(self,history):
        profile=manager.empty_profile(SCOPE);canonical=[]
        for day,hit in history:
            profile=add(profile,day,hit)
            canonical.append(LightOpportunity(when(day),frozenset(SCOPE.lights),((LIGHT,"manual"),) if hit else ()))
        result={r["entity"]:r for r in review.qualified_review(profile,SCOPE)["lights"]}
        expected=added_light_evidence(zone_lights=SCOPE.lights,rule_targets=(COVERED,),group_members={},episodes=canonical)["lights"][LIGHT]
        self.assertEqual(result[LIGHT]["recommend"],expected["recommend"])
        self.assertEqual(result[LIGHT]["qualified_observations"],expected["qualified_observations"])
        self.assertEqual(result[LIGHT]["manual"],len(expected["manual"]))
        self.assertEqual(result[LIGHT]["no_action"],len(expected["no_action"]))
        self.assertFalse(result[COVERED]["eligible_for_review"]);self.assertFalse(result[COVERED]["recommend"])
        return profile,result[LIGHT]

    def test_two_training_days_positive_holdout_exact_threshold(self):
        for history in [[(1,True),(2,True)],[(1,True),(2,True),(3,True)],
                        [(1,True),(2,True),(3,False)],[(1,True),(2,False),(3,True),(4,True)],
                        [(1,True),(2,False),(3,False),(4,True),(5,True)]]:
            with self.subTest(history=history):self.assert_decision_parity(history)
        profile,result=self.assert_decision_parity([(1,True),(2,True),(3,True)])
        self.assertTrue(result["recommend"]);self.assertEqual(result["training_hit_days"],2)
        profile["review"]["blocked"]=True
        self.assertFalse(review.qualified_review(profile,SCOPE)["lights"][1]["recommend"])
        self.assertEqual(review.qualified_review(profile,SCOPE)["status"],"awaiting_complete_holdout")
        # A revoked enrollment cannot reveal an older recommendation.
        profile["enrolled"]=False
        self.assertFalse(review.qualified_review(profile,SCOPE)["lights"][1]["recommend"])

    def test_same_day_is_one_day_and_latest_negative_withholds(self):
        p=manager.empty_profile(SCOPE)
        for day,hour,hit in [(1,12,True),(1,13,True),(1,14,True),(2,12,True)]:
            p=add(p,day,hit,hour=hour)
        result=review.qualified_review(p,SCOPE)["lights"][1]
        self.assertEqual(result["training_hit_days"],1);self.assertFalse(result["recommend"])
        p=add(p,3,False)
        self.assertFalse(review.qualified_review(p,SCOPE)["lights"][1]["recommend"])

    def test_cross_midnight_and_legacy_counts_are_not_training_days(self):
        p=manager.empty_profile(SCOPE)
        start=when(1,23)+timedelta(minutes=55)
        p=manager.add_window(p,SCOPE,(arrival.Episode((LIGHT,)),),start,start+timedelta(minutes=15))
        self.assertEqual(p["review"]["days"],{});self.assertIsNone(p["review"]["latest_day"])
        self.assertEqual(p["episodes"],1)
        self.assertFalse(review.qualified_review(p,SCOPE)["lights"][1]["recommend"])
        p=add(p,2);p=add(p,3)
        self.assertFalse(review.qualified_review(p,SCOPE)["lights"][1]["recommend"])
        p=add(p,4)
        self.assertTrue(review.qualified_review(p,SCOPE)["lights"][1]["recommend"])
        # Older migrated sufficient counts cannot become training days.
        p["review"]=review.review_stats()
        self.assertTrue(manager.valid_profile(p))
        self.assertFalse(review.qualified_review(p,SCOPE)["lights"][1]["recommend"])

    def test_unresolved_scope_and_overlap_never_create_proposal(self):
        p=manager.empty_profile(SCOPE)
        for day in (1,2,3):p=add(p,day)
        unresolved=arrival.Scope("actor","session","b"*64,ANCHOR,SCOPE.lights)
        self.assertEqual(review.qualified_review(p,unresolved)["status"],"unresolved_rule_scope")
        self.assertIsNone(add(p,3))
        self.assertFalse(review.qualified_review(p,unresolved)["lights"][1]["recommend"])
        self.assertEqual((ROOT/"habitus_light_decision.py").read_bytes(),
                         (ROOT.parents[1]/"pilotsuite/pilotsuite/habitus_light_decision.py").read_bytes())

    def test_quality_requires_independent_complete_days_and_latest_holdout(self):
        def quality(profile,scope=SCOPE):
            row=next(row for row in review.qualified_review(profile,scope)["lights"] if row["entity"]==LIGHT)
            return row["pattern_quality"]
        p=manager.empty_profile(SCOPE)
        self.assertIsNone(quality(p)["score"])
        p=add(p,1,True);p=add(p,1,True,hour=13);p=add(p,2,True)
        self.assertEqual(quality(p)["status"],"insufficient_evidence")
        p=add(p,3,False)
        self.assertEqual(quality(p),{"status":"evaluated","score":8,"training_days":2,"basis":"manual_arrival_share"})
        self.assertFalse(review.qualified_review(p,SCOPE)["lights"][1]["recommend"])
        p=add(p,4,True)
        self.assertEqual(quality(p)["score"],8)
        p["review"]["blocked"]=True
        self.assertEqual(quality(p)["status"],"incomplete_holdout")
        self.assertIsNone(quality(p)["score"])
        p["review"]["blocked"]=False
        p["enrolled"]=False
        self.assertEqual(quality(p)["status"],"unresolved_scope")
        self.assertIsNone(quality(p)["score"])
        for hit,expected in [(False,1),(True,10)]:
            p=manager.empty_profile(SCOPE)
            for day in (1,2,3):p=add(p,day,hit)
            self.assertEqual(quality(p)["score"],expected)
        p=manager.empty_profile(SCOPE)
        start=when(1,23)+timedelta(minutes=55)
        p=manager.add_window(p,SCOPE,(arrival.Episode((LIGHT,)),),start,start+timedelta(minutes=15))
        for day in (2,3,4):p=add(p,day)
        self.assertEqual(quality(p)["status"],"incomplete_day_evidence")
        self.assertIsNone(quality(p)["score"])

    def test_strict_direct_group_and_indirect_targets(self):
        group="light.group"
        config={"actions":[{"choose":[{"conditions":[],"sequence":[{"action":"light.turn_on","target":{"entity_id":group}}]}]},
                           {"action":"input_boolean.turn_on","target":{"entity_id":"input_boolean.presence"}}]}
        resolve=lambda key:((COVERED,),"proof") if key==group else None
        result=rules.reviewed_targets([("rule",config)],set(SCOPE.lights),resolve)
        self.assertEqual(result[0],(LIGHT,))
        self.assertIsNone(rules.reviewed_targets([("rule",config)],set(SCOPE.lights),lambda key:None))
        for action in ({"action":"scene.turn_on","target":{"entity_id":"scene.test"}},
                       {"action":"light.turn_on","target":{"area_id":"home"}},
                       {"action":"light.turn_on","target":{"entity_id":"{{ some_entity }}"}},
                       {"device_id":"device","type":"turn_on","domain":"light"},
                       {"event":"unknown"}):
            self.assertIsNone(rules.reviewed_targets([("rule",{"actions":config["actions"]+[action]})],set(SCOPE.lights),resolve))

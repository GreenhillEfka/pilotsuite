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

    def test_native_scope_retains_counts_but_withholds_score_and_recommend_even_after_threshold(self):
        p=manager.empty_profile(SCOPE)
        for day in (1,2,3):p=add(p,day)
        original=review.qualified_review(p,SCOPE)["lights"][1]
        self.assertEqual(original["pattern_quality"]["score"],10)
        self.assertTrue(original["recommend"])
        actual=review.native_observed_review(p,SCOPE)
        self.assertEqual(actual["status"],"observed_only")
        observed=actual["lights"][1]
        self.assertEqual((observed["qualified_observations"],observed["manual"],observed["no_action"]),(3,3,0))
        self.assertFalse(observed["recommend"])
        self.assertEqual(observed["pattern_quality"]["status"],"verification_pending")
        self.assertIsNone(observed["pattern_quality"]["score"])
        self.assertTrue(review.qualified_review(p,SCOPE)["lights"][1]["recommend"])

    def test_native_training_days_are_strictly_prior_to_latest_day(self):
        p=manager.empty_profile(SCOPE)
        for day,hour,hit in [(1,12,True),(2,12,True),(2,13,True)]:
            p=add(p,day,hit,hour=hour)
        canonical=review.qualified_review(p,SCOPE)["lights"][1]
        self.assertEqual(canonical["training_hit_days"],2)
        actual=review.native_observed_review(p,SCOPE)
        row=actual["lights"][1]
        self.assertEqual(actual["training_hit_days_basis"],"distinct_prior_utc_days")
        self.assertEqual((row["training_hit_days"],row["pattern_quality"]["training_days"]),(1,1))
        self.assertEqual((row["qualified_observations"],row["manual"],row["no_action"]),(3,3,0))
        self.assertFalse(row["recommend"]);self.assertIsNone(row["pattern_quality"]["score"])
        p=add(p,3,False)
        row=review.native_observed_review(p,SCOPE)["lights"][1]
        self.assertEqual((row["training_hit_days"],row["pattern_quality"]["training_days"]),(2,2))
        self.assertEqual(row["no_action"],1)
        start=when(4,23)+timedelta(minutes=55)
        p=manager.add_window(p,SCOPE,(arrival.Episode((LIGHT,)),),start,start+timedelta(minutes=15))
        row=review.native_observed_review(p,SCOPE)["lights"][1]
        self.assertEqual((row["training_hit_days"],row["pattern_quality"]["training_days"]),(0,0))
        self.assertEqual(row["qualified_observations"],5)
        self.assertIsNone(row["pattern_quality"]["score"])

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

    def test_private_cohort_accounting_exact_denominators_not_quality(self):
        def accounting(profile,scope=SCOPE):
            return manager.cohort_observation_accounting(profile,scope,stored_key=manager.profile_key(scope))
        p=manager.empty_profile(SCOPE)
        empty=accounting(p)
        self.assertEqual((empty["enrolled_lights"],empty["review_eligible_lights"]),(2,1))
        self.assertEqual((empty["completed_windows"],empty["accepted_arrival_episodes"]),(0,0))
        self.assertIsNone(empty["distinct_prior_utc_days"])
        self.assertFalse(empty["latest_day_observation_present"])
        start=when(1)
        p=manager.add_window(p,SCOPE,(),start,start+timedelta(minutes=15))
        self.assertEqual(accounting(p)["completed_windows"],1)
        self.assertEqual(accounting(p)["accepted_arrival_episodes"],0)
        p=add(p,1,True,hour=13);p=add(p,2,True);p=add(p,2,False,hour=13)
        p=add(p,3,False)
        exact=accounting(p)
        self.assertEqual((exact["completed_windows"],exact["accepted_arrival_episodes"]),(5,4))
        self.assertEqual((exact["utc_day_allocated_episodes"],exact["utc_day_unallocated_episodes"]),(4,0))
        self.assertEqual((exact["distinct_prior_utc_days"],exact["latest_utc_day_episodes"]),(2,1))
        self.assertTrue(exact["latest_day_observation_present"])
        self.assertEqual((exact["continuous_coverage"],exact["performance_quality"]),("unavailable","unavailable"))
        self.assertNotIn("score",exact)
        # Native runtime still withholds even after the arithmetic threshold.
        result=review.native_observed_review(p,SCOPE)
        self.assertTrue(all(row["pattern_quality"]["score"] is None and not row["recommend"] for row in result["lights"]))
        # An independently accepted, cross-midnight case increases the
        # denominator but must not fabricate a new day or holdout.
        start=when(4,23)+timedelta(minutes=55)
        p=manager.add_window(p,SCOPE,(arrival.Episode((LIGHT,)),),start,start+timedelta(minutes=15))
        cross=accounting(p)
        self.assertEqual((cross["accepted_arrival_episodes"],cross["utc_day_allocated_episodes"],cross["utc_day_unallocated_episodes"]),(5,4,1))
        self.assertIsNone(cross["latest_utc_day_episodes"]);self.assertIsNone(cross["distinct_prior_utc_days"])
        self.assertFalse(cross["latest_day_observation_present"])
        p["review"]=review.review_stats()
        old=accounting(p)
        self.assertEqual((old["utc_day_allocated_episodes"],old["utc_day_unallocated_episodes"]),(0,5))

    def test_private_cohort_accounting_requires_exact_bound_roster(self):
        p=add(manager.empty_profile(SCOPE),1)
        key=manager.profile_key(SCOPE)
        get=manager.cohort_observation_accounting
        self.assertIsNone(get(p,SCOPE,stored_key="not-the-key"))
        other=arrival.Scope("another","session",SCOPE.revision,ANCHOR,SCOPE.lights,SCOPE.review_lights)
        self.assertIsNone(get(p,other,stored_key=key))
        other=arrival.Scope("actor","session","b"*64,ANCHOR,(LIGHT,),(LIGHT,))
        self.assertIsNone(get(p,other,stored_key=manager.profile_key(other)))
        unresolved=arrival.Scope("actor","session",SCOPE.revision,ANCHOR,SCOPE.lights,None)
        self.assertIsNone(get(p,unresolved,stored_key=manager.profile_key(unresolved))["review_eligible_lights"])
        invalid=arrival.Scope("actor","session",SCOPE.revision,ANCHOR,SCOPE.lights,(LIGHT,LIGHT))
        self.assertIsNone(get(p,invalid,stored_key=manager.profile_key(invalid))["review_eligible_lights"])
        p["enrolled"]=False
        self.assertIsNone(get(p,SCOPE,stored_key=key))
        p["enrolled"]=True;p["episodes"]=-1
        self.assertIsNone(get(p,SCOPE,stored_key=key))

    def assert_native_reason(self,p,expected,scope=SCOPE,entity=LIGHT):
        row=next(row for row in review.native_observed_review(p,scope)["lights"] if row["entity"]==entity)
        self.assertEqual(row["readiness_reason"],expected)
        self.assertFalse(row["recommend"]);self.assertIsNone(row["pattern_quality"]["score"])

    def test_native_unresolved_scope_never_reports_eligible_or_pattern(self):
        p=manager.empty_profile(SCOPE)
        for day in (1,2,3):p=add(p,day)
        for lights,candidates in ((SCOPE.lights,(LIGHT,LIGHT)),((LIGHT,),(LIGHT,))):
            with self.subTest(lights=lights,candidates=candidates):
                scope=arrival.Scope("actor","session",SCOPE.revision,ANCHOR,lights,candidates)
                for summary in (review.qualified_review(p,scope),review.native_observed_review(p,scope)):
                    self.assertEqual(summary["status"],"unresolved_rule_scope")
                    row=next(row for row in summary["lights"] if row["entity"]==LIGHT)
                    self.assertFalse(row["eligible_for_review"]);self.assertFalse(row["recommend"])
                    self.assertEqual(row["pattern_quality"]["status"],"unresolved_scope")
                    self.assertIsNone(row["pattern_quality"]["score"])
                    if "readiness_reason" in row:self.assertEqual(row["readiness_reason"],"unresolved_rule_scope")
        good=review.native_observed_review(p,SCOPE)
        self.assertEqual(good["status"],"observed_only")
        row=next(row for row in good["lights"] if row["entity"]==LIGHT)
        self.assertTrue(row["eligible_for_review"]);self.assertFalse(row["recommend"])
        self.assertIsNone(row["pattern_quality"]["score"])

    def test_native_readiness_reason_scope_and_holdout(self):
        p=manager.empty_profile(SCOPE)
        self.assert_native_reason(p,"incomplete_holdout")
        self.assert_native_reason(p,"not_candidate",entity=COVERED)
        for day in (1,2,3):p=add(p,day)
        for candidates in (None,(LIGHT,LIGHT),(LIGHT,"light.foreign")):
            scope=arrival.Scope("actor","session",SCOPE.revision,ANCHOR,SCOPE.lights,candidates)
            self.assert_native_reason(p,"unresolved_rule_scope",scope)
        narrower=arrival.Scope("actor","session",SCOPE.revision,ANCHOR,(LIGHT,),(LIGHT,))
        self.assert_native_reason(p,"unresolved_rule_scope",narrower)
        p["review"]["blocked"]=True
        self.assert_native_reason(p,"incomplete_holdout")
        p["enrolled"]=False
        self.assert_native_reason(p,"unresolved_rule_scope")

    def test_native_readiness_reason_independent_positive_and_share(self):
        p=manager.empty_profile(SCOPE)
        for day,hour,hit in [(1,12,True),(2,12,True),(2,13,True)]:
            p=add(p,day,hit,hour=hour)
        self.assert_native_reason(p,"insufficient_prior_hit_days")
        p=add(p,3,True)
        p=add(p,3,False,hour=13)
        self.assert_native_reason(p,"negative_holdout")
        for history,reason in (
            ([(1,True),(2,True),(3,False),(4,True)],"verification_pending"),
            ([(1,True),(2,True),(3,False),(4,False),(5,True)],"insufficient_manual_share"),
        ):
            p=manager.empty_profile(SCOPE)
            for day,hit in history:p=add(p,day,hit)
            self.assert_native_reason(p,reason)

    def test_native_readiness_reason_rejects_unallocated_days(self):
        p=manager.empty_profile(SCOPE)
        start=when(1,23)+timedelta(minutes=55)
        p=manager.add_window(p,SCOPE,(arrival.Episode((LIGHT,)),),start,start+timedelta(minutes=15))
        self.assert_native_reason(p,"incomplete_holdout")
        for day in (2,3,4):p=add(p,day)
        self.assert_native_reason(p,"incomplete_day_evidence")
        # A legacy aggregate with no allocated days cannot become a holdout.
        p["review"]=review.review_stats()
        self.assert_native_reason(p,"incomplete_holdout")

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

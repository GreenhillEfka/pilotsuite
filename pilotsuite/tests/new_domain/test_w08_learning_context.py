"""Synthetic unit fixtures for the passive reusable W08 context adapter."""
from copy import deepcopy
from dataclasses import asdict
import json
import unittest

from pilotsuite.core.w08_learning_context import project_learning_context
from pilotsuite.core.w08_window_reference import Window, Coverage
from pilotsuite.core.w08_window_wilson_composition import BinomialBasis, compare_with_optional_wilson
from pilotsuite.core.w08_window_display_reference import describe_comparison


def binding(role, reference_id, report, status="known"):
    return {"role": role, "status": status, "reason": "declared",
            "reference_ids": [reference_id], "reference_id": reference_id,
            "report_member_id": report}


class LearningContextTests(unittest.TestCase):
    def setUp(self):
        presence = binding("presence", "presence-ref", "presence-member")
        self.zone = {
            "zone_id": "zone-a", "revision": 7, "snapshot_id": "binding-snapshot",
            "memberships": [{"id": i, "basis": ["direct"]} for i in (
                "presence-member","light-input-a","light-input-b","light-report","unrelated")],
            "members": [],  # a current member report is not historical evidence
            "references": [
                {"reference_id": "presence-ref", "member_ids": ["presence-member"],
                 "report_member_id": "presence-member"},
                # A separately declared reporting membership outside group inputs.
                {"reference_id": "light-ref", "member_ids": ["light-input-a","light-input-b"],
                 "report_member_id": "light-report"},
            ],
            "presence": presence,
            "modules": [{"module_id":"lighting","roles":{
                "presence": deepcopy(presence),
                "light": binding("light","light-ref","light-report",status="unavailable"),
            }}],
        }
        self.scope = {
            "zone_id":"zone-a", "revision":7, "module_id":"lighting",
            "presence_reference_id":"presence-ref", "observed_role":"light",
            "observed_reference_id":"light-ref", "observed_member_id":"light-report",
            "source_id":"normalized-source", "time_basis":"normalized-ticks",
        }
        self.proposal = {
            "scope": deepcopy(self.scope), "proposal_id":"question-1",
            "formulated_tick":10, "start_tick":10, "end_tick":12,
            "expected":"not_observed",
        }
        self.history = {
            "scope": deepcopy(self.scope), "as_of_tick":10,
            "episode_basis":"externally_qualified", "reference_basis":"not_established",
            "episodes":[self.window("episode-1",0,2,"complete"),
                        self.window("episode-2",2,4,"unknown"),
                        self.window("episode-3",4,6,"complete")],
            "reference":[self.window("reference-1",6,8,"complete"),
                         self.window("reference-2",8,10,"unknown")],
            "observations":[self.event("evt-a",2),self.event("evt-a",2),
                            self.event("evt-b",3),self.event("evt-c",8)],
        }

    def window(self, wid, start, end, coverage="complete"):
        return {"scope":deepcopy(self.scope),"window_id":wid,
                "start_tick":start,"end_tick":end,"coverage":coverage}

    def event(self, eid, tick):
        return {"scope":deepcopy(self.scope),"event_id":eid,"tick":tick}

    def later(self, coverage="complete", observed=True, recorded=12):
        return {"scope":deepcopy(self.scope),"proposal":deepcopy(self.proposal),
                "recorded_tick":recorded,"window":self.window("later-1",10,12,coverage),
                "observations":[self.event("later-event",12)] if observed else []}

    def feedback(self, choice="helpful", recorded=10):
        return {"scope":deepcopy(self.scope),"proposal":deepcopy(self.proposal),
                "feedback_id":"feedback-1","recorded_tick":recorded,
                "choice":choice,"voluntary":True}

    def view(self, zone=None, scope=None, **kwargs):
        return project_learning_context(
            self.zone if zone is None else zone,
            self.scope if scope is None else scope, **kwargs)

    def test_exact_existing_w08_and_display_reused_json_safe(self):
        h,p = deepcopy(self.history),deepcopy(self.proposal)
        old_zone = deepcopy(self.zone)
        r=self.view(history=h,proposal=p)
        self.assertEqual(r["status"],"linked")
        self.assertEqual(r["binding_snapshot_id"],"binding-snapshot")
        x=r["history"]
        expected=compare_with_optional_wilson(
            (Window(0,2,Coverage.COMPLETE),Window(2,4,Coverage.UNKNOWN),Window(4,6,Coverage.COMPLETE)),
            (Window(6,8,Coverage.COMPLETE),Window(8,10,Coverage.UNKNOWN)),
            (2,3,8),episode_basis=BinomialBasis.EXTERNALLY_QUALIFIED,
            reference_basis=BinomialBasis.NOT_ESTABLISHED)
        self.assertEqual(x["display"],asdict(describe_comparison(expected)))
        self.assertEqual(x["episodes"]["counts"],{
            "hits":1,"misses":1,"unknown_with_b":1,"unknown_without_b":0,
            "eligible":2,"observed_share":{"numerator":1,"denominator":2}})
        self.assertEqual(x["reference"]["counts"],{
            "hits":1,"misses":0,"unknown_with_b":0,"unknown_without_b":1,
            "eligible":1,"observed_share":{"numerator":1,"denominator":1}})
        self.assertEqual(x["episodes"]["interval"]["lower"],str(expected.episode_wilson.interval.lower))
        self.assertIsNone(x["reference"]["interval"])
        self.assertEqual(r["proposal"]["historical_record_link"],"same_scope_records_provided")
        self.assertEqual(json.loads(json.dumps(r,allow_nan=False)),r)
        self.assertEqual(h,self.history);self.assertEqual(p,self.proposal)
        self.assertEqual(self.zone,old_zone)

    def test_role_unavailable_does_not_infer_history_and_explicit_report_member_allowed(self):
        r=self.view()
        self.assertEqual(r["status"],"linked")  # explicit known binding, not live state
        self.assertEqual(r["context"]["observed_member_id"],"light-report")
        for key in ("history","proposal","later","feedback"):
            self.assertEqual(r[key]["status"],"not_provided")
        self.assertNotIn("episodes",r["history"])
        r=self.view(history=self.history)
        self.assertEqual(r["history"]["episodes"]["counts"]["eligible"],2)

    def test_invalid_common_scope_neutral_no_counts(self):
        scope_cases=[
            self.scope|{"zone_id":"zone-other"},self.scope|{"revision":"7"},
            self.scope|{"revision":True},self.scope|{"module_id":"other"},
            self.scope|{"presence_reference_id":"light-ref"},
            self.scope|{"observed_reference_id":"presence-ref"},
            self.scope|{"observed_member_id":"unrelated"},
            self.scope|{"observed_role":"other"},self.scope|{"source_id":""},
            self.scope|{"time_basis":""},
        ]
        for scope in scope_cases:
            with self.subTest(scope=scope):
                r=self.view(scope=scope,history=self.history,proposal=self.proposal)
                self.assertEqual(r["status"],"unknown")
                self.assertIsNone(r["context"])
                self.assertNotIn("episodes",r["history"])
        zones=[]
        z=deepcopy(self.zone);z["modules"]=[];zones.append(z)
        z=deepcopy(self.zone);z["memberships"].append(z["memberships"][0]);zones.append(z)
        z=deepcopy(self.zone);z["modules"][0]["roles"]["presence"]["reference_id"]="other";zones.append(z)
        z=deepcopy(self.zone);z["modules"][0]["roles"]["light"]["status"]="ambiguous";zones.append(z)
        z=deepcopy(self.zone);z["modules"][0]["roles"]["light"]["reference_ids"].append("other");zones.append(z)
        z=deepcopy(self.zone);z["references"][1]["member_ids"].append("nonmember");zones.append(z)
        z=deepcopy(self.zone);z["references"][1].pop("report_member_id");zones.append(z)
        z=deepcopy(self.zone);z["memberships"]=[m for m in z["memberships"] if m["id"]!="light-report"];zones.append(z)
        z=deepcopy(self.zone);z["references"][0]["member_ids"]=[];z["references"][0]["report_member_id"]=None;z["presence"]["report_member_id"]=None;z["modules"][0]["roles"]["presence"]=deepcopy(z["presence"]);zones.append(z)
        for z in zones:
            self.assertEqual(self.view(zone=z,history=self.history)["status"],"unknown")

    def test_opaque_revision_string_is_valid_but_not_numeric_alias(self):
        z=deepcopy(self.zone);z["revision"]="opaque-v7"
        scope=self.scope|{"revision":"opaque-v7"}
        self.assertEqual(self.view(zone=z,scope=scope)["status"],"linked")
        self.assertEqual(self.view(zone=z,scope=self.scope)["status"],"unknown")
        # Opaque string identity mirrors the common ECMAScript trim contract.
        for value in ("v"*300,"\u0085opaque"):
            z["revision"]=value
            self.assertEqual(self.view(zone=z,scope=self.scope|{"revision":value})["status"],"linked")
        for value in (" spaced","\ufeffopaque"):
            z["revision"]=value
            self.assertEqual(self.view(zone=z,scope=self.scope|{"revision":value})["status"],"unknown")

    def test_scope_mismatch_at_each_history_record_boundary(self):
        for key,value in (
            ("zone_id","other"),("revision","7"),("module_id","other"),
            ("presence_reference_id","other"),("observed_role","presence"),
            ("observed_reference_id","other"),("observed_member_id","other"),
            ("source_id","other"),("time_basis","other"),
        ):
            for kind in ("outer","window","event"):
                with self.subTest(key=key,kind=kind):
                    h=deepcopy(self.history)
                    scope=h["scope"] if kind=="outer" else (h["episodes"][0]["scope"] if kind=="window" else h["observations"][0]["scope"])
                    scope[key]=value
                    r=self.view(history=h)
                    self.assertEqual(r["history"]["status"],"unknown")
                    self.assertNotIn("episodes",r["history"])

    def test_conflicting_window_or_event_id_and_future_history_neutral(self):
        cases=[]
        h=deepcopy(self.history);h["observations"].append(self.event("evt-a",3));cases.append(h)
        h=deepcopy(self.history);h["reference"][0]["window_id"]="episode-1";cases.append(h)
        h=deepcopy(self.history);h["reference"][0]["start_tick"]=5;cases.append(h)
        h=deepcopy(self.history);h["as_of_tick"]=11;cases.append(h)
        h=deepcopy(self.history);h["observations"].append(self.event("future",11));cases.append(h)
        h=deepcopy(self.history);h["episodes"]=[self.window("long",0,3)];h["reference"]=[];cases.append(h)
        h=deepcopy(self.history);h["episodes"][0]["coverage"]="assumed";cases.append(h)
        h=deepcopy(self.history);h["episode_basis"]="inferred";cases.append(h)
        h=deepcopy(self.history);h["observations"][0]["tick"]=True;cases.append(h)
        for h in cases:
            r=self.view(history=h,proposal=self.proposal)
            self.assertEqual(r["history"]["status"],"unknown")
            self.assertEqual(r["proposal"]["historical_record_link"],"not_established")
            self.assertNotIn("episodes",r["history"])

    def test_known_zero_and_unknown_no_eligible_not_equated(self):
        h=deepcopy(self.history);h["episodes"]=[self.window("u",0,2,"unknown")]
        h["reference"]=[];h["observations"]=[]
        r=self.view(history=h)
        ep=r["history"]["episodes"]
        self.assertEqual(ep["counts"]["unknown_without_b"],1)
        self.assertEqual(ep["counts"]["eligible"],0)
        self.assertIsNone(ep["counts"]["observed_share"])
        self.assertIsNone(ep["interval"])
        h["episodes"]=[self.window("c",0,2)]
        known=self.view(history=h)["history"]["episodes"]
        self.assertEqual(known["counts"]["eligible"],1)
        self.assertEqual(known["counts"]["observed_share"],{"numerator":0,"denominator":1})
        self.assertIsNotNone(known["interval"])

    def test_later_unknown_and_feedback_preserved_separately(self):
        for cov,observed,status in (
            ("complete",True,"differs"),("complete",False,"corresponds"),
            ("unknown",True,"unknown"),("unknown",False,"unknown"),
        ):
            for choice in ("helpful","not_helpful","unsure"):
                r=self.view(history=self.history,proposal=self.proposal,
                            later=self.later(cov,observed),feedback=self.feedback(choice))
                self.assertEqual(r["later"]["status"],status)
                self.assertEqual(r["feedback"]["choice"],choice)
                if cov=="unknown":
                    self.assertEqual(r["later"]["counts"]["eligible"],0)
                    self.assertIsNone(r["later"]["counts"]["observed_share"])
                else:
                    self.assertEqual(r["later"]["counts"]["eligible"],1)
                    self.assertIn("Kein Nachweis einer Ursache oder Wirkung",r["later"]["text"])
                self.assertEqual(r["history"],self.view(history=self.history,proposal=self.proposal)["history"])

    def test_exact_proposal_record_not_only_id_required(self):
        for field,value in (
            ("proposal_id","question-other"),("expected","observed"),
            ("formulated_tick",9),("start_tick",11),("end_tick",13),
        ):
            l=self.later();l["proposal"][field]=value
            f=self.feedback();f["proposal"][field]=value
            r=self.view(proposal=self.proposal,later=l,feedback=f)
            self.assertEqual(r["later"],{"status":"unknown","reason":"proposal_scope_mismatch"})
            self.assertEqual(r["feedback"],{"status":"unknown","reason":"proposal_scope_mismatch"})
        l=self.later();l["proposal"]["scope"]["module_id"]="other"
        f=self.feedback();f["scope"]["source_id"]="other"
        r=self.view(proposal=self.proposal,later=l,feedback=f)
        self.assertEqual(r["later"]["status"],"unknown")
        self.assertEqual(r["feedback"]["status"],"unknown")
        self.assertEqual(self.view(later=self.later(),feedback=self.feedback())["later"]["status"],"unknown")

    def test_later_temporal_and_prior_identity_conflicts_neutral(self):
        cases=[]
        l=self.later();l["window"]["start_tick"]=11;cases.append(l)
        l=self.later(recorded=11);l["observations"]=[self.event("later-event",11)];cases.append(l)
        l=self.later("unknown",recorded=11);cases.append(l)
        l=self.later();l["observations"]=[self.event("later-event",10)];cases.append(l)
        l=self.later();l["observations"]=[self.event("evt-a",12)];cases.append(l)
        l=self.later();l["window"]["window_id"]="episode-1";cases.append(l)
        l=self.later();l["observations"].append(self.event("later-event",11));cases.append(l)
        for l in cases:
            r=self.view(history=self.history,proposal=self.proposal,later=l,feedback=self.feedback())
            self.assertEqual(r["later"]["status"],"unknown")
            self.assertNotIn("counts",r["later"])
            self.assertEqual(r["feedback"]["choice"],"helpful")
        early=self.later("unknown",False,recorded=10)
        r=self.view(proposal=self.proposal,later=early)
        self.assertEqual(r["later"]["status"],"unknown")
        self.assertEqual(r["later"]["reason"],"coverage_unknown")

    def test_invalid_feedback_neutral_without_rewriting_later(self):
        for field,value in (("choice","applied"),("voluntary",False),("recorded_tick",9),
                            ("recorded_tick",True),("feedback_id","")):
            fb=self.feedback();fb[field]=value
            r=self.view(proposal=self.proposal,later=self.later(),feedback=fb)
            self.assertEqual(r["feedback"]["status"],"unknown")
            self.assertEqual(r["later"]["status"],"differs")
        r=self.view(proposal=self.proposal,feedback=self.feedback())
        self.assertEqual(r["feedback"]["choice"],"helpful")
        self.assertEqual(r["later"]["status"],"not_provided")
        self.assertEqual(r["proposal"]["historical_record_link"],"not_established")

    def test_invalid_proposal_no_historical_basis_or_attached_outcome(self):
        for field,value in (("formulated_tick",11),("expected","applied"),("proposal_id",""),
                            ("end_tick",10),("formulated_tick",True)):
            p=deepcopy(self.proposal);p[field]=value
            r=self.view(history=self.history,proposal=p,later=self.later(),feedback=self.feedback())
            self.assertEqual(r["proposal"]["status"],"unknown")
            self.assertEqual(r["history"]["status"],"unknown")
            self.assertEqual(r["later"]["status"],"unknown")
            self.assertEqual(r["feedback"]["status"],"unknown")


if __name__ == "__main__":
    unittest.main(verbosity=2)

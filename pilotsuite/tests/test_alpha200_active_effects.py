"""Private, strictly causal HA event fixtures. No sockets/real home/commands."""
from datetime import datetime, timezone
from unittest.mock import patch
import unittest
import ha_gateway as g
from tests.test_alpha149_events import EventRevision

MOTION = "binary_sensor.motion"
HELPER = "input_boolean.present"
LIGHT = "light.test"
MUSIC = "media_player.test"
A, B, C = "automation.presence", "automation.light", "automation.other"
BASE = 1798878600.0


def ctx(letter, parent=None, human=False):
    return {"id": letter*32, "parent_id": parent["id"] if parent else None, "user_id": "e"*32 if human else None}


class ActiveEffects(unittest.TestCase):
    request = EventRevision.request
    add_member = EventRevision.add_member

    def setUp(self):
        # Reuse actual installed App's fake native transport.
        EventRevision.setUp(self)
        self.clock = 0
        self.enterContext(patch.object(g,"time",side_effect=lambda: BASE+self.clock+.01))
        self.rows = {}
        for eid, rid, state, attrs in ((MOTION,"b","off",{"device_class":"motion"}),
                (HELPER,"c","off",{}),(LIGHT,"d","off",{}),(MUSIC,"e","paused",{}),
                (A,"f","on",{"id":"rule-a","current":0}),(B,"4","on",{"id":"rule-b","current":0}),
                (C,"5","on",{"id":"rule-c","current":0})):
            row = self.add_member(eid,rid,state,attrs)
            self.rows[eid] = row
            row.update(last_updated=self.iso(0),last_changed=self.iso(0),context=ctx("0"))
        self.rule(A,"rule-a",MOTION,[("input_boolean.turn_on",HELPER)])
        self.rule(B,"rule-b",HELPER,[("light.turn_on",LIGHT),("media_player.play_media",MUSIC)])
        self.rule(C,"rule-c",HELPER,[("light.turn_on",LIGHT)])
        self.snap = self.request("/snapshot")
        self.assertEqual(self.snap["status"],"supplied",self.snap)
        self.ref = self.snap["layout_ref"]
        self.assertIn("active_effects",self.snap)
        self.assertEqual(self.snap["active_effects"],[])
        self.assertEqual(set(self.app.layouts[next(iter(self.app.layouts))].effect_specs),{A,B,C})
        self.assertFalse(self.client.writes)

    def subscribe(self):
        EventRevision.subscribe(self)

    def iso(self, t):
        return datetime.fromtimestamp(BASE+t, timezone.utc).isoformat()

    def rule(self,eid,uid,source,actions):
        self.client.rules[eid] = dict(id=uid,
            triggers=[dict(trigger="state",entity_id=source,**{"from":"off","to":"on"})],
            actions=[dict(action=op,target={"entity_id":target},
                        **({"data":{"media_content_id":"dummy:private","media_content_type":"music"}} if target==MUSIC else {}))
                     for op,target in actions])

    def send(self,kind,t,context,data):
        self.clock=max(self.clock,t)
        self.events.accept({"type":"event","id":self.events.subscription,
            "event":dict(event_type=kind,time_fired=self.iso(t),context=context,data=data)})

    def state(self,eid,t,state,context,attrs=None):
        old = dict(self.rows[eid])
        new = dict(old, state=state, last_updated=self.iso(t), context=context)
        if state != old["state"]:
            new["last_changed"] = self.iso(t)
        if attrs is not None:
            new["attributes"] = attrs
        self.rows[eid].update(new)
        self.send("state_changed",t,context,dict(entity_id=eid,old_state=old,new_state=new))

    def start(self,eid,t,context,source,run="run-1"):
        self.send("automation_triggered",t,context,dict(entity_id=eid,item_id=self.client.rules[eid]["id"],
            run_id=run,source="state of "+source))

    def call(self,op,target,t,context,extra=None):
        domain,service = op.split(".")
        data={"entity_id":target}
        if extra:
            data.update(extra)
        self.send("call_service",t,context,dict(domain=domain,service=service,service_data=data))

    def effects(self):
        result=self.request("/events",{"ref":self.ref})
        rows=result.get("active_effects",[])
        for row in rows:
            self.assertEqual(set(row),{"zone_id","label_id","entity_id","revision","source_member_id",
                "target_member_id","operation","source_at","observed_at","current_at","state"})
        import json
        self.assertNotIn("run-1",json.dumps(result))
        self.assertNotIn("dummy:private",json.dumps(result))
        self.assertFalse(self.client.writes)
        return rows

    def helper(self):
        sensor=ctx("a"); ra=ctx("b",sensor)
        self.state(MOTION,1,"on",sensor)
        self.start(A,2,ra,MOTION)
        self.call("input_boolean.turn_on",HELPER,3,ra)
        self.state(HELPER,4,"on",ra)
        return ra

    def light(self,music=True):
        ra=self.helper(); rb=ctx("c",ra)
        self.start(B,5,rb,HELPER)
        self.call("light.turn_on",LIGHT,6,rb)
        self.state(LIGHT,7,"on",rb)
        if music:
            self.call("media_player.play_media",MUSIC,8,rb,{"media_content_id":"dummy:private","media_content_type":"music"})
            self.state(MUSIC,9,"playing",rb)
        return rb

    def test_exact_native_handover_persists_beyond_start_and_counts(self):
        self.light()
        rows=self.effects()
        self.assertEqual({(r["entity_id"],r["operation"],r["state"]) for r in rows},{
            (A,"input_boolean.turn_on","on"),(B,"light.turn_on","on"),(B,"media_player.play_media","playing")})
        a,= [r for r in rows if r["entity_id"]==A]
        for r in rows:
            self.assertEqual(r["revision"],self.snap["rows"]["programs"][r["entity_id"]]["revision"])
            self.assertEqual(r["label_id"],"Flur")
            self.assertEqual(r["source_member_id"], "registry:"+("b" if r["entity_id"]==A else "c")*32)
            if r["entity_id"]==B:
                self.assertEqual(r["source_member_id"],a["target_member_id"])
                self.assertEqual(r["source_at"],a["observed_at"])
        self.clock=60
        self.assertEqual(self.effects(),rows)
        self.state(MOTION,61,"off",ctx("d"))
        self.assertEqual(self.effects(),rows,"motion can cease while native presence and effect remain active")
        snap=self.request("/snapshot")
        self.assertEqual(snap["active_effects"],rows)
        self.ref=snap["layout_ref"]
        self.assertEqual(self.effects(),rows)

    def test_manual_off_on_and_idempotent_service_do_not_revive_proof(self):
        self.light()
        user=ctx("d",human=True)
        self.call("light.turn_off",LIGHT,10,user)
        self.assertNotIn("light.turn_on",{r["operation"] for r in self.effects()})
        self.state(LIGHT,11,"off",user)
        self.call("light.turn_on",LIGHT,12,user)
        self.state(LIGHT,13,"on",user)
        self.assertNotIn("light.turn_on",{r["operation"] for r in self.effects()})
        self.call("media_player.media_play",MUSIC,14,user)
        self.assertNotIn("media_player.play_media",{r["operation"] for r in self.effects()})

    def test_two_competing_calls_for_one_target_are_not_attributed(self):
        ra=self.helper(); rb=ctx("c",ra); rc=ctx("d",ra)
        self.start(B,5,rb,HELPER); self.start(C,6,rc,HELPER)
        self.call("light.turn_on",LIGHT,7,rb);self.call("light.turn_on",LIGHT,8,rc)
        self.state(LIGHT,9,"on",rb)
        self.assertEqual({r["operation"] for r in self.effects()},{"input_boolean.turn_on"})
        self.call("media_player.play_media",MUSIC,10,rb)
        self.state(MUSIC,11,"playing",rb)
        self.assertEqual({r["operation"] for r in self.effects()},{"input_boolean.turn_on","media_player.play_media"})

    def test_wrong_parent_or_manually_started_rule_remains_unproved(self):
        ra=self.helper()
        bad=ctx("c",ctx("z"))
        self.start(B,5,bad,HELPER);self.call("light.turn_on",LIGHT,6,bad)
        self.state(LIGHT,7,"on",bad)
        self.assertEqual({r["operation"] for r in self.effects()},{"input_boolean.turn_on"})

    def test_missing_service_or_context_and_ambiguous_selector(self):
        ra=self.helper(); rb=ctx("c",ra)
        self.start(B,5,rb,HELPER)
        self.state(LIGHT,6,"on",rb)
        self.call("media_player.play_media",MUSIC,7,rb,{"area_id":"elsewhere"})
        self.state(MUSIC,8,"playing",ctx("d"))
        # Broad media call can only revoke; never expands a target.
        self.assertEqual({r["operation"] for r in self.effects()},{"input_boolean.turn_on"})

    def test_gap_and_definition_change_remove_existing_receipts(self):
        self.light()
        self.events.lost()
        self.assertEqual(self.request("/events",{"ref":self.ref}),{"status":"selection_expired"})
        self.subscribe(); self.snap=self.request("/snapshot");self.ref=self.snap["layout_ref"]
        self.assertEqual(self.effects(),[])
        self.client.rules[B]["alias"]="new definition"
        self.snap=self.request("/snapshot");self.ref=self.snap["layout_ref"]
        self.assertEqual(self.effects(),[])

    def test_foreign_state_and_neutral_source_do_not_preserve_active_claim(self):
        self.light()
        self.state(MUSIC,10,"playing",ctx("x"),{"media_title":"new"})
        self.assertNotIn("media_player.play_media",{r["operation"] for r in self.effects()})
        self.state(HELPER,11,"on",ctx("y"),{"assumed_state":True})
        self.assertEqual(self.effects(),[])

    def test_actual_lux_condition_is_not_a_proven_step(self):
        # Configured lux/time clauses are allowed in a linear definition,
        # but the receipt still has only source and output, no gate verdict.
        self.client.rules[B]["conditions"]=[{"condition":"time","after":"07:00:00","before":"22:00:00"}]
        self.snap=self.request("/snapshot");self.ref=self.snap["layout_ref"]
        self.light(music=False)
        r,=[r for r in self.effects() if r["entity_id"]==B]
        self.assertEqual(r["operation"],"light.turn_on")
        self.assertNotIn("conditions",r)

    def test_receipt_timestamp_tracks_same_context_update_without_restarting(self):
        rb=self.light(music=False)
        old,=[r for r in self.effects() if r["operation"]=="light.turn_on"]
        self.state(LIGHT,70,"on",rb,{"brightness":100})
        new,=[r for r in self.effects() if r["operation"]=="light.turn_on"]
        self.assertEqual(new["source_at"],old["source_at"])
        self.assertEqual(new["observed_at"],old["observed_at"])
        self.assertEqual(new["current_at"],self.iso(70))
        self.state(LIGHT,71,"on",ctx("x",human=True),{"brightness":20})
        self.assertNotIn("light.turn_on",{r["operation"] for r in self.effects()})

    def test_competing_manual_call_before_automatic_call_is_still_ambiguous(self):
        ra=self.helper();rb=ctx("c",ra)
        self.start(B,5,rb,HELPER);self.call("light.turn_on",LIGHT,6,ctx("h",human=True))
        self.call("light.turn_on",LIGHT,7,rb);self.state(LIGHT,8,"on",rb)
        self.assertEqual({r["operation"] for r in self.effects()},{"input_boolean.turn_on"})

    def test_current_definition_rebind_without_a_gap_retires_old_effects(self):
        self.light()
        self.client.rules[B]["alias"]="new definition"
        next=self.request("/snapshot")
        self.assertNotEqual(next["rows"]["programs"][B]["revision"],self.snap["rows"]["programs"][B]["revision"])
        self.assertEqual(next["active_effects"],[])
        self.assertEqual(self.effects(),[])
        self.ref=next["layout_ref"];self.assertEqual(self.effects(),[])

    def test_unscoped_events_and_group_target_never_gain_a_receipt(self):
        next(e for e in self.client.home["entities"] if e["entity_id"]==LIGHT)["platform"]="group"
        self.snap=self.request("/snapshot");self.ref=self.snap["layout_ref"]
        self.light()
        self.assertEqual({r["operation"] for r in self.effects()},{"input_boolean.turn_on","media_player.play_media"})
        self.assertNotIn("active_effects",self.request("/events",{}))

    def test_unrelated_exact_leaf_does_not_cancel_known_effect(self):
        other=self.add_member("light.other_leaf","6","off",{"is_hue_group":False})
        self.client.home["entities"][-1].update(platform="hue", unique_id="known-leaf")
        other.update(last_updated=self.iso(0),last_changed=self.iso(0))
        self.snap=self.request("/snapshot");self.ref=self.snap["layout_ref"]
        self.light(music=False)
        initial=self.effects()
        self.call("light.turn_on","light.other_leaf",10,ctx("q",human=True))
        self.assertEqual(self.effects(),initial)

    def test_same_context_wrong_actor_never_attests_target(self):
        ra=self.helper();rb=ctx("c",ra)
        self.start(B,5,rb,HELPER);self.call("light.turn_on",LIGHT,6,rb)
        self.state(LIGHT,7,"on",dict(rb,user_id="e"*32))
        self.assertEqual({r["operation"] for r in self.effects()},{"input_boolean.turn_on"})

    def test_exact_timestamp_delta_even_if_value_did_not_change(self):
        rb=self.light(music=False)
        old=self.request("/events",{"ref":self.ref})
        # HA state event changes only an unprojected attribute. The receipt
        # may advance only when its matching reading accompanies the cursor.
        self.state(LIGHT,70,"on",rb,{"friendly_name":"Other title"})
        reply=self.request("/events",{"ref":self.ref,"after":old["events"]["signal"]})
        reading,=[r for r in reply["readings"] if r["entity_id"]==LIGHT]
        receipt,=[r for r in reply["active_effects"] if r["operation"]=="light.turn_on"]
        self.assertEqual(reading["last_updated"],receipt["current_at"])
        self.assertEqual(receipt["observed_at"],self.iso(7))
        self.assertNotEqual(reply["events"]["snapshot_revision"],old["events"]["snapshot_revision"],
                            "name/config changes still preserve the original snapshot invalidation")

    def test_differing_parent_with_same_context_id_cannot_confirm(self):
        ra=self.helper();rb=ctx("c",ra)
        self.start(B,5,rb,HELPER);self.call("light.turn_on",LIGHT,6,rb)
        self.state(LIGHT,7,"on",dict(rb,parent_id=ctx("x")["id"]))
        self.assertEqual({r["operation"] for r in self.effects()},{"input_boolean.turn_on"})

    def test_manually_started_source_helper_still_needs_manual_correction_revocation(self):
        # The source of B is not an output of a qualified rule.
        del self.client.rules[A]["triggers"][0]["from"]
        self.snap=self.request("/snapshot");self.ref=self.snap["layout_ref"]
        human=ctx("h",human=True); rb=ctx("c",human)
        self.state(HELPER,1,"on",human)
        self.start(B,2,rb,HELPER);self.call("light.turn_on",LIGHT,3,rb)
        self.state(LIGHT,4,"on",rb)
        self.assertEqual({r["operation"] for r in self.effects()},{"light.turn_on"})
        # The idempotent native action need not emit a state_changed event.
        self.call("input_boolean.turn_on",HELPER,5,ctx("x",human=True))
        self.assertEqual(self.effects(),[])

    def test_rebind_missing_source_observation_revokes_downstream_effect(self):
        self.light()
        # A conflicting snapshot is not a new causality witness.
        self.rows[HELPER].update(state="off",last_updated=self.iso(10),last_changed=self.iso(10))
        self.clock=10
        snap=self.request("/snapshot")
        self.assertEqual(snap["active_effects"],[])
        self.ref=snap["layout_ref"]
        self.assertEqual(self.effects(),[])

    def test_openapi_response_only_scoped_effect_contract(self):
        from pathlib import Path
        import json
        doc=json.loads((Path(__file__).resolve().parents[1]/"pilotsuite/web/ingress-openapi.json").read_text())
        self.light()
        row, = [r for r in self.effects() if r["operation"]=="light.turn_on"]
        schema=doc["components"]["schemas"]["ActiveEffect"]
        self.assertEqual(set(row),set(schema["required"]))
        self.assertEqual(set(row),set(schema["properties"]))
        self.assertFalse(schema["additionalProperties"])
        for path in ("/snapshot","/events"):
            response=doc["paths"][path]["post"]["responses"]["200"]["content"]["application/json"]["schema"]
            self.assertEqual(response["properties"]["active_effects"]["items"],{"$ref":"#/components/schemas/ActiveEffect"})
            self.assertNotIn("active_effects",response["required"])
        self.assertNotIn("requestBody",doc["paths"]["/snapshot"]["post"])

    def refresh(self):
        self.snap = self.request("/snapshot")
        self.assertEqual(self.snap["status"], "supplied")
        self.ref = self.snap["layout_ref"]
        self.assertFalse(self.client.writes)
        return self.snap

    def test_only_fresh_observations_in_rebound_stream_and_never_old_epochs(self):
        self.assertNotIn("effect_epoch", self.snap["events"])
        epochs = {self.snap["events"]["structure"]}
        for _ in range(2):
            self.events.lost()
            self.assertNotIn("effect_epoch", self.events.summary())
            self.subscribe()
            self.assertNotIn("effect_epoch", self.events.summary())
            snapshot = self.refresh()
            ev = snapshot["events"]
            self.assertTrue(ev["connected"] and ev["gap"])
            self.assertNotIn(ev["structure"], epochs)
            self.assertEqual(ev["effect_epoch"], ev["structure"])
            epochs.add(ev["structure"])
            self.assertEqual(self.effects(), [])
        self.light()
        reply = self.request("/events", {"ref": self.ref})
        self.assertEqual(reply["events"]["effect_epoch"], ev["structure"])
        self.assertEqual(len(reply["active_effects"]), 3)
        self.send("entity_registry_updated", 10, ctx("d"), dict(action="update", entity_id=LIGHT))
        self.assertNotIn("effect_epoch", self.events.summary())
        self.assertEqual(self.request("/events", {"ref": self.ref}), {"status":"selection_expired"})
        self.assertEqual(self.refresh()["active_effects"], [])
        self.assertNotIn(self.snap["events"]["effect_epoch"], epochs)

    def test_loss_across_pending_call_cannot_bridge_two_subscriptions(self):
        rb = ctx("c", self.helper())
        self.start(B, 5, rb, HELPER)
        self.call("light.turn_on", LIGHT, 6, rb)
        self.events.lost()
        self.subscribe()
        self.refresh()
        self.state(LIGHT, 7, "on", rb)
        self.assertEqual(self.effects(), [])
        self.assertEqual(self.refresh()["active_effects"], [])

    def test_repeated_refresh_at_every_handoff_is_not_an_event(self):
        sensor = ctx("a")
        ra = ctx("b", sensor)
        rb = ctx("c", ra)
        for event, args in (
            (self.state, (MOTION, 1, "on", sensor)),
            (self.start, (A, 2, ra, MOTION)),
            (self.call, ("input_boolean.turn_on", HELPER, 3, ra)),
            (self.state, (HELPER, 4, "on", ra)),
            (self.start, (B, 5, rb, HELPER)),
            (self.call, ("light.turn_on", LIGHT, 6, rb)),
            (self.state, (LIGHT, 7, "on", rb)),
        ):
            event(*args)
            prior = self.effects()
            for _ in range(2):
                self.assertEqual(self.refresh()["active_effects"], prior)
                self.assertEqual(self.effects(), prior)
        self.assertEqual({r["operation"] for r in self.effects()}, {"input_boolean.turn_on", "light.turn_on"})

    def test_refresh_keeps_manual_and_overlapping_rule_blockers_without_renewal(self):
        with patch.object(g, "now", side_effect=lambda: self.clock):
            rb = ctx("c", self.helper())
            self.start(B, 5, rb, HELPER)
            self.call("light.turn_on", LIGHT, 6, ctx("d", human=True))
            self.start(C, 7, ctx("f", self.rows[HELPER]["context"]), HELPER)
            self.start(C, 8, ctx("g", self.rows[HELPER]["context"]), HELPER, "overlap")
            self.clock = 9
            self.refresh()
            self.refresh()
            self.assertEqual(self.events._effects.blocked[LIGHT], 6)
            self.assertEqual(self.events._effects.blocked_rules[C], 8)
            self.call("light.turn_on", LIGHT, 10, rb)
            self.state(LIGHT, 11, "on", rb)
            self.assertEqual({r["operation"] for r in self.effects()}, {"input_boolean.turn_on"})

    def test_refresh_does_not_extend_pending_call_lifetime(self):
        with patch.object(g, "now", side_effect=lambda: self.clock):
            rb = ctx("c", self.helper())
            self.start(B, 5, rb, HELPER)
            self.call("light.turn_on", LIGHT, 6, rb)
            self.clock = 25
            self.refresh()
            self.state(LIGHT, 26, "on", rb)
            self.assertEqual({r["operation"] for r in self.effects()}, {"input_boolean.turn_on"})

    def test_unseen_newer_snapshot_retires_only_affected_action(self):
        self.light()
        self.rows[LIGHT].update(last_updated=self.iso(10))
        self.clock = 10
        expected = {"input_boolean.turn_on", "media_player.play_media"}
        for _ in range(2):
            self.assertEqual({r["operation"] for r in self.refresh()["active_effects"]}, expected)
            self.assertEqual({r["operation"] for r in self.effects()}, expected)

    def test_inflight_newer_live_report_survives_older_snapshot(self):
        rb = ctx("c", self.helper())
        self.start(B, 5, rb, HELPER)
        self.call("light.turn_on", LIGHT, 6, rb)
        read = self.app._snapshot_rows
        def inflight(user):
            rows = read(user)
            self.state(LIGHT, 7, "on", rb)
            return rows
        with patch.object(self.app, "_snapshot_rows", side_effect=inflight):
            self.refresh()
        reply = self.request("/events", {"ref": self.ref, "after": self.snap["events"]["signal"]})
        reading, = [r for r in reply["readings"] if r["entity_id"] == LIGHT]
        receipt, = [r for r in reply["active_effects"] if r["operation"] == "light.turn_on"]
        self.assertEqual(reading["last_updated"], receipt["current_at"])
        self.assertEqual(receipt["current_at"], self.iso(7))

    def test_manual_helper_replacement_invalidates_already_started_rule(self):
        rb = ctx("c", self.helper())
        self.start(B, 5, rb, HELPER)
        self.state(HELPER, 6, "off", ctx("d", human=True))
        self.state(HELPER, 7, "on", ctx("e", human=True))
        self.refresh()
        self.call("light.turn_on", LIGHT, 8, rb)
        self.state(LIGHT, 9, "on", rb)
        self.assertEqual(self.effects(), [])

    def test_subscription_loss_during_snapshot_assembly_withdraws_epoch_and_claims(self):
        self.events.lost()
        self.subscribe()
        self.refresh()
        self.light()
        self.assertEqual(len(self.effects()), 3)
        read = self.events.running
        def disconnected(*args, **kwargs):
            result = read(*args, **kwargs)
            self.events.lost()
            return result
        with patch.object(self.events, "running", side_effect=disconnected):
            snapshot = self.request("/snapshot")
        self.assertNotIn("effect_epoch", snapshot["events"])
        self.assertEqual(snapshot["active_effects"], [])

    def other_light(self, attrs, platform="hue"):
        eid = "light.alternate"
        state = self.add_member(eid, "6", "off", attrs)
        self.client.home["entities"][-1].update(platform=platform, unique_id="alternate")
        state.update(last_updated=self.iso(0), last_changed=self.iso(0))
        self.rows[eid] = state
        snap = self.refresh()
        self.assertEqual(len([r for r in snap["rows"]["entities"] if r["entity_id"] == eid]), 1)
        return eid

    def test_native_aggregate_call_retires_light_only_even_after_repeated_refresh(self):
        other = self.other_light({"is_hue_group":True, "entity_id":[LIGHT]})
        self.light()
        self.call("light.turn_on", other, 10, ctx("q", human=True))
        expected = {"media_player.play_media", "input_boolean.turn_on"}
        for _ in range(2):
            self.assertEqual({r["operation"] for r in self.effects()}, expected)
            self.assertEqual({r["operation"] for r in self.refresh()["active_effects"]}, expected)

    def test_unqualified_other_light_cannot_exonerate_a_manual_call(self):
        other = self.other_light({}, "custom")
        self.light(music=False)
        self.call("light.turn_on", other, 10, ctx("q", human=True))
        self.assertEqual({r["operation"] for r in self.effects()}, {"input_boolean.turn_on"})

    def test_native_membership_wins_over_leaf_flag_during_pending_call(self):
        other = self.other_light({"is_hue_group":False, "group_entities":[LIGHT]})
        rb = ctx("c", self.helper())
        self.start(B, 5, rb, HELPER)
        self.call("light.turn_on", LIGHT, 6, rb)
        self.call("light.turn_on", other, 7, ctx("q", human=True))
        self.refresh()
        self.state(LIGHT, 8, "on", rb)
        self.assertEqual({r["operation"] for r in self.effects()}, {"input_boolean.turn_on"})

    def test_group_target_on_non_group_platform_is_never_a_leaf_receipt(self):
        registry = next(r for r in self.client.home["entities"] if r["entity_id"] == LIGHT)
        registry.update(platform="hue", unique_id="lamp")
        self.rows[LIGHT]["attributes"].update(is_hue_group=True)
        self.refresh()
        self.light()
        self.assertEqual({r["operation"] for r in self.effects()}, {"input_boolean.turn_on", "media_player.play_media"})

    def test_new_live_group_evidence_retires_previous_leaf_scope(self):
        other = self.other_light({"is_hue_group":False})
        self.light(music=False)
        self.state(other, 9, "on", ctx("q"), {"entity_id":[LIGHT]})
        self.assertEqual(self.request("/events", {"ref":self.ref}), {"status":"selection_expired"})
        self.assertEqual(self.refresh()["active_effects"], [])

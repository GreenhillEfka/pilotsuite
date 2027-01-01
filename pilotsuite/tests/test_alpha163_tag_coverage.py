"""Run the production WS reader against a delayed, out-of-order synthetic inventory."""
import json
import unittest
from unittest.mock import patch

import ha_gateway as gateway
from tests.test_alpha157_automation_hints import Fixture, LIGHT, MARKER, MOTION, RULE, TAG, add
from tests.test_alpha159_helper_hints import Workshop, expected, LUX


class Wire:
    def __init__(self, *, extra=200, latency=.05, failed=None, wrong_id=False):
        self.fixture = Workshop()
        self.fixture.inputs.pop('lux')
        self.clock = 0
        self.latency = latency
        self.failed = failed
        self.wrong_id = wrong_id
        self.requests = []
        self.pending = []
        self.wave = False
        self.registry_waves = 0
        self.peak = 0
        self.uid = {}
        for i in range(extra):
            eid = f"automation.a_{i:03d}"
            self.uid[eid] = f"r_{i}"
            add(self.fixture.rows, eid, 20+i, [TAG] if i < 145 else [], id=self.uid[eid])

    def send(self, raw):
        msg = json.loads(raw)
        assert msg["id"] == len(self.requests)+1
        self.requests.append(msg)
        self.pending.append(msg)
        self.peak = max(self.peak, len(self.pending))
        self.wave = True

    def recv(self, timeout):
        msg = self.pending.pop()
        seq = msg["id"]
        if msg["type"] == "automation/config":
            if self.wave:
                self.clock += self.latency
                self.wave = False
            eid = msg["entity_id"]
            if self.wrong_id:
                seq = self.wrong_id
            if eid == self.failed:
                return json.dumps(dict(type="result", id=seq, success=False))
            cfg = self.fixture.cfg if eid == RULE else {"id": self.uid[eid], "triggers": []}
            result = {"config": cfg}
        else:
            if msg["type"] == "get_states":
                assert not self.pending
            else:
                assert all(row["type"].endswith("_registry/list") for row in self.pending)
                if self.wave:
                    self.registry_waves += 1
                    self.wave = False
            result = self.fixture.ask(msg["type"])
        return json.dumps(dict(type="result", id=seq, success=True, result=result))

    def read(self):
        with patch.object(gateway, "now", side_effect=lambda: self.clock):
            return gateway.zone_programs(gateway.Link(self), MARKER, source=self.fixture.source)

    def configs(self):
        return [m["entity_id"] for m in self.requests if m["type"] == "automation/config"]


class TagCoverage(unittest.TestCase):
    def test_both_inventories_batch_only_registries_before_fresh_states(self):
        w = Wire()
        checks = []
        def observe(rules):
            self.assertFalse(w.pending)
            self.assertEqual(w.requests[-1]["type"], "config/device_registry/list")
            checks.append(len(rules))
        v = gateway.zone_programs(gateway.Link(w), MARKER, source=w.fixture.source, observe=observe)
        self.assertEqual(w.registry_waves, 2)
        self.assertEqual(checks, [145])
        self.assertEqual([r["type"] for r in w.requests if r["type"] != "automation/config"],
                         [kind for _, kind in gateway.ha.READS] * 2)
        self.assertEqual([r["entity_id"] for r in v["automation_hints"]], [RULE])
        self.assertEqual(v["helper_hints"], expected(LUX))

    def test_bad_registry_reply_aborts_before_state_or_rule_read(self):
        for change, reason in ((dict(id=999), "ha_unavailable"), (dict(id=True), "ha_unavailable"),
                               (dict(success=False), "read_unavailable")):
            with self.subTest(change=change):
                w = Wire(extra=0)
                original = w.recv
                def broken(timeout):
                    return json.dumps(json.loads(original(timeout)) | change)
                w.recv = broken
                with self.assertRaisesRegex(gateway.Problem, reason):
                    w.read()
                self.assertNotIn("get_states", [r["type"] for r in w.requests])
                self.assertFalse(w.configs() or w.fixture.calls)

    def test_second_registry_batch_must_succeed_before_releasing_a_hint(self):
        for duplicate in (False, True):
            with self.subTest(duplicate=duplicate):
                w = Wire(extra=0)
                original = w.recv
                def broken(timeout):
                    msg = w.pending[-1]
                    reply = json.loads(original(timeout))
                    if w.fixture.calls and msg["type"] == "config/area_registry/list":
                        if duplicate:
                            # Responses arrive in reverse order. The device ID was consumed.
                            reply["id"] += 1
                        else:
                            reply["success"] = False
                    return json.dumps(reply)
                w.recv = broken
                reason = "ha_unavailable" if duplicate else "read_unavailable"
                with self.assertRaisesRegex(gateway.Problem, reason):
                    w.read()
                self.assertEqual([uid for uid, _ in w.fixture.calls], ["rule-1"])
                self.assertEqual(sum(m["type"] == "get_states" for m in w.requests), 1)

    def test_late_workshop_hint_and_helpers_survive_latency(self):
        w = Wire()
        v = w.read()
        self.assertEqual([r["entity_id"] for r in v["automation_hints"]], [RULE])
        self.assertEqual(v["helper_hints"], expected(LUX))
        self.assertFalse(v["hints_incomplete"])
        self.assertNotIn(RULE, v["programs"])
        self.assertEqual(len(v["programs"]), 145)
        self.assertEqual(w.configs(), sorted(w.uid) + [RULE])
        self.assertEqual(len(w.fixture.calls), 1)
        self.assertLess(w.clock, 7)
        self.assertTrue(1 < w.peak <= 8)
        self.assertFalse(w.pending)

    def test_exhausted_deadline_and_count_are_not_empty_evidence(self):
        for w in (Wire(extra=0, latency=6.96), Wire(extra=260, latency=0), Wire(latency=7)):
            v = w.read()
            self.assertTrue(v["hints_incomplete"])
            self.assertEqual(v["automation_hints"], [])
            self.assertFalse(w.fixture.calls)
            self.assertFalse(w.pending)
            self.assertLessEqual(len(w.configs()), 256)
            if w.latency == 7:
                self.assertLessEqual(len(w.configs()), 8)

    def test_single_failed_read_keeps_confirmed_hints_without_retry(self):
        w = Wire(extra=3, failed="automation.a_001")
        v = w.read()
        self.assertTrue(v["hints_incomplete"])
        self.assertEqual([r["entity_id"] for r in v["automation_hints"]], [RULE])
        self.assertEqual(v["helper_hints"], expected(LUX))
        self.assertNotIn(w.failed, v["programs"])
        self.assertEqual(w.configs().count(w.failed), 1)

    def test_wrong_or_duplicate_response_id_aborts_without_source_lookup(self):
        for seq in (9999, len(gateway.ha.READS)+1, True):
            w = Wire(extra=2, wrong_id=seq)
            with self.assertRaisesRegex(gateway.Problem, "ha_unavailable"):
                w.read()
            self.assertFalse(w.fixture.calls)

    def test_timeout_and_truncated_traversal_do_not_create_a_gap_claim(self):
        for mode in ("timeout", "truncated", "invalid_blueprint"):
            w = Wire(extra=0)
            if mode == "timeout":
                def timeout(*args):
                    raise TimeoutError
                w.fixture.source = timeout
            elif mode == "invalid_blueprint":
                w.fixture.cfg["use_blueprint"] = None
            else:
                w.fixture.cfg["actions"].extend([{}] * 4096)
            v = w.read()
            self.assertTrue(v["hints_incomplete"])
            self.assertFalse(v["automation_hints"] or v["helper_hints"])


ANCHOR = "binary_sensor.anchor"


class AnchorRule(Fixture):
    def __init__(self, *, tagged=True, motion=True):
        super().__init__()
        self.snapshots = 0
        self.cfg = dict(id="rule-1", alias="private",
                        triggers=[{"trigger": "state", "entity_id": ANCHOR, "from": "off", "to": "on"}],
                        actions=[dict(action="light.turn_on", target=dict(entity_id=LIGHT))])
        if tagged:
            add(self.rows, "automation.assigned", 5, [TAG], id="assigned")
        if not motion:
            self.rows["entities"][1]["labels"] = []

    def ask(self, kind, **kw):
        if kind == "get_states":
            self.snapshots += 1
        answer = super().ask(kind, **kw)
        if kind == "automation/config" and kw["entity_id"] == "automation.assigned":
            answer["config"]["id"] = "assigned"
        return answer


class AnchorTagCoverage(unittest.TestCase):
    def test_direct_anchor_is_evidence_not_a_new_member(self):
        for entered in (True, False):
            f = AnchorRule()
            if not entered:
                f.cfg = dict(id="rule-1", trigger={"platform": "state", "entity_id": ANCHOR,
                                                  "from": "on", "to": "off", "for": {"minutes": 5}},
                             action=dict(service="light.turn_off", entity_id=LIGHT))
            view = gateway.zone_programs(f, MARKER, source=lambda *_: self.fail("unexpected source read"))
            self.assertEqual(view.get("hint_limits", {}).get("source_reads", 0), 0)
            self.assertFalse(view["hints_incomplete"])
            self.assertEqual(f.asked, ["automation.assigned", RULE])
            self.assertEqual(f.snapshots, 2)
            self.assertNotIn("anchor_review_available", view)
            self.assertEqual(view["automation_hints"], [dict(
                zone_id="ha-zone-"+f"{1:032x}", label_id=TAG, entity_id=RULE, kind="anchor_light",
                when="entered" if entered else "left", operation="light.turn_on" if entered else "light.turn_off",
                member_id="registry:"+f"{4:032x}", revision=gateway.digest(f.cfg), state="off",
                motion=[dict(entity_id=ANCHOR, member_id="registry:"+f"{1:032x}")],
                lights=[dict(entity_id=LIGHT, member_id="registry:"+f"{3:032x}")])])
            self.assertNotIn(RULE, view["programs"])
            self.assertNotIn(RULE, view["_program_keys"])
            self.assertNotIn("private", str(view))
            step = view["programs"]["automation.assigned"]["steps"][0]
            self.assertEqual((step["from"],step["to"]), ("off","on") if entered else ("on","off"))

    def test_no_ambiguous_direction_target_or_origin(self):
        for change in (lambda c: c["triggers"][0].pop("from"),
                       lambda c: c["triggers"][0].update(entity_id=MOTION),
                       lambda c: c["actions"][0].update(action="light.turn_off"),
                       lambda c: c["actions"][0]["target"].update(entity_id=[LIGHT,"light.other"]),
                       lambda c: c["actions"][0]["target"].update(area_id="room"),
                       lambda c: c["actions"][0].update(data={"brightness_pct": "{{ unknown }}"}),
                       lambda c: c["actions"].append(dict(action="light.turn_off", entity_id=LIGHT)),
                       lambda c: c.update(use_blueprint={"input": {}})):
            f = AnchorRule()
            change(f.cfg)
            self.assertEqual(f.read()["automation_hints"], [])
        f = AnchorRule()
        f.rows["states"][3]["attributes"]["id"] = f.cfg["id"] = "pilotsuite_v1_example"
        self.assertEqual(f.read()["automation_hints"], [])

    def test_stable_exclusive_membership_required(self):
        for change in (lambda r: r["entities"][0].update(id="a"*32),
                       lambda r: r["entities"][2].update(id="b"*32),
                       lambda r: r["entities"][3].update(id="c"*32),
                       lambda r: r["states"][0]["attributes"].update(restored=True),
                       lambda r: r["states"][2]["attributes"].update(assumed_state=True),
                       lambda r: r["entities"][3].update(labels=[TAG])):
            f = AnchorRule()
            f.after = change
            self.assertEqual(f.read()["automation_hints"], [])
        for target, labels in ((2, ["other"]), (2, [TAG, "other"]), (3, ["other"])):
            f = AnchorRule()
            f.rows["areas"][0]["labels"].append("other")
            add(f.rows, "binary_sensor.other", 6, [MARKER, "other"], device_class="occupancy")
            f.rows["entities"][target]["labels"] = labels
            self.assertEqual(f.read()["automation_hints"], [])

    def test_only_explicit_review_reads_missing_config_or_inventory(self):
        for motion in (True, False):
            f = AnchorRule(tagged=False, motion=motion)
            view = f.read()
            self.assertEqual(f.asked, [RULE] if motion else [])
            self.assertEqual(f.snapshots, 1)
            self.assertEqual(view["automation_hints"], [])
            self.assertFalse(view["hints_incomplete"])
            self.assertIs(view["anchor_review_available"], True)
            self.assertEqual(view["hint_limits"], dict(count=False, time=False, read=False,
                                                       config_reads=int(motion), source_reads=0))
            f.asked.clear()
            extended = gateway.zone_programs(f, MARKER, review=True)
            self.assertEqual(f.asked, [RULE])
            self.assertEqual(f.snapshots, 3)
            self.assertNotIn("anchor_review_available", extended)
            self.assertIs(extended["hint_limits"]["extended"], True)
            self.assertEqual([r["kind"] for r in extended["automation_hints"]], ["anchor_light"])

    def test_no_review_without_candidate_or_read_budget(self):
        f = AnchorRule(tagged=False, motion=False)
        f.rows["entities"][3]["disabled_by"] = "user"
        self.assertNotIn("anchor_review_available", f.read())
        f = AnchorRule(tagged=False, motion=False)
        f.rows["states"][3]["attributes"]["id"] = "pilotsuite_v1_owned"
        self.assertNotIn("anchor_review_available", f.read())
        f = AnchorRule(tagged=False)
        f.cfg["actions"][0]["action"] = "light.toggle"
        self.assertNotIn("anchor_review_available", f.read())
        f = AnchorRule(tagged=False, motion=False)
        for i in range(256):
            add(f.rows, f"automation.extra_{i}", i+10, [TAG], id=f"extra-{i}")
        with patch.object(gateway, "now", return_value=0):
            view = f.read()
        self.assertEqual(len(f.asked), 256)
        self.assertNotIn("anchor_review_available", view)

    def test_last_available_read_does_not_clear_a_pending_identity_check(self):
        f = AnchorRule(tagged=False)
        for i in range(255):
            add(f.rows, f"automation.zz_{i}", i+20, [], id=f"zz-{i}")
        with patch.object(gateway, "now", return_value=0):
            view = f.read()
        self.assertEqual(len(f.asked), 256)
        self.assertTrue(view["hints_incomplete"])
        self.assertTrue(view["hint_limits"]["count"])
        self.assertEqual(view["hint_diagnostics"]["skipped_budget"], 0)
        self.assertNotIn("anchor_review_available", view)

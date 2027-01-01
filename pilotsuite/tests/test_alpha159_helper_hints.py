"""Blueprint association hints, using only the existing fictional inventory."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import ha_gateway as gateway
from tests.test_alpha157_automation_hints import Fixture, LIGHT, MARKER, MOTION, RULE, TAG, add

ZONE = "ha-zone-" + f"{1:032x}"
TIMER, LIMIT, LUX = "timer.grace", "input_number.limit", "sensor.illuminance"
ROLES = {"nachlauf": TIMER, "lux_grenze_entitaet": LIMIT, "lux": LUX}


class Workshop(Fixture):
    def __init__(self, tagged=False):
        super().__init__()
        self.rows["entities"][-1].update(platform="automation", unique_id="rule-1",
                                         labels=[TAG] if tagged else [])
        add(self.rows, TIMER, 5, [], state="idle")
        add(self.rows, LIMIT, 6, [], state="35", unit_of_measurement="lx")
        add(self.rows, LUX, 7, [], state="0", device_class="illuminance", unit_of_measurement="lx")
        for r, platform in zip(self.rows["entities"][-3:], ("timer", "input_number", "fixture")):
            r.update(platform=platform, unique_id="private-"+r["entity_id"])
        self.registry = {r["entity_id"]: r for r in self.rows["entities"]}
        self.states = {s["entity_id"]: s for s in self.rows["states"]}
        self.inputs.update(ROLES)
        self.saved, self.calls = self.cfg, []
        self.cfg = dict(id="rule-1", triggers=[dict(trigger="state", entity_id=MOTION)],
                        conditions=[dict(condition="numeric_state", entity_id=LUX, below=LIMIT)],
                        actions=[dict(action="light.turn_on", target=dict(entity_id=LIGHT)),
                                 dict(action="timer.start", target=dict(entity_id=TIMER))])

    def source(self, uid, timeout):
        self.calls.append((uid, timeout))
        return deepcopy(self.saved)

    def hints(self):
        return gateway.zone_programs(self, MARKER, source=self.source)


def expected(*exclude):
    return [dict(zone=ZONE, automation=RULE, role=role, entity_id=eid)
            for role, eid in ROLES.items() if eid not in exclude]


class HelperHints(unittest.TestCase):
    def test_expanded_and_saved_evidence_before_and_after_tagging(self):
        for tagged in (False, True):
            with self.subTest(tagged=tagged):
                f = Workshop(tagged)
                view = f.hints()
                self.assertEqual(view.get("helper_hints"), expected())
                self.assertEqual(f.asked, [RULE])
                self.assertEqual([uid for uid, _ in f.calls], ["rule-1"])
                self.assertTrue(0 < f.calls[0][1] <= 2)
                self.assertEqual([h["entity_id"] for h in view["automation_hints"]], [] if tagged else [RULE])
                self.assertEqual(RULE in view["programs"], tagged)
                self.assertEqual(RULE in view["_program_keys"], tagged)
                for key in ("entities", "states"):
                    self.assertFalse(set(ROLES.values()) & {row["entity_id"] for row in view[key]})
                self.assertNotIn("private-", str(view))
                self.assertNotIn("do not expose", str(view))

    def test_skip_stored_lookup_when_assigned_rule_cannot_match_its_zone(self):
        for labels, light_tags in [([TAG, "aux"], [TAG]), ([TAG], ["other"])]:
            with self.subTest(rule=labels, light=light_tags):
                f = Workshop(True)
                f.rows["areas"][0]["labels"].append("other")
                add(f.rows, "binary_sensor.anchor_b", 10, ["other", MARKER], device_class="occupancy")
                add(f.rows, "light.other", 11, [TAG])
                f.registry[RULE]["labels"] = labels
                f.registry[LIGHT]["labels"] = light_tags
                view = f.hints()
                self.assertIn(RULE, view["programs"])
                self.assertEqual(view["helper_hints"], [])
                self.assertEqual(f.calls, [])

    def test_unassigned_motion_needs_some_eligible_light_in_its_zone(self):
        f = Workshop()
        f.rows["areas"][0]["labels"].append("other")
        add(f.rows, "binary_sensor.anchor_b", 10, ["other", MARKER], device_class="occupancy")
        add(f.rows, "binary_sensor.motion_b", 11, ["other"], device_class="motion")
        f.registry[LIGHT]["labels"] = ["other"]
        view = f.hints()
        self.assertEqual(f.asked, [RULE])
        self.assertEqual(view["automation_hints"], [])
        self.assertEqual(f.calls, [])
        # A shared lamp can support a hint even if the expanded steps omit it.
        f.registry[LIGHT]["labels"].append(TAG)
        f.cfg["actions"].pop(0)
        self.assertEqual(f.hints()["automation_hints"][0]["entity_id"], RULE)
        self.assertEqual([uid for uid, _ in f.calls], ["rule-1"])

    def test_either_light_selector_and_inline_definition_still_need_expanded_refs(self):
        for key in ("gruppe", "lichter"):
            f = Workshop(True)
            del f.inputs[key]
            f.inputs["nachlauf"] = {"entity_id": [TIMER]}
            f.cfg.update(f.saved)
            self.assertEqual(f.read().get("helper_hints"), expected())
            f.cfg = f.saved
            self.assertEqual(f.read().get("helper_hints"), [])

    def test_no_source_no_inference_from_alias_or_stored_reference_alone(self):
        f = Workshop(True)
        self.assertEqual(f.read().get("helper_hints"), [])
        f.cfg["actions"][1] = {"alias": TIMER, "action":"light.turn_on", "target":{"entity_id":LIGHT}}
        f.cfg["conditions"][0]["below"] = "{{ states('input_number.limit') }}"
        del f.inputs["lux"]
        self.assertEqual(f.hints().get("helper_hints"), [])
        f = Workshop(True)
        f.cfg["actions"] = []
        f.cfg["conditions"] = []
        self.assertEqual(f.hints().get("helper_hints"), [])
        self.assertEqual(f.calls, [])

    def test_explicit_single_selector_only(self):
        for bad in ([TIMER, "timer.other"], {"entity_id":TIMER, "area_id":"room"}, "{{ timer }}", LUX):
            f = Workshop()
            f.inputs["nachlauf"] = bad
            self.assertEqual(f.hints().get("helper_hints"), expected(TIMER))

    def test_wrong_rule_zone_or_missing_motion_and_light_match_suppresses_hints(self):
        for change in (lambda f: f.saved.update(id="another"),
                       lambda f: f.inputs.update(zonenaufruf="other"),
                       lambda f: f.inputs.update(bewegung="binary_sensor.foreign"),
                       lambda f: f.inputs.update(gruppe="light.foreign"),
                       lambda f: f.cfg["triggers"].clear(),
                       lambda f: f.cfg["actions"].pop(0),
                       lambda f: f.registry[RULE].update(labels=["other"]),
                       lambda f: f.registry[RULE].update(labels=[TAG, "other"])):
            f = Workshop(True)
            change(f)
            self.assertEqual(f.hints().get("helper_hints"), [])

    def test_no_tagged_hidden_disabled_ambiguous_or_mistyped_helper(self):
        for eid, change in ((TIMER, dict(labels=[TAG])), (LIMIT, dict(labels=["other"])),
                            (TIMER, dict(hidden_by="user")), (LIMIT, dict(disabled_by="user")),
                            (TIMER, dict(platform="fixture")), (LUX, dict(id="bad")),
                            (LUX, dict(unique_id="")), (LIMIT, dict(labels=None))):
            with self.subTest(eid=eid, change=change):
                f = Workshop(True)
                f.registry[eid].update(change)
                self.assertEqual(f.hints().get("helper_hints"), expected(eid))
        f = Workshop(True)
        extra = dict(f.registry[LUX], id="a"*32, entity_id="sensor.duplicate", hidden_by="user")
        f.rows["entities"].append(extra)
        self.assertEqual(f.hints().get("helper_hints"), expected(LUX))

    def test_device_label_or_foreign_area_does_not_pass_for_untagged(self):
        f = Workshop()
        f.rows["devices"].append(dict(id="d"*32, labels=[TAG]))
        f.registry[LUX].update(device_id="d"*32)
        f.rows["areas"].append(dict(area_id="far", labels=["other"]))
        f.registry[TIMER].update(area_id="far")
        self.assertEqual(f.hints().get("helper_hints"), expected(LUX, TIMER))

    def test_only_appropriate_class_unit_and_reliable_reports(self):
        for eid, change in ((LUX, dict(device_class="temperature")), (LUX, dict(unit_of_measurement="W")),
                            (LIMIT, dict(unit_of_measurement="%")), (TIMER, dict(unit_of_measurement="lx")),
                            (TIMER, dict(restored=True)), (LIMIT, dict(assumed_state=None))):
            with self.subTest(eid=eid, change=change):
                f = Workshop()
                f.states[eid]["attributes"].update(change)
                self.assertEqual(f.hints().get("helper_hints"), expected(eid))
        f = Workshop(True)
        for eid in (LUX, LIMIT, TIMER):
            f.states[eid]["state"] = "unavailable"
        self.assertEqual(f.hints().get("helper_hints"), [])

    def test_same_identity_and_zone_must_survive_second_inventory(self):
        for eid, change in ((LUX, dict(id="c"*32)), (LUX, dict(unique_id="new")),
                            (LIMIT, dict(modified_at=2)), (TIMER, dict(labels=[TAG]))):
            f = Workshop()
            f.after = lambda _: f.registry[eid].update(change)
            self.assertEqual(f.hints().get("helper_hints"), expected(eid))
        for eid in (RULE, MOTION, LIGHT):
            f = Workshop(True)
            f.after = lambda _: f.registry[eid].update(id="a"*32)
            self.assertEqual(f.hints().get("helper_hints"), [])
        f = Workshop()
        f.after = lambda _: f.states[LUX].update(state="22")
        self.assertEqual(f.hints().get("helper_hints"), expected())

    def test_missing_source_and_existing_deadline_are_neutral(self):
        f = Workshop(True)
        with patch.object(f, "source", side_effect=TimeoutError):
            self.assertEqual(f.hints().get("helper_hints"), [])
        with patch.object(gateway, "now", side_effect=[0, 0, 7]):
            self.assertEqual(f.hints().get("helper_hints"), [])
        self.assertEqual(f.calls, [])

    def test_same_read_budget_prioritizes_untagged_blueprint_source(self):
        f = Workshop(True)
        add(f.rows, "automation.zz_free", 8, [], id="free")
        for i in range(253):
            add(f.rows, f"automation.extra_{i}", i+9, [], id=f"extra-{i}")
        original = f.ask

        def ask(kind, **kw):
            result = original(kind, **kw)
            if kw.get("entity_id") == "automation.zz_free":
                result["config"]["id"] = "free"
            return result
        with patch.object(f, "ask", ask), patch.object(gateway, "now", return_value=0):
            view = f.hints()
        self.assertEqual(f.asked[0], RULE)
        self.assertEqual(len(f.asked), 255)
        self.assertEqual(f.calls, [("free", 2)])
        self.assertEqual(view.get("helper_hints"), [])

    def test_explicit_member_with_two_labels_remains_a_local_blueprint_input(self):
        f = Workshop(True)
        f.registry[LUX]["labels"] = [TAG, "other"]
        f.registry[LUX]["device_id"] = "d"*32
        f.rows["devices"].append(dict(id="d"*32, labels=["other"]))
        f.registry[LIMIT]["labels"] = ["other"]
        view = f.hints()
        self.assertEqual(view["programs"][RULE]["blueprint_inputs"], sorted([MOTION, LIGHT, LUX]))
        self.assertEqual(view["helper_hints"], expected(LIMIT, LUX))
        for bad in ([TAG, TAG], [TAG, None], [TAG, MARKER], ["other"]):
            f.registry[LUX]["labels"] = bad
            self.assertNotIn(LUX, f.hints()["programs"][RULE]["blueprint_inputs"])

    def test_confirmed_tagged_variables_retain_local_inputs_without_synthetic_steps(self):
        f = Workshop(True)
        for eid in ROLES.values():
            f.registry[eid]["labels"] = [TAG]
        f.cfg = dict(id="rule-1", variables=dict(movement=MOTION, light=LIGHT, **ROLES))
        view = f.hints()
        self.assertEqual(view["automation_hints"], [])
        self.assertEqual(view["helper_hints"], [])
        self.assertEqual(len(f.calls), 1)
        program = view["programs"][RULE]
        self.assertEqual(program["blueprint_inputs"], sorted([MOTION, LIGHT, TIMER, LIMIT, LUX]))
        self.assertEqual(program, dict(gateway.configured_flow(f.cfg, set(f.registry)), managed=False,
            blueprint_inputs=sorted([MOTION, LIGHT, TIMER, LIMIT, LUX]),
            blueprint_roles=[dict(role=role, entity_id=eid) for role,eid in ROLES.items()]))
        self.assertTrue(program["partial"])
        self.assertEqual(program["steps"], [])
        self.assertEqual(program["edges"], [])

    def test_local_references_and_remaining_proposals_stay_separate(self):
        f = Workshop(True)
        f.registry[LIMIT]["labels"] = [TAG]
        f.registry[LUX]["labels"] = ["other"]
        view = f.hints()
        self.assertEqual(view["programs"][RULE]["blueprint_inputs"], sorted([MOTION, LIGHT, LIMIT]))
        self.assertEqual(view["helper_hints"], expected(LIMIT, LUX))

    def test_registry_drift_or_missing_expanded_link_does_not_add_a_local_reference(self):
        f = Workshop(True)
        for eid in ROLES.values():
            f.registry[eid]["labels"] = [TAG]
        f.after = lambda _: f.registry[LIMIT].update(unique_id="new")
        f.cfg["actions"][1] = {"action":"notify.synthetic", "data":{"message":TIMER}}
        view = f.hints()
        self.assertEqual(view["programs"][RULE]["blueprint_inputs"], sorted([MOTION, LIGHT, LUX]))
        self.assertEqual(view["helper_hints"], [])

    def test_no_promotion_on_tag_change_between_reads(self):
        f = Workshop(True)
        f.after = lambda _: f.registry[LIMIT].update(labels=[TAG])
        view = f.hints()
        self.assertEqual(view["programs"][RULE]["blueprint_inputs"], sorted([MOTION, LIGHT]))
        self.assertEqual(view["helper_hints"], expected(LIMIT))

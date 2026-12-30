"""Synthetic reads only. An existing rule hint never becomes a zone member."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import ha_gateway as gateway


TAG = "z1"
RULE = "automation.existing"
MOTION = "binary_sensor.motion"
LIGHT = "light.test"
MARKER = "habitus_zone"


def add(rows, eid, n, labels, state="off", **attributes):
    rows["entities"].append(dict(id=f"{n:032x}", entity_id=eid, labels=labels, area_id="room",
                                 hidden_by=None, disabled_by=None))
    rows["states"].append(dict(entity_id=eid, state=state, attributes=attributes))


class Fixture:
    def __init__(self):
        self.rows = dict(labels=[dict(label_id=t) for t in (MARKER, TAG, "other")],
                         devices=[], entities=[], states=[], areas=[dict(area_id="room", labels=[TAG])])
        add(self.rows, "binary_sensor.anchor", 1, [TAG, MARKER], device_class="occupancy")
        add(self.rows, MOTION, 2, [TAG], device_class="motion")
        add(self.rows, LIGHT, 3, [TAG])
        add(self.rows, RULE, 4, [], id="rule-1")
        self.inputs = dict(zonenaufruf=TAG, bewegung=[MOTION], lichter={"entity_id": [LIGHT]}, gruppe=LIGHT)
        self.cfg = dict(id="rule-1", alias="do not expose",
                        use_blueprint=dict(path="fictional/test.yaml", input=self.inputs))
        self.asked = []
        self.after = None

    def ask(self, kind, **kwargs):
        if kind == "automation/config":
            self.asked.append(kwargs["entity_id"])
            if self.after:
                self.after(self.rows)
            return {"config": deepcopy(self.cfg)}
        key = {request: key for key, request in gateway.ha.READS}[kind]
        return deepcopy(self.rows[key])

    def read(self):
        return gateway.zone_programs(self, MARKER)


class AutomationHints(unittest.TestCase):
    def test_exact_off_blueprint_is_a_hint_only(self):
        f = Fixture()
        view = f.read()
        self.assertEqual(f.asked, [RULE])
        self.assertEqual(view["automation_hints"], [dict(
            zone_id="ha-zone-"+f"{1:032x}", label_id=TAG, entity_id=RULE,
            member_id="registry:"+f"{4:032x}", revision=gateway.digest(f.cfg), state="off",
            motion=[dict(entity_id=MOTION, member_id="registry:"+f"{2:032x}")],
            lights=[dict(entity_id=LIGHT, member_id="registry:"+f"{3:032x}")])])
        self.assertNotIn(RULE, view["programs"])
        self.assertNotIn(RULE, view["_program_keys"])
        for key in ("entities", "states"):
            self.assertNotIn(RULE, [row["entity_id"] for row in view[key]])
        self.assertNotIn("do not expose", str(view))

    def test_literal_selectors_and_either_light_input(self):
        for key in ("lichter", "gruppe"):
            f = Fixture()
            f.rows["states"][-1]["state"] = "on"
            f.cfg["use_blueprint"]["input"] = {"zonenaufruf": TAG, "bewegung": {"entity_id": MOTION}, key: [LIGHT]}
            self.assertEqual(f.read()["automation_hints"][0]["state"], "on")

    def test_no_guess_from_names_templates_partial_or_foreign_targets(self):
        for change in (dict(zonenaufruf="other"), dict(zonenaufruf=[TAG]), dict(bewegung=[]),
                       dict(bewegung="binary_sensor.anchor"), dict(bewegung=LIGHT),
                       dict(lichter=[LIGHT, "light.outside"]), dict(gruppe="{{ light }}"),
                       dict(lichter={"entity_id": LIGHT, "area_id": "room"}), dict(lichter=[], gruppe=[])):
            with self.subTest(change=change):
                f = Fixture()
                f.inputs.update(change)
                self.assertEqual(f.read()["automation_hints"], [])

    def test_already_tagged_rule_keeps_existing_program_path(self):
        f = Fixture()
        f.rows["entities"][-1]["labels"] = [TAG]
        view = f.read()
        self.assertEqual(view["automation_hints"], [])
        self.assertIn(RULE, view["programs"])
        self.assertIn(RULE, view["_program_keys"])
        self.assertEqual(f.asked, [RULE])

    def test_tagged_blueprint_carries_literal_local_inputs_without_executed_steps(self):
        f = Fixture()
        f.rows["entities"][-1]["labels"] = [TAG]
        f.inputs.update(secret="do not expose", gruppe=[LIGHT, "light.other"], lux="{{ template }}")
        data = f.read()["programs"][RULE]
        self.assertEqual(data["blueprint_inputs"], sorted([LIGHT, MOTION]))
        self.assertTrue(data["partial"])
        self.assertEqual((data["steps"], data["edges"]), ([], []))
        self.assertNotIn("do not expose", str(data))
        f.inputs["bewegung"] = {"area_id": "room"}
        self.assertEqual(f.read()["programs"][RULE]["blueprint_inputs"], [LIGHT])

    def test_expanded_motion_gets_one_saved_blueprint_source_read(self):
        f = Fixture()
        stored = deepcopy(f.cfg)
        f.cfg = dict(id="rule-1", triggers=[dict(trigger="state", entity_id=[MOTION])])
        calls = []
        def read(uid, timeout):
            self.assertTrue(0 < timeout <= 2)
            calls.append(uid)
            return deepcopy(stored)
        view = gateway.zone_programs(f, MARKER, source=read)
        self.assertEqual(calls, ["rule-1"])
        self.assertEqual([x["entity_id"] for x in view["automation_hints"]], [RULE])
        self.assertNotIn("do not expose", str(view))
        self.assertNotIn(RULE, view["programs"])
        self.assertNotIn(RULE, view["_program_keys"])

    def test_saved_source_never_substitutes_for_the_loaded_rule(self):
        for changed in ("id", "motion", "light", "state", "unavailable", "tagged"):
            with self.subTest(changed=changed):
                f = Fixture()
                stored = deepcopy(f.cfg)
                f.cfg = dict(id="rule-1", triggers=[dict(trigger="state", entity_id=MOTION)])
                if changed == "tagged":
                    f.rows["entities"][-1]["labels"] = [TAG]
                def read(uid, timeout):
                    if changed == "id":
                        stored["id"] = "rule-2"
                    if changed == "motion":
                        add(f.rows, "binary_sensor.second", 9, [TAG], device_class="motion")
                        stored["use_blueprint"]["input"]["bewegung"] = "binary_sensor.second"
                    if changed == "light":
                        stored["use_blueprint"]["input"]["gruppe"] = "light.foreign"
                    if changed == "state":
                        f.rows["entities"][1]["id"] = "e"*32
                    if changed == "unavailable":
                        raise TimeoutError
                    if changed == "tagged":
                        self.fail("no source read for tagged rules")
                    return stored
                self.assertEqual(gateway.zone_programs(f, MARKER, source=read)["automation_hints"], [])

    def test_no_saved_reads_for_nonliteral_motion_or_unsafe_key(self):
        for reference, key in [(LIGHT, "rule-1"), ("{{ dynamic }}", "rule-1"), (MOTION, "rule/a")]:
            f = Fixture()
            f.rows["states"][-1]["attributes"]["id"] = key
            f.cfg = dict(id=key, description=MOTION, triggers=[dict(entity_id=reference)])
            def read(*args):
                self.fail("unexpected read")
            self.assertEqual(gateway.zone_programs(f, MARKER, source=read)["automation_hints"], [])

    def test_expanded_source_read_cannot_use_managed_writes(self):
        import ha_rules
        with patch.object(ha_rules, "HTTPConnection") as constructor:
            with self.assertRaises(gateway.Problem):
                ha_rules.config_request("test", "rule-1", {"id": "rule-1"})
            with self.assertRaises(gateway.Problem):
                ha_rules.blueprint_source("test", "rule/a", 1)
            constructor.assert_not_called()

    def test_no_eligible_target_or_ambiguous_rule_no_read(self):
        for change in (lambda r: r["entities"][1].update(labels=[]),
                       lambda r: r["entities"][2].update(disabled_by="user"),
                       lambda r: r["entities"][-1].update(hidden_by="user"),
                       lambda r: r["entities"][-1].update(id="invalid"),
                       lambda r: r["states"][-1]["attributes"].update(restored=True),
                       lambda r: add(r, "automation.second", 5, [], id="rule-1")):
            f = Fixture()
            change(f.rows)
            self.assertEqual(f.read()["automation_hints"], [])
            self.assertEqual(f.asked, [])

    def test_recheck_both_rule_and_evidence_after_config(self):
        for change in (lambda r: r["entities"][-1].update(labels=[TAG]),
                       lambda r: r["entities"][-1].update(id="f"*32),
                       lambda r: r["states"][-1]["attributes"].update(id="new"),
                       lambda r: r["entities"][1].update(id="e"*32),
                       lambda r: r["entities"][2].update(labels=["other"]),
                       lambda r: r["entities"][0].update(id="d"*32)):
            f = Fixture()
            f.after = change
            self.assertEqual(f.read()["automation_hints"], [])
            self.assertEqual(f.asked, [RULE])
        f = Fixture()
        f.cfg["id"] = "another"
        self.assertEqual(f.read()["automation_hints"], [])

    def test_single_budget_tagged_program_first(self):
        f = Fixture()
        add(f.rows, "automation.zz_tagged", 5, [TAG], id="tagged")
        for i in range(260):
            add(f.rows, f"automation.extra_{i}", i+6, [], id=f"extra-{i}")
        with patch.object(gateway, "now", return_value=0):
            f.read()
        self.assertEqual(f.asked[0], "automation.zz_tagged")
        self.assertEqual(len(f.asked), 256)
        f.asked.clear()
        with patch.object(gateway, "now", side_effect=[0, 0, 7]):
            f.read()
        self.assertEqual(f.asked, ["automation.zz_tagged"])

    def test_conflicting_registered_uid_and_uncertain_motion_do_not_qualify(self):
        for change in (lambda r: r["entities"][-1].update(unique_id="other-config"),
                       lambda r: r["states"][1]["attributes"].update(restored=True),
                       lambda r: r["states"][1]["attributes"].update(assumed_state=None)):
            with self.subTest(change=change):
                f = Fixture()
                change(f.rows)
                self.assertEqual(f.read()["automation_hints"], [])
                self.assertEqual(f.asked, [])

    def test_a_secondary_zone_with_registry_class_never_duplicates_a_tagged_read(self):
        f = Fixture()
        f.rows["areas"][0]["labels"].append("other")
        add(f.rows, "binary_sensor.other", 5, [MARKER, "other"])
        f.rows["entities"][-1].update(device_class="occupancy")
        f.rows["entities"][3]["labels"] = ["other"]
        view = f.read()
        self.assertEqual(f.asked, [RULE])
        self.assertIn(RULE, view["programs"])
        self.assertEqual(view["automation_hints"], [])

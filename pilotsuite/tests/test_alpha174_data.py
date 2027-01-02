"""Synthetic configured paths through the installed App. No household effects."""
import unittest
from unittest.mock import patch

import ha_gateway as gateway
from tests.new_domain import test_app_access as stock


class ConfiguredBranches(unittest.TestCase):
    def setUp(self):
        self.local = {"timer.wait", "binary_sensor.motion", "switch.allow", "media_player.one", "script.music"}
        self.event = {"trigger": "event", "event_type": "timer.finished",
                      "event_data": {"entity_id": "timer.wait"}, "id": "private-event"}

    def test_script_input_is_not_a_command_target(self):
        for action in ("action", "service"):
            for value in ("light.desk", ["light.desk", "script.other"], "{{ private }}"):
                flow = gateway.configured_flow({"actions": [{action: "script.music",
                    "data": {"entity_id": value}}]}, self.local | {"light.desk", "script.other"})
                self.assertEqual(flow["steps"][0]["entity"], "script.music")
                self.assertEqual(flow["steps"][0]["references"], ["script.music"])
                self.assertTrue(flow["partial"])
                self.assertNotIn("private", str(flow))
        async_call = gateway.configured_flow({"actions": [{"action": "script.turn_on",
            "target": {"entity_id": "script.music"}, "data": {"variables": {"entity_id": "light.desk"}}}]},
            self.local | {"light.desk"})
        self.assertEqual(async_call["steps"][0]["references"], ["script.music"])

    def test_omitted_trigger_preserves_original_ha_position_and_multiple_bindings(self):
        sensor = dict(trigger="state", entity_id="binary_sensor.motion")
        flow = gateway.configured_flow({"triggers": [dict(sensor, enabled=False, id="private"),
            sensor, dict(sensor, id="shared"), dict(sensor, id="shared")],
            "conditions": [dict(condition="trigger", id="1"), dict(condition="trigger", id="shared"),
                           dict(condition="trigger", id="private")]}, self.local)
        self.assertTrue(flow["partial"])
        self.assertEqual([s.get("trigger_position") for s in flow["steps"][:3]], [2,3,4])
        self.assertEqual([s["trigger_nodes"] for s in flow["steps"][3:]], [[0],[1,2],[]])
        self.assertNotIn("private", str(flow))
        self.assertNotIn("shared", str(flow))

    def test_scoped_timer_via_legacy_event_or_native_trigger(self):
        for trigger in (self.event, {"trigger": "timer.finished", "target": {"entity_id": "timer.wait"}}):
            with self.subTest(trigger=trigger):
                flow = gateway.configured_flow({"trigger": trigger}, self.local)
                self.assertEqual(flow["steps"], [{"kind": "trigger", "label": "timer.finished",
                                                  "entity": "timer.wait", "references": ["timer.wait"]}])
                self.assertNotIn("private", str(flow))

    def test_no_context_from_ambiguous_foreign_or_dynamic_timer_events(self):
        for trigger in (dict(self.event, entity_id="switch.allow"),
                        dict(self.event, event_data={"entity_id": "timer.other"}),
                        dict(self.event, event_data={"entity_id": "{{ unknown }}"}),
                        dict(self.event, event_data={"entity_id": "switch.allow"}),
                        dict(self.event, event_data={"entity_id": "timer.wait", "other": "private"})):
            with self.subTest(trigger=trigger):
                flow = gateway.configured_flow({"trigger": trigger}, self.local)
                self.assertTrue(flow["partial"])
                self.assertEqual(flow["steps"][0]["references"], [])
                self.assertNotIn("private", str(flow))

    def test_implicit_and_shared_trigger_ids_filter_only_by_original_step_position(self):
        flow = gateway.configured_flow({
            "triggers": [dict(trigger="state", entity_id="binary_sensor.motion"), self.event,
                         dict(trigger="state", entity_id="switch.allow", id="private-event")],
            "conditions": [dict(condition="trigger", id="private-event"),
                           dict(condition="trigger", id=["0", "private-event"])]}, self.local)
        self.assertEqual([s.get("trigger_nodes") for s in flow["steps"]], [None, None, None, [1, 2], [0, 1, 2]])
        self.assertNotIn("private", str(flow))

    def test_snapshot_preserves_exact_trigger_conditions_and_never_promotes_a_checked_player_to_target(self):
        client = stock.Client()
        config = {"id": "synthetic-rule", "triggers": [
            dict(trigger="state", entity_id="binary_sensor.motion", id="private-motion"), self.event],
            "actions": [{"choose": [
                {"conditions": [dict(condition="trigger", id=["private-motion"]),
                                dict(condition="state", entity_id="media_player.one", state="idle")],
                 "sequence": [dict(action="script.music")]},
                {"conditions": dict(condition="trigger", id="private-event"),
                 "sequence": [dict(action="switch.turn_off", entity_id="switch.allow")]}]}]}
        client.rules["automation.test"] = config
        for n, eid in enumerate(sorted(self.local | {"automation.test"}), 100):
            client.home["entities"].append(dict(id=str(n).zfill(32), labels=["Flur"], entity_id=eid,
                                                disabled_by=None, hidden_by=None))
            client.home["states"].append(dict(entity_id=eid, state="on",
                attributes={"id": config["id"]} if eid == "automation.test" else {}))
        with patch.object(gateway, "connect", return_value=client), gateway.channel("synthetic") as link:
            rule = gateway.zone_programs(link, "habitus_zone")["programs"]["automation.test"]
        steps = rule["steps"]
        self.assertEqual(steps[1]["references"], ["timer.wait"])
        self.assertEqual([steps[i]["trigger_nodes"] for i in [3, 6]], [[0], [1]])
        self.assertEqual(steps[4]["references"], ["media_player.one"])
        self.assertEqual(steps[5]["references"], ["script.music"])
        self.assertNotIn("private", str(rule))
        self.assertTrue(rule["partial"])
        self.assertEqual(client.writes, [])

    def test_scoped_if_selector_keeps_sibling_edges_and_local_light_target(self):
        flow = gateway.configured_flow({
            "triggers": [dict(trigger="state", entity_id="binary_sensor.motion"), self.event],
            "action": {"if": dict(condition="trigger", id="private-event"),
                       "then": {"action": "light.turn_off", "target": {"entity_id": "light.desk"}},
                       "else": {"action": "light.turn_on", "target": {"entity_id": "light.desk"}}}
        }, self.local | {"light.desk"})
        self.assertEqual(flow["steps"][2]["if_tests"], [3])
        self.assertEqual(flow["steps"][3]["trigger_nodes"], [1])
        self.assertEqual(flow["steps"][4]["references"], ["light.desk"])
        self.assertEqual(flow["edges"], [[0, 2], [1, 2], [2, 3], [2, 4], [2, 5]])
        self.assertNotIn("private", str(flow))

    def test_sun_and_time_boundaries_preserve_the_same_condition_chain_without_computing_local_time(self):
        bounds = dict(after="sunset", before="sunrise", after_offset="-00:30:00", before_offset=1800)
        flow = gateway.configured_flow({
            "trigger": dict(trigger="state", entity_id="binary_sensor.motion"),
            "action": {"if": [dict(condition="sun", alias="private", **bounds),
                               dict(condition="time", before="22:00:00")],
                       "then": {"action":"light.turn_on", "entity_id":"light.desk"}}},
            self.local | {"light.desk"})
        self.assertEqual(flow["steps"][1]["if_tests"], [2,3])
        self.assertEqual(flow["steps"][2], dict(kind="condition", label="sun", references=[], entity=None,
            branch=["Wenn"], after="sunset", before="sunrise", after_offset="-00:30:00", before_offset="00:30:00"))
        self.assertEqual(flow["steps"][3]["before"], "22:00:00")
        self.assertNotIn("private", str(flow))
        for key in ("sun.is_up", "sun.is_set"):
            result = gateway.configured_flow({"condition":{"condition":key}}, set())
            self.assertFalse(result["partial"])
            self.assertEqual(result["steps"], [dict(kind="condition",label=key,references=[],entity=None)])

    def test_malformed_solar_period_is_partial_not_a_single_sided_window(self):
        for bad in [{"before":"input_datetime.private"}, {"after_offset":"{{ private }}"},
                    {"after_offset":"23:60:00"}, {"after_offset":True}, {"before_offset":60},
                    {"after_offset":86400}, {"target":{"entity_id":"binary_sensor.motion"}},
                    {"condition":"sun.is_up"}, {"condition":"sun.is_set"}]:
            with self.subTest(bad=bad):
                result=gateway.configured_flow({"condition":{"condition":"sun","after":"sunrise",**bad}}, self.local)
                self.assertTrue(result["partial"])
                self.assertEqual(result["steps"], [dict(kind="condition",label="sun",references=[],entity=None)])

    def test_literal_state_transition_is_display_metadata_without_new_rule_eligibility(self):
        local = self.local | {"input_boolean.master", "binary_sensor.other", "light.second"}
        trigger = lambda **value: dict(trigger="state", entity_id="binary_sensor.motion", **value)
        triggers = [trigger(**{"from":"off", "to":"on"}), trigger(to="on"),
                    dict(trigger="state", entity_id=["binary_sensor.motion", "binary_sensor.other"], to="off"),
                    dict(trigger="state", entity_id="input_boolean.master", **{"from":"on", "to":"off"})]
        flow = gateway.configured_flow(dict(id="old", triggers=triggers,
            actions=[dict(action="light.turn_off", entity_id="light.second")]), local)
        self.assertEqual([s["state_transition"] for s in flow["steps"][:4]], [
            {"from":"off", "to":"on"}, {"from":None, "to":"on"},
            {"from":None, "to":"off"}, {"from":"on", "to":"off"}])
        self.assertTrue(all("from" not in s and "to" not in s for s in flow["steps"][:4]))
        self.assertIsNone(gateway._direct_light_change(dict(id="old", triggers=triggers, actions=[]), flow["steps"]))
        for bad in [trigger(to="on", attribute="private"), trigger(to="private"), trigger(to=["on"]),
                    trigger(**{"from":"on", "to":"on"}), trigger(to="on", not_from="off"),
                    dict(trigger="state", entity_id=["binary_sensor.motion", "binary_sensor.foreign"], to="on"),
                    dict(trigger="state", entity_id="sensor.other", to="on"),
                    dict(trigger="state", entity_id="binary_sensor.motion", target={"entity_id":"binary_sensor.other"}, to="on")]:
            with self.subTest(bad=bad):
                result = gateway.configured_flow(dict(id="old", triggers=[bad]), local)
                self.assertNotIn("state_transition", result["steps"][0])

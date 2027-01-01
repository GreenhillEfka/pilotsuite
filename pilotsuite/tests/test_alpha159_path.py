"""Literal HA configuration only, no execution, time evaluation or service lookups."""
from copy import deepcopy
import unittest
from unittest.mock import patch

from ha_gateway import configured_flow, digest


class StandardPath(unittest.TestCase):
    def setUp(self):
        self.local = {"binary_sensor.entry", "sensor.lux", "light.entry", "script.music", "media_player.room"}
        self.time = {"condition": "time", "after": "22:00:00", "before": "06:00:00"}
        self.light = {"action": "light.turn_on", "target": {"entity_id": "light.entry"}}
        self.music = {"action": "script.turn_on", "target": {"entity_id": "script.music"}}
        self.fork = {"parallel": [{"sequence": [self.light]}, {"sequence": [self.music]}]}
        self.cfg = {"triggers": [{"trigger": "state", "entity_id": "binary_sensor.entry",
                                  "from": "off", "to": "on"}],
                    "conditions": [{"condition": "numeric_state", "entity_id": "sensor.lux", "below": 45},
                                   self.time],
                    "actions": [self.fork]}

    def test_exact_managed_window_and_independent_targets(self):
        original = deepcopy(self.cfg)
        result = configured_flow(self.cfg, self.local, managed=True)
        self.assertEqual(self.cfg, original)
        self.assertEqual(result, {"revision": digest(original), "partial": False,
            "steps": [
                {"kind": "trigger", "label": "state", "entity": "binary_sensor.entry",
                 "references": ["binary_sensor.entry"], "from": "off", "to": "on", "minutes": 0},
                {"kind": "condition", "label": "numeric_state", "entity": "sensor.lux",
                 "references": ["sensor.lux"], "below": 45},
                {"kind": "condition", "label": "time", "entity": None, "references": [],
                 "after": "22:00:00", "before": "06:00:00"},
                {"kind": "action", "label": "parallel", "entity": None, "references": []},
                {"kind": "action", "label": "light.turn_on", "entity": "light.entry",
                 "references": ["light.entry"], "branch": ["Parallel 1"]},
                {"kind": "action", "label": "script.turn_on", "entity": "script.music",
                 "references": ["script.music"], "branch": ["Parallel 2"]},
            ], "edges": [[0, 1], [1, 2], [2, 3], [3, 4], [3, 5]]})

    def test_native_time_no_default_boundary_or_partial_dynamic_window(self):
        for literal in ({"after": "23:59"}, {"before": "00:00:00"}, {"after": "06:01:02", "before": "18:00"}):
            result = configured_flow({"condition": dict(condition="time", alias="Private", **literal)}, set())
            self.assertFalse(result["partial"])
            self.assertEqual(result["steps"], [dict(kind="condition", label="time", entity=None,
                                                    references=[], **literal)])
        for bad in ({"before": "24:00"}, {"after": "07:70"}, {"after": "09:43:60"},
                    {"before": "input_datetime.private"}, {"after": "{{ private }}"}, {"before": None},
                    {"weekday": ["mon"]}):
            with self.subTest(bad=bad):
                result = configured_flow({"condition": dict(self.time, **bad)}, self.local)
                self.assertTrue(result["partial"])
                self.assertEqual(result["steps"], [dict(kind="condition", label="time", entity=None, references=[])])

    def test_no_helper_leakage_to_script_or_fork(self):
        # The receipt-backed helper recognizer is owned by ha_rules. Stub only its validated output.
        links = {"duration": "input_number.duration", "brightness": "input_number.level",
                 "threshold": "input_number.limit"}
        with patch("ha_rules.helper_links", return_value=links):
            flow = configured_flow(self.cfg, self.local | set(links.values()), managed=True)
        self.assertEqual([s.get("helper") for s in flow["steps"]],
                         [links["duration"], links["threshold"], None, None, links["brightness"], None])
        self.assertEqual(flow["steps"][-1]["references"], ["script.music"])

    def test_parallel_shorthand_script_data_and_actual_literal_media_category(self):
        play = {"action": "media_player.play_media", "target": {"entity_id": "media_player.room"},
                "data": {"media_content_id": "https://soundcloud.com/private/example"}}
        for target in ("target", "data"):
            script = {"service": "script.turn_on", target: {"entity_id": "script.music"}, "alias": "Private"}
            cfg = {"action": [{"parallel": [script, {"sequence": [self.light, play]}]},
                              {"action": "light.turn_off", "target": {"entity_id": "light.entry"}}]}
            flow = configured_flow(cfg, self.local)
            self.assertEqual(flow["edges"], [[0, 1], [0, 2], [2, 3], [1, 4], [3, 4]])
            fork, music, light, player, end = flow["steps"]
            self.assertEqual(music["entity"], "script.music")
            self.assertNotIn("media_source", music)
            self.assertEqual(player["media_source"], "SoundCloud")
            self.assertEqual(light["branch"], player["branch"])
            self.assertNotEqual(light["branch"], music["branch"])
            self.assertNotIn("private", str(flow).lower())

    def test_foreign_or_ambiguous_script_is_not_a_local_target(self):
        for command in ({"target": {"entity_id": "script.foreign"}},
                        {"target": {"entity_id": "light.entry"}},
                        {"target": {"entity_id": ["script.music", "script.foreign"]}},
                        {"target": {"entity_id": "script.music"}, "data": {"entity_id": "script.foreign"}},
                        {"target": {"entity_id": "script.music", "area_id": "foreign"}},
                        {"target": {"entity_id": "{{ script.foreign }}"}}):
            action = {"action": "script.turn_on", **command}
            flow = configured_flow({"actions": [{"parallel": [self.light, action]}]}, self.local)
            self.assertTrue(flow["partial"])
            self.assertEqual(flow["steps"][-1]["label"], "script.turn_on")
            self.assertEqual(flow["steps"][-1]["references"], [])
            self.assertIsNone(flow["steps"][-1]["entity"])
            self.assertNotIn("foreign", str(flow))

    def test_unadmitted_direct_script_name_never_leaves_a_parallel_child(self):
        flow = configured_flow({"actions": [{"parallel": [self.light, {"action": "script.foreign"}]}]},
                               self.local)
        self.assertTrue(flow["partial"])
        self.assertGreaterEqual(len(flow["steps"]), 2)
        self.assertEqual(flow["steps"][1]["entity"], "light.entry")
        self.assertNotIn("foreign", str(flow))

    def test_missing_branch_never_crosses_to_sibling_or_later_action(self):
        for missing in (None, {}, {"enabled": False, "sequence": [self.music]}, {"sequence": []},
                        {"choose": [{"conditions": self.time, "sequence": self.music}]}):
            with self.subTest(branch=missing):
                cfg = {"actions": [{"parallel": [missing, self.light]}, self.music]}
                flow = configured_flow(cfg, self.local)
                self.assertTrue(flow["partial"])
                self.assertEqual(flow["steps"][-2].get("branch"), ["Parallel 2"])
                self.assertNotIn("branch", flow["steps"][-1])
                self.assertFalse(any(b == len(flow["steps"])-1 for _, b in flow["edges"]))

    def test_complete_parallel_joins_both_children_to_the_next_action(self):
        end = dict(self.light, action="light.turn_off")
        flow = configured_flow({"actions": [self.fork, end]}, self.local)
        self.assertFalse(flow["partial"])
        self.assertEqual([s["label"] for s in flow["steps"]],
                         ["parallel", "light.turn_on", "script.turn_on", "light.turn_off"])
        self.assertEqual(flow["edges"], [[0, 1], [0, 2], [1, 3], [2, 3]])

    def test_independent_alternative_does_not_hide_a_later_local_parallel_join(self):
        end = dict(self.light, action="light.turn_off")
        for earlier, edges in (
            ({"if": [self.time], "then": [self.music]}, [[0, 1], [0, 2]]),
            ({"choose": [{"conditions": [self.time], "sequence": [self.music]}]}, [[0, 1], [1, 2]]),
        ):
            with self.subTest(earlier=next(iter(earlier))):
                flow = configured_flow({"actions": [earlier, self.fork, end]}, self.local)
                self.assertTrue(flow["partial"])
                self.assertEqual([s["label"] for s in flow["steps"][3:]],
                                 ["parallel", "light.turn_on", "script.turn_on", "light.turn_off"])
                # No guessed exit from the earlier alternative into the independent fork.
                self.assertEqual(flow["edges"], edges + [[3, 4], [3, 5], [4, 6], [5, 6]])

    def test_unresolved_parallel_child_blocks_inner_and_outer_joins_even_after_if(self):
        end = dict(self.light, action="light.turn_off")
        unknown = dict(self.music, target={"entity_id": "script.foreign"})
        broken = {"parallel": [self.light, unknown]}
        nested = {"parallel": [{"sequence": [broken, self.music]}, self.light]}
        for earlier in ([], [{"if": [self.time], "then": [self.music]}]):
            for fork in (broken, nested):
                with self.subTest(prior_if=bool(earlier), nested=fork is nested):
                    flow = configured_flow({"actions": [*earlier, fork, end]}, self.local)
                    self.assertTrue(flow["partial"])
                    self.assertNotIn("script.foreign", str(flow))
                    first = 3 if earlier else 0
                    edges = [[0, 1], [0, 2]] if earlier else []
                    local = [[0, 1], [1, 2], [1, 3], [0, 5]] if fork is nested else [[0, 1], [0, 2]]
                    self.assertEqual(flow["edges"], edges + [[first+a, first+b] for a, b in local])
                    self.assertEqual(flow["steps"][-1]["label"], "light.turn_off")

    def test_parallel_in_variant_keeps_numbering_and_limits(self):
        cfg = {"action": {"choose": [{"sequence": self.fork}]}}
        flow = configured_flow(cfg, self.local)
        self.assertEqual(flow["steps"][-1]["branch"], ["Variante 1", "Parallel 2"])
        self.assertEqual(flow["edges"], [[0, 1], [1, 2], [1, 3]])
        truncated = configured_flow({"action": {"parallel": [self.music]*33}}, self.local)
        self.assertTrue(truncated["partial"])
        self.assertEqual(len(truncated["steps"]), 33)
        self.assertEqual(truncated["steps"][-1]["branch"], ["Parallel 32"])

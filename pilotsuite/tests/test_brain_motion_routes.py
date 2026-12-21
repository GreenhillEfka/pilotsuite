"""Synthetic motion sequence tests; no Home Assistant instance required."""
from pathlib import Path
from datetime import datetime, timezone
from types import SimpleNamespace
import runpy
import unittest

engine = runpy.run_path(str(Path(__file__).resolve().parents[2] /
    "custom_components/pilotsuite_single_action/brain_motion_routes.py"))
Motion, Place, motion_routes = (
    engine[key] for key in ("Motion", "Place", "motion_routes")
)


class RouteTests(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c = Place("A", "up"), Place("B", "hall"), Place("B", "bath")
        self.assigned = {"a": self.a, "b": self.b, "c": self.c}

    def starts(self, *rows):
        return [Motion(t, name, "off", "on") for t, name in rows]

    def test_bidirectional_and_dedup(self):
        rows = self.starts((1, "a"), (2, "b"), (3, "a"), (2, "b"), (2.5, "foreign"))
        result = motion_routes(reversed(rows), self.assigned, [(self.a, self.b)])
        self.assertEqual(result["zones"], [
            {"a": "A", "b": "B", "confirmed": True, "a_to_b": 1, "b_to_a": 1}
        ])
        self.assertEqual(len(result["sensor_sequences"]), 2)

    def test_confirmed_zero_separate_from_observed_unconfirmed(self):
        result = motion_routes(self.starts((1, "b"), (2, "c")), self.assigned, [(self.a, self.b)])
        known, candidate = result["places"]
        self.assertTrue(known["confirmed"])
        self.assertEqual(0, known["a_to_b"])
        self.assertFalse(candidate["confirmed"])
        self.assertEqual(1, candidate["b_to_a"])
        self.assertEqual(0, result["zones"][0]["a_to_b"])

    def test_no_bridge_across_ambiguity_gaps_or_unavailable(self):
        rows = self.starts((1, "a"), (4, "a"), (4, "c"), (5, "b"),
                           (7, "a"), (8, "b"), (90, "c"), (91, "c"))
        rows += [Motion(6, "c", "off", "unavailable")]
        result = motion_routes(rows, self.assigned, [])
        self.assertEqual(result["sensor_sequences"], [{"from": "a", "to": "b", "count": 1}])

    def test_same_zone_via_distinct_subrooms_not_in_zone_flows(self):
        result = motion_routes(self.starts((1, "c"), (2, "b")), self.assigned, [(self.b, self.c)])
        self.assertEqual(result["zones"], [])
        self.assertEqual(result["places"][0]["a_to_b"], 1)

    def test_native_recorder_adapter_gaps_and_baseline(self):
        def row(at,state,**attrs):
            return SimpleNamespace(last_changed=datetime.fromtimestamp(at,timezone.utc),
                                   state=state,attributes=attrs)
        history={
            "a":[row(5,"off"),row(11,"on"),row(13,"off"),row(17,"on"),
                 row(20,"off"),row(22,"on"),row(90,"off"),row(101,"on")],
            "b":[row(7,"off"),row(12,"on"),row(15,"unknown"),row(18,"off"),
                 row(21,"on",restored=True),row(25,"off"),row(29,"on")]
        }
        report=engine["recorded_motion_routes"](history,self.assigned,10,100)
        self.assertEqual(report["assigned_inputs"],3)
        self.assertEqual(report["recorded_inputs"],2)
        self.assertFalse(report["topology_configured"])
        self.assertEqual(report["sensor_sequences"],[{"from":"a","to":"b","count":1}])
        self.assertFalse(report["zones"][0]["confirmed"])
        self.assertEqual(report["zones"][0]["a_to_b"],1)

    def test_initial_on_snapshot_is_not_new_motion(self):
        def row(at,state):
            return SimpleNamespace(last_changed=datetime.fromtimestamp(at,timezone.utc),
                                   state=state,attributes={})
        report=engine["recorded_motion_routes"](
            {"a":[row(2,"on")],"b":[row(3,"off"),row(11,"on")]},self.assigned,10,30)
        self.assertEqual(report["sensor_sequences"],[])


if __name__ == "__main__":
    unittest.main()

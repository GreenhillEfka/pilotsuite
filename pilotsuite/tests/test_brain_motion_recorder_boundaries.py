"""Recorder State-shape fixtures for observed-motion reporting boundaries."""
from datetime import datetime, timezone
from pathlib import Path
import runpy
from types import SimpleNamespace
import unittest

routes = runpy.run_path(str(Path(__file__).resolve().parents[2] /
    "custom_components/pilotsuite_single_action/brain_motion_routes.py"))
Place, report = (routes[k] for k in ("Place", "recorded_motion_routes"))
ASSIGNED = {"a": Place("A", "up"), "b": Place("B", "hall"), "c": Place("C", "entry")}


def states(*rows):
    return [SimpleNamespace(last_changed=datetime.fromtimestamp(at,timezone.utc),
                           state=state,attributes={}) for at,state in rows]


class CoverageBoundaryTests(unittest.TestCase):
    def test_on_at_exact_window_start_is_baseline_only(self):
        result=report({"a": states((10,"on"),(12,"off"),(13,"on")),
                       "b": states((8,"off"),(11,"on"))},ASSIGNED,10,40)
        # The real B→A sequence survives, but A's snapshot cannot justify A→B.
        self.assertEqual(result["sensor_sequences"], [{"from":"b","to":"a","count":1}])
        self.assertEqual([(r["a_to_b"],r["b_to_a"]) for r in result["zones"]],[(0,1)])

    def test_no_pair_entirely_inside_unavailable_interval(self):
        result=report({
            "a":states((9,"off"),(13,"on"),(14,"off"),(23,"on")),
            "b":states((9,"off"),(15,"on"),(16,"off"),(25,"on")),
            "c":states((9,"off"),(12,"unavailable"),(20,"off")),
        },ASSIGNED,10,40)
        self.assertEqual(result["recorded_inputs"],3)
        self.assertEqual(result["sensor_sequences"], [{"from":"a","to":"b","count":1}])

    def test_zone_evidence_counts_known_rows_only_without_claiming_completeness(self):
        restored = states((11, "on"))[0]
        restored.attributes = {"restored": True}
        assignments = {**ASSIGNED, "a2": Place("A", "other"), "d": Place("D")}
        result = report({
            "a": [restored],
            "a2": states((12, "on"), (12, "off")),
            "b": states((7, "off")),
            "c": states((11, "unknown"), (25, "on")),
            "d": states((40, "off")),
            "foreign": states((12, "on")),
        }, assignments, 10, 40)
        self.assertEqual(result["zone_coverage"], [
            {"anchor": "A", "assigned": 2, "recorded": 2, "usable": 0},
            {"anchor": "B", "assigned": 1, "recorded": 1, "usable": 1},
            {"anchor": "C", "assigned": 1, "recorded": 1, "usable": 1},
            {"anchor": "D", "assigned": 1, "recorded": 0, "usable": 0},
        ])
        self.assertEqual((result["assigned_inputs"], result["recorded_inputs"]), (5, 4))
        self.assertEqual(result["sensor_sequences"], [])

    def test_configured_edges_keep_zero_counts_separate_from_endpoint_evidence(self):
        topology=SimpleNamespace(links=[(ASSIGNED["a"],ASSIGNED["b"]),(ASSIGNED["b"],ASSIGNED["c"])],
                                 status="configured",revision="fixture")
        result=report({"b":states((8,"off")),"c":states((8,"off"))},ASSIGNED,10,40,topology)
        self.assertEqual(result["zones"],[
            {"a":"A","b":"B","confirmed":True,"a_to_b":0,"b_to_a":0},
            {"a":"B","b":"C","confirmed":True,"a_to_b":0,"b_to_a":0},
        ])
        self.assertEqual([row["usable"] for row in result["zone_coverage"]],[0,1,1])

    def test_excluded_sensor_keeps_coverage_denominator_and_no_fake_paths(self):
        present={
            "a":states((8,"off"),(12,"on"),(14,"off"),(16,"on")),
            "b":states((8,"off"),(13,"on"),(15,"off"),(17,"on")),
        }
        absent=report(present,ASSIGNED,10,40)
        empty=report(dict(present,c=[]),ASSIGNED,10,40)
        self.assertEqual(absent,empty)
        self.assertEqual((absent["recorded_inputs"],absent["assigned_inputs"]),(2,3))
        self.assertEqual(absent["zones"],[
            {"a":"A","b":"B","confirmed":False,"a_to_b":2,"b_to_a":1}
        ])
        self.assertEqual(absent["sensor_sequences"],[
            {"from":"a","to":"b","count":2},{"from":"b","to":"a","count":1}
        ])

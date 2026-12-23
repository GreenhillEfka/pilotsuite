"""Exact point-in-time supplied references; nothing is inferred or queried."""
import copy
from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[2]
project = runpy.run_path(str(ROOT / "custom_components/pilotsuite_single_action/zone_light_observation.py"))["project_light_observation"]
UNKNOWN = {"status": "unknown"}


def row(kind="illuminance", value=0, unit="lx", entity="sensor.lux_reference"):
    return {"entity": entity, "kind": kind, "value": value, "unit": unit, "name": "Ignored name"}


class ZoneLightObservationTests(unittest.TestCase):
    def test_real_zero_and_percent_are_independent_observations(self):
        point = row()
        coverage = row("coverage", 42, "%", "sensor.coverage_reference")
        inputs = [row("temperature", 21, "°C", "sensor.temperature"), coverage, point]
        before = copy.deepcopy(inputs)
        result = project(inputs)
        self.assertEqual(result, {"basis":"workspace_reference_readings_only",
          "illuminance":{"status":"observed","entity":"sensor.lux_reference","value":0,"unit":"lx"},
          "coverage":{"status":"observed","entity":"sensor.coverage_reference","value":42,"unit":"%"}})
        self.assertEqual(project(list(reversed(inputs))), result)
        self.assertEqual(inputs, before)

    def test_missing_and_noncanonical_values_remain_unknown(self):
        for item in [None, {}, [], [None], [row(value=-1)], [row(value=True)], [row(value="3")],
                     [row(value=float("nan"))], [row(value=float("inf"))], [row(value=10**1000)],
                     [row(unit="%")], [row(unit="LX")], [row(unit=["lx"])], [row(entity="light.a")],
                     [row(entity="sensor.A")], [row(entity="sensor.a/b")], [row(entity="sensor.")],
                     [row()] * 17]:
            with self.subTest(item=str(item)[:100]):
                self.assertEqual(project(item)["illuminance"], UNKNOWN)

    def test_duplicate_reference_not_chosen_even_if_identical_or_invalid(self):
        for alternate in [row(), row(value=4), row(entity="sensor.other"), row(unit="wrong"), row(value=False)]:
            self.assertEqual(project([row(),alternate])["illuminance"], UNKNOWN)
        coverage = row("coverage", 0, "%", "sensor.coverage")
        self.assertEqual(project([row(), coverage, coverage])["coverage"], UNKNOWN)
        self.assertEqual(project([row(), coverage, coverage])["illuminance"]["value"], 0)

    def test_lux_original_unit_and_coverage_boundaries_without_confidence(self):
        for value in (0,100,35.125):
            with self.subTest(value=value):
                result = project([row(value=17.25,unit="lux"),row("coverage",value,"%","sensor.coverage")])
                self.assertEqual(result["illuminance"]["unit"], "lux")
                self.assertEqual(result["coverage"]["value"], value)
                self.assertEqual(set(result["coverage"]), {"status","entity","value","unit"})
        for value in (-.01,100.01,True,float("nan"),float("inf"),"25"):
            self.assertEqual(project([row("coverage",value,"%","sensor.coverage")])["coverage"], UNKNOWN)
        self.assertEqual(project([row("coverage",20,"lx","sensor.coverage")])["coverage"], UNKNOWN)

    def test_conflicting_cross_kind_entity_does_not_attest_two_observations(self):
        for coverage in [row("coverage",42,"%","sensor.lux_reference"),
                         row("coverage",42,"wrong","sensor.lux_reference")]:
            result = project([row(),coverage])
            self.assertEqual(result["illuminance"], UNKNOWN)
            self.assertEqual(result["coverage"], UNKNOWN)


if __name__ == "__main__":
    unittest.main()

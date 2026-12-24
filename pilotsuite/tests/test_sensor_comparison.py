"""Pure, exact authorization/identity/report/location evidence; no HA access."""
from dataclasses import replace
from datetime import datetime, timedelta, timezone
import importlib
from pathlib import Path
import sys
import types
import unittest
import json

package = types.ModuleType("ps_sensor_comparison_fixture")
package.__path__ = [str(Path(__file__).resolve().parents[2] /
                        "custom_components/pilotsuite_single_action")]
sys.modules[package.__name__] = package
mod = importlib.import_module(package.__name__ + ".sensor_comparison")
REF = mod.SensorIdentity("sensor.office_reference", "ref-registry", "zwave_js", "device-ref")
PEER = mod.SensorIdentity("sensor.office_peer", "peer-registry", "mqtt", "device-peer")
NOW = datetime(2026, 12, 24, 5, 28, tzinfo=timezone.utc)


def row(identity, value="20", unit="°C", kind="temperature", age=30, **attrs):
    report = NOW - timedelta(seconds=age)
    return {"entity_id": identity.entity, "state": value,
            "attributes": {"device_class": kind, "unit_of_measurement": unit, **attrs},
            "last_changed": (report - timedelta(days=2)).isoformat(),
            "last_updated": (report - timedelta(minutes=5)).isoformat(),
            "last_reported": report.isoformat()}


def fact(identity, kind="temperature", unit="°C", area="office"):
    return mod.SensorRegistryFact(identity, area, kind, unit, False, False)


class SensorComparisonTests(unittest.TestCase):
    def setUp(self):
        self.registry = {REF.entity: fact(REF), PEER.entity: fact(PEER)}
        self.states = {REF.entity: row(REF), PEER.entity: row(PEER, "22")}

    def compare(self, **kwargs):
        return mod.project_sensor_comparison(**{
            "selected_reference": REF, "selected_peer": PEER,
            "current_registry": self.registry, "current_states": self.states,
            "readable_entities": {REF.entity, PEER.entity}, "evaluated_at": NOW,
            **kwargs})

    def test_exact_selected_report_and_signed_difference_no_private_payload(self):
        self.states[PEER.entity]["attributes"]["secret"] = "private marker"
        result = self.compare()
        self.assertEqual(result, {
            "schema": "pilotsuite/sensor-comparison/1", "basis": "ha_state_machine_reports_only",
            "location_basis": "same_effective_registered_area", "kind": "temperature",
            "reference": {"entity": REF.entity, "value": 20.0, "unit": "°C", "last_reported": self.states[REF.entity]["last_reported"]},
            "peer": {"entity": PEER.entity, "value": 22.0, "unit": "°C", "last_reported": self.states[PEER.entity]["last_reported"]},
            "comparison_unit": "°C", "difference_peer_minus_reference": 2.0, "report_skew_seconds": 0.0})
        self.assertNotIn("peer-registry", json.dumps(result))
        self.assertNotIn("private marker", json.dumps(result))
        self.states[PEER.entity] = row(PEER, "19.25")
        self.assertEqual(self.compare()["difference_peer_minus_reference"], -.75)
        self.states[PEER.entity] = row(PEER, "20")
        self.assertEqual(self.compare()["difference_peer_minus_reference"], 0)

    def test_scope_and_current_exact_registry_state_identity(self):
        for scope in ({REF.entity}, {PEER.entity}, [REF.entity, PEER.entity], {}, None):
            self.assertIsNone(self.compare(readable_entities=scope))
        for selected in (None, REF, replace(PEER, registry_id="different"), replace(PEER, unique_id="past-device"),
                         replace(PEER, platform="other"), replace(PEER, entity="sensor.foreign")):
            self.assertIsNone(self.compare(selected_peer=selected))
        for current in (None, fact(replace(PEER, registry_id="changed")), fact(replace(PEER, entity="sensor.other")),
                        replace(fact(PEER), disabled=True), replace(fact(PEER), hidden=True), replace(fact(PEER), hidden=None)):
            self.assertIsNone(self.compare(current_registry={**self.registry, PEER.entity: current}))
        for state in (None, {}, row(REF, "22"), dict(row(PEER), entity_id="sensor.foreign")):
            self.assertIsNone(self.compare(current_states={**self.states, PEER.entity: state}))
        for other in (replace(PEER, registry_id=REF.registry_id), replace(PEER, platform=REF.platform, unique_id=REF.unique_id)):
            self.assertIsNone(self.compare(selected_peer=other, current_registry={REF.entity: fact(REF), other.entity: fact(other)}))

    def test_location_confirmation_is_exact_pair_and_never_permission_bypass(self):
        proof = mod.SameLocationConfirmation(REF, PEER)
        for area in ("hall", "elsewhere"):
            self.assertIsNone(self.compare(current_registry={**self.registry, PEER.entity: fact(PEER, area=area)}, same_location_confirmation=proof))
        self.registry[PEER.entity] = fact(PEER, area=None)
        self.assertIsNone(self.compare())
        for invalid in (True, {"same_location": True}, mod.SameLocationConfirmation(PEER, REF),
                        mod.SameLocationConfirmation(REF, replace(PEER, registry_id="old"))):
            self.assertIsNone(self.compare(same_location_confirmation=invalid))
        self.assertEqual(self.compare(same_location_confirmation=proof)["location_basis"], "explicit_same_location_confirmation")
        self.registry[REF.entity] = fact(REF, area=None)
        self.assertIsNone(self.compare())
        self.assertEqual(self.compare(same_location_confirmation=proof)["location_basis"], "explicit_same_location_confirmation")
        self.assertIsNone(self.compare(same_location_confirmation=proof, readable_entities={REF.entity}))
        for malformed in ("", " office", [], False):
            self.assertIsNone(self.compare(current_registry={**self.registry, PEER.entity: fact(PEER, area=malformed)}, same_location_confirmation=proof))

    def test_only_exact_closed_class_units_and_same_axis_conversion(self):
        self.registry[PEER.entity] = fact(PEER, unit="°F")
        self.states[PEER.entity] = row(PEER, "68", unit="°F")
        result = self.compare()
        self.assertAlmostEqual(result["difference_peer_minus_reference"], 0)
        self.assertEqual(result["peer"]["value"], 68)
        self.assertEqual(result["peer"]["unit"], "°F")
        self.assertEqual(result["comparison_unit"], "°C")
        self.states[REF.entity] = row(REF, "68", unit="°F")  # current conversion, registry still °C
        self.states[PEER.entity] = row(PEER, "25", unit="°C")
        self.assertAlmostEqual(self.compare()["difference_peer_minus_reference"], 9)
        for axis, a, b, x, y, expected in (("humidity", "%", "%", "40", "45", 5), ("illuminance", "lx", "lux", "0", "25", 25)):
            self.registry = {REF.entity: fact(REF, axis, a), PEER.entity: fact(PEER, axis, b)}
            self.states = {REF.entity: row(REF, x, a, axis), PEER.entity: row(PEER, y, b, axis)}
            self.assertEqual(self.compare()["difference_peer_minus_reference"], expected)
            self.assertEqual(self.compare()["comparison_unit"], a)
        for kind, unit in (("temperature", "K"), ("humidity", "°C"), ("coverage", "%"), ("power", "W"), ("illuminance", "lm")):
            self.assertIsNone(self.compare(current_registry={**self.registry, PEER.entity: fact(PEER, kind, unit)}))
        self.assertIsNone(self.compare(current_states={**self.states, PEER.entity: row(PEER, "20", "lx", "temperature")}))
        self.assertIsNone(self.compare(current_states={**self.states, PEER.entity: row(PEER, "20", "%", "humidity")}))
        self.assertIsNone(self.compare(current_states={**self.states, PEER.entity: row(PEER, "-1", "lx", "illuminance")}))

    def test_report_age_and_skew_limits_last_reported_only(self):
        self.states[REF.entity] = row(REF, age=300)
        self.states[PEER.entity] = row(PEER, age=240)
        self.assertEqual(self.compare()["report_skew_seconds"], 60)
        for ref_age, peer_age in ((301, 240), (300, 239), (-1, 0), (1, 61.001)):
            self.states[REF.entity] = row(REF, age=ref_age)
            self.states[PEER.entity] = row(PEER, age=peer_age)
            self.assertIsNone(self.compare())
        self.states[REF.entity] = row(REF, age=60)
        self.states[PEER.entity] = row(PEER, age=30)
        good = self.states[PEER.entity]
        for stamp in (None, "2026-12-24T05:10:00", "2026-12-24T05:28:01Z", good["last_changed"]):
            self.assertIsNone(self.compare(current_states={**self.states, PEER.entity: dict(good, last_reported=stamp)}))
        # Valid last_reported is independent of unchanged old state or attrs.
        self.assertIsNotNone(self.compare())
        self.assertIsNone(self.compare(evaluated_at=NOW.replace(tzinfo=None)))

    def test_unknown_restored_assumed_invalid_numeric_and_overflow_suppressed(self):
        for value in ("unknown", "unavailable", "", " 20", "20 ", "NaN", "inf", "1e400", "1_0", "2,5", True, 2):
            self.assertIsNone(self.compare(current_states={**self.states, PEER.entity: row(PEER, value)}))
        for flags in ({"restored": True}, {"assumed_state": True}, {"restored": None}, {"assumed_state": "false"}):
            self.assertIsNone(self.compare(current_states={**self.states, PEER.entity: row(PEER, **flags)}))
        self.assertIsNotNone(self.compare(current_states={**self.states, PEER.entity: row(PEER, restored=False, assumed_state=False)}))
        self.states[REF.entity] = row(REF, "-1e308")
        self.states[PEER.entity] = row(PEER, "1e308")
        self.assertIsNone(self.compare())


if __name__ == "__main__":
    unittest.main()

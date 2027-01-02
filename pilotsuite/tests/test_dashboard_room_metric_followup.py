"""Native stored Area role receipts and group coverage through the actual read-only fake service."""
import socket
import unittest
from unittest.mock import patch
from tests import test_dashboard_rooms as existing

class BoundAreaReference(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(socket.socket,"connect",side_effect=AssertionError("network forbidden")))
    def fixture(self):
        f=existing.DashboardService(methodName="test_one_explicit_owner_dashboard_read_selected_zone_only");f.setUp()
        self.addCleanup(f.doCleanups);return f
    def test_explicit_native_representative_uid_or_area_field_drift_leaves_role_open(self):
        for kind in ("uid","area"):
            with self.subTest(kind=kind):
                f=self.fixture()
                if kind=="uid":f.f.row("sensor.temp_z00_0")["unique_id"]="different_uid"
                else:next(a for a in f.f.raw["areas"] if a["area_id"]=="z00_room0")["temperature_entity_id"]="sensor.temp_z00_0_a"
                r=f.request("/zone-services",f.payload);self.assertEqual(r["status"],"zone-services")
                self.assertEqual(len(r["room_structure"]["rooms"]),2)
                a=r["room_structure"]["rooms"][0]["native_measurements"]["temperature"]
                self.assertIsNone(a["reference"]);self.assertIsNone(a["sources"])
                self.assertFalse(f.client.writes)
    def test_native_group_value_identity_retained_but_changed_leaf_no_roster(self):
        f=self.fixture();f.f.row("sensor.temp_z00_0_a")["unique_id"]="different_uid"
        r=f.request("/zone-services",f.payload);self.assertEqual(r["status"],"zone-services")
        a=r["room_structure"]["rooms"][0]["native_measurements"]["temperature"]
        self.assertEqual(a["reference"]["entity_id"],"sensor.temp_z00_0");self.assertIsNone(a["sources"])
        self.assertFalse(f.client.writes)

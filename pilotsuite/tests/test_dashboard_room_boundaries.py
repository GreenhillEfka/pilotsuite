"""Registry-only room coverage and sticky exact pilot marker remain passive."""
import socket
import unittest
from unittest.mock import patch
from tests.fixture_room_projection import Rooms

class PossibleRoomCoverage(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(socket.socket,"connect",side_effect=AssertionError("network forbidden")))
    def test_registry_only_motion_or_explicit_climate_reference_is_open_without_id(self):
        for kind,klass,declared in (("binary_sensor","motion",False),("sensor","temperature",True)):
            with self.subTest(kind=kind):
                f=Rooms()
                aid='z00_possible_area';eid=kind+'.unreported'
                f.raw["areas"].append(dict(area_id=aid,labels=["z00"],temperature_entity_id=eid if declared else None))
                f.add(eid,"z00",aid,"fixture","off",dict(device_class=klass),device_class=klass)
                f.raw["states"].pop()
                p=f.read()["room_projection"][0]
                x=next(a for a in p["other_areas"] if a["area_id"]==aid)
                self.assertTrue(x["possible_room"])
                self.assertFalse(p["complete"])
                self.assertEqual(x["member_ids"],[])
                self.assertNotIn(eid,repr(p))
    def test_diagnostic_only_not_a_new_room(self):
        f=Rooms();aid='z00_diagnostic_area'
        f.raw["areas"].append(dict(area_id=aid,labels=["z00"],temperature_entity_id=None))
        f.add("sensor.diag","z00",aid,"fixture","off",dict(device_class="temperature"),entity_category="diagnostic",device_class="temperature")
        f.raw["states"].pop()
        p=f.read()["room_projection"][0]
        x=next(a for a in p["other_areas"] if a["area_id"]==aid)
        self.assertFalse(x["possible_room"]);self.assertTrue(p["complete"])

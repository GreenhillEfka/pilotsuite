"""Room projection admission: actual App reader, fictional registry, no writes."""
from copy import deepcopy
import json
import socket
import unittest
from unittest.mock import patch
from tests.fixture_room_projection import Rooms, MARKER

class RoomProjection(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(socket.socket,"connect",side_effect=AssertionError("no network")))
        self.f=Rooms()
    def read(self,f=None):
        f=f or self.f
        v=f.read()
        return v,next(r for r in v["room_projection"] if r["label_id"]=="z00")
    def test_nine_areas_two_rooms_six_unconfirmed_and_one_logical_anchor(self):
        v,r=self.read()
        self.assertEqual(len(self.f.raw["areas"]),9)
        self.assertEqual(len(r["rooms"]),2)
        self.assertEqual(len(r["other_areas"]),6)
        self.assertTrue(all(not a["possible_room"] for a in r["other_areas"]))
        self.assertEqual(len(r["shared_member_ids"]),1)
        self.assertFalse(r["unassigned_member_ids"])
        all_ids=[i for a in r["rooms"]+r["other_areas"] for i in a["member_ids"]]+r["shared_member_ids"]
        self.assertEqual(len(all_ids),len(set(all_ids)))
        self.assertEqual({i for i in all_ids},{'registry:'+e["id"] for e in v["entities"] if MARKER not in e["labels"]})
        a,b=r["rooms"]
        self.assertNotEqual(a["presence"]["timer_id"],b["presence"]["timer_id"])
        self.assertNotEqual(a["presence"]["member_id"],b["presence"]["member_id"])
        self.assertEqual(len(a["temperature"]["source_ids"]),2)
        self.assertIsNotNone(a["humidity"]);self.assertIsNone(b["humidity"])
        self.assertIsNone(b["lux"]);self.assertIsNotNone(a["lux"])
        self.assertEqual({p["kind"] for p in a["programs"] if p["entity_id"] in ("automation.special_z00_0","automation.light_off_z00_0")},{"special"})
        self.assertNotIn("room_pilot_zones",v)
        self.assertFalse(any("call_service" in k or "update" in k for k in self.f.reads))
    def test_thirteen_read_projections_not_thirteen_activations(self):
        f=Rooms(13);v,r=self.read(f)
        self.assertEqual(len(v["room_projection"]),13)
        self.assertEqual(len(v["room_pilot_candidates"]),13)
        self.assertNotIn("room_pilot_zones",v)
        self.assertTrue(all(len(x["rooms"])==1 for x in v["room_projection"] if x is not r))
    def test_candidate_schema_matches_existing_layout_limit(self):
        from pathlib import Path
        from jsonschema import Draft202012Validator
        import ha_gateway as gateway
        f=Rooms(0)
        for i in range(129):
            tag=f"fictitious_{i:03}"
            f.raw["labels"].append(dict(label_id=tag,name="Fiktive Zone"))
            f.raw["areas"].append(dict(area_id=tag,labels=[tag],name="Fiktiver Raum"))
            f.add("binary_sensor.aggregate_"+tag,tag,tag,"template","on",{"device_class":"occupancy"})
        v=f.read()
        schema=json.loads((Path(__file__).parent.parent/"pilotsuite/web/ingress-openapi.json").read_text())
        c=schema["paths"]["/snapshot"]["post"]["responses"]["200"]["content"]["application/json"]["schema"]["properties"]["rows"]["properties"]["room_pilot_candidates"]
        self.assertEqual(len(v["room_pilot_candidates"]),129)
        self.assertEqual(c["maxItems"],gateway.MAX_ZONES)
        Draft202012Validator(c).validate(v["room_pilot_candidates"])
        self.assertFalse(any("call_service" in k or "update" in k for k in f.reads))
        # Same branch with a deliberately reduced synthetic layout limit;
        # never advertise a silently truncated selectable zone census.
        with patch.object(gateway,"MAX_ZONES",128):
            v=f.read()
        self.assertNotIn("room_pilot_candidates",v)
        self.assertFalse(any("call_service" in k or "update" in k for k in f.reads))

    def test_names_and_floor_are_not_role_evidence(self):
        for a in self.f.raw["areas"]:
            a["name"]="Bad";a["floor_id"]="Falsche_Ebene"
        _,r=self.read()
        self.assertEqual([x["area_id"] for x in r["rooms"]],["z00_room0","z00_room1"])
        self.assertEqual(len(r["other_areas"]),6)
    def test_missing_reference_keeps_recognized_wc(self):
        next(a for a in self.f.raw["areas"] if a["area_id"]=="z00_room1")["temperature_entity_id"]=None
        _,r=self.read()
        self.assertEqual(len(r["rooms"]),2)
        self.assertIsNone(r["rooms"][1]["temperature"])
    def test_opaque_helper_not_promoted_by_its_name_or_state(self):
        self.f.configs["automation.expire_z00_1"]["actions"]=[dict(action="input_boolean.turn_off",target=dict(entity_id="{{ dynamic }}"))]
        _,r=self.read()
        self.assertTrue(any(x["area_id"]=="z00_room1" and x["possible_room"] for x in r["other_areas"]))
        self.assertFalse(r["complete"])
    def test_role_ambiguity_no_nested_derived_sensor_as_source(self):
        self.f.row("binary_sensor.motion_z00_1")["platform"]="template"
        _,r=self.read()
        self.assertNotIn("z00_room1",[x["area_id"] for x in r["rooms"]])
    def test_confirmed_registry_only_technical_stays_visible_without_identity(self):
        ghost="sensor.registryonly_z00"
        self.f.add(ghost,"z00","z00_more","fixture","99",dict(device_class="temperature",unit_of_measurement="°C"))
        self.f.raw["areas"].append(dict(area_id="z00_more",name="Bereich",labels=["z00"]))
        self.f.raw["states"].pop()
        v,r=self.read()
        self.assertNotIn(ghost,json.dumps(r))
        self.assertEqual(len(r["rooms"]),2)
        self.assertEqual(len(r["other_areas"]),7)

"""Synthetic dashboard scope, opaque-template and before-read identity boundaries."""
from copy import deepcopy
import json
import socket
import unittest
from unittest.mock import patch
import ha_gateway as g
from tests.fixture_dashboard_rooms import ROOT,make,project
from tests import test_dashboard_rooms as existing

class NativeDashboardCounter(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(socket.socket,"connect",side_effect=AssertionError("network forbidden")))
    def native(self):
        f,c,t=make((2,));a,path,area,eid=t[(0,0)]
        b,bpath,barea,beid=t[(0,1)]
        dest=next(v for v in c[ROOT]["views"] if v["path"]==path.rsplit("/",1)[1])
        other=next(v for v in c[ROOT]["views"] if v["path"]==bpath.rsplit("/",1)[1])
        return f,c,a,dest,other
    def panel(self,f,c,before=None):
        return project(f,c,before=before)["panels"][0]
    def test_exact_reciprocal_path_to_only_other_room_is_not_a_room_binding(self):
        f,c,a,dest,other=self.native()
        dest["sections"]=deepcopy(other["sections"])
        p=self.panel(f,c)
        self.assertFalse(p["complete"]);self.assertEqual([x["area_id"] for x in p["rooms"]],["z00_room1"])
    def test_mixed_local_detail_with_shared_media_preserves_structure(self):
        f,c,a,dest,other=self.native()
        dest["sections"][0]["cards"].append(dict(type="entities",entities=["media_player.z00"]))
        p=self.panel(f,c)
        self.assertTrue(p["complete"]);self.assertEqual(len(p["rooms"]),2)
    def test_exclusive_foreign_zone_literal_is_not_silently_removed(self):
        f,c,a,_,_=self.native()
        f.raw["labels"].append(dict(label_id="foreign",name="Foreign"))
        f.raw["areas"].append(dict(area_id="foreign_area",labels=["foreign"]))
        f.add("sensor.foreign_fixture","foreign","foreign_area","fixture","19",dict(device_class="temperature"))
        f.add("binary_sensor.aggregate_foreign","foreign","foreign_area","template","on",dict(device_class="occupancy"))
        a["secondary"]+="\n{% set away=states('sensor.foreign_fixture') %}"
        p=self.panel(f,c)
        self.assertFalse(p["complete"]);self.assertEqual([x["area_id"] for x in p["rooms"]],["z00_room1"])
        self.assertNotIn("sensor.foreign_fixture",json.dumps(p))
    def test_raw_region_contains_no_native_role_evidence(self):
        f,c,a,_,_=self.native()
        a["secondary"]="{% raw %}{% set b=states('binary_sensor.report_z00_0') %}{% endraw %}{% set a=states('sensor.temp_z00_0') %}"
        p=self.panel(f,c)
        self.assertEqual(p["rooms"][0]["area_id"],"z00_room0")
        self.assertIsNone(p["rooms"][0]["presence"])
    def test_class_drift_during_pair_of_reads_does_not_promote_presence(self):
        f,c,a,_,_=self.native()
        f.st("binary_sensor.report_z00_0")["attributes"]["device_class"]="motion"
        before=deepcopy(f.raw)
        f.st("binary_sensor.report_z00_0")["attributes"]["device_class"]="occupancy"
        p=self.panel(f,c,before)
        self.assertEqual(p["rooms"][0]["area_id"],"z00_room0")
        self.assertIsNone(p["rooms"][0]["presence"])

class BoundDashboardReadCounter(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(socket.socket,"connect",side_effect=AssertionError("no network")))
    def service(self):
        x=existing.DashboardService(methodName="test_one_explicit_owner_dashboard_read_selected_zone_only");x.setUp()
        self.addCleanup(x.doCleanups);return x
    def native_drift(self,eid,fields):
        f=self.service();send=f.client.send
        def drift(raw):
            m=json.loads(raw);result=send(raw)
            if m["type"]=="lovelace/config":
                f.f.row(eid).update(fields)
            return result
        f.client.send=drift
        return f,f.request("/zone-services",f.payload)
    def test_anchor_native_uid_drift_during_read_retires_selection(self):
        f,r=self.native_drift("binary_sensor.aggregate_z00",{"unique_id":"different_uid"})
        self.assertEqual(r["status"],"selection_expired");self.assertFalse(f.client.writes)
    def test_anchor_native_uid_drift_before_read_fails_before_dashboard(self):
        f=self.service();f.f.row("binary_sensor.aggregate_z00")["unique_id"]="different_uid"
        r=f.request("/zone-services",f.payload)
        self.assertEqual(r["status"],"selection_expired");self.assertFalse(f.dashboard_reads)
    def test_room_report_uid_or_class_drift_before_read_leaves_room_presence_open(self):
        for kind in ("uid","class"):
            with self.subTest(kind=kind):
                f=self.service()
                if kind=="uid":f.f.row("binary_sensor.report_z00_0")["unique_id"]="different_uid"
                else:
                    f.f.st("binary_sensor.report_z00_0")["attributes"]["device_class"]="motion"
                    f.payload["ref"]=f.request("/snapshot")["layout_ref"]
                    f.f.st("binary_sensor.report_z00_0")["attributes"]["device_class"]="occupancy"
                r=f.request("/zone-services",f.payload);self.assertEqual(r["status"],"zone-services")
                a=next(x for x in r["room_structure"]["rooms"] if x["area_id"]=="z00_room0")
                self.assertIsNone(a["presence"]);self.assertFalse(f.client.writes)
    def test_current_reader_retirement_after_parser_retires_output(self):
        f=self.service();original=g.dashboard_room_structure
        def changed(*a,**kw):
            out=original(*a,**kw);f.access.app.events._invalidate()
            return out
        with patch.object(g,"dashboard_room_structure",side_effect=changed):
            r=f.request("/zone-services",f.payload)
        self.assertEqual(r["status"],"selection_expired");self.assertNotIn("room_structure",r)
    def test_normal_measurement_change_not_native_identity_and_private_hash_not_on_wire(self):
        f=self.service();self.assertNotIn("_dashboard_room_identities",json.dumps(f.snap))
        f.f.st("sensor.temp_z00_0").update(state="24",last_updated="2027-01-02T18:05:00+00:00")
        r=f.request("/zone-services",f.payload)
        self.assertEqual(r["status"],"zone-services");self.assertEqual(len(r["room_structure"]["rooms"]),2)
        self.assertNotIn("_dashboard_room_identities",json.dumps(r));self.assertFalse(f.client.writes)

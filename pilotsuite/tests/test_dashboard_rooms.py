"""Actual static Dashboard parser and explicit native read-only entry, synthetic only."""
from copy import deepcopy
import json
import socket
import unittest
from unittest.mock import patch
from tests.fixture_dashboard_rooms import ROOT,OVERVIEW,COUNTS,make,project,view
from tests.new_domain import test_app_access as app

class DashboardBinding(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(socket.socket,"connect",side_effect=AssertionError("network forbidden")))
        self.f,self.config,self.table=make()
    def parse(self,before=None,owner=True,configs=None):
        return project(self.f,self.config if configs is None else configs,before,owner)
    def panel(self,index=0,before=None):
        return self.parse(before)["panels"][index]
    def test_exact_13_panels_22_room_order_two_no_binary_one_external(self):
        p=self.parse()
        self.assertTrue(p["complete"])
        self.assertEqual([len(x["rooms"]) for x in p["panels"]],list(COUNTS))
        cards=[r for x in p["panels"] for r in x["rooms"]]
        self.assertEqual(len(cards),22)
        self.assertEqual(sum(r["presence"] is None for r in cards),2)
        self.assertEqual(sum(r["route_proof"]=="external-view" for r in cards),1)
        self.assertEqual(len({r["area_id"] for r in cards}),22)
        self.assertNotIn("namespace",json.dumps(p))
        self.assertNotIn("secondary",json.dumps(p))
    def test_only_one_known_dashboard_read_keeps_external_as_open_link(self):
        p=self.parse(configs={ROOT:self.config[ROOT]})
        self.assertTrue(p["complete"])
        cards=[r for v in p["panels"] for r in v["rooms"]]
        ext,=[r for r in cards if r["route_proof"]=="external-unchecked"]
        self.assertIsNone(ext["route"]);self.assertIsNone(ext["back_path"])
    def test_duplicate_titles_and_floor_names_not_identity(self):
        for v in self.config[ROOT]["views"]:v["title"]="Gleich"
        for a in self.f.raw["areas"]:a["name"]="Gleich";a["floor_id"]="unrelated"
        p=self.parse();self.assertEqual([len(x["rooms"]) for x in p["panels"]],list(COUNTS))
    def test_path_must_reciprocate_not_title(self):
        c,path,area,eid=self.table[(0,1)]
        for change in (lambda v:v.update(back_path="/habitus-zonen/falscher"),
                       lambda v:v.update(subview=False),
                       lambda v:v.pop("back_path")):
            with self.subTest(change=change):
                v=next(v for v in self.config[ROOT]["views"] if "/"+ROOT+"/"+v["path"]==path)
                orig=deepcopy(v);change(v)
                self.assertEqual([x["area_id"] for x in self.panel()["rooms"]],["z00_room0"])
                self.assertFalse(self.panel()["complete"]);v.clear();v.update(orig)
    def test_duplicate_path_no_first_match(self):
        c,path,area,eid=self.table[(0,1)]
        v=next(v for v in self.config[ROOT]["views"] if "/"+ROOT+"/"+v["path"]==path)
        self.config[ROOT]["views"].append(deepcopy(v))
        self.assertEqual(len(self.panel()["rooms"]),1)
    def test_foreign_hold_never_executed_and_not_bound(self):
        c=self.table[(0,1)][0];c["hold_action"]={"action":"call-service","service":"light.turn_on"}
        self.assertEqual(len(self.panel()["rooms"]),1)
    def test_dynamic_code_not_parsed_as_presence(self):
        c,path,area,eid=self.table[(0,0)]
        c["secondary"]="{% set s = states('binary_sensor.' ~ 'report_z00_0') %} {% set x=states('sensor.temp_z00_0') %}"
        p=self.panel();self.assertEqual(len(p["rooms"]),2);self.assertIsNone(p["rooms"][0]["presence"])
    def test_registry_only_role_no_unadmitted_id(self):
        eid=self.table[(0,0)][3]
        self.f.raw["states"]=[r for r in self.f.raw["states"] if r["entity_id"]!=eid]
        p=self.panel();self.assertEqual(len(p["rooms"]),2)
        self.assertIsNone(p["rooms"][0]["presence"]);self.assertNotIn(eid,json.dumps(p))
    def test_moved_native_area_refuses_old_presence_proof(self):
        before=deepcopy(self.f.raw)
        eid=self.table[(0,0)][3]
        self.f.row(eid)["area_id"]="z00_room1"
        p=self.panel(before=before)
        self.assertIsNone(p["rooms"][0]["presence"])
        self.assertEqual(p["rooms"][0]["area_id"],"z00_room0")
    def test_no_owner_no_projection(self):
        with self.assertRaises(gateway.Problem):self.parse(owner=False)
    def test_complex_mode_restart_never_promotes_helper_semantics_but_room_roles_exact(self):
        self.f,self.config,self.table=make((2,),complex_bad=True)
        p=self.parse();self.assertEqual(len(p["panels"][0]["rooms"]),2)
        v=self.f.read();seed=v["room_projection"][0]
        self.assertEqual(len(seed["rooms"]),0);self.assertEqual(len(seed["other_areas"]),8)
        self.assertEqual(sum(len(x["observed_program_refs"]) for x in seed["other_areas"]),2)
        self.assertEqual([len(c["triggers"]) for c in self.f.configs.values()],[7,9])
    def test_native_device_area_fallback_and_explicit_foreign_override(self):
        r=self.f.row("sensor.temp_z01_1")
        self.assertIsNone(r["area_id"]);self.assertIn("z01_room1",[x["area_id"] for x in self.panel(1)["rooms"]])
        r["area_id"]="unknown_area"
        # No binary on that card; no implicit device-area fallback. Other
        # exact local detail entities may still support the room structure.
        p=self.panel(1);right=next(x for x in p["rooms"] if x["area_id"]=="z01_room1")
        self.assertFalse(right["references"]["temperature"])

import ha_gateway as gateway

class DashboardService(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(socket.socket,"connect",side_effect=AssertionError("network forbidden")))
        access=app.AppAccess();access.setUp();self.addCleanup(access.doCleanups)
        self.access=access;self.request=access.request;self.client=access.client
        self.f,self.config,_=make((2,),complex_bad=True)
        self.client.home=self.f.raw;self.client.rules=self.f.configs
        self.dashboard_reads=[]
        old=self.client.send
        self.withdraw=False
        def send(raw):
            m=json.loads(raw)
            if m["type"]!="lovelace/config":return old(raw)
            self.dashboard_reads.append(m["url_path"])
            self.assertEqual(m["url_path"],ROOT)
            self.client.pending=dict(type="result",success=True,result=deepcopy(self.config[ROOT]),id=m["id"])
            if self.withdraw:
                self.client.users[0]["is_owner"]=False
                self.client.users[0]["group_ids"]=["system-admin"]
        self.client.send=send
        self.snap=self.request("/snapshot")
        zid,tag=self.f.pairs[0]
        self.payload=dict(ref=self.snap["layout_ref"],zone_id=zid,label_id=tag,mode="room-structure")
    def test_one_explicit_owner_dashboard_read_selected_zone_only(self):
        self.assertFalse(self.dashboard_reads)
        r=self.request("/zone-services",self.payload)
        self.assertEqual(r["status"],"zone-services",r)
        self.assertEqual(len(r["room_structure"]["rooms"]),2)
        self.assertTrue(r["room_pilot_active"]);self.assertFalse(r["write_supported"])
        self.assertEqual(self.dashboard_reads,[ROOT])
        self.assertFalse(self.client.writes)
    def test_stale_ref_before_read_and_nonowner(self):
        r=self.request("/zone-services",dict(self.payload,ref="stale"))
        self.assertEqual(r["status"],"selection_expired");self.assertFalse(self.dashboard_reads)
        self.client.users[0]["is_owner"]=False;self.client.users[0]["group_ids"]=["system-admin"]
        r=self.request("/zone-services",self.payload)
        self.assertEqual(r["status"],"owner_required");self.assertFalse(self.dashboard_reads)
    def test_entitlement_withdrawn_after_read_no_result(self):
        self.withdraw=True
        r=self.request("/zone-services",self.payload)
        self.assertIn(r["status"],("owner_required","selection_expired"))
        self.assertNotIn("room_structure",r)
        self.assertEqual(self.dashboard_reads,[ROOT]);self.assertFalse(self.client.writes)

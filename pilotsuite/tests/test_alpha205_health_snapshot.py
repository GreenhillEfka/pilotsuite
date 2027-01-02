"""Owner-scoped passive health projection from the existing fake HA transport."""
import json
from unittest import TestCase
from unittest.mock import patch

import ha_gateway
from tests.new_domain import test_app_access as stock


class HealthSnapshot(TestCase):
    def setUp(self):
        access=self.access=stock.AppAccess()
        access.setUp()
        self.addCleanup(access.doCleanups)
        self.app,self.client=access.app,access.client
        self.call=access.request
        self.events=self.app.events
        self.events.subscription=7
        self.events.connected=True
        self.states={s["entity_id"]:s for s in self.client.home["states"]}
        self.states["sensor.temp"]["state"]="unavailable"

    def health(self,reply=None):
        rows=(reply if reply is not None else self.call("/snapshot"))["rows"]
        self.assertNotIn("_health_owner_anchors",rows)
        data=rows["health"]
        self.assertNotIn("entity_id",json.dumps(data))
        self.assertNotIn("device_id",json.dumps(data))
        return data

    def test_owner_snapshot_uses_only_existing_transport_and_read_only_anchor(self):
        # The stock native inventory has two ordinary members and one
        # exact admitted zone anchor, no qualified device registry entry.
        # Off or inactive values are still actual reports, not a fault.
        self.states["binary_sensor.anchor"]["state"]="off"
        self.states["sensor.temp"]["last_reported"]="2026-12-01T10:00:00Z"
        self.states["sensor.temp"]["last_updated"]="2026-12-01T09:00:00Z"
        snapshot=self.call("/snapshot")
        h=self.health(snapshot)
        self.assertTrue(h["scope_valid"])
        self.assertTrue(h["stream_valid"])
        self.assertEqual(h["summary"]["counts"],dict(total=3,reported=2,unavailable=1,unknown=0,conflict=0))
        self.assertEqual(h["summary"]["device_count"],0)
        self.assertEqual(h["incident_total"],1)
        issue=h["incidents"][0]
        self.assertEqual(issue["member_id"],"registry:"+"2"*32)
        self.assertEqual(issue["zone_ids"],["ha-zone-"+"1"*32])
        self.assertEqual(issue["kind"],"report_unavailable")
        self.assertEqual(issue["sample_at"],"2026-12-01T10:00:00Z")
        self.assertEqual(issue["sample_basis"],"ha_last_reported")
        self.assertEqual(issue["intent"],"unknown")
        self.assertEqual(issue["stages"],[])
        self.assertNotIn("sensor.only_elsewhere",json.dumps(h))
        self.assertEqual(len(self.app.layouts[stock.USER].members),2)
        self.assertNotIn("registry:"+"1"*32,{key[2] for key in self.app.layouts[stock.USER].members})
        self.assertEqual([m["type"] for m in self.client.commands],
                         ["config/auth/list","config/label_registry/list","config/entity_registry/list",
                          "config/area_registry/list","config/device_registry/list","get_states","config/auth/list"])
        self.assertEqual(self.client.writes,[])

    def test_qualified_anchor_unavailable_is_a_read_only_zone_notice(self):
        self.states["binary_sensor.anchor"]["state"]="unavailable"
        h=self.health()
        self.assertEqual(h["summary"]["counts"]["unavailable"],2)
        self.assertEqual({i["member_id"] for i in h["incidents"]},
                         {"registry:"+"1"*32,"registry:"+"2"*32})
        self.assertNotIn("registry:"+"1"*32,{key[2] for key in self.app.layouts[stock.USER].members})

    def test_incident_handle_is_stable_only_within_the_same_owner_scope(self):
        a=self.app.snapshot(stock.USER,scope="health-scope-one")["rows"]["health"]
        b=self.app.snapshot(stock.USER,scope="health-scope-one")["rows"]["health"]
        c=self.app.snapshot(stock.USER,scope="health-scope-two")["rows"]["health"]
        self.assertEqual(a["incidents"][0]["incident_id"],b["incidents"][0]["incident_id"])
        self.assertNotEqual(a["incidents"][0]["incident_id"],c["incidents"][0]["incident_id"])
        self.assertNotIn("health-scope",json.dumps(c))
        self.assertEqual(self.client.writes,[])

    def test_nonowner_and_lost_owner_never_get_health(self):
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        rows=self.call("/snapshot")["rows"]
        self.assertNotIn("health",rows)
        self.assertNotIn("_health_owner_anchors",rows)
        self.client.users[0].update(is_owner=True,group_ids=[])
        with patch.object(ha_gateway.Link,"human",side_effect=[True,False]):
            rows=self.call("/snapshot")["rows"]
        self.assertNotIn("health",rows)
        self.assertNotIn("_health_owner_anchors",rows)

    def test_stream_gap_is_not_a_flood_of_device_incidents_and_fresh_epoch_is_distinct(self):
        self.assertTrue(self.health()["stream_valid"])
        self.events.lost()
        disconnected=self.call("/snapshot")
        h=self.health(disconnected)
        self.assertTrue(h["scope_valid"])
        self.assertFalse(h["stream_valid"])
        self.assertEqual(h["summary"]["counts"]["unknown"],h["summary"]["counts"]["total"])
        self.assertEqual(h["incidents"],[])
        self.assertTrue(disconnected["events"]["gap"])
        self.assertFalse(disconnected["events"]["connected"])
        # A newly bound snapshot with a coherent current epoch can report
        # native state, while the historical gap remains separately visible.
        self.events.connected=True
        fresh=self.call("/snapshot")
        h=self.health(fresh)
        self.assertTrue(fresh["events"]["gap"])
        self.assertEqual(fresh["events"]["effect_epoch"],fresh["events"]["structure"])
        self.assertTrue(h["stream_valid"])
        self.assertEqual(h["incident_total"],1)

    def _race(self,kind,data):
        original=self.app.styx.public
        def during():
            self.events.accept(dict(id=self.events.subscription,type="event",
                                     event=dict(event_type=kind,data=data)))
            return original()
        with patch.object(self.app.styx,"public",side_effect=during):
            return self.call("/snapshot")

    def test_same_structure_admitted_state_change_never_certifies_old_report(self):
        out=self._race("state_changed",dict(entity_id="sensor.temp",new_state=dict(
            entity_id="sensor.temp",state="23",attributes=dict(device_class="temperature",unit_of_measurement="°C"))))
        h=self.health(out)
        self.assertTrue(h["scope_valid"])
        self.assertFalse(h["stream_valid"])
        self.assertEqual(h["incidents"],[])
        self.assertEqual(h["summary"]["counts"]["unknown"],h["summary"]["counts"]["total"])

    def test_unadmitted_state_change_does_not_invalidate_scoped_snapshot(self):
        out=self._race("state_changed",dict(entity_id="sensor.only_elsewhere",new_state=dict(
            entity_id="sensor.only_elsewhere",state="23",attributes={})))
        h=self.health(out)
        self.assertTrue(h["stream_valid"])
        self.assertEqual(h["incident_total"],1)

    def test_structure_change_revokes_scope_and_all_incident_refs(self):
        out=self._race("entity_registry_updated",{})
        h=self.health(out)
        self.assertFalse(h["scope_valid"])
        self.assertFalse(h["stream_valid"])
        self.assertIsNone(h["summary"])
        self.assertIsNone(h["as_of"])
        self.assertEqual(h["zones"],[])
        self.assertEqual(h["incidents"],[])

    def test_functional_roles_distinguish_inventory_hints_and_reserve_late_zone(self):
        from tests.new_domain.check_ha_bundle import household
        self.client.home=raw=household()
        states={row["entity_id"]:row for row in raw["states"]}
        entities={row["entity_id"]:row for row in raw["entities"]}
        states["binary_sensor.p12"]["state"]="unavailable"
        def add(eid,tags,state,attrs,number,platform):
            row=dict(entity_id=eid,id=f"{number:032x}",labels=tags,area_id=tags[0],
                     platform=platform,unique_id=f"fixture-{number}",hidden_by=None,disabled_by=None)
            raw["entities"].append(row);raw["states"].append(dict(entity_id=eid,state=state,attributes=attrs))
            return "registry:"+row["id"]
        # A dense inventory-only set in an early zone must not hide a
        # qualified late-zone anchor or monopolize all detail cards.
        optional=[]
        for i in range(80):
            optional.append(add(f"sensor.optional_{i}",["z00"],"unavailable",{},8100+i,"fixture_sensor"))
        shared=add("binary_sensor.shared_source",["z00","z01"],"unavailable",{"device_class":"motion"},8201,"hue")
        dormant=add("binary_sensor.dormant_source",["z00"],"unavailable",{"device_class":"motion"},8202,"hue")
        add("automation.dormant",["z00"],"off",{"id":"fixture-dormant"},8203,"automation")
        self.client.rules={
            "automation.evening":{"id":"a1","triggers":[{"trigger":"state","entity_id":"binary_sensor.shared_source","to":"on"}],
                                  "actions":[{"action":"light.turn_on","target":{"entity_id":"light.wall"}}]},
            "automation.dormant":{"id":"fixture-dormant","triggers":[{"trigger":"state","entity_id":"binary_sensor.dormant_source","to":"on"}],
                                  "actions":[{"action":"light.turn_on","target":{"entity_id":"light.wall"}}]}}
        h=self.health()
        self.assertTrue(h["stream_valid"])
        self.assertGreater(h["incident_total"],64)
        self.assertTrue(h["truncated"])
        self.assertEqual(len(h["incidents"]),64)
        self.assertEqual(h["summary"]["functional_notice_count"]+h["summary"]["inventory_notice_count"],h["incident_total"])
        self.assertGreaterEqual(h["summary"]["inventory_notice_count"],81)
        summary={z["zone_id"]:z for z in h["zones"]}
        zid=lambda i:"ha-zone-"+entities[f"binary_sensor.p{i}"]["id"]
        by_id={i["member_id"]:i for i in h["incidents"]}
        self.assertEqual(by_id[shared]["zone_relevance"],{zid(0):"configured_path",zid(1):"inventory_only"})
        late="registry:"+entities["binary_sensor.p12"]["id"]
        self.assertEqual(by_id[late]["relevance"],"configured_reference")
        self.assertGreater(summary[zid(12)]["detail_count"],0)
        self.assertGreaterEqual(summary[zid(0)]["inventory_notice_count"],81)
        self.assertTrue(summary[zid(0)]["detail_truncated"])
        if dormant in by_id:
            self.assertEqual(by_id[dormant]["relevance"],"inventory_only")
        self.assertEqual(len({n["incident_id"] for n in h["incidents"]}),64)
        self.assertEqual(self.client.writes,[])

    def test_direct_native_anchor_has_no_group_source_roster_yet_area_reference_stays_relevant(self):
        self.client.home["areas"][0]["labels"]=["Flur"]
        for row in self.client.home["entities"]:
            if row["entity_id"]=="sensor.temp":
                row.update(platform="fixture_temp",unique_id="fixture-native-temp")
            elif row["entity_id"]=="binary_sensor.anchor":
                row.update(platform="template",unique_id="fixture-native-anchor")
        self.states["sensor.temp"]["last_reported"]="2027-01-02T10:00:00Z"
        q=self.call("/snapshot")
        h=self.health(q)
        self.assertTrue(h["stream_valid"])
        self.assertEqual(h["summary"]["functional_notice_count"],1)
        self.assertEqual(h["incidents"][0]["member_id"],"registry:"+"2"*32)
        self.assertEqual(h["incidents"][0]["relevance"],"configured_reference")

    def test_owner_demotion_retires_only_old_health_reader_on_existing_events(self):
        old=self.call("/snapshot")
        self.assertIn("health",old["rows"])
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.client.commands.clear()
        q=self.call("/events",{"ref":old["layout_ref"]})
        self.assertEqual(q["status"],"selection_expired")
        self.assertEqual([m["type"] for m in self.client.commands],["config/auth/list"])
        self.assertTrue(self.app.layouts[stock.USER].health_revoked)
        fresh=self.call("/snapshot")
        self.assertEqual(fresh["status"],"supplied")
        self.assertNotIn("health",fresh["rows"])
        self.client.commands.clear()
        self.assertEqual(self.call("/events",{"ref":fresh["layout_ref"]})["status"],"events")
        self.assertEqual([m["type"] for m in self.client.commands],["config/auth/list","config/auth/list"])
        self.assertEqual(self.client.writes,[])

    def test_owner_demotion_on_existing_final_auth_check_retires_health_reader(self):
        old=self.call("/snapshot")
        with patch.object(ha_gateway.Link,"human",side_effect=[True,False]) as human:
            q=self.call("/events",{"ref":old["layout_ref"]})
        self.assertEqual(q["status"],"selection_expired")
        self.assertEqual(human.call_count,2)
        self.assertTrue(self.app.layouts[stock.USER].health_revoked)
        self.assertEqual(self.client.writes,[])

    def test_complete_revocation_does_not_leave_old_health_ref_usable_after_regrant(self):
        old=self.call("/snapshot")
        self.client.users[0]["is_active"]=False
        self.assertEqual(self.call("/events",{"ref":old["layout_ref"]})["status"],"admin_required")
        self.assertTrue(self.app.layouts[stock.USER].health_revoked)
        self.client.users[0]["is_active"]=True
        self.assertEqual(self.call("/events",{"ref":old["layout_ref"]})["status"],"selection_expired")
        fresh=self.call("/snapshot")
        self.assertIn("health",fresh["rows"])
        with patch.object(ha_gateway.Link,"human",side_effect=[True,ha_gateway.Problem("admin_required")]) as human:
            q=self.call("/events",{"ref":fresh["layout_ref"]})
        self.assertEqual(q["status"],"admin_required")
        self.assertEqual(human.call_count,2)
        self.assertTrue(self.app.layouts[stock.USER].health_revoked)
        self.assertEqual(self.call("/events",{"ref":fresh["layout_ref"]})["status"],"selection_expired")
        self.assertEqual(self.client.writes,[])

    def test_observed_authority_loss_retires_all_owner_health_windows_of_same_user(self):
        a=self.app.snapshot(stock.USER,scope="health-a")
        b=self.app.snapshot(stock.USER,scope="health-b")
        self.assertIn("health",a["rows"]);self.assertIn("health",b["rows"])
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        with self.assertRaisesRegex(ha_gateway.Problem,"selection_expired"):
            self.app.workspace(stock.USER,"health-a","/events",{"ref":a["layout_ref"]})
        self.assertTrue(self.app.layouts[stock.USER].health_revoked)
        self.client.users[0].update(is_owner=True,group_ids=[])
        with self.assertRaisesRegex(ha_gateway.Problem,"selection_expired"):
            self.app.workspace(stock.USER,"health-b","/events",{"ref":b["layout_ref"]})
        fresh=self.app.snapshot(stock.USER,scope="health-b")
        self.assertIn("health",fresh["rows"])
        self.assertEqual(self.app.workspace(stock.USER,"health-b","/events",{"ref":fresh["layout_ref"]})["status"],"events")

    def test_authority_observed_in_third_window_and_unscoped_events_also_retires_owner_health(self):
        for method in ("snapshot","events"):
            a=self.app.snapshot(stock.USER,scope="health-a")
            b=self.app.snapshot(stock.USER,scope="health-b")
            self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
            if method=="snapshot":
                c=self.app.snapshot(stock.USER,scope="health-c")
                self.assertNotIn("health",c["rows"])
                self.assertEqual(self.app.workspace(stock.USER,"health-c","/events",{"ref":c["layout_ref"]})["status"],"events")
            else:
                self.assertEqual(self.app.workspace(stock.USER,"health-c","/events",{})["status"],"events")
            self.client.users[0].update(is_owner=True,group_ids=[])
            for label,old in (("health-a",a),("health-b",b)):
                with self.assertRaisesRegex(ha_gateway.Problem,"selection_expired"):
                    self.app.workspace(stock.USER,label,"/events",{"ref":old["layout_ref"]})

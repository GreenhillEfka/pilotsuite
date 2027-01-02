"""One real InstalledApp handler, explicit dashboard read and refusal lifecycle."""
import json
import unittest
from time import monotonic
from pathlib import Path
from unittest.mock import patch
from tests import test_dashboard_rooms as stock
from tests.new_domain import test_app_access as app
from tests.fixture_dashboard_rooms import ROOT, make


class DashboardPilotGuard(unittest.TestCase):
    def setUp(self):
        self.f=stock.DashboardService()
        self.f.setUp()
        self.addCleanup(self.f.doCleanups)
        self.call=self.f.request
        self.client=self.f.client
        self.app=self.f.access.app
        self.payload=dict(self.f.payload)
        self.user=app.USER
        self.pair=self.payload["zone_id"],self.payload["label_id"]

    def exit(self,body=None):
        return self.call("/zone-services",dict(body or self.payload,mode="room-pilot-exit"))

    def fresh(self,win="a"):
        snap=self.call("/snapshot",extra={"X-PilotSuite-Window":win*32})
        self.assertEqual(snap["status"],"supplied",snap)
        return snap

    def fake_ticket(self):
        # The exact stock pending shape; a new multiroom path is separately
        # denied by the light-competition guard before pilot selection.
        fields=dict(self.payload,when="left",target="light.target_z00_0",action="light.turn_off",
                    minutes=5,lux=None,below=None)
        fields.pop("mode")
        from ha_gateway import digest
        self.app.rules.pending[self.user]=("fixture-old-ticket",digest([self.user,app.PREFIX]),monotonic()+120,fields,"proof")
        return fields

    def assert_locked(self,snap=None):
        self.assertEqual(self.app._room_pilots[self.user],self.pair)
        if snap:
            self.assertEqual(snap["rows"]["room_pilot_zones"],[dict(zone_id=self.pair[0],label_id=self.pair[1])])
        self.assertEqual(self.call("/rule-create",dict(ticket="fixture-old-ticket"))["status"],"expired")
        body=dict(self.payload,when="left",target="light.target_z00_0",action="light.turn_off",
                  minutes=5,lux=None,below=None)
        body.pop("mode")
        if snap:body["ref"]=snap["layout_ref"]
        self.assertEqual(self.call("/rule-preview",body)["status"],"room_pilot_read_only")
        self.assertFalse(self.client.writes)

    def test_exact_intent_before_native_read_and_new_snapshot_afterward(self):
        self.fake_ticket()
        original=self.client.send
        observed=[]
        def at_dashboard(raw):
            m=json.loads(raw)
            if m["type"]=="lovelace/config":
                observed.append((self.app._room_pilots.get(self.user),self.app.rules.pending.get(self.user)))
            return original(raw)
        self.client.send=at_dashboard
        p=self.call("/zone-services",self.payload)
        self.assertEqual(p["status"],"zone-services",p)
        self.assertTrue(p["room_pilot_active"])
        self.assertNotIn("_dashboard_room_identities",p)
        self.assertNotIn("_dashboard_room_identities",self.f.snap["rows"])
        self.assertTrue(self.app.layouts[self.user].dashboard_room_identities)
        self.assertEqual(observed,[(self.pair,None)])
        self.assertEqual(self.f.dashboard_reads,[ROOT])
        snap=self.fresh()
        self.assert_locked(snap)
        self.assertEqual(self.f.dashboard_reads,[ROOT]) # no dashboard poll
        self.assertEqual(self.exit(dict(self.payload,ref=snap["layout_ref"]))["status"],"room-pilot-exited")
        self.assertEqual(self.call("/rule-create",dict(ticket="fixture-old-ticket"))["status"],"expired")
        self.assertFalse(self.client.writes)

    def test_unavailable_dashboard_still_denies_until_explicit_exit(self):
        self.fake_ticket()
        original=self.client.send
        reads=[]
        def unavailable(raw):
            m=json.loads(raw)
            if m["type"]!="lovelace/config":return original(raw)
            reads.append(m["url_path"])
            self.client.pending=dict(type="result",success=False,id=m["id"])
        self.client.send=unavailable
        got=self.call("/zone-services",self.payload)
        self.assertEqual(got["status"],"zone-services",got)
        self.assertIsNone(got["room_structure"])
        self.assertIs(got["room_pilot_active"],True)
        self.assertEqual(reads,[ROOT])
        snap=self.fresh()
        self.assert_locked(snap)
        self.assertEqual(self.exit(dict(self.payload,ref=snap["layout_ref"]))["status"],"room-pilot-exited")
        self.assertFalse(self.client.writes)

    def test_native_scope_change_during_read_no_structure_but_marker_remains(self):
        self.fake_ticket()
        send=self.client.send
        def drift(raw):
            m=json.loads(raw)
            ret=send(raw)
            if m["type"]=="lovelace/config":
                self.app.events._invalidate()
            return ret
        self.client.send=drift
        got=self.call("/zone-services",self.payload)
        self.assertEqual(got["status"],"selection_expired",got)
        self.assertNotIn("room_structure",got)
        self.assertEqual(self.f.dashboard_reads,[ROOT])
        snap=self.fresh()
        self.assert_locked(snap)
        self.assertEqual(self.exit(dict(self.payload,ref=snap["layout_ref"]))["status"],"room-pilot-exited")
        self.assertFalse(self.client.writes)

    def test_native_owner_withdrawal_during_read_does_not_restore_tickets(self):
        self.fake_ticket()
        self.f.withdraw=True
        got=self.call("/zone-services",self.payload)
        self.assertIn(got["status"],("owner_required","selection_expired"))
        self.assertNotIn("room_structure",got)
        self.assertNotIn(self.user,self.app.rules.pending)
        denied=self.fresh()
        self.assertNotIn("room_pilot_zones",denied["rows"])
        self.assertEqual(self.exit(dict(self.payload,ref=denied["layout_ref"]))["status"],"owner_required")
        self.client.users[0].update(is_owner=True,group_ids=[])
        fresh=self.fresh("b")
        self.assert_locked(fresh)
        self.assertEqual(self.exit(dict(self.payload,ref=fresh["layout_ref"]))["status"],"room-pilot-exited")
        self.assertEqual(self.call("/rule-create",dict(ticket="fixture-old-ticket"))["status"],"expired")
        self.assertEqual(self.f.dashboard_reads,[ROOT])
        self.assertFalse(self.client.writes)

    def test_mid_snapshot_owner_regrant_never_qualifies_old_room_inventory(self):
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        send=self.client.send
        seen=[]
        def regrant(raw):
            m=json.loads(raw)
            ret=send(raw)
            if m["type"]=="config/auth/list":
                seen.append(m["type"])
                if len(seen)==1:
                    # Replace list, so the first reply retains nonowner
                    # authority; the second genuinely sees an Owner.
                    self.client.users=[dict(self.client.users[0],is_owner=True,group_ids=[])]
            return ret
        self.client.send=regrant
        got=self.fresh()
        self.assertGreaterEqual(len(seen),2)
        self.assertNotIn("room_projection",got["rows"])
        self.assertNotIn("room_pilot_candidates",got["rows"])
        again=self.fresh("b")
        self.assertIn("room_projection",again["rows"])
        self.assertIn("room_pilot_candidates",again["rows"])
        self.assertFalse(self.f.dashboard_reads or self.client.writes)

    def test_snapshot_structure_race_withholds_projection_and_candidates_but_refusal_survives(self):
        p=self.call("/zone-services",self.payload)
        self.assertIs(p.get("room_pilot_active"),True)
        old=self.app.styx.public
        def drift():
            self.app.events._invalidate()
            return old()
        with patch.object(self.app.styx,"public",side_effect=drift):
            got=self.fresh()
        self.assertNotIn("room_projection",got["rows"])
        self.assertNotIn("room_pilot_candidates",got["rows"])
        self.assertEqual(self.app._room_pilots[self.user],self.pair)
        self.assertEqual(self.exit(dict(self.payload,ref=got["layout_ref"]))["status"],"selection_expired")
        again=self.fresh("b")
        self.assert_locked(again)
        self.assertEqual(self.exit(dict(self.payload,ref=again["layout_ref"]))["status"],"room-pilot-exited")
        self.assertEqual(self.f.dashboard_reads,[ROOT])
        self.assertFalse(self.client.writes)

    def test_public_contract_has_exact_nonwriting_exit_and_marker(self):
        from jsonschema import Draft202012Validator
        spec=json.loads((Path(__file__).parent.parent/"pilotsuite/web/ingress-openapi.json").read_text())
        route=spec["paths"]["/zone-services"]["post"]
        req=Draft202012Validator(route["requestBody"]["content"]["application/json"]["schema"])
        response=Draft202012Validator(route["responses"]["200"]["content"]["application/json"]["schema"])
        active=self.call("/zone-services",self.payload)
        req.validate(self.payload)
        response.validate(active)
        exit_payload=dict(self.payload,mode="room-pilot-exit")
        req.validate(exit_payload)
        self.assertFalse(req.is_valid(dict(exit_payload,selected="arbitrary")))
        exited=self.call("/zone-services",exit_payload)
        response.validate(exited)
        self.assertFalse(response.is_valid(dict(exited,room_pilot_active=True)))
        self.assertFalse(response.is_valid(dict(exited,write_supported=True)))
        self.assertFalse(self.client.writes)


if __name__=="__main__":
    unittest.main()

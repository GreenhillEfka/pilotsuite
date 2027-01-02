"""Simulated native area reference comparison. No network or device actions."""
from copy import deepcopy
import sys
import unittest
from unittest.mock import patch
from tests import test_alpha200_climate_reference as stock
import ha_reference_roles as roles
import ha_user_data as ha

class Alternatives(unittest.TestCase):
    stamp=stock.ClimateReference.stamp
    add=stock.ClimateReference.add
    row=stock.ClimateReference.row
    state=stock.ClimateReference.state
    open=stock.ClimateReference.open
    request=stock.ClimateReference.request
    preview=stock.ClimateReference.preview

    def setUp(self):
        stock.ClimateReference.setUp(self)
        # Explicit independent physical identity for both local temperatures.
        for eid,n in (("sensor.temp",1),("sensor.temp2",2),("sensor.humidity",3)):
            this=self.row(eid)
            did=f"station-{n}"
            this.update(device_id=did)
            self.raw["devices"].append(dict(id=did,identifiers=[["fixture",did]],connections=[],
                labels=["Flur"],area_id="test",hidden_by=None,disabled_by=None,entry_type=None))
        self.area["temperature_entity_id"]="sensor.temp"
        self.open()

    def alt(self,role="temperature",*,snapshot=True):
        if snapshot:self.open()
        rows=self.snap["rows"].get("zone_climate_alternatives",[])
        return next((r for r in rows if r["area_id"]=="test" and r["role"]==role),None)

    def test_exact_leaf_role_and_scope_not_first_assignment_ticket(self):
        pair=self.alt()
        self.assertIsNotNone(pair,self.snap["rows"].get("zone_climate_alternatives"))
        self.assertEqual(pair["configured_reference"]["entity_id"],"sensor.temp")
        self.assertEqual([x["entity_id"] for x in pair["candidates"]],["sensor.temp2"])
        self.assertEqual((pair["effect"],pair["consumer_status"],pair["write_supported"]),("draft-only","unknown",False))
        self.assertEqual(self.profile["temperature"],{"status":"configured","candidates":[]})
        c=pair["candidates"][0]
        request=dict(climate_reference=dict(ref=self.snap["layout_ref"],**{k:pair[k] for k in ("zone_id","label_id","area_id","role")},
                    selection=roles.ref(c)),action=dict(action="reference.bind_zone_climate",target={"entity_id":c["entity_id"]},data={}))
        self.assertNotEqual(self.preview(request)["status"],"preview")
        self.assertEqual(self.area["temperature_entity_id"],"sensor.temp")
        self.assertEqual(self.commands,[])
        self.assertFalse(self.c.client.writes)

    def test_existing_group_or_minmax_alt_is_leaf_and_old_group_preserved(self):
        for platform in ("group","min_max"):
            self.row("sensor.mean")["platform"]=platform
            self.area["temperature_entity_id"]="sensor.mean"
            before=deepcopy(self.state("sensor.mean"))
            pair=self.alt()
            self.assertIsNotNone(pair)
            self.assertEqual(pair["configured_reference"]["kind"],"group")
            self.assertEqual(pair["configured_reference"]["source_ids"],["sensor.temp","sensor.temp2"])
            self.assertEqual({x["entity_id"] for x in pair["candidates"]},{"sensor.temp","sensor.temp2"})
            self.assertEqual(self.state("sensor.mean"),before)
            for contradiction in ({"group_members":["sensor.temp"]},{"members":["sensor.temp2"]},{"is_hue_group":True},
                                  {"source_entity_id":"sensor.temp2"}):
                with self.subTest(contradiction=contradiction),patch.dict(self.state("sensor.mean")["attributes"],contradiction):
                    self.assertIsNone(self.alt())
        self.assertFalse(self.commands)

    def test_role_match_rh_and_foreign_units(self):
        self.add("sensor.humidity2","humidity","%",105,state="41")
        station=dict(id="station-4",identifiers=[["fixture","station-4"]],connections=[],
            labels=["Flur"],area_id="test",hidden_by=None,disabled_by=None)
        self.raw["devices"].append(station)
        self.row("sensor.humidity2")["device_id"]="station-4"
        self.area["humidity_entity_id"]="sensor.humidity"
        self.assertEqual([c["entity_id"] for c in self.alt("humidity")["candidates"]],["sensor.humidity2"])
        for attr,value in (("unit_of_measurement","°C"),("device_class","temperature")):
            with patch.dict(self.state("sensor.humidity2")["attributes"],{attr:value}):
                self.assertIsNone(self.alt("humidity"))
        self.assertEqual(self.area["temperature_entity_id"],"sensor.temp")

    def test_direct_and_distinct_physical_native_roles_only(self):
        x=self.row("sensor.temp2")
        a=self.state("sensor.temp2")["attributes"]
        device=next(d for d in self.raw["devices"] if d["id"]=="station-2")
        for dst,change in ((x,{"device_id":None}),(x,{"device_id":"station-1"}),
            (x,{"platform":"template"}),(x,{"area_id":"elsewhere"}),(x,{"labels":["delete"]}),
            (device,{"identifiers":[]}), (device,{"identifiers":[["fixture","station-1"]]}),
            (device,{"entry_type":"service"}),(device,{"hidden_by":"user"}),
            (a,{"group_entities":["sensor.temp"]}),(a,{"group_members":["sensor.temp"]}),
            (a,{"is_group":True}),(a,{"is_hue_group":True}),(x,{"group_members":["sensor.temp"]})):
            with self.subTest(change=change),patch.dict(dst,change):
                self.assertIsNone(self.alt())
        with patch.dict(a,{"is_group":False,"is_hue_group":False}):
            self.assertIsNotNone(self.alt())
        # An unrelated *non-zone* label is not a foreign zone. Inherited
        # exact Flur device label remains sufficient in this fixture.
        with patch.dict(x,{"labels":["unrelated"]}):
            self.assertIsNotNone(self.alt())
        with patch.dict(device,{"labels":[]}):
            with patch.dict(x,{"labels":[]}):
                self.assertIsNone(self.alt())

    def test_no_guess_at_invalid_values_or_wrong_role(self):
        for dst,change in (
            (self.state("sensor.temp"),{"state":"unavailable"}),
            (self.state("sensor.temp2"),{"state":"unknown"}),
            (self.state("sensor.temp2"),{"last_updated":self.stamp(-20000)}),
            (self.state("sensor.temp2"),{"state":"-300"}),
            (self.state("sensor.temp2")["attributes"],{"unit_of_measurement":"°F"}),
            (self.state("sensor.temp2")["attributes"],{"restored":True}),
            (self.state("sensor.temp")["attributes"],{"assumed_state":True}),
            (self.area,{"temperature_entity_id":"sensor.absent"}),
            (self.area,{"temperature_entity_id":None})):
            with self.subTest(change=change),patch.dict(dst,change):
                self.assertIsNone(self.alt())
        self.assertFalse(self.commands)

    def test_prior_current_census_and_old_identity_drift(self):
        before=deepcopy(self.raw)
        def rows():return roles.stable_climate_alternatives(before,self.raw,ha.narrow(before,"habitus_zone"),
            ha.narrow(self.raw,"habitus_zone"),"habitus_zone")
        self.assertTrue(rows())
        with patch.dict(self.row("sensor.temp2"),{"unique_id":"changed"}):
            self.assertFalse(rows())
        with patch.dict(self.row("sensor.temp"),{"unique_id":"changed"}):
            self.assertFalse(rows())
        with patch.dict(self.area,{"temperature_entity_id":"sensor.temp2"}):
            self.assertFalse(rows())
        # Fresh measurement value may change, identity does not.
        with patch.dict(self.state("sensor.temp2"),{"state":"21.2"}):
            self.assertTrue(rows())

    def test_nonowner_and_lost_structure_never_receive_alternatives(self):
        r=self.c.request("/snapshot",group="system-users")
        self.assertNotIn("zone_climate_alternatives",r.get("rows",{}))
        app=self.c.app; original=app.styx.public
        def disconnect():
            result=original();app.events.lost();return result
        with patch.object(app.styx,"public",disconnect):
            r=self.c.request("/snapshot")
        self.assertNotIn("zone_climate_alternatives",r.get("rows",{}))
        self.assertFalse(self.commands)

if __name__=="__main__":
    names=[n for n in Alternatives.__dict__ if n.startswith("test_")]
    result=unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite(Alternatives(n) for n in names))
    sys.exit(not result.wasSuccessful())

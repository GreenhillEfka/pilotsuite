"""Negative light writer gate only for evidenced multiroom/cross-room links."""
from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch
from tests.new_domain import test_app_access as stock


class MultiroomGuard(TestCase):
    def fixture(self):
        f=stock.RuleTests()
        f.setUp()
        self.addCleanup(f.doCleanups)
        return f

    def add(self,f,eid,area,*,state="on",kind=None,unit=None,labels=None,device_id=None):
        raw=f.client.home
        entity=dict(entity_id=eid,id=f'{90000+len(raw["entities"]):032x}',
                    unique_id=f"fixture-{len(raw['entities'])}",platform="fixture",
                    labels=["z00"] if labels is None else labels,area_id=area,device_id=device_id,
                    hidden_by=None,disabled_by=None)
        if kind:entity["device_class"]=kind
        raw["entities"].append(entity)
        if state is not None:
            attrs={}
            if kind:attrs["device_class"]=kind
            if unit:attrs["unit_of_measurement"]=unit
            raw["states"].append(dict(entity_id=eid,state=state,attributes=attrs))

    def spec(self,f,**changes):
        snap=f.call("/snapshot")
        return dict(f.spec,ref=snap["layout_ref"],target="light.wall",action="light.turn_on",lux="sensor.lux",below=25,**changes)

    def test_confirmed_two_rooms_even_registry_only_and_inherited_device(self):
        for kind in ("light","motion","temperature","device","shared"):
            with self.subTest(kind=kind):
                f=self.fixture()
                if kind=="temperature":
                    self.add(f,"sensor.extra", "child_0_0",state=None,kind="temperature")
                elif kind=="motion":
                    self.add(f,"binary_sensor.extra","child_0_0",state=None,kind="motion")
                elif kind=="device":
                    f.client.home["devices"].append(dict(id="fixture-device",labels=["z00"],area_id="child_0_0",hidden_by=None,disabled_by=None))
                    self.add(f,"light.extra",None,state=None,labels=[],device_id="fixture-device")
                else:
                    if kind=="shared":
                        area=next(a for a in f.client.home["areas"] if a["area_id"]=="child_0_0")
                        area["labels"].append("z01")
                    self.add(f,"light.extra","child_0_0",state=None)
                p=f.call("/rule-preview",self.spec(f))
                self.assertEqual(p["status"],"rule_area_unresolved",p)
                self.assertEqual(f.posts,[])
                self.assertEqual(f.client.writes,[])

    def test_empty_technical_areas_and_roles_not_second_physical_room(self):
        f=self.fixture()
        for i in range(8):
            f.client.home["areas"].append(dict(area_id=f"empty_fixture_{i}",labels=["z00","role_fixture"]))
        self.add(f,"sensor.diagnostic","empty_fixture_0",state="1",kind="power",unit="W")
        p=f.call("/rule-preview",self.spec(f))
        self.assertEqual(p["status"],"rule_preview",p)
        self.assertEqual(f.posts,[])
        self.assertEqual(f.client.writes,[])

    def test_existing_minutes_only_positive_but_new_cross_room_lux_stops(self):
        f=self.fixture()
        p=f.call("/rule-preview",self.spec(f))
        self.assertEqual(p["status"],"rule_preview",p)
        self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_created")
        uid=p["rule_id"];old=deepcopy(f.db[uid])
        self.add(f,"sensor.extra","child_0_0",state="3",kind="illuminance",unit="lx")
        snap=f.call("/snapshot")
        edit=dict(entity_id="automation.fresh",revision=snap["rows"]["programs"]["automation.fresh"]["revision"])
        req=dict(self.spec(f),edit=edit,lux="sensor.extra")
        self.assertEqual(f.call("/rule-preview",req)["status"],"rule_area_unresolved")
        req=dict(self.spec(f),edit=edit,minutes=5)
        p=f.call("/rule-preview",req)
        self.assertEqual(p["status"],"rule_preview",p)
        edits=[]
        def save(key,uid2,config=None):
            if config is not None:
                self.assertEqual(uid2,uid);edits.append(uid2)
                f.db[uid]=f.client.rules["automation.fresh"]=dict(config,id=uid)
            return f.db.get(uid2)
        with patch("ha_rules.config_request",side_effect=save):
            self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"],edit=True))["status"],"rule_updated")
        self.assertEqual(edits,[uid])
        self.assertEqual(f.db[uid]["conditions"],old["conditions"])
        self.assertEqual(f.db[uid]["actions"],old["actions"])
        self.assertEqual(f.posts,[uid])
        self.assertEqual(f.client.writes,[])

    def test_second_area_before_confirmation_or_after_label_cannot_confirm_new_rule(self):
        for late in (False,True):
            f=self.fixture()
            p=f.call("/rule-preview",self.spec(f));self.assertEqual(p["status"],"rule_preview")
            if not late:
                self.add(f,"light.extra","child_0_0",state=None)
            else:
                previous=f.client.send
                import json
                def drift(raw):
                    msg=json.loads(raw)
                    result=previous(raw)
                    if msg["type"]=="config/entity_registry/update":
                        # The stock fake applies the label to the last row;
                        # insert the second room only after that assignment.
                        self.add(f,"light.extra","child_0_0",state=None)
                    return result
                f.client.send=drift
            res=f.call("/rule-create",dict(ticket=p["ticket"]))
            self.assertEqual(res["status"],"rule_saved_unverified" if late else "rule_area_unresolved")
            self.assertEqual(len(f.posts),int(late))
            self.assertEqual(f.client.writes,[])
            self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"]))["status"],"expired")
            if late:
                self.assertFalse((f.access.app.rules.directory/p["rule_id"]).exists())
                snap=f.call("/snapshot")
                self.assertFalse(snap["rows"]["programs"].get("automation.fresh",{}).get("managed",False))

    def test_native_technical_environmental_readers_not_extra_room_evidence(self):
        for category in ("diagnostic","config"):
            for state in (None,"20"):
                f=self.fixture()
                self.add(f,"sensor.technical","child_0_0",state=state,kind="temperature",unit="°C")
                next(r for r in f.client.home["entities"] if r["entity_id"]=="sensor.technical")["entity_category"]=category
                snap=f.call("/snapshot")
                if state is not None:
                    r=next(r for r in snap["rows"]["entities"] if r["entity_id"]=="sensor.technical")
                    self.assertEqual(r["entity_category"],category)
                p=f.call("/rule-preview",self.spec(f))
                self.assertEqual(p["status"],"rule_preview",p)
                self.assertEqual(f.posts,[])
                self.assertEqual(f.client.writes,[])

    def test_explicit_foreign_diagnostic_lux_and_motion_still_deny(self):
        for kind in ("illuminance","motion"):
            f=self.fixture()
            eid="sensor.technical_lux" if kind=="illuminance" else "binary_sensor.technical_motion"
            self.add(f,eid,"child_0_0",state="15" if kind=="illuminance" else "on",kind=kind,unit="lx" if kind=="illuminance" else None)
            next(r for r in f.client.home["entities"] if r["entity_id"]==eid)["entity_category"]="diagnostic"
            req=self.spec(f)
            if kind=="illuminance":req["lux"]=eid
            self.assertEqual(f.call("/rule-preview",req)["status"],"rule_area_unresolved")
            self.assertEqual(f.posts,[]);self.assertEqual(f.client.writes,[])

"""Simulated native area configuration only, no service call or real device."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from unittest import TestCase
import json
from tests.new_domain import test_app_access as stock
import ha_reference_roles as roles

class ClimateReference(TestCase):
    def setUp(self):
        c=self.c=stock.AppAccess();c.setUp();self.addCleanup(c.doCleanups)
        r=self.raw=c.client.home
        self.area=r["areas"][0]
        self.area.update(labels=["Flur"],temperature_entity_id=None,humidity_entity_id=None,
                         name="Fictional area")
        a=r["entities"][0]
        a.update(platform="template",unique_id="anchor-fixture",hidden_by=None,disabled_by=None)
        t=r["entities"][1]
        t.update(platform="fixture",unique_id="temp-fixture",hidden_by=None,disabled_by=None)
        self.temp=t
        self.ts=self.state("sensor.temp")
        self.ts.update(state="20.5",last_updated=self.stamp(-20))
        self.ts["attributes"].update(device_class="temperature",unit_of_measurement="°C")
        self.add("sensor.temp2","temperature","°C",100,state="21.0")
        self.add("sensor.humidity","humidity","%",101,state="40")
        self.add("sensor.mean","temperature","°C",102,state="20.7",platform="group",
                 entity_id=["sensor.temp","sensor.temp2"])
        self.commands=[];self.ack=lambda d:d;self.effect=lambda:None
        prior=c.client.send
        def send(raw):
            m=json.loads(raw)
            if m["type"]!="config/area_registry/update":
                return prior(raw)
            c.client.commands.append(dict(m));self.commands.append(dict(m))
            self.assertEqual(m["area_id"],self.area["area_id"])
            fields=set(m)-{"id","type","area_id"}
            self.assertEqual(len(fields),1)
            field,=fields
            self.assertIn(field,roles.CLIMATE_AREA_FIELDS.values())
            self.area[field]=m[field]
            self.area["modified_at"]="fictional-after"
            answer=self.ack(deepcopy(self.area))
            self.effect()
            c.client.pending=dict(type="result",success=True,id=m["id"],result=answer)
        c.client.send=send
        self.open()

    def stamp(self,seconds=0):
        return (datetime.now(timezone.utc)+timedelta(seconds=seconds)).isoformat()

    def add(self,eid,kind,unit,idx,*,state,platform="fixture",**attrs):
        self.raw["entities"].append(dict(id=f"{idx:032x}",entity_id=eid,platform=platform,unique_id=f"fixture-{idx}",
                    labels=["Flur"],area_id="test",hidden_by=None,disabled_by=None))
        self.raw["states"].append(dict(entity_id=eid,state=state,last_updated=self.stamp(-5),
                    attributes=dict(device_class=kind,unit_of_measurement=unit,**attrs)))

    def state(self,eid):
        return next(r for r in self.raw["states"] if r["entity_id"]==eid)

    def row(self,eid):
        return next(r for r in self.raw["entities"] if r["entity_id"]==eid)

    def open(self):
        self.snap=self.c.request("/snapshot")
        self.assertEqual(self.snap["status"],"supplied",self.snap)
        self.profiles=self.snap["rows"].get("zone_climate_references",[])
        self.profile=next((r for r in self.profiles if r["area_id"]=="test"),None)
        return self.profile

    def request(self,kind="temperature",eid="sensor.temp"):
        record=next((r for r in self.profile[kind]["candidates"] if r["entity_id"]==eid),None)
        if not record:return None
        return dict(climate_reference=dict(ref=self.snap["layout_ref"],
                            **{k:self.profile[k] for k in ("zone_id","label_id","area_id")},
                            role=kind,selection=roles.ref(record)),
                    action=dict(action="reference.bind_zone_climate",target={"entity_id":eid},data={}))

    def preview(self,request):
        return self.c.request("/preview",request)

    def ticket(self,kind="temperature",eid="sensor.temp"):
        body=self.request(kind,eid)
        self.assertIsNotNone(body,self.profile)
        a=self.preview(body)
        self.assertEqual(a["status"],"preview",a)
        self.assertEqual(a["climate_reference"],body["climate_reference"])
        self.assertTrue(a["other_consumers_unknown"])
        return dict(action=body["action"],ticket=a["ticket"])

    def execute(self,ticket):
        return self.c.request("/execute",ticket)

    def names(self,kind="temperature"):
        return {r["entity_id"] for r in self.profile[kind]["candidates"]}

    def test_exact_native_first_assignment_and_fresh_reopen(self):
        for role,eid in (("temperature","sensor.mean"),("humidity","sensor.humidity")):
            before=deepcopy(self.area)
            refs=self.profile[role]
            self.assertEqual(refs["status"],"unbound")
            if role=="temperature":
                mean=next(c for c in refs["candidates"] if c["entity_id"]==eid)
                self.assertEqual((mean["kind"],mean["source_ids"]),("group",["sensor.temp","sensor.temp2"]))
            ticket=self.ticket(role,eid)
            result=self.execute(ticket)
            self.assertEqual(result["status"],"completed",result)
            self.assertFalse(result["rule_definition_changed"])
            self.assertEqual(result["reference_saved"]["area_id"],"test")
            self.assertEqual(result["reference_saved"]["role"],role)
            self.assertEqual(result["reference_saved"]["entity_id"],eid)
            field=roles.CLIMATE_AREA_FIELDS[role]
            self.assertEqual(self.area,dict(before,modified_at="fictional-after",**{field:eid}))
            self.assertEqual(self.execute(ticket)["status"],"expired")
            self.open()
            self.assertEqual(self.profile[role],dict(status="configured",candidates=[]))
            public=next(r for r in self.snap["rows"]["areas"] if r["area_id"]=="test")
            self.assertEqual(public[field],eid)
        self.assertEqual(len(self.commands),2)
        self.assertFalse(self.c.client.writes)
        prior=self.c.app
        self.c.app=stock.gateway.InstalledApp({},prior.folder,"synthetic")
        self.open()
        self.assertEqual([self.profile[k]["status"] for k in roles.CLIMATE_AREA_FIELDS],["configured","configured"])

    def test_existing_or_missing_field_never_replaced(self):
        body=self.request()
        for present in (True,False):
            if present:self.area["temperature_entity_id"]="sensor.temp2"
            else:self.area.pop("temperature_entity_id")
            self.open()
            self.assertNotEqual(self.profile["temperature"]["status"],"unbound")
            self.assertFalse(self.profile["temperature"]["candidates"])
            self.assertNotEqual(self.preview(body)["status"],"preview")
        self.assertEqual(self.commands,[])

    def test_role_source_and_area_scoped_before_and_after_ticket(self):
        for obj,changes,kind,eid in (
            (self.temp,{"unique_id":"replacement"},"temperature","sensor.temp"),
            (self.temp,{"area_id":"elsewhere"},"temperature","sensor.temp"),
            (self.ts,{"state":"unavailable"},"temperature","sensor.temp"),
            (self.ts,{"last_updated":self.stamp(-20000)},"temperature","sensor.temp"),
            (self.area,{"temperature_entity_id":"sensor.temp2"},"temperature","sensor.temp"),
            (self.state("sensor.mean")["attributes"],{"entity_id":["sensor.temp","sensor.humidity"]},"temperature","sensor.mean"),
            (self.row("sensor.temp2"),{"hidden_by":"user"},"temperature","sensor.mean"),
        ):
            self.open()
            p=self.ticket(kind,eid)
            old=deepcopy(obj);obj.update(changes)
            self.assertNotEqual(self.execute(p)["status"],"completed",(changes,eid))
            obj.clear();obj.update(old)
        self.assertFalse(self.commands)

    def test_bad_native_ack_or_changed_source_after_write_is_uncertain(self):
        for mutate_ack in (True,False):
            self.open()
            p=self.ticket()
            if mutate_ack:self.ack=lambda row:dict(row,temperature_entity_id="sensor.temp2")
            else:self.effect=lambda:self.temp.update(unique_id="after")
            self.assertEqual(self.execute(p)["status"],"uncertain")
            self.assertEqual(self.execute(p)["status"],"expired")
            self.area["temperature_entity_id"]=None
            self.ack=lambda d:d
        self.assertEqual(len(self.commands),2)
        self.assertFalse(self.c.client.writes)

    def test_group_not_offered_when_members_wrong_area_type_or_missing(self):
        for changes in ({"entity_id":["sensor.temp","sensor.humidity"]},
                        {"entity_id":["sensor.temp","sensor.temp"]},
                        {"entity_id":["sensor.temp","sensor.missing"]},
                        {"entity_id":["sensor.temp","sensor.mean"]}):
            a=self.state("sensor.mean")["attributes"]
            old=deepcopy(a);a.update(changes);self.open()
            self.assertEqual(self.names(),{"sensor.temp","sensor.temp2"})
            a.clear();a.update(old)
        self.row("sensor.temp2")["labels"]=["unrelated"]
        self.open()
        self.assertEqual(self.names(),{"sensor.temp"})
        self.assertFalse(self.commands)

    def test_owner_scope_and_action_required(self):
        body=self.request()
        for patch in (dict(area_id="elsewhere"),dict(role="humidity"),
                      dict(selection=dict(body["climate_reference"]["selection"],entity_id="sensor.humidity"))):
            test=deepcopy(body);test["climate_reference"].update(patch)
            self.assertNotEqual(self.preview(test)["status"],"preview",patch)
        bad=deepcopy(body);bad["action"]["data"]={"temperature_entity_id":"sensor.temp"}
        self.assertNotEqual(self.preview(bad)["status"],"preview")
        self.assertNotEqual(self.c.request("/preview",body,group="system-users")["status"],"preview")
        self.assertFalse(self.commands)

    def labelled_station(self, *, tags=("Flur",), direct=(), area=None):
        self.temp.update(device_id="fixture-device",labels=list(direct),area_id=area)
        device=dict(id="fixture-device",identifiers=[["fixture","station"]],connections=[],
                    labels=list(tags),area_id="test",hidden_by=None,disabled_by=None)
        self.raw["devices"].append(device)
        return device

    def other_zone(self):
        self.raw["areas"].append(dict(area_id="elsewhere",labels=["unrelated"],
                                      temperature_entity_id=None,humidity_entity_id=None))
        self.raw["entities"].append(dict(id=f"{700:032x}",entity_id="binary_sensor.other_anchor",
                    platform="template",unique_id="anchor-other",labels=["habitus_zone","unrelated"],
                    area_id="elsewhere",hidden_by=None,disabled_by=None))
        self.raw["states"].append(dict(entity_id="binary_sensor.other_anchor",state="on",last_updated=self.stamp(-5),
                    attributes=dict(device_class="occupancy")))

    def test_single_inherited_device_label_first_native_area_binding_without_entity_rename_or_tag(self):
        device=self.labelled_station()
        self.open()
        self.assertIn("sensor.temp",self.names())
        self.assertIn("sensor.mean",self.names())
        self.assertIn("sensor.temp",next(r for r in self.profile["temperature"]["candidates"] if r["entity_id"]=="sensor.mean")["source_ids"])
        entity=deepcopy(self.temp);station=deepcopy(device)
        p=self.ticket(eid="sensor.temp")
        result=self.execute(p)
        self.assertEqual(result["status"],"completed",result)
        self.assertEqual(self.temp,entity)
        self.assertEqual(device,station)
        self.assertEqual(self.area["temperature_entity_id"],"sensor.temp")
        self.assertEqual(self.area["humidity_entity_id"],None)
        self.open()
        self.assertEqual(self.profile["temperature"],dict(status="configured",candidates=[]))
        self.assertEqual(len(self.commands),1)
        self.assertEqual(self.c.client.writes,[])

    def test_inheritance_never_uses_area_alone_foreign_device_shared_zone_or_station_subentity(self):
        self.other_zone()
        device=self.labelled_station()
        self.open();self.assertIn("sensor.temp",self.names())
        for entity_change,device_change in (
                ({},{"labels":[]}), ({},{"labels":["Flur","unrelated"]}),
                ({"labels":["unrelated"]},{}), ({"area_id":"elsewhere"},{}),
                ({},{"area_id":"elsewhere"}), ({},{"disabled_by":"user"}),
                ({},{"hidden_by":"user"}), ({},{"identifiers":[]}),
        ):
            with self.subTest(entity=entity_change,device=device_change):
                first=deepcopy(self.temp);second=deepcopy(device)
                self.temp.update(entity_change);device.update(device_change)
                self.open()
                self.assertNotIn("sensor.temp",self.names())
                self.assertNotIn("sensor.mean",self.names())
                self.temp.clear();self.temp.update(first)
                device.clear();device.update(second)
        # Another child of the very same physical station has a direct
        # foreign zone association. It cannot confer an exclusive inherited
        # zone on the apparently local sibling, even if its own tag is blank.
        self.add("sensor.other_child","temperature","°C",701,state="22")
        self.row("sensor.other_child").update(device_id=device["id"],labels=["unrelated"],area_id="elsewhere")
        self.open()
        self.assertNotIn("sensor.temp",self.names())
        self.assertNotIn("sensor.mean",self.names())
        self.assertFalse(self.commands)
        self.assertEqual(self.c.client.writes,[])

    def test_direct_and_device_label_roles_cannot_change_between_preview_and_confirmation(self):
        device=self.labelled_station()
        self.open()
        for target in ("sensor.temp","sensor.mean"):
            p=self.ticket(eid=target)
            self.temp["labels"]=["Flur"]  # still effective Flur, different authority
            self.assertNotEqual(self.execute(p)["status"],"completed")
            self.temp["labels"]=[]
            self.open()
        self.temp["labels"]=["Flur"];self.open()
        p=self.ticket(eid="sensor.temp")
        self.temp["labels"]=[]
        self.assertNotEqual(self.execute(p)["status"],"completed")
        self.open()
        p=self.ticket(eid="sensor.temp")
        self.ts["attributes"].update(device_class="humidity",unit_of_measurement="%")
        self.assertNotEqual(self.execute(p)["status"],"completed")
        self.assertFalse(self.commands)
        self.assertEqual(self.c.client.writes,[])

    def test_shared_station_after_inherited_preview_or_identity_change_blocks_native_update(self):
        self.other_zone()
        device=self.labelled_station()
        self.open()
        p=self.ticket()
        self.add("sensor.other_child","temperature","°C",701,state="22")
        self.row("sensor.other_child").update(device_id=device["id"],labels=["unrelated"],area_id="elsewhere")
        self.assertNotEqual(self.execute(p)["status"],"completed")
        self.row("sensor.other_child")["labels"]=[]
        self.open()
        p=self.ticket()
        device["identifiers"]=[["fixture","other-station"]]
        self.assertNotEqual(self.execute(p)["status"],"completed")
        self.open()
        self.raw["devices"].append(dict(device,id="duplicate"))
        self.open()
        self.assertNotIn("sensor.temp",self.names())
        self.assertNotIn("sensor.mean",self.names())
        self.assertFalse(self.commands)

    def test_device_station_identity_and_duplicate_physical_station(self):
        self.temp["device_id"]="fixture-device"
        device=dict(id="fixture-device",identifiers=[["fixture","station"]],connections=[],
                    labels=[],area_id="test",hidden_by=None,disabled_by=None)
        self.raw["devices"].append(device)
        self.open()
        self.assertIn("sensor.temp",self.names())
        p=self.ticket()
        device["identifiers"]=[["fixture","other"]]
        self.assertNotEqual(self.execute(p)["status"],"completed")
        self.raw["devices"].append(dict(device,id="second-device"))
        self.open()
        self.assertNotIn("sensor.temp",self.names())
        self.assertNotIn("sensor.mean",self.names())
        self.assertEqual(self.commands,[])

    def test_explicit_native_area_metric_consumer_and_late_census_block(self):
        rid="automation.fixture_area"
        self.raw["entities"].append(dict(id="b"*32,entity_id=rid,platform="automation",unique_id="fixture-area",
                labels=[],area_id="test",hidden_by=None,disabled_by=None))
        self.raw["states"].append(dict(entity_id=rid,state="on",attributes={"id":"fixture-area"}))
        cfg=dict(id="fixture-area",description="temperature_entity_id",triggers=[],conditions=[],actions=[])
        self.c.client.rules[rid]=cfg
        self.open()
        self.assertNotEqual(self.preview(self.request())["status"],"preview")
        cfg["description"]="Fixture"
        self.open();p=self.ticket()
        cfg["description"]="area_temperature"
        self.assertNotEqual(self.execute(p)["status"],"completed")
        self.assertFalse(self.commands)

    def test_area_mutation_not_masked_by_postwrite_success(self):
        p=self.ticket()
        self.effect=lambda:self.area.update(humidity_entity_id="sensor.humidity")
        self.assertEqual(self.execute(p)["status"],"uncertain")
        self.assertEqual(self.execute(p)["status"],"expired")
        self.assertEqual(len(self.commands),1)
        self.assertFalse(self.c.client.writes)

    def test_nonowners_have_no_climate_role_candidate_inventory(self):
        r=self.c.request("/snapshot",group="system-users")
        self.assertNotIn("zone_climate_references",r.get("rows",{}))
        self.assertFalse(self.commands)

"""One exact configured native area group and Recorder comparison, no writes."""
from copy import deepcopy
from datetime import datetime
import json
from unittest import TestCase
from tests import test_alpha200_climate_reference as reference_fixture

class ZoneClimateHistory(TestCase):
    def setUp(self):
        f=self.f=reference_fixture.ClimateReference();f.setUp();self.addCleanup(f.doCleanups)
        self.c=f.c;self.raw=f.raw;self.area=f.area
        self.area["temperature_entity_id"]="sensor.mean"
        self.ids=["sensor.mean","sensor.temp","sensor.temp2"]
        self.history=[]
        self.after=lambda:None
        self.extra=False
        self.reply=None
        prior=self.c.client.send
        def send(raw):
            m=json.loads(raw)
            if m["type"]!="history/history_during_period":return prior(raw)
            self.history.append(dict(m));self.c.client.commands.append(dict(m))
            start=datetime.fromisoformat(m["start_time"]).timestamp()
            def p(value,offset,unit="°C",**attrs):
                return {"lu":start+offset,"s":value,"a":{"unit_of_measurement":unit,**attrs}}
            values={
                "sensor.mean":[p("20",35),p("21",410)],
                "sensor.temp":[p("19",30),p("23",370),p("unavailable",470),p("-999",650),p("24",970,restored=True)],
                "sensor.temp2":[p("21",90),p("20",420),p("70",650,"°F"),p("24",990)],
            }
            if self.reply:values=self.reply(p)
            if self.extra:values["sensor.only_elsewhere"]=[]
            self.after()
            self.c.client.pending=dict(type="result",success=True,id=m["id"],result=values)
        self.c.client.send=send
        self.open()

    def open(self):
        self.snap=self.c.request("/snapshot")
        self.assertEqual(self.snap["status"],"supplied")
        records=self.snap["rows"].get("zone_climate_history",[])
        self.candidate=next((r for r in records if r["role"]=="temperature"),None)
        return self.candidate

    def request(self,candidate=None):
        c=candidate or self.candidate
        return dict(ref=self.snap["layout_ref"],zone_comparison={k:c[k] for k in
            ("zone_id","label_id","area_id","role","entity_id","member_id","revision")})

    def test_explicit_zonal_group_history_and_native_gaps(self):
        c=self.candidate
        self.assertIsNotNone(c)
        self.assertTrue(c["sources_complete"])
        self.assertEqual((c["kind"],c["source_ids"],c["entity_id"],c["unit"]),("aggregate",self.ids[1:],self.ids[0],"°C"))
        self.assertEqual(self.history,[])
        result=self.c.request("/history",self.request())
        self.assertEqual(result["status"],"history_comparison",result)
        self.assertEqual(result["basis"],"today_sources")
        self.assertEqual(result["unit"],"°C")
        self.assertEqual(result["aggregate"],{k:c[k] for k in ("entity_id","member_id","revision")})
        self.assertEqual(result["window"]["end_us"]-result["window"]["start_us"],7200000000)
        self.assertEqual(len(self.history),1)
        self.assertEqual(self.history[0]["entity_ids"],self.ids)
        self.assertFalse(self.history[0]["minimal_response"])
        self.assertFalse(self.history[0]["no_attributes"])
        a,b=result["sources"]
        self.assertEqual([(x["status"],x["value"]) for x in a["samples"]],
            [("recorded",19),("recorded",23),("unavailable",None),("missing",None),("missing",None)])
        self.assertEqual([(x["status"],x["value"]) for x in b["samples"]],
            [("recorded",21),("recorded",20),("missing",None),("recorded",24)])
        self.assertEqual([x["value"] for x in result["native"]["samples"]],[20,21])
        self.assertFalse(self.c.client.writes)
        self.assertFalse(self.f.commands)

    def test_current_unavailable_preserves_explicit_unit_and_historical_query(self):
        self.f.state("sensor.temp")["state"]="unavailable"
        self.open()
        self.assertIsNotNone(self.candidate)
        self.assertEqual(self.c.request("/history",self.request())["status"],"history_comparison")
        self.assertEqual(len(self.history),1)
        self.f.state("sensor.temp")["attributes"].pop("unit_of_measurement")
        self.open();self.assertIsNone(self.candidate)

    def test_scope_and_current_identity_rechecked_before_query(self):
        request=self.request()
        for row,change in (
            (self.area,{"temperature_entity_id":"sensor.temp2"}),
            (self.f.row("sensor.temp2"),{"unique_id":"replacement"}),
            (self.f.row("sensor.temp2"),{"labels":["unrelated"]}),
            (self.f.state("sensor.mean")["attributes"],{"entity_id":["sensor.temp","sensor.humidity"]}),
            (self.f.state("sensor.temp2")["attributes"],{"unit_of_measurement":"°F"}),
            (self.f.state("sensor.temp2")["attributes"],{"restored":True}),
        ):
            previous=deepcopy(row);row.update(change)
            self.assertNotEqual(self.c.request("/history",request)["status"],"history_comparison",change)
            row.clear();row.update(previous)
        self.assertEqual(self.history,[])
        for values in ({"area_id":"elsewhere"},{"role":"humidity"},{"zone_id":"wrong"},{"member_id":"registry:"+"8"*32},
                       {"entity_id":"sensor.only_elsewhere"},{"source_ids":["sensor.only_elsewhere"]}):
            x=deepcopy(request);x["zone_comparison"].update(values)
            self.assertNotEqual(self.c.request("/history",x)["status"],"history_comparison")
        self.assertEqual(self.history,[])

    def test_late_roster_change_and_unrequested_source_never_return_series(self):
        self.after=lambda:self.f.row("sensor.temp2").update(unique_id="later")
        self.assertNotEqual(self.c.request("/history",self.request())["status"],"history_comparison")
        self.assertEqual(len(self.history),1)
        self.after=lambda:None;self.open()
        self.extra=True
        self.assertEqual(self.c.request("/history",self.request())["status"],"history_unavailable")
        self.assertEqual(len(self.history),2)
        self.assertEqual(self.c.client.writes,[])

    def test_nonowners_have_no_zonal_comparison_and_wrong_view_denied(self):
        request=self.request()
        self.assertNotEqual(self.c.request("/history",request,group="system-users")["status"],"history_comparison")
        a=self.c.request("/snapshot",group="system-users")
        self.assertNotIn("zone_climate_history",a.get("rows",{}))
        self.assertEqual(len(self.history),0)

    def test_group_only_in_same_anchor_area_not_similar_physical_zone(self):
        self.area["temperature_entity_id"]="sensor.temp"
        self.open();self.assertIsNone(self.candidate)
        self.area["temperature_entity_id"]="sensor.mean"
        self.f.row("sensor.temp2")["area_id"]="another"
        self.open();self.assertIsNone(self.candidate)
        self.f.row("sensor.temp2")["area_id"]="test"
        self.f.row("sensor.temp2")["platform"]="template"
        self.open();self.assertIsNone(self.candidate)
        self.assertEqual(self.history,[])


    def test_humidity_and_fahrenheit_keep_exact_units(self):
        self.f.add("sensor.humidity2","humidity","%",150,state="42")
        self.f.add("sensor.hum_group","humidity","%",151,state="41",platform="group",
                   entity_id=["sensor.humidity","sensor.humidity2"])
        self.area["humidity_entity_id"]="sensor.hum_group"
        self.open()
        record=next(x for x in self.snap["rows"]["zone_climate_history"] if x["role"]=="humidity")
        self.reply=lambda p:{
            "sensor.hum_group":[p("41",20,"%")],
            "sensor.humidity":[p("40",10,"%"),p("101",360,"%")],
            "sensor.humidity2":[p("42",25,"%"),p("-1",380,"%")],
        }
        r=self.c.request("/history",self.request(record))
        self.assertEqual(r["unit"],"%")
        self.assertEqual([x["samples"][1]["status"] for x in r["sources"]],["missing","missing"])
        self.assertEqual(self.history[-1]["entity_ids"],["sensor.hum_group","sensor.humidity","sensor.humidity2"])
        for eid in self.ids:
            self.f.state(eid)["attributes"]["unit_of_measurement"]="°F"
        self.open()
        self.reply=lambda p:{
            "sensor.mean":[p("68",30,"°F")],
            "sensor.temp":[p("64",20,"°F"),p("-500",400,"°F")],
            "sensor.temp2":[p("72",40,"°F"),p("20",450,"°C")],
        }
        r=self.c.request("/history",self.request())
        self.assertEqual(r["unit"],"°F")
        self.assertEqual([x["samples"][1]["status"] for x in r["sources"]],["missing","missing"])
        self.assertEqual(self.history[-1]["entity_ids"],self.ids)
        self.assertEqual(self.c.client.writes,[])

    def test_existing_min_max_native_roster_read_only_and_no_new_binding(self):
        row=self.f.row("sensor.mean")
        row["platform"]="min_max"
        self.open()
        self.assertIsNotNone(self.candidate)
        self.assertEqual(self.c.request("/history",self.request())["status"],"history_comparison")
        self.area["temperature_entity_id"]=None
        self.open()
        self.assertIsNone(self.candidate)
        offered=next(x for x in self.snap["rows"]["zone_climate_references"] if x["area_id"]=="test")
        self.assertNotIn("sensor.mean",{r["entity_id"] for r in offered["temperature"]["candidates"]})
        self.assertEqual(len(self.history),1)
        self.assertEqual(self.c.client.writes,[])

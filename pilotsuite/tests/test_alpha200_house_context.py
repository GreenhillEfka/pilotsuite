"""Fictional home context through the installed App transport. Never calls HA."""
from copy import deepcopy
from datetime import datetime, timezone, timedelta
from unittest import TestCase
from unittest.mock import patch
from tests import test_alpha149_events as events
import ha_user_data as ha

NOW = datetime(2027, 3, 28, 0, 30, tzinfo=timezone.utc)
ROLES = ("sun", "weather", "lux", "lux_mean", "rain", "temperature", "humidity")


def fixture(raw, at=NOW):
    def add(eid, platform, labels, value, **attrs):
        ordinal = len(raw["entities"]) + 300
        row = dict(id=f"{ordinal:032x}", entity_id=eid, platform=platform, labels=labels,
                   hidden_by=None, disabled_by=None, unique_id=f"private-{ordinal}",
                   config_entry_id="private-" + platform)
        raw["entities"].append(row)
        raw["states"].append(dict(entity_id=eid, state=value, attributes=attrs,
                                  last_reported=at.isoformat(), last_updated=at.isoformat()))
        return row

    for marker, name in (("haushalt","Haushalt"),("wetter","Wetter"),
                         ("pilotsuite_wetterreferenz","PilotSuite Wetterreferenz"),
                         ("pilotsuite_aussenhelligkeit","PilotSuite Außenhelligkeit"),
                         ("pilotsuite_aussenhelligkeit_mittel","PilotSuite Außenhelligkeit Mittel"),
                         ("pilotsuite_regenmenge","PilotSuite Regenmenge"),
                         ("pilotsuite_aussentemperatur","PilotSuite Außentemperatur"),
                         ("pilotsuite_aussenfeuchte","PilotSuite Außenfeuchte")):
        raw["labels"].append(dict(label_id=marker, name=name))
    add("weather.demo","sample",["pilotsuite_wetterreferenz"],"cloudy",
        cloud_coverage=0, station_name="private-station", forecast=["private-forecast"])
    add("sensor.day","min_max",["pilotsuite_aussenhelligkeit"],"0",
        device_class="illuminance", unit_of_measurement="lx", entity_id=["sensor.private"])
    add("sensor.avg","statistics",["pilotsuite_aussenhelligkeit_mittel"],"27.5",
        device_class="illuminance", unit_of_measurement="lx", age_coverage_ratio=.65, source_value_valid=True)
    add("sensor.water","demo",["pilotsuite_regenmenge"],"0",
        device_class="precipitation", unit_of_measurement="mm")
    add("sensor.heat","demo",["pilotsuite_aussentemperatur"],"-4",
        device_class="temperature", unit_of_measurement="°C")
    add("sensor.relative","demo",["pilotsuite_aussenfeuchte"],"87",
        device_class="humidity", unit_of_measurement="%")
    sky = dict(elevation=-16.0, azimuth=53.3, extra="private-information")
    for n,key in enumerate(("next_dawn","next_rising","next_setting","next_dusk")):
        event = at + timedelta(hours=n+1, microseconds=122333)
        sky[key] = event.isoformat()
        row = add(f"sensor.event_{n}","sun",["haushalt","wetter"],event.replace(microsecond=0).isoformat(),
                  device_class="timestamp")
        row["translation_key"] = key
    raw["states"].append(dict(entity_id="sun.sun", state="below_horizon", attributes=sky,
                              last_reported=at.isoformat()))
    return raw



def air_fixture(raw, at):
    from tests import test_alpha200_reuse as reuse
    for name in ("habitus_status","virtual_sensor","klima"):
        raw["labels"].append(dict(label_id=name,name=name))
    for station, area in (("private-out","elsewhere"),("private-local","test")):
        raw["devices"].append(dict(id=station,area_id=area,labels=[],disabled_by=None))
    for row in raw["entities"]:
        if row["entity_id"] in ("sensor.heat","sensor.relative"):
            row.update(device_id="private-out")
            row["labels"].extend(["haushalt","wetter"])
    for n, role, value, unit in [(1601,"temperature","20","°C"),(1602,"humidity","46","%")]:
        reuse.add(raw, "sensor.private_"+role, n, "demo", labels=[], area=None,
                  device_id="private-local", cls=role, state=value, unit=unit)
    verdict="Außenluft wäre trockener"
    sources=["sensor.private_temperature","sensor.private_humidity","sensor.heat","sensor.relative"]
    data=dict(valid=True,status=verdict,reason="private text",
              indoor_temperature=20,indoor_humidity=46,outdoor_temperature=-4,outdoor_humidity=87,
              outside_rh_at_room_temperature=17,difference_pp=29,condensation_boundary=False,
              deadband_pp=3,max_raw_ha_report_age_seconds=10800,
              source_reports={eid:at.isoformat() for eid in sources})
    reuse.add(raw, "sensor.air", 1603, "template",
              labels=["habitus_status","virtual_sensor","klima","Flur"],
              state=verdict, attrs={"vergleich":data})
    for row in raw["states"]:
        if row["entity_id"] in sources+["sensor.air"]:
            row.update(last_updated=at.isoformat(),last_reported=at.isoformat())
    return data


class AirReport(TestCase):
    def setUp(self):
        from tests import test_alpha200_reuse as reuse
        self.c=events.EventRevision()
        self.c.setUp()
        self.addCleanup(self.c.doCleanups)
        self.addCleanup(lambda:self.assertEqual(self.c.client.writes,[]))
        self.raw=self.c.client.home
        self.c.client.rules["automation.presence"]=reuse.fixture(self.raw)
        self.at=datetime.now(timezone.utc)-timedelta(seconds=30)
        fixture(self.raw,self.at)
        self.data=air_fixture(self.raw,self.at)
        self.states={r["entity_id"]:r for r in self.raw["states"]}
        self.entries={r["entity_id"]:r for r in self.raw["entities"]}

    def projection(self):
        result=self.c.request("/snapshot")
        self.assertEqual(result["status"],"supplied")
        return result["rows"].get("zone_air", [])

    def test_scoped_report_no_source_ids_no_station_labels_no_writes(self):
        rows=self.projection()
        self.assertEqual(len(rows),1)
        self.assertEqual(set(rows[0]), {"zone_id","label_id","member_id","effect","difference_pp",
                                        "observed_at","expires_at","source_at","latest_source_at","source_span_us"})
        self.assertEqual(rows[0]["label_id"],"Flur")
        self.assertEqual(rows[0]["effect"],"trockener")
        self.assertEqual(rows[0]["difference_pp"],29)
        self.assertEqual(rows[0]["source_span_us"],0)
        self.assertEqual(rows[0]["source_at"],rows[0]["latest_source_at"])
        self.assertNotIn("private",repr(rows))
        self.c.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.assertEqual(self.projection(),[])

    def test_unbound_explicit_weather_station_allowed_not_ambiguous_or_different_reference(self):
        row=self.entries["sensor.heat"]
        row["labels"]=["wetter","haushalt"]
        self.assertTrue(self.projection())
        self.entries["sensor.day"]["labels"]=["pilotsuite_aussentemperatur"]
        self.assertEqual(self.projection(),[])
        row["labels"].append("pilotsuite_aussentemperatur")
        self.assertEqual(self.projection(),[])

    def test_invalid_source_role_freshness_or_evidence(self):
        state=self.states["sensor.private_humidity"]
        row=self.entries["sensor.heat"]
        for item, delta in (
                (self.data,dict(valid=1)),(self.data,dict(condensation_boundary=True)),
                (self.data,dict(difference_pp=-29)),(self.data,dict(difference_pp=2)),
                (self.data,dict(deadband_pp=29)),(self.data,dict(outdoor_humidity=True)),
                (self.data,dict(max_raw_ha_report_age_seconds=1)),
                (self.data,dict(source_reports={})), (self.data,dict(status="Lüften!")),
                (state,dict(state="unavailable")), (state,dict(state="34")), (state,dict(state=None)),
                (state["attributes"],dict(assumed_state=True)),
                (state["attributes"],dict(unit_of_measurement="°C")),
                (state,dict(last_reported=(self.at+timedelta(hours=1)).isoformat())),
                (row,dict(labels=["wetter"])), (row,dict(hidden_by="user")),
                (row,dict(device_id="private-local")),
                (self.entries["sensor.private_temperature"],dict(area_id="elsewhere")),
                (self.entries["sensor.air"],dict(labels=["Flur"]))):
            with self.subTest(delta=delta), patch.dict(item,delta):
                self.assertEqual(self.projection(),[])

    def test_repeat_allowed_changed_measurement_is_not_evidence(self):
        reading=self.states["sensor.relative"]
        reading["last_reported"]=(self.at+timedelta(seconds=1)).isoformat()
        observed=self.projection()[0]
        self.assertEqual(observed["source_at"],ha._iso(self.at))
        reading["last_changed"]=reading["last_reported"]
        self.assertEqual(self.projection(),[])

    def test_source_time_span_uses_the_four_original_model_reports_not_model_or_repeat_age(self):
        roles=("sensor.private_temperature","sensor.private_humidity","sensor.heat","sensor.relative")
        def set_times(values):
            for eid,delta in zip(roles,values):
                origin=self.at-delta
                self.states[eid].update(last_reported=origin.isoformat(),last_updated=origin.isoformat(),
                                        last_changed=origin.isoformat())
                self.data["source_reports"][eid]=origin.isoformat()
        old=timedelta(minutes=45)
        for deltas,span in (
                ((timedelta(),)*4,0),
                ((timedelta(),timedelta(),old,timedelta()),2700000000),
                ((old,)*4,0),
                ((timedelta(),timedelta(seconds=5),timedelta(seconds=1),timedelta(seconds=3)),5000000),
                ((timedelta(),timedelta(microseconds=500),timedelta(),timedelta()),500)):
            with self.subTest(deltas=deltas):
                set_times(deltas)
                row,=self.projection()
                self.assertEqual(row["difference_pp"],29)
                self.assertEqual(row["source_at"],ha._iso(self.at-max(deltas)))
                self.assertEqual(row["latest_source_at"],ha._iso(self.at-min(deltas)))
                self.assertEqual(row["observed_at"],ha._iso(self.at))
                self.assertEqual(row["source_span_us"],span)
                self.assertNotIn("private",repr(row))
        # A fresh HA repeat with unchanged value isn't a fresh model input.
        set_times((timedelta(),timedelta(),old,timedelta()))
        original,=self.projection()
        self.states["sensor.heat"]["last_reported"]=self.at.isoformat()
        self.assertEqual(self.projection(),[original])
        self.states["sensor.heat"]["last_changed"]=self.at.isoformat()
        self.assertEqual(self.projection(),[])
        # Apply the native model's own documented age limit, not a new lag threshold.
        set_times((timedelta(),timedelta(),old,timedelta()))
        with patch.dict(self.data,max_raw_ha_report_age_seconds=1800):
            self.assertEqual(self.projection(),[])
        self.assertEqual(self.projection(),[original])
        with patch.dict(self.data,valid=False):
            self.assertEqual(self.projection(),[])

    def test_second_station_or_changed_identity_suppresses_report(self):
        from tests import test_alpha200_reuse as reuse
        members=self.c.app.layouts
        self.projection()
        scope=members["1"*32].members
        previous=deepcopy(self.raw)
        previous["entities"][-2]["unique_id"]="swapped-device"
        self.assertFalse(ha.zone_air_reports(previous,self.raw,scope,ha.house_context(previous,self.raw)))
        reuse.add(self.raw, "sensor.other", 1605, "template", labels=self.entries["sensor.air"]["labels"],
                  state="unknown",attrs={"vergleich":{}})
        self.assertFalse(self.projection())

    def test_air_comparison_rejects_repeated_station_under_two_device_ids(self):
        rows={r["id"]:r for r in self.raw["devices"]}
        outside,inside=rows["private-out"],rows["private-local"]
        for field,a,b in (
                ("identifiers",[["fixture","station"]],[["fixture","other"],["fixture","station"]]),
                ("connections",[["mac","00:00:00:00:aa:01"]],[["mac","00-00-00-00-AA-01"]]),
                ("connections",[["device-link","shared"]],[["device-link","shared"]]),
                ("identifiers",["invalid"],[["fixture","station"]])):
            with self.subTest(field=field,first=a),patch.dict(outside,{field:a}),patch.dict(inside,{field:b}):
                self.assertEqual(self.projection(),[])
        outside["identifiers"]=[["fixture","1"]]
        inside["identifiers"]=[["fixture","2"]]
        self.assertEqual(self.projection()[0]["difference_pp"],29)
        self.assertNotIn("fixture",repr(self.projection()))

    def test_station_connection_change_invalidates_prior_air_binding(self):
        self.assertTrue(self.projection())
        prior=deepcopy(self.raw)
        prior["devices"][-1]["connections"]=[["device-link","earlier"]]
        members=self.c.app.layouts["1"*32].members
        self.assertFalse(ha.zone_air_reports(prior,self.raw,members,ha.house_context(prior,self.raw)))

    def test_disconnect_at_final_read_removes_verdict_together_with_house_context(self):
        app=self.c.app
        self.assertTrue(self.projection())
        original=app.styx.public
        def disconnect():
            result=original()
            app.events.lost()
            return result
        with patch.object(app.styx,"public",side_effect=disconnect):
            result=self.c.request("/snapshot")
        self.assertFalse(result["events"]["connected"])
        self.assertNotIn("zone_air",result["rows"])
        self.assertNotIn("house_context",result["rows"])

    def test_wetter_verdict_requires_matching_polarity_and_native_model(self):
        # A humidity comparison is not a "cool outside" or "open window" action.
        self.states["sensor.private_humidity"]["state"]="10"
        self.data.update(indoor_humidity=10,difference_pp=-7,status="Außenluft wäre feuchter")
        self.assertFalse(self.projection())
        self.states["sensor.air"]["state"]=self.data["status"]
        self.assertEqual(self.projection()[0]["effect"],"feuchter")
        self.data["difference_pp"]=-15
        self.assertFalse(self.projection())

    def test_wrong_device_area_on_first_read_rejects_even_with_same_measurements(self):
        self.assertTrue(self.projection())
        prior=deepcopy(self.raw)
        prior["devices"][-1]["area_id"]="elsewhere"
        members=self.c.app.layouts["1"*32].members
        self.assertFalse(ha.zone_air_reports(prior,self.raw,members,ha.house_context(prior,self.raw)))


class Context(TestCase):
    def setUp(self):
        self.raw = fixture(dict(entities=[], labels=[], states=[], devices=[]))
        self.rows = {x["entity_id"]:x for x in self.raw["entities"]}
        self.states = {x["entity_id"]:x for x in self.raw["states"]}
        self.before = deepcopy(self.raw)

    def source(self, name):
        return ha.house_context(self.before, self.raw, NOW)["sources"][name]

    def test_exact_native_sources_and_redaction(self):
        output = ha.house_context(self.before, self.raw, NOW)
        self.assertEqual(set(output["sources"]), set(ROLES))
        self.assertTrue(all(x["status"]=="observed" for x in output["sources"].values()))
        self.assertEqual(output["schema"], 1)
        self.assertEqual(output["read_at"], "2027-03-28T00:30:00.000Z")
        self.assertEqual(self.source("weather")["values"],dict(condition="cloudy",cloud_coverage=0))
        self.assertEqual(self.source("lux")["values"], dict(value=0,unit="lx"))
        self.assertEqual(self.source("rain")["values"], dict(value=0,unit="mm"))
        self.assertEqual(self.source("temperature")["values"]["value"],-4)
        self.assertEqual(self.source("lux_mean")["values"]["age_coverage_ratio"],.65)
        self.assertNotIn("private", repr(output))
        self.assertEqual(self.raw, self.before)

    def test_event_instant_not_wall_clock_or_schedule(self):
        sun = self.source("sun")
        self.assertEqual(sun["entity_id"], "sun.sun")
        self.assertEqual(sun["values"]["next_rising"],"2027-03-28T02:30:00.122Z")
        self.assertEqual(sun["values"]["elevation"],-16)
        self.assertEqual(sun["values"]["horizon"],"below_horizon")
        sky = self.states["sun.sun"]["attributes"]
        sky["azimuth"] = True
        sky["elevation"] = 91
        del sky["next_dawn"]
        for k in ("next_dawn","azimuth","elevation"):
            self.assertNotIn(k,self.source("sun")["values"])
        self.assertNotIn("shift", repr(sun))

    def test_differing_sun_or_expired_event_rejected(self):
        self.states["sun.sun"]["attributes"]["next_setting"] = (NOW+timedelta(days=1)).isoformat()
        self.assertEqual(self.source("sun")["status"],"invalid")
        for record in (self.states["sensor.event_2"],):
            record["state"]=NOW.isoformat()
        self.states["sun.sun"]["attributes"]["next_setting"]=NOW.isoformat()
        self.assertNotIn("values",self.source("sun"))

    def test_mixed_sun_registry_and_thin_shadow_rejected(self):
        self.rows["sensor.event_1"]["config_entry_id"]="other"
        self.assertNotIn("values",self.source("sun"))
        self.rows["sensor.event_1"]["config_entry_id"]="private-sun"
        self.raw["entities"].append(dict(id="a"*32,entity_id="sun.sun",labels=[],platform="template"))
        self.assertNotIn("values",self.source("sun"))

    def test_native_sun_marker_scope_not_name_or_unregistered_state(self):
        for row in self.raw["entities"]:
            if row["platform"]=="sun":
                row["labels"]=[]
        self.assertEqual(self.source("sun")["status"],"unbound")
        self.raw["entities"].clear()
        for role in ROLES:
            self.assertNotIn("entity_id",self.source(role))

    def test_no_inherited_roles_or_unmarked_weather(self):
        self.rows["weather.demo"].update(labels=["wetter","haushalt"],device_id="super")
        self.raw["devices"].append(dict(id="super",labels=["pilotsuite_wetterreferenz"]))
        self.assertEqual(self.source("weather"),dict(status="unbound",basis="native_label"))
        self.rows["sensor.day"].update(labels=["wetter","haushalt"],name="PilotSuite Außenhelligkeit")
        self.assertEqual(self.source("lux")["status"],"unbound")

    def test_collision_hidden_claim_and_removed_origin_no_details(self):
        twin = dict(self.rows["sensor.day"], id="a"*32, entity_id="sensor.elsewhere",hidden_by="user")
        self.raw["entities"].append(twin)
        self.assertEqual(self.source("lux"), dict(status="ambiguous",basis="native_label"))
        twin["labels"]=[]
        self.assertNotIn("values",self.source("lux"))
        self.raw["entities"].pop()
        self.rows["sensor.day"]["id"]="e"*32
        self.assertNotIn("entity_id",self.source("lux"))
        self.rows["sensor.water"]["hidden_by"]="user"
        self.assertNotIn("entity_id",self.source("rain"))

    def test_invalid_freshness_or_source_never_displays_zero(self):
        s=self.states["sensor.water"]
        for update,status in ((dict(state="unavailable"),"unavailable"),(dict(state="unknown"),"unavailable"),
                       (dict(state="nan"),"invalid"),(dict(state="-1"),"invalid"),(dict(state=True),"invalid"),
                       (dict(last_reported="broken"),"invalid"),(dict(last_reported="2027-03-28T00:15:00"),"invalid"),
                       (dict(last_reported=(NOW+timedelta(seconds=1)).isoformat()),"invalid"),
                       (dict(last_reported=(NOW-timedelta(seconds=1500)).isoformat()),"stale")):
            with self.subTest(update=update), patch.dict(s,update):
                self.assertEqual(self.source("rain"),dict(status=status,basis="native_label"))
        for attr in ({"restored":True},{"assumed_state":1},{"unit_of_measurement":"mm/h"},{"device_class":"humidity"}):
            with self.subTest(attr=attr), patch.dict(s["attributes"],attr):
                self.assertNotIn("values",self.source("rain"))

    def test_statistics_and_measurement_are_separate(self):
        self.states["sensor.avg"]["attributes"].update(source_value_valid=False)
        self.assertNotIn("values",self.source("lux_mean"))
        self.assertEqual(self.source("lux")["status"],"observed")
        self.states["sensor.relative"]["state"]="101"
        self.assertNotIn("values",self.source("humidity"))
        self.states["weather.demo"]["attributes"]["cloud_coverage"]=False
        self.assertNotIn("cloud_coverage",self.source("weather")["values"])

    def test_freshness_expires_no_fallback_to_activity(self):
        self.states["sun.sun"]["last_reported"]=(NOW-timedelta(minutes=16)).isoformat()
        self.states["weather.demo"]["last_reported"]=(NOW-timedelta(hours=4)).isoformat()
        for role in ("sun","weather"):
            self.assertEqual(self.source(role)["status"],"stale")
        self.states["sensor.day"].pop("last_reported")
        self.assertEqual(self.source("lux")["status"],"observed")
        self.states["sensor.day"]["last_updated"] = "2026-01-03T00:00:00Z"
        self.assertEqual(self.source("lux")["status"],"stale")


class AppRoute(TestCase):
    def setUp(self):
        c=events.EventRevision()
        c.setUp()
        self.addCleanup(c.doCleanups)
        self.c=c
        self.call=c.request
        self.client=c.client
        self.addCleanup(lambda:self.assertEqual(self.client.writes,[]))

    def test_owner_snapshot_is_read_only_same_commands_and_no_scope_change(self):
        self.client.commands.clear()
        before=self.call("/snapshot")
        expected=[x["type"] for x in self.client.commands]
        fixture(self.client.home,datetime.now(timezone.utc)-timedelta(seconds=1))
        self.client.commands.clear()
        reply=self.call("/snapshot")
        self.assertEqual([x["type"] for x in self.client.commands],expected)
        projected=reply["rows"]["house_context"]
        self.assertEqual(projected["sources"]["sun"]["status"],"observed")
        self.assertNotIn("private",repr(projected))
        for key in ("entities","states","labels","areas","devices"):
            self.assertEqual(before["rows"][key],reply["rows"][key])
        self.assertNotIn("sun.sun",{k[-1] for k in self.c.app.layouts["1"*32].members})
        self.assertNotIn("sensor.day",repr(reply["eligible"]))

    def test_nonowner_and_lost_ownership_no_context(self):
        fixture(self.client.home,datetime.now(timezone.utc))
        u=self.client.users[0]
        u.update(is_owner=False,group_ids=["system-admin"])
        self.assertNotIn("house_context",self.call("/snapshot")["rows"])
        u["is_owner"]=True
        send=self.client.send
        seen=[]
        def intercept(raw):
            import json
            if json.loads(raw)["type"]=="config/auth/list":
                seen.append(1)
                if len(seen)==2:
                    u["is_owner"]=False
            return send(raw)
        with patch.object(self.client,"send",side_effect=intercept):
            self.assertNotIn("house_context",self.call("/snapshot")["rows"])
        self.assertEqual(len(seen),2)


class LuxCandidates(TestCase):
    def setUp(self):
        self.raw = fixture(dict(entities=[], labels=[], states=[], devices=[]))
        for index, name in enumerate(("left","right")):
            eid="sensor."+name
            self.raw["entities"].append(dict(id=f"{99+index:032x}",entity_id=eid,platform="fixture",
                unique_id="private-"+name,labels=[],hidden_by=None,disabled_by=None))
            self.raw["states"].append(dict(entity_id=eid, attributes=dict(device_class="illuminance",
                unit_of_measurement="lx",friendly_name="Twin"), state=str(index+40),last_reported=NOW.isoformat()))
        self.rows = {x["entity_id"]:x for x in self.raw["entities"]}
        self.states = {x["entity_id"]:x for x in self.raw["states"]}
        self.states["sensor.day"]["attributes"]["entity_id"] = ["sensor.left","sensor.right"]
        self.before=deepcopy(self.raw)

    def candidates(self):
        return {r["entity_id"]:r for r in ha.house_context(self.before,self.raw,NOW)["lux_candidates"]}

    def test_registered_source_set_no_new_calculation_or_role_by_name(self):
        out=self.candidates()
        self.assertEqual(len(out),4)
        ref=out["sensor.day"]
        self.assertTrue(ref["sources_complete"])
        self.assertEqual(ref["values"]["value"],0)
        self.assertEqual(ref["source_ids"],["sensor.left","sensor.right"])
        self.assertEqual(ref["role"],"lux")
        self.assertEqual(out["sensor.avg"]["role"],"lux_mean")
        self.assertFalse(out["sensor.avg"]["sources_complete"])
        self.assertEqual(out["sensor.left"]["name"],out["sensor.right"]["name"])
        self.assertNotEqual(out["sensor.left"]["member_id"],out["sensor.right"]["member_id"])
        self.assertIsNone(out["sensor.left"]["role"])
        self.assertFalse(any(c["consumers_complete"] for c in out.values()))
        self.assertNotIn("private",repr(out))

    def test_changed_equal_sized_group_and_replaced_leaf_do_not_survive(self):
        with patch.dict(self.states["sensor.day"]["attributes"],entity_id=["sensor.left","sensor.other"]):
            self.assertNotIn("sensor.day",self.candidates())
        self.rows["sensor.right"]["id"]="e"*32
        self.assertNotIn("sensor.right",self.candidates())
        self.assertNotIn("sensor.day",self.candidates())
        self.assertFalse(ha.house_context(self.before,self.raw,NOW)["lux_candidates_complete"])

    def test_incomplete_group_never_exposes_unadmitted_member(self):
        self.rows["sensor.right"]["hidden_by"]="user"
        self.before=deepcopy(self.raw)
        out=self.candidates()
        self.assertNotIn("sensor.right",repr(out))
        self.assertEqual(out["sensor.day"]["source_ids"],[])
        self.assertFalse(out["sensor.day"]["sources_complete"])

    def test_unavailable_stays_a_choice_without_reading_or_fake_zero(self):
        baseline=self.candidates()["sensor.left"]
        self.states["sensor.left"]["state"]="unavailable"
        current=self.candidates()["sensor.left"]
        self.assertEqual(baseline["revision"],current["revision"])
        self.assertEqual(current["status"],"unavailable")
        self.assertNotIn("values",current)
        self.states["sensor.left"]["state"]="655"
        self.assertEqual(self.candidates()["sensor.left"]["revision"],current["revision"])

    def test_consumers_use_only_admitted_literal_graph(self):
        rule=dict(revision="a"*64,steps=[dict(kind="condition",label="numeric_state",entity="sensor.left")]*2)
        out=ha.house_context(self.before,self.raw,NOW,programs={
            "automation.example":rule,"automation.fake":dict(revision="b"*64,
                steps=[dict(kind="condition",label="template",entity="sensor.right")])})
        by={r["entity_id"]:r for r in out["lux_candidates"]}
        self.assertEqual(by["sensor.left"]["consumers"],[dict(entity_id="automation.example",revision="a"*64)])
        self.assertFalse(by["sensor.left"]["consumers_complete"])
        self.assertEqual(by["sensor.right"]["consumers"],[])

    def test_cap_ambiguous_source_and_wrong_unit(self):
        self.rows["sensor.left"]["labels"]=["pilotsuite_aussenhelligkeit"]
        self.states["sensor.right"]["attributes"]["unit_of_measurement"]="%"
        for index in range(110):
            eid="sensor.meter_"+str(index)
            self.raw["entities"].append(dict(self.rows["sensor.left"],labels=[],entity_id=eid,
                id=f"{500+index:032x}",unique_id=f"u{index}"))
            self.raw["states"].append(dict(self.states["sensor.left"],entity_id=eid))
        self.before=deepcopy(self.raw)
        out=ha.house_context(self.before,self.raw,NOW)
        self.assertEqual(len(out["lux_candidates"]),96)
        self.assertFalse(out["lux_candidates_complete"])
        self.assertNotIn("sensor.right",repr(out))
        self.assertEqual(out["sources"]["lux"]["status"],"ambiguous")
        self.assertFalse(any(c["role"]=="lux" for c in out["lux_candidates"]))

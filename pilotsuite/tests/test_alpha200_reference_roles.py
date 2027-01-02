"""Neutral inspection roles, prior native semantics and no HA write."""
from copy import deepcopy
from datetime import datetime, timezone
from unittest import TestCase
from tests.new_domain import test_app_access as stock
from tests import test_alpha200_reuse as reuse
from tests import test_alpha200_house_context as house
from tests import test_alpha200_time_policy as time
from ha_reference_roles import ref

class Roles(TestCase):
    def setUp(self):
        self.c=stock.AppAccess();self.c.setUp();self.addCleanup(self.c.doCleanups)
        self.raw=self.c.client.home
        self.c.client.rules["automation.presence"]=reuse.fixture(self.raw)
        house.fixture(self.raw,datetime.now(timezone.utc))
        # Two same-named physical sources, and a native qualified aggregate.
        reuse.add(self.raw,"sensor.left",91,"fixture",labels=[],cls="illuminance",state="30",unit="lx")
        reuse.add(self.raw,"sensor.right",92,"fixture",labels=[],cls="illuminance",state="70",unit="lx")
        self.state("sensor.day")["attributes"]["entity_id"]=["sensor.left","sensor.right"]
        self.read()
        self.start=deepcopy(self.raw)
        self.rules=deepcopy(self.c.client.rules)
        self.addCleanup(lambda:self.assertEqual(self.c.client.writes,[]))

    def state(self,eid):
        return next(r for r in self.raw["states"] if r["entity_id"]==eid)
    def row(self,eid):
        return next(r for r in self.raw["entities"] if r["entity_id"]==eid)
    def read(self):
        self.snapshot=self.c.request("/snapshot")
        self.assertEqual(self.snapshot["status"],"supplied",self.snapshot)
        self.roles=next(r for r in self.snapshot["rows"]["reference_roles"] if r["label_id"]=="Flur")
        self.house=self.snapshot["rows"]["house_context"]
        self.pair={k:self.roles[k] for k in ("zone_id","label_id")}
    def candidate(self,eid):
        return next(r for r in self.roles["candidates"] if r["entity_id"]==eid)
    def lux(self,eid):
        return next(r for r in self.house["lux_candidates"] if r["entity_id"]==eid)
    def choose(self,role,candidate,**override):
        data=dict(mode="reference-role",ref=self.snapshot["layout_ref"],**self.pair,
                  role=role,selection=ref(candidate))
        data.update(override)
        return self.c.request("/zone-services",data)

    def test_exact_anchor_preserved_and_alternatives_neutral(self):
        anchor=self.roles["configured_reference"]
        self.assertEqual(anchor["basis"],"native-anchor")
        self.assertEqual(anchor["entity_id"],self.raw["entities"][0]["entity_id"])
        self.assertEqual(anchor["source_ids"],[dict(entity_id="binary_sensor.direct",member_id="registry:"+f"{12:032x}")])
        self.assertNotIn("input_boolean.",repr(self.roles))
        self.assertNotIn("binary_sensor.foreign",repr(self.roles))
        alternative=self.candidate("binary_sensor.unassigned")
        self.assertEqual(alternative["basis"],"rule")
        commands=len(self.c.client.commands)
        picked=self.choose("zone-presence",alternative)
        self.assertEqual(picked["status"],"reference_role",picked)
        self.assertEqual(picked["selection"],ref(alternative))
        self.assertEqual(picked["configured_reference"],ref(anchor))
        self.assertEqual(picked["effect"],"none")
        self.assertFalse(picked["write_supported"])
        self.assertIn("zone_label",picked["runtime_review_required"])
        self.assertTrue(all(c["type"]!="automation/config" for c in self.c.client.commands[commands:]))
        self.assertFalse(any(k[-1]==alternative["entity_id"] for k in self.c.app.layouts[stock.USER].members))
        reset=self.choose("zone-presence",None)
        self.assertIsNone(reset["selection"])
        self.assertEqual(reset["display_reference"],ref(anchor))
        self.assertEqual(self.raw,self.start)
        self.assertEqual(self.c.client.rules,self.rules)
        self.assertNotIn(stock.USER,self.c.app.plans)

    def test_house_distinguishes_existing_role_and_same_name_alternative(self):
        anchor=self.lux("sensor.day");candidate=self.lux("sensor.left")
        self.assertEqual(candidate["name"],self.lux("sensor.right")["name"])
        picked=self.choose("house-lux",candidate)
        self.assertEqual(picked["display_reference"],ref(candidate))
        self.assertEqual(picked["configured_reference"],ref(anchor))
        self.assertEqual(picked["effect"],"none")
        self.assertIn("outdoor_source",picked["runtime_review_required"])
        self.assertEqual(self.choose("house-lux-mean",candidate)["status"],"reference_role_invalid")
        stats=self.choose("house-lux-mean",self.lux("sensor.avg"))
        self.assertEqual(stats["runtime_review_required"],[])
        self.state("sensor.day")["state"]="unavailable"
        again=self.choose("house-lux",None)
        self.assertEqual(again["configured_reference"],ref(anchor))
        self.assertEqual(self.c.client.rules,self.rules)
        self.assertNotIn(stock.USER,self.c.app.plans)

    def test_equal_cardinality_changed_membership_replaced_id_and_forged_refs_fail(self):
        one=self.lux("sensor.day")
        # Replace one member without changing group size or state.
        self.state("sensor.day")["attributes"]["entity_id"]=["sensor.left","sensor.lux"]
        reply=self.choose("house-lux",one)
        self.assertEqual(reply["status"],"reference_role_invalid")
        self.state("sensor.day")["attributes"]["entity_id"]=["sensor.left","sensor.right"]
        alternative=self.candidate("binary_sensor.direct")
        self.row(alternative["entity_id"])["id"]="8a"*16
        self.assertEqual(self.choose("zone-presence",alternative)["status"],"reference_role_invalid")
        self.assertEqual(self.choose("zone-presence",dict(alternative,revision="f"*64))["status"],"reference_role_invalid")

    def test_role_ambiguous_never_autoselects_or_claims_missing_helper(self):
        self.row("sensor.left")["labels"]=["pilotsuite_aussenhelligkeit"]
        self.read()
        result=self.choose("house-lux",None)
        self.assertEqual(result["status"],"reference_role")
        self.assertIsNone(result["configured_reference"])
        self.assertIsNone(result["display_reference"])
        alternative=self.choose("house-lux",self.lux("sensor.left"))
        self.assertIn("native_reference_binding",alternative["runtime_review_required"])
        self.assertEqual(alternative["effect"],"none")
        self.assertEqual(self.c.client.rules,self.rules)

    def test_lost_owner_and_foreign_zone_do_not_gain_authority(self):
        alternate=self.candidate("binary_sensor.unassigned")
        other=next(r for r in self.snapshot["rows"]["reference_roles"] if r["label_id"]!="Flur")
        bad=self.choose("zone-presence",alternate,zone_id=other["zone_id"],label_id=other["label_id"])
        self.assertEqual(bad["status"],"reference_role_invalid")
        self.c.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.assertNotEqual(self.choose("zone-presence",alternate)["status"],"reference_role")
        rows=self.c.request("/snapshot")["rows"]
        self.assertNotIn("reference_roles",rows)
        self.assertNotIn("house_context",rows)

    def test_weather_shared_qualification_with_existing_mood(self):
        self.assertEqual(self.snapshot["rows"]["house_weather"]["condition"],
                         self.house["sources"]["weather"]["values"]["condition"])
        self.row("weather.demo")["labels"].append("pilotsuite_aussenfeuchte")
        self.read()
        self.assertNotIn("house_weather",self.snapshot["rows"])
        self.assertEqual(self.house["sources"]["weather"]["status"],"invalid")

class WeatherStructureRace(TestCase):
    def test_owner_structure_change_clears_house_and_legacy_sources(self):
        from unittest.mock import patch
        from tests import test_alpha149_events as e
        c=e.EventRevision();c.setUp();self.addCleanup(c.doCleanups)
        house.fixture(c.client.home,datetime.now(timezone.utc))
        row=next(r for r in c.client.home["entities"] if r["entity_id"]=="weather.demo")
        prev=c.app._snapshot_rows
        def during(user):
            rows=prev(user)
            row["labels"].append("pilotsuite_aussenfeuchte")
            c.send("entity_registry_updated",action="update",entity_id="weather.demo")
            return rows
        with patch.object(c.app,"_snapshot_rows",side_effect=during):
            response=c.request("/snapshot")
        self.assertNotIn("house_context",response["rows"])
        self.assertNotIn("house_weather",response["rows"])
        self.assertEqual(c.client.writes,[])

class XPathScope(TestCase):
    def test_time_preview_explicitly_marks_rule_paths_as_prior_snapshot(self):
        case=time.Transport();case.setUp();self.addCleanup(case.doCleanups)
        rule=case.case.client.rules["automation.evening"]
        rule["conditions"]=[{"condition":"time","after":"07:00","before":"22:00"}]
        rule["triggers"]=[{"trigger":"time","at":"07:30"}]
        snap=case.case.request("/snapshot")
        case.body["ref"]=snap["layout_ref"]
        case.body["draft"]=time.plan(snap["rows"]["time_sources"])
        case.body["module"]="light"
        first=case.case.request("/zone-services",case.body)
        self.assertEqual(first["native_rule_evidence_status"],"snapshot-not-rechecked")
        [r]=first["native_rule_evidence"]
        self.assertIn({"kind":"time-trigger","path":"triggers/0","times":[{"clock":"07:30:00"}]},r["paths"])
        rule["conditions"][0]["after"]="08:00"
        second=case.case.request("/zone-services",case.body)
        self.assertEqual(second["native_rule_evidence"],first["native_rule_evidence"])
        self.assertEqual(second["native_rule_evidence_status"],"snapshot-not-rechecked")
        self.assertEqual(case.case.client.writes,[])

    def test_not_or_and_are_original_structure_not_flat_positive_claims(self):
        case=time.Transport();case.setUp();self.addCleanup(case.doCleanups)
        rule=case.case.client.rules["automation.evening"]
        rule["conditions"]=[{"condition":"not","conditions":[{"condition":"or","conditions":[
            {"condition":"and","conditions":[{"condition":"time","before":"07:30"}]},
            {"condition":"time","after":"22:00"}]}]}]
        snap=case.case.request("/snapshot")
        [r]=snap["rows"]["native_time_rules"]
        self.assertEqual([[x["operator"] for x in path["logic"]] for path in r["paths"]],
                         [["not","or","and"],["not","or"]])
        self.assertEqual(case.case.client.writes,[])

class WeatherExpiry(TestCase):
    def test_exact_native_house_and_legacy_expiry_match(self):
        from collections import Counter
        from datetime import timedelta
        from unittest.mock import patch
        import ha_user_data as ha
        raw=house.fixture(dict(entities=[],labels=[],states=[],devices=[]),house.NOW)
        state_index={r["entity_id"]:r for r in raw["states"]}
        count=Counter(k for r in raw["entities"] if (k:=ha._color_identity(r)))
        for delta,expected in ((10799.999,True),(10800,False),(10800.001,False)):
            at=house.NOW+timedelta(seconds=delta)
            class Fixed(datetime):
                @classmethod
                def now(cls,tz=None):return at
            with patch.object(ha,"datetime",Fixed):
                legacy=ha._house_weather(raw,state_index,count)
                source=ha.house_context(raw,raw,at)["sources"]["weather"]
            self.assertEqual(legacy is not None,expected)
            self.assertEqual(source["status"]=="observed",expected)


class AnchorSources(TestCase):
    def setUp(self):
        self.c=stock.AppAccess();self.c.setUp();self.addCleanup(self.c.doCleanups)
        self.raw=self.c.client.home
        self.c.client.rules["automation.presence"]=reuse.fixture(self.raw)
        self.direct="binary_sensor.direct"
        self.other="binary_sensor.additional"
        reuse.add(self.raw,self.other,1601,"fixture",labels=["Flur"],cls="motion",state="off")
        reuse.add(self.raw,"binary_sensor.shared",1602,"fixture",labels=["Flur","unrelated"],cls="motion")
        reuse.add(self.raw,"timer.fixture",1603,"timer",labels=["Flur"],state="idle")
        reuse.add(self.raw,"automation.use_anchor",1604,"automation",labels=["Flur"],attrs={"id":"use-anchor"})
        self.c.client.rules["automation.use_anchor"]=dict(id="use-anchor",
            triggers=[dict(trigger="state",entity_id="binary_sensor.anchor",to="on")],
            actions=[dict(action="input_boolean.turn_on",target=dict(entity_id="input_boolean.presence")),
                     dict(action="timer.start",target=dict(entity_id="timer.fixture"))])
        self.rows={r["entity_id"]:r for r in self.raw["entities"]}
        self.states={r["entity_id"]:r for r in self.raw["states"]}
        self.read()
        self.start=deepcopy(self.raw)
        self.rules=deepcopy(self.c.client.rules)
        self.addCleanup(lambda:self.assertEqual(self.c.client.writes,[]))

    def read(self):
        self.snapshot=self.c.request("/snapshot")
        self.assertEqual(self.snapshot["status"],"supplied",self.snapshot)
        self.role=next(r for r in self.snapshot["rows"]["reference_roles"] if r["label_id"]=="Flur")
        self.body=dict(mode="presence-source-review",ref=self.snapshot["layout_ref"],zone_id=self.role["zone_id"],label_id="Flur",
                       anchor=ref(self.role["configured_reference"]),selection=[self.pick(self.direct),self.pick(self.other)])

    def pick(self,id):
        return ref(next(r for r in self.role["candidates"] if r["entity_id"]==id))

    def call(self,**change):
        return self.c.request("/zone-services",dict(self.body,**change))

    def test_existing_roster_and_two_explicit_group_hypotheses_not_native_mode(self):
        result=self.call()
        self.assertEqual(result["status"],"presence_source_review",result)
        self.assertFalse(result["write_supported"])
        self.assertFalse(result["all_consumers_proven"])
        self.assertIsNone(result["configured_group_operator"])
        self.assertEqual([r["entity_id"] for r in result["existing"]],[self.direct])
        self.assertEqual([r["entity_id"] for r in result["added"]],[self.other])
        self.assertEqual(result["omitted"],[])
        self.assertEqual(result["examples"],dict(existing={"any":"on","all":"on"},selection={"any":"on","all":"off"}))
        self.assertEqual(result["consumer_status"],"literal-read")
        consumers={r["entity_id"]:r for r in result["consumers"]}
        self.assertIn("automation.use_anchor",consumers)
        self.assertEqual(consumers["automation.use_anchor"]["helpers"],["input_boolean.presence","timer.fixture"])
        self.assertEqual(consumers["automation.use_anchor"]["references"],["binary_sensor.anchor"])
        self.assertEqual(result["anchor"]["entity_id"],self.body["anchor"]["entity_id"])
        self.assertEqual(self.c.client.rules,self.rules)
        self.assertEqual(self.raw,self.start)

    def test_new_roster_changed_identity_redacted_and_wrong_zone(self):
        from unittest.mock import patch
        st=self.states["binary_sensor.anchor"]["attributes"]
        with patch.dict(st,entity_id=[self.other]):
            self.assertNotEqual(self.call()["status"],"presence_source_review")
        for patch_row in ({"id":"f"*32},{"hidden_by":"user"},{"labels":["unrelated"]},{"device_id":"foreign"}):
            with patch.dict(self.rows[self.other],patch_row):
                self.assertNotEqual(self.call()["status"],"presence_source_review")
        other=next(r for r in self.snapshot["rows"]["reference_roles"] if r["label_id"]!="Flur")
        self.assertNotEqual(self.call(zone_id=other["zone_id"],label_id=other["label_id"])["status"],"presence_source_review")
        for chosen in ([self.pick(self.other)]*2,[self.body["anchor"]],[self.pick("binary_sensor.shared")]):
            self.assertNotEqual(self.call(selection=chosen)["status"],"presence_source_review")

    def test_unknown_not_off_and_native_template_no_group_inference(self):
        self.states[self.other]["state"]="unavailable"
        result=self.call()
        self.assertEqual(result["status"],"presence_source_review")
        self.assertIsNone(result["examples"]["selection"])
        self.assertIsNone(next(r["state"] for r in result["selection"] if r["entity_id"]==self.other))
        self.assertFalse(result["write_supported"])
        none=self.call(selection=[])
        self.assertEqual([r["entity_id"] for r in none["omitted"]],[self.direct])
        self.assertIsNone(none["examples"]["selection"])
        self.states[self.other]["state"]="off"
        self.rows["binary_sensor.anchor"]["platform"]="template"
        self.read()
        template=self.call()
        self.assertFalse(template["native_group"])
        for k in ("existing","added","omitted","examples"):
            self.assertIsNone(template[k])

    def test_revision_changed_and_external_consumer_not_exposed(self):
        self.c.client.rules["automation.use_anchor"]["alias"]="Changed configuration"
        result=self.call()
        self.assertEqual(result["consumer_status"],"changed")
        self.assertEqual(result["consumers"],[])
        self.assertFalse(result["all_consumers_proven"])
        self.rows["automation.use_anchor"]["labels"]=[]
        self.read()
        result=self.call()
        self.assertEqual(result["consumer_status"],"literal-read")
        self.assertNotIn("automation.use_anchor",repr(result))
        self.assertGreaterEqual(result["external_count"],1)

    def test_recheck_at_end_and_lost_owner(self):
        from unittest.mock import patch
        send=self.c.client.send
        hits=[]
        def intercept(raw):
            import json
            msg=json.loads(raw)
            if msg["type"]=="get_states":
                hits.append(1)
                if len(hits)>=2:self.states[self.other]["state"]="on"
            return send(raw)
        with patch.object(self.c.client,"send",side_effect=intercept):
            self.assertNotEqual(self.call()["status"],"presence_source_review")
        self.assertGreaterEqual(len(hits),2)
        self.c.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.assertNotEqual(self.call()["status"],"presence_source_review")

    def test_literal_consumer_changes_during_its_second_read_withdrawn(self):
        from unittest.mock import patch
        import ha_gateway as g
        target="automation.use_anchor"
        original=g.Link.automation_revision_configs
        seen=[]
        def intercept(link,ids,deadline):
            if target in ids:
                seen.append(1)
                if len(seen)==2:self.c.client.rules[target]["alias"]="changed during review"
            return original(link,ids,deadline)
        with patch.object(g.Link,"automation_revision_configs",side_effect=intercept,autospec=True):
            result=self.call()
        self.assertEqual(len(seen),2)
        self.assertEqual(result["consumer_status"],"changed")
        self.assertEqual(result["consumers"],[])
        self.assertFalse(result["write_supported"])


    def test_existing_shared_anchor_sources_report_only_verified_other_zone_assignments(self):
        # This is an existing native membership, never an eligible new shared
        # input. An unrelated ordinary label is not an additional Habituszone.
        self.raw["labels"].append(dict(label_id="qa_misc",name="QA unrelated ordinary tag"))
        row=self.rows["binary_sensor.shared"]
        row["labels"].append("qa_misc")
        self.states["binary_sensor.anchor"]["attributes"]["entity_id"]=[self.direct,"binary_sensor.shared"]
        self.read()
        native=deepcopy(self.raw); rules=deepcopy(self.c.client.rules)
        result=self.call(selection=[self.pick(self.direct),self.pick(self.other)])
        self.assertEqual(result["status"],"presence_source_review")
        existing={r["entity_id"]:r for r in result["existing"]}
        self.assertTrue(existing["binary_sensor.shared"]["local"])
        self.assertTrue(existing["binary_sensor.shared"]["shared"])
        second=next(r for r in self.snapshot["rows"]["reference_roles"] if r["label_id"]=="unrelated")
        self.assertEqual(existing["binary_sensor.shared"]["other_zones"],[
            {"zone_id":second["zone_id"],"label_id":second["label_id"]}])
        self.assertFalse(existing[self.direct]["shared"])
        self.assertEqual(existing[self.direct]["other_zones"],[])
        self.assertEqual(result["omitted"],[existing["binary_sensor.shared"]])
        self.assertTrue(all(not r["shared"] and r["other_zones"]==[] for r in result["selection"]))
        self.assertFalse(result["write_supported"])
        self.assertFalse(result["all_consumers_proven"])
        self.assertIsNone(result["configured_group_operator"])
        self.assertEqual(self.raw,native);self.assertEqual(self.c.client.rules,rules)
        self.assertNotEqual(self.call(selection=[self.pick("binary_sensor.shared")])["status"],"presence_source_review")

    def test_shared_baseline_other_zone_must_remain_current_during_read(self):
        from unittest.mock import patch
        import json
        self.states["binary_sensor.anchor"]["attributes"]["entity_id"]=[self.direct,"binary_sensor.shared"]
        self.read()
        send=self.c.client.send; hits=[]
        def intercept(raw):
            m=json.loads(raw)
            if m["type"]=="config/entity_registry/list":
                hits.append(1)
                if len(hits)==2:self.rows["binary_sensor.other_anchor"]["hidden_by"]="user"
            return send(raw)
        with patch.object(self.c.client,"send",side_effect=intercept):
            result=self.call()
        self.assertEqual(len(hits),2)
        self.assertNotEqual(result["status"],"presence_source_review")
        self.assertFalse(self.c.client.writes)

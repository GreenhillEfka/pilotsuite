"""HA-local V3 clock profile against the existing fictional rule store."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import ha_gateway, ha_rules
from tests import test_alpha200_kelvin as fixed
L,G,R=fixed.L,fixed.G,fixed.R
C=dict(min_kelvin=2200,max_kelvin=4000,manual_guard=G,anchors=[360,600,960,1260],
       night_kelvin=2700,day_kelvin=4200,time_basis="ha_local_clock")


class ClockKelvin(unittest.TestCase):
    def setUp(self):
        k=self.k=fixed.KelvinRule()
        k.setUp()
        self.addCleanup(k.doCleanups)
        self.call=k.call
        self.fields=dict(k.fields,recipe_version=3,color_temperature=deepcopy(C))
        self.base=self.k.snapshot

    def preview(self, **changes):
        p=self.call("/rule-preview",dict(self.fields,**changes))
        self.assertEqual(p["status"],"rule_preview",p)
        return p

    def test_exact_native_preview_and_roundtrip_no_other_writer_or_timer(self):
        p=self.preview(minutes=8,lux="sensor.lux",below=40,time_window={"after":"22:00","before":"06:00"})
        self.assertEqual(p["recipe_version"],3)
        self.assertEqual(p["color_temperature"],C)
        cfg=p["definition"]
        self.assertEqual(len(cfg["triggers"]),1)
        self.assertEqual(cfg["triggers"][0]["for"],{"minutes":8})
        self.assertEqual(cfg["conditions"][-1],ha_rules.color_condition(L,C))
        self.assertEqual(cfg["actions"],[{"action":"light.turn_on","target":{"entity_id":L},
                     "data":{"color_temp_kelvin":ha_rules.clock_kelvin_template(C)}}])
        self.assertEqual(cfg["actions"][0]["data"]["color_temp_kelvin"].count("now()"),1)
        self.assertEqual(self.k.sim.posts,[])
        before=deepcopy(self.k.sim.client.rules["automation.evening"])
        self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_created")
        self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"expired")
        prog=self.call("/snapshot")["rows"]["programs"][R]
        self.assertTrue(prog["managed"])
        self.assertFalse(prog["partial"])
        self.assertEqual(prog["recipe_version"],3)
        self.assertEqual(prog["color_temperature"],C)
        self.assertTrue(prog["steps"][-1]["color_clock"])
        self.assertTrue(prog["steps"][-2]["color_guard"])
        self.assertEqual(self.k.sim.client.rules["automation.evening"],before)
        self.assertFalse(self.k.sim.client.writes)

    def test_bad_profiles_or_conflicting_input_never_get_a_ticket(self):
        for delta in (
            dict(time_basis="browser_clock"),dict(time_basis="native_tod"),dict(anchors=[1,1,3,6]),
            dict(anchors=[1,3,2,4]),dict(anchors=[-1,2,3,4]),dict(anchors=[1,2,3,1440]),
            dict(anchors=[0,1,2,3,4]),dict(anchors=[0,1,2]),dict(anchors=[0,1.1,2,3]),
            dict(anchors=[False,1,2,3]),dict(day_kelvin=0),dict(night_kelvin=5000),
            dict(day_kelvin=20001),dict(day_kelvin=True),dict(kelvin=3500),
            dict(weather_profile="rain"),dict(source="some other controller"),dict(min_kelvin=2000)):
            with self.subTest(delta=delta):
                self.assertNotEqual(self.call("/rule-preview",dict(self.fields,color_temperature=dict(C,**delta)))["status"],"rule_preview")
        for delta in (dict(recipe_version=2),dict(recipe_version=4),dict(color_temperature=self.k.fields["color_temperature"]),
                      dict(when="left"),dict(action="light.turn_off"),dict(music_script="script.finish")):
            self.assertNotEqual(self.call("/rule-preview",dict(self.fields,**delta))["status"],"rule_preview")
        a=deepcopy(self.fields);a.pop("recipe_version")
        self.assertNotEqual(self.call("/rule-preview",a)["status"],"rule_preview")
        self.assertFalse(self.k.sim.posts)
        # Native bounds may deliberately be narrower than desired endpoints;
        # actual HA-native output always clamps without replacing the recipe.
        p=self.preview(color_temperature=dict(C,night_kelvin=1800))
        self.assertEqual(p["color_temperature"]["night_kelvin"],1800)

    def test_stale_capability_and_lock_and_service_before_confirmation(self):
        for row,delta in ((self.k.states[L]["attributes"],dict(max_color_temp_kelvin=3950)),
                          (self.k.states[G],dict(state="on")),
                          (self.k.entities[L],dict(labels=["z00","z01"])),
                          (self.k.sim.client.services["light"]["turn_on"],dict(fields={}))):
            t=self.preview()["ticket"]
            with patch.dict(row,delta):
                self.assertNotEqual(self.call("/rule-create",dict(ticket=t))["status"],"rule_created")
            self.assertEqual(self.call("/rule-create",dict(ticket=t))["status"],"expired")
        self.assertFalse(self.k.sim.posts)

    def test_unknown_clock_template_cannot_roundtrip_as_a_simpler_rule(self):
        p=self.preview()
        cfg=dict(p["definition"],id=p["rule_id"])
        local=set(self.k.entities)
        self.assertEqual(ha_rules.rule_options(cfg,local),dict(recipe_version=3,color_temperature=C))
        for mode in ("other_time","changed_formula","fixed_value","without_color","other_mode","extra_arg","missing_guard"):
            bad=deepcopy(cfg)
            data=bad["actions"][0]["data"]
            if mode=="other_time":data["color_temp_kelvin"]=data["color_temp_kelvin"].replace("now()","utcnow()")
            elif mode=="changed_formula":data["color_temp_kelvin"]+=" "
            elif mode=="fixed_value":data["color_temp_kelvin"]=2800
            elif mode=="without_color":data.clear()
            elif mode=="other_mode":bad["description"]=bad["description"].replace(ha_rules.CLOCK_SUFFIX,ha_rules.COLOR_SUFFIX)
            elif mode=="extra_arg":data["rgb_color"]=[0,1,2]
            else:bad["conditions"].clear()
            self.assertIsNone(ha_rules.rule_options(bad,local),mode)
            self.assertTrue(ha_gateway.configured_flow(bad,local,managed=True)["partial"],mode)

    def test_explicit_v2_to_v3_and_back_same_uid_without_dropping_existing_color(self):
        # The unchanged V2 store exists first; profile change is explicitly
        # reviewed and confirmed on that same native identity.
        v2=self.k.preview()
        uid=v2["rule_id"]
        self.assertEqual(self.call("/rule-create",dict(ticket=v2["ticket"]))["status"],"rule_created")
        self.k.sim.client.home["entities"][-1]["unique_id"]=uid
        writes=[]
        def save(key,rule,change=None):
            self.assertEqual(rule,uid)
            if change is not None:
                writes.append(rule);self.k.sim.db[uid]=self.k.sim.client.rules[R]=dict(change,id=uid)
            return self.k.sim.db[uid]
        with patch("ha_rules.config_request",side_effect=save):
            snap=self.call("/snapshot")
            self.fields.update(ref=snap["layout_ref"],edit=dict(entity_id=R,revision=snap["rows"]["programs"][R]["revision"]))
            p=self.preview()
            self.assertEqual(p["rule_id"],uid)
            self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"],edit=True))["status"],"rule_updated")
            snap=self.call("/snapshot")
            prog=snap["rows"]["programs"][R];self.assertEqual(prog["recipe_version"],3)
            self.fields.update(ref=snap["layout_ref"],edit=dict(entity_id=R,revision=prog["revision"]))
            no_color={k:v for k,v in self.fields.items() if k not in ("recipe_version","color_temperature")}
            self.assertNotEqual(self.call("/rule-preview",no_color)["status"],"rule_preview")
            back=self.preview(recipe_version=2,color_temperature=self.k.fields["color_temperature"])
            self.assertEqual(back["rule_id"],uid)
            self.assertEqual(self.call("/rule-create",dict(ticket=back["ticket"],edit=True))["status"],"rule_updated")
            self.assertEqual(self.call("/snapshot")["rows"]["programs"][R]["recipe_version"],2)
        self.assertEqual(writes,[uid,uid])
        self.assertFalse(self.k.sim.client.writes)


class TimeColorPair(unittest.TestCase):
    def setUp(self):
        from tests.test_alpha200_time_policy import inventory
        k=self.k=fixed.KelvinRule();k.setUp();self.addCleanup(k.doCleanups)
        self.call=k.call
        before=len(k.sim.client.home['entities'])
        self.raw=inventory(k.sim.client.home)
        for i,row in enumerate(self.raw['entities'][before:],start=5000):
            row['id']=f"{i:032x}"
        self.states={r["entity_id"]:r for r in self.raw["states"]}
        self.entries={r["entity_id"]:r for r in self.raw["entities"]}
        self.pair=dict(after="input_datetime.start",before="input_datetime.stop")
        self.absolute=dict(after="05:00",before="08:00")
        self.leaf=[dict(entity_id=L,member_id="registry:"+self.entries[L]["id"])]
        self.color=dict(k.fields,ref=self.call("/snapshot")["layout_ref"],
                        recipe_version=3,color_temperature=deepcopy(C),light_targets=self.leaf)
        self.fields=dict(self.color,time_helpers=self.pair,time_offset_minutes=120,time_window=self.absolute)

    def verify(self,data):
        p=self.call("/rule-preview",data)
        self.assertEqual(p["status"],"rule_preview",p)
        self.assertNotIn("_combined_color_stamp",p)
        self.assertNotIn("_selected_light_stamp",p)
        return p

    def save(self,data):
        p=self.verify(data)
        self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_created")
        self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"expired")
        self.assertEqual(self.k.sim.labels,[(R,["z00"])])
        self.assertEqual(self.entries[G]["labels"],["z00"])
        self.assertEqual(self.entries[L]["labels"],["z00"])
        return p

    def edit_data(self,data):
        snap=self.call("/snapshot")
        p=snap["rows"]["programs"][R]
        self.assertTrue(p["managed"],p)
        self.assertFalse(p["partial"],p)
        return dict(data,ref=snap["layout_ref"],edit=dict(entity_id=R,revision=p["revision"]))

    def updater(self,uid,writes):
        def config(key,rule,change=None):
            self.assertEqual(rule,uid)
            if change is not None:
                writes.append(uid);self.k.sim.db[uid]=self.k.sim.client.rules[R]=dict(change,id=uid)
            return self.k.sim.db[uid]
        return patch("ha_rules.config_request",side_effect=config)

    def confirm_edit(self,data):
        p=self.verify(self.edit_data(data))
        request=dict(ticket=p["ticket"],edit=True)
        self.assertEqual(self.call("/rule-create",request)["status"],"rule_updated")
        self.assertEqual(self.call("/rule-create",request)["status"],"expired")
        return p

    def test_native_clock_color_and_absolute_guard_are_three_independent_checks_one_action(self):
        data=dict(self.fields,lux="sensor.lux",below=40,minutes=3)
        p=self.save(data)
        self.assertEqual(p["time_values"],dict(after="22:00",before="06:00"))
        self.assertEqual(p["effective_time_values"],dict(after="00:00",before="08:00"))
        self.assertEqual(p["light_targets"],self.leaf)
        cfg=p["definition"]
        self.assertEqual(len(cfg["conditions"]),5)
        self.assertEqual(cfg["conditions"][0],dict(condition="numeric_state",entity_id="sensor.lux",below=40))
        c=ha_rules.clock_shift_options(cfg["conditions"][2])
        self.assertEqual(c["time_offset_minutes"],120)
        self.assertEqual(cfg["conditions"][1:3],ha_rules._clock_conditions(self.pair,c["clock_key"],120))
        self.assertEqual(cfg["conditions"][3],dict(condition="time",after="05:00:00",before="08:00:00"))
        self.assertEqual(cfg["conditions"][4],ha_rules.color_condition(L,C))
        self.assertEqual(cfg["actions"],[dict(action="light.turn_on",target=dict(entity_id=L),
                                             data=dict(color_temp_kelvin=ha_rules.clock_kelvin_template(C)))])
        self.assertEqual(cfg["actions"][0]["data"]["color_temp_kelvin"].count("now()"),1)
        self.assertEqual(len(cfg["triggers"]),1)
        snap=self.call("/snapshot")
        native=snap["rows"]["programs"][R]
        self.assertTrue(native["managed"]);self.assertFalse(native["partial"])
        self.assertTrue(native["steps"][2]["clock_guard"])
        self.assertEqual(native["steps"][3]["clock_offset_minutes"],120)
        self.assertEqual(native["steps"][4]["after"],"05:00:00")
        self.assertTrue(native["steps"][5]["color_guard"])
        self.assertTrue(native["steps"][6]["color_clock"])
        self.assertEqual(native["color_temperature"],C)
        self.assertNotIn(self.pair["after"],str(native))
        times=next(r for r in snap["rows"]["native_time_rules"] if r["rule_id"]==R)
        self.assertFalse(times["partial"]);self.assertEqual(len(times["paths"]),2)
        self.assertEqual(times["paths"][0]["clock_offset_minutes"],120)
        self.assertEqual(times["paths"][1]["bounds"],dict(after={'clock':'05:00:00'},before={'clock':'08:00:00'}))
        # Change only a source report after the rule has been saved.
        self.states[self.pair["after"]]["state"]="21:30:00"
        snap=self.call("/snapshot")
        self.assertEqual(snap["rows"]["programs"][R]["color_temperature"],C)
        self.assertEqual(self.k.sim.posts,[p["rule_id"]])
        self.assertFalse(self.k.sim.client.writes)

    def test_existing_color_with_absolute_window_migrates_pair_at_zero_then_shift_and_reset_only_pair(self):
        fixed=dict(self.color,time_window=self.absolute)
        p=self.save(fixed);uid=p["rule_id"]
        initial=deepcopy(self.k.sim.db[uid])
        writes=[]
        with self.updater(uid,writes):
            # Cannot silently turn absolute hours into shifted hours or change
            # the already configured Kelvin values in the same migration.
            for bad in (dict(self.fields),{k:v for k,v in self.fields.items() if k not in ("time_offset_minutes","time_window")},
                        dict(fixed,time_helpers=self.pair,color_temperature=dict(C,day_kelvin=3900))):
                self.assertNotEqual(self.call("/rule-preview",self.edit_data(bad))["status"],"rule_preview")
            attached=dict(fixed,time_helpers=self.pair)
            p0=self.confirm_edit(attached)
            original=deepcopy(self.k.sim.db[uid])
            self.assertEqual(ha_rules._without_clock(original),initial)
            shifted=dict(attached,time_offset_minutes=-45)
            p1=self.confirm_edit(shifted)
            self.assertEqual(p1["effective_time_values"],dict(after="21:15",before="05:15"))
            for key in ("time_helpers","time_offset_minutes","time_window","color_temperature","recipe_version"):
                bad={k:v for k,v in shifted.items() if k!=key}
                self.assertNotEqual(self.call("/rule-preview",self.edit_data(bad))["status"],"rule_preview",key)
            for delta in (dict(time_window=dict(after="04:00",before="08:00")),
                          dict(time_offset_minutes=60,color_temperature=dict(C,night_kelvin=2600)),
                          dict(time_helpers=dict(self.pair,before="input_datetime.late")),
                          dict(time_offset_minutes=60,minutes=8)):
                self.assertNotEqual(self.call("/rule-preview",self.edit_data(dict(shifted,**delta)))["status"],"rule_preview")
            p2=self.confirm_edit(dict(shifted,time_offset_minutes=0))
            self.assertEqual(self.k.sim.db[uid],original)
            self.assertEqual(p2["rule_id"],p1["rule_id"])
            # Still a combined recipe: prior freeze must not remove colour or
            # collapse two independent time conditions.
            oldclient={k:v for k,v in attached.items() if k not in ("time_helpers","recipe_version","color_temperature","time_window")}
            oldclient.update(freeze_time_helpers=self.pair,time_window=dict(after="22:00",before="06:00"))
            self.assertNotEqual(self.call("/rule-preview",self.edit_data(oldclient))["status"],"rule_preview")
        self.assertEqual(writes,[uid]*3);self.assertEqual(self.k.sim.posts,[uid])
        self.assertFalse(self.k.sim.client.writes)

    def test_add_and_edit_color_in_already_linked_shifted_rule_without_losing_time_or_selected_leaf(self):
        plain={k:v for k,v in self.color.items() if k not in ("recipe_version","color_temperature")}
        plain.update(time_helpers=self.pair,time_offset_minutes=120)
        p=self.save(plain);uid=p["rule_id"];base=deepcopy(self.k.sim.db[uid]);writes=[]
        colored=dict(plain,recipe_version=3,color_temperature=deepcopy(C))
        with self.updater(uid,writes):
            self.confirm_edit(colored)
            self.assertEqual(ha_rules._without_color(self.k.sim.db[uid],colored),base)
            revised=dict(C,night_kelvin=2800)
            self.confirm_edit(dict(colored,color_temperature=revised))
            combined=deepcopy(self.k.sim.db[uid])
            self.assertEqual(ha_rules._without_color(combined,colored),base)
            # A fixed absolute gate can be added as its own change.
            self.confirm_edit(dict(colored,color_temperature=revised,time_window=self.absolute))
            guarded=deepcopy(self.k.sim.db[uid])
            self.assertEqual(guarded["conditions"][-2],dict(condition="time",after="05:00:00",before="08:00:00"))
            self.assertEqual(guarded["actions"],combined["actions"])
        self.assertEqual(writes,[uid]*3)
        self.assertEqual(self.k.sim.posts,[uid])
        self.assertFalse(self.k.sim.client.writes)

    def test_fixed_kelvin_can_combine_but_not_invent_group_capability_or_drop_safety(self):
        c=dict(self.k.fields["color_temperature"])
        data=dict(self.fields,recipe_version=2,color_temperature=c,time_offset_minutes=0)
        p=self.verify(data)
        self.assertEqual(p["definition"]["actions"][0]["data"]["color_temp_kelvin"],2700)
        self.assertEqual(p["definition"]["conditions"][-1],ha_rules.color_condition(L,c))
        for delta in (dict(light_targets=self.leaf+[dict(entity_id="light.wall",member_id="registry:"+self.entries["light.wall"]["id"])]),
                      dict(music_script="script.finish"),dict(when="left"),dict(color_temperature=dict(c,manual_guard="input_boolean.other")),
                      dict(color_temperature=None),dict(recipe_version=3)):
            self.assertNotEqual(self.call("/rule-preview",dict(data,**delta))["status"],"rule_preview")
        for record,change in ((self.entries[L],dict(platform="group")),
                          (self.states[L]["attributes"],dict(entity_id=["light.wall"])),
                          (self.states[G],dict(state="on"))):
            with patch.dict(record,change):
                self.assertNotEqual(self.call("/rule-preview",data)["status"],"rule_preview")
        self.assertFalse(self.k.sim.posts)
        self.save(data)
        snap=self.call("/snapshot")["rows"]["programs"][R]
        self.assertEqual(snap["steps"][-1]["kelvin"],2700)
        self.assertFalse(snap["partial"])
        self.assertFalse(self.k.sim.client.writes)

    def test_combined_ticket_rejects_source_leaf_lock_and_capability_drift(self):
        for record,change in ((self.entries[L],dict(unique_id="different")),
                              (self.entries[G],dict(unique_id="different")),
                              (self.states[G],dict(state="on")),
                              (self.states[L]["attributes"],dict(max_color_temp_kelvin=3999)),
                              (self.states[self.pair["after"]],dict(state="21:00:00")),
                              (self.entries[self.pair["before"]],dict(unique_id="different"))):
            with self.subTest(change=change):
                ticket=self.verify(self.fields)["ticket"]
                with patch.dict(record,change):
                    self.assertNotEqual(self.call("/rule-create",dict(ticket=ticket))["status"],"rule_created")
                self.assertEqual(self.call("/rule-create",dict(ticket=ticket))["status"],"expired")
        self.assertFalse(self.k.sim.posts)
        self.assertFalse(self.k.sim.client.writes)

    def test_combined_late_color_guard_change_is_uncertain_no_retry(self):
        p=self.verify(self.fields);original=ha_rules.config_request
        def changed(key,uid,config=None):
            value=original(key,uid,config)
            if config is not None:self.states[G]["state"]="on"
            return value
        with patch("ha_rules.config_request",side_effect=changed):
            req=dict(ticket=p["ticket"])
            self.assertIn(self.call("/rule-create",req)["status"],{"rule_saved_unverified","rule_uncertain"})
            self.assertEqual(self.call("/rule-create",req)["status"],"expired")
        self.assertEqual(self.k.sim.posts,[p["rule_id"]])
        self.assertFalse(self.k.sim.client.writes)

    def test_unknown_absolute_or_color_shape_does_not_become_a_simpler_combined_recipe(self):
        p=self.verify(self.fields)
        cfg=dict(p["definition"],id=p["rule_id"])
        self.assertEqual(ha_rules.rule_options(cfg,set(self.entries))["time_window"],self.absolute)
        for what in ("extra","guard","absolute","color","curve","shift"):
            bad=deepcopy(cfg)
            if what=="extra":bad["conditions"].insert(0,dict(condition="state",entity_id=G,state="off"))
            if what=="guard":bad["conditions"][0]["value_template"]+=" "
            if what=="absolute":bad["conditions"][-2]["weekday"]=["mon"]
            if what=="color":bad["conditions"][-1]["value_template"]+=" "
            if what=="curve":bad["actions"][0]["data"]["color_temp_kelvin"]=bad["actions"][0]["data"]["color_temp_kelvin"].replace("now()","utcnow()")
            if what=="shift":bad["conditions"][1]["value_template"]+=" "
            self.assertIsNone(ha_rules.rule_options(bad,set(self.entries)),what)

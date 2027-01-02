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

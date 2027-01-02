"""Isolated recipe V2: real App endpoints with fictional HA transport only."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import ha_gateway, ha_rules
from tests.new_domain import test_app_access as stock

L="light.kelvin"
G="input_boolean.handsperre"
R="automation.fresh"


class KelvinRule(unittest.TestCase):
    def setUp(self):
        sim=self.sim=stock.RuleTests()
        sim.setUp()
        self.addCleanup(sim.doCleanups)
        self.call=sim.call
        home=sim.client.home
        dev="a0"*16
        home["devices"].append(dict(id=dev,name="Fiction",area_id="z00",labels=[]))
        for i,eid,platform,device,attributes in (
            (621,L,"hue",dev,dict(supported_color_modes=["color_temp"],min_color_temp_kelvin=2200,max_color_temp_kelvin=4000)),
            (622,G,"input_boolean",None,{}),
        ):
            home["entities"].append(dict(id=f"{i:032x}",entity_id=eid,platform=platform,unique_id="fiction-"+str(i),
                labels=["z00"],area_id="z00",device_id=device,disabled_by=None,hidden_by=None))
            home["states"].append(dict(entity_id=eid,state="off",attributes=attributes,last_updated="2027-01-02T10:00:00Z"))
        sim.client.services["light"]["turn_on"]["fields"]={"color_temp_kelvin":{},"brightness_pct":{}}
        self.entities={r["entity_id"]:r for r in home["entities"]}
        self.states={r["entity_id"]:r for r in home["states"]}
        self.snapshot=self.call("/snapshot")
        self.fields=dict(sim.spec,ref=self.snapshot["layout_ref"],target=L,action="light.turn_on",recipe_version=2,
                         color_temperature={"kelvin":2700,"min_kelvin":2200,"max_kelvin":4000,"manual_guard":G})
    def preview(self, changes=None):
        d=self.call("/rule-preview",dict(self.fields,**(changes or {})))
        self.assertEqual(d["status"],"rule_preview",d)
        return d
    def test_roundtrip_preview_confirm_read_and_single_action(self):
        old=deepcopy(self.sim.client.rules["automation.evening"])
        d=self.preview()
        self.assertEqual(d["recipe_version"],2)
        self.assertEqual(d["color_temperature"],self.fields["color_temperature"])
        cfg=d["definition"]
        self.assertEqual(cfg["actions"],[{"action":"light.turn_on","target":{"entity_id":L},"data":{"color_temp_kelvin":2700}}])
        self.assertEqual(cfg["conditions"],[ha_rules.color_condition(L,self.fields["color_temperature"])])
        self.assertFalse(self.sim.posts)
        self.assertEqual(self.call("/rule-create",dict(ticket=d["ticket"]))["status"],"rule_created")
        self.assertEqual(self.call("/rule-create",dict(ticket=d["ticket"]))["status"],"expired")
        self.assertEqual(self.sim.posts,[d["rule_id"]])
        self.assertFalse(self.sim.client.writes)
        snap=self.call("/snapshot")
        prog=snap["rows"]["programs"][R]
        self.assertTrue(prog["managed"])
        self.assertFalse(prog["partial"])
        self.assertEqual(prog["recipe_version"],2)
        self.assertEqual(prog["color_temperature"],self.fields["color_temperature"])
        self.assertEqual(prog["steps"][-1]["kelvin"],2700)
        self.assertTrue(prog["steps"][-2]["color_guard"])
        self.assertEqual(prog["steps"][-2]["references"],[G,L])
        self.assertEqual(self.sim.client.rules["automation.evening"],old)
    def test_existing_brightness_lux_and_time_remain_in_same_action_and_recipe(self):
        h="input_number.level"
        home=self.sim.client.home
        home["entities"].append(dict(id="b1"*16,entity_id=h,platform="input_number",unique_id="fiction-level",
             labels=["z00"],disabled_by=None,hidden_by=None))
        home["states"].append(dict(entity_id=h,state="42",last_updated="2027-01-02T10:00:00Z",attributes={"unit_of_measurement":"%"}))
        self.fields.update(ref=self.call("/snapshot")["layout_ref"],lux="sensor.lux",below=40,
                           time_window={"after":"22:00","before":"06:00"},helpers={"brightness":h})
        d=self.preview()
        cfg=d["definition"]
        self.assertEqual(len(cfg["actions"]),1)
        data=cfg["actions"][0]["data"]
        self.assertEqual(set(data),{"brightness_pct","color_temp_kelvin"})
        self.assertEqual(data["color_temp_kelvin"],2700)
        self.assertEqual(data["brightness_pct"],ha_rules._helper_template("brightness",h))
        self.assertEqual(cfg["conditions"][:2],[{"condition":"numeric_state","entity_id":"sensor.lux","below":40},
                                             {"condition":"time","after":"22:00:00","before":"06:00:00"}])
        self.assertEqual(d["helper_values"],{"brightness":42})
        self.assertEqual(self.call("/rule-create",dict(ticket=d["ticket"]))["status"],"rule_created")
        prog=self.call("/snapshot")["rows"]["programs"][R]
        self.assertFalse(prog["partial"])
        self.assertEqual(prog["steps"][-1]["helper"],h)
        self.assertEqual(prog["steps"][-1]["kelvin"],2700)
        self.assertFalse(self.sim.client.writes)

    def test_incomplete_unsupported_group_and_inapplicable_requests_fail(self):
        c=self.fields["color_temperature"]
        for changes in (dict(recipe_version=1),dict(recipe_version=True),dict(color_temperature=None),
                        dict(color_temperature=dict(c,kelvin=0)),dict(color_temperature=dict(c,kelvin=5000)),
                        dict(color_temperature=dict(c,kelvin=True)),dict(color_temperature=dict(c,min_kelvin=2100)),
                        dict(color_temperature=dict(c,max_kelvin=4100)),dict(color_temperature=dict(c,manual_guard="input_boolean.other")),
                        dict(color_temperature=dict(c,anything=1)),dict(when="left"),dict(action="light.turn_off"),
                        dict(music_script="script.any"),dict(color_temp_kelvin=2700)):
            with self.subTest(changes=changes):
                self.assertNotEqual(self.call("/rule-preview",dict(self.fields,**changes))["status"],"rule_preview")
        for record,changes in (
            (self.entities[L],dict(platform="group")), (self.entities[L],dict(platform="template")),
            (self.entities[L],dict(device_id=None)), (self.entities[L],dict(labels=["z00","z01"])),
            (self.states[L]["attributes"],dict(entity_id=["light.wall"])),
            (self.states[L]["attributes"],dict(supported_color_modes=["rgb"])),
            (self.states[L]["attributes"],dict(min_color_temp_kelvin=None)),
            (self.states[L],dict(state="unavailable")), (self.states[G],dict(state="on")),
            (self.states[G],dict(state="unknown")), (self.states[G]["attributes"],dict(restored=True)),
        ):
            with self.subTest(changes=changes),patch.dict(record,changes):
                self.assertNotEqual(self.call("/rule-preview",self.fields)["status"],"rule_preview")
        with patch.dict(self.sim.client.services["light"]["turn_on"],fields={}):
            self.assertNotEqual(self.call("/rule-preview",self.fields)["status"],"rule_preview")
        self.assertFalse(self.sim.posts)
    def test_confirmation_rechecks_target_capability_identity_guard_and_service(self):
        for record,changes in (
            (self.states[L]["attributes"],dict(max_color_temp_kelvin=3800)),
            (self.states[G],dict(state="on")),
            (self.entities[L],dict(unique_id="other")),
            (self.entities[G],dict(unique_id="other")),
            (self.sim.client.services["light"]["turn_on"],dict(fields={})),
        ):
            ticket=self.preview()["ticket"]
            with self.subTest(changes=changes),patch.dict(record,changes):
                self.assertNotEqual(self.call("/rule-create",dict(ticket=ticket))["status"],"rule_created")
            self.assertEqual(self.call("/rule-create",dict(ticket=ticket))["status"],"expired")
        self.assertFalse(self.sim.posts)
    def test_upgrade_v1_same_uid_explicit_and_never_implicit_downgrade(self):
        plain={k:v for k,v in self.fields.items() if k not in ("recipe_version","color_temperature")}
        d=self.call("/rule-preview",plain)
        self.assertEqual(d["status"],"rule_preview",d)
        uid=d["rule_id"]
        self.assertEqual(self.call("/rule-create",dict(ticket=d["ticket"]))["status"],"rule_created")
        self.sim.client.home["entities"][-1]["unique_id"]=uid
        snap=self.call("/snapshot")
        self.fields.update(ref=snap["layout_ref"],edit=dict(entity_id=R,revision=snap["rows"]["programs"][R]["revision"]))
        writes=[]
        def config(key,rule,change=None):
            self.assertEqual(rule,uid)
            if change is not None:
                writes.append(rule);self.sim.db[uid]=self.sim.client.rules[R]=dict(change,id=uid)
            return self.sim.db[uid]
        with patch("ha_rules.config_request",side_effect=config):
            draft=self.preview()
            self.assertEqual(draft["rule_id"],uid)
            self.assertFalse(writes)
            self.assertEqual(self.call("/rule-create",dict(ticket=draft["ticket"],edit=True))["status"],"rule_updated")
            snap=self.call("/snapshot")
            current=snap["rows"]["programs"][R]
            self.assertEqual(current["color_temperature"],self.fields["color_temperature"])
            self.fields.update(ref=snap["layout_ref"],edit=dict(entity_id=R,revision=current["revision"]))
            dropped={k:v for k,v in self.fields.items() if k not in ("recipe_version","color_temperature")}
            self.assertNotEqual(self.call("/rule-preview",dropped)["status"],"rule_preview")
            changed=self.preview(dict(minutes=8))
            self.assertEqual(changed["definition"]["actions"][0]["data"]["color_temp_kelvin"],2700)
            self.assertEqual(self.call("/rule-create",dict(ticket=changed["ticket"],edit=True))["status"],"rule_updated")
        self.assertEqual(writes,[uid,uid])
        self.assertFalse(self.sim.client.writes)
    def test_guard_truth_and_exact_recipe_variants(self):
        d=self.preview()
        cfg=dict(d["definition"],id=d["rule_id"])
        local=set(self.entities)
        self.assertEqual(ha_rules.rule_options(cfg,local),dict(recipe_version=2,color_temperature=self.fields["color_temperature"]))
        for update in ("omit_marker","omit_guard","alter_guard","omit_color","extra_color"):
            bad=deepcopy(cfg)
            if update=="omit_marker":bad["description"]=bad["description"].removesuffix(ha_rules.COLOR_SUFFIX)
            elif update=="omit_guard":bad["conditions"].clear()
            elif update=="alter_guard":bad["conditions"][-1]["value_template"]+=" "
            elif update=="omit_color":bad["actions"][0].pop("data")
            else:bad["actions"][0]["data"]["rgb_color"]=[0,0,1]
            self.assertIsNone(ha_rules.rule_options(bad,local),update)
            self.assertTrue(ha_gateway.configured_flow(bad,local,managed=True)["partial"],update)

if __name__=="__main__":
    unittest.main()

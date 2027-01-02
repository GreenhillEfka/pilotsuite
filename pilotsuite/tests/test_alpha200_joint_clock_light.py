"""Cross-module proof: exact light selection + independent native clock shift.
Synthetic transport only. Every scenario checks the actual generated rule.
"""
from copy import deepcopy
from unittest.mock import patch
from unittest import TestCase
from tests.new_domain import test_app_access as stock
from tests.test_alpha200_time_policy import inventory
import ha_rules

A,B='input_datetime.start','input_datetime.stop'
PAIR=dict(after=A,before=B)
RULE='automation.fresh'

class JointClockLight(TestCase):
    def setUp(self):
        sim=stock.RuleTests();sim.setUp()
        self.sim=sim;self.addCleanup(sim.doCleanups)
        self.call=sim.call
        raw=self.raw=inventory(sim.client.home)
        self.group="light.wall"
        self.ids=["light.chosen_a","light.chosen_b","light.third"]
        for n,eid in enumerate(self.ids,1801):
            raw["entities"].append(dict(id=f"{n:032x}",entity_id=eid,platform="hue",unique_id=f"leaf-{n}",
                 labels=["z00"],disabled_by=None,hidden_by=None,area_id="z00"))
            raw["states"].append(dict(entity_id=eid,state="on",attributes={"is_hue_group":False}))
        self.rows={r["entity_id"]:r for r in raw["entities"]}
        self.states={r["entity_id"]:r for r in raw["states"]}
        self.rows[self.group].update(platform="group",unique_id="native-group")
        self.attrs=self.states[self.group]["attributes"]
        self.attrs.update(entity_id=self.ids[:2])
        self.fields=dict(sim.spec,ref=self.call("/snapshot")["layout_ref"],target=self.group,action="light.turn_on",
                         light_targets=[self.reference(eid) for eid in self.ids[:2]],
                         time_helpers=PAIR, time_offset_minutes=120)

    def reference(self,eid):
        return dict(entity_id=eid,member_id="registry:"+self.rows[eid]["id"])

    def preview(self,**changes):
        return self.call("/rule-preview",dict(self.fields,**changes))

    def qualified(self,**changes):
        p=self.preview(**changes);self.assertEqual(p["status"],"rule_preview",p)
        self.assertEqual(p["light_targets"],self.fields["light_targets"])
        self.assertEqual(p["target_review"]["members"],self.ids[:2])
        self.assertEqual(p["definition"]["actions"],[
            {"action":"light.turn_on","target":{"entity_id":self.group}}])
        return p

    def test_group_recipe_bind_both_clock_sources_and_selected_lights(self):
        before=deepcopy(self.sim.client.rules)
        p=self.qualified()
        self.assertEqual(p["effective_time_values"],dict(after="00:00",before="08:00"))
        self.assertEqual(p["time_helpers"],PAIR)
        self.assertEqual(p["time_offset_minutes"],120)
        self.assertEqual(p["time_values"],dict(after="22:00",before="06:00"))
        self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_created")
        cfg=self.sim.db[p["rule_id"]]
        self.assertEqual(cfg,dict(p["definition"],id=p["rule_id"]))
        opts=ha_rules.rule_options(cfg,set(self.rows)|{RULE})
        self.assertEqual(opts["time_offset_minutes"],120)
        self.assertEqual(opts["time_helpers"],PAIR)
        self.assertEqual(cfg["actions"],p["definition"]["actions"])
        self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"expired")
        self.assertEqual(self.sim.posts,[p["rule_id"]])
        self.assertEqual(self.sim.client.writes,[])
        self.assertEqual(before,{k:v for k,v in self.sim.client.rules.items() if k!=RULE})
        rows=self.call("/snapshot")["rows"]
        item=rows["programs"][RULE]
        self.assertTrue(item["managed"])
        self.assertFalse(item["partial"])
        self.assertTrue(any(step.get("clock_offset_minutes")==120 for step in item["steps"]))

    def test_group_and_clock_staleness_each_independently_block_ticket(self):
        for drift,restore in (
            (lambda:self.attrs.update(entity_id=[self.ids[1],self.ids[2]]),lambda:self.attrs.update(entity_id=self.ids[:2])),
            (lambda:self.states[A].update(state="21:30:00"),lambda:self.states[A].update(state="22:00:00")),
        ):
            self.fields["ref"]=self.call("/snapshot")["layout_ref"]
            p=self.qualified()
            drift()
            self.assertNotEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_created")
            self.assertEqual(self.sim.posts,[])
            self.assertEqual(self.sim.client.writes,[])
            restore()

    def test_cannot_use_clock_shift_to_relax_light_or_music_bounds(self):
        for extra in (
            dict(time_offset_minutes=721),
            dict(light_targets=[self.reference(self.ids[0]),self.reference(self.ids[2])]),
            dict(action="light.turn_off"),
            dict(music_script="script.finish"),
            dict(time_window={"after":"23:30","before":"00:00"}),
        ):
            self.assertNotEqual(self.preview(**extra)["status"],"rule_preview",extra)
        self.assertEqual(self.sim.posts,[])
        self.assertEqual(self.sim.client.writes,[])

    def test_native_known_opposed_branch_before_and_after_preview(self):
        rival="automation.competing_fixture"
        self.raw["entities"].append(dict(id="c"*32,entity_id=rival,unique_id="rival-fixture",platform="automation",
            area_id="z00",labels=["z00"],disabled_by=None,hidden_by=None))
        self.raw["states"].append(dict(entity_id=rival,state="on",attributes={"id":"rival-fixture"}))
        c={"id":"rival-fixture","triggers":[{"trigger":"state","entity_id":"binary_sensor.p0","from":"off","to":"on"}],
           "conditions":[],"actions":[{"action":"light.turn_on","target":{"entity_id":self.group}}]}
        self.sim.client.rules[rival]=c
        self.fields["ref"]=self.call("/snapshot")["layout_ref"]
        # Revised contract: even a foreign same-direction overlapping
        # active path needs review/reuse. A disjoint literal endpoint or
        # disabled rule remains eligible; no existing rule is changed.
        self.assertEqual(self.preview()["status"],"rule_target_conflict")
        c["actions"][0]["action"]="light.turn_off"
        self.assertEqual(self.preview()["status"],"rule_target_conflict")
        for command in ("light.turn_on","light.turn_off"):
            c["actions"][0].update(action=command,target={"entity_id":self.ids[2]})
            p=self.qualified()
            c["actions"][0]["target"]={"entity_id":self.group}
            self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_target_conflict")
        next(r for r in self.raw["states"] if r["entity_id"]==rival)["state"]="off"
        self.qualified()
        self.assertEqual(self.sim.posts,[])
        self.assertEqual(self.sim.client.writes,[])

    def test_selected_targets_never_drop_explicit_existing_fixed_time(self):
        # The target editor is not the independent time-module removal path.
        no_pair={k:v for k,v in self.fields.items() if k not in ("time_helpers","time_offset_minutes")}
        fixed=dict(no_pair,time_window=dict(after="22:00",before="06:00"))
        p=self.call("/rule-preview",fixed)
        self.assertEqual(p["status"],"rule_preview",p)
        self.assertEqual(self.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_created")
        uid=p["rule_id"];old=deepcopy(self.sim.db[uid])
        snap=self.call("/snapshot")
        body=dict(no_pair,minutes=7,ref=snap["layout_ref"],edit=dict(entity_id=RULE,revision=snap["rows"]["programs"][RULE]["revision"]))
        self.assertEqual(self.call("/rule-preview",body)["status"],"rule_options_review_required")
        self.assertEqual(self.sim.db[uid],old)
        self.assertEqual(self.sim.posts,[uid])
        self.assertEqual(self.sim.client.writes,[])

    def test_literal_nested_competitor_and_multi_anchor(self):
        rival="automation.competing_fixture"
        self.raw["entities"].append(dict(id="c"*32,entity_id=rival,unique_id="rival-fixture",platform="automation",
            area_id="z00",labels=["z00"],disabled_by=None,hidden_by=None))
        self.raw["states"].append(dict(entity_id=rival,state="on",attributes={"id":"rival-fixture"}))
        trigger=dict(trigger="state",entity_id="binary_sensor.p0",**{"from":"off","to":"on"})
        oppose={"action":"light.turn_off","target":{"entity_id":self.group}}
        for t,actions in (
            (dict(trigger,entity_id=["binary_sensor.p0","binary_sensor.other"]),[oppose]),
            (trigger,[{"sequence":[oppose]}]),
            (trigger,[{"parallel":[{"sequence":[oppose]}]}]),
        ):
            self.sim.client.rules[rival]=dict(id="rival-fixture",triggers=[t],conditions=[],actions=actions)
            self.fields["ref"]=self.call("/snapshot")["layout_ref"]
            self.assertEqual(self.preview()["status"],"rule_target_conflict")
        for actions in ([{"sequence":[{"stop":"fixture"},oppose]}],
                        [{"parallel":[{"sequence":[dict(oppose,enabled=False)]}]}]):
            self.sim.client.rules[rival]=dict(id="rival-fixture",triggers=[trigger],conditions=[],actions=actions)
            self.fields["ref"]=self.call("/snapshot")["layout_ref"]
            self.qualified()
        self.assertEqual(self.sim.posts,[])
        self.assertEqual(self.sim.client.writes,[])

    def test_literal_conditional_opposition_and_scan_budget(self):
        rival="automation.competing_fixture"
        self.raw["entities"].append(dict(id="c"*32,entity_id=rival,unique_id="rival-fixture",platform="automation",
            area_id="z00",labels=["z00"],disabled_by=None,hidden_by=None))
        self.raw["states"].append(dict(entity_id=rival,state="on",attributes={"id":"rival-fixture"}))
        trigger=dict(trigger="state",entity_id="binary_sensor.p0",**{"from":"off","to":"on"})
        oppose={"action":"light.turn_off","target":{"entity_id":self.group}}
        for actions,status in (
            ([{"choose":[{"conditions":[],"sequence":[oppose]}]}],"rule_target_conflict"),
            ([{"choose":[{"conditions":[],"sequence":[]}],"default":[oppose]}],"rule_target_conflict"),
            ([{"if":[],"then":[oppose]}],"rule_target_conflict"),
            ([{"if":[],"else":[oppose]}],"rule_target_conflict"),
            ([{"if":[],"then":[{"stop":"fixture"}]},oppose],"rule_target_conflict"),
            ([{"choose":[{"conditions":[],"enabled":False,"sequence":[oppose]}]}],"rule_preview"),
            ([{"variables":{"x":1}}]*4096+[oppose],"rule_target_review_required"),
            ([{"stop":"fixture"}]+[{"variables":{"x":1}}]*4096+[oppose],"rule_preview"),
        ):
            self.sim.client.rules[rival]=dict(id="rival-fixture",triggers=[trigger],conditions=[],actions=actions)
            self.fields["ref"]=self.call("/snapshot")["layout_ref"]
            self.assertEqual(self.preview()["status"],status)
        action=[oppose]
        for _ in range(18):action=[{"sequence":action}]
        self.sim.client.rules[rival]=dict(id="rival-fixture",triggers=[trigger],conditions=[],actions=action)
        self.fields["ref"]=self.call("/snapshot")["layout_ref"]
        self.assertEqual(self.preview()["status"],"rule_target_review_required")
        self.assertEqual(self.sim.posts,[])
        self.assertEqual(self.sim.client.writes,[])

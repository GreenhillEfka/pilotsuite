"""Scoped native light-rule competition and confirmation; synthetic transport only."""
from copy import deepcopy
import json
from unittest import TestCase
from unittest.mock import patch
import ha_rules
from tests import test_scene_module_review as stock


class LightCompetition(TestCase):
    def fixture(self):
        f=stock.SelectedLightTargets();f.setUp()
        self.addCleanup(f.doCleanups)
        return f

    def rival(self,f,actions,trigger=None,*,state="on"):
        eid="automation.competing_fixture"
        f.raw["entities"].append(dict(id="c"*32,entity_id=eid,platform="automation",unique_id="rival-fixture",
            labels=["z01"],area_id="z01",disabled_by=None,hidden_by=None))
        f.raw["states"].append(dict(entity_id=eid,state=state,attributes={"id":"rival-fixture"}))
        t=trigger if trigger is not None else {"trigger":"state","entity_id":"binary_sensor.p0","from":"off","to":"on"}
        c=dict(id="rival-fixture",triggers=t if isinstance(t,list) else [t],actions=actions,conditions=[])
        f.sim.client.rules[eid]=c
        return c

    def fields(self,f,selected):
        fields=dict(f.fields,ref=f.call("/snapshot")["layout_ref"])
        if not selected:fields.pop("light_targets")
        return fields

    @staticmethod
    def command(target,action="light.turn_off"):
        return dict(action=action,target=dict(entity_id=target))

    def test_same_root_leaf_and_foreign_shared_target_both_entry_paths(self):
        for selected in (False,True):
            for target_kind in ("root","leaf","other_group"):
                for action in ("light.turn_on","light.turn_off","light.toggle","homeassistant.turn_on"):
                    with self.subTest(selected=selected,target=target_kind,action=action):
                        f=self.fixture()
                        target=f.group if target_kind=="root" else f.ids[0]
                        if target_kind=="other_group":
                            target="light.other_group"
                            f.raw["entities"].append(dict(id="9"*32,entity_id=target,platform="group",unique_id="other-roster",
                                labels=["z01"],area_id="z01",hidden_by=None,disabled_by=None))
                            f.raw["states"].append(dict(entity_id=target,state="on",attributes={"entity_id":[f.ids[1],f.ids[2]]}))
                        cfg=self.rival(f,[self.command(target,action)])
                        old=deepcopy(cfg)
                        p=f.call("/rule-preview",self.fields(f,selected))
                        self.assertEqual(p["status"],"rule_target_conflict")
                        self.assertEqual(cfg,old)
                        self.assertEqual(f.sim.posts,[])
                        self.assertEqual(f.sim.client.writes,[])

    def test_state_variations_and_repeat_legacy_literal_targets(self):
        for selected in (False,True):
            for t in (dict(platform="state",entity_id="binary_sensor.p0",**{"from":"off"}),
                      dict(trigger="state",entity_id=["binary_sensor.p0","binary_sensor.other"],to=None),
                      dict(trigger="state",entity_id="binary_sensor.p0",not_to="off"),
                      dict(trigger="state",entity_id="binary_sensor.p0",**{"from":None,"to":"on"})):
                f=self.fixture()
                self.rival(f,[{"repeat":{"count":1,"sequence":{"service":"light.turn_off","data":{"entity_id":f.ids[0]}}}}],t)
                self.assertEqual(f.call("/rule-preview",self.fields(f,selected))["status"],"rule_target_conflict")
                self.assertEqual(f.sim.posts,[])
                self.assertEqual(f.sim.client.writes,[])

    def test_unqualified_relevant_selectors_and_rosters_require_review(self):
        for selected in (False,True):
            for kind in ("trigger_bound","mixed_target","opaque_group","cycle","script","template","unknown_branch"):
                with self.subTest(selected=selected,kind=kind):
                    f=self.fixture();t={"trigger":"state","entity_id":"binary_sensor.p0","to":"on"}
                    action=[self.command(f.group)]
                    if kind=="trigger_bound":
                        t=[t]+[dict(trigger="state",entity_id=f"binary_sensor.other{i}") for i in range(128)]
                    elif kind=="mixed_target":
                        action=[dict(action="light.turn_on",target=dict(entity_id=f.ids[2],area_id="z00"))]
                    elif kind in ("opaque_group","cycle"):
                        eid="light.opaque_fixture"
                        f.raw["entities"].append(dict(id="9"*32,entity_id=eid,platform="group",unique_id="other-roster",
                            labels=["z01"],hidden_by=None,disabled_by=None,area_id="z01"))
                        attrs={"entity_id":[eid,f.ids[1]]} if kind=="cycle" else {"group_entities":[f.ids[0]]}
                        f.raw["states"].append(dict(entity_id=eid,state="on",attributes=attrs))
                        action=[self.command(eid)]
                    elif kind=="script":
                        action=[dict(action="script.turn_on",target={"entity_id":"script.opaque_fixture"})]
                    elif kind=="template":
                        action=[dict(action="{{ fixture_service }}")]
                    else:action=[dict(repeat={"count":1})]
                    self.rival(f,action,t)
                    self.assertEqual(f.call("/rule-preview",self.fields(f,selected))["status"],"rule_target_review_required")
                    self.assertEqual(f.sim.posts,[])
                    self.assertEqual(f.sim.client.writes,[])

    def test_disjoint_targets_flanks_disabled_and_unconditional_stop_keep_preview(self):
        for selected in (False,True):
            for mode in ("different_leaf","different_edge","disabled","stop","other_function","zero_repeat"):
                f=self.fixture()
                a=[self.command(f.group,"light.turn_on")]
                t={"trigger":"state","entity_id":"binary_sensor.p0","from":"off","to":"on"}
                state="on"
                if mode=="different_leaf":a=[self.command(f.ids[2],"light.turn_on")]
                elif mode=="different_edge":t.update({"from":"on","to":"off"})
                elif mode=="disabled":state="off"
                elif mode=="stop":a=[{"stop":"fixture"}]+[{"variables":{"x":1}}]*4096+a
                elif mode=="other_function":a=[dict(action="switch.turn_on",target={"entity_id":"switch.fixture"})]
                else:a=[dict(repeat={"count":0,"sequence":a})]
                c=self.rival(f,a,t,state=state);prior=deepcopy(c)
                p=f.call("/rule-preview",self.fields(f,selected))
                self.assertEqual(p["status"],"rule_preview",p)
                self.assertEqual(c,prior)
                self.assertEqual(f.sim.posts,[])
                self.assertEqual(f.sim.client.writes,[])

    def test_rival_changed_between_preview_and_save_no_write_or_replay(self):
        for selected in (False,True):
            for action in ("light.turn_on","light.turn_off"):
                f=self.fixture()
                c=self.rival(f,[self.command(f.ids[2],action)])
                p=f.call("/rule-preview",self.fields(f,selected))
                self.assertEqual(p["status"],"rule_preview",p)
                c["actions"]=[self.command(f.ids[0],action)]
                self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_target_conflict")
                self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"]))["status"],"expired")
                self.assertEqual(f.sim.posts,[])
                self.assertEqual(f.sim.client.writes,[])

    def test_post_label_implicit_and_explicit_roster_no_receipt_or_replay(self):
        for selected in (False,True):
            f=self.fixture();p=f.call("/rule-preview",self.fields(f,selected))
            self.assertEqual(p["status"],"rule_preview",p)
            previous=f.sim.client.send
            def drift(raw):
                m=json.loads(raw)
                if m["type"]=="config/entity_registry/update":
                    f.attrs["entity_id"]=[f.ids[0],f.ids[2]]
                return previous(raw)
            f.sim.client.send=drift
            self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_saved_unverified")
            self.assertFalse(f.call("/snapshot")["rows"]["programs"]["automation.fresh"]["managed"])
            self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"]))["status"],"expired")
            self.assertEqual(f.sim.posts,[p["rule_id"]])
            self.assertEqual(f.sim.client.writes,[])

    def test_post_label_rival_becomes_same_or_opposed_no_receipt(self):
        for selected in (False,True):
            for action in ("light.turn_on","light.turn_off"):
                f=self.fixture()
                c=self.rival(f,[self.command(f.ids[2],action)])
                p=f.call("/rule-preview",self.fields(f,selected))
                self.assertEqual(p["status"],"rule_preview",p)
                previous=f.sim.client.send
                def drift(raw):
                    m=json.loads(raw)
                    if m["type"]=="config/entity_registry/update":
                        c["actions"]=[self.command(f.ids[0],action)]
                    return previous(raw)
                f.sim.client.send=drift
                self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"]))["status"],"rule_saved_unverified")
                self.assertFalse(f.call("/snapshot")["rows"]["programs"]["automation.fresh"]["managed"])
                self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"]))["status"],"expired")
                self.assertEqual(f.sim.posts,[p["rule_id"]])
                self.assertEqual(f.sim.client.writes,[])

    def test_owned_retarget_same_logical_slot_disabled_or_active_no_second_uid(self):
        for selected in (False,True):
            f=self.fixture()
            uid,_,fields=f._create_and_replace()
            p=f.call("/rule-preview",fields)
            self.assertEqual(p["status"],"rule_preview",p)
            edits=[]
            with f._record_edit(edits):
                self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"],edit=True))["status"],"rule_updated")
            after=deepcopy(f.sim.db[uid])
            row=next(s for s in f.raw["states"] if s["entity_id"]=="automation.fresh")
            for enabled in ("on","off"):
                row["state"]=enabled
                fresh=self.fields(f,selected)
                fresh["target"]=f.ids[2]
                if selected:fresh["light_targets"]=[f.reference(f.ids[2])]
                self.assertEqual(f.call("/rule-preview",fresh)["status"],"rule_exists")
            self.assertEqual(f.sim.db[uid],after)
            self.assertEqual(f.sim.posts,[uid])
            self.assertEqual(edits,[uid])
            self.assertEqual(f.sim.client.writes,[])

    def test_uncertain_edit_prior_receipt_mismatch_never_creates_second_slot(self):
        for selected in (False,True):
            f=self.fixture()
            uid,old,fields=f._create_and_replace()
            p=f.call("/rule-preview",fields)
            self.assertEqual(p["status"],"rule_preview",p)
            edits=[]
            with f._record_edit(edits,after_write=lambda:f.attrs.update(entity_id=[f.ids[1],f.ids[2]])):
                self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"],edit=True))["status"],"rule_uncertain")
            native=deepcopy(f.sim.db[uid])
            self.assertNotEqual(native,old)
            f.attrs["entity_id"]=f.ids[:2]
            row=next(s for s in f.raw["states"] if s["entity_id"]=="automation.fresh")
            for enabled in ("on","off"):
                row["state"]=enabled
                snap=f.call("/snapshot")
                self.assertFalse(snap["rows"]["programs"]["automation.fresh"]["managed"])
                req=dict(self.fields(f,selected),target=f.ids[2])
                if selected:req["light_targets"]=[f.reference(f.ids[2])]
                self.assertEqual(f.call("/rule-preview",req)["status"],"rule_target_review_required")
            # An independently requested opposite edge remains distinct.
            other=dict(req,when="left",action="light.turn_off")
            self.assertEqual(f.call("/rule-preview",other)["status"],"rule_preview")
            self.assertEqual(f.sim.db[uid],native)
            self.assertEqual(f.sim.posts,[uid])
            self.assertEqual(edits,[uid])
            self.assertEqual(f.sim.client.writes,[])

    def test_disabled_foreign_copy_without_receipt_is_not_claimed_or_blocked(self):
        f=self.fixture()
        req=self.fields(f,False)
        p=f.call("/rule-preview",req)
        self.assertEqual(p["status"],"rule_preview",p)
        uid="pilotsuite_v1_"+"7"*40
        eid="automation.foreign_copy"
        f.raw["entities"].append(dict(id="9"*32,entity_id=eid,platform="automation",unique_id=uid,
             labels=["z00"],area_id="z00",disabled_by=None,hidden_by=None))
        f.raw["states"].append(dict(entity_id=eid,state="off",attributes={"id":uid}))
        f.sim.client.rules[eid]=dict(p["definition"],id=uid)
        self.assertIsNotNone(ha_rules._declaration(f.sim.client.rules[eid],{r["entity_id"] for r in f.raw["entities"]}))
        snap=f.call("/snapshot")
        self.assertFalse(snap["rows"]["programs"][eid]["managed"])
        req["ref"]=snap["layout_ref"]
        self.assertEqual(f.call("/rule-preview",req)["status"],"rule_preview")
        self.assertEqual(f.sim.posts,[])
        self.assertEqual(f.sim.client.writes,[])

    def test_external_changes_after_uncertain_edit_still_require_prior_slot_review(self):
        for kind in ("description","condition"):
            for selected in (False,True):
                f=self.fixture()
                uid,old,fields=f._create_and_replace()
                p=f.call("/rule-preview",fields)
                self.assertEqual(p["status"],"rule_preview",p)
                edits=[]
                with f._record_edit(edits,after_write=lambda:f.attrs.update(entity_id=[f.ids[1],f.ids[2]])):
                    self.assertEqual(f.call("/rule-create",dict(ticket=p["ticket"],edit=True))["status"],"rule_uncertain")
                f.attrs["entity_id"]=f.ids[:2]
                cfg=f.sim.db[uid]
                if kind=="description":cfg["description"]="External review fixture"
                else:cfg["conditions"]=[{"condition":"state","entity_id":f.ids[2],"state":"on"}]
                self.assertIsNone(ha_rules._declaration(cfg,{r["entity_id"] for r in f.raw["entities"]}))
                row=next(r for r in f.raw["states"] if r["entity_id"]=="automation.fresh")
                for enabled in ("off","on"):
                    row["state"]=enabled
                    snap=f.call("/snapshot")
                    self.assertFalse(snap["rows"]["programs"]["automation.fresh"]["managed"])
                    req=dict(self.fields(f,selected),target=f.ids[2])
                    if selected:req["light_targets"]=[f.reference(f.ids[2])]
                    self.assertEqual(f.call("/rule-preview",req)["status"],"rule_target_review_required")
                # Prove a different state edge has not been silently blocked.
                other=dict(req,when="left",action="light.turn_off")
                self.assertEqual(f.call("/rule-preview",other)["status"],"rule_preview")
                self.assertEqual(f.sim.posts,[uid])
                self.assertEqual(edits,[uid])
                self.assertEqual(f.sim.client.writes,[])

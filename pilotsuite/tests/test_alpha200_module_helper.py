"""Role-scoped helper value confirmation, installed synthetic App transport."""
from copy import deepcopy
import unittest
from tests.test_alpha158_rule_bindings import BoundRule, RULE, IDS

class ModuleValue(unittest.TestCase):
    def setUp(self):
        self.case=BoundRule();self.case.setUp();self.addCleanup(self.case.doCleanups)
        self.call=self.case.call
        self.client=self.case.sim.client
        self.action=dict(action="input_number.set_value",target={"entity_id":IDS["duration"]},data={"value":9})
        self.client.services["input_number"]={"set_value":{"fields":{"value":{}}}}
        self.case.states[IDS["duration"]]["attributes"].update(min=0,max=60,step=1)
        draft=self.case.preview()
        self.assertEqual(self.call("/rule-create",dict(ticket=draft["ticket"]))["status"],"rule_created")
        self.client.home["entities"][-1]["unique_id"]=draft["rule_id"]
        snap=self.call("/snapshot")
        helper=self.case.entities[IDS["duration"]]
        self.selection=dict(ref=snap["layout_ref"],zone_id=self.case.fields["zone_id"],label_id="z00",
            member_id="registry:"+helper["id"],entity_id=helper["entity_id"],rule_id=RULE,
            revision=snap["rows"]["programs"][RULE]["revision"])
        self.assertEqual(self.client.writes,[])

    def plan(self):
        reply=self.call("/preview",dict(module_helper=self.selection,action=self.action))
        self.assertEqual(reply["status"],"preview",reply)
        self.assertEqual(reply["module_helper"],self.selection)
        self.assertEqual(reply["helper_baseline"]["state"],"0.0")
        self.assertEqual(self.client.writes,[])
        return dict(ticket=reply["ticket"],action=self.action)

    def test_consumer_added_during_last_definition_read_cancels_helper(self):
        import json
        req=self.plan()
        send=self.client.send
        inserted=[]
        def change(raw):
            send(raw)
            if json.loads(raw)["type"]=="automation/config" and not inserted:
                old=self.client.rules[RULE]
                eid="automation.new"
                self.client.rules[eid]=dict(deepcopy(old),id="new")
                self.client.home["entities"].append(dict(id="b3"*16,unique_id="new",
                     entity_id=eid,platform="automation",labels=[],hidden_by=None,disabled_by=None))
                self.client.home["states"].append(dict(entity_id=eid,state="on",attributes={"id":"new"}))
                inserted.append(eid)
        self.client.send=change
        result=self.call("/execute",req)
        self.assertEqual(inserted,["automation.new"])
        self.assertEqual((result["status"],self.client.writes),("target_changed",[]))
        self.assertEqual(self.call("/execute",req)["status"],"expired")

    def test_exact_module_helper_can_confirm_once(self):
        req=self.plan()
        self.assertEqual(self.call("/execute",req)["status"],"completed")
        self.assertEqual(len(self.client.writes),1)
        self.assertEqual(self.call("/execute",req)["status"],"expired")
        self.assertEqual(len(self.client.writes),1)

    def test_changed_consumer_role_and_foreign_writer_block(self):
        for eid,mutation in (
            (RULE,lambda cfg:cfg["triggers"][0].update({"for":{"minutes":7}})),
            (RULE,lambda cfg:cfg["actions"][0].update({"target":{"entity_id":"light.other"}})),
            ("automation.evening",lambda cfg:cfg["actions"][0].update({"target":{"entity_id":"light.other"}}))):
            req=self.plan()
            cfg=self.client.rules[eid]
            before=deepcopy(cfg)
            mutation(cfg)
            try:
                self.assertIn(self.call("/execute",req)["status"],{"target_changed","expired"})
                self.assertEqual(self.call("/execute",req)["status"],"expired")
                self.assertEqual(self.client.writes,[])
            finally:
                cfg.clear();cfg.update(before)

    def test_invalid_module_selection_or_generic_helper_without_binding(self):
        for change in ({"rule_id":"automation.evening"},{"revision":"a"*64},
                       {"member_id":"registry:"+"0"*32},{"ref":"unknown"}):
            self.assertNotEqual(self.call("/preview",dict(module_helper=dict(self.selection,**change),action=self.action))["status"],"preview")
        # A plain HA action explicitly selected outside the module remains
        # the same general route, not a secretly qualified module command.
        ordinary=self.call("/preview",self.action)
        self.assertEqual(ordinary["status"],"preview")
        self.assertNotIn("module_helper",ordinary)
        self.client.rules[RULE]["actions"][0]["target"]["entity_id"]="light.other"
        self.assertEqual(self.call("/execute",dict(ticket=ordinary["ticket"],action=self.action))["status"],"completed")
        self.assertEqual(len(self.client.writes),1)

    def test_before_preview_external_revision_and_missing_coverage(self):
        cfg=self.client.rules[RULE]
        before=deepcopy(cfg)
        cfg["alias"]="External edit"
        self.assertNotEqual(self.call("/preview",dict(module_helper=self.selection,action=self.action))["status"],"preview")
        cfg.clear();cfg.update(before)
        req=self.plan()
        del self.client.rules["automation.evening"]
        self.assertEqual(self.call("/execute",req)["status"],"rule_unavailable")
        self.assertEqual(self.client.writes,[])


    def test_expensive_census_not_added_to_any_read_or_general_action(self):
        from unittest.mock import patch
        with patch("ha_gateway._automation_revision_review",side_effect=AssertionError("unexpected census")):
            self.assertEqual(self.call("/snapshot")["status"],"supplied")
            self.assertEqual(self.call("/catalog",{})["status"],"catalog")
            reply=self.call("/preview",self.action)
            self.assertEqual(reply["status"],"preview")
            self.assertEqual(self.call("/execute",dict(ticket=reply["ticket"],action=self.action))["status"],"completed")

    def reread(self, role="duration"):
        eid=IDS[role]
        snap=self.call("/snapshot")
        self.assertNotIn("_helper_contracts",snap["rows"])
        self.selection.update(ref=snap["layout_ref"],entity_id=eid,revision=snap["rows"]["programs"][RULE]["revision"],
                              member_id="registry:"+self.case.entities[eid]["id"])
        self.action["target"]["entity_id"]=eid

    def test_consumers_keep_the_same_endpoints_and_units_across_both_boundaries(self):
        from unittest.mock import patch
        for row,change in (
            (self.case.entities["light.wall"],dict(id="b"*32)),
            (self.case.entities["light.wall"],dict(labels=["z01"])),
            (self.case.entities["light.wall"],dict(unique_id="other")),
            (self.case.entities["sensor.lux"],dict(id="b"*32)),
            (self.case.states["sensor.lux"]["attributes"],dict(unit_of_measurement="°C")),
            (self.case.states["sensor.lux"],dict(state="unavailable")),
            (self.case.entities[IDS["threshold"]],dict(id="b"*32)),
            (self.case.states["light.wall"]["attributes"],dict(supported_color_modes=["onoff"]))):
            with self.subTest(change=change):
                req=self.plan()
                with patch.dict(row,change):
                    self.assertIn(self.call("/execute",req)["status"],{"target_changed","expired"})
                    self.assertEqual(self.call("/execute",req)["status"],"expired")
                    self.assertEqual(self.call("/preview",dict(module_helper=self.selection,
                                                               action=self.action))["status"],"target_changed")
                self.assertEqual(self.client.writes,[])

    def test_reading_drift_and_unrelated_renumbering_are_not_structural_changes(self):
        req=self.plan()
        self.case.states["sensor.lux"]["state"]="7"
        self.case.entities["sensor.t1"]["id"]="d"*32
        self.case.states["light.wall"]["attributes"]["brightness"]=52
        self.assertEqual(self.call("/execute",req)["status"],"completed")
        self.assertEqual(len(self.client.writes),1)

    def test_same_size_group_and_unchanged_shared_consumer_are_bound(self):
        # This second automation consumes the same helper. Its group target
        # and member are not part of the selected rule.
        self.client.rules["automation.evening"].update(triggers=[
            {"trigger":"numeric_state","entity_id":IDS["duration"],"above":0}],
            conditions=[],actions=[{"action":"light.turn_on","target":{"entity_id":"light.pair"}}])
        for i,k in enumerate(("pair","x","y")):
            eid="light."+k
            self.client.home["entities"].append(dict(id=f"{710+i:032x}",entity_id=eid,labels=["z00"],
                platform="group" if i==0 else "demo",unique_id=k,hidden_by=None,disabled_by=None))
            self.client.home["states"].append(dict(entity_id=eid,state="on",attributes={}))
        pair=self.client.home["states"][-3]["attributes"]
        pair["entity_id"]=["light.x","light.y"]
        self.reread()
        req=self.plan()
        pair["entity_id"]=["light.wall","light.y"]
        self.assertIn(self.call("/execute",req)["status"],{"target_changed","expired"})
        self.assertEqual(self.client.writes,[])
        pair["entity_id"]=["light.x","light.y"]
        req=self.plan()
        self.client.home["entities"][-2]["id"]="a"*32
        self.assertIn(self.call("/execute",req)["status"],{"target_changed","expired"})
        self.assertEqual(self.client.writes,[])

    def test_recipe_contract_can_be_narrower_than_ha_editor_range(self):
        for role,maximum,step,bad,good in (("duration",1800,0.5,[0.5,1500],1440),
                                           ("brightness",100,0.5,[0,30.5],100),
                                           ("threshold",250000,1,[0,200001],200000)):
            attrs=self.case.states[IDS[role]]["attributes"]
            attrs.update(min=0,max=maximum,step=step)
            self.reread(role)
            for value in [*bad,good]:
                with self.subTest(role=role,value=value):
                    self.action["data"]["value"]=value
                    r=self.call("/preview",dict(module_helper=self.selection,action=self.action))
                    self.assertEqual(r["status"],"preview" if value==good else "target_changed")
                    self.assertEqual(self.client.writes,[])

    def test_opaque_target_defers_to_native_view_without_changing_general_action(self):
        self.client.rules["automation.evening"]["conditions"]=[
            {"condition":"numeric_state","entity_id":IDS["duration"],"above":0}]
        self.reread()
        self.assertEqual(self.call("/preview",dict(module_helper=self.selection,action=self.action))["status"],
                         "target_changed")
        self.assertEqual(self.call("/preview",self.action)["status"],"preview")
        self.assertEqual(self.client.writes,[])

    def test_change_during_confirmation_census_is_not_missed(self):
        import ha_gateway
        from unittest.mock import patch
        req=self.plan()
        original=ha_gateway._automation_revision_review
        def during(*args,**kw):
            result=original(*args,**kw)
            self.case.entities["light.wall"]["id"]="b"*32
            return result
        with patch.object(ha_gateway,"_automation_revision_review",side_effect=during) as review:
            self.assertIn(self.call("/execute",req)["status"],{"target_changed","expired"})
            review.assert_called_once()
        self.assertEqual(self.client.writes,[])

    def test_bad_group_never_breaks_snapshot_or_turns_into_direct_authority(self):
        lamp=self.case.entities["light.wall"]
        lamp["platform"]="group"
        attrs=self.case.states["light.wall"]["attributes"]
        for members in ([],["light.wall"],["light.lost"],["light.dup","light.dup"]):
            with self.subTest(members=members):
                attrs["entity_id"]=members
                self.reread()
                self.assertEqual(self.call("/preview",dict(module_helper=self.selection,
                                                            action=self.action))["status"],"target_changed")
        self.assertEqual(self.client.writes,[])

    def test_external_fractional_numeric_condition_does_not_inherit_duration_recipe(self):
        eid=IDS["duration"]
        self.case.states[eid]["attributes"].update(step=0.5)
        self.client.rules[RULE].update(id="external",alias="external",description="external",
            triggers=[{"trigger":"numeric_state","entity_id":eid,"above":2}], conditions=[],
            actions=[{"action":"light.turn_on","target":{"entity_id":"light.wall"}}])
        self.client.home["entities"][-1]["unique_id"]="external"
        self.client.home["states"][-1]["attributes"]["id"]="external"
        self.reread()
        self.action["data"]["value"]=0.5
        self.assertEqual(self.call("/preview",dict(module_helper=self.selection,
                                                    action=self.action))["status"],"preview")
        self.assertEqual(self.client.writes,[])

    def test_consumer_disappears_during_native_review(self):
        from unittest.mock import patch
        import ha_gateway
        req=self.plan()
        original=ha_gateway._automation_revision_review
        def during(*args,**kw):
            result=original(*args,**kw)
            self.client.home["entities"][-1]["id"]="a"*32
            return result
        with patch.object(ha_gateway,"_automation_revision_review",side_effect=during):
            self.assertIn(self.call("/execute",req)["status"],{"target_changed","expired"})
        self.assertEqual(self.client.writes,[])

    def test_group_entities_and_hue_group_are_not_single_endpoint_proofs(self):
        lamp=self.case.entities["light.wall"]
        lamp["platform"]="hue"
        attrs=self.case.states["light.wall"]["attributes"]
        attrs.update(is_hue_group=True)
        self.reread()
        self.assertEqual(self.call("/preview",dict(module_helper=self.selection,
                                                    action=self.action))["status"],"target_changed")
        for i,k in enumerate(("x","y")):
            eid="light."+k
            self.client.home["entities"].append(dict(id=f"{730+i:032x}",entity_id=eid,labels=["z00"],
                platform="hue",unique_id=k,hidden_by=None,disabled_by=None))
            self.client.home["states"].append(dict(entity_id=eid,state="on",attributes={"is_hue_group":False}))
        attrs["group_entities"]=["light.x"]
        self.reread()
        req=self.plan()
        attrs["group_entities"]=["light.y"]
        self.assertIn(self.call("/execute",req)["status"],{"target_changed","expired"})
        attrs["entity_id"]=["light.x"]
        self.reread()
        self.assertEqual(self.call("/preview",dict(module_helper=self.selection,
                                                    action=self.action))["status"],"target_changed")
        self.assertEqual(self.client.writes,[])

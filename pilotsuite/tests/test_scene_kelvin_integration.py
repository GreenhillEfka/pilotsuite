"""Cross-branch normal App regression. Simulated native store; no device calls."""
from copy import deepcopy
from unittest import TestCase
from tests import test_alpha200_clock_kelvin as clock
from tests import test_scene_module_review as scene
from tests import test_alpha200_kelvin as fixed

class IntegratedSceneAndColor(TestCase):
    def clock(self):
        fixture=clock.ClockKelvin()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        return fixture
    def test_v3_census_binds_other_rule_even_while_color_guard_unchanged(self):
        k=self.clock()
        d=k.preview()
        sim=k.k.sim
        # A normal user changed another native rule before confirmation.
        sim.client.rules["automation.evening"]["actions"]=[
            {"action":"light.turn_on","target":{"entity_id":fixed.L}}]
        after=deepcopy(sim.client.rules)
        self.assertEqual(k.call("/rule-create",{"ticket":d["ticket"]})["status"],"expired")
        self.assertEqual(sim.client.rules,after)
        self.assertEqual(sim.posts,[])
        self.assertEqual(sim.client.writes,[])
    def test_scene_and_group_review_are_not_color_recipes(self):
        sample=scene.ScopedSceneReview()
        sample.setUp()
        self.addCleanup(sample.doCleanups)
        d=sample.plan()
        self.assertEqual(d["target_review"]["kind"],"scene")
        for version,fields in ((2,dict(kelvin=2700,min_kelvin=2200,max_kelvin=4000,manual_guard=fixed.G)),
                               (3,clock.C)):
            reply=sample.call("/rule-preview",dict(sample.spec,recipe_version=version,color_temperature=fields))
            self.assertNotEqual(reply["status"],"rule_preview")
        self.assertEqual(sample.sim.posts,[])
        self.assertEqual(sample.sim.client.writes,[])
    def test_v3_group_remains_ineligible_even_with_color_mode_report(self):
        k=self.clock()
        d=k.preview()
        sim=k.k.sim
        r=k.k.entities[fixed.L]
        r["platform"]="group"
        k.k.states[fixed.L]["attributes"]["entity_id"]=["light.wall"]
        self.assertNotEqual(k.call("/rule-create",{"ticket":d["ticket"]})["status"],"rule_created")
        k.fields["ref"]=k.call("/snapshot")["layout_ref"]
        self.assertNotEqual(k.call("/rule-preview",k.fields)["status"],"rule_preview")
        self.assertFalse(sim.posts or sim.client.writes)

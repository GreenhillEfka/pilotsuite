"""Fictional saved HA zone rules, without credentials, sockets or writes."""
import unittest
from unittest.mock import patch

import ha_gateway as gateway
from tests.new_domain import test_app_access as stock


class ConfiguredFlow(unittest.TestCase):
    def setUp(self):
        self.trigger = {"trigger":"state","entity_id":"binary_sensor.anchor",
                        "from":"on","to":"off","for":{"minutes":7}}
        self.condition = {"condition":"numeric_state","entity_id":"sensor.temp","below":30}
        self.cfg = {"id":"a1","triggers":[self.trigger],"conditions":[self.condition],
                    "actions":[{"action":"scene.turn_on","target":{"entity_id":"scene.evening"}}]}
        self.local = {"binary_sensor.anchor","sensor.temp","scene.evening"}

    def test_only_confirmed_managed_config_roundtrips_delay_and_threshold(self):
        client = stock.Client()
        client.home["states"][1]["attributes"].update(device_class="illuminance",unit_of_measurement="lx")
        client.home["states"].append(dict(entity_id="automation.entry",state="off",attributes={"id":"a1"}))
        client.home["entities"].append(dict(entity_id="automation.entry",labels=["Flur"],id="b"*32,
                                             disabled_by=None,hidden_by=None))
        client.rules["automation.entry"] = self.cfg
        with patch.object(gateway,"connect",return_value=client), gateway.channel("synthetic") as link:
            for managed in (True,False):
                programs = gateway.zone_programs(link,"habitus_zone",lambda cfg: managed)["programs"]
                rule = programs["automation.entry"]
                self.assertIs(rule["managed"], managed)
                self.assertFalse(rule["partial"])
                self.assertEqual(rule["edges"], [[0,1],[1,2]])
                trigger, condition, action = rule["steps"]
                self.assertEqual([trigger.get(k) for k in ("from","to","minutes")],
                                 ["on","off",7] if managed else [None,None,None])
                self.assertEqual(condition.get("below"),30 if managed else None)
                self.assertEqual(set(action),{"kind","label","entity","references"})
        self.assertEqual(client.writes,[])
        self.assertEqual(sum(m["type"]=="automation/config" for m in client.commands),2)

    def test_immediate_and_boundary_values_are_distinct(self):
        del self.trigger["for"]
        self.trigger.update({"from":"off","to":"on"})
        for minutes, below in [(0,1),(1440,200000)]:
            if minutes:
                self.trigger["for"] = {"minutes":minutes}
            self.condition["below"] = below
            trigger, condition, _ = gateway.configured_flow(self.cfg,self.local,managed=True)["steps"]
            self.assertEqual((trigger["from"],trigger["to"],trigger["minutes"]),("off","on",minutes))
            self.assertEqual(condition["below"],below)

    def test_foreign_malformed_or_extended_fields_have_no_display_values(self):
        for delay, below in [(None,None),({"minutes":True},True),({"minutes":1441},200001),
                             ({"minutes":5,"seconds":12},"{{ other }}"),({"minutes":0},0)]:
            self.trigger["for"] = delay
            self.condition["below"] = below
            rule = gateway.configured_flow(self.cfg,self.local,managed=True)
            self.assertTrue(rule["partial"])
            self.assertNotIn("minutes",rule["steps"][0])
            self.assertNotIn("below",rule["steps"][1])
        self.trigger["for"] = {"minutes":7}
        self.condition["below"] = 30
        for local in ({"scene.evening"},self.local):
            if local==self.local:
                self.trigger["from"]="off"
                self.condition["attribute"]="other"
            rule = gateway.configured_flow(self.cfg,local,managed=True)
            self.assertTrue(rule["partial"])
            self.assertNotIn("from",rule["steps"][0])
            self.assertNotIn("below",rule["steps"][1])
    def test_opposite_light_command_is_visible_but_never_a_standard_label_candidate(self):
        lamp = "light.hall"
        cfg = dict(id="stop", triggers=[self.trigger],
                   conditions=[dict(condition="time", after="19:00", before="22:00")],
                   actions=[dict(action="light.turn_on", entity_id=lamp)])
        flow = gateway.configured_flow(cfg, self.local | {lamp})
        self.assertFalse(flow["partial"])
        steps = flow["steps"]
        self.assertEqual([steps[0].get(k) for k in ("from", "to")], ["on", "off"])
        self.assertIsNone(gateway._direct_light_change(cfg, steps))
        self.assertEqual(steps[-1]["label"], "light.turn_on")
        for other in (dict(cfg, triggers=[self.trigger, self.trigger]),
                      dict(cfg, triggers=[{**self.trigger, "for": {"seconds": 45}}]),
                      dict(cfg, actions=[dict(action="light.toggle",entity_id=lamp)]),
                      dict(cfg, conditions=[dict(condition="time", after="19:00",weekday=["sun"])])):
            self.assertNotIn("from",gateway.configured_flow(other, self.local | {lamp})["steps"][0])

    def test_if_paths_never_connect_alternatives_or_claim_execution(self):
        light = "light.hall"
        cfg = {"actions":[{"if":[self.condition],
                           "then":[{"delay":5},{"action":"light.turn_on","entity_id":light}],
                           "else":[{"action":"light.turn_off","entity_id":light}]},
                          {"action":"light.toggle","entity_id":light}]}
        flow = gateway.configured_flow(cfg, self.local | {light})
        self.assertTrue(flow["partial"])
        self.assertEqual(flow["edges"], [[0,1],[0,2],[2,3],[0,4]])
        self.assertEqual([(s.get("branch"), s["label"]) for s in flow["steps"]], [
            (None,"if"), (["Wenn"],"numeric_state"), (["Dann"],"delay"),
            (["Dann"],"light.turn_on"), (["Sonst"],"light.turn_off"), (None,"light.toggle")])

    def test_choose_keeps_configured_positions_and_nested_paths_without_aliases(self):
        scene = {"scene":"scene.evening"}
        cfg = {"action":{"choose":[{"conditions":self.condition,"sequence":scene,"alias":"Private"},
                                     {"sequence":{"if":self.condition,"then":scene,"else":scene}}],
                         "default":scene}}
        flow = gateway.configured_flow(cfg, self.local)
        self.assertTrue(flow["partial"])
        self.assertEqual(flow["edges"], [[0,1],[1,2],[0,3],[3,4],[3,5],[3,6],[0,7]])
        self.assertEqual([s.get("branch") for s in flow["steps"]], [
            None, ["Variante 1"], ["Variante 1"], ["Variante 2"], ["Variante 2","Wenn"],
            ["Variante 2","Dann"], ["Variante 2","Sonst"], ["Sonst"]])
        self.assertNotIn("Private", str(flow))
        cfg["action"]["choose"][0] = None
        self.assertEqual(gateway.configured_flow(cfg, self.local)["steps"][1]["branch"], ["Variante 2"])

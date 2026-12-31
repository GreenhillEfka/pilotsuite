"""An external rule using the exact zone helper expression remains external."""
import unittest
from ha_gateway import configured_flow
from ha_rules import _helper_template


class DeclaredWait(unittest.TestCase):
    def test_exact_minutes_only_and_no_editor_recipe(self):
        eid = "input_number.minutes"
        source = "binary_sensor.motion"
        clock = _helper_template("duration", eid)
        local = {eid, source, "light.wall"}

        def flow(number, ids=local, uid="fixture_native", **kw):
            trigger = dict(trigger="state", entity_id=source, to="off", **{"from":"on", "for":{"minutes":number}})
            trigger.update(kw)
            return configured_flow({"id":uid, "triggers":[trigger], "conditions":[],
                "actions":[{"action":"light.turn_off","target":{"entity_id":"light.wall"}}]}, ids)
        result = flow(clock)
        self.assertFalse(result["partial"])
        first = result["steps"][0]
        self.assertEqual(first["declared"], {"role":"duration","helper":eid})
        self.assertEqual(first["references"], [source,eid])
        self.assertNotIn("helper", first)
        self.assertNotIn("minutes", first)
        self.assertNotIn(clock, str(result))
        for bad in (flow(clock+" "), flow(clock+"{{ 0 }}"), flow(clock,local-{eid}),
                    flow(clock,local-{source}), flow(clock,attribute="state"),
                    flow(_helper_template("brightness",eid)), flow(clock,uid="pilotsuite_v1_"+"a"*40)):
            self.assertTrue(bad["partial"])
            self.assertNotIn("declared",bad["steps"][0])
            self.assertNotIn(eid,str(bad))

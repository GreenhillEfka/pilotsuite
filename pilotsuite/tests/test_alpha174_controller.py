"""A controller relationship is not an implicit player or an action."""
import unittest
from copy import deepcopy
import ha_gateway as g

class Controller(unittest.TestCase):
    def setUp(self):
        self.target="script.shared"
        self.source="binary_sensor.corner"
        self.gate="input_boolean.enabled"
        self.data=dict(raum="a",aktion="ein",automatik_prasenz=self.source,automatik_freigabe=self.gate)
        self.on=dict(action=self.target,data=self.data)
        self.off=dict(action=self.target,data=dict(raum="a",aktion="aus"))
        self.local={self.source,self.gate}
    def flow(self,*actions):
        return g.configured_flow(dict(actions=list(actions)),self.local,
            controller_scope=({self.target}, self.local))["steps"]
    def test_explicit_and_matching_room(self):
        steps=self.flow(self.on,self.off)
        self.assertEqual([x["media_intent"] for x in steps],["ein","aus"])
        self.assertEqual(steps[0]["references"],sorted(self.local))
        self.assertEqual(steps[1]["references"],[])
        self.assertTrue(all(x["entity"] is None and x["media_via"]=="controller" for x in steps))
        self.assertNotIn(self.target,str(steps))
    def test_no_guessing_from_script_name_room_or_missing_input(self):
        for other in [dict(action="script.other",data=self.data),dict(self.on,enabled=False),
                      dict(self.on,data=dict(self.data,raum="{{ area }}")),
                      dict(self.on,data=dict(self.data,automatik_prasenz="binary_sensor.foreign")),
                      dict(self.on,target={"entity_id":"light.external"})]:
            self.assertNotIn("media_intent",str(self.flow(other,self.off)))
        self.assertNotIn("media_intent",str(self.flow(self.on,dict(self.off,data=dict(raum="b",aktion="aus")))[1]))
        self.assertNotIn("media_intent",str(g.configured_flow({"actions":[self.on]},self.local)))

    def test_long_automation_preserves_last_branch_and_bounds_extreme_paths(self):
        filler=[dict(action="light.turn_off",target={"entity_id":"light.one"})]*124
        steps=self.flow(self.on,*filler,self.off)
        self.assertEqual(len(steps),126)
        self.assertEqual(steps[-1]["media_intent"],"aus")
        oversized=g.configured_flow({"actions":filler*2},{"light.one"})
        self.assertTrue(oversized["partial"])
        self.assertEqual(len(oversized["steps"]),128)

    def test_controller_with_local_membership_keeps_link_and_intent(self):
        self.local.add(self.target)
        step=self.flow(self.on)[0]
        self.assertEqual(step["media_intent"],"ein")
        self.assertEqual(step["controller_entity"],self.target)
        self.assertIsNone(step["entity"])
        self.assertNotIn(self.target,step["references"])

    def test_controller_label_cannot_be_substring_or_duplicate(self):
        for labels in ("not_sound_cloud", ["sound_cloud","sound_cloud"], ["sound_cloud"]):
            raw={"labels":[{"label_id":"sound_cloud"}],"entities":[dict(
                entity_id=self.target,id="b"*32,labels=labels,hidden_by=None,disabled_by=None)]}
            found,_=g._controller_inventory(raw,{"entities":[]})
            self.assertEqual(self.target in found,labels==["sound_cloud"])

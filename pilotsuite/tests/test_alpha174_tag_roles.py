"""Existing blueprint inputs are evidence, not permission to tag or bind."""
import unittest
from tests.test_alpha159_helper_hints import Workshop, add, TAG, LIMIT, RULE

class RoleHints(unittest.TestCase):
    def fixture(self):
        f=Workshop()
        f.inputs.update(erlauben="input_boolean.enabled", sperre="input_boolean.pause",
                        gestufte_dauer={"maximum":"input_number.maximum"})
        for n,eid in enumerate(["input_boolean.enabled","input_boolean.pause","input_number.maximum"],8):
            attrs={"unit_of_measurement":"min"} if n==10 else {}
            add(f.rows,eid,n,[],state="0" if attrs else "off",**attrs)
            f.rows["entities"][-1].update(platform=eid.split(".")[0],unique_id=eid)
        f.cfg["variables"]={"allow":f.inputs["erlauben"],"pause":f.inputs["sperre"],
                            "duration":f.inputs["gestufte_dauer"]}
        return f

    def roles(self,f):
        return {r["role"]:r["entity_id"] for r in f.hints()["helper_hints"]}

    def test_explicit_and_unlabelled(self):
        roles=self.roles(self.fixture())
        self.assertEqual(roles["maximalnachlauf"],"input_number.maximum")
        self.assertEqual(roles["erlauben"],"input_boolean.enabled")
        self.assertEqual(roles["sperre"],"input_boolean.pause")
        self.assertEqual(roles["lux_grenze_entitaet"],LIMIT)

    def test_conflicting_switch_is_neither_role(self):
        f=self.fixture()
        f.inputs["sperre"]=f.inputs["erlauben"]
        self.assertFalse({"erlauben","sperre"} & self.roles(f).keys())

    def test_not_by_name_or_unqualified_report(self):
        f=self.fixture()
        del f.cfg["variables"]["allow"]
        f.rows["states"][-2]["state"]="unavailable"
        f.inputs["gestufte_dauer"]={"maximum":LIMIT}
        roles=self.roles(f)
        self.assertFalse({"erlauben","sperre","maximalnachlauf"} & roles.keys())
        self.assertEqual(roles["lux_grenze_entitaet"],LIMIT)

    def test_tagged_and_foreign_not_suggested(self):
        f=self.fixture()
        f.rows["entities"][-1]["labels"]=[TAG]
        f.rows["entities"][-3]["labels"]=["other"]
        self.assertFalse({"erlauben","maximalnachlauf"} & self.roles(f).keys())

    def test_existing_role_remains_a_local_link_not_a_new_suggestion(self):
        f=self.fixture()
        f.registry[RULE]["labels"]=[TAG]
        f.rows["entities"][-3]["labels"]=[TAG]
        view=f.hints()
        program=next(p for e,p in view["programs"].items() if e.startswith("automation."))
        self.assertEqual(program["blueprint_roles"],[dict(role="erlauben",entity_id="input_boolean.enabled")])
        self.assertIn("input_boolean.enabled",program["blueprint_inputs"])
        self.assertNotIn("erlauben",[r["role"] for r in view["helper_hints"]])

    def test_null_optional_sibling_does_not_hide_existing_gate(self):
        f=self.fixture()
        f.inputs["sperre"]=None
        roles=self.roles(f)
        self.assertEqual(roles["erlauben"],"input_boolean.enabled")
        self.assertNotIn("sperre",roles)

"""Only inventory references of the two bookkeeping helpers reach a review."""
from copy import deepcopy
import unittest

from tests.test_alpha159_helper_hints import Workshop, expected, RULE, TAG, ZONE, add


OWNER = "input_text.ownership"
JOURNAL = "input_text.recent"
SENTINEL = "Private marker never projected"


def sample(tagged=False):
    f = Workshop(tagged)
    for n, key in enumerate((OWNER, JOURNAL), 8):
        add(f.rows, key, n, [], state=SENTINEL, friendly_name=SENTINEL)
        f.rows["entities"][-1].update(platform="input_text", unique_id="fake-" + str(n))
    f.saved["use_blueprint"]["path"] = "habitus/licht_am_durchgang.yaml"
    f.inputs.update(buch=OWNER, gestufte_dauer={"impulsbuch": JOURNAL})
    f.cfg["variables"] = {"ledger": OWNER, "duration": {"impulsbuch": JOURNAL}}
    return f


def extra(role, eid):
    return dict(zone=ZONE, automation=RULE, role=role, entity_id=eid)


class BookkeepingHints(unittest.TestCase):
    def test_factual_roles_reuse_current_automation_hints_without_reading_text(self):
        for tagged in (False, True):
            f = sample(tagged)
            a = f.hints()
            self.assertCountEqual(a["helper_hints"], expected() + [
                extra("buch", OWNER), extra("impulsbuch", JOURNAL)])
            self.assertNotIn(SENTINEL, repr(a))
            self.assertEqual(len(f.calls), 1)
            for key in (OWNER, JOURNAL):
                self.assertFalse(any(row["entity_id"] == key for row in a["entities"] + a["states"]))
                if tagged:
                    self.assertNotIn(key, a["programs"][RULE].get("blueprint_inputs", []))
            for state in f.rows["states"][-2:]:
                state["state"] = "unrelated text"
            self.assertEqual(a["helper_hints"], f.hints()["helper_hints"])

    def test_missing_or_ambiguous_binding_and_other_blueprint_do_not_suggest(self):
        for kind in ("no_evidence", "wrong_path", "alias", "conflicting", "wrong_key", "template"):
            with self.subTest(kind=kind):
                f = sample()
                if kind == "no_evidence":
                    f.cfg.pop("variables")
                elif kind == "wrong_path":
                    f.saved["use_blueprint"]["path"] = "unrelated/test.yaml"
                elif kind == "alias":
                    f.cfg["alias"] = str(f.cfg.pop("variables"))
                elif kind == "conflicting":
                    f.inputs["gestufte_dauer"]["impulsbuch"] = OWNER
                elif kind == "wrong_key":
                    f.inputs["another"] = f.inputs.pop("buch")
                    f.inputs["impulsbuch"] = f.inputs.pop("gestufte_dauer")["impulsbuch"]
                else:
                    f.inputs.update(buch="{{ input }}", gestufte_dauer={"impulsbuch": "{{ item }}"})
                self.assertCountEqual(f.hints()["helper_hints"], expected())

    def test_each_missing_label_needs_stable_eligible_registry_identity(self):
        for change in ({"labels": [TAG]}, {"labels": ["other"]}, {"hidden_by": "user"},
                       {"platform": "text"}, {"disabled_by": "user"}, {"labels": None}):
            with self.subTest(change=change):
                f = sample()
                f.rows["entities"][-2].update(deepcopy(change))
                v = f.hints()
                self.assertCountEqual(v["helper_hints"], expected() + [extra("impulsbuch", JOURNAL)])
                self.assertNotIn(SENTINEL, repr(v))

    def test_neither_second_function_nor_replaced_registry_is_silently_admitted(self):
        for eid, role, other in ((OWNER, "impulsbuch", JOURNAL), (JOURNAL, "buch", OWNER)):
            f = sample()
            f.inputs["anderer_besitz"] = eid
            self.assertCountEqual(f.hints()["helper_hints"], expected() + [extra(role, other)])
            f = sample()
            row = next(r for r in f.rows["entities"] if r["entity_id"] == eid)
            f.after = lambda _: row.update(id="e"*32)
            self.assertCountEqual(f.hints()["helper_hints"], expected() + [extra(role, other)])

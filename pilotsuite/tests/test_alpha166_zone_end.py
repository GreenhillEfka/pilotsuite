"""Passive end-role projection. Hidden alternatives participate in ambiguity."""
from unittest import TestCase

from tests.test_alpha157_automation_hints import Fixture, MARKER, TAG, add


class ZoneEnd(TestCase):
    def scene(self):
        f = Fixture()
        f.rows["labels"].extend(dict(label_id=t) for t in ("pilotsuite_zone_end", "pilotsuite_control"))
        labels = [TAG, "pilotsuite_zone_end", "pilotsuite_control"]
        add(f.rows, "script.example", 10, labels)
        f.rows["entities"][-1]["platform"] = "script"
        return f

    def test_local_confirmed_script_only_no_widening(self):
        f = self.scene()
        result = f.read()
        self.assertEqual(result.get("zone_ends"), [dict(
            zone_id="ha-zone-"+f"{1:032x}", label_id=TAG, member_id="registry:"+f"{10:032x}",
            entity_id="script.example")])
        self.assertNotIn("pilotsuite_zone_end", str(result))
        self.assertNotIn("pilotsuite_control", str(result))
        self.assertNotIn("script.example", result["programs"])

    def test_zone_label_must_be_different_from_script_roles(self):
        for role in ("pilotsuite_control", "pilotsuite_zone_end"):
            f = self.scene()
            rows = f.rows
            rows["areas"][0]["labels"] = [role]
            rows["entities"][0]["labels"] = [MARKER, role]
            rows["entities"][-1]["labels"].remove(TAG)
            result = f.read()
            self.assertIn("script.example", [e["entity_id"] for e in result["entities"]])
            self.assertFalse(result.get("zone_ends"))

    def test_deny_ambiguous_or_unqualified_roles_without_hiding_member(self):
        for mutation in ("hidden", "disabled", "without_role", "generic", "foreign_label", "foreign_area",
                         "two_areas", "different_platform", "attached", "role_unregistered", "archived",
                         "shifted", "not_confirmed"):
            with self.subTest(mutation=mutation):
                f = self.scene()
                rows = f.rows
                e = rows["entities"][-1]
                if mutation in {"hidden", "disabled"}:
                    add(rows, "script.other", 11, list(e["labels"]))
                    rows["entities"][-1][mutation+"_by"] = "user"
                elif mutation == "without_role":
                    e["labels"].remove("pilotsuite_zone_end")
                elif mutation == "generic":
                    e["labels"].remove("pilotsuite_control")
                elif mutation == "foreign_label":
                    rows["areas"].append(dict(area_id="alt", labels=["other"]))
                    e["labels"].append("other")
                elif mutation == "foreign_area":
                    e["area_id"] = "alt"
                elif mutation == "two_areas":
                    rows["areas"].append(dict(area_id="alt", labels=[TAG]))
                elif mutation == "different_platform":
                    e["platform"] = "unknown"
                elif mutation == "attached":
                    e["device_id"] = "f"*32
                elif mutation == "role_unregistered":
                    rows["labels"].pop()
                elif mutation == "archived":
                    rows["states"][-1]["attributes"]["restored"] = None
                elif mutation == "shifted":
                    f.after = lambda _: e.update(id="a"*32)
                    rows["entities"][-2]["labels"] = [TAG]
                elif mutation == "not_confirmed":
                    rows["states"][-1]["state"] = "unavailable"
                result = f.read()
                self.assertFalse(result.get("zone_ends"))
                self.assertIn("script.example", [r["entity_id"] for r in result["entities"]])

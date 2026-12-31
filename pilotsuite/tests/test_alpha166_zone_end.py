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

    def household(self, prefix="habitus_shutdown_"):
        f = Fixture()
        rows = f.rows
        rows["labels"].append(dict(label_id="habitus_bedienung"))
        rows["labels"].append(dict(label_id="sub"))
        next(r for r in rows["labels"] if r["label_id"] == TAG)["name"] = "Test area"
        rows["areas"].append(dict(area_id="subarea", labels=[TAG, "sub"]))
        controls = [TAG, "habitus_bedienung"]
        for index, (eid, title, area) in enumerate((
                ("script.speak", "Test area · Status ansagen", "room"),
                ("script.shutdown_sub", "Teilbereich · Zone beenden", "subarea"),
                ("script."+prefix+TAG, "Test area · Zone beenden", "room")), 9):
            add(rows, eid, index, list(controls), friendly_name=title)
            rows["entities"][-1].update(platform="script", area_id=area)
        return f

    def test_both_native_naming_families_and_associated_subarea(self):
        for prefix in ("habitus_shutdown_", "shutdown_"):
            for sub in (False, True):
                with self.subTest(prefix=prefix, sub=sub):
                    f = self.household(prefix)
                    if sub:
                        f.rows["entities"][-1]["labels"].append("sub")
                    view = f.read()
                    self.assertEqual(view.get("zone_ends"), [dict(
                        zone_id="ha-zone-"+f"{1:032x}", label_id=TAG, member_id="registry:"+f"{11:032x}",
                        entity_id="script."+prefix+TAG)])
                    self.assertNotIn("habitus_bedienung", str(view))
                    self.assertEqual(len([e for e in view["entities"] if e["entity_id"].startswith("script.")]), 3)

    def test_title_control_area_and_exact_zone_key_are_jointly_required(self):
        for change in ("wrong_key", "wrong_title", "child", "no_area", "no_role", "extra_zone",
                       "role_missing", "disabled_duplicate", "two", "other_area", "after_relabel"):
            with self.subTest(change=change):
                f = self.household()
                rows = f.rows
                row, attrs = rows["entities"][-1], rows["states"][-1]["attributes"]
                if change == "wrong_key":
                    row["entity_id"] = rows["states"][-1]["entity_id"] = "script.habitus_shutdown_other"
                elif change == "wrong_title":
                    attrs["friendly_name"] = "Test area · Status ansagen"
                elif change == "child":
                    row["area_id"] = "subarea"
                elif change == "no_area":
                    row["area_id"] = None
                elif change == "no_role":
                    row["labels"].remove("habitus_bedienung")
                elif change == "extra_zone":
                    rows["areas"].append(dict(area_id="foreign", labels=["other"]))
                    row["labels"].append("other")
                    add(rows, "binary_sensor.other", 22, ["other", MARKER], device_class="occupancy")
                    rows["entities"][-1]["area_id"] = "foreign"
                elif change == "role_missing":
                    rows["labels"] = [r for r in rows["labels"] if r["label_id"] != "habitus_bedienung"]
                elif change in ("two", "disabled_duplicate"):
                    add(rows, "script.shutdown_"+TAG, 21, list(row["labels"]), friendly_name=attrs["friendly_name"])
                    rows["entities"][-1].update(platform="script")
                    if change == "disabled_duplicate":
                        rows["entities"][-1]["disabled_by"] = "user"
                elif change == "other_area":
                    row["labels"].append("sub")
                    rows["areas"].append(dict(area_id="foreign", labels=["sub"]))
                else:
                    rows["entities"][3]["labels"] = [TAG]
                    f.after = lambda _: row["labels"].remove("habitus_bedienung")
                self.assertFalse(f.read().get("zone_ends"))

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

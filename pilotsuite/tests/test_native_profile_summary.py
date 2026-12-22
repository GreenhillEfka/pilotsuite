import unittest

from pilotsuite.core.habitus_inventory import project_inventory
from pilotsuite.core.native_profile_summary import project_native_profile


class ProfileSummaryTests(unittest.TestCase):
    def setUp(self):
        self.anchor = "binary_sensor.habitus_fixture"
        self.row = dict(anchor_id=self.anchor, status="bound", reason="saved_label_and_anchor_confirmed",
                        area_id="fixture_area", native_anchor_valid=True, zone_id="hz_fixture", revision=3,
                        area_labels=[dict(label_id="fixture_label", status="confirmed")])
        self.inventory = dict(source_status="current", items=[self.row])
        self.zone = dict(zone_id="hz_fixture", revision=3, area_ids=["fixture_area"],
                         name="Testprofil", enabled=False, private_configuration="not rendered")
        self.profile = dict(label_id="fixture_label", members={self.anchor: {}})

    def test_scoped_profile_projects_only_name_and_evaluation(self):
        self.assertEqual(project_native_profile(self.anchor, self.inventory, [(self.zone, self.profile)]),
                         {"status": "matched", "name": "Testprofil", "evaluation_active": False})
        self.zone["enabled"] = True
        self.assertTrue(project_native_profile(self.anchor, self.inventory, [(self.zone, self.profile)])["evaluation_active"])
        self.assertEqual(project_native_profile("binary_sensor.other", self.inventory, [(self.zone, self.profile)]),
                         {"status": "unavailable"})

    def test_duplicates_and_revision_conflicts_never_choose(self):
        for saved in ([(self.zone, self.profile)] * 2, [(dict(self.zone, revision=4), self.profile)]):
            self.assertEqual(project_native_profile(self.anchor, self.inventory, saved), {"status": "ambiguous"})

    def test_empty_is_not_unknown_or_orphaned(self):
        self.row.update(status="open", reason="saved_zone_label_not_confirmed")
        self.assertEqual(project_native_profile(self.anchor, self.inventory, []), {"status": "empty"})
        orphaned = dict(self.profile, label_id="old_label")
        self.assertEqual(project_native_profile(self.anchor, self.inventory, [(self.zone, orphaned)]),
                         {"status": "ambiguous"})
        self.inventory["source_status"] = "unavailable"
        self.assertEqual(project_native_profile(self.anchor, self.inventory, []), {"status": "unavailable"})

    def test_existing_registry_binding_is_required_even_with_same_name_and_area(self):
        registry = [dict(entity_id=self.anchor, area_id="fixture_area", name="Testprofil",
                         labels=["habitus_zone", "fixture_label"], platform="template",
                         unique_id="fixture-original", device_class="occupancy", in_registry=True)]
        areas = [dict(area_id="fixture_area", labels=["fixture_label"])]
        labels = [dict(label_id="fixture_label")]
        def project(snap):
            return project_inventory(registry, areas, snap, source_status="current",
                                     source_at=None, labels=labels, current_states={},
                                     require_registered_saved_labels=True)

        self.assertEqual(project_native_profile(self.anchor, project([]), []), {"status": "empty"})
        original = dict(self.profile, members={self.anchor: {
            "identity": dict(entity_id=self.anchor, platform="template", unique_id="fixture-original"),
            "roles": ["Habitus Zone"],
        }}, ha_links={})
        snapshot = [(self.zone, original)]
        self.assertEqual(project_native_profile(self.anchor, project(snapshot), snapshot)["status"], "matched")
        registry[0]["unique_id"] = "fixture-replacement"
        self.assertNotEqual(project_native_profile(self.anchor, project(snapshot), snapshot)["status"], "matched")
        orphaned = [(self.zone, dict(original, label_id="former_label", members={"binary_sensor.renamed": {}}))]
        self.assertEqual(project_native_profile(self.anchor, project(orphaned), orphaned), {"status": "ambiguous"})

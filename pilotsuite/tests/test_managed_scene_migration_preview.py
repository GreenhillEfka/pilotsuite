"""Pure offline migration fixtures; no Home Assistant, real backups or files."""
import hashlib
import importlib
import json
from pathlib import Path
import sqlite3
import sys
import types
import unittest
from unittest.mock import patch

package = types.ModuleType("ps_managed_migration_fixture")
root = Path(__file__).resolve().parents[2]
# Offline-only preview and the existing pure legacy validation helpers.
# Never import the actual Home Assistant integration package or App runtime.
package.__path__ = [str(root / "scripts" / "offline_review"),
                    str(root / "custom_components" / "pilotsuite_single_action")]
sys.modules[package.__name__] = package
preview = importlib.import_module(package.__name__ + ".managed_scene_migration_preview")
store = importlib.import_module(package.__name__ + ".managed_scene_store")

UID = "pilotsuite_" + "1" * 32
ZONE = "2" * 32
TARGET = "3" * 32
SCENE = "4" * 32
DEVICE = "5" * 32
ENTRY = "01KDN19AQ50Q1SJPVZCX0QTX4A"
HUE_ENTRY = "01JRBSSA9JPC60MMVE2QMAFY1Z"
OLD_ANCHOR = "binary_sensor.fixture_presence"
OLD_TARGET = "light.fixture_old"
OLD_SCENE = "scene.fixture_legacy"
TAG = "fixture_zone"
KEEP = "preserve_tag"
DESIRED = {"state": "on", "color_mode": "color_temp", "brightness": 101, "color_temp_kelvin": 2700}


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def encode(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=True).encode()


def registry_row(rid, entity, platform, unique, labels, *, area="fixture_area", device=None, config=None, translator=None):
    return {"id": rid, "entity_id": entity, "platform": platform, "unique_id": unique, "device_id": device,
            "area_id": area, "config_entry_id": config, "translation_key": translator, "labels": list(labels),
            "disabled_by": None, "hidden_by": None}


def make_snapshot(current=False):
    anchor = "binary_sensor.fixture_new_presence" if current else OLD_ANCHOR
    target = "light.fixture_new" if current else OLD_TARGET
    entries = [
        registry_row(ZONE, anchor, "template", "zone_uid", ["habitus_zone", TAG]),
        registry_row(TARGET, target, "hue", "leaf_uid", [TAG], device=DEVICE, config=HUE_ENTRY, translator="hue_light"),
    ]
    if current:
        # A foreign row may reuse the former target's entity_id. Stable registry
        # identity still chooses the renamed original leaf, never the reuse.
        entries.append(registry_row("6"*32, OLD_TARGET, "hue", "foreign_uid", [KEEP], device="7"*32,
                                    config=HUE_ENTRY, translator="hue_light"))
    else:
        entries.append(registry_row(SCENE, OLD_SCENE, "pilotsuite_single_action", UID, [KEEP], config=ENTRY))
    states = [] if not current else [
        {"entity_id": anchor, "state": "on", "attributes": {"device_class": "occupancy"}},
        {"entity_id": target, "state": "off", "attributes": {"supported_color_modes": ["color_temp"],
            "min_color_temp_kelvin": 2300, "max_color_temp_kelvin": 6500}},
    ]
    docs = [{"kind": "automation", "key": "fixture_rule", "content": {"actions": [
        {"action": "scene.turn_on", "target": {"entity_id": OLD_SCENE}},
        {"domain": "pilotsuite_single_action", "type": "activate_enrolled_managed_scene", "device_id": "9"*32, "scene_uid": UID}]}},
        {"kind": "script", "key": "dynamic_fixture", "content": {"sequence": [{"condition": "template",
         "value_template": "{{ states('" + OLD_SCENE + "') }}", "area_id": "fixture_area"}]}}]
    return {"schema": "pilotsuite-managed-scene-offline-export-v1", "source": "current" if current else "backup",
            "backup_database_sha256": None, "registry_complete": True,
            "entities": entries, "areas": [{"area_id": "fixture_area", "labels": [TAG]}],
            "labels": [{"label_id": name} for name in ["habitus_zone", TAG, KEEP, "other_zone"]],
            "states": states, "managed_scene_entry": None if current else {
                 "id": ENTRY, "domain": "pilotsuite_single_action", "unique_id": "pilotsuite_managed_scenes",
                 "kind": "managed_scenes", "version": 1},
            "stock_scene_ids": [], "stock_scene_ids_complete": current,
            "references": docs, "reference_scope": "selected_documents"}


def database(version=1, *, record=None, pending=False, unknown=False, empty=False):
    con = sqlite3.connect(":memory:")
    try:
        con.execute("CREATE TABLE scene(uid TEXT PRIMARY KEY,zone TEXT NOT NULL,name TEXT NOT NULL,targets TEXT NOT NULL)")
        if version >= 2:
            con.execute("ALTER TABLE scene ADD COLUMN revision INTEGER NOT NULL DEFAULT 1")
        if version == 3:
            con.execute("CREATE TABLE revision_recovery(uid TEXT PRIMARY KEY,payload TEXT NOT NULL)")
        con.execute("PRAGMA user_version=" + str(version))
        if pending:
            con.execute("INSERT INTO revision_recovery VALUES(?,?)", (UID, '{"actor":"private-do-not-expose"}'))
        if unknown:
            con.execute("CREATE TABLE unknown_private_profile(raw TEXT)")
        if not empty:
            record = record or (UID, OLD_ANCHOR, "Fixture saved scene", {TARGET: {"last_entity": OLD_TARGET, "state": DESIRED}})
            uid, zone, name, targets = record
            con.execute("INSERT INTO scene(uid,zone,name,targets) VALUES(?,?,?,?)", (uid, zone, name, json.dumps(targets)))
            if version >= 2:
                con.execute("UPDATE scene SET revision=7")
        con.commit()
        return con.serialize()
    finally:
        con.close()


class ManagedSceneMigrationPreviewTest(unittest.TestCase):
    def call(self, db=None, old=None, current=None, **changes):
        db = database() if db is None else db
        old = make_snapshot() if old is None else old
        if type(old) is dict:
            old = dict(old)
            if old["backup_database_sha256"] is None:old["backup_database_sha256"] = digest(db)
            old = encode(old)
        current = encode(make_snapshot(True)) if current is None else encode(current) if type(current) is dict else current
        args = {"database_sha256": digest(db), "backup_registry": old, "backup_registry_sha256": digest(old),
                "current_registry": current, "current_registry_sha256": digest(current), "coherent_backup": True,
                "opaque_archives": [{"name": "legacy_grants.sqlite3", "sha256": "a"*64, "bytes": 14}]}
        args.update(changes)
        result = preview.preview_managed_scene_migration(db, **args)
        self.assertFalse(result["execution_allowed"])
        self.assertFalse(result["adoption_allowed"])
        self.assertFalse(result["native_retire_ready"])
        self.assertTrue(result["rollback"]["retain_original_backup_and_all_opaque_artifacts"])
        return result

    def row(self, **args):
        return self.call(**args)["records"][0]

    def hold(self, reason, **args):
        row = self.row(**args)
        self.assertEqual(row["status"], "hold")
        self.assertEqual(row["reason"], reason)
        self.assertIsNone(row["stock_scene_proposal"])

    def test_exact_v1_v2_v3_same_uid_and_renamed_registry_objects(self):
        for version in (1, 2, 3):
            with self.subTest(version=version):
                db = database(version)
                old, current = make_snapshot(), make_snapshot(True)
                baseline = (db, encode(old), encode(current))
                self.assertEqual(self.call(db, old, current), self.call(db, old, current))
                report = self.call(db, old, current)
                self.assertEqual(report["status"], "preview_only")
                row = report["records"][0]
                self.assertEqual(row["revision"], 1 if version == 1 else 7)
                self.assertEqual(row["zone"], {"registry_id": ZONE, "old_anchor": OLD_ANCHOR,
                    "current_anchor": "binary_sensor.fixture_new_presence", "label": TAG})
                self.assertEqual(row["stock_scene_proposal"], {"id": UID, "name": "Fixture saved scene",
                    "entities": {"light.fixture_new": DESIRED}})
                self.assertIsNone(row["stock_entity_id"])
                self.assertFalse(row["activation_equivalent"])
                self.assertEqual(row["label_review_only"], {"previous_labels": [KEEP], "proposed_required_labels": [TAG, KEEP]})
                self.assertEqual(row["target_identities"], [{"registry_id": TARGET, "old_entity": OLD_TARGET, "current_entity": "light.fixture_new", "old_labels": [TAG], "current_labels": [TAG]}])
                self.assertEqual(row["unresolved_references"]["count"], 4)
                self.assertFalse(row["unresolved_references"]["complete"])
                self.assertTrue(any("dedicated_action_requires_review" in ref["reasons"] for ref in row["unresolved_references"]["rows"]))
                self.assertTrue(any("dynamic_template_not_evaluated" in item["reasons"] for item in report["reference_scope_limitations"]["current"]))
                self.assertEqual(report["opaque_archives_preserve"], [{"name": "legacy_grants.sqlite3", "sha256": "a"*64, "bytes": 14}])
                self.assertEqual((db, encode(old), encode(current)), baseline)

    def test_off_only_exact_saved_state_retained(self):
        db = database(record=(UID, OLD_ANCHOR, "Off fixture", {TARGET: {"last_entity": OLD_TARGET, "state": {"state": "off"}}}))
        self.assertEqual(self.row(db=db)["stock_scene_proposal"]["entities"], {"light.fixture_new": {"state": "off"}})

    def test_read_only_in_memory_existing_store_connection_never_used(self):
        db = database()
        real = sqlite3.connect
        calls = []
        def memory_only(path, *args, **kwargs):
            calls.append(path)
            self.assertEqual(path, ":memory:")
            return real(path, *args, **kwargs)
        with (patch.object(store.ManagedSceneStore, "_connect", side_effect=AssertionError("Must not open legacy file")),
              patch.object(preview.sqlite3, "connect", side_effect=memory_only)):
            self.assertEqual(self.row(db=db)["status"], "proposal_only")
        self.assertEqual(calls, [":memory:"])

    def test_backup_integrity_and_unsupported_schema(self):
        for name, args, reason in [
            ("coherence", {"coherent_backup": False}, "coherent_backup_not_attested"),
            ("digest", {"database_sha256": "0"*64}, "input_digest_or_size"),
            ("unknown table", {"db": database(unknown=True)}, "unsupported_database_schema"),
            ("version", {"db": database(0)}, "unsupported_database_schema"),
            ("pending recovery", {"db": database(3, pending=True)}, "revision_recovery_pending"),
            ("truncated", {"db": database()[:-5]}, "coherent_sqlite_image_required"),
            ("WAL", {"db": database()[:18] + b"\x02\x02" + database()[20:]}, "coherent_sqlite_image_required"),
            ("unknown opaque", {"opaque_archives": [{"name": "../x", "sha256": "a"*64, "bytes": 1}]}, "archive_inventory_invalid"),
        ]:
            with self.subTest(name=name):
                report = self.call(**args)
                self.assertEqual(report["status"], "hold")
                self.assertEqual(report["reason"], reason)
                self.assertEqual(report["records"], [])
                self.assertNotIn("private-do-not-expose", repr(report))

    def test_empty_archive_is_not_live_absence(self):
        self.assertEqual(self.call(db=database(empty=True))["status"], "empty_in_this_backup_only")

    def test_exact_old_registry_and_stock_complete_requirements(self):
        old = make_snapshot(); old["registry_complete"] = False
        self.assertEqual(self.call(old=old)["reason"], "registry_snapshot_incomplete")
        old = make_snapshot(); old["managed_scene_entry"] = None
        self.assertEqual(self.call(old=old)["reason"], "managed_scene_entry_unproven")
        current = make_snapshot(True); current["stock_scene_ids_complete"] = False
        self.assertEqual(self.call(current=current)["reason"], "stock_scene_inventory_incomplete")
        self.assertEqual(self.call(backup_registry_sha256="b"*64)["reason"], "input_digest_or_size")
        old = make_snapshot(); old["backup_database_sha256"] = "b"*64
        self.assertEqual(self.call(old=old)["reason"], "registry_backup_binding_unproven")
        current = make_snapshot(True); current["source"] = "backup"
        self.assertEqual(self.call(current=current)["reason"], "registry_backup_binding_unproven")

    def test_zone_same_name_wrong_uid_or_registry_does_not_rebind(self):
        for change in ({"unique_id": "foreign"}, {"id": "8"*32}, {"area_id": "new_area"}):
            current = make_snapshot(True); current["entities"][0].update(change)
            self.hold("zone_identity_changed", current=current)
        current = make_snapshot(True); current["states"][0]["attributes"]["restored"] = True
        self.hold("zone_state_unproven", current=current)
        current = make_snapshot(True); current["entities"].append(
            registry_row("8"*32, "binary_sensor.other", "template", "other", ["habitus_zone", TAG]))
        current["entities"][-1]["hidden_by"] = "user"
        self.hold("zone_label_ambiguous", current=current)

    def test_target_identity_contradictions_no_name_rekey(self):
        for change in ({"id": "8"*32}, {"unique_id": "foreign"}, {"platform": "other"}, {"device_id": "8"*32}):
            current = make_snapshot(True); current["entities"][1].update(change)
            self.hold("target_identity_changed", current=current)
        old = make_snapshot(); old["entities"][1]["entity_id"] = "light.someone_else"
        self.hold("target_identity_changed", old=old)
        current = make_snapshot(True); current["entities"][1]["labels"] = [KEEP]
        self.hold("target_membership_unproven", current=current)
        current = make_snapshot(True); current["entities"][1]["area_id"] = "different"
        self.hold("target_area_changed", current=current)
        current = make_snapshot(True); current["entities"][1]["labels"] = [TAG, "other_zone"]
        current["entities"].append(registry_row("8"*32, "binary_sensor.other", "template", "other", ["habitus_zone", "other_zone"], area="other"))
        current["areas"].append({"area_id": "other", "labels": ["other_zone"]})
        self.hold("target_shared_or_ambiguous", current=current)

    def test_unknown_group_class_and_missing_current_capability(self):
        old, current = make_snapshot(), make_snapshot(True)
        old["entities"][1]["translation_key"] = current["entities"][1]["translation_key"] = "hue_group"
        self.hold("target_leaf_class_unproven", old=old, current=current)
        for key in ("entity_id", "group_members", "group", "restored"):
            current = make_snapshot(True); current["states"][1]["attributes"][key] = True
            self.hold("target_leaf_unproven", current=current)
        current = make_snapshot(True); current["states"][1]["attributes"]["supported_color_modes"] = ["onoff"]
        self.hold("target_colour_mode_unproven", current=current)
        current = make_snapshot(True); current["states"][1]["attributes"]["min_color_temp_kelvin"] = 3000
        self.hold("target_kelvin_unproven", current=current)
        current = make_snapshot(True); current["states"][1]["state"] = "unavailable"
        self.hold("target_state_unproven", current=current)

    def test_unregistered_source_scene_and_stock_conflict_are_not_adopted(self):
        old = make_snapshot(); old["entities"].pop()
        self.hold("source_scene_identity_unproven", old=old)
        current = make_snapshot(True); current["stock_scene_ids"] = [UID]
        self.hold("stock_scene_id_conflict", current=current)
        current = make_snapshot(True); current["entities"].append(registry_row("8"*32, OLD_SCENE, "homeassistant", "other", [KEEP]))
        self.hold("source_scene_entity_id_reused", current=current)
        current = make_snapshot(True); current["labels"] = [x for x in current["labels"] if x["label_id"] != KEEP]
        current["entities"][-1]["labels"] = []
        self.hold("source_scene_label_missing", current=current)

    def test_still_present_native_scene_only_preview(self):
        current = make_snapshot(True)
        current["managed_scene_entry"] = make_snapshot()["managed_scene_entry"]
        current["entities"].append(make_snapshot()["entities"][-1])
        row = self.row(current=current)
        self.assertTrue(row["source_scene"]["native_row_still_present"])
        self.assertIsNone(row["stock_entity_id"])
        self.assertFalse(row["activation_equivalent"])
        self.assertFalse(row["adoption_allowed"])
        current["entities"][-1]["labels"] = [TAG, KEEP]
        self.hold("source_scene_labels_or_area_changed", current=current)
        current["entities"][-1]["labels"] = [KEEP]
        current["entities"][-1]["entity_id"] = "scene.fixture_legacy_renamed"
        current["references"].append({"kind": "automation", "key": "renamed_reference",
             "content": {"action": "scene.turn_on", "target": {"entity_id": "scene.fixture_legacy_renamed"}}})
        row = self.row(current=current)
        self.assertEqual(row["source_scene"]["current_native_entity"], "scene.fixture_legacy_renamed")
        self.assertTrue(any(ref["key"] == "renamed_reference" and ref["scope"] == "current" for ref in row["unresolved_references"]["rows"]))

    def test_existing_instance_validator_remains_pure_and_exact(self):
        instance = store.ManagedSceneStore(Path("/offline-not-opened"))
        targets = {OLD_TARGET: DESIRED}
        bindings = {OLD_TARGET: TARGET}
        with patch.object(store.ManagedSceneStore, "_connect", side_effect=AssertionError("not a store operation")):
            self.assertEqual(instance._validated(OLD_ANCHOR, "Fixture", targets, bindings, UID),
                             store.ManagedSceneStore._validated(OLD_ANCHOR, "Fixture", targets, bindings, UID))

    def test_validator_rejects_malformed_saved_state_and_scope(self):
        for desired in ({"state":"off","brightness":8}, {"state":"on","color_mode":"color_temp","brightness":0,"color_temp_kelvin":2700},
                        {"state":"on","color_mode":"onoff","unknown":True}):
            db = database(record=(UID, OLD_ANCHOR, "Fixture", {TARGET: {"last_entity": OLD_TARGET, "state": desired}}))
            self.hold("managed_scene_state_invalid", db=db)
        db = database(record=(UID, OLD_ANCHOR, "Fixture", {TARGET: {"last_entity": OLD_TARGET, "state": DESIRED},
                      "8"*32: {"last_entity": OLD_TARGET, "state": DESIRED}}))
        self.hold("managed_scene_record_invalid", db=db)

    def test_duplicate_registry_json_and_malformed_reference_deny(self):
        current = make_snapshot(True); current["entities"].append(dict(current["entities"][0]))
        self.assertEqual(self.call(current=current)["reason"], "registry_identity_collision")
        current = make_snapshot(True); current["references"][0]["kind"] = []
        self.assertEqual(self.call(current=current)["reason"], "reference_inventory_invalid")
        self.assertEqual(self.call(current=b'{"schema":"x","schema":"y"}')["reason"], "invalid_json")


    def test_legacy_scene_registry_uuid_reused_by_renamed_foreign_row(self):
        for kind in ("stock", "changed_native_uid"):
            with self.subTest(kind=kind):
                current = make_snapshot(True)
                if kind == "stock":
                    current["entities"].append(registry_row(SCENE, "scene.fixture_reused",
                        "homeassistant", "foreign_scene_uid", [KEEP]))
                else:
                    current["managed_scene_entry"] = make_snapshot()["managed_scene_entry"]
                    current["entities"].append(registry_row(SCENE, "scene.fixture_reused",
                        "pilotsuite_single_action", "pilotsuite_" + "8"*32, [KEEP], config=ENTRY))
                self.hold("source_scene_identity_changed", current=current)

    def test_overflow_saved_rgb_integer_is_categorical_hold(self):
        # The same archived native validator rejects 256 normally. A bounded
        # JSON integer larger than IEEE-754 must not escape the offline mapper.
        for value in (256, 10**999):
            with self.subTest(value_digits=len(str(value))):
                desired = {"state": "on", "color_mode": "rgb", "brightness": 101, "rgb_color": [value, 0, 0]}
                db = database(record=(UID, OLD_ANCHOR, "Fixture large numeric",
                                      {TARGET: {"last_entity": OLD_TARGET, "state": desired}}))
                current = make_snapshot(True)
                current["states"][1]["attributes"]["supported_color_modes"] = ["rgb"]
                self.hold("managed_scene_state_invalid", db=db, current=current)



if __name__ == "__main__":
    unittest.main()

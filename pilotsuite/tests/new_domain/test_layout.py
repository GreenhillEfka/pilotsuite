"""Synthetic layout preference tests. No HA connection or home data."""
import json
from unittest.mock import patch
import unittest
if __package__:
    from . import test_ha_user_data as f
    from . import test_app_access as stock
    from .check_ha_bundle import program_case
else:
    import test_ha_user_data as f
    import test_app_access as stock
    from check_ha_bundle import program_case
import ha_user_data as ha


class LayoutTests(unittest.TestCase):
    def setUp(self):
        case = f.DataTests()
        case.setUp()
        self.addCleanup(case.doCleanups)
        self.case = case
        self.app = case.app
        self.app.finish(f.USER, f.PREFIX, case.begin())
        self.view = self.app.snapshot(f.USER)
        self.claim = dict(zone_id="ha-zone-" + "1"*32, label_id="Flur",
                          shape_id="ps-brain-13-v1:R-mid-upper")

    def save(self, *rows, who=f.USER, view=None):
        return self.app.save_layout(who, {"ref":(view or self.view)["layout_ref"], "slots":list(rows)})

    def test_explicit_visual_choice_persists_without_extra_ha_command(self):
        self.assertEqual(self.view["slots"], [])
        before = list(self.case.wire.commands)
        self.assertEqual(self.save(self.claim)["slots"], [self.claim])
        self.assertEqual(before, self.case.wire.commands)
        reopened = ha.HomeAssistant(self.case.options, self.case.folder)
        self.assertEqual(reopened.snapshot(f.USER)["slots"], [self.claim])
        self.assertEqual(sum(p.suffix == ".layout" for p in self.case.folder.iterdir()), 1)
        file = next(self.case.folder.glob("*.layout"))
        self.assertEqual(file.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("Flur", file.read_text())
        self.assertNotIn("fictitious", file.read_text())

    def test_no_reuse_after_anchor_replacement_or_foreign_marker(self):
        self.save(self.claim)
        data = f.sample()
        data["entities"][0]["id"] = "b"*32
        with patch.object(f,"sample",return_value=data):
            self.assertEqual(self.app.snapshot(f.USER)["slots"], [])
        self.assertEqual(self.app.snapshot(f.USER)["slots"], [self.claim])

    def test_no_implicit_save_or_old_view_replay(self):
        with self.assertRaises(ha.Problem):
            self.save(self.claim, who=f.SECOND)
        view = self.app.snapshot(f.USER)
        with self.assertRaises(ha.Problem):
            self.save(self.claim)
        self.save(self.claim, view=view)
        with self.assertRaises(ha.Problem):
            self.save(view=view)
        view = self.app.snapshot(f.USER)
        self.app.disconnect(f.USER)
        with self.assertRaises(ha.Problem):
            self.save(self.claim, view=view)
        self.assertEqual(list(self.case.folder.glob("*.layout")), [])

    def test_unknown_ambiguous_or_malformed_claims_are_never_saved(self):
        for rows in [[self.claim,self.claim], [dict(self.claim, label_id="other")],
                     [dict(self.claim, zone_id="ha-zone-"+"2"*32)], [dict(self.claim, shape_id="wrong")],
                     [dict(self.claim, state="on")], [None], [self.claim]*14]:
            with self.subTest(rows=len(rows)), self.assertRaises(ha.Problem):
                self.save(*rows)
        self.assertEqual(self.app.snapshot(f.USER)["slots"], [])


class InstalledLayoutTests(unittest.TestCase):
    def setUp(self):
        self.case = stock.AppAccess()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.client = self.case.client
        self.path = self.case.app._file(f.USER).with_suffix(".layout")

    def snapshot(self):
        return self.case.request("/snapshot")

    def save(self, view, *slots):
        return self.case.request("/layout", dict(ref=view["layout_ref"], slots=list(slots)))

    def add_zones(self, count):
        for i in range(count):
            name, eid = f"z{i:02}", f"binary_sensor.zone_{i}"
            self.client.home["labels"].append(dict(label_id=name, name="Same display name"))
            self.client.home["entities"].append(dict(self.client.home["entities"][0],
                id=f"{i+1:032x}", entity_id=eid, labels=["habitus_zone", name]))
            self.client.home["states"].append(dict(self.client.home["states"][0], entity_id=eid))

    def test_installed_bundle_starts_with_all_thirteen_and_still_accepts_manual_save(self):
        self.assertEqual(len(program_case(self.case)["slots"]), 13)

    def test_new_anchor_keeps_existing_position_and_no_repeat_write_or_extra_read(self):
        first, = self.snapshot()["slots"]
        commands = [c["type"] for c in self.client.commands]
        self.assertEqual(commands, ["config/auth/list", *(name for _, name in ha.READS), "config/auth/list"])
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("Flur", self.path.read_text())
        self.add_zones(1)  # Its ID sorts before the existing one.
        self.client.home["labels"][1]["name"] = "Renamed"
        self.client.commands.clear()
        before = self.snapshot()["slots"]
        self.assertEqual([c["type"] for c in self.client.commands], commands)
        self.assertIn(first, before)
        self.assertEqual(len({s["shape_id"] for s in before}), 2)
        for key in ("entities", "labels", "states"):
            self.client.home[key].reverse()
        with patch("brain_layout.os.replace") as write:
            self.assertEqual(self.snapshot()["slots"], before)
            write.assert_not_called()
        self.assertFalse(self.client.writes)

    def test_stable_overflow_excludes_manual_opt_out_and_fills_only_free_slots(self):
        self.add_zones(14)
        view = self.snapshot()
        slots, extra = view["slots"], view["layout_overflow"]
        self.assertEqual(len(slots), 13)
        self.assertEqual(len(extra), 2)
        self.assertEqual(len({r["zone_id"] for r in slots + extra}), 15)
        self.assertTrue(all(set(r) == {"zone_id", "label_id"} for r in extra))
        self.client.home["entities"].reverse()
        self.client.users.append(dict(self.client.users[0], id=f.SECOND))
        other = self.case.request("/snapshot", user=f.SECOND)
        self.assertEqual((other["slots"], other["layout_overflow"]), (slots, extra))
        old, kept = slots[0], slots[1:]
        changed = self.save(view, *kept)
        self.assertEqual(changed["layout_overflow"], extra[1:])
        self.assertCountEqual(changed["slots"], kept + [dict(extra[0], shape_id=old["shape_id"])])
        self.assertEqual(self.snapshot()["slots"], changed["slots"])
        self.assertEqual(self.case.request("/snapshot", user=f.SECOND)["slots"], slots)
        self.assertEqual(self.save(view, *slots)["status"], "layout_expired")
        restored = self.save(self.snapshot(), *slots)
        self.assertIn(old, restored["slots"])
        self.assertIn(old, self.snapshot()["slots"])
        self.assertFalse(self.client.writes)

    def test_legacy_choice_reserved_even_while_anchor_replaced(self):
        view = self.snapshot()
        original, = view["slots"]
        moved = dict(original, shape_id="ps-brain-13-v1:R-rear-upper")
        self.save(view, moved)
        raw = json.loads(self.path.read_bytes())
        self.assertEqual(set(raw), {moved["shape_id"]})  # Original flat file.
        anchor = self.client.home["entities"][0]
        anchor["id"] = "b"*32
        replacement = self.snapshot()
        new, = replacement["slots"]
        self.assertNotEqual(new["shape_id"], moved["shape_id"])
        self.assertEqual(self.save(replacement, dict(new, shape_id=moved["shape_id"]))["status"],
                         "layout_expired")
        self.assertEqual(self.save(replacement, moved)["status"], "layout_expired")
        anchor["id"] = "1"*32
        self.assertEqual(self.snapshot()["slots"], [moved])

    def test_without_shape_survives_absence_and_is_local_to_this_anchor(self):
        self.assertEqual(self.save(self.snapshot())["slots"], [])
        self.assertEqual(self.snapshot()["slots"], [])
        anchor = self.client.home["entities"][0]
        anchor["id"] = "b"*32
        self.assertEqual(len(self.snapshot()["slots"]), 1)
        anchor["id"] = "1"*32
        restored = self.snapshot()
        self.assertEqual(restored["slots"], [])
        self.assertEqual(restored["layout_overflow"], [])

    def test_invalid_or_changed_preferences_are_never_overwritten(self):
        view = self.snapshot()
        record = self.path.read_text()
        duplicate = record[:-1] + "," + record[1:]
        for raw in ("{", duplicate, " " * 4097, '{"without_shape":[null]}'):
            self.path.write_text(raw)
            self.assertEqual(self.save(view)["status"], "layout_expired")
            view = self.snapshot()
            self.assertTrue(view["layout_unavailable"])
            self.assertEqual((view["slots"], view["layout_overflow"]), ([], []))
            self.assertEqual(self.save(view)["status"], "layout_expired")
            self.assertEqual(self.path.read_text(), raw)

    def test_external_change_and_read_only_legacy_file_are_preserved(self):
        view = self.snapshot()
        zone, = view["slots"]
        shape = "ps-brain-13-v1:R-rear-upper"
        old = json.dumps({shape: "5777f8df5b9f829f6153f464839070c15cee89690e96eb892cff101a048b437c"})
        self.path.write_text(old)
        self.assertEqual(self.save(view)["status"], "layout_expired")
        self.path.chmod(0o400)
        self.add_zones(1)
        result = self.snapshot()
        self.assertEqual(result["slots"], [dict(zone, shape_id=shape)])
        self.assertTrue(result["layout_unavailable"])
        self.assertEqual(self.path.read_text(), old)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o400)
        self.assertFalse(self.client.writes)

    def test_failed_write_preserves_last_confirmed_positions_and_no_tempfile(self):
        first = self.snapshot()
        old = self.path.read_bytes()
        self.add_zones(1)
        with patch("brain_layout.os.replace", side_effect=PermissionError):
            failed = self.snapshot()
        self.assertTrue(failed["layout_unavailable"])
        self.assertEqual(failed["slots"], first["slots"])
        self.assertEqual(failed["layout_overflow"], [])
        self.assertEqual(self.path.read_bytes(), old)
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])
        self.assertEqual(len(self.snapshot()["slots"]), 2)

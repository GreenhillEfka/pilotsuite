"""Synthetic layout preference tests. No HA connection or home data."""
import json
from pathlib import Path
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
from brain_layout import Layout, SHAPES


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
                     [dict(self.claim, shape_id=self.claim["shape_id"] + "~1")],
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

    def add_zones(self, count, start=0):
        for i in range(start, start + count):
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

    def test_all_zones_have_stable_regions_and_skips_stay_local(self):
        self.add_zones(14)
        view = self.snapshot()
        slots = view["slots"]
        self.assertEqual(view["layout_overflow"], [])
        self.assertEqual(len(slots), 15)
        self.assertEqual(len({r["zone_id"] for r in slots}), 15)
        self.assertEqual(len({r["shape_id"] for r in slots}), 15)
        self.client.home["entities"].reverse()
        self.client.users.append(dict(self.client.users[0], id=f.SECOND))
        other = self.case.request("/snapshot", user=f.SECOND)
        self.assertEqual(other["slots"], slots)
        old, kept = slots[0], slots[1:]
        changed = self.save(view, *kept)
        self.assertEqual(changed["layout_overflow"], [])
        self.assertEqual(changed["slots"], kept)
        self.assertEqual(self.snapshot()["slots"], kept)
        self.assertEqual(self.case.request("/snapshot", user=f.SECOND)["slots"], slots)
        self.assertEqual(self.save(view, *slots)["status"], "layout_expired")
        restored = self.save(self.snapshot(), *slots)
        self.assertIn(old, restored["slots"])
        self.assertEqual(self.snapshot()["slots"], slots)
        self.assertFalse(self.client.writes)

    def test_growth_from_legacy_13_to_14_15_and_27_preserves_every_previous_slot(self):
        self.add_zones(12)
        view = self.snapshot()
        before = view["slots"]
        self.assertEqual({row["shape_id"] for row in before}, SHAPES)
        first, last = before[0]["shape_id"], before[-1]["shape_id"]
        before[0]["shape_id"], before[-1]["shape_id"] = last, first
        self.assertEqual(self.save(view, *before)["slots"], before)
        self.assertEqual(set(json.loads(self.path.read_text())), SHAPES)
        for total, count in ((14, 1), (15, 1), (27, 12)):
            with self.subTest(total=total):
                self.add_zones(count, start=total-count-1)
                view = self.snapshot()
                slots = view["slots"]
                self.assertEqual(len(slots), total)
                self.assertEqual(view["layout_overflow"], [])
                self.assertTrue(all(r in slots for r in before))
                shapes = {r["shape_id"] for r in slots}
                expected = sorted(SHAPES) + [s + "~1" for s in sorted(SHAPES)]
                self.assertEqual(shapes, set((expected + [min(SHAPES) + "~2"])[:total]))
                self.client.home["entities"].reverse()
                with patch("brain_layout.os.replace") as write:
                    self.assertEqual(self.save(view, *reversed(slots))["slots"], slots)
                    self.assertEqual(self.snapshot()["slots"], slots)
                    write.assert_not_called()
                before = slots
        self.assertFalse(self.client.writes)

    def test_dynamic_save_swap_skip_and_reserved_return(self):
        self.add_zones(14)
        view = self.snapshot()
        self.assertEqual(len(view["slots"]), 15)
        *fixed, a, b = view["slots"]
        a, b = dict(a, shape_id=b["shape_id"]), dict(b, shape_id=a["shape_id"])
        self.assertEqual(self.save(view, *fixed, a, b)["slots"], fixed + [a, b])
        self.assertEqual(self.save(self.snapshot(), *fixed, a)["slots"], fixed + [a])
        self.assertEqual(self.snapshot()["slots"], fixed + [a])
        self.assertEqual(self.save(self.snapshot(), *fixed, a, b)["slots"], fixed + [a, b])
        anchor = next(e for e in self.client.home["entities"] if "ha-zone-" + e["id"] == b["zone_id"])
        original = anchor["id"]
        anchor["id"] = "b" * 32
        view = self.snapshot()
        replacement = next(r for r in view["slots"] if r["label_id"] == b["label_id"])
        self.assertNotEqual(replacement["shape_id"], b["shape_id"])
        self.assertEqual(view["layout_reserved"], [b["shape_id"]])
        self.assertEqual(self.save(view, *view["slots"])["layout_reserved"], [b["shape_id"]])
        view = self.snapshot()
        previous = self.path.read_bytes()
        for shape in (a["shape_id"], b["shape_id"], min(SHAPES)+"~0", min(SHAPES)+"~01",
                      min(SHAPES)+"~2", min(SHAPES)+"~999", a["shape_id"]+"~1", "unknown~1"):
            with self.subTest(shape=shape):
                denied = self.save(view, *fixed, a, dict(replacement, shape_id=shape))
                self.assertEqual(denied["status"], "layout_expired")
                self.assertEqual(self.path.read_bytes(), previous)
        anchor["id"] = original
        restored = self.snapshot()
        self.assertEqual(restored["slots"], fixed + [a, b])
        self.assertEqual(restored["layout_reserved"], [replacement["shape_id"]])

    def test_layout_storage_1024_and_limit_without_partial_write(self):
        self.add_zones(1023)
        rows = self.client.home

        def layout():
            return Layout(self.path, rows, "habitus_zone")

        current = layout()
        view = current.autofill()
        self.assertEqual(len(view["slots"]), 1024)
        self.assertEqual(len({r["shape_id"] for r in view["slots"]}), 1024)
        self.assertEqual(current.save(dict(ref=view["layout_ref"], slots=view["slots"]))["slots"], view["slots"])
        self.assertEqual(layout().autofill()["slots"], view["slots"])
        raw = self.path.read_bytes()
        self.add_zones(1, start=1023)
        oversized = layout()
        result = oversized.autofill()
        self.assertTrue(result["layout_unavailable"])
        self.assertEqual(result["slots"], [])
        with self.assertRaises(ValueError):
            oversized.save(dict(ref=result["layout_ref"], slots=[]))
        self.assertEqual(self.path.read_bytes(), raw)

    def test_open_failure_after_stat_cannot_reset_or_recreate_old_positions(self):
        self.add_zones(14)
        view = self.snapshot()
        original = self.path.read_bytes()
        for failure in (PermissionError, FileNotFoundError):
            with self.subTest(failure=failure), patch.object(Path, "open", side_effect=failure):
                blocked = Layout(self.path, self.client.home, "habitus_zone")
                result = blocked.autofill()
                self.assertIs(result.get("layout_unavailable"), True)
                self.assertEqual(result["slots"], [])
                with self.assertRaises(ValueError):
                    blocked.save(dict(ref=result["layout_ref"], slots=[]))
        with patch("brain_layout.tempfile.mkstemp", side_effect=PermissionError):
            self.assertEqual(self.save(view, *view["slots"][:-1])["status"], "layout_expired")
        self.assertEqual(self.path.read_bytes(), original)
        self.assertEqual(self.snapshot()["slots"], view["slots"])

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

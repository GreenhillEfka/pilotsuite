"""Synthetic layout preference tests. No HA connection or home data."""
import json
from unittest.mock import patch
import unittest
if __package__:
    from . import test_ha_user_data as f
else:
    import test_ha_user_data as f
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

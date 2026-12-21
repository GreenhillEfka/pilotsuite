from datetime import datetime, timezone
from pathlib import Path
import runpy
import unittest

api = runpy.run_path(str(Path(__file__).resolve().parents[2] /
    "custom_components/pilotsuite_single_action/zone_undo.py"))
Action, Snapshot, plan, recent = (
    api[k] for k in ("Action", "Snapshot", "plan_undo", "recent_actions")
)


class ZoneUndoTest(unittest.TestCase):
    def setUp(self):
        self.off = Snapshot("1", "off")
        self.on = Snapshot("2", "on", 128)
        self.dim = Snapshot("3", "on", 40)
        self.allowed = {"light.desk"}

    def action(self, key, before, after, entity="light.desk", zone="work"):
        return Action(key, zone, entity, datetime.now(timezone.utc), before, after)

    def test_one_independent_older_action(self):
        first = self.action("later", None, None, "media_player.tv")
        old = self.action("old", self.off, self.on)
        out, = plan("work", [first, old], ["old"], {"light.desk": self.on}, self.allowed)
        self.assertEqual((out.expected, out.desired), (self.on, self.off))

    def test_batch_coalesces_but_requires_matching_confirmed_prefix(self):
        rows = [self.action("new", self.on, self.dim), self.action("old", self.off, self.on)]
        live = {"light.desk": self.dim}
        for selection, confirmed in [(["new", "old"], False), (["old", "new"], True)]:
            with self.assertRaisesRegex(ValueError, "batch_"):
                plan("work", rows, selection, live, self.allowed, confirmed=confirmed)
        out, = plan("work", rows, ["new", "old"], live, self.allowed, confirmed=True)
        self.assertEqual((out.expected, out.desired), (self.dim, self.off))
        with self.assertRaisesRegex(ValueError, "stale_state"):
            plan("work", rows, ["old"], live, self.allowed)

    def test_same_visible_state_new_revision_is_stale(self):
        row = self.action("old", self.off, self.on)
        with self.assertRaisesRegex(ValueError, "stale_state"):
            plan("work", [row], ["old"], {"light.desk": Snapshot("4", "on", 128)}, self.allowed)

    def test_gap_blocks_entire_batch(self):
        other = Snapshot("8", "on", 128)
        rows = [self.action("new", other, self.dim), self.action("old", self.off, self.on)]
        with self.assertRaisesRegex(ValueError, "history_gap"):
            plan("work", rows, ["new", "old"], {"light.desk": self.dim}, self.allowed, confirmed=True)

    def test_recent_window_scoped_and_unreliable_targets_blocked(self):
        rows = [self.action("other", self.off, self.on, zone="hall")] + [
            self.action(str(i), self.off, self.on) for i in range(6)
        ]
        self.assertEqual([x.id for x in recent("work", rows)], list("01234"))
        with self.assertRaisesRegex(ValueError, "unknown_action"):
            plan("work", rows, ["5"], {}, self.allowed)
        with self.assertRaisesRegex(ValueError, "not_reversible"):
            plan("work", rows, ["0"], {"light.desk": self.on}, set())
        unsafe = self.action("bad", self.off, Snapshot("2", "on", None))
        with self.assertRaisesRegex(ValueError, "not_reversible"):
            plan("work", [unsafe], ["bad"], {}, self.allowed)


if __name__ == "__main__":
    unittest.main()

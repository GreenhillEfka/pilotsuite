"""Fictional InstalledApp timer events. No network, timer actions or clock waits."""
import unittest

from tests import test_alpha149_events as fixtures


TIMER = "timer.after"
END = "2026-01-01T10:07:01+01:00"


class TimerReports(unittest.TestCase):
    def setUp(self):
        c = self.case = fixtures.EventRevision()
        self.addCleanup(c.doCleanups)
        c.setUp()

    def tearDown(self):
        self.assertFalse(self.case.client.writes)

    def test_shared_timer_only_forwards_its_current_state_specific_fields(self):
        c = self.case
        c.client.home["labels"].append({"label_id": "Room"})
        c.add_member("binary_sensor.room", "b", "off", {"device_class": "occupancy"},
                     labels=["habitus_zone", "Room"])
        timer = c.add_member(TIMER, "c", "idle", dict(duration="0:05:00"), labels=["Flur", "Room"])
        other = c.add_member("timer.elsewhere", "d", "idle", {}, labels=["unrelated"])
        view = c.request("/snapshot")
        ref, before = view["layout_ref"], view["events"]
        c.client.commands.clear()
        for i, (state, attrs, expected, fields) in enumerate([
            ("active", dict(finishes_at=END, remaining="0:07:00", duration="0:07:00"),
             "active", dict(finishes_at=END)),
            ("paused", dict(remaining="0:00:47", duration="0:07:00"), "paused", dict(remaining="0:00:47")),
            ("idle", dict(duration="0:07:00", last_transition="cancelled"),
             "idle", dict(duration="0:07:00", last_transition="cancelled")),
            ("unavailable", dict(duration="0:07:00", last_transition="finished"), "unavailable", {}),
            ("idle", dict(duration="0:07:00", last_transition="finished"),
             "idle", dict(duration="0:07:00", last_transition="finished")),
        ], 1):
            stamp = f"2026-01-01T09:00:0{i}Z"
            c.change(other, stamp, "active", finishes_at=END)
            c.change(timer, stamp, state, **attrs, friendly_name="omit-me", brightness=100, finished_at="omit-me")
            self.assertNotEqual(c.events.summary()["signal"], before["signal"])
            reply = c.request("/events", {"ref": ref, "after": before["signal"]})
            self.assertEqual(reply.get("readings"), [dict(entity_id=TIMER, member_id="registry:"+"c"*32,
                             device_id=None, last_updated=stamp, state=expected, attributes=fields)])
            self.assertFalse(reply["starts"] or reply["running"])
            self.assertEqual(reply["events"]["snapshot_revision"], before["snapshot_revision"])
            before = reply["events"]
        self.assertEqual({m["type"] for m in c.client.commands}, {"config/auth/list"})

    def test_uncertain_timer_withdraws_old_data_until_a_strictly_newer_report(self):
        c = self.case
        timer = c.add_member(TIMER, "b", "idle", dict(duration="0:07:00"))
        ref = c.request("/snapshot")["layout_ref"]
        for i, flag in enumerate(("restored", "assumed_state"), 1):
            with self.subTest(flag=flag):
                stamp = f"2026-01-01T09:0{i}:00Z"
                c.change(timer, stamp, "active", finishes_at=END, **{flag: True})
                c.change(timer, stamp, "idle", duration="0:08:00")
                c.change(timer, f"2026-01-01T09:0{i-1}:59Z", "paused", remaining="0:00:10")
                self.assertEqual(c.request("/events", {"ref": ref}).get("readings"),
                                 [dict(entity_id=TIMER, member_id="registry:"+"b"*32, device_id=None,
                                       last_updated=stamp, state="unknown", attributes={})])
                fresh = f"2026-01-01T09:0{i}:00.000001Z"
                c.change(timer, fresh, "idle", duration="0:07:00")
                self.assertEqual(c.request("/events", {"ref": ref})["readings"],
                                 [dict(entity_id=TIMER, member_id="registry:"+"b"*32, device_id=None,
                                       last_updated=fresh, state="idle", attributes=dict(duration="0:07:00"))])

    def test_same_timer_name_cannot_transfer_a_report_between_registry_bindings(self):
        c = self.case
        other = c.add_member("timer.copy", "c", "idle", {})
        c.client.home["entities"][-1]["platform"] = "template"
        timer = c.add_member(TIMER, "b", "idle", {})
        first = c.request("/snapshot", extra={"X-PilotSuite-Window": "a"*32})
        old = first["layout_ref"]
        entries = {row["entity_id"]: row for row in first["rows"]["entities"]}
        self.assertEqual(entries[TIMER].get("value_origin"), "timer")
        self.assertNotIn("platform", entries[TIMER])
        self.assertNotIn("value_origin", entries["timer.copy"])
        c.client.home["entities"][-1]["id"] = "e"*32
        new = c.request("/snapshot", extra={"X-PilotSuite-Window": "b"*32})["layout_ref"]
        for row in (other, timer):
            c.change(row, "2026-01-01T09:00:01Z", "paused", remaining="0:00:02")
        self.assertFalse(c.request("/events", {"ref": old}).get("readings"))
        self.assertEqual(c.request("/events", {"ref": new}).get("readings"), [
            dict(entity_id=TIMER, member_id="registry:"+"e"*32, device_id=None,
                 last_updated="2026-01-01T09:00:01Z", state="paused", attributes={"remaining": "0:00:02"})])
        c.send("entity_registry_updated", entity_id=TIMER, action="update")
        self.assertEqual(c.request("/events", {"ref": new}), {"status": "selection_expired"})

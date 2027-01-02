"""Fictional installed App POSTs, without sockets, HA, files or time-based waits."""
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import ha_gateway as gateway
from tests.new_domain import test_app_access as stock


class EventRevision(unittest.TestCase):
    request = stock.AppAccess.request

    def setUp(self):
        self.client = stock.Client()
        self.enterContext(patch.object(gateway, "connect", return_value=self.client))
        self.enterContext(patch("brain_layout.read_choices", return_value={}))
        self.write_layout = self.enterContext(patch("brain_layout.Layout._write"))
        self.app = gateway.InstalledApp({}, Path("synthetic"), "synthetic")
        self.events = self.app.events
        self.subscribe()

    def subscribe(self):
        with gateway.channel("synthetic") as link:
            self.events.subscribe(link)

    def send(self, kind, **data):
        self.events.accept({"type":"event", "id":self.events.subscription,
                            "event":{"event_type":kind, "data":data}})

    def poll(self):
        response = self.request("/events", {})
        self.assertEqual(response["status"], "events")
        return response["events"]

    def test_idle_traffic_and_other_entities_do_not_invalidate_or_scan(self):
        first = self.request("/snapshot")["events"]
        self.assertIsInstance(first["revision"], str)
        self.assertTrue(first["revision"])
        self.assertTrue(first["connected"])
        self.client.commands.clear()
        self.send("websocket_command", command="get_states")
        self.send("custom_event", payload="omit-me")
        self.send("state_changed", entity_id="sensor.only_elsewhere", old_state={}, new_state={})
        idle = self.poll()
        self.assertEqual(idle["count"], first["count"] + 3)
        self.assertEqual(first["revision"], idle["revision"])
        self.assertEqual(idle, self.poll())
        self.assertEqual([x["type"] for x in self.client.commands], ["config/auth/list"] * 4)
        self.assertEqual(self.client.writes, [])
        self.assertNotIn("sensor.only_elsewhere", repr(vars(self.events)))
        self.assertNotIn("omit-me", repr(vars(self.events)))

    def test_local_change_and_registry_refresh_replace_membership(self):
        revision = self.request("/snapshot")["events"]["revision"]
        for eid in ("sensor.temp", "binary_sensor.anchor", "scene.evening"):
            self.send("state_changed", entity_id=eid, old_state={}, new_state={"state":"omit-me"})
            event = self.poll()
            self.assertNotIn(eid, json.dumps(event))
            self.assertNotEqual(revision, event["revision"])
            revision = event["revision"]
        self.client.home["entities"][1]["labels"] = []
        self.send("entity_registry_updated", action="update", entity_id="sensor.temp")
        changed = self.request("/snapshot")["events"]["revision"]
        self.assertNotEqual(changed, revision)
        self.send("state_changed", entity_id="sensor.temp", old_state={}, new_state={})
        self.assertEqual(changed, self.poll()["revision"])

    def test_topology_reload_and_new_available_state_invalidate(self):
        for kind in ("label_registry_updated", "area_registry_updated", "device_registry_updated",
                     "core_config_updated", "automation_reloaded", "scene_reloaded", "script_reloaded"):
            with self.subTest(kind=kind):
                revision = self.request("/snapshot")["events"]["revision"]
                self.send(kind)
                self.assertNotEqual(revision, self.poll()["revision"])
        revision = self.request("/snapshot")["events"]["revision"]
        self.send("state_changed", entity_id="binary_sensor.new", old_state=None, new_state={"state":"off"})
        self.assertNotEqual(revision, self.poll()["revision"])

    def test_snapshot_stamps_before_read_and_stale_read_cannot_rebind_after_registry_change(self):
        before = self.poll()
        read = self.app._snapshot_rows

        def interrupted(user):
            rows = read(user)
            self.send("entity_registry_updated", action="update", entity_id="light.new")
            return rows

        with patch.object(self.app, "_snapshot_rows", side_effect=interrupted):
            self.assertEqual(before, self.request("/snapshot")["events"])
        self.write_layout.assert_not_called()
        dirty = self.poll()["revision"]
        self.assertNotEqual(dirty, before["revision"])
        self.send("state_changed", entity_id="light.new", old_state={}, new_state={})
        self.assertNotEqual(dirty, self.poll()["revision"])

    def test_192_scoped_reader_expires_during_wait_and_again_during_replacement(self):
        # Use the active tab's real ref and cursor. An unscoped poll would
        # still return events even for an obsolete document.
        window = {"X-PilotSuite-Window":"a"*32}
        lamp = self.add_member("light.desk", "b", "off", {})

        def events(view, code, cursor=None):
            handler = stock.runtime.BaseHTTPRequestHandler
            with patch.object(handler, "send_response", autospec=True, side_effect=handler.send_response) as sent:
                reply = self.request("/events", {"ref":view["layout_ref"], "after":cursor or view["events"]["signal"]})
            self.assertEqual(sent.call_args.args[1], code)
            return reply

        first = self.request("/snapshot", extra=window)
        self.assertTrue(first["view_keys"] and first["draft_scope"])
        self.send("state_changed", entity_id="sensor.temp", old_state={"state":"0"}, new_state={"state":"1"})
        self.change(lamp, "2026-01-01T09:00:01Z", "on")
        with patch.object(self.events.changed, "wait", side_effect=AssertionError):
            current = events(first, 200)["events"]
        self.assertNotEqual(current["snapshot_revision"], first["events"]["snapshot_revision"])
        self.assertEqual(current["structure"], first["events"]["structure"])

        def join_during_wait(timeout):
            self.send("state_changed", entity_id="sensor.new", old_state=None, new_state={"state":"1"})

        expired = {"status":"selection_expired"}
        with patch.object(self.events.changed, "wait", side_effect=join_during_wait) as wait:
            self.assertEqual(events(first, 409, current["signal"]), expired)
        wait.assert_called_once()
        read = self.app._snapshot_rows

        def changed_again(user):
            rows = read(user)
            self.send("label_registry_updated", action="update")
            return rows

        with patch.object(self.app, "_snapshot_rows", side_effect=changed_again):
            stale = self.request("/snapshot", extra=window)
        self.assertNotEqual(stale["events"]["structure"], current["structure"])
        self.assertNotIn("view_keys", stale)
        self.assertNotIn("draft_scope", stale)
        with patch.object(self.events.changed, "wait", side_effect=AssertionError):
            self.assertEqual(events(stale, 409), expired)
            fresh = self.request("/snapshot", extra=window)
            self.assertNotEqual(fresh["events"]["structure"], stale["events"]["structure"])
            self.assertTrue(fresh["view_keys"] and fresh["draft_scope"])
            self.change(lamp, "2026-01-01T09:00:02Z", "on")
            self.assertEqual(events(fresh, 200)["readings"][0]["entity_id"], "light.desk")
        self.assertEqual(self.client.writes, [])

    def test_first_subscription_during_snapshot_keeps_pre_read_revision_for_next_poll(self):
        self.app.events = self.events = gateway.Events()
        before = self.events.summary()
        read = self.app._snapshot_rows
        self.client.commands.clear()

        def late_ack(user):
            rows = read(user)
            self.subscribe()
            return rows

        with patch.object(self.app, "_snapshot_rows", side_effect=late_ack) as get_rows:
            snapshot = self.request("/snapshot")["events"]
            get_rows.assert_called_once()
        self.assertTrue(snapshot["connected"])
        self.assertTrue(snapshot["gap"])
        self.assertEqual(snapshot["revision"], before["revision"])
        self.assertNotEqual(snapshot["revision"], self.poll()["revision"])
        self.assertEqual([x["type"] for x in self.client.commands].count("get_states"), 1)
        self.assertEqual(self.client.writes, [])
        fresh = self.request("/snapshot")["events"]
        self.assertEqual(fresh, self.poll())
        self.assertFalse(fresh["gap"])

    def test_stream_lost_during_snapshot_never_claims_an_uninterrupted_read(self):
        read = self.app._snapshot_rows
        for reconnect in (False, True):
            with self.subTest(reconnect=reconnect):
                if not self.events.summary()["connected"]:
                    self.subscribe()
                before = self.events.summary()

                def interrupted(user):
                    rows = read(user)
                    self.events.lost()
                    if reconnect:
                        self.subscribe()
                    return rows

                with patch.object(self.app, "_snapshot_rows", side_effect=interrupted):
                    snapshot = self.request("/snapshot")["events"]
                self.assertEqual(snapshot["connected"], reconnect)
                self.assertTrue(snapshot["gap"])
                self.assertEqual(snapshot["revision"], before["revision"])
                self.assertNotEqual(snapshot["revision"], self.poll()["revision"])

    def test_lost_and_reconnected_each_invalidate_once_and_keep_gap(self):
        previous = self.request("/snapshot")["events"]["revision"]
        self.events.lost()
        lost = self.poll()
        self.assertFalse(lost["connected"])
        self.assertTrue(lost["gap"])
        self.assertNotEqual(lost["revision"], previous)
        self.events.lost()
        self.assertEqual(lost, self.poll())
        self.subscribe()
        restored = self.poll()
        self.assertTrue(restored["connected"] and restored["gap"])
        self.assertNotEqual(lost["revision"], restored["revision"])
        self.assertNotEqual(previous, restored["revision"])
        self.assertNotEqual(gateway.Events().summary()["revision"], gateway.Events().summary()["revision"])

    def add_member(self, eid, rid, value, attrs, *, device=None, labels=None):
        self.client.home["entities"].append(dict(
            entity_id=eid, id=rid*32, labels=["Flur"] if labels is None else labels,
            hidden_by=None, disabled_by=None, device_id=device, platform=eid.partition(".")[0]))
        if device:
            self.client.home["devices"].append(dict(id=device))
        state = dict(entity_id=eid, state=value, attributes=attrs,
                     last_updated="2026-01-01T10:00:00.000000+01:00")
        self.client.home["states"].append(state)
        return state

    def test_198_light_sets_only_compare_complete_local_registry_members_without_raw_entity_lists(self):
        def add(key, name, *children, labels=None):
            attrs = dict(entity_id=list(children)) if children else {}
            item = self.add_member("light."+name, key, "off", attrs, labels=labels)
            self.client.home["entities"][-1].update(id=key*31+"f", platform="group" if children else "demo", unique_id="uid_"+key)
            return item

        add("b", "desk")
        add("c", "wall")
        add("d", "extra")
        add("e", "ab", "light.desk", "light.wall")
        add("f", "nested", "light.wall", "light.ab")
        add("1", "ac", "light.desk", "light.extra")
        add("2", "other", labels=["other"])
        add("3", "outside", "light.ab", "light.other")
        add("4", "cycle", "light.cycle")
        add("5", "repeat", "light.desk", "light.desk")
        restored = add("6", "old", "light.desk")
        restored["attributes"]["restored"] = True
        rows = self.request("/snapshot")["rows"]
        self.assertEqual(len(rows["light_sets"]), 2)
        pairs = {frozenset(item["groups"]) for item in rows["light_sets"]}
        def mid(key):
            return "registry:" + key * 31 + "f"
        self.assertEqual(pairs, {frozenset((mid("e"), mid("f"))), frozenset((mid("1"),))})
        for item in rows["light_sets"]:
            self.assertEqual(set(item), {"zone_id", "label_id", "total", "groups", "members"})
            self.assertEqual(item["members"], sorted([mid("b"), mid("d" if mid("1") in item["groups"] else "c")]))
            self.assertNotIn("light.", str(item))
            self.assertEqual((item["label_id"], item["total"]), ("Flur", 2))
        self.assertFalse(self.client.writes)

    def change(self, row, stamp, state, **attrs):
        new = dict(row, state=state, last_updated=stamp, attributes=attrs)
        self.send("state_changed", entity_id=row["entity_id"], old_state=row, new_state=new)

    def test_174_anchor_is_read_only_without_becoming_a_member(self):
        row=next(x for x in self.client.home["states"] if x["entity_id"]=="binary_sensor.anchor")
        row.update(state="off",last_updated="2026-01-01T09:00:00Z")
        ref=self.request("/snapshot")["layout_ref"]
        layout=self.app.layouts[stock.USER]
        self.assertNotIn(row["entity_id"],{k[-1] for k in layout.members})
        self.change(row,"2026-01-01T09:00:01Z","on",device_class="occupancy")
        change,=self.request("/events",{"ref":ref})["readings"]
        self.assertEqual((change["entity_id"],change["state"],change["attributes"]),(row["entity_id"],"on",{}))
        self.assertFalse(self.client.writes)

    def test_181_anchor_withdrawal_wakes_once_replays_and_recovers(self):
        row = next(r for r in self.client.home["states"] if r["entity_id"] == "binary_sensor.anchor")
        row.update(state="on", last_updated="2026-01-01T09:00:00Z")
        view = self.request("/snapshot")
        ref, before = view["layout_ref"], view["events"]
        self.assertNotIn(row["entity_id"], {k[-1] for k in self.app.layouts[stock.USER].members})
        for i, (flag, value) in enumerate([("restored", "on"), ("assumed_state", "off")], 1):
            with self.subTest(flag=flag):
                stamp = f"2026-01-01T09:0{i}:02Z"
                self.change(row, stamp, value, **{flag: True, "friendly_name": "omit-me"})
                self.assertNotEqual(self.events.summary()["signal"], before["signal"])
                request = {"ref": ref, "after": before["signal"]}
                result = self.request("/events", request)
                expected = [dict(entity_id=row["entity_id"], member_id="registry:"+"1"*32,
                                 device_id=None, state="unknown", last_updated=stamp, attributes={})]
                self.assertEqual(result["readings"], expected)
                self.assertFalse(result["starts"] or result["running"])
                # Neither an older nor an equal timestamp may revive the prior state.
                self.change(row, f"2026-01-01T09:0{i}:01Z", "on")
                self.change(row, stamp, "off")
                self.assertEqual(self.request("/events", request)["readings"], expected)
                cursor = result["events"]["signal"]
                self.change(row, f"2026-01-01T09:0{i}:03Z", value, **{flag: True})
                self.assertEqual(self.events.summary()["signal"], cursor)
                self.change(row, f"2026-01-01T09:0{i}:04Z", "off" if i == 1 else "on")
                recovery = self.request("/events", {"ref": ref, "after": cursor})
                self.assertEqual([r["state"] for r in recovery["readings"]], ["off" if i == 1 else "on"])
                before = recovery["events"]
        self.assertFalse(self.client.writes)

    def test_181_anchor_withdrawal_racing_a_newer_snapshot_needs_matching_event(self):
        row = next(r for r in self.client.home["states"] if r["entity_id"] == "binary_sensor.anchor")
        row.update(state="off", last_updated="2026-01-01T09:00:00Z")
        first = self.request("/snapshot", extra={"X-PilotSuite-Window": "a"*32})
        self.change(row, "2026-01-01T09:00:01Z", "on")
        stamp = "2026-01-01T09:00:03Z"
        row.update(state="on", last_updated=stamp, attributes=dict(device_class="occupancy", restored=True))
        second = self.request("/snapshot", extra={"X-PilotSuite-Window": "b"*32})
        older = {"ref": first["layout_ref"]}
        self.change(row, "2026-01-01T09:00:02Z", "off", restored=True)
        self.change(row, stamp, "on")
        self.assertNotIn("readings", self.request("/events", older))
        self.change(row, stamp, "on", restored=True)
        self.assertEqual([r["state"] for r in self.request("/events", older).get("readings", [])], ["unknown"])
        self.assertNotIn("readings", self.request("/events", {"ref": second["layout_ref"]}))
        self.assertFalse(self.client.writes)

    def test_181_anchor_withdrawal_is_not_an_unbound_binary_sensor_fallback(self):
        anchor = next(r for r in self.client.home["states"] if r["entity_id"] == "binary_sensor.anchor")
        anchor.update(last_updated="2026-01-01T09:00:00Z")
        anchor["attributes"]["restored"] = True
        member = self.add_member("binary_sensor.side", "e", "on", {"device_class": "occupancy"}, labels=["other"])
        view = self.request("/snapshot")
        self.change(anchor, "2026-01-01T09:00:01Z", "off", assumed_state=True)
        self.change(member, "2026-01-01T09:00:01Z", "off", restored=True)
        self.change(member, "2026-01-01T09:00:02Z", "on", assumed_state=True)
        self.assertEqual(self.events.summary()["signal"], view["events"]["signal"])
        self.assertNotIn("readings", self.request("/events", {"ref": view["layout_ref"]}))
        self.change(anchor, "2026-01-01T09:00:02Z", "on")
        cursor = self.events.summary()["signal"]
        self.change(anchor, "2026-01-01T09:00:03Z", "on", restored=1)
        self.change(anchor, "2026-01-01T09:00:04Z", "on", assumed_state="true")
        self.change(anchor, "2026-01-01T09:00:05", "on", restored=True)
        self.send("state_changed", entity_id=anchor["entity_id"], old_state=anchor,
                  new_state=dict(member, attributes={"restored": True}, last_updated="2026-01-01T09:00:06Z"))
        self.assertEqual(self.events.summary()["signal"], cursor)
        self.assertNotIn("readings", self.request("/events", {"ref": view["layout_ref"]}))
        self.assertFalse(self.client.writes)

    def test_200_bound_motion_retires_restored_state_in_the_existing_live_stream(self):
        member = self.add_member("binary_sensor.motion", "e", "on", {"device_class": "motion"})
        unrelated = self.add_member("binary_sensor.other", "f", "on", {"device_class": "motion"}, labels=["other"])
        view = self.request("/snapshot")
        ref, cursor = view["layout_ref"], view["events"]["signal"]
        with patch.object(self.events.changed, "wait", side_effect=AssertionError):
            for i, flag in enumerate(("restored", "assumed_state"), 1):
                stamp = f"2026-01-01T09:0{i}:02Z"
                self.change(unrelated, stamp, "off", **{flag: True})
                before = self.events.summary()
                self.assertEqual(before["signal"], cursor)
                self.change(member, stamp, "off", **{flag: True, "friendly_name": "omit-me"})
                self.assertNotEqual(self.events.summary()["signal"], cursor)
                request = {"ref": ref, "after": cursor}
                result = self.request("/events", request)
                expected = [dict(entity_id=member["entity_id"], member_id="registry:"+"e"*32,
                                 device_id=None, state="unknown", attributes={}, last_updated=stamp)]
                self.assertEqual(result["readings"], expected)
                self.assertEqual(before["snapshot_revision"], result["events"]["snapshot_revision"])
                self.assertFalse(result["starts"] or result["running"])
                self.change(member, f"2026-01-01T09:0{i}:01Z", "on")
                self.change(member, stamp, "on")
                self.assertEqual(self.request("/events", request)["readings"], expected)
                cursor = result["events"]["signal"]
                self.change(member, f"2026-01-01T09:0{i}:03Z", "on")
                fresh = self.request("/events", {"ref": ref, "after": cursor})
                self.assertEqual([r["state"] for r in fresh["readings"]], ["on"])
                cursor = fresh["events"]["signal"]
        # A non-boolean flag or foreign event identity is not a trusted withdrawal.
        self.change(member, "2026-01-01T09:03:01Z", "on", restored=1)
        self.change(member, "2026-01-01T09:03:02Z", "on", assumed_state=None)
        self.send("state_changed", entity_id=member["entity_id"], old_state=member,
                  new_state=dict(unrelated, attributes={"restored": True}, last_updated="2026-01-01T09:03:03Z"))
        self.assertEqual(self.events.summary()["signal"], cursor)
        self.assertFalse(self.request("/events", {"ref": ref}).get("readings"))
        self.assertFalse(self.client.writes)

    def test_200_motion_unknown_snapshot_and_withdrawal_require_every_exact_zone_binding(self):
        motion = self.add_member("binary_sensor.motion", "b", "on", {"device_class": "motion", "restored": True}, device="dev1")
        self.client.home["labels"].append({"label_id": "Room"})
        self.add_member("binary_sensor.room", "d", "off", {"device_class": "occupancy"}, labels=["habitus_zone", "Room"])
        self.client.home["entities"][-2]["labels"].append("Room")
        view = self.request("/snapshot")
        layout = self.app.layouts[stock.USER]
        eid = motion["entity_id"]
        first, second = [k for k in layout.members if k[-1] == eid]
        def baseline():
            return gateway._reading_base(layout, self.client.home)[eid][2]
        self.assertEqual(baseline()["state"], "unknown")
        with patch.dict(layout.allowed, {first[:2]: layout.allowed[first[:2]]}, clear=True):
            self.assertIsNone(baseline())
        with patch.dict(layout.members, {second: (None, "binary_sensor", None)}):
            self.assertIsNone(baseline())
        self.change(motion, "2026-01-01T09:00:01Z", "on", device_class="motion")
        report, = self.request("/events", {"ref": view["layout_ref"]})["readings"]
        self.assertEqual((report["entity_id"], report["member_id"], report["state"]), (eid, "registry:"+"b"*32, "on"))
        self.assertFalse(self.client.writes)

    def test_184_script_state_is_local_ordered_and_never_a_rule_run(self):
        script = self.add_member("script.lounge", "b", "off", {"current": 0})
        other = self.add_member("script.elsewhere", "c", "off", {}, labels=["other"])
        view = self.request("/snapshot")
        ref = view["layout_ref"]
        self.change(other, "2026-01-01T09:00:01Z", "on", current=1)
        self.change(script, "2026-01-01T09:00:02Z", "on", current=2, variables="omit-me")
        first = self.request("/events", {"ref": ref})
        self.assertEqual(first.get("readings"), [dict(entity_id="script.lounge", member_id="registry:"+"b"*32,
                         device_id=None, state="on", attributes={}, last_updated="2026-01-01T09:00:02Z")])
        self.assertFalse(first["running"] or first["starts"])
        self.assertEqual(view["events"]["snapshot_revision"], first["events"]["snapshot_revision"])
        for i, (state, attrs, expected) in enumerate([
            ("off", {"current": 0}, "off"), ("on", {}, "on"),
            ("on", {"current": 0}, "unknown"), ("on", {"current": 1}, "on"),
            ("on", {"restored": True}, "unknown"), ("on", {"current": 1}, "on"),
            ("off", {"current": 1}, "unknown"), ("unavailable", {}, "unavailable")
        ], 3):
            self.change(script, f"2026-01-01T09:00:{i:02}Z", state, **attrs)
            self.change(script, "2026-01-01T09:00:01Z", "on", current=1)
            result = self.request("/events", {"ref": ref})
            self.assertEqual([r["state"] for r in result["readings"]], [expected])
            self.assertFalse(result["running"] or result["starts"])
        self.assertFalse(self.client.writes)

    def test_184_script_unknown_can_recover_after_a_restored_or_assumed_snapshot(self):
        restored = self.add_member("script.first", "b", "on", {"restored": True, "current": 1})
        assumed = self.add_member("script.second", "c", "off", {"assumed_state": True, "current": 0})
        light = self.add_member("light.hidden_value", "d", "on", {"restored": True})
        view = self.request("/snapshot")
        states = {row["entity_id"]: row for row in view["rows"]["states"]}
        self.assertTrue(states[light["entity_id"]]["attributes"]["restored"])
        for source in (restored, assumed):
            report = states[source["entity_id"]]
            self.assertEqual(report["state"], "unknown")
            self.assertFalse({"restored", "assumed_state", "current"}.intersection(report["attributes"]))
            self.assertEqual(report["last_updated"], source["last_updated"])
            self.change(source, "2026-01-01T09:00:01Z", "on", current=1)
        update = self.request("/events", {"ref": view["layout_ref"], "after": view["events"]["signal"]})
        self.assertEqual({row["entity_id"]: row["state"] for row in update["readings"]},
                         {"script.first": "on", "script.second": "on"})
        self.assertFalse(update["running"] or update["starts"] or self.client.writes)

    def test_184_script_snapshot_counts_are_checked_before_redaction(self):
        script = self.add_member("script.mood", "b", "on", {})
        for current, expected in [(1, "on"), (0, "unknown"), (True, "unknown"), ("1", "unknown")]:
            script["attributes"] = {"current": current}
            rows = self.request("/snapshot")["rows"]
            projected, = [s for s in rows["states"] if s["entity_id"] == script["entity_id"]]
            self.assertEqual(projected["state"], expected)
            self.assertNotIn("current", projected["attributes"])
        self.assertFalse(self.client.writes)

    def test_fan_reports_follow_the_labelled_member_only_without_motion_or_speed(self):
        fan = self.add_member("fan.room", "b", "off", {}, device="dev1")
        other = self.add_member("fan.away", "c", "off", {}, labels=["other"])
        snap = self.request("/snapshot")
        ref = snap["layout_ref"]
        cursor = snap["events"]["signal"]
        for step, (state, flags, expected) in enumerate([
            ("on", {}, "on"), ("on", {"assumed_state": True}, "unknown"),
            ("off", {}, "off"), ("off", {"restored": True}, "unknown"),
            ("unavailable", {}, "unavailable"), ("on", {}, "on")
        ], 1):
            stamp = f"2026-01-01T09:00:0{step}Z"
            self.change(other, stamp, "on")
            self.change(fan, stamp, state, percentage=37, oscillating=True, brightness=63, **flags)
            self.assertNotEqual(cursor, self.events.summary()["signal"])
            result = self.request("/events", {"ref": ref, "after": cursor})
            self.assertEqual(result["readings"], [dict(entity_id="fan.room",
                device_id="dev1", member_id="registry:"+"b"*32, state=expected,
                last_updated=stamp, attributes={})])
            cursor = result["events"]["signal"]
        self.change(fan, "2026-01-01T09:00:06Z", "off")
        self.change(fan, "2026-01-01T09:00:07Z", "invalid")
        self.assertEqual(cursor, self.events.summary()["signal"])
        self.assertFalse(self.client.writes)

    def test_174_activity_only_local_states_no_action_or_media_payload(self):
        members = [self.add_member(eid, rid, "off", {}) for eid, rid in [
            ("binary_sensor.entry", "b"), ("input_boolean.present", "c"),
            ("switch.music", "d"), ("media_player.desk", "e")]]
        other = self.add_member("switch.away", "f", "off", {}, labels=["other"])
        view = self.request("/snapshot")
        ref = view["layout_ref"]
        for row in [*members, other]:
            self.change(row, "2026-01-01T09:00:01Z",
                        "playing" if row is members[-1] else "on",
                        media_title="not for transmission", brightness=123)
        payload = self.request("/events", {"ref":ref})
        readings = payload.get("readings", [])
        self.assertEqual({r["entity_id"] for r in readings}, {m["entity_id"] for m in members})
        self.assertTrue(all(not r["attributes"] for r in readings))
        self.assertEqual(payload["running"], [])
        self.assertEqual(payload["starts"], [])
        signal = payload["events"]["signal"]
        self.change(members[-1], "2026-01-01T09:00:02Z", "playing", media_title="new title")
        self.assertNotEqual(self.events.summary()["signal"], signal)
        recent = self.request("/events", {"ref":ref,"after":signal})["readings"]
        self.assertEqual([(r["state"],r["attributes"]) for r in recent], [("playing",{})])
        self.assertFalse(self.client.writes)

    def test_174_stale_and_out_of_contract_are_not_active(self):
        row = self.add_member("binary_sensor.gate", "d", "off", {})
        ref = self.request("/snapshot")["layout_ref"]
        self.change(row, "2026-01-01T09:00:03Z", "unavailable")
        self.change(row, "2026-01-01T09:00:02Z", "on")
        self.assertEqual(self.request("/events", {"ref":ref})["readings"][0]["state"],"unavailable")
        self.change(row, "2026-01-01T09:00:04Z", "playing")
        self.assertFalse(self.request("/events", {"ref":ref}).get("readings"))
        self.assertFalse(self.client.writes)

    def test_scoped_light_wakes_without_rules_only_new_reports_and_no_extra_read(self):
        lamp = self.add_member("light.desk", "b", "off", {}, device="dev1")
        self.client.home["labels"].append({"label_id":"Room"})
        self.add_member("binary_sensor.room", "d", "off", {"device_class":"occupancy"},
                        labels=["habitus_zone", "Room"])
        self.client.home["entities"][-2]["labels"].append("Room")
        view = self.request("/snapshot")
        ref, cursor = view["layout_ref"], view["events"]["signal"]
        self.assertFalse(self.app.layouts[stock.USER].program_keys)
        self.client.commands.clear()
        stamp = "2026-01-01T09:00:00.000001Z"
        self.change(lamp, stamp, "on", brightness=1, friendly_name="omit-me", entity_id=["omit-me"])
        self.assertNotEqual(cursor, self.events.summary()["signal"])
        with patch.object(self.events.changed, "wait", side_effect=AssertionError):
            event = self.request("/events", {"ref":ref, "after":cursor})
        self.assertEqual(event["readings"], [dict(entity_id="light.desk", member_id="registry:"+"b"*32,
            device_id="dev1", state="on", last_updated=stamp, attributes={"brightness":1})])
        self.assertFalse(event["running"] or event["starts"])
        self.assertNotIn("readings", self.request("/events", {}))
        self.assertNotIn("omit-me", repr(vars(self.events)))
        with patch.object(self.events.changed, "wait_for", return_value=False):
            idle = self.request("/events", {"ref":ref, "after":event["events"]["signal"]})
        self.assertFalse(idle.get("readings"))
        self.assertEqual({cmd["type"] for cmd in self.client.commands}, {"config/auth/list"})
        self.assertEqual(self.client.writes, [])

    def test_latest_helper_only_with_matching_unit_limits_and_time(self):
        limits = dict(unit_of_measurement="min", min=0, max=60, step=.5)
        helper = self.add_member("input_number.delay", "c", "5", limits)
        outsider = self.add_member("light.other", "f", "off", {}, labels=["unrelated"])
        view = self.request("/snapshot")
        ref, cursor = view["layout_ref"], view["events"]["signal"]
        self.change(outsider, "2026-01-01T09:01:00Z", "on", brightness=55)
        self.change(helper, "2026-01-01T09:00:00Z", "9", **limits)
        self.change(helper, "2026-01-01T09:03:00", "12", **limits)
        self.assertEqual(cursor, self.events.summary()["signal"])
        self.change(helper, "2026-01-01T09:01:00Z", "4", **limits)
        stamp = "2026-01-01T09:02:00Z"
        self.change(helper, stamp, "0.0", friendly_name="omit-me", **limits)
        self.change(helper, "2026-01-01T10:01:59.999999+01:00", "19", **limits)
        result = self.request("/events", {"ref":ref})
        self.assertEqual(result["readings"], [dict(entity_id=helper["entity_id"], member_id="registry:"+"c"*32,
            device_id=None, state="0.0", last_updated=stamp, attributes=limits)])
        self.assertNotIn("light.other", repr(vars(self.events)))
        for minute, attrs in enumerate([dict(limits, min=False), dict(limits, unit_of_measurement="s"),
                dict(limits, step=1), dict(limits, restored=True), dict(limits, assumed_state=True)],3):
            self.change(helper, f"2026-01-01T09:{minute:02}:00Z", "15", **attrs)
            self.assertFalse(self.request("/events", {"ref":ref}).get("readings"))
        self.change(helper, "2026-01-01T09:08:00Z", "unavailable")
        latest, = self.request("/events", {"ref":ref})["readings"]
        self.assertEqual((latest["state"], latest["attributes"]), ("unavailable", {}))

    def test_snapshot_baselines_and_same_entity_different_identity(self):
        lamp = self.add_member("light.desk", "b", "off", {})
        def fresh(win):
            return self.request("/snapshot", extra={"X-PilotSuite-Window":win*32})["layout_ref"]
        def readings(ref):
            return self.request("/events", {"ref":ref}).get("readings", [])
        first = fresh("a")
        stamp = "2026-01-01T09:02:00Z"
        self.change(lamp, stamp, "on", brightness=0)
        lamp.update(last_updated=stamp, state="on", attributes={"brightness":0})
        second = fresh("b")
        self.assertFalse(readings(second))
        self.assertEqual(readings(first)[0]["attributes"], {"brightness":0})
        self.client.home["entities"][-1]["id"] = "e"*32
        third = fresh("c")
        self.change(lamp, "2026-01-01T09:03:00Z", "off", brightness=200)
        self.assertFalse(readings(first) or readings(second))
        row, = readings(third)
        self.assertEqual((row["member_id"],row["attributes"]), ("registry:"+"e"*32, {}))
        self.send("entity_registry_updated", action="update", entity_id=lamp["entity_id"])
        self.assertEqual(self.request("/events", {"ref":third}), {"status":"selection_expired"})
        self.assertNotIn("light.desk", repr(vars(self.events)))

    def test_185_uncertain_light_withdraws_brightness_and_recovers_in_place(self):
        lamp = self.add_member("light.desk", "b", "on", {"brightness": 255}, device="dev1")
        view = self.request("/snapshot")
        ref, before = view["layout_ref"], view["events"]
        for i, flag in enumerate(("restored", "assumed_state"), 1):
            with self.subTest(flag=flag):
                stamp = f"2026-01-01T09:0{i}:01Z"
                self.change(lamp, stamp, "on" if i == 1 else "off", **{flag: True, "brightness": 170})
                self.assertNotEqual(self.events.summary()["signal"], before["signal"])
                request = {"ref": ref, "after": before["signal"]}
                response = self.request("/events", request)
                self.assertEqual(response["events"]["snapshot_revision"], before["snapshot_revision"])
                expected = [dict(entity_id="light.desk", member_id="registry:"+"b"*32, device_id="dev1",
                                 last_updated=stamp, state="unknown", attributes={})]
                self.assertEqual(response["readings"], expected)
                self.change(lamp, stamp, "on", brightness=255)
                self.change(lamp, f"2026-01-01T09:0{i}:00Z", "on", brightness=255)
                self.assertEqual(self.request("/events", request)["readings"], expected)
                self.change(lamp, f"2026-01-01T09:0{i}:02Z", "on", brightness=42, restored=False)
                recovery = self.request("/events", {"ref": ref, "after": response["events"]["signal"]})
                row, = recovery["readings"]
                self.assertEqual((row["state"], row["attributes"]), ("on", {"brightness": 42}))
                before = recovery["events"]
        self.assertFalse(self.client.writes)

    def test_185_light_withdrawal_requires_the_same_binding_at_every_zone_anchor(self):
        lamp = self.add_member("light.desk", "b", "on", {"restored": True}, device="dev1")
        self.client.home["labels"].append({"label_id": "Room"})
        self.add_member("binary_sensor.room", "d", "off", {"device_class": "occupancy"},
                        labels=["habitus_zone", "Room"])
        self.client.home["entities"][-2]["labels"].append("Room")
        self.request("/snapshot")
        layout = self.app.layouts[stock.USER]
        eid = lamp["entity_id"]
        first, second = [k for k in layout.members if k[-1] == eid]
        def baseline():
            return gateway._reading_base(layout, self.client.home)[eid][2]
        self.assertEqual(baseline()["state"], "unknown")
        with patch.dict(layout.allowed, {first[:2]: layout.allowed[first[:2]]}, clear=True):
            self.assertIsNone(baseline())
        with patch.dict(layout.members, {second: (None, "light", None)}):
            self.assertIsNone(baseline())
        self.assertFalse(self.client.writes)

    def test_ambiguous_live_reports_cannot_replay_an_old_value(self):
        lamp = self.add_member("light.desk", "b", "off", {})
        self.add_member("light.no_clock", "f", "on", {})["last_updated"] = None
        ref = self.request("/snapshot")["layout_ref"]
        self.change(lamp, "2026-01-01T09:01:00Z", "on", brightness=3)
        self.change(lamp, "2026-01-01T09:03:00Z", "on", restored=1)
        self.change(lamp, "2026-01-01T09:03:01Z", "off", assumed_state="true")
        self.change(lamp, "2026-01-01T09:03:02", "off", restored=True)
        self.change(lamp, "2026-01-01T09:02:00Z", "on", brightness=5)
        self.change(self.client.home["states"][-1], "2026-01-01T09:03:00Z", "off")
        self.send("state_changed", entity_id="light.desk", old_state=lamp,
                  new_state=dict(lamp, entity_id="light.other", last_updated="2026-01-01T09:04:00Z",
                                 attributes={"assumed_state": True}))
        self.assertFalse(self.request("/events", {"ref":ref}).get("readings"))
        self.change(lamp, "2026-01-01T09:05:00Z", "unknown", brightness=200)
        row, = self.request("/events", {"ref":ref})["readings"]
        self.assertEqual((row["state"],row["attributes"]), ("unknown", {}))
        self.events.lost()
        self.assertEqual(self.request("/events", {"ref":ref}), {"status":"selection_expired"})

    def test_scoped_updates_keep_their_own_cursor_and_skip_unchanged_values(self):
        desk = self.add_member("light.desk", "b", "off", {})
        other = self.add_member("light.other", "c", "off", {})
        a, b = [self.request("/snapshot", extra={"X-PilotSuite-Window":win*32}) for win in "ab"]

        def after(view, cursor):
            with patch.object(self.events.changed, "wait", side_effect=AssertionError):
                return self.request("/events", {"ref":view["layout_ref"], "after":cursor})

        cursor = a["events"]["signal"]
        self.change(desk, "2026-01-01T09:00:01Z", "off", friendly_name="omit-me")
        self.assertEqual(self.events.summary()["signal"], cursor)
        self.change(desk, "2026-01-01T09:00:02Z", "on", brightness=60)
        first = after(a, cursor)
        self.assertEqual(after(a, cursor)["readings"], first["readings"])
        self.change(other, "2026-01-01T09:00:03Z", "on", brightness=2)
        second = after(a, first["events"]["signal"])
        self.assertEqual([r["entity_id"] for r in second["readings"]], ["light.other"])
        self.assertEqual({r["entity_id"] for r in after(b, cursor)["readings"]}, {"light.desk", "light.other"})
        self.change(desk, "2026-01-01T09:00:04Z", "on", brightness=61)
        self.assertEqual(after(a, second["events"]["signal"])["readings"][0]["attributes"], {"brightness":61})
        self.assertEqual(len(self.events._readings), 2)

    def test_unchanged_entity_id_cannot_cross_changed_zone_binding(self):
        lamp = self.add_member("light.desk", "b", "off", {})
        self.client.home["labels"].append({"label_id":"Room"})
        self.add_member("binary_sensor.room", "d", "off", {"device_class":"occupancy"},
                        labels=["habitus_zone", "Room"])
        old = self.request("/snapshot", extra={"X-PilotSuite-Window":"a"*32})
        self.client.home["entities"][-2]["labels"] = ["Room"]
        new = self.request("/snapshot", extra={"X-PilotSuite-Window":"b"*32})
        self.change(lamp, "2026-01-01T09:00:01Z", "on", brightness=4)
        self.assertFalse(self.request("/events", {"ref":old["layout_ref"]}).get("readings"))
        self.assertEqual(self.request("/events", {"ref":new["layout_ref"]})["readings"][0]["attributes"], {"brightness":4})

    def test_invalid_brightness_and_underflow_are_not_numeric_observations(self):
        lamp = self.add_member("light.desk", "b", "off", {})
        limits = dict(unit_of_measurement="min", min=0, max=60, step=1)
        helper = self.add_member("input_number.delay", "c", "5", limits)
        view = self.request("/snapshot")
        cursor = view["events"]["signal"]
        self.change(lamp, "2026-01-01T09:00:01Z", "on", brightness=True)
        self.change(lamp, "2026-01-01T09:00:02Z", "on", brightness=300)
        self.change(helper, "2026-01-01T09:00:01Z", "1e-900", **limits)
        self.assertEqual(self.events.summary()["signal"], cursor)
        self.assertFalse(self.request("/events", {"ref":view["layout_ref"]}).get("readings"))
        self.change(lamp, "2026-01-01T09:00:03Z", "on")
        self.assertEqual(self.request("/events", {"ref":view["layout_ref"]})["readings"][0]["attributes"], {})

    def test_newer_snapshot_same_value_keeps_pending_event_for_first_window(self):
        lamp = self.add_member("light.desk", "b", "off", {})
        a = self.request("/snapshot", extra={"X-PilotSuite-Window":"a"*32})
        stamp = "2026-01-01T09:00:02Z"
        self.change(lamp, stamp, "on", brightness=60)
        lamp.update(last_updated="2026-01-01T09:00:03Z", state="on", attributes={"brightness":60})
        b = self.request("/snapshot", extra={"X-PilotSuite-Window":"b"*32})
        self.assertFalse(self.request("/events", {"ref":b["layout_ref"]}).get("readings"))
        out = self.request("/events", {"ref":a["layout_ref"], "after":a["events"]["signal"]})
        self.assertEqual([r["last_updated"] for r in out.get("readings", [])], [stamp])
        self.assertEqual(len(self.events._readings), 1)

    def test_second_snapshot_ahead_of_event_never_emits_an_obsolete_or_synthetic_value(self):
        lamp = self.add_member("light.desk", "b", "off", {})
        a = self.request("/snapshot", extra={"X-PilotSuite-Window":"a"*32})
        self.change(lamp, "2026-01-01T09:00:01Z", "on", brightness=60)
        stamp = "2026-01-01T09:00:03Z"
        lamp.update(last_updated=stamp, state="on", attributes={"brightness":70})
        b = self.request("/snapshot", extra={"X-PilotSuite-Window":"b"*32})
        self.change(lamp, "2026-01-01T09:00:02Z", "on", brightness=62)
        self.assertFalse(self.request("/events", {"ref":a["layout_ref"]}).get("readings"))
        cursor = self.events.summary()["signal"]
        self.change(lamp, stamp, "on", brightness=70)
        self.assertNotEqual(cursor, self.events.summary()["signal"])
        out = self.request("/events", {"ref":a["layout_ref"], "after":cursor})
        self.assertEqual([r["attributes"] for r in out.get("readings", [])], [{"brightness":70}])
        self.assertFalse(self.request("/events", {"ref":b["layout_ref"]}).get("readings"))

    def test_shared_player_source_changes_without_title_state_or_group_change(self):
        eid = "media_player.desk"
        self.client.home["labels"].append({"label_id":"Room"})
        self.add_member("binary_sensor.room", "d", "off", {"device_class":"occupancy"},
                        labels=["habitus_zone", "Room"])
        attrs = dict(media_title="Test", group_members=[eid], supported_features=1)
        player = self.add_member(eid, "b", "playing", dict(attrs, source="SoundCloud"),
                                 labels=["Room", "Flur"])
        self.client.home["entities"][-1]["platform"] = "sonos"
        view = self.request("/snapshot")
        initial, = [r for r in view["rows"]["states"] if r["entity_id"] == eid]
        info = dict(title="Test", previous=False, next=False, members=["registry:"+"b"*32])
        self.assertEqual(initial["media_info"], dict(info, source="SoundCloud"))
        self.client.commands.clear()
        cursor = view["events"]["signal"]
        for n, extra in enumerate([{"source":"TV"}, {}, {"source":"Line-In (Küche)"},
                                   {"source":"x-rincon:omit-me"}, {"source":"omit-me", "restored":True}], 1):
            self.change(player, f"2026-01-01T09:00:0{n}Z", "playing", **attrs, **extra)
            event = self.request("/events", {"ref":view["layout_ref"], "after":cursor})
            cursor = event["events"]["signal"]
            row, = event["readings"]
            self.assertEqual(row["attributes"], {})
            self.assertNotIn("omit-me", str(event))
            if n == 5:
                self.assertNotIn("media_info", row)
                self.assertEqual(row["state"], "unknown")
            else:
                self.assertEqual(row["media_info"], dict(info, **extra) if n in (1,3) else info)
        self.assertEqual({c["type"] for c in self.client.commands}, {"config/auth/list"})
        self.assertFalse(self.client.writes)

    def test_same_track_at_snapshot_boundary_must_match_the_new_source(self):
        attrs = dict(media_title="Test", supported_features=1)
        player = self.add_member("media_player.desk", "b", "playing", dict(attrs, source="Radio"))
        a = self.request("/snapshot", extra={"X-PilotSuite-Window":"a"*32})
        stamp = "2026-01-01T09:00:03Z"
        player.update(last_updated=stamp, attributes=dict(attrs, source="TV"))
        b = self.request("/snapshot", extra={"X-PilotSuite-Window":"b"*32})
        self.change(player, stamp, "playing", **attrs, source="Radio")
        self.assertFalse(self.request("/events", {"ref":a["layout_ref"]}).get("readings"))
        self.change(player, stamp, "playing", **attrs, source="TV")
        row, = self.request("/events", {"ref":a["layout_ref"]})["readings"]
        self.assertEqual(row["media_info"]["source"], "TV")
        self.assertFalse(self.request("/events", {"ref":b["layout_ref"]}).get("readings"))
        self.assertFalse(self.client.writes)

    def test_display_metadata_for_verified_players_only(self):
        a, b = "media_player.left", "media_player.right"
        attrs = dict(media_title="Titel", media_artist="Künstler", supported_features=16,
                     group_members=[a,b], media_content_id="https://omit-me", token="omit-me")
        left = self.add_member(a, "b", "playing", attrs)
        self.add_member(b, "c", "paused", dict(attrs, supported_features=32))
        for row in self.client.home["entities"][-2:]:
            row["platform"] = "sonos"
        view = self.request("/snapshot")
        ready = {r["entity_id"]:r for r in view["rows"]["states"]}
        group = ["registry:"+k*32 for k in "bc"]
        self.assertEqual(ready[a]["media_info"], dict(title="Titel", artist="Künstler",
                         previous=True, next=False, members=group))
        self.assertEqual(ready[b]["media_info"], dict(title="Titel", artist="Künstler",
                         previous=False, next=True, members=group))
        self.assertNotIn("omit-me", str(view))
        self.client.commands.clear()
        cursor = view["events"]["signal"]
        for n, (value, update) in enumerate([
                ("playing", dict(attrs, media_title="Neu", supported_features=52, volume_level=0)),
                ("playing", dict(media_artist="Zwei", volume_level=0.8, group_members=[a,"media_player.elsewhere"])),
                ("unavailable", attrs), ("playing", dict(attrs, restored=True))], 1):
            self.change(left, f"2026-01-01T09:00:0{n}Z", value, **update)
            event = self.request("/events", {"ref":view["layout_ref"],"after":cursor})
            cursor = event["events"]["signal"]
            row, = event["readings"]
            self.assertEqual(row["attributes"], {})
            self.assertNotIn("omit-me", str(event))
            self.assertNotIn("elsewhere", str(event))
            if n == 1:
                self.assertEqual(row["media_info"], dict(title="Neu", artist="Künstler",
                                 previous=True, next=True, members=group, volume_level=0))
            elif n == 2:
                self.assertEqual(row["media_info"], {"artist":"Zwei","members":None})
            else:
                self.assertNotIn("media_info", row)
                self.assertEqual(row["state"], "unavailable" if n == 3 else "unknown")
        self.assertEqual({c["type"] for c in self.client.commands}, {"config/auth/list"})
        self.assertFalse(self.client.writes)

    def test_unadmitted_or_invalid_group_and_metadata_do_not_enter_a_card(self):
        a, b = "media_player.left", "media_player.other"
        self.add_member(b, "c", "playing", {}, labels=["unrelated"])
        left = self.add_member(a, "b", "playing", {})
        self.client.home["entities"][-1]["platform"] = "sonos"
        for members in ([a,b], [a,a], [b], [a,7], [], ["light.wrong"], "not-a-list"):
            left["attributes"] = dict(group_members=members, media_artist="omit-me\n",
                                      media_title="https://omit-me", supported_features=True)
            view = self.request("/snapshot")
            card = next(r for r in view["rows"]["states"] if r["entity_id"]==a)
            self.assertEqual(card["media_info"], {"members":None})
            self.assertNotIn("omit-me", str(card))
            self.assertNotIn(b, str(card))
        self.assertFalse(self.client.writes)

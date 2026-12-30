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

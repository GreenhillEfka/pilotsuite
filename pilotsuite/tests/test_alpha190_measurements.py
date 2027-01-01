"""Synthetic InstalledApp snapshots and bounded measurement deltas, without HA or sockets."""
import unittest

from tests import test_alpha149_events as fixtures


LUX = dict(device_class="illuminance", unit_of_measurement="lx")


class Measurements(unittest.TestCase):
    def setUp(self):
        c = self.case = fixtures.EventRevision()
        c.setUp()
        self.addCleanup(c.doCleanups)

    def tearDown(self):
        self.assertFalse(self.case.client.writes)

    def test_qualified_quantities_mixed_with_lights_and_a_repeat_at_a_new_time(self):
        c = self.case
        a = c.add_member("sensor.room", "b", "9", dict(device_class="temperature", unit_of_measurement="°C"))
        b = c.add_member("sensor.out", "c", "unknown", dict(device_class="temperature", unit_of_measurement="°F"))
        h = c.add_member("sensor.air", "d", "0", dict(device_class="humidity", unit_of_measurement="%"))
        l = c.add_member("sensor.sun", "e", "0", dict(LUX, friendly_name="Local"), device="dev1")
        lamp = c.add_member("light.wall", "f", "off", {})
        outside = c.add_member("sensor.away", "7", "10", LUX, labels=["other"])
        snap = c.request("/snapshot")
        ref, before = snap["layout_ref"], snap["events"]
        c.client.commands.clear()
        stamp = "2026-01-01T09:00:00.000001Z"
        for row, value in ((a, "-1.5"), (b, "32"), (h, "100"), (l, "0"), (outside, "11")):
            c.change(row, stamp, value, **row["attributes"], extra="omit-me")
        c.change(lamp, stamp, "on", brightness=0)
        result = c.request("/events", {"ref": ref, "after": before["signal"]})
        self.assertEqual(result["events"]["snapshot_revision"], before["snapshot_revision"])
        self.assertNotEqual(result["events"]["revision"], before["revision"])
        states = {s["entity_id"]: s for s in result["readings"]}
        self.assertEqual({k: v["state"] for k, v in states.items()}, {
            "sensor.room": "-1.5", "sensor.out": "32", "sensor.air": "100", "sensor.sun": "0", "light.wall": "on"})
        self.assertEqual(states["sensor.sun"], dict(entity_id="sensor.sun", device_id="dev1", state="0",
                         member_id="registry:"+"e"*32, last_updated=stamp, attributes=LUX))
        self.assertEqual(states["sensor.air"]["attributes"], h["attributes"])
        self.assertEqual(states["light.wall"]["attributes"], {"brightness": 0})
        self.assertFalse(result["running"] or result["starts"])
        self.assertEqual({cmd["type"] for cmd in c.client.commands}, {"config/auth/list"})

    def test_unavailable_unknown_zero_and_timestamp_only_updates(self):
        c = self.case
        row = c.add_member("sensor.sun", "b", "unavailable", LUX)
        snap = c.request("/snapshot")
        ref, before = snap["layout_ref"], snap["events"]
        for index, value in enumerate(("unknown", "0", "0", "unavailable", "1"), 1):
            stamp = f"2026-01-01T09:00:0{index}Z"
            c.change(row, stamp, value, **LUX)
            self.assertNotEqual(c.events.summary()["signal"], before["signal"])
            result = c.request("/events", {"ref": ref, "after": before["signal"]})
            self.assertEqual(result["events"]["snapshot_revision"], before["snapshot_revision"])
            update, = result["readings"]
            self.assertEqual((update["state"], update["last_updated"], update["attributes"]), (value, stamp, LUX))
            before = result["events"]

    def test_changed_or_unqualified_metadata_and_invalid_values_require_snapshot(self):
        c = self.case
        row = c.add_member("sensor.sun", "b", "0", LUX)
        ref = c.request("/snapshot")["layout_ref"]
        c.change(row, "2026-01-01T09:00:01Z", "1", **LUX)
        self.assertTrue(c.request("/events", {"ref": ref})["readings"])
        for i, (value, attrs) in enumerate((
                ("1", dict(LUX, friendly_name="New")), ("2", dict(LUX, unit_of_measurement="W")),
                ("2", dict(LUX, device_class="temperature")), ("2", dict(LUX, restored=True)),
                ("2", dict(LUX, assumed_state=True)), ("2", dict(LUX, entity_id=["sensor.x"])),
                ("on", LUX), ("unknown", {}), ("-1", LUX), ("1e999", LUX), ("1e-999", LUX)
        ), 2):
            with self.subTest(attrs=attrs, value=value):
                before = c.events.summary()
                c.change(row, f"2026-01-01T09:00:{i:02}Z", value, **attrs)
                answer = c.request("/events", {"ref": ref})
                self.assertNotIn("readings", answer)
                self.assertNotEqual(answer["events"]["snapshot_revision"], before["snapshot_revision"])

    def test_scope_and_snapshot_metadata_and_physical_bounds(self):
        c = self.case
        cases = [
            ("humidity", "%", "100.01", {}), ("temperature", "°F", "-460", {}),
            ("temperature", "°C", "-274", {}), ("temperature", "K", "273", {}),
            ("illuminance", "lx", "1", dict(platform="group")),
            ("illuminance", "lx", "1", dict(platform="min_max")),
            ("illuminance", "lx", "1", dict(device_id="missing")),
            ("illuminance", "lx", "1", dict(device_class="humidity")),
            ("illuminance", "lx", "1", dict(original_device_class="temperature")),
        ]
        updates = []
        for i, (cls, unit, change, override) in enumerate(cases):
            row = c.add_member("sensor.check"+str(i), "bcdef4567"[i], "0",
                               dict(device_class=cls, unit_of_measurement=unit))
            c.client.home["entities"][-1].update(override)
            updates.append((row, change))
        ref = c.request("/snapshot")["layout_ref"]
        for row, change in updates:
            c.change(row, "2026-01-01T09:00:01Z", change, **row["attributes"])
        self.assertNotIn("readings", c.request("/events", {"ref": ref}))

    def test_clock_bound_reconnection_and_changed_member_identity(self):
        c = self.case
        row = c.add_member("sensor.sun", "b", "0", LUX)
        row["last_reported"] = "2026-01-01T09:00:02Z"
        ref = c.request("/snapshot")["layout_ref"]
        row.pop("last_reported")
        c.change(row, "2026-01-01T09:00:01Z", "2", **LUX)
        c.change(row, "2026-01-01T09:00:02Z", "3", **LUX)
        self.assertNotIn("readings", c.request("/events", {"ref": ref}))
        c.change(row, "2026-01-01T09:00:03Z", "4", **LUX)
        self.assertEqual(c.request("/events", {"ref": ref})["readings"][0]["state"], "4")
        row["last_reported"] = "2026-01-01T09:00:05Z"
        c.change(row, "2026-01-01T09:00:04Z", "5", **LUX)
        self.assertNotIn("readings", c.request("/events", {"ref": ref}))
        c.events.lost()
        c.subscribe()
        c.client.home["entities"][-1]["id"] = "d"*32
        fresh = c.request("/snapshot")
        row.pop("last_reported")
        c.change(row, "2026-01-01T09:00:06Z", "6", **LUX)
        self.assertEqual(c.request("/events", {"ref": ref}), {"status": "selection_expired"})
        update, = c.request("/events", {"ref": fresh["layout_ref"]})["readings"]
        self.assertEqual((update["member_id"], update["state"]), ("registry:"+"d"*32, "6"))

    def test_shared_source_transition_affecting_group_coverage_needs_snapshot(self):
        c = self.case
        c.client.home["labels"].append({"label_id": "Room"})
        c.add_member("binary_sensor.room", "b", "off", {"device_class": "occupancy"},
                     labels=["habitus_zone", "Room"])
        source = c.add_member("sensor.sun", "c", "0", LUX, labels=["Room", "Flur"])
        c.add_member("sensor.aux", "d", "0", LUX, labels=["Room"])
        c.add_member("sensor.combined", "e", "0", dict(LUX, entity_id=["sensor.sun", "sensor.aux"]),
                     labels=["Room"])
        for item in c.client.home["entities"][-3:]:
            item["unique_id"] = item["entity_id"]
        c.client.home["entities"][-1]["platform"] = "group"
        snap = c.request("/snapshot")
        group, = snap["rows"]["sensor_groups"]
        self.assertEqual((group["total"], group["reported"]), (2, 2))
        ref = snap["layout_ref"]
        c.change(source, "2026-01-01T09:00:01Z", "5", **LUX)
        first = c.request("/events", {"ref": ref})
        self.assertEqual([s["state"] for s in first["readings"]], ["5"])
        c.change(source, "2026-01-01T09:00:02Z", "unavailable", **LUX)
        second = c.request("/events", {"ref": ref})
        self.assertNotIn("readings", second)
        self.assertNotEqual(first["events"]["snapshot_revision"], second["events"]["snapshot_revision"])

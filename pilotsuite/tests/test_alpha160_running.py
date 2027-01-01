"""Fictional HA reports only. A positive run count and a start are separate facts."""
import json
from datetime import datetime, timezone
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

import ha_gateway as gateway
from tests.new_domain import test_app_access as stock


RULE = "automation.entry"
UID = "job-entry"


def report(current, state="on", **attrs):
    return dict(entity_id=RULE, state=state,
                attributes={"id": UID, "current": current, "last_triggered": "omit-me", **attrs})


class Running(TestCase):
    request = stock.AppAccess.request

    def setUp(self):
        self.client = stock.Client()
        self.enterContext(patch.object(gateway, "connect", return_value=self.client))
        self.enterContext(patch("brain_layout.read_choices", return_value={}))
        self.enterContext(patch("brain_layout.Layout._write"))
        self.app = gateway.InstalledApp({}, Path("synthetic"), "synthetic")
        self.events = self.app.events
        self.client.home["entities"].append(dict(entity_id=RULE, id="b"*32, platform="automation",
                                                labels=["Flur"], disabled_by=None, hidden_by=None))
        self.client.home["states"].append(report(2, "off"))
        self.client.rules[RULE] = {"id": UID, "triggers": [{"trigger":"state","entity_id":"sensor.temp"}],
                                    "actions": [{"action":"scene.turn_on","target":{"entity_id":"scene.evening"}}]}
        with gateway.channel("synthetic") as link:
            self.events.subscribe(link)

    def send(self, kind, **data):
        self.events.accept(dict(type="event", id=self.events.subscription,
                                event=dict(event_type=kind, data=data,
                                           time_fired=datetime.now(timezone.utc).isoformat())))

    def change(self, row, eid=RULE):
        self.send("state_changed", entity_id=eid, old_state={}, new_state=row)

    def poll(self, view):
        return self.request("/events", {"ref": view["layout_ref"]})

    def expected(self, view, current):
        return [dict(entity_id=RULE, revision=view["rows"]["programs"][RULE]["revision"], current=current)]

    def test_activity_refresh_is_separate_from_changes_not_in_the_stream(self):
        view = self.request("/snapshot")
        initial = view["events"]
        for before, after in [(2, 1), (1, 0)]:
            old, new = report(before, "off"), report(after, "off", last_triggered="later")
            self.send("state_changed", entity_id=RULE, old_state=old, new_state=new)
            reply = self.poll(view)
            event = reply["events"]
            self.assertNotEqual(initial["revision"], event["revision"])
            self.assertNotEqual(initial["signal"], event["signal"])
            self.assertEqual(initial["snapshot_revision"], event["snapshot_revision"])
            self.assertEqual(reply["running"], self.expected(view, after) if after else [])
            initial = event
        for eid, old, new in [
            ("sensor.temp", {}, {"state": "20"}),
            (RULE, report(0, "off"), report(1, "on")),
            (RULE, report(1), report(2, friendly_name="New name")),
            (RULE, report(2), report(1, id="other")),
            (RULE, report(2), report(True)),
            (RULE, {}, report(0)),
        ]:
            self.send("state_changed", entity_id=eid, old_state=old, new_state=new)
            event = self.poll(view)["events"]
            self.assertNotEqual(initial["snapshot_revision"], event["snapshot_revision"])
            initial = event
        self.assertEqual([], self.client.writes)

    def test_existing_run_before_binding_no_start_or_extra_reads(self):
        view = self.request("/snapshot")
        self.assertEqual(self.expected(view, 2), view["running"])
        self.assertEqual([], view["starts"])
        self.assertNotIn("current", str(view["rows"]))
        self.assertNotIn(UID, json.dumps(view))
        self.assertEqual(2, sum(c["type"] == "get_states" for c in self.client.commands))
        self.client.commands.clear()
        self.assertEqual(view["running"], self.poll(view)["running"])
        self.assertNotIn("running", self.request("/events", {}))
        self.assertEqual({"config/auth/list"}, {c["type"] for c in self.client.commands})
        self.assertEqual([], self.client.writes)

    def test_184_quiet_long_polls_repeat_count_without_replaying_or_retaining_a_start(self):
        view = self.request("/snapshot")
        cursor = view["events"]["signal"]
        with patch.object(self.events.changed, "wait_for", return_value=False) as wait:
            for _ in range(3):
                result = self.request("/events", {"ref": view["layout_ref"], "after": cursor})
                self.assertEqual(wait.call_args.kwargs["timeout"], 15)
                self.assertEqual(result["events"]["signal"], cursor)
                self.assertEqual(result["running"], self.expected(view, 2))
                self.assertFalse(result["starts"])
            self.assertEqual(wait.call_count, 3)
        self.change(report(0))
        self.assertFalse(self.poll(view)["running"])
        self.assertFalse(self.client.writes)

    def test_count_changes_wake_once_and_zero_keeps_independent_start(self):
        view = self.request("/snapshot")
        self.send("automation_triggered", entity_id=RULE, item_id=UID, run_id="run-a")
        cursor = self.events.summary()["signal"]
        self.change(report(2))
        self.assertEqual(cursor, self.events.summary()["signal"])
        for n in (3, 1, 0):
            self.change(report(n))
            with patch.object(self.events.changed, "wait", side_effect=AssertionError):
                reply = self.request("/events", {"ref": view["layout_ref"], "after": cursor})
            self.assertNotEqual(cursor, reply["events"]["signal"])
            cursor = reply["events"]["signal"]
            self.assertEqual(self.expected(view, n) if n else [], reply["running"])
            self.assertEqual(RULE, reply["starts"][0]["entity_id"])
        self.assertEqual([], self.client.writes)

    def test_missing_bad_and_uncertain_are_never_positive(self):
        missing = report(1)
        del missing["attributes"]["current"]
        for row in [missing, report(1, "unknown"), report(1, "unavailable"),
                    report(1, restored=True), report(1, assumed_state=True),
                    report(1, restored=None), report(1, assumed_state=0),
                    *(report(n) for n in (0, -1, True, 1.0, "2", None, 2**53))]:
            with self.subTest(row=row):
                self.client.home["states"][-1] = row
                view = self.request("/snapshot")
                self.assertEqual([], view["running"])
                self.change(report(1))
                self.assertEqual(self.expected(view, 1), self.poll(view)["running"])
                self.change(row)
                self.assertEqual([], self.poll(view)["running"])

    def test_only_exact_bound_identity_and_revision(self):
        view = self.request("/snapshot")
        self.change(report(3), "automation.foreign")
        self.assertEqual(self.expected(view, 2), self.poll(view)["running"])
        for row in (report(7, id="other"), dict(report(8), entity_id="automation.foreign")):
            self.change(row)
            self.assertEqual([], self.poll(view)["running"])
        self.client.rules[RULE]["alias"] = "New"
        other = self.app.snapshot(stock.USER, scope=stock.PREFIX, windows=("c"*32,))
        self.assertEqual(self.expected(other, 2), other["running"])
        self.assertEqual([], self.poll(view)["running"])
        self.assertNotIn("automation.foreign", str(vars(self.events)))

    def test_inflight_read_preserves_new_report_or_end(self):
        self.request("/snapshot")
        read = self.app._snapshot_rows
        for n in (3, 0, 0):
            def during(user):
                rows = read(user)
                self.change(report(n))
                return rows
            with patch.object(self.app, "_snapshot_rows", side_effect=during):
                view = self.request("/snapshot")
            self.assertEqual(self.expected(view, n) if n else [], view["running"])
            self.assertEqual(view["running"], self.poll(view)["running"])

    def test_no_stale_first_binding_or_gap_replay(self):
        read = self.app._snapshot_rows
        def during(user):
            rows = read(user)
            self.change(report(0))
            return rows
        with patch.object(self.app, "_snapshot_rows", side_effect=during):
            self.assertEqual([], self.request("/snapshot")["running"])
        view = self.request("/snapshot")
        self.assertEqual(self.expected(view, 2), view["running"])
        self.send("automation_reloaded")
        self.assertEqual("selection_expired", self.poll(view)["status"])
        self.assertEqual([], self.events.running({RULE: (UID, view["running"][0]["revision"])}))
        self.events.lost()
        self.assertEqual([], self.request("/snapshot")["running"])

    def test_only_the_sampled_rule_observes_overlapping_updates(self):
        read = self.app._snapshot_rows
        for eid, value, expected in (("automation.foreign", 9, 2), (RULE, 4, 4)):
            self.send("automation_reloaded")
            def during(user):
                rows = read(user)
                self.change(dict(report(value), entity_id=eid), eid)
                return rows
            with self.subTest(eid=eid), patch.object(self.app, "_snapshot_rows", side_effect=during):
                view = self.request("/snapshot")
                self.assertEqual(self.expected(view, expected), view["running"])
                self.assertNotIn("automation.foreign", str(vars(self.events)))

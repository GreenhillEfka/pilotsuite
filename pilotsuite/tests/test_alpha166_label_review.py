"""One explicit longer label review on the existing synthetic snapshot reader."""
from datetime import datetime, timezone
from functools import partial
from pathlib import Path
import unittest
from unittest.mock import patch

import ha_gateway as gateway
from tests.new_domain import test_app_access as stock
from tests.test_alpha157_automation_hints import MARKER, RULE
from tests.test_alpha159_helper_hints import Workshop
from tests.test_alpha163_tag_coverage import Wire
from tests.test_alpha164_label_limits import BusyInventory


HEADER = "X-PilotSuite-Label-Review"


class ReviewRequest(unittest.TestCase):
    request = stock.AppAccess.request

    def setUp(self):
        workshop = Workshop()
        self.source_calls = workshop.calls
        self.client = stock.Client()
        self.client.home = workshop.rows
        self.client.rules[RULE] = workshop.cfg
        self.enterContext(patch.object(gateway, "connect", return_value=self.client))
        self.enterContext(patch.object(gateway, "blueprint_source",
                                       side_effect=lambda _, uid, timeout: workshop.source(uid, timeout)))
        self.enterContext(patch("brain_layout.read_choices", return_value={}))
        self.enterContext(patch("brain_layout.Layout._write"))
        self.app = gateway.InstalledApp({}, Path("synthetic"), "synthetic")

    def test_explicit_header_reaches_the_existing_reader_once_then_resets(self):
        window = {"X-PilotSuite-Window": "b"*32}
        # Compare the same observation instant, including the complete
        # house context and optional Health snapshot. Independent real
        # snapshots have different read_at/as_of times; freeze both
        # fixture clocks and retain equality of the complete row payload.
        at = datetime(2027, 1, 1, 12, tzinfo=timezone.utc)
        context = partial(gateway.ha.house_context, at=at)
        project = gateway.health_view.project_health
        def health_at(*args, **kwargs):
            return project(*args, **{**kwargs, "as_of": at.isoformat()})
        with patch.object(gateway.ha, "house_context", context), \
                patch.object(gateway.health_view, "project_health", health_at), \
                patch.object(self.app, "_snapshot_rows", wraps=self.app._snapshot_rows) as read:
            normal = self.request("/snapshot", extra=window)["rows"]
            extended = self.request("/snapshot", extra={**window, HEADER: "extended"})["rows"]
            again = self.request("/snapshot", extra=window)["rows"]
        self.assertEqual([c.kwargs for c in read.call_args_list], [{}, {"review": True}, {}])
        self.assertEqual([timeout for _, timeout in self.source_calls], [2, 5, 2])
        self.assertNotIn("hint_limits", normal)
        self.assertFalse(extended["hints_incomplete"])
        self.assertEqual(extended.pop("hint_limits"), dict(extended=True, count=False, time=False,
                                                           read=False, config_reads=1, source_reads=1))
        self.assertEqual([h["entity_id"] for h in extended["automation_hints"]], [RULE])
        self.assertEqual(normal["health"]["as_of"], "2027-01-01T12:00:00Z")
        self.assertEqual(normal, extended)
        self.assertEqual(again, normal)
        self.assertEqual(self.client.writes, [])
        self.assertNotIn("search/related", {m["type"] for m in self.client.commands})

    def test_duplicate_or_unknown_mode_is_rejected_before_snapshot(self):
        with patch.object(self.app, "snapshot", wraps=self.app.snapshot) as read:
            for extra in ({HEADER: "extended", HEADER.lower(): "extended"},
                          {HEADER: "extended, extended"}, {HEADER: ""}, {HEADER: "Extended"}):
                with self.subTest(extra=extra):
                    self.assertEqual(self.request("/snapshot", extra=extra), {"status": "invalid_request"})
            read.assert_not_called()
        self.assertEqual(self.client.commands, [])


class ReviewBudget(unittest.TestCase):
    def reviewed(self, wire):
        with patch.object(gateway, "now", side_effect=lambda: wire.clock):
            view = gateway.zone_programs(gateway.Link(wire), MARKER, source=wire.fixture.source, review=True)
        self.assertFalse(wire.pending)
        self.assertLessEqual(wire.peak, 8)
        self.assertTrue(all(0 < timeout <= 5 for _, timeout in wire.fixture.calls))
        self.assertNotIn("search/related", {m["type"] for m in wire.requests})
        return view

    def test_longer_review_finishes_slow_sources_in_the_same_priority_order(self):
        normal = BusyInventory(12, slow=True)
        before = normal.read()
        self.assertEqual(normal.fixture.calls[0], ("rule-1", 4))
        self.assertTrue(all(0 < timeout <= 2 for _, timeout in normal.fixture.calls[1:]))
        self.assertTrue(before["hint_limits"]["time"])
        self.assertNotIn("extended", before["hint_limits"])
        wire = BusyInventory(12, slow=True)
        view = self.reviewed(wire)
        self.assertEqual(wire.configs(), normal.configs())
        self.assertEqual(wire.fixture.calls[0][0], "rule-1")
        self.assertGreater(wire.clock, 7)
        self.assertFalse(view["hints_incomplete"])
        self.assertEqual(view["hint_limits"], dict(extended=True, count=False, time=False,
                                                   read=False, config_reads=201, source_reads=13))
        for key in ("automation_hints", "helper_hints", "programs"):
            self.assertEqual(view[key], before[key])

    def test_extended_review_still_stops_at_25_seconds(self):
        wire = BusyInventory(30, slow=True)
        view = self.reviewed(wire)
        self.assertAlmostEqual(wire.clock, 25)
        self.assertTrue(view["hints_incomplete"])
        self.assertEqual(view["hint_limits"], dict(extended=True, count=False, time=True,
                                                   read=False, config_reads=201, source_reads=25))
        self.assertEqual([h["entity_id"] for h in view["automation_hints"]], [RULE])
        late = self.reviewed(Wire(latency=25))
        self.assertEqual(late["hint_limits"], dict(extended=True, count=False, time=True,
                                                   read=False, config_reads=8, source_reads=0))
        self.assertFalse(late["automation_hints"] or late["helper_hints"])

    def test_combined_read_budget_stays_at_256_regardless_of_elapsed_time(self):
        for weaker in (54, 55):
            with self.subTest(weaker=weaker):
                wire = BusyInventory(weaker)
                view = self.reviewed(wire)
                self.assertEqual(len(wire.configs()) + len(wire.fixture.calls), 256)
                self.assertIs(view["hints_incomplete"], weaker == 55)
                self.assertEqual(view["hint_limits"], dict(extended=True, count=weaker == 55, time=False,
                                                           read=False, config_reads=201, source_reads=55))

"""Content-based ordering and separate limits on the real snapshot reader."""
import json
from threading import Event, Lock
import unittest
from unittest.mock import patch

import ha_gateway as gateway
import ha_rules

from tests.test_alpha157_automation_hints import MARKER, MOTION, RULE, LIGHT
from tests.test_alpha163_tag_coverage import Wire


class BusyInventory(Wire):
    """Same count, with many earlier, weaker unlabelled candidates."""
    def __init__(self, weaker, *, slow=False):
        super().__init__()
        self.weaker = {f"automation.a_{i:03d}" for i in range(145, 145+weaker)}
        saved = self.fixture.source

        def stored(uid, timeout):
            if uid == "rule-1":
                return saved(uid, timeout)
            self.fixture.calls.append((uid, timeout))
            if slow:
                self.clock += min(1, timeout)
            return None
        self.fixture.source = stored

    def recv(self, timeout):
        msg = self.pending[-1]
        raw = super().recv(timeout)
        if msg.get("entity_id") not in self.weaker:
            return raw
        parsed = json.loads(raw)
        cfg = parsed["result"]["config"]
        cfg["triggers"] = [{"trigger": "state", "entity_id": MOTION}]
        if msg["entity_id"].endswith("5"):
            cfg["actions"] = [{"target": {"entity_id": LIGHT}}]
        return json.dumps(parsed)


class Limits(unittest.TestCase):
    def test_last_rule_with_light_and_helpers_precedes_motion_only_and_light_only(self):
        for weaker in (54, 55):
            w = BusyInventory(weaker)
            v = w.read()
            self.assertEqual([h["entity_id"] for h in v["automation_hints"]], [RULE])
            self.assertEqual(len(v["helper_hints"]), 2)
            self.assertEqual(w.fixture.calls[0][0], "rule-1")
            self.assertEqual(len(w.configs()), 201)
            self.assertEqual(len(w.fixture.calls), 55)
            self.assertIs(v["hints_incomplete"], weaker == 55)
            if weaker == 55:
                self.assertEqual(v["hint_limits"], dict(count=True, time=False, read=False,
                                                        config_reads=201, source_reads=55))
            else:
                self.assertNotIn("hint_limits", v)

    def test_unassigned_local_rule_precedes_earlier_cross_zone_or_covered_candidates(self):
        from tests.test_alpha157_automation_hints import add, TAG
        for other in ("cross_zone", "covered"):
            with self.subTest(other=other):
                wire = BusyInventory(8)
                f = wire.fixture
                f.rows["areas"].append(dict(area_id="room_b", labels=["other"]))
                for rid, eid, cls in ((901, "binary_sensor.anchor_b", "occupancy"),
                                      (902, "binary_sensor.motion_b", "motion"),
                                      (903, "light.b", None)):
                    add(f.rows, eid, rid, ["other", MARKER] if rid == 901 else ["other"], device_class=cls)
                    f.rows["entities"][-1]["area_id"] = "room_b"
                for row in f.rows["entities"]:
                    if row["entity_id"].startswith("automation.") and row["labels"] == [TAG]:
                        row["labels"] = ["other"]
                add(f.rows, "timer.b", 904, [], state="idle")
                f.rows["entities"][-1].update(area_id="room_b", platform="timer", unique_id="timer-b")
                recv, saved = wire.recv, f.source

                def competing(timeout):
                    eid = wire.pending[-1].get("entity_id")
                    raw = recv(timeout)
                    if eid not in wire.weaker:
                        return raw
                    reply = json.loads(raw)
                    sensor = MOTION if other == "cross_zone" else "binary_sensor.motion_b"
                    reply["result"]["config"].update(
                        triggers=[dict(trigger="state", entity_id=sensor)],
                        actions=[dict(action="light.turn_on", target=dict(entity_id="light.b")),
                                 dict(action="timer.start", target=dict(entity_id="timer.b"))])
                    return json.dumps(reply)

                def slow(uid, timeout):
                    result = saved(uid, timeout)
                    if timeout < 3:
                        raise TimeoutError
                    return result

                wire.recv, f.source = competing, slow
                view = wire.read()
                self.assertEqual(f.calls[0], ("rule-1", 4))
                self.assertEqual(len(wire.configs()), 201)
                self.assertEqual(len(dict(f.calls)), 9)
                self.assertEqual([h["entity_id"] for h in view["automation_hints"]], [RULE])
                self.assertEqual(len(view["helper_hints"]), 2)
                self.assertEqual({i["entity_id"] for i in view["hint_diagnostics"]["issues"]}, wire.weaker)

    def test_clock_limit_keeps_first_confirmed_source(self):
        w = BusyInventory(24, slow=True)
        v = w.read()
        self.assertEqual([h["entity_id"] for h in v["automation_hints"]], [RULE])
        self.assertEqual(len(v["helper_hints"]), 2)
        self.assertEqual(v["hint_limits"], dict(count=False, time=True, read=False,
                                                config_reads=201, source_reads=7))

    def test_failed_config_not_a_timeout(self):
        w = Wire(failed="automation.a_000")
        v = w.read()
        self.assertEqual(v["hint_limits"], dict(count=False, time=False, read=True,
                                                config_reads=201, source_reads=1))
        self.assertEqual(len(v["helper_hints"]), 2)

    def test_count_and_timeout_with_no_extra_read(self):
        for w, n, count in [(Wire(extra=256, latency=0), 256, True), (Wire(latency=7), 8, False)]:
            v = w.read()
            self.assertEqual(v["hint_limits"], dict(count=count, time=not count, read=False,
                                                    config_reads=n, source_reads=0))
            self.assertFalse(v["automation_hints"] or v["helper_hints"])
            self.assertFalse(w.pending)

    def test_two_slow_sources_overlap_without_holding_up_the_next_read(self):
        wire = BusyInventory(8)
        saved = wire.fixture.source
        began, release = Event(), Event()
        lock, active, finished = Lock(), set(), []
        peak = 0

        def stored(uid, timeout):
            nonlocal peak
            with lock:
                active.add(uid)
                peak = max(peak, len(active))
            try:
                answer = saved(uid, timeout)
                if uid == "rule-1":
                    began.set()
                    self.assertTrue(release.wait(2), "blocked by a serial lookup")
                elif uid in ("r_145", "r_146"):
                    self.assertTrue(began.wait(2))
                    if uid == "r_146":
                        release.set()
                    raise TimeoutError
                return answer
            finally:
                with lock:
                    active.remove(uid)
                    finished.append(uid)

        wire.fixture.source = stored
        view = wire.read()
        self.assertEqual(peak, 2)
        self.assertFalse(active)
        self.assertEqual(len(finished), 9)
        self.assertEqual(len(set(finished)), 9)
        self.assertLess(finished.index("r_145"), finished.index("rule-1"))
        self.assertEqual(view["hint_limits"], dict(config_reads=201, source_reads=9,
                                                  read=True, count=False, time=False))
        self.assertEqual(view["hint_diagnostics"], dict(skipped_time=0, skipped_budget=0, issues=[
            dict(entity_id="automation.a_145", reason="source_timeout"),
            dict(entity_id="automation.a_146", reason="source_timeout")]))
        self.assertEqual([x["entity_id"] for x in view["automation_hints"]], [RULE])
        self.assertEqual(len(view["helper_hints"]), 2)

    def test_new_source_uses_time_left_at_start_and_no_more_after_deadline(self):
        wire = BusyInventory(8)
        saved = wire.fixture.source
        began, release = Event(), Event()

        def stored(uid, timeout):
            answer = saved(uid, timeout)
            if uid == "rule-1":
                began.set()
                self.assertTrue(release.wait(2))
            elif uid == "r_145":
                self.assertTrue(began.wait(2))
                wire.clock = 6.75
            elif uid == "r_146":
                wire.clock = 7
                release.set()
            else:
                self.fail("source started after the common deadline")
            return answer

        wire.fixture.source = stored
        view = wire.read()
        self.assertEqual(dict(wire.fixture.calls), {"rule-1": 4, "r_145": 2, "r_146": .25})
        self.assertEqual(view["hint_limits"], dict(config_reads=201, source_reads=3,
                                                  read=False, count=False, time=True))
        self.assertEqual(view["hint_diagnostics"], dict(skipped_time=6, skipped_budget=0, issues=[]))
        self.assertEqual([x["entity_id"] for x in view["automation_hints"]], [RULE])

    def test_single_pass_keeps_the_unassigned_light_hint_on_busy_inventory(self):
        wire = BusyInventory(8)
        saved = wire.fixture.source

        def stored(uid, timeout):
            result = saved(uid, timeout)
            if timeout < 3:
                raise TimeoutError
            return result

        wire.fixture.source = stored
        view = wire.read()
        self.assertEqual([r["entity_id"] for r in view["automation_hints"]], [RULE])
        self.assertEqual(len(view["helper_hints"]), 2)
        self.assertEqual(len(wire.fixture.calls), 9)
        self.assertEqual(len(wire.configs()), 201)
        self.assertEqual(dict(wire.fixture.calls),
                         {"rule-1": 4, **{f"r_{i}": 2 for i in range(145, 153)}})
        self.assertEqual({i["entity_id"] for i in view["hint_diagnostics"]["issues"]}, wire.weaker)
        self.assertTrue(view["hints_incomplete"])
        self.assertNotIn("extended", view["hint_limits"])

    def test_no_bonus_for_motion_only_already_assigned_or_targets_in_a_different_zone(self):
        from tests.test_alpha157_automation_hints import add, TAG
        for reason in ("motion", "assigned", "other_zone", "no_helper"):
            with self.subTest(reason=reason):
                wire = BusyInventory(4)
                fixture = wire.fixture
                if reason == "motion":
                    fixture.cfg["actions"] = []
                elif reason == "assigned":
                    fixture.registry[RULE]["labels"] = [TAG]
                elif reason == "other_zone":
                    fixture.rows["areas"].append(dict(area_id="other_room", labels=["other"]))
                    add(fixture.rows, "binary_sensor.second", 990, ["other", MARKER], device_class="occupancy")
                    fixture.rows["entities"][-1]["area_id"] = "other_room"
                    add(fixture.rows, "light.second", 991, ["other"])
                    fixture.rows["entities"][-1]["area_id"] = "other_room"
                    fixture.cfg["actions"][0]["target"]["entity_id"] = "light.second"
                else:
                    fixture.cfg["conditions"] = []
                    fixture.cfg["actions"] = fixture.cfg["actions"][:1]
                wire.read()
                self.assertEqual(len(fixture.calls),5)
                self.assertTrue(all(t == 2 for _,t in fixture.calls))

    def test_even_preferred_source_cannot_overrun_the_remaining_time(self):
        wire = BusyInventory(3)
        wire.latency = 6.75/26
        wire.read()
        self.assertEqual(len(wire.fixture.calls), 4)
        for _, t in wire.fixture.calls:
            self.assertAlmostEqual(t, .25)

    def test_only_explicit_review_can_finish_slow_definitions_without_retries(self):
        slow = {"rule-1", "r_145", "r_146", "r_147", "r_148"}
        for review in (False, True, 1, False):
            with self.subTest(review=review):
                wire = BusyInventory(8)

                def exchange(_, uid, config, timeout):
                    self.assertIsNone(config)
                    result = wire.fixture.source(uid, timeout)
                    if uid in slow and timeout < 3:
                        raise TimeoutError
                    return result

                with patch.object(ha_rules, "_config_exchange", side_effect=exchange), \
                     patch.object(gateway, "now", side_effect=lambda: wire.clock):
                    view = gateway.zone_programs(gateway.Link(wire), MARKER, review=review,
                        source=lambda uid, timeout: ha_rules.blueprint_source("fixture", uid, timeout))
                extended = review is True
                self.assertEqual(len(wire.configs()), 201)
                self.assertEqual(len(wire.fixture.calls), 9)
                self.assertEqual(len(dict(wire.fixture.calls)), 9)
                self.assertEqual(dict(wire.fixture.calls),
                                 {"rule-1": 5 if extended else 4,
                                  **{f"r_{i}": 5 if extended else 2 for i in range(145, 153)}})
                self.assertEqual(view["hint_limits"], dict(config_reads=201, source_reads=9,
                    read=not extended, count=False, time=False, **({"extended": True} if extended else {})))
                if extended:
                    self.assertNotIn("hint_diagnostics", view)
                    self.assertEqual([h["entity_id"] for h in view["automation_hints"]], [RULE])
                    self.assertEqual(len(view["helper_hints"]), 2)
                else:
                    self.assertEqual([issue["reason"] for issue in view["hint_diagnostics"]["issues"]],
                                     ["source_timeout"] * 4)
                    self.assertEqual([h["entity_id"] for h in view["automation_hints"]], [RULE])
                    self.assertEqual(len(view["helper_hints"]), 2)

    def test_review_source_uses_only_remaining_time_and_transport_caps_at_five(self):
        wire = Wire(extra=0, latency=24.75)
        with patch.object(gateway, "now", side_effect=lambda: wire.clock):
            gateway.zone_programs(gateway.Link(wire), MARKER, source=wire.fixture.source, review=True)
        self.assertEqual(wire.fixture.calls, [("rule-1", .25)])
        with patch.object(ha_rules, "_config_exchange", return_value=None) as exchange:
            ha_rules.blueprint_source("fixture", "rule-1", 25)
            exchange.assert_called_once_with("fixture", "rule-1", None, 5)

    def test_partial_201_plus_9_identifies_only_failed_steps(self):
        w = BusyInventory(8)
        w.failed = "automation.a_001"
        saved = w.fixture.source

        def stored(uid, timeout):
            result = saved(uid, timeout)
            if uid == "r_145":
                raise TimeoutError("do not expose")
            return result
        w.fixture.source = stored
        v = w.read()
        self.assertEqual(v["hint_diagnostics"], dict(skipped_budget=0, skipped_time=0, issues=[
            dict(entity_id=w.failed, reason="config"), dict(entity_id="automation.a_145", reason="source_timeout")]))
        self.assertEqual(v["hint_limits"], dict(config_reads=201, source_reads=9,
                                                read=True, count=False, time=False))
        self.assertEqual([h["entity_id"] for h in v["automation_hints"]], [RULE])
        self.assertEqual(len(v["helper_hints"]), 2)
        self.assertEqual((len(w.configs()),len(w.fixture.calls)), (201,9))
        self.assertNotIn("do not expose", str(v))
        self.assertNotIn("hint_diagnostics", BusyInventory(8).read())

    def test_stored_source_issue_keeps_confirmed_rules_and_never_uses_payload_text(self):
        for error, reason in [(TimeoutError("do not expose"), "source_timeout"),
                              (json.JSONDecodeError("do not expose", "", 0), "source_format"),
                              (OSError("do not expose"), "source")]:
            with self.subTest(reason=reason):
                w = BusyInventory(8)
                saved = w.fixture.source

                def stored(uid, timeout):
                    result = saved(uid, timeout)
                    if uid == "r_145":
                        raise error
                    return result

                w.fixture.source = stored
                v = w.read()
                self.assertEqual(v["hint_diagnostics"], dict(skipped_time=0, skipped_budget=0,
                    issues=[dict(entity_id="automation.a_145", reason=reason)]))
                self.assertEqual([h["entity_id"] for h in v["automation_hints"]], [RULE])
                self.assertEqual(len(v["helper_hints"]), 2)
                self.assertEqual((len(w.configs()), len(w.fixture.calls)), (201, 9))
                self.assertNotIn("do not expose", str(v))

    def test_skipped_counts_include_pending_sources_without_double_counting(self):
        for wire, budget, timed in [(BusyInventory(55),1,0), (BusyInventory(24,slow=True),0,18),
                                    (Wire(extra=256,latency=0),1,0), (Wire(latency=7),0,193),
                                    (Wire(extra=260,latency=7),5,248)]:
            v = wire.read()
            self.assertEqual(v["hint_diagnostics"], dict(skipped_budget=budget, skipped_time=timed, issues=[]))
            self.assertLessEqual(len(wire.configs()) + len(wire.fixture.calls), 256)
            self.assertFalse(wire.pending)

    def test_failed_identity_references_and_blueprint_never_become_suggestions(self):
        for change, reason in [
                (lambda f: f.cfg.update(id="do not expose"), "identity"),
                (lambda f: f.cfg["actions"].extend([{}] * 4096), "references"),
                (lambda f: f.cfg.update(use_blueprint=None), "blueprint"),
                (lambda f: f.saved.update(id="do not expose"), "identity"),
                (lambda f: f.inputs.update(bewegung={"other":"do not expose"}), "blueprint"),
                (lambda f: f.inputs.update(lichter={"other":"do not expose"}), "blueprint")]:
            with self.subTest(reason=reason):
                wire = Wire(extra=0)
                change(wire.fixture)
                v = wire.read()
                self.assertEqual(v["hint_diagnostics"], dict(skipped_budget=0, skipped_time=0,
                    issues=[dict(entity_id=RULE, reason=reason)]))
                self.assertFalse(v["automation_hints"] or v["helper_hints"])
                self.assertNotIn("do not expose", str(v))

    def test_diagnostics_do_not_republish_a_retired_rule(self):
        w = BusyInventory(1)
        w.failed = "automation.a_001"
        saved = w.fixture.source

        def stored(uid, timeout):
            row = next(r for r in w.fixture.rows["entities"] if r["entity_id"] == w.failed)
            row["hidden_by"] = "user"
            return saved(uid, timeout)
        w.fixture.source = stored
        view = w.read()
        self.assertTrue(view["hints_incomplete"])
        self.assertFalse(view["hint_diagnostics"]["issues"])
        self.assertNotIn(w.failed, str(view))

    def test_default_blueprint_without_inputs_does_not_trigger_extra_inventory(self):
        wire = Wire(extra=0)
        wire.fixture.saved["use_blueprint"].pop("input")
        view = wire.read()
        self.assertFalse(view["automation_hints"] or view["helper_hints"])
        self.assertEqual(sum(m["type"]=="get_states" for m in wire.requests), 1)
        self.assertEqual(len(wire.fixture.calls), 1)

    def test_outside_selection_is_not_exhausted_read_budget(self):
        wire = Wire(extra=259, latency=0)
        send = wire.send

        def stop_after_201(raw):
            send(raw)
            if wire.requests[-1]["type"] == "automation/config" and len(wire.configs()) == 201:
                wire.clock = 7
        wire.send = stop_after_201
        view = wire.read()
        self.assertEqual(view["hint_limits"], dict(config_reads=201, source_reads=0,
                                                   count=False, time=True, read=False))
        self.assertEqual(view["hint_diagnostics"], dict(skipped_budget=4, skipped_time=55, issues=[]))
        self.assertFalse(wire.pending)

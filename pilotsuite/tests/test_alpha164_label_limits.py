"""Content-based ordering and separate limits on the real snapshot reader."""
import json
import unittest

from tests.test_alpha157_automation_hints import MOTION, RULE, LIGHT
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

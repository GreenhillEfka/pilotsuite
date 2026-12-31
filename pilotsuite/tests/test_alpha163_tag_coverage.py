"""Run the production WS reader against a delayed, out-of-order synthetic inventory."""
import json
import unittest
from unittest.mock import patch

import ha_gateway as gateway
from tests.test_alpha157_automation_hints import MARKER, RULE, TAG, add
from tests.test_alpha159_helper_hints import Workshop, expected, LUX


class Wire:
    def __init__(self, *, extra=200, latency=.05, failed=None, wrong_id=False):
        self.fixture = Workshop()
        self.fixture.inputs.pop('lux')
        self.clock = 0
        self.latency = latency
        self.failed = failed
        self.wrong_id = wrong_id
        self.requests = []
        self.pending = []
        self.wave = False
        self.peak = 0
        self.uid = {}
        for i in range(extra):
            eid = f"automation.a_{i:03d}"
            self.uid[eid] = f"r_{i}"
            add(self.fixture.rows, eid, 20+i, [TAG] if i < 145 else [], id=self.uid[eid])

    def send(self, raw):
        msg = json.loads(raw)
        assert msg["id"] == len(self.requests)+1
        self.requests.append(msg)
        self.pending.append(msg)
        self.peak = max(self.peak, len(self.pending))
        self.wave = True

    def recv(self, timeout):
        msg = self.pending.pop()
        seq = msg["id"]
        if msg["type"] == "automation/config":
            if self.wave:
                self.clock += self.latency
                self.wave = False
            eid = msg["entity_id"]
            if self.wrong_id:
                seq = self.wrong_id
            if eid == self.failed:
                return json.dumps(dict(type="result", id=seq, success=False))
            cfg = self.fixture.cfg if eid == RULE else {"id": self.uid[eid], "triggers": []}
            result = {"config": cfg}
        else:
            assert not self.pending
            result = self.fixture.ask(msg["type"])
        return json.dumps(dict(type="result", id=seq, success=True, result=result))

    def read(self):
        with patch.object(gateway, "now", side_effect=lambda: self.clock):
            return gateway.zone_programs(gateway.Link(self), MARKER, source=self.fixture.source)

    def configs(self):
        return [m["entity_id"] for m in self.requests if m["type"] == "automation/config"]


class TagCoverage(unittest.TestCase):
    def test_late_workshop_hint_and_helpers_survive_latency(self):
        w = Wire()
        v = w.read()
        self.assertEqual([r["entity_id"] for r in v["automation_hints"]], [RULE])
        self.assertEqual(v["helper_hints"], expected(LUX))
        self.assertFalse(v["hints_incomplete"])
        self.assertNotIn(RULE, v["programs"])
        self.assertEqual(len(v["programs"]), 145)
        self.assertEqual(w.configs(), sorted(w.uid) + [RULE])
        self.assertEqual(len(w.fixture.calls), 1)
        self.assertLess(w.clock, 7)
        self.assertTrue(1 < w.peak <= 8)
        self.assertFalse(w.pending)

    def test_exhausted_deadline_and_count_are_not_empty_evidence(self):
        for w in (Wire(extra=0, latency=6.96), Wire(extra=260, latency=0), Wire(latency=7)):
            v = w.read()
            self.assertTrue(v["hints_incomplete"])
            self.assertEqual(v["automation_hints"], [])
            self.assertFalse(w.fixture.calls)
            self.assertFalse(w.pending)
            self.assertLessEqual(len(w.configs()), 256)
            if w.latency == 7:
                self.assertLessEqual(len(w.configs()), 8)

    def test_single_failed_read_keeps_confirmed_hints_without_retry(self):
        w = Wire(extra=3, failed="automation.a_001")
        v = w.read()
        self.assertTrue(v["hints_incomplete"])
        self.assertEqual([r["entity_id"] for r in v["automation_hints"]], [RULE])
        self.assertEqual(v["helper_hints"], expected(LUX))
        self.assertNotIn(w.failed, v["programs"])
        self.assertEqual(w.configs().count(w.failed), 1)

    def test_wrong_or_duplicate_response_id_aborts_without_source_lookup(self):
        for seq in (9999, len(gateway.ha.READS)+1, True):
            w = Wire(extra=2, wrong_id=seq)
            with self.assertRaisesRegex(gateway.Problem, "ha_unavailable"):
                w.read()
            self.assertFalse(w.fixture.calls)

    def test_timeout_and_truncated_traversal_do_not_create_a_gap_claim(self):
        for mode in ("timeout", "truncated", "invalid_blueprint"):
            w = Wire(extra=0)
            if mode == "timeout":
                def timeout(*args):
                    raise TimeoutError
                w.fixture.source = timeout
            elif mode == "invalid_blueprint":
                w.fixture.cfg["use_blueprint"] = None
            else:
                w.fixture.cfg["actions"].extend([{}] * 4096)
            v = w.read()
            self.assertTrue(v["hints_incomplete"])
            self.assertFalse(v["automation_hints"] or v["helper_hints"])

from datetime import datetime, timezone
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
import unittest

scope=run_path(str(Path(__file__).resolve().parents[2] /
  "custom_components/pilotsuite_single_action/afterrun_native_scope.py"))
resolve=scope["resolve_native_afterrun"]
ANCHOR="binary_sensor.room"
RULE="automation.rule"
HELPER="input_number.time"
TIMER="timer.room"


class ScopeTest(unittest.TestCase):
    def test_exact_native_rule_and_timer_permissions(self):
        row=SimpleNamespace(unique_id="real-1")
        actual=SimpleNamespace(attributes={"id":"real-1"})
        sample=SimpleNamespace(state="10",last_updated=datetime.now(timezone.utc))
        bound=SimpleNamespace(revision="revision-1")
        denied=set()
        options=dict(entity_read=lambda u,e:e not in denied,current=lambda a,h:(bound,sample),
            lookup=lambda e:row if e==RULE else SimpleNamespace(labels={"room"}),
            state_for=lambda e:actual,linked_rule=lambda u,b:RULE,
            minutes_source=lambda *a:({"id":"real-1"},[[RULE],["binary_sensor.motion"],[TIMER],[HELPER]]),
            limits=lambda s:(5,30,1),whole=int)
        args=("owner",ANCHOR,RULE,HELPER,"action/0/choose/0/sequence/0")
        self.assertEqual(resolve(*args,**options)["binding"],(ANCHOR,RULE,"revision-1",HELPER,TIMER))
        denied.add(TIMER)
        self.assertIsNone(resolve(*args,**options))
        denied.clear()
        actual.attributes["id"]="wrong"
        self.assertIsNone(resolve(*args,**options))

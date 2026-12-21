import importlib
from pathlib import Path
import sys
import types
import unittest

package = types.ModuleType("ps_activity_fixture")
package.__path__ = [str(Path(__file__).resolve().parents[2] /
                        "custom_components/pilotsuite_single_action")]
sys.modules[package.__name__] = package
normalize = importlib.import_module(package.__name__ + ".zone_activity_evidence").normalize_zone_events

LIGHT = "light.desk"
T0, T1, T2 = ("2026-12-21T08:30:0" + str(i) + "+00:00" for i in range(3))


def event(entity, before, after, *, at=T2, restored=False):
    return {"event_type": "state_changed", "time_fired": at, "data": {
        "entity_id": entity,
        "old_state": {"entity_id":entity, "state":before,"last_updated":T0,
                      "context":{"id":"a"}, "attributes":{"brightness":128}},
        "new_state": {"entity_id":entity, "state":after,"last_updated":T1,
                      "context":{"id":"b"}, "attributes":{"brightness":40,"restored":restored}},
    }}


class EvidenceTest(unittest.TestCase):
    def test_scoped_telemetry_and_switches_are_separate(self):
        rows = [event("sensor.tem","20","21"),event(LIGHT,"off","on"),
                event("light.foreign","off","on"),event("light.bad","off","on", restored=True)]
        result = normalize("work", rows+rows, {LIGHT,"sensor.tem","light.bad"})
        self.assertEqual(len(result.timeline),2)
        self.assertEqual(len(result.actions),1)
        self.assertIsNone(result.actions[0].before)
        self.assertEqual(result.actions[0].at.isoformat(),T2)

    def test_undo_needs_exact_verified_revisions_and_allowlist(self):
        row = event(LIGHT,"off","on")
        known = {(LIGHT,T0,"a"):"r1",(LIGHT,T1,"b"):"r2"}
        result = normalize("work",[row],{LIGHT},undo_lights={LIGHT},trusted_revisions=known)
        self.assertEqual(result.actions[0].after.brightness,40)
        self.assertEqual(result.actions[0].before.revision,"r1")
        self.assertIsNone(normalize("work",[row],{LIGHT},trusted_revisions=known).actions[0].after)
        row["data"]["new_state"]["last_updated"] = T0
        self.assertIsNone(normalize("work",[row],{LIGHT},undo_lights={LIGHT},
            trusted_revisions=known).actions[0].after)

    def test_unavailable_and_same_state_not_switching(self):
        rows = [event(LIGHT,"off","unavailable"),event(LIGHT,"on","on"),
                event("media_player.tv","idle","playing")]
        result = normalize("work", rows,{LIGHT,"media_player.tv"})
        self.assertEqual(len(result.timeline),2)
        self.assertFalse(result.actions)

    def test_recorder_baseline_is_not_actuation_and_no_history_undo(self):
        from datetime import datetime
        reader=importlib.import_module(package.__name__+".zone_activity_evidence").recorder_zone_activity
        at=lambda raw:datetime.fromisoformat(raw)
        row=lambda when,state,attrs={}:types.SimpleNamespace(last_changed=at(when),state=state,attributes=attrs)
        history={LIGHT:[row(T0,'off'),row(T1,'on')],"light.foreign":[row(T0,'off'),row(T1,'on')]}
        report=reader('work',history,{LIGHT},at(T0),at(T2))
        self.assertEqual(len(report['timeline']),1)
        self.assertEqual(len(report['actions']),1)
        self.assertEqual(report['actions'][0]['at'],T1)
        self.assertFalse(report['actions'][0]['reversible'])
        self.assertEqual(reader('work',{LIGHT:[row(T1,'on')]},{LIGHT},at(T0),at(T2))['actions'],[])

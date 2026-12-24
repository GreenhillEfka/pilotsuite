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

    def test_habitus_observed_uses_exact_window_and_no_causal_claims(self):
        from datetime import datetime, timedelta, timezone
        reader=importlib.import_module(package.__name__+'.zone_activity_evidence').recorder_zone_activity
        start=datetime(2026,1,1,tzinfo=timezone.utc);end=start+timedelta(hours=2)
        anchor='binary_sensor.fixture_zone';other='light.other';missing='light.missing'
        def row(entity, seconds,state,attrs=None):
            return types.SimpleNamespace(entity_id=entity,last_changed=start+timedelta(seconds=seconds),state=state,attributes=attrs or {})
        history={anchor:[row(anchor,0,'off'),row(anchor,30,'on'),row(anchor,90,'off'),row(anchor,200,'on'),row(anchor,400,'off')],
                 LIGHT:[row(LIGHT,0,'off'),row(LIGHT,45,'on'),row(LIGHT,70,'off'),row(LIGHT,215,'on'),row(LIGHT,220,'off'),row(LIGHT,350,'on')],
                 other:[row(other,0,'off'),row(other,40,'unknown'),row(other,50,'on'),row(other,51,'off'),row(other,55,'on')],
                 'light.foreign':[row('light.foreign',0,'off'),row('light.foreign',60,'on')]}
        summary=reader(anchor,history,{anchor,LIGHT,other,missing},start,end)['habitus_observed']
        self.assertEqual(summary,{'schema':'pilotsuite/habitus-observed-recorder/1','source':'ha_recorder','start':start.isoformat(),'end':end.isoformat(),
                                  'light_entities':3,'series_with_known_gaps':2,'presence_starts':2,'light_ons':4,
                                  'starts_with_near_light_on':2,'near_light_ons':3,'coverage_confirmed':False,'origin':'unknown'})
        observed=importlib.import_module(package.__name__+'.zone_activity_evidence').observed_habitus_summary
        patterns=observed(anchor,history,{anchor,LIGHT,other,missing},start,end,True)['light_patterns']
        self.assertFalse(patterns['arrival_series_known_gap'])
        self.assertEqual({r['entity']:r for r in patterns['lights']}[LIGHT],
            {'entity':LIGHT,'light_ons':3,'near_light_ons':2,'arrival_starts_with_near_light_on':2,
             'light_series_known_gap':False})
        self.assertEqual({r['entity']:r for r in patterns['lights']}[missing]['light_series_known_gap'],True)
        self.assertNotIn('light.foreign',str(patterns))
        self.assertEqual(observed(anchor,history,{anchor,LIGHT,other,missing},start,end,True)['light_patterns'],patterns)
        self.assertIsNone(reader(anchor,history,{LIGHT},start,end)['habitus_observed'])
        self.assertIsNone(reader(anchor,history,{anchor},start,end)['habitus_observed'])

    def test_habitus_observed_gaps_ties_restored_and_no_baseline(self):
        from datetime import datetime, timedelta, timezone
        observed=importlib.import_module(package.__name__+'.zone_activity_evidence').observed_habitus_summary
        start=datetime(2026,1,1,tzinfo=timezone.utc);end=start+timedelta(hours=2)
        anchor='binary_sensor.fixture_zone'
        def row(entity, seconds,state,attrs=None):
            return types.SimpleNamespace(entity_id=entity,last_changed=start+timedelta(seconds=seconds),state=state,attributes=attrs or {})
        history={anchor:[row(anchor,1,'on'),row(anchor,9,'off'),row(anchor,10,'on'),row(anchor,15,'off',{'restored':True}),row(anchor,20,'on')],
                 LIGHT:[row(LIGHT,0,'off'),row(LIGHT,12,'on'),row(LIGHT,12,'off'),row(LIGHT,13,'on'),row(LIGHT,14,'off'),row(LIGHT,17,'on'),row(LIGHT,18,'off'),row(LIGHT,22,'on')]}
        data=observed(anchor,history,{anchor,LIGHT},start,end)
        self.assertEqual(data['presence_starts'],1)
        self.assertEqual(data['light_ons'],2)
        self.assertEqual(data['near_light_ons'],0)
        self.assertEqual(data['series_with_known_gaps'],2)
        self.assertFalse(data['coverage_confirmed'])
        self.assertEqual(data['origin'],'unknown')
        repeated={anchor:[row(anchor,0,'off'),row(anchor,5,'on'),row(anchor,100,'off'),row(anchor,200,'on')],
                  LIGHT:[row(LIGHT,0,'off'),row(LIGHT,10,'on'),row(LIGHT,20,'off'),row(LIGHT,30,'on'),
                         row(LIGHT,50,'off'),row(LIGHT,210,'on')]}
        pattern=observed(anchor,repeated,{anchor,LIGHT},start,end,True)['light_patterns']['lights'][0]
        self.assertEqual(pattern['near_light_ons'],3)
        self.assertEqual(pattern['arrival_starts_with_near_light_on'],2)
        empty=observed(anchor,{}, {anchor,LIGHT},start,end)
        self.assertEqual(empty['series_with_known_gaps'],2)
        self.assertEqual(empty['light_ons'],0)

class SensorReportTimesTest(unittest.TestCase):
    def setUp(self):
        from datetime import datetime
        self.project = importlib.import_module(package.__name__ + ".zone_activity_evidence").project_sensor_report_times
        self.entity = "sensor.tem"
        self.now = datetime.fromisoformat("2026-12-24T05:10:00+00:00")
        self.base = dict(entity_id=self.entity, state="23.4", attributes={"unit_of_measurement":"°C","secret":"private"},
                         last_changed="2026-12-24T01:00:00+00:00",
                         last_updated="2026-12-24T05:00:00+00:00",
                         last_reported="2026-12-24T05:09:00+00:00")
        self.fields = ("last_changed", "last_updated", "last_reported")

    def get(self, row=None, *, entity=None, scope=None, now=None):
        entity = self.entity if entity is None else entity
        return self.project(entity, self.base if row is None else row,
                            {entity} if scope is None else scope,
                            evaluated_at=self.now if now is None else now)

    def test_constant_reports_and_attribute_updates_are_separate(self):
        expected = {"schema":"pilotsuite/sensor-report-times/1", "basis":"ha_state_machine_timestamps_only",
                    "entity":self.entity, "evaluated_at":self.now.isoformat(),
                    "state_status":"reported", "time_status":"observed",
                    **{key:self.base[key] for key in self.fields}}
        got = self.get()
        self.assertEqual(got, expected)
        self.assertNotIn("23.4", str(got))
        self.assertNotIn("private", str(got))
        equal = dict(self.base, last_changed=self.base["last_updated"])
        self.assertEqual(self.get(equal)["last_changed"], self.get(equal)["last_updated"])
        repeated = dict(self.base, last_reported=self.now.isoformat())
        self.assertEqual(self.get(repeated)["last_reported"], self.now.isoformat())
        self.assertEqual(self.get(repeated)["last_changed"], self.base["last_changed"])
        binary = dict(self.base, entity_id="binary_sensor.motion",state="off")
        self.assertEqual(self.get(binary,entity="binary_sensor.motion")["time_status"],"observed")

    def test_unavailable_is_distinct_but_reports_no_physical_measurement(self):
        row = dict(self.base,state="unavailable")
        result = self.get(row)
        self.assertEqual(result["state_status"],"unavailable")
        self.assertEqual(result["time_status"],"observed")
        self.assertEqual(result["last_reported"],self.base["last_reported"])
        for value in ("unknown","", "   "):
            self.assertUnknown(self.get(dict(self.base,state=value)))
        for attrs in ({"restored":True},{"assumed_state":True},{"restored":None},{"assumed_state":"false"},[],None):
            self.assertUnknown(self.get(dict(self.base,attributes=attrs)))
        self.assertEqual(self.get(dict(self.base,attributes={"restored":False,"assumed_state":False}))["time_status"],"observed")

    def assertUnknown(self, result):
        self.assertEqual(result["state_status"],"unknown")
        self.assertEqual(result["time_status"],"unknown")
        self.assertTrue(all(result[k] is None for k in self.fields))

    def test_scope_and_exact_serialized_identity(self):
        self.assertIsNone(self.get(scope={"sensor.foreign"}))
        for scope in ([],[self.entity],self.entity,{},42):
            self.assertIsNone(self.get(scope=scope))
        for entity in ("light.desk","sensor.","sensor.BAD","sensor."+"a"*129,"sensor.a.b"):
            self.assertIsNone(self.get(entity=entity))
        for row in ({},[],42,dict(self.base,entity_id="sensor.foreign"),dict(self.base,entity_id=None)):
            self.assertUnknown(self.get(row))
        self.assertUnknown(self.project(self.entity,None,{self.entity},evaluated_at=self.now))
        self.assertIsNone(self.get(now=self.now.replace(tzinfo=None)))
        self.assertIsNone(self.get(now=self.now.isoformat()))

    def test_missing_and_malformed_timestamps_never_fallback(self):
        for missing in self.fields:
            row = dict(self.base);row.pop(missing)
            result = self.get(row)
            self.assertIsNone(result[missing]);self.assertEqual(result["time_status"],"partial")
            self.assertTrue(all(result[k] == self.base[k] for k in self.fields if k!=missing))
        for raw in (None,123,self.now,"2026-12-24T01:00:00","2026-12-24 01:00:00+00:00",
                    "2026-12-24T01:00:00+00:70","2026-12-24T01:00:00+24:00",
                    "2026-12-24T01:00:00."+"1"*65+"Z","2026-12-24T05:10:01Z",
                    "2026-02-31T01:00:00Z","2026-12-24T01:00:00.1234567Z"):
            result = self.get(dict(self.base,last_changed=raw))
            self.assertIsNone(result["last_changed"]);self.assertEqual(result["time_status"],"partial")
        result=self.get(dict(self.base,**dict.fromkeys(self.fields)))
        self.assertEqual(result["state_status"],"reported")
        self.assertEqual(result["time_status"],"unknown")

    def test_pairwise_inconsistent_fields_both_withheld(self):
        result=self.get(dict(self.base,last_changed="2026-12-24T05:01:00Z"))
        self.assertIsNone(result["last_changed"]);self.assertIsNone(result["last_updated"])
        self.assertEqual(result["last_reported"],self.base["last_reported"])
        self.assertEqual(result["time_status"],"partial")
        result=self.get(dict(self.base,last_reported="2026-12-24T04:50:00Z"))
        self.assertEqual(result["last_changed"],self.base["last_changed"])
        self.assertIsNone(result["last_updated"]);self.assertIsNone(result["last_reported"])
        result=self.get(dict(self.base,last_updated=None,last_reported="2026-12-24T00:50:00Z"))
        self.assertTrue(all(result[k] is None for k in self.fields))
        result=self.get(dict(self.base,last_changed="2026-12-24T05:09:00Z",
                             last_updated="2026-12-24T05:01:00Z",last_reported="2026-12-24T05:00:00Z"))
        self.assertEqual(result["time_status"],"unknown")
        self.assertTrue(all(result[k] is None for k in self.fields))

    def test_timezone_order_by_instant_not_wall_clock(self):
        result=self.get(dict(self.base,last_changed="2026-12-24T03:00:00+02:00",
                             last_updated="2026-12-24T04:00:00-01:00",
                             last_reported="2026-12-24T05:09:00Z"))
        self.assertEqual(result["time_status"],"observed")
        self.assertEqual(result["last_changed"],"2026-12-24T03:00:00+02:00")
        self.assertEqual(result["last_updated"],"2026-12-24T04:00:00-01:00")
        self.assertEqual(result["last_reported"],"2026-12-24T05:09:00+00:00")
        future=self.get(dict(self.base,last_reported="2026-12-24T04:10:01-01:00"))
        self.assertIsNone(future["last_reported"])

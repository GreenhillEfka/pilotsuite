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

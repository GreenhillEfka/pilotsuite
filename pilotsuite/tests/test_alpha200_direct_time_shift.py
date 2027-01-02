from copy import deepcopy
from unittest import TestCase
from tests import test_alpha200_time_policy as base
from ha_time_policy import resolve_time_policy,time_sources

class DirectOffset(TestCase):
    def setUp(self):
        self.raw=base.inventory(dict(entities=[],states=[],areas=[],devices=[]))
        self.sources=time_sources(self.raw)
        self.draft=base.plan(self.sources)
        self.draft.pop("zone")

    def get(self,draft,phase):
        result=resolve_time_policy(self.sources,draft)
        return next(r for r in result["effective"] if r["phase"]==phase)

    def test_independent_light_music_and_unshifted_presence_climate(self):
        source=deepcopy(self.draft)
        # Native clock sources unchanged, no shared/stacked zone offset.
        z={"mode":"shift","minutes":120}
        light=dict(source,zone=z,module={"mode":"shift","base":"house","minutes":-30})
        music=dict(source,zone=z,module={"mode":"shift","base":"house","minutes":45})
        presence=dict(source,zone=z,module={"mode":"inherit","base":"house"})
        climate=dict(source,module={"mode":"inherit"})
        self.assertEqual(self.get(light,"morgen")["after"],"05:30:00")
        self.assertEqual(self.get(music,"morgen")["after"],"06:45:00")
        self.assertEqual(self.get(presence,"morgen")["after"],"06:00:00")
        self.assertEqual(self.get(climate,"morgen")["after"],"06:00:00")
        self.assertEqual(self.get(light,"nacht")["after"],"23:30:00")
        self.assertEqual(self.get(light,"nacht")["before"],"05:30:00")
        self.assertTrue(resolve_time_policy(self.sources,light)["issues"]["exclusive_phase"])
        self.assertTrue(resolve_time_policy(self.sources,music)["issues"]["exclusive_phase"])
        self.assertEqual(self.get(light,"morgen")["shift_minutes"],-30)
        self.assertEqual(self.get(music,"morgen")["base"],"house")
        self.assertEqual(self.get(light,"morgen")["origin"],"module")
        self.assertEqual(self.get(presence,"morgen")["origin"],"house")
        self.assertEqual(self.draft,source)
        self.assertEqual(zone_choice:=self.get(dict(source,zone=z,module={"mode":"inherit","base":"zone"}),"morgen")["after"],"08:00:00")
        self.assertNotEqual(zone_choice,self.get(light,"morgen")["after"])

    def test_house_changes_are_relative_exactly_once_and_rollback_by_inherit(self):
        light=dict(self.draft,module={"mode":"shift","base":"house","minutes":-30})
        changed=dict(light,house_bounds={"morgen":{"after":"06:30","before":"09:00"},
                                         "nacht":{"after":"00:00","before":"06:30"}})
        one=resolve_time_policy(self.sources,changed)
        two=resolve_time_policy(self.sources,changed)
        self.assertEqual(one,two)
        self.assertEqual(self.get(changed,"morgen")["after"],"06:00:00")
        self.assertEqual(self.get(changed,"morgen")["house_proposed"],True)
        self.assertEqual(self.get(changed,"morgen")["shift_minutes"],-30)
        self.assertEqual(next(p for p in one["native_house"] if p["phase"]=="morgen")["after"],"06:00:00")
        self.assertEqual(next(p for p in one["house"] if p["phase"]=="morgen")["after"],"06:30:00")
        music=dict(changed,module={"mode":"shift","base":"house","minutes":45})
        self.assertEqual(self.get(music,"morgen")["after"],"07:15:00")
        reset=dict(changed,module={"mode":"inherit","base":"house"})
        self.assertEqual(self.get(reset,"morgen")["after"],"06:30:00")
        self.assertEqual(self.get(reset,"morgen")["shift_minutes"],0)
        # A real native source edit needs a new source revision/ref; it
        # never updates a cached result. Same offset applied to new source.
        real=next(r for r in self.raw["states"] if r["entity_id"]=="binary_sensor.second")
        real["attributes"]["after"]="2027-01-02T06:30:00+01:00"
        fresh=time_sources(self.raw)
        with self.assertRaises(ValueError):resolve_time_policy(fresh,light)
        freshplan=base.plan(fresh);freshplan.pop("zone")
        freshplan["module"]={"mode":"shift","base":"house","minutes":-30}
        res=resolve_time_policy(fresh,freshplan)
        self.assertEqual(next(p for p in res["effective"] if p["phase"]=="morgen")["after"],"06:00:00")

    def test_native_safety_window_not_a_phase_shift_and_optional_restriction(self):
        light=dict(self.draft,module={"mode":"shift","base":"house","minutes":-30})
        music=dict(self.draft,module={"mode":"shift","base":"house","minutes":45},
                   exception={"after":"07:00","before":"22:00"})
        before=resolve_time_policy(self.sources,light)
        m=resolve_time_policy(self.sources,music)
        self.assertEqual(m["issues"]["gap_seconds"],9*3600)
        self.assertTrue(m["exception_applied"])
        self.assertEqual(self.get(music,"morgen")["after"],"07:00:00")
        self.assertEqual(resolve_time_policy(self.sources,light),before)
        self.assertFalse(m["write_supported"])
        self.assertFalse(m["configured_inheritance"])
        with self.assertRaises(ValueError):
            resolve_time_policy(self.sources,dict(music,exception={"after":"07:00","before":"07:00"}))

    def test_dst_and_exclusive_cyclic_windows(self):
        by={r["entity_id"]:r for r in self.sources}
        phases=[{"phase":"vormittag","after":base.ref(by["input_datetime.early"]),
            "before":base.ref(by["input_datetime.late"])}]
        d=dict(phases=phases,module={"mode":"shift","base":"house","minutes":15})
        for day,label in (("2027-03-28","nonexistent"),("2027-10-31","repeated")):
            result=resolve_time_policy(self.sources,dict(d,sample_date=day),timezone_name="Europe/Berlin")
            self.assertEqual(result["effective"][0]["after"],"02:30:00")
            self.assertEqual(result["effective"][0]["before"],"03:00:00")
            self.assertEqual([x["kind"] for x in result["issues"]["dst"]],[label])
        with self.assertRaises(ValueError):
            resolve_time_policy(self.sources,dict(d,module={"mode":"shift","base":"zone","minutes":30}))
        self.assertNotIn("vormittag",[p["phase"] for p in self.draft["phases"]])
        d=base.plan(self.sources,True);d["module"]={"mode":"shift","base":"house","minutes":45}
        self.assertEqual(resolve_time_policy(self.sources,d)["issues"]["overlap"],[{"phases":["tag","mittag"],"seconds":5400}])

class DirectOffsetTransport(TestCase):
    def test_four_module_offsets_and_hypothetical_house_change_remain_separate(self):
        case=base.Transport();case.setUp();self.addCleanup(case.doCleanups)
        policy=base.plan(case.sources)
        policy.pop("zone")
        policy["house_bounds"]={"morgen":{"after":"06:30","before":"09:00"},
                                "nacht":{"after":"00:00","before":"06:30"}}
        expected={"light":(-30,"06:00:00"),"mood":(45,"07:15:00"),
                  "presence":(0,"06:30:00"),"climate":(0,"06:30:00")}
        for mod,(shift,after) in expected.items():
            body=dict(case.body,module=mod,draft=dict(policy,module={"mode":"shift","base":"house","minutes":shift}))
            reply=case.case.request("/zone-services",body)
            self.assertEqual(reply["status"],"time_policy")
            self.assertEqual(reply["shift_minutes"],shift)
            phase=next(p for p in reply["effective"] if p["phase"]=="morgen")
            self.assertEqual(phase["after"],after);self.assertEqual(phase["source_refs"],[policy["phases"][1]["member_id"]])
            self.assertFalse(reply["write_supported"])
        self.assertEqual(case.case.client.rules,case.before)
        self.assertEqual(case.case.client.writes,[])
        self.assertNotIn(base.USER,case.case.app.plans)

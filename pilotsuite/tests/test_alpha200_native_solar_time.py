"""Original solar offsets are not shifted by hypothetical house/module wall-time offsets."""
from tests import test_alpha200_time_policy as base
from unittest import TestCase
from copy import deepcopy

class SolarEvidence(TestCase):
    def test_native_solar_gate_and_trigger_are_distinct_from_module_shift(self):
        case=base.Transport();case.setUp();self.addCleanup(case.doCleanups)
        source=case.case.client.rules["automation.evening"]
        source["triggers"]=[{"trigger":"sun","event":"sunrise","offset":"+00:15:00"}]
        source["conditions"]=[{"condition":"sun","before":"sunset","before_offset":"-00:30:00"}]
        original=deepcopy(source)
        snapshot=case.case.request("/snapshot")
        case.body["ref"]=snapshot["layout_ref"]
        draft=base.plan(snapshot["rows"]["time_sources"])
        draft["module"]={"mode":"shift","base":"house","minutes":-30}
        result=case.case.request("/zone-services",dict(case.body,module="light",draft=draft))
        self.assertEqual(result["status"],"time_policy")
        self.assertEqual(result["shift_minutes"],-30)
        rules=[r for r in result["native_rule_evidence"] if r["rule_id"]=="automation.evening"]
        self.assertEqual(len(rules),1)
        paths={x["solar_kind"]:x for x in rules[0]["paths"]}
        self.assertEqual(paths["trigger"]["solar_event"],"sunrise")
        self.assertEqual(paths["trigger"]["solar_offset"],"+00:15:00")
        self.assertEqual(paths["condition"]["solar_bounds"]["before"],{"event":"sunset","offset":"-00:30:00"})
        self.assertTrue(all(x["offset_scope"]=="native-branch-only" for x in paths.values()))
        self.assertEqual(source,original)
        self.assertEqual(case.case.client.writes,[])
        # Repeated module preview and a later house-phase draft preserve the
        # exact native sunset offset, not -60 min from a duplicated shift.
        draft["house_bounds"]={"morgen":{"after":"06:30","before":"09:00"}}
        again=case.case.request("/zone-services",dict(case.body,module="light",draft=draft))
        self.assertEqual(again["native_rule_evidence"],result["native_rule_evidence"])
        self.assertFalse(again["write_supported"])

    def test_unsupported_solar_offset_is_not_guessed(self):
        case=base.Transport();case.setUp();self.addCleanup(case.doCleanups)
        source=case.case.client.rules["automation.evening"]
        source["conditions"]=[{"condition":"sun","before":"sunset","before_offset":"{{ guessed }}"}]
        snapshot=case.case.request("/snapshot")
        rules=[r for r in snapshot["rows"]["native_time_rules"] if r["rule_id"]=="automation.evening"]
        self.assertEqual(len(rules),1)
        self.assertTrue(rules[0]["partial"])
        self.assertNotIn("solar_bounds",rules[0]["paths"][0])
        self.assertEqual(case.case.client.writes,[])

    def test_domain_native_trigger_variants_and_clock_at(self):
        case=base.Transport();case.setUp();self.addCleanup(case.doCleanups)
        source=case.case.client.rules["automation.evening"]
        source["triggers"]=[
          {"trigger":"sun.sunset","options":{"offset":{"minutes":-30}}},
          {"trigger":"sun.sunrise","options":{"offset":"+00:15:00"}},
          {"trigger":"sun.dusk","options":{"type":"civil"}},
          {"trigger":"sun.elevation_crossed_threshold","options":{"elevation":1}},
          {"trigger":"time","at":["07:30","input_datetime.start"]},
          {"trigger":"time","at":"{{ invalid }}"}]
        snapshot=case.case.request("/snapshot")
        rules=[r for r in snapshot["rows"]["native_time_rules"] if r["rule_id"]=="automation.evening"]
        self.assertEqual(len(rules),1)
        self.assertTrue(rules[0]["partial"])
        solar=[x for x in rules[0]["paths"] if x["kind"]=="solar"]
        self.assertEqual([x.get("solar_offset") for x in solar],["-00:30:00","+00:15:00",None,None])
        self.assertEqual([x.get("solar_event") for x in solar],["sunset","sunrise",None,None])
        native=[x for x in rules[0]["paths"] if x["kind"]=="time-trigger"]
        self.assertEqual(native[0]["times"][0],{"clock":"07:30:00"})
        self.assertEqual(native[0]["times"][1]["entity_id"],"input_datetime.start")
        self.assertEqual(native[1]["qualified"],False)
        self.assertEqual(case.case.client.writes,[])

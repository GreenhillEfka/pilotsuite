import unittest
from dataclasses import replace
from pilotsuite.core.habitus_native_preview import LiteralArrivalScope, preview_new_light_rule

ZONE=frozenset({"binary_sensor.present","binary_sensor.dark","light.a","light.b"})
PATTERN={"status":"proposal","context":"trusted-cohort-1","targets":["light.b","light.a"]}
SCOPE=LiteralArrivalScope("trusted-cohort-1","binary_sensor.present",(("binary_sensor.dark","on"),),True)


class NativePreviewTest(unittest.TestCase):
    def test_native_shape_keeps_actual_guard_and_is_never_an_apply(self):
        result=preview_new_light_rule(PATTERN,SCOPE,readable_zone_entities=ZONE,controllable_zone_lights=ZONE)
        self.assertEqual(result["status"],"preview")
        self.assertFalse(result["apply_supported"])
        self.assertEqual(result["definition"]["triggers"][0]["from"],"off")
        self.assertEqual(result["definition"]["conditions"],[{"condition":"state","entity_id":"binary_sensor.dark","state":"on"}])
        self.assertEqual(result["definition"]["actions"],[{"action":"light.turn_on","target":{"entity_id":["light.a","light.b"]}}])
        self.assertNotIn("id",result["definition"])

    def test_block_conflicts_unverified_guard_or_membership(self):
        cases=[(dict(PATTERN,status="already_covered"),SCOPE,ZONE,ZONE),
               (dict(PATTERN,status="possible_conflict"),SCOPE,ZONE,ZONE),
               (dict(PATTERN,context="other"),SCOPE,ZONE,ZONE),
               (PATTERN,replace(SCOPE,complete=False),ZONE,ZONE),
               (PATTERN,SCOPE,ZONE-{"binary_sensor.dark"},ZONE),
               (PATTERN,SCOPE,ZONE-{"light.b"},ZONE),
               (PATTERN,SCOPE,ZONE,ZONE-{"light.b"}),
               (PATTERN,replace(SCOPE,guards=(("binary_sensor.present","off"),)),ZONE,ZONE),
               (dict(PATTERN,targets=["light.a","light.a"]),SCOPE,ZONE,ZONE)]
        for pattern,scope,readable,controllable in cases:
            with self.subTest(pattern=pattern,scope=scope,readable=readable,controllable=controllable):
                self.assertEqual(preview_new_light_rule(pattern,scope,readable_zone_entities=readable,
                                 controllable_zone_lights=controllable),
                                 {"status":"unavailable","apply_supported":False})

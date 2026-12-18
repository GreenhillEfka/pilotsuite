import unittest
from pilotsuite.domain.zone_light_policy import decide


class PolicyTest(unittest.TestCase):
    def decision(self, **args):
        defaults=dict(event='entry',present=True,dynamic=True,mood=False,override=False,target=80,coverage=40)
        return decide(**(defaults|args))

    def test_existing_off_switch_keeps_entry_independent_of_brightness(self):
        for coverage in (None,0,100):
            self.assertEqual(self.decision(dynamic=False,coverage=coverage).base,'on')
            self.assertEqual(self.decision(dynamic=False,coverage=coverage,event='became_dark').base,'keep')

    def test_mood_cannot_trigger_base_and_manual_scene_has_priority(self):
        self.assertTrue(self.decision(mood=True).accents)
        self.assertFalse(self.decision(mood=True,coverage=80).accents)
        self.assertEqual(self.decision(mood=True,override=True).base,'keep')
        self.assertFalse(self.decision(mood=True,override=None).accents)
        self.assertEqual(self.decision(present=False).base,'keep')

    def test_delayed_darkening_and_existing_fallback_are_explicit(self):
        self.assertEqual(self.decision(event='became_dark',supports_ramp=True).base,'ramp')
        self.assertEqual(self.decision(event='became_dark').base,'on')
        self.assertEqual(self.decision(coverage=None,fallback=True).base,'on')
        self.assertEqual(self.decision(coverage=None).reason,'brightness_unknown')
        self.assertEqual(self.decision(coverage=True,fallback=False).reason,'zone_fallback_bright')

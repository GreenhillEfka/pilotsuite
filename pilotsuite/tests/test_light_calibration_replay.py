from dataclasses import replace
import unittest
from pilotsuite.domain.light_calibration_replay import Sample,compare

ROW=Sample('entry',True,True,False,69,82,True,True,'cal-a')


class ComparisonTest(unittest.TestCase):
    def compare_rows(self,*rows):
        return compare(rows,profile_revision='cal-a',old_lux=70,new_target=80)

    def test_exact_boundaries_and_disagreement_in_both_directions(self):
        outcome=self.compare_rows(ROW,replace(ROW,raw_lux=70,coverage_percent=79),
            replace(ROW,coverage_percent=79,event='became_dark'),
            replace(ROW,raw_lux=70,coverage_percent=80))
        self.assertEqual(outcome['counts'],{'new_starts_less_often':1,'new_starts_more_often':1,'same_keep':1,'same_on':1})
        self.assertEqual(outcome['comparable'],4)
        self.assertFalse(outcome['migration_authorized'])

    def test_incomplete_observations_do_not_count_as_agreement(self):
        outcome=self.compare_rows(replace(ROW,dynamic=False),replace(ROW,override=True),
            replace(ROW,sensor_fresh=False),replace(ROW,self_light_excluded=None),
            replace(ROW,coverage_percent=None),replace(ROW,profile_revision='cal-old'),replace(ROW,event='save'))
        self.assertEqual(outcome['comparable'],0)
        self.assertEqual(outcome['counts'],{'dynamic_inactive_or_unknown':1,'manual_scene_or_unknown':1,
            'profile_unverified':1,'reading_missing':1,'sensor_not_comparable':2,'unsupported_event':1})
        self.assertFalse(outcome['migration_authorized'])

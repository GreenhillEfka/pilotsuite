import importlib
import unittest

from test_afterrun_review import package

mod=importlib.import_module(package.__name__+".afterrun_nearby")
Case=mod.EligibleInterval


class NearbyExamples(unittest.TestCase):
    def compare(self,rows,**kw):
        return mod.compare_nearby_caps(rows,**(dict(baseline=5,maximum=11,occupied_step_minutes=3,extra_per_step=2)|kw))

    def test_fixed_five_variants_with_same_calibrated_intervals(self):
        rows=[Case(900,660,None,900),Case(900,660,640,640),Case(50,300,50,50)]
        report=self.compare(rows)
        self.assertEqual([x["minutes"] for x in report["variants"]],[9,10,11,12,13])
        self.assertEqual(report["cases"],3)
        self.assertEqual(report["returns"],2)
        self.assertEqual([x["covered_returns"] for x in report["variants"]],[1,1,2,2,2])
        self.assertIsNone(report["suggested_minutes"])
        self.assertFalse(report["execution_available"])
        self.assertEqual(report["example"]["return_within_window_seconds"],640)
        self.assertNotIn("timestamp",report["example"])

    def test_never_extrapolate_unobserved_or_uncalibrated_intervals(self):
        self.assertIsNone(self.compare([Case(900,670,None,900),Case(900,660,None,600),Case(900,660,600,300)]))
        report=self.compare([Case(120,300,None,900)],maximum=5)
        self.assertEqual([x["minutes"] for x in report["variants"]],[5,6,7])
        self.assertIsNone(report["suggested_minutes"])

    def test_small_index_difference_does_not_propose_change(self):
        report=self.compare([Case(1000,660,None,1000)]*3+[Case(50,300,100,100)]*100)
        self.assertIsNone(report["suggested_minutes"])

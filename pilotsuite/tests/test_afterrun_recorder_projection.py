import importlib
import unittest

from test_afterrun_review import package

mod=importlib.import_module(package.__name__+".afterrun_recorder_projection")
P=mod.RecorderPoint


class RecorderIndicativeTest(unittest.TestCase):
    def compare(self,**replace):
        args=dict(start=0,end=2000,discontinuities=[],
            source=[P(0,"off"),P(100,"on"),P(1000,"off"),P(1690,"on")],
            timer=[P(0,"idle"),P(1001,"active",660),P(1661,"idle")],guard=[P(0,"clear")],
            values=dict(baseline=5,maximum=11,occupied_step_minutes=3,extra_per_step=2,
                        configurable_min=5,configurable_max=25))
        return mod.project_recorder_caps(**(args|replace))

    def test_same_cases_and_indicative_only(self):
        report=self.compare()
        self.assertEqual(report["status"],"indicative_preview")
        self.assertEqual(report["cases"],1)
        self.assertEqual([row["minutes"] for row in report["variants"]],[9,10,11,12,13])
        self.assertEqual([row["missed_returns"] for row in report["variants"]],[1,1,1,0,0])
        self.assertIsNone(report["suggested_minutes"])
        self.assertFalse(report["execution_available"])

    def test_known_gaps_interventions_and_uncalibrated_cases_excluded(self):
        for inputs in (dict(discontinuities=[1200]),dict(guard=[P(0,"clear"),P(1690,"blocked")]),
            dict(timer=[P(0,"idle"),P(1001,"active",600),P(1601,"idle")]),
            dict(timer=[P(0,"idle"),P(1001,"active",660),P(1200,"idle")]),
            dict(timer=[P(0,"idle"),P(1001,"active",660)]),
            dict(source=[P(0,"off"),P(100,"on"),P(1000,"off"),P(1550,"unknown")]),
            dict(source=[P(0,"off"),P(100,"on"),P(1000,"off")],end=1750)):
            with self.subTest(inputs=inputs):
                self.assertEqual(self.compare(**inputs)["status"],"insufficient_evidence")
        self.assertIsNone(self.compare(timer=[P(0,"idle"),P(1001,"active",660),P(1001,"idle")]))

"""Synthetic producer fixture; no installed or household Home Assistant needed."""
import unittest
from custom_components.pilotsuite_single_action.arrival_observation import (
    ArrivalObservation, Change, Episode, Scope,
)

ANCHOR = "binary_sensor.fixture_presence"
LIGHT = "light.fixture_lamp"
SCOPE = Scope("admin", "session", "revision", ANCHOR, (LIGHT,))


class CollectorTests(unittest.TestCase):
    def begin(self, *, opt=True, race=False):
        self.now, self.allowed = 0, True
        self.subscription = None
        self.stops = 0

        def subscribe(keys, callback):
            self.assertEqual(keys, (ANCHOR, LIGHT))
            self.subscription = callback
            if race:
                callback(Change(ANCHOR, "off", "on"))
            def stop():
                self.stops += 1
            return stop

        def baseline(keys):
            self.assertIsNotNone(self.subscription)
            return dict.fromkeys(keys, "off")

        return ArrivalObservation(SCOPE, opted_in=opt, clock=lambda: self.now,
                                  lease=lambda scope: self.allowed and scope == SCOPE,
                                  subscribe=subscribe, baseline=baseline, seconds=100,
                                  outcome_seconds=10)

    def send(self, time, entity, before, after, origin="unknown"):
        self.now = time
        self.subscription(Change(entity, before, after, origin))

    def finish(self, observation, covered=True):
        self.now = 100
        return observation.finish(coverage=lambda scope, end: covered and scope == SCOPE and end == 100)

    def test_exact_positive_and_negative_complete_episodes_once(self):
        session = self.begin()
        self.send(5, ANCHOR, "off", "on")
        self.send(8, LIGHT, "off", "on", "manual")
        self.send(25, ANCHOR, "on", "off")
        self.send(27, LIGHT, "on", "off")
        self.send(35, ANCHOR, "off", "on")
        self.send(60, ANCHOR, "on", "off")
        self.assertEqual(self.finish(session), (Episode((LIGHT,)), Episode(())))
        self.assertIsNone(self.finish(session))
        self.assertEqual(self.stops, 1)

    def test_no_opt_in_no_subscription_and_coherent_cut_required(self):
        self.assertIsNone(self.finish(self.begin(opt=False)))
        self.assertIsNone(self.subscription)
        self.assertIsNone(self.finish(self.begin(race=True)))
        self.assertEqual(self.stops, 1)

    def test_no_coverage_no_negative(self):
        session = self.begin()
        self.send(20, ANCHOR, "off", "on")
        self.assertIsNone(self.finish(session, covered=False))
        self.assertEqual(self.stops, 1)

    def test_revoke_or_gap_or_unproven_origin_never_returns_evidence(self):
        for fault in ("revoked", "gap", "unknown", "conflict", "short_stay", "already_on"):
            with self.subTest(fault=fault):
                session = self.begin()
                if fault == "already_on":
                    self.send(10, LIGHT, "off", "on", "manual")
                self.send(20, ANCHOR, "off", "on")
                if fault == "revoked":
                    self.allowed = False
                elif fault == "gap":
                    self.subscription(None)
                elif fault == "unknown":
                    self.send(22, LIGHT, "off", "on")
                elif fault == "conflict":
                    self.send(22, LIGHT, "on", "off", "manual")
                elif fault == "short_stay":
                    self.send(22, ANCHOR, "on", "off")
                self.assertIsNone(self.finish(session))
                self.assertEqual(self.stops, 1)


if __name__ == "__main__":
    unittest.main()

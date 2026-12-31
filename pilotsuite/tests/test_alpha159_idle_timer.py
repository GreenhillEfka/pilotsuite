"""Synthetic timer state projection only."""
import unittest
from ha_user_data import narrow


class IdleDuration(unittest.TestCase):
    def projected(self, state="idle", duration="0:05:00", platform="timer", **extra):
        anchor, timer = "binary_sensor.local", "timer.local"
        rows = dict(areas=[], devices=[], labels=[dict(label_id=k) for k in ("room", "habitus_zone")],
                    entities=[dict(entity_id=anchor, id="a"*32, labels=["habitus_zone", "room"],
                                   hidden_by=None, disabled_by=None),
                              dict(entity_id=timer, id="b"*32, labels=["room"], platform=platform,
                                   hidden_by=None, disabled_by=None)],
                    states=[dict(entity_id=anchor, state="off", attributes={"device_class":"occupancy"}),
                            dict(entity_id=timer, state=state, attributes=dict(duration=duration, **extra))])
        return narrow(rows, "habitus_zone")["states"][1]["attributes"]

    def test_idle_only(self):
        self.assertEqual(self.projected(last_transition="finished"),
                         {"duration":"0:05:00", "last_transition":"finished"})
        self.assertEqual(self.projected(duration="1:01:00"), {"duration":"1:01:00"})
        for options in (dict(duration=None), dict(duration="0:05:01"), dict(duration="0:00:00"),
                        dict(duration="0:60:00"), dict(state="active"), dict(state="paused"),
                        dict(remaining="0:05:00"), dict(finishes_at="later"), dict(restored=True),
                        dict(assumed_state=True), dict(platform="other")):
            with self.subTest(options=options):
                self.assertNotIn("duration", self.projected(**options))

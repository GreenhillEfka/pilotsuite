"""Fictional HA reports, using the ordinary directly labelled App snapshot."""
import json
import unittest

from ha_user_data import narrow
from tests.new_domain.test_ha_user_data import sample


class CardReadings(unittest.TestCase):
    def detail(self, entity, state, **attrs):
        data = sample()
        data["entities"].append(dict(data["entities"][1], entity_id=entity, id="4"*32))
        data["states"].append(dict(entity_id=entity, state=state, attributes=attrs))
        report = narrow(data, "habitus_zone")
        self.assertNotIn("omit-me", json.dumps(report, allow_nan=False))
        return report["states"][-1]["attributes"]

    def test_player_details_are_local_to_the_player(self):
        own = dict(media_title="Abend", source="Radio", volume_level=0, is_volume_muted=False)
        self.assertEqual(self.detail("media_player.a", "playing", **own, group_members=["omit-me"],
                                     media_content_id="omit-me", temperature=12), own)
        self.assertEqual(self.detail("light.a", "on", **own, brightness=1), {"brightness": 1})
        self.assertEqual(self.detail("media_player.a", "paused", media_title={"key": "omit-me"},
                                     source=["omit-me"], is_volume_muted=1, volume_level=True), {})

    def test_source_is_a_display_name_not_an_address(self):
        for value in ["https://omit-me.invalid/audio", "x-rincon:omit-me", "radio.invalid",
                      "192.0.2.1", "user@example.invalid", "/media/file", "a"*161, "  ", "TV\n"]:
            self.assertEqual(self.detail("media_player.a", "playing", source=value), {})
        self.assertEqual(self.detail("media_player.a", "paused", source="  Line-In (Küche)  "),
                         {"source":"Line-In (Küche)"})

    def test_climate_capability_unit_and_state_share_one_row(self):
        own = dict(current_temperature=0, temperature_unit="°F", temperature=67.5, hvac_action="idle")
        self.assertEqual(self.detail("climate.a", "heat", **own, source="omit-me"), own)
        pair = dict(temperature_unit="°C", target_temp_low=18, target_temp_high=21)
        self.assertEqual(self.detail("climate.a", "heat_cool", **pair), pair)
        self.assertEqual(self.detail("climate.a", "heat", current_temperature=True, temperature=float("inf")), {})

    def test_stale_details_do_not_leave_the_projection(self):
        for state in ("unknown", "unavailable", "standby", "off"):
            self.assertEqual(self.detail("media_player.a", state, media_title="omit-me", volume_level=0), {})
            self.assertEqual(self.detail("climate.a", state, temperature_unit="°F", current_temperature=61), {})
        for marker in ("restored", "assumed_state"):
            for flag in (True, None, 0, ""):
                flags = {marker: flag}
                self.assertEqual(self.detail("media_player.a", "playing", media_title="omit-me", **flags), flags)
                self.assertEqual(self.detail("climate.a", "heat", temperature_unit="°C", **flags), flags)

    def test_timer_only_reports_its_own_state_specific_facts(self):
        stamp = "2026-12-30T16:47:03+01:00"
        # HA keeps the start/resume duration on an active timer. It is not a countdown.
        self.assertEqual(self.detail("timer.a", "active", finishes_at=stamp, remaining="0:02:00",
                                     last_transition="started", rule="omit-me"), {"finishes_at": stamp})
        self.assertEqual(self.detail("timer.a", "paused", remaining="0:00:47", duration="0:02:00"),
                         {"remaining": "0:00:47"})
        self.assertEqual(self.detail("timer.a", "idle", last_transition="finished", finished_at="omit-me"),
                         {"last_transition": "finished"})
        self.assertEqual(self.detail("timer.a", "idle", last_transition="cancelled"),
                         {"last_transition": "cancelled"})
        self.assertEqual(self.detail("sensor.a", "active", finishes_at=stamp, remaining="0:02:00"), {})

    def test_timer_uncertainty_never_supplies_a_deadline_or_completion(self):
        stamp = "2026-12-30T15:47:03Z"
        for state in ("unknown", "unavailable", "finished"):
            self.assertEqual(self.detail("timer.a", state, last_transition="finished", finishes_at=stamp), {})
        for flag in ("assumed_state", "restored"):
            self.assertEqual(self.detail("timer.a", "active", finishes_at=stamp, **{flag: True}), {flag: True})
        for remaining in ("-1:00:00", "0:66:01", "0:00:60", "0:03:00", 0, {"seconds": 1}):
            self.assertEqual(self.detail("timer.a", "paused", remaining=remaining, duration="0:02:00"), {})
        self.assertEqual(self.detail("timer.a", "paused", remaining="0:00:31", finishes_at=stamp), {})
        self.assertEqual(self.detail("timer.a", "active", finishes_at=stamp[:-1]), {})
        self.assertEqual(self.detail("timer.a", "idle", last_transition="finished", remaining="0:01:00"), {})

"""One fictional climate target via the installed gateway; no HA, network or devices."""
import json
import unittest

from tests import test_alpha149_events as events


class ThermostatSetpoint(unittest.TestCase):
    def setUp(self):
        c = self.case = events.EventRevision()
        self.addCleanup(c.doCleanups)
        c.setUp()
        self.client = c.client
        self.call = c.request
        self.eid = "climate.thermo"
        self.row = c.add_member(self.eid, "b", "heat", dict(
            current_temperature=17.8, temperature_unit="°C", temperature=21, min_temp=5, max_temp=30,
            target_temp_step=0.5, supported_features=1), device="d"*32)
        self.attrs = self.row["attributes"]
        self.entry = c.client.home["entities"][-1]
        self.service = {"target": {}, "fields": {"temperature": {}}}
        self.client.services["climate"] = {"set_temperature": self.service}
        self.selection = dict(label_id="Flur", zone_id="ha-zone-"+events.stock.USER,
                              member_id="registry:"+"b"*32, entity_id=self.eid)
        self.action = dict(action="climate.set_temperature", target={"entity_id": self.eid},
                           data={"temperature": 21.5})
        self.reload()

    def reload(self):
        layout = self.call("/snapshot")
        self.assertEqual(layout["status"], "supplied")
        self.assertNotIn("_thermostats", layout["rows"])
        self.selection["ref"] = layout["layout_ref"]

    def preview(self):
        return self.call("/preview", dict(module_climate=self.selection, action=self.action))

    def ticket(self):
        plan = self.preview()
        self.assertEqual(plan["status"], "preview", plan)
        self.assertEqual(plan["action"], self.action)
        self.assertEqual(plan["module_climate"], self.selection)
        self.assertEqual(self.client.writes, [])
        return dict(ticket=plan["ticket"], action=self.action)

    def simulate(self, effect):
        send = self.client.send

        def respond(raw):
            send(raw)
            if json.loads(raw)["type"] == "call_service":
                effect()

        self.client.send = respond

    def reported(self, target=21.5):
        self.row["last_updated"] = "2026-01-01T10:01:00+01:00"
        self.attrs["temperature"] = target

    def test_exact_thermostat_ticket_once_and_new_report_not_room_reading(self):
        self.case.add_member("climate.thermo_2", "c", "heat", dict(self.attrs), device="e"*32)
        self.reload()
        profile = self.call("/catalog", {})["entities"][self.eid]["thermostat"]
        self.assertEqual(profile, dict(mode="heat", unit="°C", min=5, max=30, step=0.5, target=21))
        self.assertEqual(self.preview()["thermostat"], profile)
        request = self.ticket()
        self.simulate(self.reported)
        out = self.call("/execute", request)
        self.assertEqual(out["status"], "completed")
        self.assertEqual(out["observed"]["thermostat"], dict(profile, target=21.5))
        self.assertEqual(out["observed"]["member"], self.selection["member_id"])
        self.assertEqual(self.call("/execute", request)["status"], "expired")
        self.assertEqual(len(self.client.writes), 1)
        cmd = self.client.writes[0]
        self.assertEqual(cmd["domain"], "climate")
        self.assertEqual(cmd["service"], "set_temperature")
        self.assertEqual(cmd["target"], {"entity_id": self.eid})
        self.assertEqual(cmd["service_data"], {"temperature": 21.5})
        self.assertEqual(self.attrs["current_temperature"], 17.8)

    def test_temperature_and_only_one_target_in_bounds_on_native_grid(self):
        for value in (True, "21.5", None, 4.5, 30.5, 21, 21.25, 21.499999999999996):
            with self.subTest(value=value):
                self.action["data"]["temperature"] = value
                self.assertEqual(self.preview()["status"], "invalid_request")
        for value in (5, 30):
            self.action["data"]["temperature"] = value
            self.ticket()
        for bad in (dict(target={"entity_id": [self.eid]}), dict(target={"entity_id": "climate.other"}),
                    dict(target={"area_id": "Flur"}), dict(action="climate.turn_on"),
                    dict(data={"temperature": 20, "hvac_mode": "cool"})):
            with self.subTest(bad=bad):
                res = self.call("/preview", dict(module_climate=self.selection, action=dict(self.action, **bad)))
                self.assertEqual(res["status"], "invalid_request")
        self.assertEqual(self.client.writes, [])

    def test_fahrenheit_and_decimal_grid_are_never_converted_or_rounded(self):
        self.attrs.update(temperature_unit="°F", temperature=65.2, min_temp=32, max_temp=92, target_temp_step=0.1)
        self.row["state"] = "cool"
        self.reload()
        self.action["data"]["temperature"] = 65.3
        self.assertEqual(self.preview()["thermostat"]["unit"], "°F")
        self.simulate(lambda: self.reported(target=65.3))
        self.assertEqual(self.call("/execute", self.ticket())["observed"]["thermostat"]["target"], 65.3)
        self.assertEqual(self.client.writes[0]["service_data"], {"temperature": 65.3})

    def test_missing_ambiguous_units_step_bounds_features_or_range_never_default(self):
        original = dict(self.attrs)
        for change in (dict(temperature_unit=None), dict(unit_of_measurement="°F"),
                       dict(target_temp_step=None), dict(target_temp_step=0), dict(target_temp_step=True),
                       dict(min_temp=None), dict(max_temp=0), dict(target_temp_high=21),
                       dict(target_temp_low=20), dict(entity_id=[self.eid]), dict(temperature=False),
                       dict(temperature=21.1), dict(supported_features=0), dict(supported_features=2),
                       dict(supported_features=3), dict(supported_features=True),
                       dict(assumed_state=True), dict(restored=True)):
            with self.subTest(change=change):
                self.row["attributes"] = dict(original, **change)
                self.reload()
                self.assertNotIn("thermostat", self.call("/catalog", {})["entities"][self.eid])
                self.assertNotEqual(self.preview()["status"], "preview")
        self.assertEqual(self.client.writes, [])

    def test_unsupported_states_missing_device_and_groups_do_not_infer_a_single_target(self):
        for state in ("unknown", "unavailable", "off", "heat_cool", "fan_only"):
            with self.subTest(state=state):
                self.row["state"] = state
                self.reload()
                self.assertNotEqual(self.preview()["status"], "preview")
        self.row["state"] = "heat"
        for change in (dict(device_id=None), dict(platform="group"), dict(platform="template")):
            with self.subTest(change=change):
                old = dict(self.entry)
                self.entry.update(change)
                self.reload()
                self.assertNotEqual(self.preview()["status"], "preview")
                self.entry.update(old)
        self.assertEqual(self.client.writes, [])

    def test_wrong_zone_member_ref_or_mismatched_selection_has_no_direct_mode(self):
        for change in (dict(label_id="Other"), dict(member_id="registry:"+"a"*32),
                       dict(zone_id="other"), dict(ref="different"), dict(device_id="d"*32)):
            with self.subTest(change=change):
                bad = dict(self.selection, **change)
                self.assertNotEqual(self.call("/preview", dict(module_climate=bad, action=self.action))["status"], "preview")
        self.assertNotEqual(self.call("/execute", dict(direct=self.selection, state="heat", action=self.action))["status"], "completed")
        self.assertEqual(self.client.writes, [])

    def test_changed_device_or_limits_at_preview_and_confirmation(self):
        for target, change in ((self.attrs, dict(temperature=20)), (self.attrs, dict(temperature_unit="°F")),
                               (self.attrs, dict(target_temp_step=0.25)), (self.attrs, dict(min_temp=4)),
                               (self.attrs, dict(max_temp=31)), (self.row, dict(state="auto")),
                               (self.row, dict(state="off")), (self.entry, dict(device_id="e"*32)),
                               (self.entry, dict(id="c"*32)), (self.entry, dict(labels=[]))):
            with self.subTest(change=change):
                old = dict(target)
                request = self.ticket()
                target.update(change)
                self.assertNotEqual(self.call("/execute", request)["status"], "completed")
                self.assertNotEqual(self.preview()["status"], "preview")
                target.update(old)
        self.assertEqual(self.client.writes, [])

    def test_authority_service_and_stale_layout_checked_again_before_confirmation(self):
        request = self.ticket()
        self.reload()
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        request = self.ticket()
        self.service["fields"] = {}
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.assertNotEqual(self.preview()["status"], "preview")
        self.service["fields"] = {"temperature": {}}
        request = self.ticket()
        self.client.users[0].update(is_owner=False, group_ids=["system-admin"])
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.assertNotEqual(self.preview()["status"], "preview")
        self.assertEqual(self.client.writes, [])

    def test_same_timestamp_is_not_a_new_report_even_when_value_matches(self):
        request = self.ticket()
        self.simulate(lambda: self.attrs.update(temperature=21.5))
        self.assertEqual(self.call("/execute", request), {"status":"completed"})
        self.assertEqual(len(self.client.writes), 1)

    def test_newer_other_value_reported_as_is(self):
        self.simulate(lambda: self.reported(20.5))
        out = self.call("/execute", self.ticket())
        self.assertEqual(out["observed"]["thermostat"]["target"], 20.5)
        self.assertEqual(len(self.client.writes), 1)

    def test_newer_report_from_replacement_not_a_receipt(self):
        def changed():
            self.reported()
            self.entry["device_id"] = "e"*32

        self.simulate(changed)
        self.assertEqual(self.call("/execute", self.ticket()), {"status":"completed"})
        self.assertEqual(len(self.client.writes), 1)

    def test_mode_change_during_service_no_receipt(self):
        def changed():
            self.reported()
            self.row["state"] = "cool"

        self.simulate(changed)
        self.assertEqual(self.call("/execute", self.ticket()), {"status":"completed"})
        self.assertEqual(len(self.client.writes), 1)

    def test_lost_owner_during_service_no_receipt(self):
        def changed():
            self.reported()
            self.client.users[0]["is_active"] = False

        self.simulate(changed)
        self.assertEqual(self.call("/execute", self.ticket()), {"status":"completed"})
        self.assertEqual(len(self.client.writes), 1)

    def test_lost_reply_no_retry(self):
        request = self.ticket()
        self.client.failed = True
        self.assertEqual(self.call("/execute", request)["status"], "uncertain")
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.assertEqual(len(self.client.writes), 1)

    def test_one_member_shared_between_two_native_zone_anchors_is_ambiguous(self):
        request = self.ticket()
        self.case.add_member("binary_sensor.other", "f", "off", dict(device_class="occupancy"),
                             labels=["habitus_zone", "unrelated"])
        self.entry["labels"].append("unrelated")
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.reload()
        self.assertNotEqual(self.preview()["status"], "preview")
        self.assertEqual(self.client.writes, [])

    def matter(self, unit="°C"):
        self.attrs.pop("target_temp_step", None)
        self.attrs.update(temperature_unit=unit, supported_features=385, hvac_modes=["off", "heat"])
        if unit == "°F":
            self.attrs.update(temperature=70, current_temperature=69.8, min_temp=41, max_temp=86)
            self.action["data"]["temperature"] = 71
        self.entry["platform"] = "matter"
        self.device = self.client.home["devices"][-1]
        self.config = {"unit_system":{"temperature":unit}, "unrelated":"omit-me"}
        self.config_reads = 0
        send = self.client.send

        def respond(raw):
            message = json.loads(raw)
            if message["type"] == "get_config":
                self.config_reads += 1
                self.client.pending = dict(type="result", success=True, id=message["id"], result=self.config)
                return
            send(raw)

        self.client.send = respond
        self.reload()
        self.assertEqual(self.config_reads, 0)
        self.assertNotIn("thermostat", self.call("/catalog", {})["entities"][self.eid])
        self.assertEqual(self.config_reads, 0)

    def climate_catalog(self):
        return self.call("/catalog", dict(module_climate=self.selection))

    def test_ui_step_only_on_explicit_owner_catalog_and_rechecked_through_receipt(self):
        self.matter()
        control = self.climate_catalog()["entities"][self.eid]["thermostat"]
        self.assertEqual(control, dict(mode="heat", unit="°C", min=5, max=30, target=21,
                                       step=0.5, step_source="ha_ui"))
        self.assertEqual(self.config_reads, 1)
        plan = self.preview()
        self.assertEqual(plan["thermostat"], control)
        self.assertEqual(self.config_reads, 2)
        self.simulate(self.reported)
        out = self.call("/execute", dict(action=self.action, ticket=plan["ticket"]))
        self.assertEqual(out["observed"]["thermostat"], dict(control, target=21.5))
        self.assertEqual(self.config_reads, 4)
        self.assertEqual(self.client.writes[0]["service_data"], {"temperature": 21.5})
        self.assertEqual(len(self.client.writes), 1)

    def test_fahrenheit_ui_step_and_actual_off_grid_disagreement_no_second_command(self):
        self.matter("°F")
        self.action["data"]["temperature"] = 70.5
        self.assertNotEqual(self.preview()["status"], "preview")
        self.action["data"]["temperature"] = 71
        profile = self.climate_catalog()["entities"][self.eid]["thermostat"]
        self.assertEqual((profile["step"], profile["unit"], profile["step_source"]), (1, "°F", "ha_ui"))
        self.simulate(lambda: self.reported(target=70.4))
        request = self.ticket()
        self.assertEqual(self.call("/execute", request)["observed"]["thermostat"]["target"], 70.4)
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.reload()
        self.assertNotEqual(self.preview()["status"], "preview")
        self.assertEqual(len(self.client.writes), 1)

    def test_missing_unknown_or_conflicting_system_unit_never_treated_as_celsius(self):
        self.matter()
        for config in (None, {}, {"unit_system":None}, {"unit_system":{}}, {"unit_system":{"temperature":"°F"}},
                       {"unit_system":{"temperature":"C"}}, {"unit_system":{"temperature":True}}):
            with self.subTest(config=config):
                self.config = config
                self.assertEqual(self.climate_catalog()["status"], "target_changed")
                self.assertNotEqual(self.preview()["status"], "preview")
        self.assertEqual(self.client.writes, [])

    def test_owner_lost_or_foreign_selection_never_reads_system_unit(self):
        self.matter()
        previous = dict(self.selection)
        self.selection["zone_id"] = "other"
        self.assertNotEqual(self.climate_catalog()["status"], "catalog")
        self.selection.update(previous)
        self.client.users[0].update(is_owner=False, group_ids=["system-admin"])
        view = self.climate_catalog()
        self.assertFalse(view["can_execute"])
        self.assertNotIn("thermostat", view["entities"][self.eid])
        self.assertNotEqual(self.preview()["status"], "preview")
        self.assertEqual(self.config_reads, 0)
        self.assertEqual(self.client.writes, [])

    def test_unit_or_native_step_changes_retire_confirmation(self):
        self.matter()
        request = self.ticket()
        self.config["unit_system"]["temperature"] = "°F"
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.config["unit_system"]["temperature"] = "°C"
        request = self.ticket()
        self.attrs["target_temp_step"] = 0.5
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.reload()
        self.assertNotIn("step_source", self.preview()["thermostat"])
        self.assertEqual(self.client.writes, [])

    def test_system_unit_change_during_service_no_receipt(self):
        self.matter()

        def changed():
            self.reported()
            self.config["unit_system"]["temperature"] = "°F"

        self.simulate(changed)
        self.assertEqual(self.call("/execute", self.ticket()), {"status":"completed"})
        self.assertEqual(len(self.client.writes), 1)

    def test_group_annotations_disabled_devices_and_fake_heaters_even_on_matter(self):
        self.matter()
        for row, values in ((self.attrs, dict(group_entities=["climate.thermo", "climate.other"])),
                            (self.attrs, dict(group_entities=[])), (self.attrs, dict(is_group=True)),
                            (self.attrs, dict(entity_id=["climate.thermo"])), (self.attrs, dict(current_temperature=None)),
                            (self.attrs, dict(temperature=None)), (self.attrs, dict(hvac_modes=["cool", "heat", "off"])),
                            (self.attrs, dict(target_temp_step=0)), (self.attrs, dict(target_temp_step=None)),
                            (self.entry, dict(platform="group")), (self.entry, dict(platform="virtual")),
                            (self.entry, dict(disabled_by="user")), (self.entry, dict(hidden_by="integration")),
                            (self.entry, dict(group_entities=["climate.other"])),
                            (self.device, dict(disabled_by="user")), (self.device, dict(hidden_by="user")),
                            (self.device, dict(entry_type="service")), (self.device, dict(is_virtual=True)),
                            (self.device, dict(group_members=["climate.other"]))):
            with self.subTest(values=values):
                request = self.ticket()
                before = dict(row)
                row.update(values)
                self.assertNotEqual(self.call("/execute", request)["status"], "completed")
                self.assertNotEqual(self.preview()["status"], "preview")
                self.assertNotEqual(self.climate_catalog()["status"], "catalog")
                self.reload()
                self.assertNotEqual(self.preview()["status"], "preview")
                row.clear()
                row.update(before)
                self.reload()
        self.assertEqual(self.client.writes, [])

    def test_native_step_also_refuses_group_and_disabled_device(self):
        request = self.ticket()
        self.attrs["group_entities"] = ["climate.other"]
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.attrs.pop("group_entities")
        request = self.ticket()
        self.client.home["devices"][-1]["disabled_by"] = "user"
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.assertEqual(self.client.writes, [])

    def test_device_disabled_during_service_no_receipt(self):
        self.matter()

        def changed():
            self.reported()
            self.device["disabled_by"] = "user"

        self.simulate(changed)
        self.assertEqual(self.call("/execute", self.ticket()), {"status":"completed"})
        self.assertEqual(len(self.client.writes), 1)

    def test_device_replacement_under_same_id_does_not_inherit_the_receipt(self):
        self.matter()

        def changed():
            self.reported()
            self.device["identifiers"] = [["matter", "new-device"]]

        self.simulate(changed)
        self.assertEqual(self.call("/execute", self.ticket()), {"status":"completed"})
        self.assertEqual(len(self.client.writes), 1)

    def test_device_caption_and_nonzonal_label_preserve_the_same_target(self):
        self.matter()
        self.device.update(identifiers=[["matter", "unchanged"]], labels=[])
        self.reload()
        plan = self.ticket()
        self.device.update(name="Heater", name_by_user="Nord", modified_at="new", labels=["unrelated"])
        self.assertEqual(self.climate_catalog()["status"], "catalog")
        self.simulate(self.reported)
        out = self.call("/execute", plan)
        self.assertEqual(out["observed"]["thermostat"]["target"], 21.5)
        self.assertEqual(len(self.client.writes), 1)
        self.assertEqual(self.client.writes[0]["target"], {"entity_id": self.eid})

    def test_device_revisions_other_than_cosmetics_are_still_bound(self):
        self.matter()
        for change in (dict(identifiers=[["matter", "different"]]), dict(connections=[["mac", "different"]]),
                       dict(area_id="elsewhere"), dict(via_device_id="other"), dict(config_entries=["other"]),
                       dict(labels=["unknown"]), dict(labels=["habitus_zone"]),
                       dict(labels=["unrelated", "unrelated"]), dict(labels="unrelated")):
            with self.subTest(change=change):
                request = self.ticket()
                original = dict(self.device)
                self.device.update(name_by_user="Cosmetic", **change)
                self.assertNotEqual(self.climate_catalog()["status"], "catalog")
                self.assertNotEqual(self.call("/execute", request)["status"], "completed")
                self.device.clear()
                self.device.update(original)
        self.assertEqual(self.client.writes, [])

    def test_any_other_zone_from_a_device_label_blocks_catalog_and_confirmation(self):
        self.matter()
        self.device["labels"] = ["unrelated"]
        self.reload()
        request = self.ticket()
        self.case.add_member("binary_sensor.next_zone", "f", "off", dict(device_class="occupancy"),
                             labels=["habitus_zone", "unrelated"])
        self.assertNotEqual(self.climate_catalog()["status"], "catalog")
        self.assertNotEqual(self.call("/execute", request)["status"], "completed")
        self.assertEqual(self.client.writes, [])

    def test_projected_zone_appearing_at_receipt_cannot_confirm_the_old_selection(self):
        self.matter()

        def crossed():
            self.reported()
            self.device["labels"] = ["unrelated"]
            self.case.add_member("binary_sensor.next_zone", "f", "off", dict(device_class="occupancy"),
                                 labels=["habitus_zone", "unrelated"])

        self.simulate(crossed)
        self.assertEqual(self.call("/execute", self.ticket()), {"status":"completed"})
        self.assertEqual(len(self.client.writes), 1)

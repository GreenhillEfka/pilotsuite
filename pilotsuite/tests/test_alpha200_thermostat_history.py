"""One fictional climate recorder sequence; no appliance/network."""
import unittest
import json
from time import time
from unittest.mock import patch
from tests import test_alpha149_events as events
from member_view import climate_series,climate_unit

E="climate.thermo"
W={"start_us":0,"end_us":7200000000}
def r(t,actual,target,**attrs):
    return {"lu":t,"s":"heat","a":{"temperature_unit":"°C","current_temperature":actual,"temperature":target,**attrs}}

class ThermostatHistory(unittest.TestCase):
    def test_native_attributes_at_report_time_not_mode_change(self):
        points=climate_series({E:[r(5,20,21),r(15,20,22),r(20,0,22),r(25,21,99,temperature_unit="°F"),r(30,21,22,restored=True),r(35,21,None,target_temp_low=19,target_temp_high=24)]},E,"°C",W)["samples"]
        self.assertEqual([(x["actual"],x["target"]) for x in points],[(20,21),(20,22),(0,22),(None,None),(None,None),(21,None)])
        self.assertEqual((points[-1]["target_low"],points[-1]["target_high"]),(19,24))
        self.assertEqual(points[1]["timestamp_us"],15000000)
        self.assertEqual(points[1]["mode"],"heat")

    def test_no_foreign_duplicate_or_mode_as_temperature(self):
        same=climate_series({E:[r(10,20,21),r(10,20,22)]},E,"°C",W)
        self.assertEqual(same["samples"][0]["status"],"missing")
        with self.assertRaises(ValueError):climate_series({"climate.other":[]},E,"°C",W)
        self.assertIsNone(climate_unit({"states":[{"entity_id":E,"attributes":{}}]},E))
        self.assertEqual(climate_unit({"states":[{"entity_id":E,"attributes":{"temperature_unit":"°C"}}]},E),"°C")

class ThermostatGateway(unittest.TestCase):
    """Use the installed route and a synthetic HA transport, never a service."""

    def setUp(self):
        c = events.EventRevision()
        c.setUp()
        self.addCleanup(c.doCleanups)
        self.case, self.client = c, c.client
        self.addCleanup(lambda: self.assertEqual(self.client.writes, []))
        attrs = dict(friendly_name="Thermostat", temperature_unit="°C", current_temperature=20, temperature=21)
        self.state = c.add_member(E, "b", "heat", attrs, device="d"*32)
        self.entity = self.client.home["entities"][-1]
        c.add_member("climate.other", "c", "heat", dict(attrs, temperature_unit="°F"))
        c.add_member("climate.remote", "e", "heat", attrs.copy(), labels=["unrelated"])
        self.snapshot = c.request("/snapshot")
        self.request = dict(ref=self.snapshot["layout_ref"], zone_id="ha-zone-"+events.stock.USER,
                            label_id="Flur", member_id="registry:"+"b"*32, entity_id=E)
        self.client.commands.clear()
        instant = time()
        self.client.history = [r(instant-20, 20, 21), r(instant-10, 20, 22)]

    def history(self, query=None, **kw):
        return self.case.request("/history", self.request if query is None else query, **kw)

    def reads(self):
        return [c for c in self.client.commands if c["type"] == "history/history_during_period"]

    def interrupt(self, action):
        send = self.client.send
        def during(raw):
            send(raw)
            if json.loads(raw)["type"] == "history/history_during_period":
                action()
        self.client.send = during

    def test_exact_native_scope_and_two_reports_with_same_mode(self):
        result = self.history()
        self.assertEqual(result["status"], "history_climate")
        self.assertEqual((result["entity_id"], result["unit"]), (E, "°C"))
        self.assertEqual(result["window"]["end_us"] - result["window"]["start_us"], 7200_000_000)
        self.assertEqual([(p["mode"], p["actual"], p["target"]) for p in result["samples"]],
                         [("heat", 20, 21), ("heat", 20, 22)])
        query, = self.reads()
        self.assertEqual(query["entity_ids"], [E])
        for option in ("minimal_response", "no_attributes", "include_start_time_state", "significant_changes_only"):
            self.assertIs(query[option], False)
        self.assertEqual([self.client.commands[i]["type"] for i in (0,-1)], ["config/auth/list"]*2)

    def test_reject_foreign_member_wrong_key_extra_filter_user_and_session_before_read(self):
        for fields in ({"member_id":"registry:"+"c"*32}, {"entity_id":"climate.other"},
                       {"entity_id":"climate.remote", "member_id":"registry:"+"e"*32},
                       {"unit":"°C"}, {"label_id":"other"}, {"ref":"stale"}):
            with self.subTest(fields=fields):
                self.assertEqual(self.history(dict(self.request, **fields)), {"status":"selection_expired"})
        self.assertEqual(self.history(scope=events.stock.PREFIX+"2"), {"status":"selection_expired"})
        self.assertEqual(self.history(user=events.stock.SECOND), {"status":"selection_expired"})
        self.assertFalse(self.reads())

    def test_unit_switch_between_snapshot_and_click_never_reads_or_converts(self):
        self.state["attributes"]["temperature_unit"] = "°F"
        self.assertEqual(self.history(), {"status":"selection_expired"})
        self.assertFalse(self.reads())

    def test_uncertain_or_restored_unit_after_snapshot_withdraws_history(self):
        for fields in ({"unit_of_measurement":"°F"}, {"restored":True}, {"assumed_state":True},
                       {"temperature_unit":None}):
            with self.subTest(fields=fields), patch.dict(self.state["attributes"], fields):
                self.assertEqual(self.history(), {"status":"selection_expired"})
        self.assertFalse(self.reads())

    def test_no_unit_at_snapshot_no_new_unit_borrowed_later(self):
        self.state["attributes"].pop("temperature_unit")
        self.request["ref"] = self.case.request("/snapshot")["layout_ref"]
        self.assertEqual(self.history(), {"status":"history_unavailable"})
        self.state["attributes"]["temperature_unit"] = "°C"
        self.assertEqual(self.history(), {"status":"selection_expired"})
        self.assertFalse(self.reads())

    def test_unit_switch_during_read_discards_response(self):
        self.interrupt(lambda: self.state["attributes"].update(temperature_unit="°F"))
        self.assertEqual(self.history(), {"status":"selection_expired"})
        self.assertEqual(len(self.reads()), 1)

    def test_role_revocation_during_read_discards_response(self):
        self.interrupt(lambda: self.client.users[0].update(is_active=False))
        self.assertEqual(self.history(), {"status":"admin_required"})
        self.assertEqual(len(self.reads()), 1)

    def test_replaced_device_during_read_discards_response(self):
        self.interrupt(lambda: self.entity.update(device_id="f"*32))
        self.assertEqual(self.history(), {"status":"selection_expired"})
        self.assertEqual(len(self.reads()), 1)

    def test_incomplete_or_changed_layout_during_read_discards_response(self):
        self.interrupt(lambda: self.case.send("entity_registry_updated", action="update", entity_id=E))
        self.assertEqual(self.history(), {"status":"selection_expired"})
        self.assertEqual(len(self.reads()), 1)

    def test_foreign_recorder_row_or_overflow_is_not_projected(self):
        self.client.history[0]["entity_id"] = "climate.other"
        self.assertEqual(self.history(), {"status":"history_unavailable"})
        self.client.history = [self.client.history[1]] * 1501
        self.assertEqual(self.history(), {"status":"history_unavailable"})
        self.assertEqual(len(self.reads()), 2)

if __name__=="__main__":unittest.main()

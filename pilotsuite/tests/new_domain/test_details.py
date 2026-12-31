"""Fictional registry and Recorder rows. No sockets or real HA accounts."""
from copy import deepcopy
import json
import unittest
from unittest.mock import patch
if __package__:
    from . import test_ha_user_data as f
else:
    import test_ha_user_data as f
import ha_user_data as ha

NOW = 1_798_765_432
EID = "sensor.temp"
READ = "history/history_during_period"


class Details(unittest.TestCase):
    def setUp(self):
        self.data = f.sample()
        self.data["areas"][0]["labels"] = ["Flur"]
        self.history = {EID: [
            {"lu": NOW-30, "s": "0", "a": {"unit_of_measurement": "°C", "irrelevant": "OMIT"}},
            {"lu": NOW-20, "s": "unknown", "a": {}},
            {"lu": NOW-10, "s": "1.25", "a": {"unit_of_measurement": "°C"}},
        ]}
        self.before = deepcopy(self.data)
        self.queries = []
        self.after = None
        self.case = f.DataTests()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.app = self.case.app
        for stub in [
            patch.object(f, "sample", side_effect=lambda: self.data),
            patch.object(ha.time, "time_ns", return_value=NOW * 1_000_000_000),
        ]:
            stub.start()
            self.addCleanup(stub.stop)
        self.app.finish(f.USER, f.PREFIX, self.case.begin())
        self.view = self.app.snapshot(f.USER)
        self.selection = dict(ref=self.view["layout_ref"], zone_id="ha-zone-"+"1"*32,
                              label_id="Flur", member_id="registry:"+"2"*32, entity_id=EID)
        wire = self.case.wire
        send = wire.send

        def respond(body):
            request = json.loads(body)
            if request["type"] != READ:
                return send(body)
            self.queries.append(request)
            if self.after is not None:
                self.data = self.after
            wire.pending = dict(type="result", success=True, id=request["id"], result=self.history)
        wire.send = respond

    def test_area_selects_label_only_when_unambiguous(self):
        self.data["entities"][0]["labels"].append("unrelated")
        rows = ha.narrow(self.data, "habitus_zone")
        self.assertEqual([x["entity_id"] for x in rows["entities"]], ["binary_sensor.anchor", EID])
        self.assertEqual(rows["entities"][0]["labels"], ["habitus_zone", "Flur"])
        self.data["areas"][0]["labels"].append("unrelated")
        self.assertFalse(ha.narrow(self.data,"habitus_zone")["entities"])

    def test_duplicate_area_identity_or_second_hidden_anchor_fails_closed(self):
        self.data["areas"].append(dict(area_id="test", labels=["Flur"]))
        with self.assertRaises(ha.Problem):
            ha.narrow(self.data,"habitus_zone")
        self.data["areas"].pop()
        self.data["entities"].append(dict(self.data["entities"][0], entity_id="binary_sensor.hidden",
                                           id="4"*32, hidden_by="user"))
        self.assertFalse(ha.narrow(self.data,"habitus_zone")["entities"])

    def test_original_only_after_explicit_selection_without_recorder(self):
        self.assertEqual(self.app.detail(f.USER, self.selection, "original"),
                         {"status":"verified", "entity_id":EID})
        self.assertEqual(self.queries, [])

    def test_single_sensor_two_hours_keep_zero_gaps_and_historical_units(self):
        out = self.app.detail(f.USER,self.selection,"history")
        self.assertEqual(len(self.queries), 1)
        self.assertEqual(self.queries[0]["entity_ids"], [EID])
        for option in ("minimal_response", "no_attributes", "include_start_time_state", "significant_changes_only"):
            self.assertIs(self.queries[0][option], False)
        self.assertEqual(out["window"], dict(start_us=(NOW-7200)*10**6, end_us=NOW*10**6))
        self.assertEqual([r["value"] for r in out["samples"]], [0,None,1.25])
        self.assertEqual([r["status"] for r in out["samples"]], ["recorded","unknown","recorded"])
        self.assertNotIn("OMIT", json.dumps(out))
        self.assertNotIn("coverage",out)

    def test_same_timestamp_conflict_bad_unit_and_unsupported_flags_leave_gaps(self):
        self.history[EID].append({"lu":NOW-10, "s":"2","a":{"unit_of_measurement":"°C"}})
        self.history[EID].append({"lu":NOW-9, "s":"11","a":{"unit_of_measurement":"°F"}})
        self.history[EID].append({"lu":NOW-7, "s":"12","a":{"unit_of_measurement":"°C","assumed_state":0}})
        self.history[EID].append({"lu":NOW-4, "s":"unavailable","a":{}})
        out = self.app.detail(f.USER,self.selection,"history")
        self.assertEqual([x["status"] for x in out["samples"]],
                         ["recorded","unknown","missing","missing","missing","unavailable"])

    def test_unknown_foreign_or_replaced_member_never_opens_or_fetches(self):
        for key in self.selection:
            with self.subTest(key=key),self.assertRaises(ha.Problem):
                self.app.detail(f.USER,{**self.selection,key:"other"},"history")
        self.data["entities"][1]["id"] = "9"*32
        for kind in ("history", "original"):
            with self.assertRaises(ha.Problem):
                self.app.detail(f.USER,self.selection,kind)
        self.assertEqual(self.queries, [])

    def test_lost_membership_before_the_reply_discards_series(self):
        self.after = deepcopy(self.data)
        self.after["entities"][1]["labels"] = []
        with self.assertRaises(ha.Problem):
            self.app.detail(f.USER,self.selection,"history")
        self.assertEqual(len(self.queries),1)


    def _post(self, path, values, form=False):
        handler = f.runtime.create_handler({}, self.app)
        h = handler.__new__(handler)
        body = (f.urlencode(values) if form else json.dumps(values)).encode()
        h.headers = f.Message()
        for k, v in {"Origin": f.ORIGIN, "X-Remote-User-Id": f.USER, "X-Forwarded-Prefix": f.PREFIX,
                     "Content-Type": "application/x-www-form-urlencoded" if form else "application/json",
                     "X-PilotSuite-View":"zones","Content-Length":str(len(body))}.items():
            h.headers[k] = v
        h.path, h.command = path,"POST"
        h.request_version,h.requestline = "HTTP/1.1","POST " + path + " HTTP/1.1"
        h.rfile,h.wfile = f.BytesIO(body),f.BytesIO()
        h.do_POST()
        headers, raw = h.wfile.getvalue().split(b"\r\n\r\n", 1)
        self.assertIn(b"Cache-Control: no-store",headers)
        return headers.decode(),raw

    def test_same_original_request_for_an_embedded_entity_dialog(self):
        headers,body=self._post("/original",self.selection)
        self.assertIn("200 OK",headers)
        self.assertNotIn("Location:",headers)
        self.assertEqual(json.loads(body),{"status":"verified","entity_id":EID})
        for key in ("member_id","entity_id","ref","label_id"):
            headers,raw=self._post("/original",dict(self.selection, **{key:"missing"}))
            self.assertIn("409 Conflict",headers)
            self.assertNotIn("Location:",headers)
            self.assertEqual(json.loads(raw),{"status":"selection_expired"})
        self.assertEqual(self.queries,[])

    def test_handler_opens_current_original_only(self):
        headers,body=self._post("/original",self.selection,True)
        self.assertIn("303 See Other",headers)
        self.assertIn("Location: "+f.ORIGIN+"/?more-info-entity-id="+EID,headers.splitlines())
        self.assertEqual(body,b"")
        for miss in [dict(self.selection,entity_id="sensor.other"),dict(self.selection, ref="expired")]:
            headers,_=self._post("/original",miss,True)
            self.assertIn("Location: ./selection-expired.html",headers)
        self.assertFalse(self.queries)

    def test_handler_saves_only_explicit_slots_and_reads_one_selected_series(self):
        slots=[dict(zone_id=self.selection["zone_id"],label_id="Flur",shape_id="ps-brain-13-v1:R-mid-upper")]
        headers,body=self._post("/layout",dict(ref=self.selection["ref"],slots=slots))
        self.assertIn("200 OK",headers)
        self.assertEqual(json.loads(body)["slots"],slots)
        self.assertFalse(self.queries)
        current_ref=json.loads(body)["layout_ref"]
        self.assertNotEqual(current_ref,self.selection["ref"])
        old,problem=self._post("/history",self.selection)
        self.assertIn("409 Conflict",old)
        self.assertEqual(json.loads(problem)["status"], "selection_expired")
        self.assertFalse(self.queries)
        headers,body=self._post("/history",dict(self.selection,ref=current_ref))
        self.assertIn("200 OK",headers)
        self.assertEqual(json.loads(body)["samples"][0]["value"],0)
        self.assertEqual(len(self.queries),1)

"""On-demand zone destinations through the real Ingress handler and a fictional HA."""
import json
import unittest

if __package__:
    from . import test_app_access as app, test_zone_destinations as zones
else:
    import test_app_access as app, test_zone_destinations as zones


class ZoneServices(unittest.TestCase):
    setUp = app.AppAccess.setUp
    request = app.AppAccess.request

    def prepare(self):
        snap = self.request("/snapshot")
        zid, tag = next(iter(self.app.layouts[app.USER].allowed))
        self.payload = dict(ref=snap["layout_ref"], zone_id=zid, label_id=tag, mode="homekit")
        original = self.client.send
        self.lovelace = []
        self.views = {"habitus-zonen":{"views":[{"path":"sample-a", "cards":
                      zones.cards("binary_sensor.anchor") + [zones.topic("sprache")]}]}}
        self.dashboards = [{"url_path":"dashboard-system"},{"url_path":"arbitrary"}]
        def send(raw):
            m = json.loads(raw)
            if m["type"] not in ("lovelace/config", "lovelace/dashboards/list"):
                return original(raw)
            self.lovelace.append(m)
            result = self.dashboards if m["type"].endswith("list") else self.views.get(m["url_path"])
            self.client.pending = dict(type="result", success=result is not None, result=result, id=m["id"])
        self.client.send = send

    def test_explicit_anchor_only_minimal_response(self):
        self.prepare()
        self.assertNotIn("lovelace/config", [m["type"] for m in self.client.commands])
        got = self.request("/zone-services", self.payload)
        self.assertEqual(got["status"], "zone-services")
        self.assertEqual(got["destination"]["view"], "sample-a")
        self.assertNotIn(zones.ENTRY, json.dumps(got))
        self.assertEqual([x.get("url_path") for x in self.lovelace], ["habitus-zonen"])
        self.assertFalse(self.client.writes)

    def test_mismatch_and_changed_layout_before_dashboard(self):
        self.prepare()
        for delta in [{"label_id":"other"}, {"ref":"stale"}, {"zone_id":[]},
                      {"url_path":"another"}, {"mode":"unknown"}]:
            got = self.request("/zone-services", {**self.payload, **delta})
            self.assertIn(got["status"], ("selection_expired", "invalid_request"))
        self.request("/snapshot")
        self.assertEqual(self.request("/zone-services", self.payload)["status"], "selection_expired")
        self.assertFalse(self.lovelace)
        self.assertFalse(self.client.writes)

    def test_dashboards_only_installed_known_destinations(self):
        self.prepare()
        got = self.request("/zone-services", {**self.payload, "mode":"dashboards"})
        self.assertEqual(got["dashboards"], ["dashboard-system"])
        self.assertEqual([m["type"] for m in self.lovelace], ["lovelace/dashboards/list"])
        self.assertFalse(self.client.writes)

    def test_registered_profile_does_not_read_text_or_infer_default_targets(self):
        self.prepare()
        self.client.services["script"]["nachrichten_text_ausgeben"] = {"fields":{
            "schema_version":{}, "vorschau":{}, "nachricht":{},
            "kanaele":{"selector":{"select":{"multiple":True,"options":[{"value":"sprache","label":"Raum"}]}}},
            "sprecher":{"selector":{"select":{"options":["Raum A", "Raum B"]}}}}}
        volume = "input_number.habituszonen_ansagelautstaerke"
        status = "input_text.habituszonen_sprachstatus"
        self.views["dashboard-sprachausgabe"] = {"views":[
            {"path":"zonen","cards":[{"type":"custom:wohnatlas-card","focus_topic":"habituszonen-profil",
                "focus_path":"/dashboard-sprachausgabe/zonen","cards":[{"type":"tile","entity":volume},
                 {"type":"tile","entity":status}]}]},
            {"path":"nachrichtenstudio","cards":[{"type":"custom:wohnatlas-nachrichten-studio"}]},
            {"path":"outside"}]}
        self.client.home["states"].extend([
            dict(entity_id=volume,state="0",attributes={"unit_of_measurement":"%","friendly_name":"Pegel"}),
            dict(entity_id=status,state="omit-me",attributes={})])
        got = self.request("/zone-services", {**self.payload, "mode":"communication"})
        self.assertEqual(got["destination"]["view"], "sample-a")
        self.assertEqual(got["channels"], [{"value":"sprache","label":"Raum"}])
        self.assertCountEqual(got["pages"], ["nachrichtenstudio","zonen"])
        self.assertEqual(got["settings"], [{"id":volume,"label":"Pegel","value":"0","unit":"%"}])
        self.assertEqual([s["value"] for s in got["speakers"]], ["Raum A","Raum B"])
        self.assertIs(got["zone_profile"], True)
        profile = self.views["dashboard-sprachausgabe"]["views"][0]
        profile["cards"] *= 2
        got = self.request("/zone-services", {**self.payload,"mode":"communication"})
        self.assertIn("zonen",got["pages"])
        self.assertNotIn("zone_profile",got)
        self.assertEqual(got["settings"], [])
        del self.client.services["script"]["nachrichten_text_ausgeben"]
        self.views.pop("habitus-zonen")
        got = self.request("/zone-services", {**self.payload,"mode":"communication"})
        self.assertEqual(got["channels"], [])
        self.assertEqual(got["destination"], {})
        self.assertIn("nachrichtenstudio",got["pages"])
        self.assertFalse(self.client.writes)

    def test_changed_actor_after_dashboard_read_does_not_release_result(self):
        self.prepare()
        send = self.client.send
        def drop(raw):
            send(raw)
            if json.loads(raw)["type"] == "lovelace/config":
                self.client.users[0]["is_active"] = False
        self.client.send = drop
        self.assertEqual(self.request("/zone-services", self.payload)["status"],"admin_required")
        self.assertFalse(self.client.writes)

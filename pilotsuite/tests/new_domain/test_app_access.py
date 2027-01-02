"""Fictional HA App transport and actions. No real service, socket or registry."""
import os
from email.message import Message
from io import BytesIO
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

if __package__:
    from .test_ha_user_data import USER, SECOND, PREFIX, sample
else:
    from test_ha_user_data import USER, SECOND, PREFIX, sample
import ha_gateway as gateway
import ha_user_data as ha
import pilotsuite_runtime as runtime


class Client:
    def __init__(self):
        self.home = sample()
        self.home["states"][2]["state"] = "23"
        self.users = [dict(id=USER, is_active=True, is_owner=True, system_generated=False, group_ids=[])]
        self.services = {"scene":{"turn_on":{"target":{}, "fields":{"transition":{}}}},
                         "script":{"custom_name":{"fields":{}}},
                         "example":{"arbitrary_registered_name":{"fields":{}}}}
        self.home["states"].append(dict(entity_id="scene.evening", state="2026-03-01", attributes={}))
        self.home["entities"].append(dict(entity_id="scene.evening", id="a"*32, platform="scene",
                                          labels=["Flur"], disabled_by=None, hidden_by=None))
        self.writes = []
        self.commands = []
        self.failed = False
        self.rules = {}
        self.history = []

    def __enter__(self):
        self.config_replies = []
        self.pending = dict(type="auth_required")
        return self

    def __exit__(self, *_):
        pass

    def recv(self, **kw):
        if self.config_replies:
            return json.dumps(self.config_replies.pop(0))
        if self.pending is None:
            raise TimeoutError
        return json.dumps(self.pending)

    def send(self, raw):
        m = json.loads(raw)
        kind = m["type"]
        if kind == "auth":
            assert m == {"type":"auth", "access_token":"synthetic"}
            self.pending = {"type":"auth_ok"}
            return
        self.commands.append(m)
        if kind == "call_service":
            self.writes.append(m)
            if self.failed:
                self.pending = None
                return
        if kind == "automation/config":
            cfg = self.rules.get(m["entity_id"])
            self.config_replies.append(dict(type="result", success=cfg is not None, id=m["id"], result={"config":cfg}))
            return
        if kind == "config/entity_registry/get_entries":
            values = {r["entity_id"]:dict(r) for r in self.home["entities"] if r["entity_id"] in m["entity_ids"]}
            self.pending = dict(type="result", success=True, id=m["id"],
                                result=getattr(self, "extended", values))
            return
        values = {name:self.home[key] for key, name in ha.READS}
        values.update({"config/auth/list":self.users, "get_services":self.services,
                       "history/history_during_period":{m.get("entity_ids",[""])[0]:self.history}, "call_service":{"context":{}},
                       "subscribe_events":None})
        reply = dict(type="result", success=True, id=m["id"], result=values[kind])
        if kind.endswith("_registry/list"):
            self.config_replies.append(reply)
        else:
            self.pending = reply


class AppAccess(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.client = Client()
        self.conn = patch.object(gateway, "connect", return_value=self.client)
        self.connect = self.conn.start()
        self.addCleanup(self.conn.stop)
        self.app = gateway.InstalledApp({"ha_url":"ignored"}, Path(temp.name), "synthetic")
        self.action = dict(action="scene.turn_on", target={"entity_id":"scene.evening"}, data={"transition":2})

    def request(self, path, body=None, user=USER, group="system-admin", scope=PREFIX, site="same-origin", extra=None,
                mode="same-origin", view="zones"):
        cls = runtime.create_handler({}, self.app)
        h = cls.__new__(cls)
        h.client_address = (runtime.SUPERVISOR_PEER, 1234)
        raw = json.dumps(body).encode() if body is not None else b""
        h.headers = Message()
        for k,v in {"X-Remote-User-Id":user,"X-Remote-User-Groups":group,
                    "X-Forwarded-Prefix":scope, "Sec-Fetch-Site":site,"Sec-Fetch-Mode":mode,
                    "X-PilotSuite-View":view,"Content-Length":str(len(raw)),
                    "Content-Type":"application/json"}.items():
            if v is not None:
                h.headers[k] = v
        for k,v in (extra or {}).items():
            h.headers[k] = v
        h.command = "POST"
        h.path = path
        h.request_version = "HTTP/1.1"
        h.requestline = "POST "+path+" HTTP/1.1"
        h.rfile, h.wfile = BytesIO(raw), BytesIO()
        h.do_POST()
        headers, body = h.wfile.getvalue().split(b"\r\n\r\n", 1)
        self.assertIn(b"Cache-Control: no-store", headers)
        self.assertNotIn(b"synthetic", body)
        self.assertNotIn(b"omit-me", body)
        return json.loads(body) if body.startswith(b"{") else None


    def _single_light(self):
        eid = "light.test"
        self.client.home["entities"].append(dict(entity_id=eid, id="f"*32, labels=["Flur"],
                                                  hidden_by=None, disabled_by=None, platform="test"))
        self.client.home["states"].append(dict(entity_id=eid, state="off", attributes={}))
        self.client.services["light"] = {"turn_on":{"target":{},"fields":{"brightness_pct":{}}}}
        snap = self.request("/snapshot")
        zid,tag = next(iter(self.app.layouts[USER].allowed))
        return dict(direct=dict(ref=snap["layout_ref"],zone_id=zid,label_id=tag,entity_id=eid,member_id="registry:"+"f"*32),
                    state="off",action=dict(action="light.turn_on",target=dict(entity_id=eid),data={}))

    def _speaker(self, *speakers, state="playing", features=16437, platform="sonos", target=0,
                 command="media_pause", group=True):
        ids = ["media_player."+s for s in speakers]
        members = ["registry:"+format(256+i,"032x") for i in range(len(ids))]
        home = self.client.home
        for eid,member in zip(ids,members):
            home["entities"].append(dict(entity_id=eid, id=member[9:], platform=platform, labels=["Flur"],
                                         disabled_by=None, hidden_by=None))
            home["states"].append(dict(entity_id=eid, state=state,last_updated="2026-01-01T09:00:00Z",
                                       attributes=dict(friendly_name="Radio", supported_features=features,
                                                       group_members=ids[:], volume_level=.4)))
        self.client.services["media_player"] = {key:{} for key in
            ("media_play","media_pause","media_next_track","media_previous_track","volume_set")}
        snapshot = self.request("/snapshot")
        zone,tag = next(iter(self.app.layouts[USER].allowed))
        eid = ids[target]
        data = dict(direct=dict(ref=snapshot["layout_ref"],zone_id=zone,label_id=tag,entity_id=eid,member_id=members[target]),
                    action=dict(action="media_player."+command,target={"entity_id":eid},data={}),state=state)
        if group:
            report = next(r for r in snapshot["rows"]["states"] if r["entity_id"] == eid)
            data["group"] = report["media_info"]["members"]
            self.assertEqual(data["group"], members)
        return data

    def test_sonos_single_previous_requires_exact_feature_and_no_repeat(self):
        click = self._speaker("one", command="media_previous_track", features=16, state="paused")
        result = self.request("/execute",click)
        self.assertEqual(result["status"], "completed")
        self.assertEqual(result["observed"]["state"], "paused")
        self.assertEqual(self.request("/execute",click)["status"], "target_changed")
        send, = self.client.writes
        self.assertEqual((send["service"],send["target"],send["service_data"]),
                         ("media_previous_track",{"entity_id":"media_player.one"},{}))
        self.assertFalse({"direct","group","state"}.intersection(send))

    def test_sonos_transport_requires_reciprocal_members_and_selected_coordinator(self):
        click = self._speaker("one","two","three", command="media_next_track", features=32)
        members = click["group"]
        client = self.client
        second = client.home["states"][-2]["attributes"]
        other = dict(click["direct"],entity_id="media_player.two",member_id=members[1])
        self.assertNotEqual(self.request("/execute",dict(click,direct=other,
            action=dict(click["action"],target={"entity_id":other["entity_id"]})))["status"],"completed")
        for group in (None, [], members[:1], members+[members[0]], members[::-1], [members[0],{}],
                      members[:1]+["registry:"+format(i,"032x") for i in range(32)]):
            self.assertNotEqual(self.request("/execute",dict(click,group=group))["status"],"completed")
        for current in (None, [], ["media_player.two"], ["media_player.two","media_player.one","media_player.three"],
                        ["media_player.one","media_player.two","media_player.foreign"]):
            second["group_members"] = current
            self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        self.assertFalse(client.writes)
        second["group_members"] = ["media_player.one","media_player.three","media_player.two"]
        self.assertEqual(self.request("/execute",click)["status"], "completed")
        send, = client.writes
        self.assertEqual(send["target"], {"entity_id":"media_player.one"})
        self.assertEqual(send["service"], "media_next_track")

    def test_sonos_pause_missing_group_foreign_assignment_or_peer_change_before_dispatch(self):
        click = self._speaker("one","two",features=1)
        ungrouped = dict(click)
        del ungrouped["group"]
        self.assertNotEqual(self.request("/execute",ungrouped)["status"], "completed")
        peer = self.client.home["entities"][-1]
        for key,value in (("labels",["unrelated"]),("id","d"*32),("platform","other"),("device_id","unseen")):
            with patch.dict(peer,{key:value}):
                self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        peer_state = self.client.home["states"][-1]
        with patch.dict(peer_state["attributes"],{"restored":True}):
            self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        original = self.client.send
        def change(raw):
            if json.loads(raw)["type"] == "get_services":
                peer_state["attributes"]["group_members"] = ["media_player.two"]
            original(raw)
        with patch.object(self.client, "send", change):
            self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        self.assertFalse(self.client.writes)
        peer_state["attributes"]["group_members"] = ["media_player.one","media_player.two"]
        self.assertEqual(self.request("/execute",click)["status"],"completed")
        self.assertEqual(len(self.client.writes),1)

    def test_sonos_play_refuses_conflicting_third_speaker(self):
        click = self._speaker("one","two","three",command="media_play",state="paused",features=16384)
        click["group"] = click["group"][:2]
        for row in self.client.home["states"][-3:-1]:
            row["attributes"]["group_members"] = ["media_player.one","media_player.two"]
        self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        self.assertFalse(self.client.writes)
        self.client.home["states"][-1]["attributes"]["group_members"] = ["media_player.three"]
        self.assertEqual(self.request("/execute",click)["status"],"completed")
        self.assertEqual(len(self.client.writes),1)

    def test_sonos_skip_rejects_foreign_parameters_state_or_capability(self):
        click = self._speaker("one", command="media_next_track", features=16)
        action = click["action"]
        state = self.client.home["states"][-1]
        for flags in (16,0,None,"32",True,-1):
            state["attributes"]["supported_features"] = flags
            self.assertNotEqual(self.request("/execute",click)["status"],"completed")
        state["attributes"]["supported_features"] = 32
        for payload in (dict(click,state="paused"),dict(click,action=dict(action,data={"source":"test"})),
                        dict(click,action=dict(action,target={"entity_id":"media_player.other"}))):
            self.assertNotEqual(self.request("/execute",payload)["status"],"completed")
        state["state"]="buffering"
        self.assertNotEqual(self.request("/execute",dict(click,state="buffering"))["status"],"completed")
        self.assertFalse(self.client.writes)

    def test_sonos_follower_volume_is_still_one_local_command(self):
        click = self._speaker("one","two",command="volume_set",features=4,group=False,target=1)
        click["action"]["data"] = {"volume_level":.35}
        self.assertEqual(self.request("/execute",click)["status"],"completed")
        send, = self.client.writes
        self.assertEqual((send["target"],send["service_data"]),({"entity_id":"media_player.two"},{"volume_level":.35}))

    def test_sonos_extra_commands_do_not_change_other_players(self):
        click = self._speaker("one",platform="other",group=False)
        self.assertEqual(self.request("/execute",dict(click,group=[click["direct"]["member_id"]]))["status"],
                         "invalid_request")
        for name in ("media_previous_track","media_next_track"):
            self.assertEqual(self.request("/execute",dict(click,action=dict(click["action"],
                             action="media_player."+name)))["status"],"invalid_request")
        self.assertFalse(self.client.writes)
        self.assertEqual(self.request("/execute",click)["status"],"completed")
        self.assertEqual(len(self.client.writes),1)

    def test_sonos_transport_updates_device_labels_before_dispatch(self):
        click = self._speaker("one","two",features=1)
        # Reopen after moving the second player's only label to its device.
        device = dict(id="device_two",labels=["Flur"])
        self.client.home["devices"].append(device)
        self.client.home["entities"][-1].update(device_id=device["id"],labels=[])
        view = self.request("/snapshot")
        click["direct"]["ref"] = view["layout_ref"]
        original = self.client.send
        def change(raw):
            if json.loads(raw)["type"] == "get_services":
                device["labels"] = []
            original(raw)
        with patch.object(self.client,"send",change):
            self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        self.assertFalse(self.client.writes)

    def test_sonos_max_group_and_ambiguous_outcome_never_repeat(self):
        click = self._speaker(*("speaker_"+str(i) for i in range(32)),command="media_next_track",features=32)
        self.client.commands.clear()
        self.client.failed = True
        self.assertEqual(self.request("/execute",click),{"status":"uncertain"})
        self.assertEqual(sum(m["type"] == "get_states" for m in self.client.commands),2)
        self.client.failed = False
        self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        send, = self.client.writes
        self.assertEqual(send["target"],{"entity_id":"media_player.speaker_0"})

    def test_device_direct_once_in_same_zone_and_observation_independent(self):
        click = self._single_light()
        self.assertFalse(self.client.writes)
        answer = self.request("/execute",click)
        self.assertEqual(answer["status"],"completed")
        self.assertEqual(answer["observed"]["state"],"off")
        self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        self.assertEqual(len(self.client.writes),1)

    def test_direct_is_only_the_displayed_single_device(self):
        click = self._single_light()
        for change in (dict(state="on"),dict(direct=dict(click["direct"],label_id="Elsewhere")),
                       dict(action=dict(click["action"],target={"entity_id":"all"})),
                       dict(action=dict(click["action"],data={"entity_id":"light.other"})),
                       dict(action=dict(click["action"],action="scene.turn_on"))):
            self.assertNotEqual(self.request("/execute", click | change)["status"],"completed")
        self.client.home["entities"][-1]["labels"] = []
        self.assertEqual(self.request("/execute",click)["status"],"target_changed")
        self.assertFalse(self.client.writes)

    def test_brain_labels_keep_direct_and_inherited_assignments_separate(self):
        home = self.client.home
        home["labels"].extend([dict(label_id="ambient", name="Stimmung", extra="omit-me"),
                               dict(label_id="ceiling", name="Decke", description="omit-me")])
        item = home["entities"][1]
        item.update(device_id="dev1", labels=["ambient"])
        home["devices"].append(dict(id="dev1", labels=["Flur", "ceiling"]))
        original = ha.narrow(home, "habitus_zone")
        rows = self.request("/snapshot")["rows"]
        current = next(r for r in rows["entities"] if r["entity_id"] == "sensor.temp")
        self.assertEqual(current["labels"], ["Flur"])
        self.assertEqual(current["brain_labels"], [dict(label_id="ambient", name="Stimmung")])
        self.assertEqual(rows["devices"][0]["brain_labels"],
                         [dict(label_id="Flur", name="Flur"), dict(label_id="ceiling", name="Decke")])
        self.assertEqual(rows["labels"], original["labels"])
        self.assertEqual(self.app.layouts[USER].members, gateway.member_view.candidates(original, "habitus_zone"))
        self.assertEqual([cmd["type"] for cmd in self.client.commands],
                         ["config/auth/list", *(kind for _, kind in ha.READS), "config/auth/list"])
        self.assertFalse(self.client.writes)
        item["labels"] = []
        current = self.request("/snapshot")["rows"]["entities"][1]
        self.assertEqual((current["brain_labels"], current["labels"]), ([], ["Flur"]))
        item["labels"] = ["Flur"]
        home["devices"][0]["labels"] = []
        rows = self.request("/snapshot")["rows"]
        self.assertEqual(rows["entities"][1]["brain_labels"], [dict(label_id="Flur", name="Flur")])
        self.assertEqual(rows["devices"][0]["brain_labels"], [])

    def test_brain_labels_via_device_only_for_a_visible_local_pair_and_acyclic_chain(self):
        home = self.client.home
        home["entities"][1]["device_id"] = "child"
        home["entities"][2].update(device_id="hub", labels=["Flur"])
        home["states"][2]["state"] = "ready"
        child = dict(id="child", via_device_id="hub", name="Thermometer")
        hub = dict(id="hub", name="Gateway")
        home["devices"].extend([child, hub])

        def link():
            rows = self.request("/snapshot")["rows"]
            return next(d for d in rows["devices"] if d["id"] == "child").get("via_device_id")

        self.assertEqual(link(), "hub")
        self.assertEqual([cmd["type"] for cmd in self.client.commands],
                         ["config/auth/list", *(kind for _, kind in ha.READS), "config/auth/list"])
        for target, fields in [(child, {"via_device_id":"child"}), (hub, {"via_device_id":"child"}),
                               (hub, {"via_device_id":"hub"}), (hub, {"via_device_id":"missing"}),
                               (child, {"via_device_id":["hub"]}), (hub, {"disabled_by":"user"}),
                               (child, {"hidden_by":"user"}), (home["entities"][2], {"hidden_by":"user"})]:
            with self.subTest(fields=fields), patch.dict(target, fields):
                self.assertIsNone(link())
        # A second visible zone's gateway does not qualify this link.
        home["entities"].append(dict(entity_id="binary_sensor.b", id="b"*32, labels=["habitus_zone", "unrelated"],
                                     disabled_by=None, hidden_by=None))
        home["states"].append(dict(entity_id="binary_sensor.b", state="on", attributes=dict(device_class="occupancy")))
        home["entities"][2]["labels"] = ["unrelated"]
        self.assertIsNone(link())
        home["entities"][1]["labels"].append("unrelated")
        self.assertEqual(link(), "hub")
        self.assertFalse(self.client.writes)

    def _label_target_rule(self, actions):
        home = self.client.home
        home["labels"].extend(dict(label_id=x, name=x) for x in ("desk", "auto", "remote"))
        home["devices"].append(dict(id="dev1", labels=["desk"]))
        home["entities"].append(dict(entity_id="light.desk", id="c"*32, labels=["Flur"],
                                     device_id="dev1", hidden_by=None, disabled_by=None))
        home["states"].append(dict(entity_id="light.desk", state="off", attributes={}))
        eid = "automation.review"
        home["entities"].append(dict(entity_id=eid, id="d"*32, labels=["Flur", "auto"],
                                     hidden_by=None, disabled_by=None))
        home["states"].append(dict(entity_id=eid, state="off", attributes={"id":"review"}))
        self.client.rules[eid] = dict(id="review", triggers=[], actions=actions)
        return eid

    def test_brain_label_limit_counts_only_qualified_rows_after_filtering(self):
        eid = "automation.example"
        members = {("zone", "local", "member", eid): (None, None, None)}
        for count in (255, 256, 257, 300):
            with self.subTest(count=count):
                view = dict(devices=[], programs={eid: dict(revision="a"*64)}, entities=[
                    dict(entity_id=eid, brain_labels=[dict(label_id="local")])])
                targets = {("local", f"script.test_{i:03d}") for i in range(count)}
                targets.add(("unrelated", "script.other"))
                gateway._attach_brain_label_targets(view, members, {eid: targets})
                self.assertEqual(len(view["brain_label_targets"]), min(256, count))
                self.assertIs(view.get("brain_label_targets_limited", False), count > 256)
                self.assertEqual({row["label_id"] for row in view["brain_label_targets"]}, {"local"})

    def test_zone_targets_precede_general_labels_in_the_shared_sample(self):
        eids = [f"automation.case_{i}" for i in range(5)]
        members = {("zone", "local", eid, eid): (None, None, None) for eid in eids}
        view = dict(devices=[], programs={eid: dict(revision="a"*64) for eid in eids},
                    entities=[dict(entity_id=eid, brain_labels=[dict(label_id="local"),
                                                                dict(label_id="other")]) for eid in eids])
        targets = {eid: {("other", f"script.test_{i:03d}") for i in range(64)} for eid in eids[:-1]}
        targets[eids[-1]] = {("local", "light.turn_on")}
        gateway._attach_brain_label_targets(view, members, targets)
        self.assertIs(view["brain_label_targets_limited"], True)
        self.assertEqual(len(view["brain_label_targets"]), 256)
        self.assertEqual(view["brain_label_targets"][0], dict(
            automation=eids[-1], revision="a"*64, label_id="local", service="light.turn_on"))

    def test_brain_label_targets_are_display_only_on_the_same_existing_revision(self):
        light = dict(action="light.turn_on", target=dict(label_id="desk"), data={"brightness_pct":60})
        rule = self._label_target_rule([light, light, {"parallel":[
            dict(service="automation.turn_off", target=dict(label_id=["auto"]), data={})]}])
        rows = self.request("/snapshot")["rows"]
        cfg = self.client.rules[rule]
        revision = gateway.digest(cfg)
        self.assertCountEqual(rows["brain_label_targets"], [
            dict(automation=rule, revision=revision, label_id="desk", service="light.turn_on"),
            dict(automation=rule, revision=revision, label_id="auto", service="automation.turn_off")])
        expected = gateway.configured_flow(cfg, {s["entity_id"] for s in rows["states"]})
        self.assertEqual(rows["programs"][rule], dict(expected, managed=False))
        self.assertEqual(expected["revision"], revision)
        self.assertTrue(expected["partial"])
        self.assertFalse(any(s["references"] for s in expected["steps"]))
        self.assertEqual(self.app.layouts[USER].members,
                         gateway.member_view.candidates(ha.narrow(self.client.home, "habitus_zone"), "habitus_zone"))
        reads = [kind for _, kind in ha.READS]
        self.assertEqual([cmd["type"] for cmd in self.client.commands],
                         ["config/auth/list", *reads, "automation/config", *reads, "config/auth/list"])
        self.assertFalse(self.client.writes)

    def test_brain_label_targets_omit_ambiguous_dynamic_and_other_zone_selectors(self):
        home = self.client.home
        action = dict(action="light.turn_on", target=dict(label_id="desk"))
        self._label_target_rule([
            dict(action, target=dict(label_id=value)) for value in
            ("{{ label }}", "new", "remote", ["auto", "desk"], ["desk", "desk"], ["desk", None], 0)
        ] + [dict(action, target=dict(label_id="desk", entity_id="light.desk")),
             dict(action, data=dict(entity_id="light.desk")), dict(action, service="light.turn_on"),
             dict(action, enabled=False), dict(action, action="light.{{ name }}"),
             dict(action, data=dict(brightness="{{value}}")), dict(action, variables=dict(x="desk")),
             dict(action, action="script.example"), dict(action, action="script.turn_on", data={"variables":{}}),
             dict(action="light.turn_on", data=dict(label_id="desk"))])
        home["entities"].append(dict(entity_id="binary_sensor.b", id="b"*32, labels=["habitus_zone", "unrelated"],
                                     disabled_by=None, hidden_by=None))
        home["states"].append(dict(entity_id="binary_sensor.b", state="on", attributes=dict(device_class="occupancy")))
        home["entities"][2]["labels"].append("remote")
        rows = self.request("/snapshot")["rows"]
        self.assertTrue(any(e.get("brain_labels") and any(k["label_id"] == "remote" for k in e["brain_labels"])
                            for e in rows["entities"]))
        self.assertNotIn("brain_label_targets", rows)
        self.assertFalse(self.client.writes)

    def test_brain_label_targets_recheck_native_identity_and_label_eligibility(self):
        rule = self._label_target_rule([dict(action="light.turn_on", target=dict(label_id="desk"))])
        original = self.client.send
        for item, fields in [(self.client.home["entities"][-1], {"id":"f"*32}),
                             (self.client.home["devices"][0], {"hidden_by":"user"}),
                             (self.client.home["devices"][0], {"labels":[]})]:
            def move(raw):
                if json.loads(raw)["type"] == "automation/config":
                    item.update(fields)
                original(raw)

            with self.subTest(fields=fields), patch.dict(item, {}), patch.object(self.client, "send", move):
                self.assertNotIn("brain_label_targets", self.request("/snapshot")["rows"])
        self.client.rules[rule]["id"] = "foreign"
        self.assertNotIn("brain_label_targets", self.request("/snapshot")["rows"])
        self.assertFalse(self.client.writes)

    def test_brain_labels_use_the_same_final_inventory_as_the_member(self):
        home = self.client.home
        item = home["entities"][1]
        home["labels"].append(dict(label_id="aux", name="omit-me"))
        home["devices"].extend([dict(id="old", labels=["aux"]), dict(id="new", labels=["Flur"])])
        item.update(device_id="old", labels=["Flur", "aux"])
        rule = "automation.test"
        home["entities"].append(dict(entity_id=rule, id="d"*32, labels=["Flur"],
                                     disabled_by=None, hidden_by=None))
        home["states"].append(dict(entity_id=rule, state="off", attributes=dict(id="test")))
        self.client.rules[rule] = dict(id="test", triggers=[])
        original = self.client.send

        def move(raw):
            if json.loads(raw)["type"] == "automation/config":
                item.update(device_id="new", labels=[])
            original(raw)

        with patch.object(self.client, "send", move):
            rows = self.request("/snapshot")["rows"]
        self.assertEqual(rows["entities"][1]["brain_labels"], [])
        self.assertEqual(rows["devices"], [dict(id="new", brain_labels=[dict(label_id="Flur", name="Flur")])])
        self.assertEqual(sum(cmd["type"] == "get_states" for cmd in self.client.commands), 2)
        self.assertFalse(self.client.writes)

    def test_brain_labels_incomplete_or_unusable_is_never_empty(self):
        home = self.client.home
        item = home["entities"][1]
        item["device_id"] = "dev1"
        device = dict(id="dev1")
        home["devices"].append(device)
        self.assertNotIn("brain_labels", self.request("/snapshot")["rows"]["devices"][0])
        home["labels"].extend(dict(label_id="k"+str(i), name="Marke") for i in range(64))
        home["labels"].append(dict(label_id="bad label", name="Marke"))
        for invalid in (["unknown"], ["bad label"], ["Flur"], ["k0","k0"],
                        ["k"+str(i) for i in range(64)]):
            with self.subTest(invalid=invalid):
                item["labels"] = device["labels"] = ["Flur", *invalid]
                rows = self.request("/snapshot")["rows"]
                self.assertNotIn("brain_labels", rows["entities"][1])
                self.assertNotIn("brain_labels", rows["devices"][0])
                self.assertEqual(rows["entities"][1]["labels"], ["Flur"])
        item["labels"] = device["labels"] = ["Flur", "k0"]
        for name in (None, True, "", " ", " Foo", "a\nb", "a"*161, "a\u202eb"):
            with self.subTest(name=name):
                home["labels"][3]["name"] = name
                rows = self.request("/snapshot")["rows"]
                self.assertNotIn("brain_labels", rows["entities"][1])
                self.assertNotIn("brain_labels", rows["devices"][0])

    def test_brain_labels_exclude_hidden_or_unbound_rows_and_anchors(self):
        home = self.client.home
        home["labels"].append(dict(label_id="aux", name="omit-me"))
        home["entities"][0].update(device_id="anchor")
        home["entities"][1].update(device_id="dev1")
        home["entities"][2].update(device_id="other", labels=["aux"])
        home["devices"].extend(dict(id=key, labels=["aux"]) for key in ("anchor", "dev1", "other"))
        for flag in ("disabled_by", "hidden_by"):
            with self.subTest(flag=flag), patch.dict(home["devices"][1], {flag: "user"}):
                rows = self.request("/snapshot")["rows"]
                self.assertNotIn("brain_labels", rows["entities"][0])
                self.assertEqual([d["id"] for d in rows["devices"]], ["anchor", "dev1"])
                self.assertFalse(any("brain_labels" in d for d in rows["devices"]))
        home["entities"][1].update(id="broken", labels=["Flur", "aux"])
        rows = self.request("/snapshot")["rows"]
        self.assertNotIn("brain_labels", rows["entities"][1])
        self.assertFalse(any("brain_labels" in d for d in rows["devices"]))

    def test_scoped_search_names_one_batch_only_local_confirmed_rows(self):
        item = self.client.home["entities"][1]
        for row in self.client.home["entities"]:
            row["modified_at"] = 42
        entry = dict(item, aliases=[None,"Fest","Fest","",{"extra":"omit-me"},"Antenne","x"*181],
                     private_field="omit-me")
        self.client.extended = {"sensor.temp":entry,"sensor.only_elsewhere":{"aliases":["omit-me"]}}
        result = self.request("/snapshot")
        rows = result["rows"]["entities"]
        self.assertEqual(next(r for r in rows if r["entity_id"]=="sensor.temp")["aliases"], ["Fest","Antenne"])
        request, = [c for c in self.client.commands if c["type"]=="config/entity_registry/get_entries"]
        self.assertEqual(request["entity_ids"], sorted(r["entity_id"] for r in rows if "habitus_zone" not in r["labels"]))
        self.assertNotIn("omit-me", json.dumps(result))
        self.assertEqual(self.client.writes, [])

    def test_replaced_or_unconfirmed_name_does_not_remove_member_or_attach_stale_alias(self):
        item = self.client.home["entities"][1]
        item["modified_at"] = 42
        for change in (dict(id="f"*32), dict(entity_id="sensor.other"), dict(modified_at=45),
                       dict(hidden_by="user"), dict(disabled_by="user"), dict(aliases="Fest")):
            with self.subTest(change=change):
                self.client.extended = {"sensor.temp":{**item, "aliases":["Fest"], **change}}
                rows = self.request("/snapshot")["rows"]["entities"]
                self.assertEqual(next(r for r in rows if r["entity_id"]=="sensor.temp").get("aliases",[]), [])

    def test_optional_alias_read_without_result_preserves_the_original_zone(self):
        item = self.client.home["entities"][1]
        item["modified_at"] = 42
        view = {"entities":[dict(item)]}
        with patch.object(gateway.Link, "ask", side_effect=gateway.Problem("read_unavailable")) as ask:
            gateway._attach_search_names(gateway.Link(self.client), [item], view, "habitus_zone")
            ask.assert_called_once_with("config/entity_registry/get_entries", entity_ids=["sensor.temp"])
        self.assertEqual(view["entities"], [item])

    def preview(self):
        reply = self.request("/preview", self.action)
        self.assertEqual(reply["status"],"preview")
        self.assertEqual(self.client.writes, [])
        return dict(ticket=reply["ticket"], action=self.action)

    def test_ingress_no_user_url_gets_current_inventory_no_action(self):
        for headers in ({}, {"Origin":"https://ha.example.org"}):
            result = self.request("/snapshot",extra=headers)
            self.assertEqual(result["status"], "supplied")
            self.assertIn("layout_ref",result)
            self.assertTrue(result["rows"]["states"])
        for args,kw in self.connect.call_args_list:
            self.assertEqual(args[0],"ws://supervisor/core/websocket")
            self.assertIsNone(kw["proxy"])
        self.assertEqual(self.client.writes, [])

    def test_current_user_and_same_site_required(self):
        for changed in [dict(user=SECOND),dict(group="system-users"),dict(site="cross-site"),
                        dict(extra={"X-Remote-User-Id":USER}),dict(extra={"Transfer-Encoding":"chunked"})]:
            self.assertNotEqual(self.request("/snapshot", **changed)["status"], "supplied")
        self.assertEqual(self.client.writes, [])

    @staticmethod
    def local_ingress(host="homeassistant.local:8123"):
        origin = "http://" + host
        return {"Host":host, "X-Hass-Source":"core.ingress", "X-Ingress-Path":PREFIX,
                "X-Forwarded-Proto":"http", "X-Forwarded-Host":host,
                "Origin":origin, "Referer":origin+"/"}

    def test_local_webkit_ingress_without_fetch_metadata(self):
        for host in ("homeassistant.local:8123", "192.168.3.8:8123", "ha.home.arpa:8123", "[fd00::42]:8123"):
            with self.subTest(host=host):
                args = dict(site=None, mode=None, extra=self.local_ingress(host))
                snap = self.request("/snapshot", **args)
                self.assertEqual(snap["status"], "supplied")
                self.assertIn("layout_ref", snap)
                self.assertIn("sensor.only_elsewhere", self.request("/catalog", {}, **args)["entities"])
        self.assertEqual(self.client.writes, [])

    def test_local_ingress_needs_matching_browser_and_core_evidence(self):
        good = self.local_ingress()
        for key in good:
            for replacement in (None, "", good[key]+",other"):
                with self.subTest(key=key, replacement=replacement):
                    headers = {k:v for k,v in good.items() if k != key}
                    if replacement is not None:
                        headers[key] = replacement
                    self.assertNotEqual(self.request("/snapshot", site=None, mode=None,
                                                     extra=headers)["status"], "supplied")
        for changed in ({"Origin":"null"}, {"Referer":"http://ha.local:8123/"},
                        {"Origin":"http://homeassistant.local"}, {"Host":"ha.local:8123"},
                        {"X-Forwarded-Host":"ha.local:8123"}, {"X-Forwarded-Proto":"https"},
                        {"X-Hass-Source":"other"}, {"X-Ingress-Path":PREFIX+"-elsewhere"}):
            self.assertNotEqual(self.request("/snapshot", site=None, mode=None,
                                            extra=good | changed)["status"], "supplied")
        for host in ("ha.local:0", "ha.local:65536", "user@ha.local", "ha.local/path",
                     "ha.local#x", "ha.local?x", "ha.local,ha.local", "203.0.113.1", "public.example.org"):
            self.assertNotEqual(self.request("/snapshot", site=None, mode=None,
                                            extra=self.local_ingress(host))["status"], "supplied")
        self.connect.assert_not_called()

    def test_local_ingress_retains_mode_view_actor_and_original_scope(self):
        good = self.local_ingress()
        for changed in (dict(group="system-users"), dict(view=None), dict(site="cross-site"),
                        dict(mode="navigate"), dict(site="same-origin"), dict(mode="same-origin"),
                        dict(site="", mode=""), dict(site="cross-site", mode="cors")):
            args = dict(site=None, mode=None, extra=good) | changed
            self.assertNotEqual(self.request("/snapshot", **args)["status"], "supplied")
        form = Message()
        for key,value in (good | {"X-Forwarded-Prefix":PREFIX,"X-Remote-User-Id":USER,
                                  "X-Remote-User-Groups":"system-admin"}).items():
            form[key] = value
        self.assertEqual(gateway.actor(form, form=True), (USER, gateway.digest([USER, PREFIX])))
        for key in good:
            with self.subTest(duplicate=key), self.assertRaises(ha.Problem):
                form[key] = good[key]
                try:
                    gateway.actor(form, form=True)
                finally:
                    del form[key]
                    form[key] = good[key]
        self.connect.assert_not_called()

    def test_catalog_includes_unlabelled_entity_and_registered_custom_actions(self):
        reply = self.request("/catalog", {})
        self.assertIn("sensor.only_elsewhere",reply["entities"])
        self.assertEqual(set(reply["actions"]),{"scene.turn_on","script.custom_name","example.arbitrary_registered_name"})
        self.assertFalse(self.client.writes)

    def test_only_confirmed_current_action_once(self):
        ticket = self.preview()
        result = self.request("/execute",ticket)
        self.assertEqual(result["status"],"completed")
        self.assertNotEqual(self.request("/execute",ticket)["status"],"completed")
        sent, = self.client.writes
        self.assertEqual((sent["domain"],sent["service"],sent["target"],sent["service_data"]),
                         ("scene","turn_on",self.action["target"],self.action["data"]))

    def test_untargeted_action_supported_only_after_explicit_confirmation(self):
        self.action = dict(action="example.arbitrary_registered_name",target={},data={})
        self.assertEqual(self.request("/execute",self.preview())["status"], "completed")
        self.assertNotIn("target",self.client.writes[0])

    def test_stale_target_service_actor_and_ingress_never_write(self):
        for case in ("actor","session","inactive","changed","service","expired","foreign"):
            with self.subTest(case=case):
                self.client.__init__()
                ticket = self.preview()
                kw = {}
                if case=="actor": kw["user"]=SECOND
                if case=="session": kw["scope"]=PREFIX+"2"
                if case=="inactive": self.client.users[0]["is_active"]=False
                if case=="changed": self.client.home["entities"][-1]["id"]="b"*32
                if case=="service": self.client.services["scene"].clear()
                if case=="foreign": ticket["action"]="script.custom_name"
                with patch.object(gateway,"now",return_value=10**14) if case=="expired" else patch.object(gateway,"now",wraps=gateway.now):
                    self.assertNotEqual(self.request("/execute",ticket,**kw)["status"],"completed")
                self.assertEqual(self.client.writes, [])

    def test_reject_unknown_action_target_and_arbitrary_ws(self):
        for bad in [dict(action="unknown.turn_on"),dict(target={"entity_id":"scene.unlisted"}),
                    dict(type="call_service"),dict(data={"entity_id":"scene.unlisted"}),dict(data=[])]:
            self.assertNotEqual(self.request("/preview",{**self.action,**bad})["status"],"preview")
        self.assertFalse(self.client.writes)

    def test_indeterminate_result_is_not_replayed(self):
        ticket = self.preview()
        self.client.failed = True
        self.assertEqual(self.request("/execute",ticket)["status"],"uncertain")
        self.request("/execute",ticket)
        self.assertEqual(len(self.client.writes),1)

    def test_existing_two_hour_sensor_path_and_untagged_history(self):
        data = self.request("/snapshot")
        query = dict(ref=data["layout_ref"],zone_id="ha-zone-"+USER,label_id="Flur",
                     member_id="registry:"+SECOND,entity_id="sensor.temp")
        self.assertEqual(self.request("/history",query)["status"], "history")
        self.client.history = [{"lu":gateway.time()-1,"s":"0","a":{"unit_of_measurement":"W"}},
                               {"lu":gateway.time()-0.5,"s":"unavailable","a":{}}]
        response = self.request("/records",{"entity_id":"sensor.only_elsewhere"})
        self.assertEqual(response["status"],"records")
        self.assertEqual([x["gap"] for x in response["rows"]],[False,True])
        self.assertEqual(response["rows"][0]["value"], "0")
        self.assertEqual([msg["entity_ids"] for msg in self.client.commands
                          if msg["type"]=="history/history_during_period"],[["sensor.temp"],["sensor.only_elsewhere"]])
        self.assertFalse(self.client.writes)

    def test_all_events_no_payload_or_false_continuity(self):
        events = self.app.events
        with gateway.channel("synthetic") as link:
            events.subscribe(link)
            request, = self.client.commands
            self.assertEqual(set(request),{"id","type"})
            self.assertEqual(request["type"],"subscribe_events")
            events.accept({"id":request["id"],"type":"event","event":{"event_type":"custom_event",
                          "data":{"secret":"omit-me"}}})
        self.assertEqual(events.summary()["count"],1)
        self.assertNotIn("omit-me",json.dumps(events.summary()))
        events.lost()
        self.assertFalse(events.summary()["connected"])
        self.assertTrue(events.summary()["gap"])
        self.assertFalse(self.client.writes)

    def test_owner_only_confirmation_and_bound_data(self):
        ticket = self.preview()
        self.assertNotIn("transition",repr(self.app.plans))
        ticket["action"]["data"]["transition"] = 4
        self.assertEqual(self.request("/execute",ticket)["status"],"expired")
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.assertFalse(self.request("/catalog",{})["can_execute"])
        self.assertEqual(self.request("/preview",self.action)["status"],"owner_required")
        self.assertFalse(self.client.writes)

    def test_distinct_ha_handshake_failures(self):
        for frames, code in (([{"type":"unexpected"}], "app_handshake"),
                             ([{"type":"auth_required"},{"type":"auth_invalid"}], "app_rejected")):
            with self.subTest(code=code), patch.object(gateway.Link,"recv",side_effect=frames), \
                    patch.object(self.client,"send"), self.assertRaisesRegex(ha.Problem, code), \
                    gateway.channel("synthetic"):
                self.fail("no accepted connection")
        self.assertEqual(self.client.writes, [])

    def test_startup_has_no_configured_address_or_user_login_dependency(self):
        with patch.dict(os.environ, SUPERVISOR_TOKEN="synthetic"), patch.object(runtime,"load_assets",return_value={}), \
             patch.object(Path,"read_text",return_value="{}"), patch.object(runtime,"IngressHTTPServer"), \
             patch.object(gateway.Events,"start") as start, patch.object(gateway.Events,"close") as close, \
             patch.object(runtime,"serve") as serve:
            runtime.main()
            self.assertNotIn("SUPERVISOR_TOKEN",os.environ)
            start.assert_called_once_with("synthetic")
            serve.assert_awaited_once()
            close.assert_called_once()
        with self.assertRaisesRegex(ha.Problem,"app_access"), gateway.channel(None):
            self.fail("no key")

    def test_direct_rule_and_scene_references_exclude_parameters_outside_scope(self):
        self.client.home["states"][-1]["attributes"]["entity_id"] = ["sensor.temp","sensor.only_elsewhere"]
        self.client.home["states"].append(dict(entity_id="automation.entry",state="off",attributes={"id":"a1"}))
        self.client.home["entities"].append(dict(entity_id="automation.entry",labels=["Flur"],id="b"*32,
                                                disabled_by=None,hidden_by=None))
        self.client.rules["automation.entry"] = {"id":"a1","triggers":[{"trigger":"state","entity_id":"sensor.temp"}],
               "actions":[{"action":"scene.turn_on","target":{"entity_id":"scene.evening"},
                           "data":{"arbitrary_value":"omit-me"}}]}
        result=self.request("/snapshot")
        programs=result["rows"]["programs"]
        self.assertNotIn("sensor.only_elsewhere",json.dumps(result))
        self.assertEqual(programs["scene.evening"]["members"],["sensor.temp"])
        self.assertTrue(programs["scene.evening"]["partial"])
        graph=programs["automation.entry"]
        self.assertEqual([step["entity"] for step in graph["steps"]],["sensor.temp","scene.evening"])
        self.assertEqual(graph["edges"],[[0,1]])
        self.client.rules["automation.entry"]["id"]="other"
        self.assertNotIn("automation.entry",self.request("/snapshot")["rows"]["programs"])
        self.assertEqual(self.client.writes,[])

    def test_branch_or_template_does_not_create_linear_edge(self):
        cfg={"trigger":[{"platform":"state","entity_id":"sensor.a"}],
             "action":[{"choose":[{"sequence":[{"service":"light.turn_on","entity_id":"light.a"}]}]},
                       {"action":"light.turn_off","target":{"entity_id":"{{ some_id }}"}}]}
        result=gateway.configured_flow(cfg,{"sensor.a","light.a"})
        self.assertTrue(result["partial"])
        self.assertNotIn("{{",json.dumps(result))
        self.assertNotIn([0,2],result["edges"])
        # A real choose alternative points to its own body. No edge may enter
        # the later dynamic action as if that branch were always taken.
        self.assertEqual(result["edges"],[[0,1],[1,2]])
        self.assertIsNone(result["steps"][3]["entity"])

    def _preview_styx(self,**options):
        self.app=gateway.InstalledApp(options,self.app.folder,"synthetic")
        snapshot=self.request('/snapshot')
        zid,label=next(iter(self.app.layouts[USER].allowed))
        return (snapshot,dict(ref=snapshot['layout_ref'],zone_id=zid,label_id=label,
                              question='Warum?',facts='Lux 0, Meldung unvollständig.'))

    def test_styx_ignores_old_options_and_fails_locally_on_bad_new_options(self):
        for bad in [dict(styx_hermes_manual_enabled=True,styx_hermes_catalog_key='synthetic-legacy-material'),
                    dict(styx_assist_provider='hermes_inference',styx_assist_hermes_key='synthetic-legacy-material')]:
            snapshot,_=self._preview_styx(**bad)
            self.assertEqual(snapshot['styx_route'],dict(primary='bundled',fallback='none',ready=True))
            self.assertNotIn('synthetic-legacy-material',str(snapshot))
        for bad in [dict(styx_chat_provider='hermes'),dict(styx_chat_provider='ollama_cloud'),
                    dict(styx_chat_provider='ollama_local',styx_ollama_origin='http://192.168.10.3:11434',
                         styx_ollama_model='local',styx_ollama_api_key='synthetic-local-credential'),
                    dict(styx_chat_provider='bad'),dict(styx_chat_fallback='bundled')]:
            snapshot,data=self._preview_styx(**bad)
            self.assertIs(snapshot['styx_route']['ready'],False)
            self.assertNotIn('synthetic-local-credential',str(snapshot))
            self.assertNotEqual(self.request('/styx',data)['status'],'explained')

    def test_styx_stated_destinations_only_and_explicit_fallback(self):
        secret='synthetic-api-material-123'
        opts=dict(styx_chat_provider='hermes',styx_chat_fallback='ollama_cloud',
                  styx_hermes_api_key=secret,styx_ollama_cloud_key='synthetic-cloud-credential',
                  styx_ollama_cloud_model='demo')
        with patch('styx_chat.fixed_manual_transport') as create,patch('styx_chat.ollama_answer',return_value='Nur Messwerte.') as ask:
            snap,data=self._preview_styx(**opts)
            self.assertNotIn(secret,str(snap))
            route={'primary':'hermes','fallback':'ollama_cloud'}
            self.assertEqual(snap['styx_route'],dict(route,ready=True))
            self.assertNotIn(secret,repr(self.app.styx))
            valid=dict(data,route=route,confirmed=True)
            for extra in [dict(confirmed=1),dict(confirmed=False),dict(route=dict(route,fallback='none')),
                          dict(ref='old'),dict(confirmed=None),dict(origin='http://other')]:
                self.assertNotEqual(self.request('/styx',{**valid,**extra})['status'],'explained')
            self.assertNotEqual(self.request('/styx',data)['status'],'explained')
            create.assert_not_called()
            ask.assert_not_called()
            from unittest.mock import AsyncMock
            create.return_value.read=AsyncMock(return_value=(503,None))
            result=self.request('/styx',valid)
            self.assertEqual(result,dict(status='explained',provider='ollama_cloud',fallback_used=True,answer='Nur Messwerte.'))
            create.return_value.complete.assert_not_called()
            ask.assert_called_once()
            self.assertNotIn(secret,repr(ask.call_args))
            self.assertFalse(self.client.writes)

    def test_styx_catalogue_requires_unambiguous_json_before_chat(self):
        from unittest.mock import AsyncMock, MagicMock
        from pilotsuite.core.hermes_manual_chat import BoundManualTransport
        _,data=self._preview_styx(styx_chat_provider='hermes',styx_hermes_api_key='synthetic-api-material-123')
        data.update(route=dict(primary='hermes',fallback='none'),confirmed=True)
        for body,expected,posts in [
            (b'{"object":"list","data":[],"data":[{"id":"hermes-agent"}]}','hermes_catalog_invalid',0),
            (b'{"object":"list","data":[{"id":"x","id":"hermes-agent"}]}','hermes_catalog_invalid',0),
            (b'{"object":"list","data":[{"id":"hermes-agent"}],"at":NaN}','hermes_catalog_invalid',0),
            (b'{"object":"list","data":[]}','hermes_model_missing',0),
            (b'{"object":"list","data":[{"id":"hermes-agent"}]}','hermes_chat_auth',1)]:
            with self.subTest(body=body),patch('pilotsuite.core.hermes_catalog_tls.ClientSession') as sessions,\
                    patch.object(BoundManualTransport,'complete',new_callable=AsyncMock,return_value=(401,None)) as post:
                async def chunks(size):
                    yield body[:20]
                    yield body[20:]
                session=sessions.return_value.__aenter__.return_value=MagicMock()
                response=session.get.return_value.__aenter__.return_value=MagicMock()
                response.status=200
                response.content_type='application/json'
                response.content_length=len(body)
                response.headers={}
                response.content.iter_chunked.side_effect=chunks
                result=self.request('/styx',data)
                session.get.assert_called_once()
                self.assertEqual(post.await_count,posts)
                self.assertEqual(result,dict(status=expected))
                self.assertFalse(self.client.writes)

    def test_styx_hermes_preflight_is_distinct_from_a_dispatched_question(self):
        from unittest.mock import AsyncMock
        _,data=self._preview_styx(styx_chat_provider='hermes',styx_hermes_api_key='synthetic-api-material-123')
        data.update(route=dict(primary='hermes',fallback='none'),confirmed=True)
        valid=dict(object='list',data=[dict(id='hermes-agent')])
        other=dict(object='list',data=[dict(id='other')])
        invalid=dict(object='list',data=[dict(id='other'),dict(id='other')])
        for read,expected in [
            ((495,None),'hermes_catalog_tls'),((401,None),'hermes_catalog_auth'),
            ((403,None),'hermes_catalog_auth'),((503,None),'hermes_catalog_unavailable'),
            ((200,other),'hermes_model_missing'),((200,invalid),'hermes_catalog_invalid'),
            ((200,None),'hermes_catalog_invalid'),(TimeoutError(),'hermes_catalog_unavailable')]:
            with self.subTest(expected=expected),patch('styx_chat.fixed_manual_transport') as create:
                t=create.return_value
                t.read=AsyncMock(side_effect=read) if isinstance(read,Exception) else AsyncMock(return_value=read)
                self.assertEqual(self.request('/styx',data),dict(status=expected))
                t.read.assert_awaited_once()
                t.complete.assert_not_called()
        for code,expected in [(401,'hermes_chat_auth'),(495,'hermes_chat_tls'),(503,'model_unconfirmed')]:
            with self.subTest(code=code),patch('styx_chat.fixed_manual_transport') as create:
                t=create.return_value
                t.read=AsyncMock(return_value=(200,valid))
                t.complete=AsyncMock(return_value=(code,dict(detail='internal raw response')))
                self.assertEqual(self.request('/styx',data),dict(status=expected))
                t.read.assert_awaited_once()
                t.complete.assert_awaited_once()
        self.assertFalse(self.client.writes)

    def test_styx_hermes_busy_before_dispatch_does_not_reach_either_destination(self):
        _,data=self._preview_styx(styx_chat_provider='hermes',styx_chat_fallback='bundled',
                                  styx_hermes_api_key='synthetic-api-material-123')
        data.update(route=dict(primary='hermes',fallback='bundled'),confirmed=True)
        with self.app.model_lock, patch('styx_chat.fixed_manual_transport') as create, patch.object(gateway,'local_explanation') as local:
            self.assertEqual(self.request('/styx',data),dict(status='model_busy'))
            create.assert_not_called()
            local.assert_not_called()
        self.assertFalse(self.client.writes)

    def test_styx_agent_limit_includes_json_escaping_before_dispatch(self):
        _,data=self._preview_styx(styx_chat_provider='hermes',styx_chat_fallback='bundled',
                                  styx_hermes_api_key='synthetic-api-material-123')
        data.update(route=dict(primary='hermes',fallback='bundled'),confirmed=True,
                    facts='"'*2900,question='Was wurde beobachtet?')
        with patch('styx_chat.fixed_manual_transport') as create,patch.object(gateway,'local_explanation') as local:
            self.assertEqual(self.request('/styx',data),dict(status='model_input_limit'))
            create.assert_not_called()
            local.assert_not_called()

    def test_styx_hermes_no_redispatch_on_ambiguous_outcome(self):
        from unittest.mock import AsyncMock
        with patch('styx_chat.fixed_manual_transport') as create,patch('styx_chat.ollama_answer') as fallback:
            _,data=self._preview_styx(styx_chat_provider='hermes',styx_chat_fallback='bundled',
                                      styx_hermes_api_key='synthetic-api-material-123')
            data.update(route=dict(primary='hermes',fallback='bundled'),confirmed=True)
            model='hermes-agent'
            transport=create.return_value
            transport.read=AsyncMock(return_value=(200,dict(object='list',data=[dict(id=model)])))
            transport.complete=AsyncMock(return_value=(200,dict(object='chat.completion',model=model,
                 choices=[dict(index=0,finish_reason='stop',message=dict(role='assistant',content='Nur Text.'))])))
            self.assertEqual(self.request('/styx',data),dict(status='explained',provider='hermes',
                                                              fallback_used=False,answer='Nur Text.'))
            self.app.local_ready=lambda:True
            transport.complete.side_effect=TimeoutError()
            with patch.object(gateway,'local_explanation') as local:
                self.assertEqual(self.request('/styx',data)['status'],'model_unconfirmed')
                local.assert_not_called()
            self.assertEqual(transport.complete.await_count,2)
            fallback.assert_not_called()
            self.assertFalse(self.client.writes)

    def test_styx_fallback_will_not_use_a_retired_view(self):
        from unittest.mock import AsyncMock
        _,data=self._preview_styx(styx_chat_provider='hermes',styx_chat_fallback='bundled',
                                  styx_hermes_api_key='synthetic-api-material-123')
        self.app.local_ready=lambda:True
        data.update(route=dict(primary='hermes',fallback='bundled'),confirmed=True)
        def retire(*args):
            self.client.users.clear()
            return (503,None)
        with patch('styx_chat.fixed_manual_transport') as create,patch.object(gateway,'local_explanation') as local:
            create.return_value.read=AsyncMock(side_effect=retire)
            self.assertNotEqual(self.request('/styx',data)['status'],'explained')
            local.assert_not_called()
            create.return_value.complete.assert_not_called()

    def test_styx_same_zone_explicit_question_only_returns_text(self):
        snap=self.request('/snapshot')
        zid,label=next(iter(self.app.layouts[USER].allowed))
        data=dict(ref=snap['layout_ref'],zone_id=zid,label_id=label,question='Warum?',facts='Wand, ein.')
        self.app.local_ready=lambda:True
        with patch.object(gateway,'local_explanation',return_value="Beobachtung, Wirkung offen.") as explain:
            for bad in [dict(ref='stale'),dict(zone_id=zid+'x'),dict(label_id='wrong'),dict(action=self.action),dict(question='')]:
                self.assertNotEqual(self.request('/styx',{**data,**bad})['status'],'explained')
            explain.assert_not_called()
            self.assertEqual(self.request('/styx',data),dict(status='explained',answer='Beobachtung, Wirkung offen.'))
            explain.assert_called_once_with('Warum?', 'Wand, ein.')
        self.assertEqual(self.client.writes,[])

    def test_styx_lost_actor_does_not_deliver(self):
        snap=self.request('/snapshot')
        zid,label=next(iter(self.app.layouts[USER].allowed))
        data=dict(ref=snap['layout_ref'],zone_id=zid,label_id=label,question='Warum?',facts='Ein')
        self.app.local_ready=lambda:True
        def retired(*_):
            self.client.users.clear()
            return "retired"
        with patch.object(gateway,'local_explanation',side_effect=retired):
            self.assertEqual(self.request('/styx',data),dict(status='admin_required'))
        self.assertEqual(self.client.writes,[])


    def test_numeric_helper_baseline_matches_ticket_and_rejects_external_value_or_bounds_change(self):
        entity = "input_number.direct_helper"
        rid = "f" * 32
        self.client.home["entities"].append(dict(entity_id=entity,id=rid,platform="input_number",labels=["Flur"],disabled_by=None,hidden_by=None))
        state = dict(entity_id=entity,state="7",last_updated="2027-01-02T10:00:00Z",last_changed="2027-01-02T10:00:00Z",
                     attributes=dict(min=0,max=60,step=1,unit_of_measurement="min"))
        self.client.home["states"].append(state)
        self.client.services['input_number']={'set_value':{'fields':{'value':{}}}}
        action = dict(action='input_number.set_value',target=dict(entity_id=entity),data=dict(value=9))
        for change in (lambda: state.update(state="8"),lambda: state["attributes"].update(max=59),
                       lambda: state["attributes"].update(unit_of_measurement="lx"),lambda: state["attributes"].update(step=2)):
            state.update(state="7",attributes=dict(min=0,max=60,step=1,unit_of_measurement="min"))
            plan=self.request('/preview',action)
            self.assertEqual(plan['helper_baseline'],dict(entity_id=entity,member='registry:'+rid,state='7',unit='min',min=0,max=60,step=1,updated=state['last_updated']))
            change()
            self.assertIn(self.request('/execute',dict(ticket=plan['ticket'],action=action))['status'],('expired','target_changed'))
            self.assertFalse(self.client.writes)
        state.update(state='7',attributes=dict(min=0,max=60,step=1,unit_of_measurement='min'))
        plan=self.request('/preview',action)
        result=self.request('/execute',dict(ticket=plan['ticket'],action=action))
        self.assertEqual(result['status'],'completed')
        self.assertEqual(result['observed']['state'],'7')  # native ack, no value effect in this mock
        self.assertEqual(len(self.client.writes),1)
        self.assertEqual(self.request('/execute',dict(ticket=plan['ticket'],action=action))['status'],'expired')
        self.assertEqual(len(self.client.writes),1)


class RuleTests(unittest.TestCase):
    def setUp(self):
        from unittest.mock import patch
        try:
            from .check_ha_bundle import program_case
        except ImportError:
            from check_ha_bundle import program_case
        self.access=AppAccess()
        self.access.setUp()
        self.addCleanup(self.access.doCleanups)
        self.call=self.access.request
        self.client=self.access.client
        snap=program_case(self.access)
        # Native stored scene metadata and its read-only config API response.
        # Ordinary manual scene action tests remain unchanged.
        scene = next(r for r in self.client.home["entities"] if r["entity_id"]=="scene.evening")
        scene.update(platform="homeassistant", unique_id="fixture_scene")
        next(r for r in self.client.home["states"] if r["entity_id"]=="scene.evening")["attributes"]["id"]="fixture_scene"
        config={"id":"fixture_scene","name":"Fixture scene","entities":{"light.wall":{"state":"on"},
                                                                       "sensor.t0":{"state":"0"}}}
        scene_api=patch("ha_rules.scene_config_request",return_value=config)
        scene_api.start()
        self.addCleanup(scene_api.stop)
        snap=self.call("/snapshot")
        self.client.services['light']={'turn_on':{},'turn_off':{}}
        sel=next(r for r in snap['slots'] if r['label_id']=='z00')
        self.spec=dict(ref=snap['layout_ref'],zone_id=sel['zone_id'],label_id='z00',
                       when='entered',target='scene.evening',action='scene.turn_on',minutes=0,
                       lux=None,below=None)
        self.db={}
        self.posts=[]
        self.labels=[]
        def http(key,uid,config=None):
            self.assertEqual(key,'synthetic')
            if config is None:
                return self.db.get(uid)
            self.posts.append(uid)
            self.assertNotIn(uid,self.db)
            self.db[uid]=dict(config,id=uid)
            entity='automation.fresh'
            self.client.home['entities'].append(dict(id='f'*32,entity_id=entity,platform='automation',unique_id=uid,
                labels=[],disabled_by=None,hidden_by=None,area_id=None))
            self.client.home['states'].append(dict(entity_id=entity,state='on',attributes={'id':uid}))
            self.client.rules[entity]=self.db[uid]
        handler=patch('ha_rules.config_request',side_effect=http)
        handler.start()
        self.addCleanup(handler.stop)
        old=self.client.send
        def send(raw):
            m=json.loads(raw)
            if m['type']!='config/entity_registry/update':
                return old(raw)
            self.labels.append((m['entity_id'],m['labels']))
            self.assertEqual(m['entity_id'],'automation.fresh')
            self.client.home['entities'][-1]['labels']=m['labels']
            self.client.pending=dict(type='result',success=True,id=m['id'],result={})
        self.client.send=send

    def review(self):
        data=self.call('/rule-preview',self.spec)
        self.assertEqual(data['status'],'rule_preview',data)
        self.assertEqual(self.posts,[])
        return data

    def test_explicit_new_rule_in_ha_once_only_and_unchanged_legacy(self):
        old=json.dumps(self.client.rules['automation.evening'])
        draft=self.review()
        self.assertEqual(draft['definition']['triggers'][0]['entity_id'],'binary_sensor.p0')
        self.assertEqual(draft['definition']['actions'][0]['target'],{'entity_id':'scene.evening'})
        self.assertTrue(draft['legacy_count'])
        request=dict(ticket=draft['ticket'])
        self.assertEqual(self.call('/rule-create',request)['status'],'rule_created')
        self.assertEqual(self.labels,[('automation.fresh',['z00'])])
        self.assertEqual(self.call('/rule-create',request)['status'],'expired')
        self.assertEqual(json.dumps(self.client.rules['automation.evening']),old)
        self.assertEqual(len(self.posts),1)
        self.assertFalse(self.client.writes)
        snap=self.call('/snapshot')
        own=snap['rows']['programs']['automation.fresh']
        self.assertTrue(own['managed'])
        self.assertFalse(snap['rows']['programs']['automation.evening']['managed'])
        self.assertEqual(own['steps'][-1]['entity'],'scene.evening')
        self.assertEqual(self.call('/rule-preview',{**self.spec,'ref':snap['layout_ref']})['status'],'rule_exists')
        self.client.rules['automation.fresh']['alias']='Extern angepasst'
        self.assertFalse(self.call('/snapshot')['rows']['programs']['automation.fresh']['managed'])

    def test_afterrun_and_true_lux_zero_do_not_change_anything_in_preview(self):
        self.spec.update(target='light.wall',action='light.turn_off',when='left',minutes=7)
        t=self.review()['definition']['triggers'][0]
        self.assertEqual((t['from'],t['to'],t['for']),('on','off',{'minutes':7}))
        row=next(r for r in self.client.home['states'] if r['entity_id']=='sensor.t0')
        row['attributes'].update(device_class='illuminance',unit_of_measurement='lx')
        self.spec.update(action='light.turn_on',when='entered',minutes=0,lux='sensor.t0',below=30)
        self.assertEqual(self.call('/rule-preview',self.spec)['status'],'selection_expired')
        self.spec.update(ref=self.call('/snapshot')['layout_ref'])
        self.assertEqual(self.review()['definition']['conditions'][0],
                         {'condition':'numeric_state','entity_id':'sensor.t0','below':30})
        self.assertFalse(self.client.writes)

    def test_reject_foreign_unbound_or_invented_targets(self):
        for delta in [dict(target='sensor.t1'),dict(target='scene.wrong'),dict(action='script.turn_on'),
                      dict(lux='sensor.t1',below=0),dict(minutes=True),dict(minutes=-1),
                      dict(label_id='z01'),dict(when='changed'),dict(id='a1'),dict(ref='stale')]:
            with self.subTest(delta=delta):
                self.assertNotEqual(self.call('/rule-preview',{**self.spec,**delta})['status'],'rule_preview')
        self.assertFalse(self.posts)

    def test_owner_scope_replacement_and_concurrent_ha_creation(self):
        draft=self.review()
        self.assertEqual(self.call('/rule-create',{'ticket':draft['ticket']},scope=PREFIX+'x')['status'],'expired')
        draft=self.review()
        self.client.users[0].update(is_owner=False,group_ids=['system-admin'])
        self.assertEqual(self.call('/rule-create',{'ticket':draft['ticket']})['status'],'owner_required')
        self.client.users[0]['is_owner']=True
        draft=self.review()
        entity=next(x for x in self.client.home['entities'] if x['entity_id']=='scene.evening')
        entity['id']='e'*32
        self.assertNotEqual(self.call('/rule-create',{'ticket':draft['ticket']})['status'],'rule_created')
        self.spec.update(ref=self.call('/snapshot')['layout_ref'])
        draft=self.review()
        self.db[draft['rule_id']]={'id':draft['rule_id'],'alias':'other'}
        self.assertEqual(self.call('/rule-create',{'ticket':draft['ticket']})['status'],'rule_exists')
        self.assertEqual((self.posts,self.labels),([],[]))

    def _after_ha_removal(self):
        first=self.review()
        self.assertEqual(self.call('/rule-create',{'ticket':first['ticket']})['status'],'rule_created')
        uid=first['rule_id']
        receipt=self.access.app.rules.directory/uid
        self.db.pop(uid)
        self.client.rules.pop('automation.fresh')
        for part in ('states','entities'):
            self.client.home[part]=[r for r in self.client.home[part] if r['entity_id']!='automation.fresh']
        self.spec.update(ref=self.call('/snapshot')['layout_ref'])
        self.posts.clear()
        self.labels.clear()
        return uid,receipt

    def test_removed_rule_requires_new_explicit_confirmation_of_identical_definition(self):
        uid,receipt=self._after_ha_removal()
        original=receipt.read_bytes()
        draft=self.review()
        self.assertIs(draft['recreate'],True)
        self.assertEqual(draft['rule_id'],uid)
        self.assertEqual(self.call('/rule-create',{'ticket':draft['ticket']})['status'],'expired')
        self.assertEqual((self.posts,self.labels),([],[]))
        draft=self.review()
        request={'ticket':draft['ticket'],'recreate':True}
        self.assertEqual(self.call('/rule-create',request)['status'],'rule_created')
        self.assertEqual(self.call('/rule-create',request)['status'],'expired')
        self.assertEqual((self.posts,self.labels),([uid],[('automation.fresh',['z00'])]))
        self.assertEqual(receipt.read_bytes(),original)
        self.assertTrue(self.access.app.rules.managed(self.db[uid]))
        self.assertFalse(self.client.writes)

    def test_removed_rule_rejects_mismatched_definition_and_reserved_registry_identity(self):
        uid,receipt=self._after_ha_removal()
        original=receipt.read_bytes()
        altered=dict(self.spec,minutes=7)
        self.assertEqual(self.call('/rule-preview',altered)['status'],'rule_receipt_mismatch')
        self.client.home['entities'].append(dict(entity_id='automation.external',id='f'*32,
            platform='automation',unique_id=uid,disabled_by='user',labels=[]))
        self.assertEqual(self.call('/rule-preview',self.spec)['status'],'rule_exists')
        self.assertEqual((self.posts,self.labels),([],[]))
        self.assertEqual(receipt.read_bytes(),original)

    def test_receipt_or_ha_rule_changed_before_recreation_never_posts(self):
        uid,receipt=self._after_ha_removal()
        draft=self.review()
        self.db[uid]={'id':uid,'alias':'external'}
        self.assertEqual(self.call('/rule-create',dict(ticket=draft['ticket'],recreate=True))['status'],'rule_exists')
        self.assertEqual(self.db.pop(uid),{'id':uid,'alias':'external'})
        draft=self.review()
        receipt.unlink()
        self.assertEqual(self.call('/rule-create',dict(ticket=draft['ticket'],recreate=True))['status'],'expired')
        draft=self.review()
        self.assertEqual(self.call('/rule-create',dict(ticket=draft['ticket'],recreate=True))['status'],'expired')
        self.assertEqual((self.posts,self.labels),([],[]))
        self.assertFalse(receipt.exists())


class StaticAssets(unittest.TestCase):
    """Exercise only the packaged response path, with fictional bytes."""

    def request(self, path, method="GET", condition=None, data=b"package"):
        from email.parser import BytesHeaderParser

        asset = runtime.StaticResponse(runtime.HTTPStatus.OK, "application/octet-stream", data)
        handler = runtime.create_handler({path: asset})
        h = handler.__new__(handler)
        h.headers, h.wfile = Message(), BytesIO()
        if condition is not None:
            h.headers["If-None-Match"] = condition
        h.command, h.path, h.request_version = method, path, "HTTP/1.1"
        h.requestline = f"{method} {path} HTTP/1.1"
        getattr(h, "do_" + method)()
        raw, body = h.wfile.getvalue().split(b"\r\n\r\n", 1)
        first, head = raw.split(b"\r\n", 1)
        return int(first.split()[1]), BytesHeaderParser().parsebytes(head), body

    def test_static_assets_revalidate_per_release_and_content(self):
        for path in ("/start.js", "/bootstrap.mjs", "/pilotsuite.css",
                     "/brain-anatomy-indices-v1.bin", "/brain-anatomy-segments-v1.json"):
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual((status, body), (200, b"package"))
                self.assertEqual(headers["Cache-Control"], "private, no-cache")
                tag = headers["ETag"]
                self.assertIsNotNone(tag)
                for method, condition in (("GET", tag), ("HEAD", '"old", W/' + tag)):
                    code, fresh, content = self.request(path, method, condition)
                    self.assertEqual((code, content), (304, b""))
                    for key in ("Cache-Control", "ETag", "Content-Security-Policy",
                                "X-Content-Type-Options", "Referrer-Policy"):
                        self.assertEqual(fresh[key], headers[key])
                    self.assertNotIn("Content-Length", fresh)
                self.assertEqual(self.request(path, "HEAD")[2], b"")
                with patch.object(runtime, "VERSION", runtime.VERSION + ".next"):
                    updated = self.request(path, condition=tag)
                changed = self.request(path, condition=tag, data=b"different")
                for reply, expected in ((updated, b"package"), (changed, b"different")):
                    self.assertEqual((reply[0], reply[2]), (200, expected))
                    self.assertNotEqual(reply[1]["ETag"], tag)

    def test_non_static_or_unlisted_response_does_not_revalidate(self):
        tag = self.request("/start.js")[1]["ETag"]
        for path in ("/", "/index.html", "/connected.html", "/selection-expired.html",
                     "/connection-failed.html", "/ingress-openapi.json", "/healthz",
                     "/readyz", "/not-listed.js", "/start.js?anything"):
            status, headers, data = self.request(path, condition=tag)
            self.assertEqual(status, 200)
            self.assertTrue(data)
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertNotIn("ETag", headers)
        for path, status in (("/snapshot", 409), ("/start.js", 404)):
            code, headers, body = self.request(path, "POST", condition=tag)
            self.assertEqual(code, status)
            self.assertTrue(body)
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertNotIn("ETag", headers)

"""Exact native read-only ordinary-switch inventory, no new action Binding."""
import ast
import json
import re
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace as N
from unittest import TestCase

ROOT = Path(__file__).resolve().parents[2] / "custom_components/pilotsuite_single_action"
TREE = ast.parse((ROOT / "native.py").read_text())


class OrdinaryStockSwitchInventory(TestCase):
    def setUp(self):
        self.rows, self.states, self.areas, self.denied = {}, {}, {}, set()
        self.reg = N(entities=self.rows, async_get=self.rows.get)
        self.hass = N(states=N(get=self.states.get), registry=self.reg, areas=self.areas)
        self.actor = N(id="actor", is_admin=True, permissions=N(check_entity=lambda entity, _mode: entity not in self.denied))
        self.ns = dict(re=re, json=json, sha256=sha256,
                       DOMAINS=("light", "switch", "fan", "media_player", "input_number", "input_boolean"),
                       POLICY_READ="read", POLICY_CONTROL="control", SCENE_LABEL="scene",
                       Binding=lambda zone, rid, rev, member: N(zone_id=zone, registry_id=rid, revision=rev, member_id=member),
                       er=N(async_get=lambda hass: hass.registry), ar=N(async_get=lambda hass: N(async_get_area=hass.areas.get)),
                       dr=N(async_get=lambda _: N(async_get=lambda _: None)),
                       lr=N(async_get=lambda _: N(async_get_label=lambda _: True)),
                       workspace_readings=lambda *_: [], workspace_sensors=lambda *_, **_opts: {"items": [], "truncated": False},
                       lighting_preferences=lambda *_: {})
        exec(compile((ROOT / "zone_label_membership.py").read_text(), str(ROOT / "zone_label_membership.py"), "exec"), self.ns)
        wanted = [n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name in ("current", "workspace_listing", "workspace_search_cards")]
        exec(compile(ast.Module(body=wanted, type_ignores=[]), str(ROOT / "native.py"), "exec"), self.ns)
        self.anchor = "binary_sensor.room"
        self.area("room")
        self.area("other")
        self.row(self.anchor, "room", "occupancy", labels={"room", "habitus_zone"}, state="on")
        self.row("binary_sensor.other", "other", "occupancy", labels={"other", "habitus_zone"}, state="on")

    def area(self, tag):
        self.areas[tag] = N(id=tag, labels={tag})

    def row(self, entity, tag, klass, *, labels=None, platform="fixture", state="off", **attributes):
        r = N(entity_id=entity, domain=entity.split(".")[0], id=f"{len(self.rows)+1:032x}", unique_id=entity,
              labels=set(labels if labels is not None else {tag}), area_id=tag, device_id=None,
              disabled=False, hidden_by=None, entity_category=None, platform=platform, device_class=None,
              original_device_class=klass)
        self.rows[entity] = r
        self.states[entity] = N(entity_id=entity, name=entity, state=state,
                                attributes={**({"device_class": klass} if klass else {}), **attributes})
        return r

    def listing(self, **kw):
        return self.ns["workspace_listing"](self.hass, self.reg, self.actor, self.anchor, **kw)

    def media_pair(self):
        # Only the source of the second anchor's area varies. Both zone
        # labels are direct on the player, regardless of the actor's view.
        other = self.rows["binary_sensor.other"]
        parent = N(id="occupancy-device", labels=set(), area_id="other", disabled_by=None)
        other.device_id = parent.id
        self.ns["dr"] = N(async_get=lambda _: N(async_get={parent.id: parent}.get))
        entity = "media_player.duo"
        player = self.row(entity, "room", None, labels={"room", "other"}, platform="sonos",
                          state="playing", group_members=[entity], supported_features=4)
        for module in ("brain_device_scope.py", "media_command.py"):
            exec(compile((ROOT / module).read_text(), str(ROOT / module), "exec"), self.ns)
        return other, player, parent

    def test_shared_player_keeps_original_but_never_exclusive_brain_or_overview(self):
        other, player, parent = self.media_pair()
        def players(anchor):
            return self.ns["project_player_domains"](
                anchor, list(self.rows.values()), self.areas.get, {parent.id: parent}.get,
                lambda _: True, lambda key: key not in self.denied,
                domains=("media_player", "camera", "remote"))["media_player"]

        def overview():
            zones = self.ns["workspace_listing"](self.hass, self.reg, self.actor, None)["zones"]
            return {zone["anchor"]: zone["players"] for zone in zones}

        for area in ("other", None):
            other.area_id = area
            for readable in (True, False):
                self.denied = set() if readable else {other.entity_id}
                with self.subTest(area=area, readable=readable):
                    data = self.listing()
                    relation = "shared_service" if readable else "service_zone"
                    self.assertEqual(data["members"], [])
                    self.assertEqual(data["label_membership"]["items"], [
                        {"entity": player.entity_id, "label_ids": ["room"], "relation": relation}])
                    self.assertEqual(data["original_inventory"]["items"], [
                        {"entity": player.entity_id, "registry_id": player.id,
                         "name": player.entity_id, "relation": relation}])
                    second = self.ns["workspace_listing"](self.hass, self.reg, self.actor, other.entity_id)
                    if readable:
                        self.assertEqual(second["original_inventory"]["items"], data["original_inventory"]["items"])
                    else:
                        self.assertIsNone(second)
                        self.assertNotIn("other", json.dumps(data))
                    self.assertEqual(overview(), {self.anchor: [], **({other.entity_id: []} if readable else {})})
                    self.assertEqual(players(self.anchor), [])

        self.denied.clear()
        player.labels = {"room"}
        self.assertEqual(players(self.anchor), [player.entity_id])
        self.assertEqual(overview()[self.anchor], [player.entity_id])
        # Inheriting an area can veto a conflict, never grant a new command.
        player.area_id, player.labels = "other", {"other"}
        self.assertEqual(players(other.entity_id), [])
        self.assertEqual(overview()[other.entity_id], [])

    def test_shared_player_veto_does_not_promote_a_seventeenth_command_target(self):
        other, player, parent = self.media_pair()
        other.area_id = None
        # The shared player sorts first. Only the next 15 targets were
        # previously in the bounded command projection for this snapshot.
        ids = [f"media_player.room_{i:02d}" for i in range(16)]
        for entity in ids:
            self.row(entity, "room", None, platform="sonos", state="playing")
        scope = self.ns["project_players"](self.anchor, list(self.rows.values()), self.areas.get,
                                           {parent.id: parent}.get, lambda _: True, lambda _: True)
        zones = self.ns["workspace_listing"](self.hass, self.reg, self.actor, None)["zones"]
        self.assertEqual((scope, next(z["players"] for z in zones if z["anchor"] == self.anchor)),
                         (ids[:15], ids[:15]))
        self.assertEqual({item["entity"] for item in self.listing()["original_inventory"]["items"]},
                         {player.entity_id, *ids})

    def test_real_media_scope_rechecks_shared_player_even_with_matching_witness(self):
        import asyncio
        from copy import deepcopy
        from datetime import datetime, timezone
        from enum import IntFlag
        class Feature(IntFlag):
            VOLUME_SET = 4
            VOLUME_MUTE = 8
        other, player, _ = self.media_pair()
        sample = self.states[player.entity_id]
        sample.attributes["supported_features"] = Feature.VOLUME_SET | Feature.VOLUME_MUTE
        sample.attributes["is_volume_muted"] = False
        sample.last_updated = datetime(2026, 1, 1, tzinfo=timezone.utc)
        sample.last_updated_timestamp = sample.last_updated.timestamp()
        sample.context = N(id="fixture")
        calls, replies = [], []
        async def spy(*args, **kw):
            calls.append(args)
        async def principal(_):
            return self.actor
        connection = N(user=self.actor, refresh_token_id="fixture",
                       send_result=lambda _, result: replies.append(result),
                       send_error=lambda _, code, reason: replies.append(code))
        self.hass.services = N(has_service=lambda *args: args in (("media_player", "volume_set"), ("media_player", "volume_mute")), async_call=spy)
        cache = self.ns["MediaCommandWitnesses"](N(time=lambda: 0, call_at=lambda *_: N(cancel=lambda: None)))
        self.ns.update(hass=self.hass, source=N(_active=lambda: True, _principal=principal),
                       media_witnesses=cache, MediaPlayerEntityFeature=Feature, media_features={"volume": Feature.VOLUME_SET,"mute": Feature.VOLUME_MUTE},
                       Context=lambda **kw: kw)
        scope = next(n for n in ast.walk(TREE) if isinstance(n, ast.FunctionDef) and n.name == "media_scope")
        handler = deepcopy(next(n for n in ast.walk(TREE) if isinstance(n, ast.AsyncFunctionDef) and n.name == "zone_media_command"))
        handler.decorator_list = []
        sonos = next(n for n in ast.walk(TREE) if isinstance(n, ast.FunctionDef) and n.name == "sonos_states")
        exec(compile(ast.Module(body=[scope, sonos, handler], type_ignores=[]), str(ROOT / "native.py"), "exec"), self.ns)
        key = (connection, self.actor.id, connection.refresh_token_id, self.anchor, player.entity_id)
        for area, readable, shared in (("other", True, True), (None, True, True), (None, False, True), (None, True, False)):
            other.area_id = area
            self.denied = set() if readable else {other.entity_id}
            player.labels = {"room", "other"} if shared else {"room"}
            with self.subTest(area=area, readable=readable, shared=shared):
                calls.clear()
                replies.clear()
                # Supply a matching receipt even for a contested scope. The
                # command must independently recheck current zone ownership.
                receipt = cache.issue(key, self.rows[self.anchor], player, sample, ["volume"], Feature)
                msg = dict(id=1, anchor=self.anchor, entity=player.entity_id, kind="volume", value=0.25,
                           revision=receipt["revision"], native_media_witness=receipt["token"])
                asyncio.run(self.ns["zone_media_command"](self.hass, connection, msg))
                self.assertFalse(cache.rows)
                self.assertEqual(calls, [] if shared else [
                    ("media_player", "volume_set", {"entity_id": player.entity_id, "volume_level": 0.25})])
                self.assertEqual(replies, ["unavailable"] if shared else [{"submitted": True}])
                # Same actual exclusive scope, current stock singleton and
                # same Boolean, including a foreign invisible zone.
                calls.clear(); replies.clear()
                receipt = cache.issue(key, self.rows[self.anchor], player, sample, ["mute"], Feature)
                self.assertIsNotNone(receipt)
                msg = dict(id=2, anchor=self.anchor, entity=player.entity_id, kind="mute", muted=True,
                           revision=receipt["revision"], native_media_witness=receipt["token"])
                asyncio.run(self.ns["zone_media_command"](self.hass, connection, msg))
                self.assertFalse(cache.rows)
                self.assertEqual(calls, [] if shared else [
                    ("media_player", "volume_mute", {"entity_id": player.entity_id, "is_volume_muted": True})])
                self.assertEqual(replies, ["unavailable"] if shared else [{"submitted": True}])

    def test_device_only_stays_discoverable_after_removing_direct_tag(self):
        from runpy import run_path
        review = run_path(str(ROOT / "zone_membership_review.py"))["project_zone_membership_review"]
        entity = "light.desk"
        parent = N(id="device", labels={"room"}, area_id="room", disabled_by=None)
        self.ns["dr"] = N(async_get=lambda _: N(async_get={parent.id: parent}.get))
        lamp = self.row(entity, "room", None, labels={"room", "context"})
        lamp.device_id = parent.id
        self.row("light.untagged", "room", None, labels=set())
        self.row("light.shared", "room", None, labels={"room", "other"})
        self.row("light.private", "room", None, labels=set())
        self.denied.add("light.private")
        current = self.ns["current"]
        self.assertEqual(current(self.hass, self.anchor, entity)[0].member_id, entity)
        self.assertEqual([r["entity"] for r in self.listing()["members"]], [entity])

        def search():
            zones = [{"anchor": anchor, "state": "on"} for anchor in (self.anchor, "binary_sensor.other")]
            self.ns["workspace_search_cards"](self.hass, self.reg, self.actor, zones)
            return zones[0]

        self.assertEqual([r["entity"] for r in search()["search_lights"]], [entity])
        lamp.labels.remove("room")
        editor = review(self.rows.values(), anchor=self.anchor, area_id="room", tag="room",
                        all_zone_tags={"room", "other"}, device_lookup={parent.id: parent}.get,
                        can_read=lambda key: key not in self.denied, name_for=lambda row: row.entity_id)
        self.assertEqual({r["entity"] for r in editor["candidates"]}, {entity, "light.untagged", "light.shared"})
        reasons = {r["entity"]: r["reason"] for r in editor["suggestions"]}
        self.assertIn("Gerät trägt das Zonen-Tag", reasons[entity])
        self.assertIn("light.untagged", reasons)
        self.assertNotIn("light.shared", reasons)
        report = self.listing()
        for key in ("label_membership", "original_inventory"):
            self.assertEqual([(r["entity"], r["relation"]) for r in report[key]["items"]],
                             [("light.shared", "shared_assignment")])
        self.assertEqual(report["members"], [])
        self.assertIsNone(current(self.hass, self.anchor, entity))
        self.assertNotIn("search_lights", search())
        self.assertEqual((lamp.labels, parent.labels), ({"context"}, {"room"}))

    def test_parent_tag_never_supplies_stock_or_action_scope_in_either_resolver(self):
        parent = N(id="device", labels={"room"}, area_id="room", disabled_by=None)
        self.ns["dr"] = N(async_get=lambda _: N(async_get={parent.id: parent}.get))
        index = (self.reg, {tag: {self.rows["binary_sensor." + tag].id} for tag in ("room", "other")})
        for entity, klass, state, options in (
            ("light.lamp", None, "on", {}),
            ("light.missing", None, "unavailable", {"_inventory": True}),
            ("switch.plug", "outlet", "off", {}),
            ("switch.plain", "switch", "off", {"_inventory": True, "_workspace_stock_switch": True}),
            ("media_player.local", None, "playing", {}),
            ("fan.local", None, "on", {}),
            ("climate.local", None, "heat", {"_stock_climate": True}),
            ("vacuum.local", None, "docked", {"_stock_vacuum": True}),
        ):
            row = self.row(entity, "room", klass, state=state)
            row.device_id = parent.id
            for indexed in (None, index):
                with self.subTest(entity=entity, indexed=indexed is not None):
                    def resolve():
                        return self.ns["current"](self.hass, self.anchor, entity, _anchor_index=indexed, **options)
                    row.labels = {"room"}
                    self.assertIsNotNone(resolve())
                    parent.labels.add("other")
                    self.assertIsNone(resolve())
                    parent.labels.remove("other")
                    row.labels.clear()
                    self.assertIsNone(resolve())

    def test_exact_plain_stock_switch_inventory_is_passive_binding_none(self):
        entity = "switch.ordinary"
        sample = self.states[self.row(entity, "room", "switch").entity_id]
        outlet = "switch.socket"
        self.row(outlet, "room", "outlet")
        current = self.ns["current"]
        self.assertIsNone(current(self.hass, self.anchor, entity))
        self.assertIsNone(current(self.hass, self.anchor, entity, _inventory=True))
        self.assertEqual([x["entity"] for x in self.listing()["members"]], [outlet])
        new = self.listing(include_ordinary_stock_switches=True)
        self.assertEqual([x["entity"] for x in new["members"]], [entity, outlet])
        binding, result = current(self.hass, self.anchor, entity, _inventory=True, _workspace_stock_switch=True)
        self.assertIsNone(binding)
        self.assertIs(result, sample)
        self.assertIsNone(current(self.hass, self.anchor, entity, _workspace_stock_switch=True))
        self.assertEqual(current(self.hass, self.anchor, outlet)[0].member_id, outlet)
        self.assertEqual(self.listing()["original_inventory"], new["original_inventory"])
        zones = [{"anchor": self.anchor, "state": "on"}]
        self.ns["workspace_search_cards"](self.hass, self.reg, self.actor, zones)
        self.assertEqual([x["entity"] for x in zones[0]["search_outlets"]], [outlet])
        # Ordinary switch inventory is opt-in even when a caller wants
        # device Original identities or scene/read-only service coverage.
        self.assertIsNone(current(self.hass, self.anchor, entity, _shallow=True))
        self.assertIsNone(current(self.hass, self.anchor, entity, _inventory=True, _anchor_index=(self.reg, {"room": {self.rows[self.anchor].id}})))

    def test_no_classless_wrapper_shared_foreign_denied_malformed_or_stale_inventory(self):
        self.row("switch.local", "room", "switch")
        self.row("switch.classless", "room", None)
        self.row("switch.group", "room", "switch", platform="group")
        self.row("switch.template", "room", "switch", platform="template")
        self.row("switch.mqtt_template", "room", "switch", platform="mqtt_template")
        self.row("switch.wrapper", "room", "switch", platform="switch_as_x")
        self.row("switch.universal", "room", "switch", platform="universal")
        self.row("switch.shared", "room", "switch", labels={"room", "other"})
        self.row("switch.foreign", "other", "switch")
        self.row("switch.denied", "room", "switch"); self.denied.add("switch.denied")
        self.row("switch.conflicting", "room", "switch").original_device_class = "outlet"
        self.row("switch.malformed", "room", "switch", entity_id=["switch.peer"])
        self.row("switch.restored", "room", "switch", restored=True)
        self.row("switch.assumed", "room", "switch", assumed_state=0)
        self.row("switch.unavailable", "room", "switch", state="unavailable")
        self.row("switch.hidden", "room", "switch").hidden_by = "user"
        self.row("switch.mismatched", "room", "switch")
        self.states["switch.mismatched"].entity_id = "switch.other"
        new = self.listing(include_ordinary_stock_switches=True)
        self.assertEqual([x["entity"] for x in new["members"]], ["switch.local"])
        passive = {x["entity"]: x["relation"] for x in new["original_inventory"]["items"]}
        self.assertEqual(passive["switch.classless"], "assignment")
        self.assertEqual(passive["switch.shared"], "shared_assignment")
        self.assertNotIn("switch.foreign", passive)
        self.assertNotIn("switch.denied", passive)
        self.assertEqual(self.listing()["members"], [])

    def test_only_plain_selected_admin_read_may_use_private_inventory_option(self):
        handler = next(n for n in ast.walk(TREE) if isinstance(n, ast.AsyncFunctionDef) and n.name == "workspace")
        decision = next(n for n in ast.walk(handler) if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "ordinary_stock_switch_inventory" for t in n.targets))
        code = compile(ast.Module(body=[decision], type_ignores=[]), str(ROOT / "native.py"), "exec")
        plain = dict(id=1, type="pilotsuite_single_action/workspace", anchor=self.anchor)
        for anchor, admin, msg, expected in [(self.anchor, True, plain, True), (self.anchor, False, plain, False),
                (None, True, {k:v for k,v in plain.items() if k != "anchor"}, False),
                (self.anchor, True, {**plain, "include_device_scope": True}, False),
                (self.anchor, True, {**plain, "include_history_sources": True}, False),
                (self.anchor, True, {**plain, "sensor_comparison_choices": True}, False)]:
            ns = dict(anchor=anchor, user=N(is_admin=admin), msg=msg)
            exec(code, ns)
            self.assertIs(ns["ordinary_stock_switch_inventory"], expected)
        calls = [n for n in ast.walk(handler) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "workspace_listing"]
        def has_option(call):
            matches = [k for k in call.keywords if k.arg is None and isinstance(k.value, ast.IfExp)
                       and isinstance(k.value.test, ast.Name) and k.value.test.id == "ordinary_stock_switch_inventory"
                       and ast.literal_eval(k.value.body) == {"include_ordinary_stock_switches": True}
                       and ast.literal_eval(k.value.orelse) == {}]
            return len(matches) == 1
        self.assertEqual(len([n for n in calls if has_option(n)]), 2)
        all_calls = [n for n in ast.walk(TREE) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "workspace_listing"]
        self.assertEqual(len([n for n in all_calls if has_option(n)]), 2)
        # One and only one product caller opts the private current() flag in.
        uses = [n for n in ast.walk(TREE) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)
                and n.func.id == "current" and any("_workspace_stock_switch" in ast.unparse(k) for k in n.keywords)]
        self.assertEqual(len(uses), 1)
        listing = next(n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name == "workspace_listing")
        self.assertIn(uses[0], list(ast.walk(listing)))
        self.assertTrue(any(k.arg == "_inventory" and ast.literal_eval(k.value) is True for k in uses[0].keywords))

    def grouped_device_fixture(self):
        device_id = "a" * 32
        parent = N(id=device_id, labels=set(), area_id="room", disabled_by=None, entry_type=None)
        devices = {device_id: parent}
        self.ns["dr"] = N(async_get=lambda _: N(async_get=devices.get))
        lamp = self.row("light.desk", "room", None, state="on")
        switch = self.row("switch.ordinary", "room", "switch")
        socket = self.row("switch.socket", "room", "outlet")
        for row in (lamp, switch, socket):
            row.device_id = device_id
        return device_id, parent, devices, lamp, switch, socket

    def test_plain_admin_passive_device_hint_preserves_deep_and_original_contracts(self):
        device_id, parent, devices, lamp, switch, socket = self.grouped_device_fixture()
        base = self.listing()
        plain = self.listing(include_ordinary_stock_switches=True)
        self.assertEqual(plain["members"], [
            {"entity": row.entity_id, "name": row.entity_id, "device_id": device_id}
            for row in (lamp, switch, socket)])
        self.assertEqual(base["members"], [
            {"entity": row.entity_id, "name": row.entity_id} for row in (lamp, socket)])
        self.assertEqual(base["original_inventory"], plain["original_inventory"])
        self.assertTrue(all(set(row) == {"entity", "registry_id", "name", "relation"}
                            for row in plain["original_inventory"]["items"]))
        self.assertEqual(base["label_membership"], plain["label_membership"])
        fresh = self.listing(include_ordinary_stock_switches=True, sensor_report_sources={}, schedule_sources={}, scene_aftercheck_claims=[])
        self.assertEqual(fresh, plain, 'existing first and fresh plain projections still agree')
        current = self.ns["current"]
        self.assertIsNone(current(self.hass, self.anchor, switch.entity_id))
        self.assertIsNone(current(self.hass, self.anchor, switch.entity_id, _inventory=True, _workspace_stock_switch=True)[0])
        self.assertEqual(current(self.hass, self.anchor, lamp.entity_id)[0].member_id, lamp.entity_id)
        # Exact existing deeper identity projector, no ordinary-switch option.
        exec(compile((ROOT / "brain_device_scope.py").read_text(), str(ROOT / "brain_device_scope.py"), "exec"), self.ns)
        self.ns["ar"] = N(async_get=lambda _: N(async_get_area=self.areas.get, areas=self.areas))
        deep = self.listing(include_helper_identities=True, include_device_original_identities=True)
        self.assertEqual(deep["members"], base["members"])
        self.assertEqual({row["entity"] for row in deep["device_original_identities"]["items"]}, {lamp.entity_id, socket.entity_id})
        self.assertEqual(deep["original_inventory"], base["original_inventory"])
        mixed = self.listing(include_ordinary_stock_switches=True, include_helper_identities=True, include_device_original_identities=True)
        self.assertTrue(all('device_id' not in row for row in mixed['members']))
        self.actor.is_admin = False
        self.assertTrue(all("device_id" not in row for row in self.listing(include_ordinary_stock_switches=True)["members"]))

    def test_passive_device_hint_denies_missing_shared_malformed_or_ambiguous_evidence(self):
        for loss in ("missing-id", "missing-parent", "wrong-parent", "disabled-parent", "service-parent",
                     "foreign-parent-label", "foreign-member-label", "no-direct-tag", "hidden", "disabled",
                     "denied", "duplicate-identity", "malformed-id", "virtual", "unavailable",
                     "noncanonical-state", "wrong-state-identity"):
            with self.subTest(loss=loss):
                self.setUp()
                device_id, parent, devices, lamp, switch, socket = self.grouped_device_fixture()
                if loss == "missing-id": lamp.device_id = None
                if loss == "missing-parent": devices.clear()
                if loss == "wrong-parent": parent.id = "b" * 32
                if loss == "disabled-parent": parent.disabled_by = "user"
                if loss == "service-parent": parent.entry_type = "service"
                if loss == "foreign-parent-label": parent.labels.add("other")
                if loss == "foreign-member-label": lamp.labels.add("other")
                if loss == "no-direct-tag": lamp.labels.clear()
                if loss == "hidden": lamp.hidden_by = "user"
                if loss == "disabled": lamp.disabled = True
                if loss == "denied": self.denied.add(lamp.entity_id)
                if loss == "duplicate-identity":
                    duplicate = self.row("light.hidden_duplicate", "room", None); duplicate.id = lamp.id; duplicate.hidden_by = "user"
                if loss == "malformed-id":
                    lamp.device_id = "device"; devices["device"] = N(id="device", labels=set(), area_id="room", disabled_by=None)
                if loss == "virtual": lamp.platform = "mqtt_template"
                if loss == "unavailable": self.states[lamp.entity_id].state = "unavailable"
                if loss == "noncanonical-state": self.states[lamp.entity_id].attributes["assumed_state"] = 0
                if loss == "wrong-state-identity": self.states[lamp.entity_id].entity_id = "light.foreign"
                result = self.listing(include_ordinary_stock_switches=True)
                self.assertFalse(any(row.get("device_id") for row in result["members"] if row["entity"] == lamp.entity_id))

    def test_passive_device_hint_requires_same_actual_rows_and_parent_seen_by_original_projection(self):
        for loss in ("registry-replacement", "state-replacement", "parent-replacement"):
            with self.subTest(loss=loss):
                self.setUp()
                device_id, parent, devices, lamp, switch, socket = self.grouped_device_fixture()
                project = self.ns["project_workspace_originals"]
                active = False
                seen = 0
                def device_lookup(key):
                    nonlocal seen
                    value = devices.get(key)
                    if active and loss == "parent-replacement" and key == device_id:
                        seen += 1
                        if seen > 1: value = N(**vars(value))
                    return value
                self.ns["dr"] = N(async_get=lambda _: N(async_get=device_lookup))
                def changed(*args, **kw):
                    nonlocal active
                    active = True
                    if loss == "registry-replacement": self.rows[lamp.entity_id] = N(**vars(lamp))
                    if loss == "state-replacement": self.states[lamp.entity_id] = N(**vars(self.states[lamp.entity_id]))
                    try: return project(*args, **kw)
                    finally: active = False
                self.ns["project_workspace_originals"] = changed
                data = self.listing(include_ordinary_stock_switches=True)
                self.assertNotIn("device_id", next(row for row in data["members"] if row["entity"] == lamp.entity_id))
                if loss == "parent-replacement":
                    self.assertTrue(all("device_id" not in row for row in data["members"]))
                self.assertIn(lamp.entity_id, {item["entity"] for item in data["original_inventory"]["items"]})

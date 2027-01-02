"""Exercise the existing fictional rule store and App path. No sockets or HA."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import ha_gateway
from tests.new_domain import test_app_access as stock


IDS = {"duration": "input_number.delay", "threshold": "input_number.dark",
       "brightness": "input_number.level"}
RULE = "automation.fresh"


class BoundRule(unittest.TestCase):
    def setUp(self):
        sim = self.sim = stock.RuleTests()
        sim.setUp()
        self.addCleanup(sim.doCleanups)
        self.call = sim.call
        home = sim.client.home
        for i, (eid, unit, value) in enumerate(zip(IDS.values(), ("min", "lx", "%"), ("0.0", "30", "42.0"))):
            home["entities"].append(dict(id=f"{600+i:032x}", entity_id=eid, platform="input_number",
                                         unique_id=f"helper-{i}", labels=["z00"], hidden_by=None, disabled_by=None))
            home["states"].append(dict(entity_id=eid, state=value, last_updated="2026-01-01T10:00:00Z",
                                       attributes={"unit_of_measurement": unit}))
        self.entities = {r["entity_id"]: r for r in home["entities"]}
        self.states = {s["entity_id"]: s for s in home["states"]}
        self.fields = dict(sim.spec, ref=self.call("/snapshot")["layout_ref"], target="light.wall",
                           action="light.turn_on", lux="sensor.lux", below=30, helpers=dict(IDS))

    def preview(self, **changes):
        draft = self.call("/rule-preview", dict(self.fields, **changes))
        self.assertEqual(draft["status"], "rule_preview", draft)
        return draft

    def test_create_once_and_read_exact_dynamic_steps_without_constant_substitutes(self):
        legacy = deepcopy(self.sim.client.rules["automation.evening"])
        draft = self.preview()
        self.assertEqual(draft["helper_values"], dict(duration=0, threshold=30, brightness=42))
        definition = draft["definition"]
        self.assertIn(IDS["duration"], definition["triggers"][0]["for"]["minutes"])
        self.assertEqual(definition["conditions"][0]["below"], IDS["threshold"])
        self.assertIn(IDS["brightness"], definition["actions"][0]["data"]["brightness_pct"])
        self.assertEqual(self.sim.posts, [])
        request = dict(ticket=draft["ticket"])
        self.assertEqual(self.call("/rule-create", request)["status"], "rule_created")
        self.assertEqual(self.call("/rule-create", request)["status"], "expired")
        flow = self.call("/snapshot")["rows"]["programs"][RULE]
        self.assertTrue(flow["managed"])
        self.assertFalse(flow["partial"])
        self.assertEqual(flow["edges"], [[0, 1], [1, 2]])
        trigger, condition, action = flow["steps"]
        for step, primary, helper in zip(flow["steps"], ("binary_sensor.p0", "sensor.lux", "light.wall"), IDS.values()):
            self.assertEqual((step["entity"], step["helper"]), (primary, helper))
            self.assertEqual(step["references"], sorted([primary, helper]))
        self.assertEqual((trigger["from"], trigger["to"]), ("off", "on"))
        self.assertNotIn("minutes", trigger)
        self.assertNotIn("below", condition)
        self.assertNotIn("brightness_pct", action)
        self.assertEqual(self.sim.client.rules["automation.evening"], legacy)
        self.assertFalse(self.sim.client.writes)

    def test_one_role_only_and_integer_boundaries(self):
        for role, low, high in (("duration", 0, 1440), ("threshold", 1, 200000), ("brightness", 1, 100)):
            for value in (low, high):
                with self.subTest(role=role, value=value):
                    self.states[IDS[role]]["state"] = str(value)+".0"
                    changes = dict(helpers={role: IDS[role]})
                    if role == "duration":
                        changes.update(minutes=value, when="left", action="light.turn_off")
                    elif role == "threshold":
                        changes.update(below=value)
                    else:
                        changes.update(lux=None, below=None)
                    draft = self.preview(**changes)
                    self.assertEqual(draft["helper_values"], {role: value})
                    cfg = dict(draft["definition"], id=draft["rule_id"])
                    flow = ha_gateway.configured_flow(cfg, set(self.states), managed=True)
                    self.assertFalse(flow["partial"])
                    self.assertEqual([s["helper"] for s in flow["steps"] if "helper" in s], [IDS[role]])

    def test_reject_incomplete_invented_and_inapplicable_bindings(self):
        for changes in (dict(helpers=None), dict(helpers={}), dict(helpers=[]), dict(helpers={"other": "input_number.x"}),
                        dict(helpers={"duration": []}), dict(helpers={"duration": "number.delay"}),
                        dict(helpers={"duration": "input_number.x' }}"}), dict(helpers={"duration": "{{ other }}"}),
                        dict(helpers=dict(IDS, duration=IDS["threshold"])), dict(minutes=7), dict(below=31),
                        dict(lux=None, below=None), dict(lux="sensor.t0"), dict(action="light.turn_off"),
                        dict(action="scene.turn_on", target="scene.evening"), dict(brightness=42)):
            with self.subTest(changes=changes):
                self.assertNotEqual(self.call("/rule-preview", dict(self.fields, **changes))["status"], "rule_preview")
        self.assertFalse(self.sim.posts)

    def test_unknown_wrong_unit_ineligible_or_foreign_helper_never_previews(self):
        with patch.dict(self.entities[IDS["duration"]], unique_id="helper-1"):
            self.assertNotEqual(self.call("/rule-preview", self.fields)["status"], "rule_preview")
        for role, bad in (("duration", "1441"), ("threshold", "0"), ("brightness", "101")):
            eid = IDS[role]
            state, registry = self.states[eid], self.entities[eid]
            for update in ({"state": bad}, {"state": "unknown"}, {"state": "unavailable"}, {"state": "42.5"},
                           {"state": "nan"}, {"state": True}, {"state": "1e2"}):
                with self.subTest(role=role, update=update), patch.dict(state, update):
                    self.assertNotEqual(self.call("/rule-preview", self.fields)["status"], "rule_preview")
            for update in ({"assumed_state": True}, {"restored": True}, {"unit_of_measurement": "s"}):
                with self.subTest(role=role, update=update), patch.dict(state["attributes"], update):
                    self.assertNotEqual(self.call("/rule-preview", self.fields)["status"], "rule_preview")
            for update in ({"labels": ["z01"]}, {"platform": "other"}, {"hidden_by": "user"}, {"id": "b"*32}):
                with self.subTest(role=role, update=update), patch.dict(registry, update):
                    self.assertNotEqual(self.call("/rule-preview", self.fields)["status"], "rule_preview")
        with patch.dict(self.states["sensor.lux"], state="unavailable"):
            self.assertNotEqual(self.call("/rule-preview", self.fields)["status"], "rule_preview")
        self.assertFalse(self.sim.posts)

    def test_revalidate_brightness_value_revision_registry_and_membership_on_confirmation(self):
        eid = IDS["brightness"]
        state, registry = self.states[eid], self.entities[eid]
        for record, changes in ((state, {"state": "43"}), (state, {"last_updated": "2026-01-01T11:00:00Z"}),
                                (registry, {"unique_id": "replacement"}), (registry, {"id": "b"*32}),
                                (registry, {"labels": ["z01"]}), (state["attributes"], {"restored": True})):
            request = dict(ticket=self.preview()["ticket"])
            with self.subTest(changes=changes), patch.dict(record, changes):
                self.assertNotEqual(self.call("/rule-create", request)["status"], "rule_created")
            self.assertEqual(self.call("/rule-create", request)["status"], "expired")
        self.assertFalse(self.sim.posts)

    def test_only_exact_managed_definition_can_expose_helper_links(self):
        draft = self.preview()
        cfg = dict(draft["definition"], id=draft["rule_id"])
        local = set(self.states)
        changed = deepcopy(cfg)
        changed["actions"][0]["data"]["brightness_pct"] += " "
        extended = dict(cfg, mode="restart")
        for raw, scope, managed in ((cfg, local, False), (cfg, local-{IDS["threshold"]}, True),
                                   (changed, local, True), (extended, local, True), (dict(cfg, id="other"), local, True)):
            flow = ha_gateway.configured_flow(raw, scope, managed=managed)
            self.assertTrue(flow["partial"])
            self.assertFalse(any("helper" in s or set(s["references"]) & set(IDS.values()) for s in flow["steps"]))
            self.assertNotIn("{{", str(flow))

    def test_brightness_only_malformed_declaration_is_partial(self):
        draft = self.preview(helpers={"brightness": IDS["brightness"]})
        cfg = dict(draft["definition"], id=draft["rule_id"])
        for value in (None, {}, 77, "{{ alt }}"):
            cfg["actions"][0]["data"]["brightness_pct"] = value
            flow = ha_gateway.configured_flow(cfg, set(self.states), managed=True)
            self.assertTrue(flow["partial"])
            self.assertNotIn("helper", flow["steps"][-1])

    def test_recreate_only_after_matching_review_and_repeated_current_binding(self):
        self.sim.spec = dict(self.fields)
        uid, receipt = self.sim._after_ha_removal()
        self.fields.update(ref=self.sim.spec["ref"])
        old = receipt.read_bytes()
        same = self.preview()
        self.assertTrue(same["recreate"])
        request = dict(ticket=same["ticket"], recreate=True)
        with patch.dict(self.states[IDS["brightness"]], state="49"):
            self.assertEqual(self.call("/rule-create", request)["status"], "expired")
        self.assertFalse(self.sim.posts)
        self.assertEqual(self.call("/rule-create", request)["status"], "expired")
        self.assertEqual(self.call("/rule-create", dict(ticket=self.preview()["ticket"], recreate=True))["status"],
                         "rule_created")
        self.assertEqual(self.sim.posts, [uid])
        self.assertEqual(receipt.read_bytes(), old)

    def test_legacy_revision_can_gain_helper_only_on_fresh_confirmed_edit(self):
        plain = dict(self.fields)
        del plain["helpers"]
        draft = self.call("/rule-preview", plain)
        self.assertNotIn("helper_values", draft)
        self.assertNotIn("for", draft["definition"]["triggers"][0])
        self.assertEqual(self.call("/rule-create", dict(ticket=draft["ticket"]))["status"], "rule_created")
        uid = draft["rule_id"]
        self.sim.client.home["entities"][-1]["unique_id"] = uid
        snap = self.call("/snapshot")
        edit = dict(entity_id=RULE, revision=snap["rows"]["programs"][RULE]["revision"])
        self.fields.update(edit=edit, ref=snap["layout_ref"])
        self.assertNotEqual(self.call("/rule-preview", dict(self.fields, edit=dict(edit, revision="a"*64)))["status"],
                            "rule_preview")
        self.assertNotEqual(self.call("/rule-preview", dict(self.fields, edit=dict(edit, entity_id="automation.evening")))["status"],
                            "rule_preview")
        posts = []
        def save(key, rule_id, config=None):
            self.assertEqual(rule_id, uid)
            if config is not None:
                posts.append(rule_id)
                self.sim.db[uid] = self.sim.client.rules[RULE] = dict(config, id=uid)
            return self.sim.db[uid]
        with patch("ha_rules.config_request", side_effect=save):
            ticket = self.preview()["ticket"]
            with patch.dict(self.states[IDS["duration"]], state="1"):
                self.assertNotEqual(self.call("/rule-create", dict(ticket=ticket, edit=True))["status"], "rule_updated")
            ticket = self.preview()["ticket"]
            self.assertEqual(self.call("/rule-create", dict(ticket=ticket, edit=True))["status"], "rule_updated")
        self.assertEqual(posts, [uid])
        saved = self.call("/snapshot")["rows"]["programs"][RULE]
        self.assertNotEqual(saved["revision"], edit["revision"])
        self.assertEqual(saved["steps"][0]["helper"], IDS["duration"])


class ExistingDeclarations(unittest.TestCase):
    def setUp(self):
        self.trigger = {"trigger": "state", "entity_id": "binary_sensor.motion", "from": "on", "to": "off",
                        "for": {"minutes": 5}}
        self.condition = {"condition": "numeric_state", "entity_id": "sensor.level", "below": 45}
        self.action = {"action": "light.turn_on", "target": {"entity_id": "light.desk"},
                       "data": {"brightness_pct": 35}}
        self.config = dict(id="existing-1", triggers=[self.trigger], conditions=[self.condition], actions=[self.action])
        self.local = {"binary_sensor.motion", "sensor.level", "light.desk", "input_number.limit"}

    def test_existing_literals_keep_primary_identity_and_have_no_editor_authority(self):
        original = deepcopy(self.config)
        flow = ha_gateway.configured_flow(self.config, self.local)
        self.assertEqual(self.config, original)
        self.assertEqual(flow["revision"], ha_gateway.digest(original))
        self.assertEqual(flow["edges"], [[0, 1], [1, 2]])
        for step, eid, role, value in zip(flow["steps"], ("binary_sensor.motion", "sensor.level", "light.desk"),
                                          ("duration", "threshold", "brightness"), (5, 45, 35)):
            self.assertEqual((step["entity"], step["references"]), (eid, [eid]))
            self.assertEqual(step["declared"], {"role": role, "value": value})
            self.assertFalse({"minutes", "below", "helper", "brightness_pct"}.intersection(step))
        self.assertTrue(all("declared" not in s for s in
                            ha_gateway.configured_flow(self.config, self.local, managed=True)["steps"]))

    def test_direct_numeric_threshold_reference_stays_distinct_from_its_measurement(self):
        self.condition["below"] = "input_number.limit"
        flow = ha_gateway.configured_flow(self.config, self.local)
        step = flow["steps"][1]
        self.assertEqual(step["entity"], "sensor.level")
        self.assertEqual(step["references"], ["input_number.limit", "sensor.level"])
        self.assertEqual(step["declared"], {"role": "threshold", "helper": "input_number.limit"})
        self.assertNotIn("helper", step)
        self.assertTrue(flow["partial"])
        for missing in ("input_number.limit", "sensor.level"):
            restricted = ha_gateway.configured_flow(self.config, self.local-{missing})
            self.assertTrue(restricted["partial"])
            self.assertNotIn("declared", restricted["steps"][1])
            self.assertNotIn("input_number.limit", str(restricted))

    def test_exact_legacy_brightness_helper_template_remains_display_binding_only(self):
        from ha_rules import _helper_template
        helper = "input_number.legacy_dim"
        eid = self.action.get("target", {}).get("entity_id") or self.action.get("entity_id")
        template = _helper_template("brightness",helper)
        for value,local,expected in [(template,self.local|{helper},True),
                (template+" ",self.local|{helper},False),(template,self.local,False),
                ("{{ states('input_number.legacy_dim') }}",self.local|{helper},False)]:
            action=dict(action="light.turn_on",target=dict(entity_id=eid),data=dict(brightness_pct=value))
            rule=ha_gateway.configured_flow(dict(id="old",action=action),local)
            step,=rule["steps"]
            self.assertEqual(step.get("declared"),{"role":"brightness","helper":helper} if expected else None)
            self.assertTrue(rule["partial"])
            self.assertNotIn("helper",step)

    def test_alias_branch_and_legacy_syntax_do_not_move_values_to_another_step(self):
        self.trigger["platform"] = self.trigger.pop("trigger")
        self.action["service"] = self.action.pop("action")
        flow = ha_gateway.configured_flow(dict(id="legacy", trigger=self.trigger, action=[
            {"if": [self.condition], "then": [dict(self.action, alias="hidden")],
             "else": [{"delay": {"minutes": 5}}, {"service": "timer.start", "target": {"entity_id": "timer.desk"},
                                                  "data": {"duration": "00:05:00"}}]}]), self.local | {"timer.desk"})
        self.assertTrue(flow["partial"])
        trigger, branch, condition, light, delay, timer = flow["steps"]
        self.assertEqual([s["declared"]["value"] for s in (trigger, condition, light)], [5, 45, 35])
        self.assertEqual(light["branch"], ["Dann"])
        self.assertEqual(timer["references"], ["timer.desk"])
        self.assertTrue(all("declared" not in s for s in (branch, delay, timer)))
        self.assertNotIn("hidden", str(flow))

    def test_templates_attributes_multi_targets_and_ambiguous_values_stay_partial(self):
        cases = [
            (0, {"for": {"minutes": v}}) for v in (False, 1.5, 1441, "{{ 5 }}", "5")
        ] + [(1, {"below": v}) for v in (False, 0, "input_number.other", "input_number.limit ", "{{ 45 }}", 200001)
        ] + [(2, {"data": {"brightness_pct": v}}) for v in (True, 0, 101, 12.5, "35", "{{ 35 }}")
        ] + [(0, {"for": {"minutes": 1, "seconds": 1}}), (1, {"attribute": "brightness"}),
             (1, {"value_template": "{{ 45 }}"}), (1, {"above": 5}),
             (2, {"target": {"entity_id": ["light.desk", "light.other"]}}),
             (2, {"data": {"brightness_pct": 35, "brightness": 1}})]
        for index, extra in cases:
            with self.subTest(extra=extra):
                cfg = deepcopy(self.config)
                cfg[("triggers", "conditions", "actions")[index]][0].update(extra)
                flow = ha_gateway.configured_flow(cfg, self.local)
                self.assertTrue(flow["partial"])
                self.assertNotIn("declared", flow["steps"][index])
                self.assertNotIn("{{", str(flow))
        for extra in ({"use_blueprint": {}}, {"id": None}, {"id": "pilotsuite_v1_"+"a"*40}):
            flow = ha_gateway.configured_flow(dict(self.config, **extra), self.local)
            self.assertTrue(all("declared" not in step for step in flow["steps"]))

    def test_multiple_local_targets_remain_unresolved_and_explicit_zero_is_not_inferred(self):
        self.action["target"]["entity_id"] = ["light.desk", "light.second"]
        self.trigger["for"]["minutes"] = 0
        flow = ha_gateway.configured_flow(self.config, self.local | {"light.second"})
        self.assertTrue(flow["partial"])
        self.assertIsNone(flow["steps"][-1]["entity"])
        self.assertNotIn("declared", flow["steps"][-1])
        self.assertEqual(flow["steps"][0]["declared"], {"role": "duration", "value": 0})
        del self.trigger["for"]
        self.assertNotIn("declared", ha_gateway.configured_flow(self.config, self.local)["steps"][0])

    def test_direct_and_service_data_entity_id_preserve_one_light_only(self):
        for command in ({"service": "light.turn_on", "entity_id": "light.desk", "data": {"brightness_pct": 1}},
                        {"service": "light.turn_on", "data": {"brightness_pct": 100, "entity_id": "light.desk"}}):
            with self.subTest(command=command):
                step, = ha_gateway.configured_flow(dict(id="legacy", action=command), self.local)["steps"]
                self.assertEqual(step["entity"], "light.desk")
                self.assertEqual(step["declared"], {"role": "brightness", "value": command["data"]["brightness_pct"]})

    def test_literal_soundcloud_category_only_for_an_admitted_player(self):
        def step(data, action="media_player.play_media", local=True):
            target = "media_player.speaker"
            command = dict(action=action, target={"entity_id":target}, data=data)
            out, = ha_gateway.configured_flow(dict(id="legacy", action=command), {target} if local else set())["steps"]
            return out
        item = {"media_content_id":"https://soundcloud.com/fixture/example"}
        self.assertEqual(step(item)["media_source"], "SoundCloud")
        self.assertNotIn("fixture", repr(step(item)))
        self.assertEqual(step({"source":"SoundCloud"}, "media_player.select_source")["media_source"], "SoundCloud")
        self.assertNotIn("media_source", step(item,local=False))
        for value in ("https://soundcloud.com.invalid/a", "https://soundcloud.com/{{ source }}", "SoundCloud"):
            self.assertNotIn("media_source",step({"media_content_id":value}))

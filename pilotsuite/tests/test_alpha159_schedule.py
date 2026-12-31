"""Synthetic schedule and parallel script declarations. No HA connection or script run."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import ha_gateway
import ha_rules
from tests import test_alpha158_rule_bindings as helpers


MUSIC = "script.local_music"
NIGHT = {"after": "22:30", "before": "06:05"}


class Schedule(unittest.TestCase):
    def setUp(self):
        bound = helpers.BoundRule()
        bound.setUp()
        self.addCleanup(bound.doCleanups)
        self.sim, self.call = bound.sim, bound.call
        home = self.sim.client.home
        self.row = dict(id="d"*32, entity_id=MUSIC, labels=["z00"], platform="script",
                        unique_id="local_music", hidden_by=None, disabled_by=None)
        self.state = dict(entity_id=MUSIC, state="off", attributes={})
        home["entities"].append(self.row)
        home["states"].append(self.state)
        self.local = {s["entity_id"] for s in home["states"]}
        self.sim.client.services["script"]["turn_on"] = {}
        self.fields = dict(bound.fields, ref=self.call("/snapshot")["layout_ref"])
        self.script = {"alias":"not public", "sequence":[{"delay":1}]}
        self.reads = []
        original = ha_gateway.Link.ask

        def ask(link, kind, **kw):
            if kind == "script/config":
                self.assertEqual(kw, {"entity_id": MUSIC})
                self.reads.append(MUSIC)
                return {"config": self.script}
            return original(link, kind, **kw)
        spy = patch.object(ha_gateway.Link, "ask", ask)
        spy.start()
        self.addCleanup(spy.stop)

    def preview(self, **options):
        draft = self.call("/rule-preview", dict(self.fields, **options))
        self.assertEqual(draft["status"], "rule_preview", draft)
        self.assertNotIn("not public", str(draft))
        return draft

    def test_day_and_overnight_are_one_native_condition_without_an_extra_trigger(self):
        plain = self.preview()
        for window in (NIGHT, {"after":"00:00", "before":"23:59"}):
            draft = self.preview(time_window=window)
            self.assertEqual(draft["rule_id"], plain["rule_id"])
            expected = deepcopy(plain["definition"])
            expected["conditions"].append({"condition":"time", "after":window["after"]+":00",
                                           "before":window["before"]+":00"})
            self.assertEqual(draft["definition"], expected)
            cfg = dict(expected, id=draft["rule_id"])
            self.assertEqual(ha_rules.rule_options(cfg, self.local), {"time_window":window})
            self.assertEqual(ha_rules.helper_links(cfg, self.local), helpers.IDS)
        self.assertEqual(self.reads, [])
        self.assertFalse(self.sim.posts)

    def test_original_plain_rule_and_time_without_lux_reopen(self):
        self.fields = dict(self.sim.spec, ref=self.fields["ref"])
        draft = self.preview()
        cfg = dict(draft["definition"], id=draft["rule_id"])
        self.assertEqual(cfg["conditions"], [])
        self.assertEqual(cfg["actions"], [{"action":"scene.turn_on", "target":{"entity_id":"scene.evening"}}])
        self.assertEqual(ha_rules.rule_options(cfg, self.local), {})
        window = self.preview(time_window=NIGHT)
        cfg = dict(window["definition"], id=window["rule_id"])
        self.assertEqual(cfg["conditions"], [{"condition":"time", "after":"22:30:00", "before":"06:05:00"}])
        self.assertEqual(ha_rules.rule_options(cfg, self.local), {"time_window":NIGHT})
        self.assertEqual(ha_rules.helper_links(cfg, self.local), {})
        self.assertFalse(self.reads)

    def test_script_is_the_explicit_second_parallel_branch_and_only_a_definition_is_saved(self):
        old = deepcopy(self.sim.client.rules)
        light = self.preview()["definition"]["actions"]
        draft = self.preview(music_script=MUSIC, time_window=NIGHT)
        self.assertEqual(draft["definition"]["actions"], [{"parallel":[
            {"sequence":light}, {"sequence":[{"action":"script.turn_on","target":{"entity_id":MUSIC}}]}]}])
        self.assertFalse(self.sim.posts)
        request = {"ticket": draft["ticket"]}
        self.assertEqual(self.call("/rule-create", request)["status"], "rule_created")
        self.assertEqual(self.call("/rule-create", request)["status"], "expired")
        self.assertEqual(self.sim.posts, [draft["rule_id"]])
        saved = self.sim.db[draft["rule_id"]]
        self.assertEqual(saved, dict(draft["definition"], id=draft["rule_id"]))
        self.assertTrue(self.sim.access.app.rules.managed(saved))
        self.assertEqual(ha_rules.rule_options(saved, self.local), dict(time_window=NIGHT, music_script=MUSIC))
        self.assertEqual(ha_rules.helper_links(saved, self.local), helpers.IDS)
        self.assertTrue(all(self.sim.client.rules[k] == v for k,v in old.items()))
        self.assertEqual(self.reads, [MUSIC, MUSIC])
        self.assertFalse(self.sim.client.writes)

    def test_no_free_content_invalid_times_or_implicit_script(self):
        for bad in (None, {}, [], "22:30", {"after":"22:30"}, dict(NIGHT, days=["mo"]),
                    *(dict(NIGHT, after=x) for x in ("6:05", "6:00", "24:00", "06:60", "00:00:00",
                                                    "06:05", "06:05 ", True, 0, "{{ now() }}"))):
            with self.subTest(window=bad):
                self.assertEqual(self.call("/rule-preview", dict(self.fields, time_window=bad))["status"], "invalid_request")
        for bad in (None, [], {}, "scene.evening", "script.x y", "{{ music }}", "https://example.invalid"):
            with self.subTest(script=bad):
                self.assertEqual(self.call("/rule-preview", dict(self.fields, music_script=bad))["status"], "invalid_request")
        for overrides in (dict(when="left"), dict(action="light.turn_off"), dict(url="example"),
                          dict(action="scene.turn_on", target="scene.evening"), dict(variables={"x":1})):
            self.assertEqual(self.call("/rule-preview", dict(self.fields, music_script=MUSIC, **overrides))["status"],
                             "invalid_request")
        self.assertEqual(self.reads, [])
        self.assertFalse(self.sim.posts)

    def test_foreign_replaced_ambiguous_or_unavailable_scripts_do_not_offer_a_rule(self):
        for record, changes in ((self.row, {"labels":["z01"]}), (self.row, {"id":"e"*32}),
                                (self.row, {"platform":"other"}), (self.row, {"hidden_by":"user"}),
                                (self.row, {"unique_id":None}), (self.state, {"state":"unavailable"}),
                                (self.state["attributes"], {"restored":True})):
            with self.subTest(changes=changes), patch.dict(record, changes):
                self.assertNotEqual(self.call("/rule-preview", dict(self.fields, music_script=MUSIC))["status"], "rule_preview")
        self.sim.client.home["entities"].append(dict(self.row, entity_id="script.other", id="e"*32, labels=[]))
        self.assertNotEqual(self.call("/rule-preview", dict(self.fields, music_script=MUSIC))["status"], "rule_preview")
        self.sim.client.home["entities"].pop()
        self.sim.client.services["script"].pop("turn_on")
        self.assertEqual(self.call("/rule-preview", dict(self.fields, music_script=MUSIC))["status"], "unlisted")
        self.assertEqual(self.reads, [])
        self.assertFalse(self.sim.posts)

    def test_revalidate_script_revision_and_identity_even_if_same_entity_id(self):
        for record, changes in ((self.script, {"sequence":[{"delay":2}]}), (self.row, {"unique_id":"changed"}),
                                (self.row, {"labels":["z01"]}), (self.row, {"id":"e"*32})):
            request = {"ticket":self.preview(music_script=MUSIC)["ticket"]}
            with self.subTest(changes=changes), patch.dict(record, changes):
                self.assertNotEqual(self.call("/rule-create", request)["status"], "rule_created")
            self.assertEqual(self.call("/rule-create", request)["status"], "expired")
        self.script = None
        self.assertNotEqual(self.call("/rule-preview", dict(self.fields, music_script=MUSIC))["status"], "rule_preview")
        self.assertFalse(self.sim.posts)
        self.assertFalse(self.sim.client.writes)

    def test_no_readback_on_foreign_unbound_or_modified_structure(self):
        draft = self.preview(music_script=MUSIC, time_window=NIGHT)
        cfg = dict(draft["definition"], id=draft["rule_id"])
        swapped, extra, seconds = (deepcopy(cfg) for _ in range(3))
        swapped["actions"][0]["parallel"].reverse()
        extra["actions"][0]["parallel"][1]["sequence"][0]["data"] = {"x":1}
        seconds["conditions"][-1]["after"] = "22:30:10"
        for copy, ids in ((cfg,self.local-{MUSIC}), (dict(cfg,id="legacy"),self.local),
                          (swapped,self.local), (extra,self.local), (seconds,self.local)):
            self.assertIsNone(ha_rules.rule_options(copy, ids))
            self.assertEqual(ha_rules.helper_links(copy, ids), {})

    def test_revise_exact_owned_parallel_rule_and_preserve_legacy(self):
        legacy = deepcopy(self.sim.client.rules["automation.evening"])
        draft = self.preview(music_script=MUSIC)
        uid = draft["rule_id"]
        self.assertEqual(self.call("/rule-create", dict(ticket=draft["ticket"]))["status"], "rule_created")
        self.sim.client.home["entities"][-1]["unique_id"] = uid
        snap = self.call("/snapshot")
        edit = dict(entity_id=helpers.RULE, revision=snap["rows"]["programs"][helpers.RULE]["revision"])
        self.fields.update(edit=edit, ref=snap["layout_ref"], music_script=MUSIC, time_window=NIGHT)
        for wrong in (dict(edit, revision="b"*64), dict(edit, entity_id="automation.evening")):
            self.assertNotEqual(self.call("/rule-preview", dict(self.fields, edit=wrong))["status"], "rule_preview")
        posts = []

        def save(key, rule_id, config=None):
            self.assertEqual(rule_id, uid)
            if config is not None:
                posts.append(rule_id)
                self.sim.db[uid] = self.sim.client.rules[helpers.RULE] = dict(config, id=uid)
            return self.sim.db[uid]
        with patch("ha_rules.config_request", side_effect=save):
            ticket = self.preview()["ticket"]
            self.assertEqual(self.call("/rule-create", dict(ticket=ticket, edit=True))["status"], "rule_updated")
        self.assertEqual(posts, [uid])
        self.assertEqual(self.sim.client.rules["automation.evening"], legacy)
        self.assertEqual(ha_rules.rule_options(self.sim.db[uid], self.local), dict(time_window=NIGHT, music_script=MUSIC))
        self.assertFalse(self.sim.client.writes)


GROUP, OTHER, A, B, C = ("binary_sensor."+x for x in ("entry_any", "entry_all", "first", "second", "third"))


class PresenceSource(unittest.TestCase):
    def setUp(self):
        self.case = Schedule()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.sim, self.call = self.case.sim, self.case.call
        self.app = self.sim.access.app
        home = self.sim.client.home
        for i, eid in enumerate((GROUP, OTHER, A, B, C), 710):
            grouped = eid in (GROUP, OTHER)
            home["entities"].append(dict(id=f"{i:032x}", entity_id=eid, labels=["z00"],
                                         platform="group" if grouped else "fixture", unique_id=f"u{i}",
                                         hidden_by=None, disabled_by=None))
            attrs = {"entity_id":[A, B]} if grouped else {"device_class":"motion"}
            home["states"].append(dict(entity_id=eid, state="on", attributes=attrs))
        self.rows = {r["entity_id"]: r for r in home["entities"]}
        self.states = {s["entity_id"]: s for s in home["states"]}
        self.fields = self.case.fields
        self.fields["ref"] = self.call("/snapshot")["layout_ref"]

    def enable(self):
        self.app.rules = ha_rules.Rules(self.app.rules.directory, group_summaries=ha_gateway.group_summaries)

    def test_explicit_group_needs_existing_resolver_anchor_remains_default(self):
        self.app.rules = ha_rules.Rules(self.app.rules.directory)
        self.assertEqual(self.case.preview()["definition"]["triggers"][0]["entity_id"], "binary_sensor.p0")
        self.assertEqual(self.call("/rule-preview", dict(self.fields, presence_source=GROUP))["status"],
                         "selection_expired")

    def test_only_the_trigger_changes_and_no_private_roster_is_projected(self):
        self.enable()
        for when in ("entered", "left"):
            options = {"when":when, "time_window":NIGHT}
            if when == "entered":
                options["music_script"] = MUSIC
            anchor = self.case.preview(**options)
            group = self.case.preview(presence_source=GROUP, **options)
            self.assertEqual(anchor["rule_id"], group["rule_id"])
            anchor["definition"]["triggers"][0]["entity_id"] = GROUP
            self.assertEqual(anchor["definition"], group["definition"])
            for source in (A, B, C):
                self.assertNotIn(source, str(group))
            cfg = dict(group["definition"], id=group["rule_id"])
            self.assertEqual(ha_rules.helper_links(cfg, set(self.states)), helpers.IDS)
        self.assertFalse(self.sim.posts)

    def test_reject_unknown_foreign_incomplete_or_unqualified_group(self):
        self.enable()
        for source in (None, {}, "", "binary_sensor.p0", "sensor.lux", "binary_sensor.unknown", A):
            with self.subTest(source=source):
                self.assertNotEqual(self.call("/rule-preview", dict(self.fields, presence_source=source))["status"],
                                    "rule_preview")
        for record, change in (
                (self.rows[GROUP], dict(labels=["z01"])), (self.rows[A], dict(labels=["z01"])),
                (self.states[GROUP], dict(state="unavailable")), (self.states[B], dict(state="unknown")),
                (self.states[GROUP]["attributes"], dict(restored=True)),
                (self.states[A]["attributes"], dict(assumed_state=True)),
                (self.states[A]["attributes"], dict(device_class="door")),
                (self.states[GROUP]["attributes"], dict(entity_id=[A, OTHER])),
                (self.states[GROUP]["attributes"], dict(entity_id=[A, A])),
                (self.rows[C], dict(unique_id=self.rows[B]["unique_id"]))):
            with self.subTest(change=change), patch.dict(record, change):
                self.assertEqual(self.call("/rule-preview", dict(self.fields, presence_source=GROUP))["status"],
                                 "selection_expired")
        self.assertFalse(self.sim.posts)

    def test_new_source_outside_reviewed_layout_is_rejected(self):
        self.enable()
        with patch.dict(self.rows[C], labels=["z01"]):
            self.fields["ref"] = self.call("/snapshot")["layout_ref"]
        self.states[GROUP]["attributes"]["entity_id"] = [A, C]
        self.assertEqual(self.call("/rule-preview", dict(self.fields, presence_source=GROUP))["status"],
                         "selection_expired")

    def test_confirmation_rechecks_group_roles_members_and_registry_identity(self):
        self.enable()
        for record, change in (
                (self.states[GROUP]["attributes"], dict(entity_id=[A, C])),
                (self.states[B]["attributes"], dict(device_class="occupancy")),
                (self.rows[A], dict(unique_id="replacement")), (self.rows[GROUP], dict(unique_id="changed")),
                (self.states[GROUP], dict(state="unknown")), (self.states[A], dict(state="unavailable"))):
            with self.subTest(change=change):
                ticket = self.case.preview(presence_source=GROUP)["ticket"]
                with patch.dict(record, change):
                    self.assertIn(self.call("/rule-create", dict(ticket=ticket))["status"],
                                  ("expired", "selection_expired"))
                self.assertEqual(self.call("/rule-create", dict(ticket=ticket))["status"], "expired")
        self.assertEqual(self.sim.posts, [])
        self.assertFalse(self.sim.client.writes)

    def test_existing_trigger_cannot_be_substituted(self):
        self.enable()
        draft = self.case.preview(presence_source=GROUP)
        self.states[GROUP]["attributes"]["entity_id"].reverse()
        self.assertEqual(self.call("/rule-create", dict(ticket=draft["ticket"]))["status"], "rule_created")
        self.sim.client.home["entities"][-1]["unique_id"] = draft["rule_id"]
        snap = self.call("/snapshot")
        flow = snap["rows"]["programs"][helpers.RULE]
        self.assertEqual(flow["steps"][0]["entity"], GROUP)
        self.fields.update(edit=dict(entity_id=helpers.RULE, revision=flow["revision"]),
                           ref=snap["layout_ref"], time_window=NIGHT)
        for replacement in ({}, {"presence_source":OTHER}):
            self.assertEqual(self.call("/rule-preview", dict(self.fields, **replacement))["status"],
                             "selection_expired")
        self.assertEqual(self.case.preview(presence_source=GROUP)["editing"], helpers.RULE)
        self.assertEqual(self.sim.posts, [draft["rule_id"]])

    def test_anchor_rule_also_cannot_be_rebound(self):
        self.enable()
        draft = self.case.preview()
        self.assertEqual(self.call("/rule-create", dict(ticket=draft["ticket"]))["status"], "rule_created")
        self.sim.client.home["entities"][-1]["unique_id"] = draft["rule_id"]
        snap = self.call("/snapshot")
        self.fields.update(edit=dict(entity_id=helpers.RULE, revision=snap["rows"]["programs"][helpers.RULE]["revision"]),
                           ref=snap["layout_ref"], time_window=NIGHT)
        self.assertEqual(self.call("/rule-preview", dict(self.fields, presence_source=GROUP))["status"],
                         "selection_expired")
        self.assertEqual(self.case.preview()["editing"], helpers.RULE)
        self.assertEqual(self.sim.posts, [draft["rule_id"]])

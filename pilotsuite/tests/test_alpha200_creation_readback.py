"""E03/E11/E12/E15: synthetic preview and single-write reconciliation."""
from contextlib import ExitStack
import json
import unittest
from unittest.mock import patch

from tests import test_alpha158_rule_bindings as fixtures, test_alpha159_schedule as schedule


class CreationReadback(unittest.TestCase):
    def test_primary_script_rechecks_exact_target_without_disclosing_sequence(self):
        sim = schedule.Schedule()
        sim.setUp()
        self.addCleanup(sim.doCleanups)
        options = dict(action="script.turn_on", target=schedule.MUSIC, lux=None, below=None,
                       minutes=0, helpers={"duration": fixtures.IDS["duration"]})
        for row, replacement in ((sim.script, {"sequence": [{"delay": 2}]}),
                                 (sim.script, {"sequence": None}),
                                 (sim.row, {"unique_id": "replacement"}),
                                 (sim.row, {"id": "b"*32}),
                                 (sim.row, {"config_entry_id": "other"}),
                                 (sim.state, {"state": "unavailable"})):
            with self.subTest(change=replacement):
                req = {"ticket": sim.preview(**options)["ticket"]}
                with patch.dict(row, replacement):
                    self.assertNotEqual(sim.call("/rule-create", req)["status"], "rule_created")
                self.assertEqual(sim.call("/rule-create", req)["status"], "expired")
                self.assertFalse(sim.sim.posts)
        draft = sim.preview(**options)
        self.assertNotIn("sequence", str(draft))
        req = {"ticket": draft["ticket"]}
        self.assertEqual(sim.call("/rule-create", req)["status"], "rule_created")
        self.assertEqual(sim.call("/rule-create", req)["status"], "expired")
        self.assertEqual(sim.sim.posts, [draft["rule_id"]])
        self.assertFalse(sim.sim.client.writes)

    def verify_change(self, when, change, cleanups):
        bound = fixtures.BoundRule()
        cleanups.callback(bound.doCleanups)
        bound.setUp()
        sim = bound.sim
        draft = bound.preview()
        uid = draft["rule_id"]
        original = sim.client.send
        mutated = False

        def send(raw):
            nonlocal mutated
            labelling = json.loads(raw)["type"] == "config/entity_registry/update"
            if sim.posts and not mutated and (when == "before" or labelling):
                mutated = True
                registry = sim.client.home["entities"]
                entry = registry[-1]
                state = sim.client.home["states"][-1]
                altered = dict(sim.db[uid], actions=[{"action": "light.turn_off",
                                                      "target": {"entity_id": "light.wall"}}])
                if change == "config":
                    sim.db[uid] = altered
                elif change == "loaded":
                    sim.client.rules[fixtures.RULE] = altered
                elif change == "uid":
                    entry["unique_id"] = "another"
                elif change == "duplicate":
                    registry.append(dict(entry, id="a"*32, entity_id="automation.duplicate"))
                elif change == "registry":
                    entry["id"] = "7"*32
                elif change == "disabled":
                    entry["disabled_by"] = "user"
                elif change == "hidden":
                    entry["hidden_by"] = "user"
                elif change == "offline":
                    state["state"] = "unavailable"
                elif change == "restored":
                    state["attributes"]["restored"] = True
                elif change == "lost":
                    original(raw)
                    sim.client.pending = None
                    return
            return original(raw)

        sim.client.send = send
        req = {"ticket": draft["ticket"]}
        result = bound.call("/rule-create", req)
        self.assertTrue(mutated)
        self.assertEqual(result["status"], "rule_saved_unverified")
        self.assertEqual(bound.call("/rule-create", req)["status"], "expired")
        self.assertEqual(sim.posts, [uid])
        self.assertEqual(len(sim.labels), int(when == "during"))
        self.assertFalse(sim.client.writes)
        self.assertFalse(sim.access.app.rules.managed(dict(draft["definition"], id=uid)))

    def test_no_label_for_changed_definition_identity_or_unavailable_row(self):
        for change in ("config", "loaded", "uid", "duplicate", "disabled", "hidden", "offline", "restored"):
            with self.subTest(change=change), ExitStack() as cleanups:
                self.verify_change("before", change, cleanups)

    def test_no_receipt_for_changed_identity_definition_or_lost_reply(self):
        for change in ("config", "loaded", "uid", "registry", "duplicate", "disabled", "hidden",
                       "offline", "restored", "lost"):
            with self.subTest(change=change), ExitStack() as cleanups:
                self.verify_change("during", change, cleanups)

    def test_edit_lost_live_binding_after_write_does_not_replace_receipt(self):
        from tests.new_domain import test_rule_revision

        for case in ("different_uid", "offline", "restored", "no_visibility", "owner_changed"):
            with self.subTest(case=case), ExitStack() as cleanups:
                edit = test_rule_revision.Edit()
                cleanups.callback(edit.doCleanups)
                edit.setUp()
                request = edit.plan()
                from ha_rules import config_request as store

                def during_write(key, uid, config=None):
                    result = store(key, uid, config)
                    if config is not None:
                        state = edit.client.home["states"][-1]
                        if case == "different_uid":
                            state["attributes"]["id"] = "other"
                        elif case == "offline":
                            state["state"] = "unavailable"
                        elif case == "restored":
                            state["attributes"]["restored"] = True
                        elif case == "no_visibility":
                            edit.client.home["entities"][-1].pop("hidden_by")
                        elif case == "owner_changed":
                            edit.client.home["entities"][-1]["unique_id"] = "new_owner"
                    return result

                with patch("ha_rules.config_request", side_effect=during_write):
                    reply = edit.call("/rule-create", request)
                self.assertEqual(edit.call("/rule-create", request)["status"], "expired")
                self.assertEqual(edit.edits, [edit.uid])
                self.assertEqual(reply["status"], "rule_uncertain")
                self.assertFalse(edit.sim.access.app.rules.managed(edit.sim.db[edit.uid]))

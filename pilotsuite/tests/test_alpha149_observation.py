"""An acknowledgement is not evidence about another or replaced HA target."""
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import ha_gateway as gateway
from tests.new_domain import test_app_access as stock


class ActionObservation(unittest.TestCase):
    request = stock.AppAccess.request

    def setUp(self):
        self.client = stock.Client()
        self.enterContext(patch.object(gateway, "connect", return_value=self.client))
        self.app = gateway.InstalledApp({}, Path("synthetic"), "synthetic")
        self.action = dict(action="light.turn_on", target={"entity_id": "light.north"}, data={})
        self.prepare()

    def prepare(self):
        self.client.__init__()
        self.client.services["light"] = {"turn_on": {}}
        self.entry = dict(entity_id="light.north", id="b"*32, platform="light", unique_id="omit-me")
        self.state = dict(entity_id="light.north", state="off", attributes={"friendly_name": "North"})
        self.client.home["entities"].append(self.entry)
        self.client.home["states"].append(self.state)

    def perform(self, change=None, action=None):
        spec = action or self.action
        preview = self.request("/preview", spec)
        self.assertEqual(preview["status"], "preview")
        self.assertFalse(self.client.writes)
        original = self.client.send

        def send(raw):
            original(raw)
            if json.loads(raw)["type"] == "call_service":
                self.state.update(state="on", last_updated="2026-03-10T09:05:00Z")
                if change:
                    change()

        body = dict(ticket=preview["ticket"], action=spec)
        with patch.object(self.client, "send", send):
            reply = self.request("/execute", body)
            self.assertEqual(reply["status"], "completed")
            self.assertEqual(self.request("/execute", body)["status"], "expired")
        self.assertEqual(len(self.client.writes), 1)
        return reply

    def test_exact_single_observation_has_catalog_member_and_post_call_state(self):
        row = self.request("/catalog", {})["entities"]["light.north"]
        self.assertEqual(row["state"], "off")
        self.assertEqual(self.perform()["observed"], dict(
            entity_id="light.north", member=row["member"], state="on", name="North",
            updated="2026-03-10T09:05:00Z", unit=None))
        calls = [msg["type"] for msg in self.client.commands]
        after = calls[calls.index("call_service")+1:]
        self.assertEqual(after.count("get_states"), 1)
        self.assertEqual(after.count("config/entity_registry/list"), 1)
        self.assertLess(after.index("get_states"), after.index("config/entity_registry/list"))

    def test_missing_replaced_or_ambiguous_identity_after_call_yields_no_observation(self):
        rows = lambda: self.client.home["entities"]
        states = lambda: self.client.home["states"]
        for reason, change in (
                ("missing", lambda: rows().pop()),
                ("replaced", lambda: self.entry.update(id="c"*32)),
                ("changed", lambda: self.entry.update(unique_id="another")),
                ("two entries", lambda: rows().append(dict(self.entry))),
                ("shared registry id", lambda: rows().append(dict(self.entry, entity_id="light.other"))),
                ("state lost", lambda: states().pop()),
                ("ambiguous state", lambda: states().append(dict(self.state)))):
            with self.subTest(reason=reason):
                self.prepare()
                self.assertNotIn("observed", self.perform(change))

    def test_unavailable_unknown_restored_or_assumed_is_not_a_confirmed_value(self):
        for state, attrs in (("unknown", {}), ("unavailable", {}), ("on", {"restored": True}),
                             ("on", {"assumed_state": True}), ("on", {"restored": 0})):
            with self.subTest(state=state, attrs=attrs):
                self.prepare()
                self.assertNotIn("observed", self.perform(lambda: self.state.update(state=state, attributes=attrs)))

    def test_multiple_selectors_and_state_only_targets_are_never_reported_as_one_member(self):
        for target in ({"entity_id": "light.north", "area_id": "test"},
                       {"entity_id": ["light.north", "scene.evening"]}, {"entity_id": "all"}):
            with self.subTest(target=target):
                self.prepare()
                self.assertNotIn("observed", self.perform(action=dict(self.action, target=target)))
        self.prepare()
        self.client.home["entities"].pop()
        self.assertNotIn("observed", self.perform())

    def test_duplicate_registry_identity_before_confirmation_blocks_the_command(self):
        ticket = self.request("/preview", self.action)["ticket"]
        self.client.home["entities"].append(dict(self.entry, entity_id="light.other"))
        reply = self.request("/execute", dict(ticket=ticket, action=self.action))
        self.assertNotEqual(reply["status"], "completed")
        self.assertFalse(self.client.writes)

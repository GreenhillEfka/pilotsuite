"""Synthetic, read-only light scene drafts. No real HA instance, file or service."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import ha_user_data as ha
import ha_zone_helpers as helpers
from member_view import candidates
from tests.test_alpha158_zone_helpers import MARKER, SCOPE, TAG, USER, ZONE, Synthetic, entity


class ScenePreviewTests(unittest.TestCase):
    def setUp(self):
        self.api = helpers.ZoneHelpers()
        self.link = Synthetic()
        self.raw = self.link.rows
        self.raw["entities"][1:] = []
        self.raw["states"][1:] = []
        self.add_light("light.a", "on", brightness=1, color_mode="hs",
                       hs_color=[20, 50], effect="fixture", friendly_name="Lampe")
        self.add_light("light.b", "off", brightness=192, friendly_name="Lampe")
        self.admit()
        self.data = dict(ref="live", zone_id=ZONE, label_id=TAG, kind="scene",
                         sources=["light.b", "light.a"], method=None, value=None)
        self.enterContext(patch.object(helpers, "monotonic", return_value=30))
        self.http = self.enterContext(patch.object(helpers, "HTTPConnection"))
        self.calls = []
        ask = self.link.ask

        def read(cmd, **args):
            self.assertIn(cmd, dict(ha.READS).values())
            self.calls.append(cmd)
            return ask(cmd, **args)
        self.link.ask = read

    def add_light(self, eid, state, **attrs):
        i = len(self.raw["entities"])
        row = entity(eid, "1", "fixture", eid, "inner" if i % 2 else "outer", [TAG])
        row["id"] = f"{i:032x}"
        self.raw["entities"].append(row)
        self.raw["states"].append(dict(entity_id=eid, state=state, attributes=attrs))

    def admit(self):
        self.link.layout.members = candidates(ha.narrow(self.raw, MARKER), MARKER)

    def tearDown(self):
        self.http.assert_not_called()
        self.assertEqual(self.api.pending, {})
        self.assertEqual(self.link.posts + self.link.writes + self.link.storage, [])

    def preview(self, **overrides):
        return self.api.handle(self.link.app, USER, SCOPE, self.link,
                               "/helper-preview", dict(self.data, **overrides))

    def test_exact_native_draft_only_no_color_or_stale_brightness_on_off(self):
        original = deepcopy(self.raw)
        d = self.preview()
        self.assertEqual(self.calls, list(dict(ha.READS).values()))
        self.assertIn("Eingang", d["name"])
        self.assertEqual(d, dict(status="scene_editor_required", zone_id=ZONE, label_id=TAG,
                                 name=d["name"], domain="scene", kind="scene",
                                 sources=["light.a", "light.b"], method=None, value=None, unit=None,
                                 entities={"light.a": {"state": "on", "brightness": 1},
                                           "light.b": {"state": "off"}}))
        self.assertEqual(self.preview(sources=d["sources"]), d)
        self.assertEqual(self.raw, original)
        self.raw["states"][1]["attributes"]["brightness"] = 255
        fresh = self.preview()
        self.assertEqual(fresh["entities"]["light.a"], {"state": "on", "brightness": 255})
        self.assertNotEqual(d["name"], fresh["name"])

    def test_one_plain_onoff_light_and_upper_limit(self):
        self.raw["states"][1]["attributes"] = dict(supported_color_modes=["onoff"])
        d = self.preview(sources=["light.a"])
        self.assertEqual(d["entities"], {"light.a": {"state": "on"}})
        for i in range(31):
            self.add_light(f"light.extra_{i}", "off")
        self.admit()
        ids = [row["entity_id"] for row in self.raw["entities"][1:]]
        self.assertEqual(set(self.preview(sources=ids[:32])["entities"]), set(ids[:32]))
        with self.assertRaisesRegex(ha.Problem, "invalid_request"):
            self.preview(sources=ids)

    def test_rejects_external_state_service_id_and_nonlight_selection(self):
        for changes in (dict(sources=[]), dict(sources=["light.a", "light.a"]),
                        dict(sources=["script.x"]), dict(sources=["light.a", {}]),
                        dict(value=1), dict(method="on"), dict(id="existing"),
                        dict(entities={"light.a": {"state": "off"}}), dict(service="scene.turn_on")):
            with self.subTest(changes=changes), self.assertRaisesRegex(ha.Problem, "invalid_request"):
                self.preview(**changes)
        self.assertEqual(self.calls, [])

    def test_no_partial_scene_for_unknown_invalid_or_unconfirmed_input(self):
        first = self.raw["states"][1]
        for state, attrs in [("unavailable", {}), ("unknown", {}), ("on", {}),
                             ("on", {"supported_color_modes": ["brightness"]}),
                             ("on", {"supported_color_modes": ["onoff"], "brightness": 128}),
                             ("off", {"restored": True}), ("off", {"assumed_state": None}),
                             ("off", {"entity_id": ["light.b"]})] + [
                                 ("on", {"brightness": b}) for b in (True, 1.5, 0, 256, "1", None)]:
            first.update(state=state, attributes=attrs)
            with self.subTest(state=state, attrs=attrs), self.assertRaises(ha.Problem):
                self.preview()

    def test_membership_and_registry_identity_still_required(self):
        first = self.raw["entities"][1]
        for changes in (dict(labels=[]), dict(id="e"*32), dict(platform="group"),
                        dict(hidden_by="user"), dict(unique_id="light.b")):
            with patch.dict(first, changes), self.subTest(changes=changes), self.assertRaises(ha.Problem):
                self.preview()
        for changes in (dict(ref="old"), dict(zone_id="other"), dict(label_id="other")):
            with self.subTest(changes=changes), self.assertRaisesRegex(ha.Problem, "selection_expired"):
                self.preview(**changes)

    def test_rechecks_owner_and_layout_after_snapshot(self):
        with patch.object(self.link, "human", side_effect=[True, False]):
            with self.assertRaisesRegex(ha.Problem, "owner_required"):
                self.preview()
        latest = self.link.reader
        with patch.object(self.link.app, "_reader", side_effect=[
                latest(USER, SCOPE, "live"), self.link.layout, None]):
            with self.assertRaisesRegex(ha.Problem, "selection_expired"):
                self.preview()

    def test_known_scene_name_collision_not_a_new_draft(self):
        name = self.preview()["name"]
        self.raw["entities"].append(entity("scene.old", "e", "homeassistant", "old",
                                           "inner", [TAG], original_name=name.upper()))
        with self.assertRaisesRegex(ha.Problem, "helper_exists"):
            self.preview()

    def test_never_issues_or_keeps_a_create_ticket(self):
        self.api.pending[USER] = ("old", SCOPE, 150, {}, "old")
        with patch.object(helpers.secrets, "token_urlsafe", side_effect=AssertionError):
            self.preview()
        for data in (self.data, {"ticket": "old"}):
            with self.assertRaisesRegex(ha.Problem, "expired"):
                self.api.handle(self.link.app, USER, SCOPE, self.link, "/helper-create", data)

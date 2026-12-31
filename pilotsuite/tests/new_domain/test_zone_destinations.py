"""Synthetic dashboard cards only. A configured pool is not an exposure receipt."""
from copy import deepcopy
import unittest

import ha_gateway


ANCHOR = "binary_sensor.sample_a"
OTHER = "binary_sensor.sample_b"
ENTRY = "01" + "Z" * 24


def topic(name, path="sample-a"):
    return {"type": "custom:wohnatlas-card", "focus_path": "/habitus-zonen/" + path,
            "focus_topic": name}


def cards(anchor=ANCHOR, entry=ENTRY, path="sample-a"):
    return [
        {"type": "custom:habitus-loft-homekit-auswahl-card", "entry_id": entry,
         "allow_save": True, "pool": [
             {"entity_id": anchor, "label": "Anker", "ignored": True},
             {"entity_id": "light.fixture", "label": "Leuchte", "extra": "omit"}]},
        {"type": "custom:household-homekit-pairing-card", "entry_id": entry, "native": True},
        topic("homekit", path),
    ]


class ZoneDestinations(unittest.TestCase):
    def setUp(self):
        self.items = cards()
        self.offer, self.pair, self.link = self.items
        self.view = {"path": "sample-a", "cards": self.items}
        self.config = {"views": [self.view]}
        self.anchors = {ANCHOR, OTHER}

    def read(self):
        return ha_gateway.zone_destinations(self.config, ANCHOR, self.anchors)

    def test_only_matching_zone_and_minimal_output_from_actual_card_slots(self):
        self.config["views"].insert(0, {"path": "sample-b",
                                          "cards": cards(OTHER, "a" * 32, "sample-b")})
        self.view["sections"] = [{"cards": [
            {"type": "conditional", "card": {"type": "vertical-stack",
                                             "cards": self.view.pop("cards")}},
            topic("kopplung"), topic("sprache"), topic("homekit"),
        ]}]
        before = deepcopy(self.config)
        result = self.read()
        self.assertEqual(result, {"view": "sample-a",
            "topics": ["homekit", "sprache", "kopplung"], "configurable": True,
            "pool": [{"entity_id": ANCHOR, "label": "Anker"},
                     {"entity_id": "light.fixture", "label": "Leuchte"}]})
        result["pool"][1]["label"] = "changed"
        self.assertEqual(self.config, before)

    def test_read_only_and_only_exact_topics(self):
        self.offer["allow_save"] = False
        self.offer["entry_id"] = self.pair["entry_id"] = "abcdef01" * 4
        self.items.extend([topic("unrelated"), topic("sprache", "sample-b")])
        self.assertEqual(self.read()["topics"], ["homekit"])
        self.assertIs(self.read()["configurable"], False)

    def test_never_infer_anchor_from_title_or_other_zone(self):
        self.assertEqual(ha_gateway.zone_destinations(self.config, ANCHOR, {OTHER}), {})
        self.assertEqual(ha_gateway.zone_destinations(self.config, OTHER, self.anchors), {})
        self.offer["pool"].append({"entity_id": OTHER, "label": "Andere"})
        self.assertEqual(self.read(), {})

    def test_malformed_or_ambiguous_pool_is_not_partially_accepted(self):
        for row in (None, {}, {"entity_id": "sensor.fixture"}, {"entity_id": "sensor.fixture", "label": 0},
                    {"entity_id": "sensor.fixture", "label": " "},
                    *({"entity_id": eid, "label": "Same"} for eid in (
                        ANCHOR, "light.fixture", "camera.fixture", "lock.fixture",
                        "light.fixture/other", "light..bad", "", None, []))):
            with self.subTest(row=row):
                self.offer["pool"].append(row)
                self.assertEqual(self.read(), {})
                self.offer["pool"].pop()

    def test_exact_native_pair_and_opaque_entry_only(self):
        for row, key, wrong in ((self.offer, "allow_save", (1, "true", None)),
                                (self.pair, "native", (1, False, None, "true")),
                                (self.pair, "entry_id", ("f" * 32, ENTRY.lower(), None))):
            original = row.pop(key)
            self.assertEqual(self.read(), {})
            for value in wrong:
                with self.subTest(key=key, value=value):
                    row[key] = value
                    self.assertEqual(self.read(), {})
            row[key] = original
        for bad in ("not-an-id", "x" * 32, "8" * 26, "0" + "I" * 25, None, []):
            self.offer["entry_id"] = self.pair["entry_id"] = bad
            self.assertEqual(self.read(), {})

    def test_view_path_and_topic_must_be_real_and_local(self):
        for bad in ("../sample-a", "a#x", "a?b", "a/b", "", "a%2fb", " a"):
            self.view["path"] = bad
            self.link["focus_path"] = "/habitus-zonen/" + bad
            self.assertEqual(self.read(), {})
        self.view["path"] = "sample-a"
        self.items[2] = topic("homekit", "sample-b")
        self.assertEqual(self.read(), {})
        self.items[2] = topic("other")
        self.view["metadata"] = {"cards": [topic("homekit")]}
        self.assertEqual(self.read(), {})

    def test_duplicates_and_shared_bridge_have_no_unique_destination(self):
        for card in (self.offer, self.pair):
            self.items.append(deepcopy(card))
            self.assertEqual(self.read(), {})
            self.items.pop()
        for path, other in (("sample-a", []), ("sample-b", cards(ANCHOR, "d" * 32, "sample-b")),
                            ("sample-b", cards(OTHER, ENTRY, "sample-b"))):
            self.config["views"].append({"path": path, "cards": other})
            self.assertEqual(self.read(), {})
            self.config["views"].pop()
        self.items.remove(self.pair)
        self.config["views"].append({"path": "sample-b", "cards": [self.pair]})
        self.assertEqual(self.read(), {})

    def test_missing_data_is_neutral(self):
        for config in (None, {}, {"views": {}}, {"views": [None]}, {"views": [{"sections": 4}]},
                       {"views": [{"cards": [None, "bad", {"card": []}]}]}):
            self.assertEqual(ha_gateway.zone_destinations(config, ANCHOR, self.anchors), {})
        for pool in (None, {}, [None], []):
            self.offer["pool"] = pool
            self.assertEqual(self.read(), {})

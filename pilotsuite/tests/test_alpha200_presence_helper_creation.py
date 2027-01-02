"""Existing owner-confirmed helper path; synthetic source and storage replies only."""
from copy import deepcopy
import unittest
from unittest.mock import patch
import ha_zone_helpers as helpers
import ha_user_data as ha
from test_alpha158_zone_helpers import Synthetic, ZONE, TAG, SCOPE, USER, entity
PAIR = (ZONE, TAG)

class BooleanFixture(Synthetic):
    def __init__(self):
        super().__init__("presence")
        self.layout.reuse_review = {PAIR: {"complete": True, "candidates": []}}
    def ask(self, command, **args):
        if command == "input_boolean/list":
            return deepcopy(self.storage)
        if command == "input_boolean/create":
            self.publish("input_boolean", args, "input_boolean", "new_storage")
            self.rows["states"][-1]["state"] = "off"
            return dict(args, id="new_storage")
        return super().ask(command, **args)

class PresenceCreateTests(unittest.TestCase):
    def setUp(self):
        self.api = helpers.ZoneHelpers()
        self.link = BooleanFixture()
        self.fresh = {PAIR: {"complete": True, "candidates": []}}
        self.classifier = self.enterContext(patch.object(helpers, "reuse_inventory", create=True,
                                                         side_effect=lambda *a: deepcopy(self.fresh)))
        self.enterContext(patch.object(helpers, "monotonic", return_value=30))
        self.http = self.enterContext(patch.object(helpers, "HTTPConnection"))
        self.body = dict(ref="live", zone_id=ZONE, label_id=TAG, kind="presence_helper",
                         sources=list(self.link.ids), method=None, value=None)
    def ask(self, path, data):
        return self.api.handle(self.link.app, USER, SCOPE, self.link, path, data)
    def preview(self):
        result = self.ask("/helper-preview", self.body)
        self.assertEqual(result["status"], "helper_preview")
        self.assertEqual(result["domain"], "input_boolean")
        self.assertIsNone(result["unit"])
        self.assertEqual(result["label_id"], TAG)
        self.assertIn("Anwesenheit", result["name"])
        self.assertEqual(sorted(result["sources"]), sorted(self.body["sources"]))
        self.assertEqual(self.link.writes, [])
        self.http.assert_not_called()
        return result
    def create(self, p):
        return self.ask("/helper-create", dict(ticket=p["ticket"]))
    def test_explicit_preview_then_only_one_boolean_receipt_unlinked(self):
        p = self.preview()
        result = self.create(p)
        self.assertEqual(result, dict(status="helper_created", kind="presence_helper",
                          entity_id="input_boolean.fresh", member_id="registry:"+"f"*32))
        self.assertEqual(self.link.writes[0], ("input_boolean", dict(name=p["name"], initial=False)))
        self.assertEqual(self.link.writes[1][0], "label")
        self.assertEqual(self.link.rows["entities"][-1]["labels"], [TAG])
        self.assertEqual(self.link.rows["states"][-1]["state"], "off")
        with self.assertRaisesRegex(ha.Problem, "expired"):
            self.create(p)
        self.http.assert_not_called()
        self.assertEqual(len(self.link.writes), 2)
    def test_anchor_alone_usable_and_source_selection_does_not_change_zone_name(self):
        p = self.preview()
        self.body["sources"] = []
        p2 = self.preview()
        self.assertEqual(p["name"], p2["name"])
        with self.assertRaisesRegex(ha.Problem, "expired"):
            self.create(p)
        p2 = self.preview()
        self.assertEqual(self.create(p2)["status"], "helper_created")
    def test_no_proven_absence_without_complete_server_and_fresh_review(self):
        for review, reason in ((None, "selection_expired"), ({"complete": False, "candidates":[]}, "selection_expired"),
                               ({"complete":True, "candidates":[{"kind":"presence_helper"}]}, "helper_exists")):
            with self.subTest(review=review):
                self.link.layout.reuse_review = {} if review is None else {PAIR:review}
                with self.assertRaisesRegex(ha.Problem, reason):
                    self.preview()
        self.link.layout.reuse_review = {PAIR: {"complete": True, "candidates": []}}
        self.fresh[PAIR]["candidates"]=[{"kind":"presence_helper"}]
        with self.assertRaisesRegex(ha.Problem, "helper_exists"):
            self.preview()
        self.assertEqual(self.link.writes, [])
    def test_new_reuse_candidate_or_unreviewed_native_toggle_between_preview_and_commit(self):
        p=self.preview()
        self.fresh[PAIR]["candidates"]=[{"kind":"presence_helper"}]
        with self.assertRaisesRegex(ha.Problem, "helper_exists"):
            self.create(p)
        self.assertEqual(self.link.writes, [])
        self.fresh[PAIR]["candidates"]=[]
        p=self.preview()
        self.link.storage.append(dict(name="Unklar",id="orphan"))
        with self.assertRaisesRegex(ha.Problem, "selection_expired"):
            self.create(p)
        self.assertEqual(self.link.writes, [])
    def test_competing_candidate_after_possible_native_write_never_labels_or_retries(self):
        p=self.preview()
        self.link.after_create=lambda: self.fresh[PAIR]["candidates"].append(
            {"kind":"presence_helper","member_id":"registry:"+"8"*32,"entity_id":"input_boolean.other"})
        self.assertEqual(self.create(p),{"status":"helper_uncertain"})
        self.assertEqual(len(self.link.writes),1)
        self.assertEqual(self.link.rows["entities"][-1]["labels"],[])
        with self.assertRaisesRegex(ha.Problem,"expired"):
            self.create(p)
        self.assertEqual(len(self.link.writes),1)
    def test_missing_source_and_wrong_schema_never_create(self):
        for source in ("binary_sensor.anchor", "light.foreign", "binary_sensor.other"):
            self.body["sources"]=[source]
            with self.assertRaises(ha.Problem):
                self.preview()
        self.body["sources"]=list(self.link.ids)
        p=self.preview();self.link.rows["states"][1]["state"]="unavailable"
        with self.assertRaises(ha.Problem):
            self.create(p)
        self.assertEqual(self.link.writes, [])
    def test_neutral_or_unavailable_anchor_never_becomes_a_presence_helper_offer(self):
        self.link.rows["states"][0]["state"]="unknown"
        with self.assertRaisesRegex(ha.Problem, "selection_expired"):
            self.preview()
        self.assertEqual(self.link.writes, [])

if __name__ == "__main__":
    unittest.main()

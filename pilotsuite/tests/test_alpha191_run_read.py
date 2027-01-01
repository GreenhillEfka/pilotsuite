"""Exercise the installed application's explicit, read-only per-rule explanation."""
from contextlib import nullcontext
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import ha_gateway as gw
from tests.test_alpha159_helper_hints import Workshop, LIGHT, MOTION, RULE, TAG, ZONE

RUN = 'a'*32


class Link(Workshop):
    def __init__(self, tagged):
        super().__init__(tagged)
        self.reads = []
        self.change = None
        self.meta = dict(run_id=RUN, domain="automation", item_id="rule-1", state="stopped",
                         timestamp=dict(start="2026-04-10T12:00:00+00:00"),
                         script_execution="finished", last_step="action/0")
        self.detail = dict(self.meta, config=deepcopy(self.cfg), trace={
            "trigger/0": [dict(path="trigger/0", changed_variables={"private": "never reveal"})],
            "action/0": [dict(path="action/0", result=dict(params=dict(
                domain="light", service="turn_on", target=dict(entity_id=LIGHT), service_data={})))]})
        self.listing = [deepcopy(self.meta)]

    def human(self, user, **kwargs):
        if user != "1"*32 or getattr(self, "retired", False):
            raise gw.Problem("admin_required")

    def ask(self, kind, **kwargs):
        self.reads.append(kind)
        if kind == "trace/list":
            assert kwargs == dict(domain="automation", item_id="rule-1")
            return self.listing
        if kind == "trace/get":
            assert kwargs == dict(domain="automation", item_id="rule-1", run_id=RUN)
            if self.change:
                self.change()
            return self.detail
        return super().ask(kind, **kwargs)


class RunRead(unittest.TestCase):
    def mount(self, tagged=False):
        link = self.link = Link(tagged)
        location = TemporaryDirectory()
        self.addCleanup(location.cleanup)
        self.app = gw.InstalledApp({}, Path(location.name), "fixture")
        self.enterContext(patch.object(gw, "channel", lambda key: nullcontext(link)))
        self.enterContext(patch.object(gw, "blueprint_source", lambda key, uid, timeout: link.source(uid, timeout)))
        snap = self.app.snapshot("1"*32, scope="tab")
        self.assertNotIn("_run_hints", json.dumps(snap))
        self.assertNotIn("trace/list", link.reads)
        rows = snap["rows"]
        revision = rows["programs"][RULE]["revision"] if tagged else rows["automation_hints"][0]["revision"]
        self.data = dict(ref=snap["layout_ref"], mode="rule-run", member_id="registry:"+f"{4:032x}",
                         entity_id=RULE, zone_id=ZONE, label_id=TAG, revision=revision)
        return link

    def read(self, **changes):
        return self.app.workspace("1"*32, "tab", "/insights", {**self.data, **changes})

    def test_direct_and_unassigned_blueprint_keep_separate_revisions(self):
        for tagged in (True, False):
            with self.subTest(tagged=tagged):
                link = self.mount(tagged)
                self.assertEqual(self.data["revision"] == gw.digest(link.cfg), tagged)
                response = self.read()
                self.assertEqual(response["observation"]["trigger"], 1)
                self.assertEqual(response["observation"]["actions"], [dict(entity=LIGHT, operation="light.turn_on")])
                self.assertNotIn("never reveal", json.dumps(response))
                self.assertNotIn(RUN, json.dumps(response))
                self.assertEqual(link.reads.count("trace/get"), 1)
                self.assertNotIn("call_service", link.reads)

    def test_only_previously_supplied_reference(self):
        link = self.mount()
        for name in ("zone_id", "label_id", "revision", "member_id", "entity_id", "ref", "run_id"):
            with self.subTest(field=name), self.assertRaises(gw.Problem):
                self.read(**{name:"other"})
        self.assertNotIn("trace/list", link.reads)

    def test_later_ambiguous_or_active_run_does_not_expose_older_one(self):
        link = self.mount(True)
        for start in ("2026-04-10T12:00:00Z", "2026-04-10T12:01:00Z"):
            link.listing = [dict(link.meta,run_id="b"*32, state="running", timestamp=dict(start=start)),link.meta]
            self.assertIsNone(self.read()["observation"])
        self.assertNotIn("trace/get",link.reads)
        link.listing = [link.meta,dict(link.meta,run_id="b"*32,timestamp=dict(start="2026-04-10T11:59:00Z"))]
        self.assertEqual(self.read()["observation"]["outcome"], "finished")

    def test_run_detail_not_triggered_blocks_all_actions(self):
        link = self.mount()
        link.detail["not_triggered"] = True
        self.assertIsNone(self.read()["observation"])

    def test_wrong_revision_and_trace_list_disagreement(self):
        link = self.mount()
        link.detail["config"]["description"]="other revision"
        self.assertIsNone(self.read()["observation"])
        link.detail.update(config=link.cfg,last_step="action/1")
        self.assertIsNone(self.read()["observation"])

    def test_changed_identity_configuration_or_user_discards_reply(self):
        for tagged in (False, True):
            for field in ("uid", "sensor", "config", "user"):
                with self.subTest(tagged=tagged, field=field):
                    link = self.mount(tagged)
                    link.change = {"uid":lambda: link.registry[RULE].update(unique_id="other"),
                                   "sensor":lambda: link.registry[MOTION].update(labels=[]),
                                   "config":lambda: link.cfg.update(description="changed"),
                                   "user":lambda: setattr(link,"retired",True)}[field]
                    with self.assertRaises(gw.Problem):
                        self.read()

    def test_changed_blueprint_source_is_not_the_same_hint(self):
        link = self.mount()
        link.inputs["changed"] = True
        with self.assertRaises(gw.Problem):
            self.read()
        self.assertNotIn("trace/list",link.reads)

"""Pure synthetic Git + mock mutations only; no network or publication."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from dataclasses import replace
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import native_release_intent as release


class IntentTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Synthetic test")
        self.git("config", "user.email", "test@example.invalid")
        self.before = self.commit(138, "0.1.10")
        self.marker = dict(schema="pilotsuite-release-intent/1", mode="manual", app_version="0.1.0-alpha.139",
                           native_version="0.1.11", control_protocol=3,
                           previous_app_source=self.before, previous_native_source=self.before)
        self.needs = {name: {"result":"success"} for name in release.JOBS}

    def git(self, *args):
        return release.git(self.root, *args)

    def commit(self, number, native, marker=None):
        version = f"0.1.0-alpha.{number}"
        path = "custom_components/pilotsuite_single_action"
        files = {"VERSION": version, "pilotsuite/config.yaml": f"version: {version}",
                 "pilotsuite/pilotsuite/__init__.py": f'VERSION = "{version}"',
                 "pilotsuite/Dockerfile": f'ARG BUILD_VERSION="{version}"',
                 "pilotsuite/DOCS.md": f"> Dokumentation für PilotSuite {version}. Test.\n- Release: `{version}`",
                 "pilotsuite/pilotsuite/workspace_api.py": f'PROJECT_WIKI_TARGET = "{version}"',
                 "pilotsuite/pilotsuite/web/project-wiki.html": "Fixture HTML",
                 "CHANGELOG.md": f"## [{version}] - 2026-09-23", "pilotsuite/CHANGELOG.md": f"## [{version}] - 2026-09-23",
                 f"{path}/manifest.json": json.dumps({"domain":"pilotsuite_single_action","version":native}),
                 f"{path}/native.py": 'NATIVE_CONTROL_PROTOCOL = 3\ndef panel():\n    return {"pilotsuite_control_protocol": NATIVE_CONTROL_PROTOCOL}'}
        manifest=self.root/path/"manifest.json"
        if not manifest.exists() or json.loads(manifest.read_text())["version"]!=native:
            files[f"{path}/project_wiki.json"]=json.dumps({"edition":version,"html":"Fixture HTML\n","changelog":f"## [{version}] - 2026-09-23\n"})
            files[f"{path}/swagger_native/app-openapi.json"]=json.dumps({"info":{"version":version}})
        if marker is not None:
            files[release.INTENT_PATH] = marker if isinstance(marker, str) else json.dumps(marker)
        for name, value in files.items():
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(value + "\n")
        self.git("add", "."); self.git("commit", "-qm", "synthetic", "--allow-empty")
        return self.git("rev-parse", "HEAD")

    def validate(self, candidate, *, before=None, event_name="push", current_main=None, needs=None, **changes):
        event = dict(repository={"full_name":release.REPOSITORY}, ref="refs/heads/main", forced=False,
                     created=False, deleted=False, before=before or self.before, after=candidate)
        event.update(changes)
        return release.validate_historical_pair_intent(self.root, event, event_name=event_name, candidate=candidate,
            current_main=current_main or candidate, needs=self.needs if needs is None else needs)

    def test_normal_development_and_identical_marker_replay_do_nothing(self):
        normal = self.commit(138, "0.1.10")
        self.assertIsNone(self.validate(normal))
        exact = self.commit(139, "0.1.11", self.marker)
        self.assertTrue(self.validate(exact, before=normal).native_changed)
        replay = self.commit(139, "0.1.11")
        self.assertIsNone(self.validate(replay, before=exact))

    def test_wrong_event_repository_branch_forced_stale_and_gate_fail_closed(self):
        exact = self.commit(139, "0.1.11", self.marker)
        for changes in ({"event_name":"pull_request"},{"repository":{"full_name":"someone/fork"}},{"repository":None},
                        {"ref":"refs/tags/0.1.11"},{"forced":True},{"created":True},{"deleted":True},
                        {"current_main":self.before},{"after":self.before},{"before":"0"*40},
                        {"needs":{k:v for k,v in self.needs.items() if k != "protocol"}},
                        {"needs":{**self.needs,"test":{"result":"skipped"}}},
                        {"needs":{**self.needs,"extra":{"result":"success"}}}):
            with self.subTest(changes=changes), self.assertRaises((ValueError, subprocess.CalledProcessError)):
                self.validate(exact, **changes)

    def test_invalid_intent_and_same_app_version_rejected(self):
        for marker in ({**self.marker,"app_version":"0.1.0-alpha.140"},
                       {**self.marker,"native_version":"0.1.10"}, {**self.marker,"mode":"auto"},
                       {**self.marker,"control_protocol":True}, {**self.marker,"unexpected":"x"},
                       json.dumps(self.marker)[:-1]+',"mode":"daily"}'):
            with self.subTest(marker=marker), self.assertRaises(ValueError):
                self.validate(self.commit(139, "0.1.11", marker))
        self.assertRaises(ValueError, self.validate, self.commit(138, "0.1.11", self.marker))

    def test_marker_only_revision_and_stale_older_product_refs_never_publish(self):
        exact = self.commit(139,"0.1.11",self.marker)
        marker_only = self.commit(139,"0.1.11",{**self.marker,"mode":"daily"})
        with self.assertRaisesRegex(ValueError,"new App version"):
            self.validate(marker_only,before=exact)
        # An older native version is an ancestor, but it no longer describes
        # the previous canonical product; a new App version cannot use it to
        # republish the already-used native version.
        newer_before = self.commit(140,"0.1.12")
        stale_native = self.commit(141,"0.1.12",{**self.marker,"app_version":"0.1.0-alpha.141",
                                   "native_version":"0.1.12","previous_app_source":newer_before})
        with self.assertRaisesRegex(ValueError,"previous product source"):
            self.validate(stale_native,before=newer_before)
        fresh_before = self.commit(142,"0.1.13")
        stale_app = self.commit(143,"0.1.14",{**self.marker,"app_version":"0.1.0-alpha.143",
                                "native_version":"0.1.14","previous_native_source":fresh_before})
        with self.assertRaisesRegex(ValueError,"previous product source"):
            self.validate(stale_app,before=fresh_before)
        # A root-only intervening commit retains both exact product trees.
        before = self.commit(144,"0.1.15")
        (self.root/"notes.md").write_text("unrelated docs")
        self.git("add","notes.md");self.git("commit","-qm","docs")
        docs_commit = self.git("rev-parse","HEAD")
        new = self.commit(145,"0.1.16",{**self.marker,"app_version":"0.1.0-alpha.145","native_version":"0.1.16",
                         "previous_app_source":before,"previous_native_source":before})
        self.assertTrue(self.validate(new,before=docs_commit).native_changed)

    def test_unchanged_native_is_not_a_new_native_publication(self):
        candidate = self.commit(139,"0.1.10",{**self.marker,"native_version":"0.1.10"})
        self.assertFalse(self.validate(candidate).native_changed)


class FakeAdapter:
    def __init__(self, commit):
        self.commit=commit; self.main_sha=commit; self.tag_sha=None; self.draft=None; self.files={}; self.actions=[]
        self.tamper=False; self.advance=False
    def main(self): return self.main_sha
    def tag(self, name): return self.tag_sha
    def create_tag(self, name, commit):
        assert self.tag_sha is None; self.tag_sha=commit; self.actions.append("tag")
    def release(self, tag): return self.draft.copy() if self.draft else None
    def create_draft(self, tag, commit):
        assert self.draft is None; self.draft={"id":7,"draft":True,"tag":tag}; self.actions.append("draft")
    def assets(self, ident): return {name:name for name in self.files}
    def download(self, asset): return self.files[asset]
    def upload_missing(self, ident, name, data):
        assert name not in self.files and self.draft["draft"]
        self.files[name]=b"wrong" if self.tamper else data; self.actions.append(name)
        if self.advance: self.main_sha="b"*40
    def publish_draft(self, ident, expected):
        assert self.draft["draft"] and expected=={name:(name,data) for name,data in self.files.items()}
        self.draft["draft"]=False; self.actions.append("publish")


class DraftTests(unittest.TestCase):
    def setUp(self):
        self.intent=release.Intent("a"*40,"b"*40,"0.1.0-alpha.139","0.1.11",True)
        self.assets={name:name.encode() for name in release.ASSETS}
        self.adapter=FakeAdapter(self.intent.commit)

    def publish(self, *, assets=None, intent=None):
        def verify(actual, files):
            if actual != self.intent or files != self.assets: raise ValueError("bad local verification")
        return release.publish_verified_draft(intent or self.intent, self.assets if assets is None else assets,
                                               adapter=self.adapter,verify=verify)

    def test_exact_create_then_idempotent_readback_without_mutation(self):
        self.assertEqual(self.publish(),"published_verified")
        self.assertEqual(self.adapter.actions,["tag","draft",*sorted(self.assets),"publish"])
        self.adapter.actions.clear()
        self.assertEqual(self.publish(),"already_published")
        self.assertEqual(self.adapter.actions,[])

    def test_resume_exact_partial_draft_without_overwriting(self):
        self.adapter.tag_sha=self.intent.commit; self.adapter.create_draft(self.intent.native_version,self.intent.commit)
        name=sorted(self.assets)[0]; self.adapter.files[name]=self.assets[name];self.adapter.actions.clear()
        self.assertEqual(self.publish(),"published_verified")
        self.assertEqual(self.adapter.actions,[sorted(self.assets)[1],"publish"])

    def test_foreign_tag_and_mismatched_asset_never_mutate(self):
        self.adapter.tag_sha="c"*40
        with self.assertRaises(ValueError): self.publish()
        self.assertEqual(self.adapter.actions,[])
        self.adapter.tag_sha=self.intent.commit;self.adapter.create_draft(self.intent.native_version,self.intent.commit)
        self.adapter.files[sorted(self.assets)[0]]=b"wrong";self.adapter.actions.clear()
        with self.assertRaises(ValueError): self.publish()
        self.assertEqual(self.adapter.actions,[])

    def test_local_verify_stale_candidate_tampered_upload_and_incomplete_published_fail(self):
        with self.assertRaises(ValueError): self.publish(assets={**self.assets,"pilotsuite-native.zip":b"tampered"})
        self.assertEqual(self.adapter.actions,[])
        with self.assertRaises(ValueError): self.publish(intent=replace(self.intent,native_changed=False))
        self.adapter.advance=True
        with self.assertRaises(ValueError): self.publish()
        self.assertNotIn("publish",self.adapter.actions)
        self.adapter=FakeAdapter(self.intent.commit);self.adapter.tamper=True
        with self.assertRaises(ValueError): self.publish()
        self.assertNotIn("publish",self.adapter.actions)
        self.adapter=FakeAdapter(self.intent.commit);self.adapter.tag_sha=self.intent.commit
        self.adapter.draft={"id":7,"draft":False,"tag":self.intent.native_version}
        with self.assertRaises(ValueError): self.publish()
        self.assertEqual(self.adapter.actions,[])

class RetiredNativeIntentTests(unittest.TestCase):
    def setUp(self):
        self.root = Path("/fixture-only")
        self.before, self.candidate = "b" * 40, "a" * 40
        self.event = {"repository": {"full_name": release.REPOSITORY}, "ref": "refs/heads/main",
                      "forced": False, "created": False, "deleted": False,
                      "before": self.before, "after": self.candidate}
        self.needs = {name: {"result": "success"} for name in release.JOBS}

    def call(self, current, prior=None):
        def read(root, *args):
            self.assertEqual(root, self.root)
            if args == ("merge-base", "--is-ancestor", self.before, self.candidate):
                return ""
            if args == ("rev-parse", "HEAD"):
                return self.candidate
            self.fail(f"unexpected read: {args}")
        with patch.object(release, "git", side_effect=read), \
                patch.object(release, "intent_at", side_effect=[current, prior]), \
                patch.object(release, "paired_preflight") as paired:
            try:
                return release.validate_intent(self.root, self.event, event_name="push",
                                               candidate=self.candidate, current_main=self.candidate,
                                               needs=self.needs)
            finally:
                paired.assert_not_called()

    def test_new_native_and_app_only_markers_cannot_enable_native_publication(self):
        for marker in ({"schema": "pilotsuite-release-intent/1", "mode": "manual",
                        "app_version": "0.1.0-alpha.145", "native_version": "0.1.17",
                        "control_protocol": 3, "previous_app_source": self.before,
                        "previous_native_source": self.before},
                       {"schema": "pilotsuite-release-intent/2", "target": "app-only",
                        "mode": "manual", "version": "0.1.0-alpha.145",
                        "previous_app_source": self.before, "app_tree": "c" * 40},
                       {"schema": "invalid"}):
            with self.subTest(schema=marker["schema"]), self.assertRaisesRegex(ValueError, "publication retired"):
                self.call(json.dumps(marker))

    def test_ordinary_development_and_identical_marker_never_publish(self):
        raw = json.dumps({"schema": "pilotsuite-release-intent/1"})
        self.assertIsNone(self.call(None))
        self.assertIsNone(self.call(raw, raw))

    def test_app_evidence_not_a_native_asset_or_draft_intent(self):
        evidence = {"target": "app-only", "publication_authorized": False}
        with self.assertRaisesRegex(ValueError, "historical pair"):
            release.verified_asset_pair(evidence, None, None)
        adapter = FakeAdapter(self.candidate)
        with self.assertRaisesRegex(ValueError, "no new native product"):
            release.publish_verified_draft(evidence, {}, adapter=adapter, verify=lambda *_: self.fail())
        self.assertEqual(adapter.actions, [])


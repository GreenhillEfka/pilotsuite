"""Synthetic Git repositories; no network, household data or HA mutations."""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location(
    "release_preflight", Path(__file__).resolve().parents[2] / "scripts/release_preflight.py")
release = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(release)


class ReleasePreflightTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Synthetic test")
        self.git("config", "user.email", "test@example.invalid")
        self.old = self.commit_version(14)

    def git(self, *args):
        return release.git(self.root, *args)

    def commit_version(self, number, override=None):
        version = f"0.1.0-alpha.{number}"
        files = {"VERSION": version, "pilotsuite/config.yaml": f"version: {version}",
                 "pilotsuite/pilotsuite/__init__.py": f'VERSION = "{version}"',
                 "pilotsuite/Dockerfile": f'ARG BUILD_VERSION="{version}"',
                 "pilotsuite/DOCS.md": f"> Dokumentation für PilotSuite {version}. Test.\n- Release: `{version}`",
                 "pilotsuite/pilotsuite/workspace_api.py": f'PROJECT_WIKI_TARGET = "{version}"',
                 "pilotsuite/pilotsuite/web/project-wiki.html": "Fixture HTML",
                 "CHANGELOG.md": f"## [{version}] - 2026-09-23",
                 "pilotsuite/CHANGELOG.md": f"## [{version}] - 2026-09-23"}
        files.update(override or {})
        for name, content in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content + "\n", encoding="utf-8")
        self.git("add", ".")
        self.git("commit", "-qm", "synthetic", "--allow-empty")
        return self.git("rev-parse", "HEAD")

    def test_new_release_has_exact_identity_but_no_deployment_authority(self):
        new = self.commit_version(15)
        result = release.preflight(self.root, new, self.old)
        self.assertEqual(result["candidate"]["commit"], new)
        self.assertEqual(result["candidate"]["app_tree"], self.git("rev-parse", "HEAD:pilotsuite"))
        self.assertFalse(result["deployment_authorized"])
        self.assertEqual(len(result["remaining_gates"]), 4)

    def test_same_or_older_version_is_rejected(self):
        for number in (14, 13):
            with self.subTest(number=number), self.assertRaisesRegex(ValueError, "newer"):
                release.preflight(self.root, self.commit_version(number), self.old)

    def test_each_stale_marker_is_rejected(self):
        for path in release.MARKERS:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "marker mismatch"):
                release.preflight(self.root, self.commit_version(15, {path: "stale"}), self.old)

    def test_both_changelogs_are_required(self):
        for path in ("CHANGELOG.md", "pilotsuite/CHANGELOG.md"):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "changelog"):
                release.preflight(self.root, self.commit_version(15, {path: "Unreleased"}), self.old)

    def test_working_tree_does_not_change_committed_receipt(self):
        new = self.commit_version(15)
        (self.root / "VERSION").write_text("dirty", encoding="utf-8")
        self.assertEqual(release.preflight(self.root, new, self.old)["candidate"]["version"], "0.1.0-alpha.15")

    def test_missing_commit_fails_closed(self):
        with self.assertRaises(subprocess.CalledProcessError):
            release.preflight(self.root, "missing-ref", self.old)

    def test_non_descendant_fails_closed(self):
        self.git("checkout", "--orphan", "unrelated")
        with self.assertRaises(subprocess.CalledProcessError):
            release.preflight(self.root, self.commit_version(15), self.old)

    def test_ci_allows_documentation_only_with_identical_published_app_tree(self):
        (self.root / "NOTE.md").write_text("Synthetic documentation only\n")
        self.git("add", "."); self.git("commit", "-qm", "docs")
        result = release.check_source(self.root, "HEAD", self.old)
        self.assertEqual("unchanged_published_application", result["source_check"])
        self.assertFalse(result["deployment_authorized"])
        self.assertEqual(self.git("rev-parse", "HEAD:pilotsuite"), result["candidate"]["app_tree"])

    def test_ci_rejects_same_version_even_when_only_test_in_app_tree_changes(self):
        candidate = self.commit_version(14, {"pilotsuite/test.txt": "changed"})
        with self.assertRaisesRegex(ValueError, "reuses a published version"):
            release.check_source(self.root, candidate, self.old)

    def test_ci_new_version_still_requires_all_release_gates(self):
        candidate = self.commit_version(15)
        self.assertEqual(release.preflight(self.root, candidate, self.old),
                         release.check_source(self.root, candidate, self.old))

    def test_ci_rejects_older_version_and_unrelated_same_version(self):
        with self.assertRaisesRegex(ValueError, "newer"):
            release.check_source(self.root, self.commit_version(13), self.old)
        self.git("checkout", "--orphan", "unrelated-same")
        with self.assertRaises(subprocess.CalledProcessError):
            release.check_source(self.root, self.commit_version(14, {"NOTE.md": "unrelated root"}), self.old)

    def test_ci_gate_rejects_reused_native_version_before_merge(self):
        path = "custom_components/pilotsuite_single_action"
        def native(version, content="original",domain="pilotsuite_single_action"):
            return {f"{path}/manifest.json":json.dumps({"domain":domain,"version":version}),
                    f"{path}/native.py":content}
        previous = self.commit_version(14, native("0.1.10"))
        docs = self.commit_version(14, {"NOTE.md":"root only"})
        self.assertEqual(release.check_source(self.root,docs,previous)["source_check"],"unchanged_published_application")
        for app_version,native_version,content in ((14,"0.1.10","changed runtime"),(14,"0.1.11","changed runtime"),
                                                  (15,"0.1.10","changed runtime"),(15,"0.1.9","rollback")):
            with self.subTest(app_version=app_version,native_version=native_version),self.assertRaisesRegex(ValueError,"native.*version|native.*tree"):
                release.check_source(self.root,self.commit_version(app_version,native(native_version,content)),previous)
        retained=self.commit_version(15,native("0.1.10"))
        self.assertEqual(release.check_source(self.root,retained,previous)["source_check"],"passed")
        bumped=self.commit_version(15,native("0.1.11","changed runtime"))
        receipt=release.check_source(self.root,bumped,previous)
        self.assertEqual(receipt["source_check"],"passed")
        self.assertEqual(receipt["native_source_check"],"newer_version")
        self.assertEqual(receipt["candidate_native_source"],{"commit":bumped,"version":"0.1.11","tree":self.git("rev-parse",f"{bumped}:{path}")})
        self.assertEqual(receipt["previous_native_source"]["version"],"0.1.10")
        for version in ("0.1.010","0.1.11-alpha","1.2",True):
            with self.subTest(version=version),self.assertRaisesRegex(ValueError,"native manifest"):
                release.check_source(self.root,self.commit_version(15,native(version)),previous)
        with self.assertRaisesRegex(ValueError,"native manifest"):
            release.check_source(self.root,self.commit_version(15,native("0.1.11",domain="foreign")),previous)
        duplicate=self.commit_version(15,{f"{path}/manifest.json":'{"domain":"pilotsuite_single_action","version":"0.1.9","version":"0.1.11"}'})
        with self.assertRaisesRegex(ValueError,"native manifest"):
            release.check_source(self.root,duplicate,previous)
        recovered=self.commit_version(16,native("0.1.12"))
        with self.assertRaisesRegex(ValueError,"native manifest"):
            release.check_source(self.root,recovered,duplicate)
        self.git("rm","-r",path);self.git("commit","-qm","remove native")
        with self.assertRaisesRegex(ValueError,"native.*removal|native.*removed"):
            release.check_source(self.root,"HEAD",previous)

    def test_ci_first_native_adoption_requires_new_app_and_legacy_absence(self):
        path="custom_components/pilotsuite_single_action"
        files={f"{path}/manifest.json":json.dumps({"domain":"pilotsuite_single_action","version":"0.1.0"}),
               f"{path}/native.py":"first implementation"}
        first=self.commit_version(15,files)
        receipt=release.check_source(self.root,first,self.old)
        self.assertEqual(receipt["source_check"],"passed")
        self.assertEqual(receipt["native_source_check"],"first_adoption")
        self.assertIsNone(receipt["previous_native_source"])
        with self.assertRaisesRegex(ValueError,"native.*version|native.*tree"):
            release.check_source(self.root,self.commit_version(14,files),self.old)
        self.git("rm","-r",path);self.git("commit","-qm","native removed before new adoption")
        removed=self.git("rev-parse","HEAD")
        with self.assertRaisesRegex(ValueError,"native.*adoption|native.*history"):
            release.check_source(self.root,self.commit_version(14,{"NOTE.md":"still absent"}),removed)
        with self.assertRaisesRegex(ValueError,"native.*adoption|native.*history"):
            release.check_source(self.root,self.commit_version(15,files),removed)

    def run_ci_source_gate(self, candidate, *, event="push", before="", pr_base=""):
        # Execute the actual existing CI shell step against a disposable Git
        # repository with the real release checker, not a copied selector.
        import yaml
        source = Path(__file__).resolve().parents[2]
        steps = yaml.safe_load((source / ".github/workflows/ci.yml").read_text())["jobs"]["test"]["steps"]
        matches = [step for step in steps if step.get("name") == "Validate versioned release source"]
        self.assertEqual(len(matches), 1)
        self.assertEqual(matches[0]["env"]["PUSH_BEFORE_SHA"], "${{ github.event.before }}")
        self.assertEqual(matches[0]["env"]["PR_BASE_SHA"], "${{ github.event.pull_request.base.sha }}")
        self.assertEqual(matches[0]["env"]["CANDIDATE_SHA"], "${{ github.event.pull_request.head.sha || github.sha }}")
        self.assertEqual(matches[0]["env"]["EVENT_NAME"], "${{ github.event_name }}")
        script = self.root / "scripts/release_preflight.py"
        script.parent.mkdir(exist_ok=True)
        script.write_bytes((source / "scripts/release_preflight.py").read_bytes())
        env = {"PATH": str(Path(sys.executable).parent) + os.pathsep + os.environ.get("PATH", ""),
               "HOME": str(self.root), "LC_ALL": "C", "CANDIDATE_SHA": candidate,
               "EVENT_NAME": event, "PR_BASE_SHA": pr_base, "PUSH_BEFORE_SHA": before}
        return subprocess.run(["bash", "-c", matches[0]["run"]], cwd=self.root,
                              env=env, text=True, capture_output=True, timeout=20)

    def test_ci_push_same_version_cannot_use_stale_receipt(self):
        # The Alpha143-like main-before contains newer paired product bytes;
        # the historical published receipt still points at Alpha142-like old.
        state = json.dumps({"release": {"commit": self.old}, "published_source": {"commit": self.old}})
        published = self.commit_version(15, {"docs/RELEASE_STATE.json": state})
        candidate = self.commit_version(15, {"pilotsuite/changed.txt": "new bytes"})
        self.assertEqual(release.check_source(self.root, candidate, self.old)["source_check"], "passed")
        result = self.run_ci_source_gate(candidate, before=published)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn("reuses a published version", result.stderr)
        # A PR with exactly the same main base must keep the original guard.
        result = self.run_ci_source_gate(candidate, event="pull_request", pr_base=published)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("reuses a published version", result.stderr)

    def test_ci_push_exact_before_allows_docs_and_new_version_but_not_invalid_event(self):
        state = json.dumps({"release": {"commit": self.old}, "published_source": {"commit": self.old}})
        published = self.commit_version(15, {"docs/RELEASE_STATE.json": state})
        docs = self.commit_version(15, {"NOTE.md": "root-only documentation"})
        result = self.run_ci_source_gate(docs, before=published)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["source_check"], "unchanged_published_application")
        newer = self.commit_version(16)
        result = self.run_ci_source_gate(newer, before=docs)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["previous_release"]["commit"], docs)
        for before in ("", "0" * 40, newer, "f" * 40):
            with self.subTest(before=before):
                self.assertNotEqual(self.run_ci_source_gate(newer, before=before).returncode, 0)
        self.assertNotEqual(self.run_ci_source_gate(newer, event="unknown", before=docs).returncode, 0)
        self.git("checkout", "--orphan", "unrelated-before")
        unrelated = self.commit_version(16, {"NOTE.md": "unrelated history"})
        self.assertNotEqual(self.run_ci_source_gate(newer, before=unrelated).returncode, 0)

    def test_paired_release_requires_newer_app_and_new_version_for_changed_native_tree(self):
        path = "custom_components/pilotsuite_single_action"
        def native(version, number=16):
            app=f"0.1.0-alpha.{number}"
            return {
                f"{path}/manifest.json": '{"domain":"pilotsuite_single_action","version":"'+version+'"}',
                f"{path}/native.py": 'NATIVE_CONTROL_PROTOCOL = 3\ndef panel():\n    return {"pilotsuite_control_protocol": NATIVE_CONTROL_PROTOCOL}',
                f"{path}/project_wiki.json": json.dumps({"edition":app,"html":"Fixture HTML\n","changelog":f"## [{app}] - 2026-09-23\n"}),
                f"{path}/swagger_native/app-openapi.json": json.dumps({"info":{"version":app}}),
            }
        old_native = self.commit_version(14, native("0.1.10",14))
        old_app = self.commit_version(15)
        unchanged = self.commit_version(16)
        retained = release.paired_preflight(self.root, unchanged, old_app, old_native, "0.1.10", 3)
        self.assertEqual(retained["companion"]["tree"], self.git("rev-parse", f"{old_native}:{path}"))
        with self.assertRaisesRegex(ValueError, "newer"):
            changed = self.commit_version(16, {f"{path}/native.py": native("0.1.10")[f"{path}/native.py"]+"\n# changed runtime byte"})
            release.paired_preflight(self.root, changed, old_app, old_native, "0.1.10", 3)
        for version in ("0.1.9", "0.1.010"):
            with self.subTest(version=version), self.assertRaisesRegex(ValueError, "newer|unsupported"):
                current = self.commit_version(16, native(version))
                release.paired_preflight(self.root, current, old_app, old_native, version, 3)
        current = self.commit_version(16, native("0.1.11"))
        result = release.paired_preflight(self.root, current, old_app, old_native, "0.1.11", 3)
        self.assertEqual(result["candidate"]["commit"], current)
        self.assertEqual(result["previous_release"]["commit"], old_app)
        self.assertEqual(result["previous_native_source"], {"version":"0.1.10", "commit":old_native,
                         "tree":self.git("rev-parse", f"{old_native}:{path}")})
        self.assertEqual(result["companion"]["version"], "0.1.11")
        self.assertEqual(result["companion"]["tree"], self.git("rev-parse", f"{current}:{path}"))
        self.assertFalse(result["deployment_authorized"])
        variants={
            "pilotsuite/DOCS.md": "> Dokumentation für PilotSuite 0.1.0-alpha.15. Stale.\n- Release: `0.1.0-alpha.16`",
            "pilotsuite/pilotsuite/workspace_api.py": 'PROJECT_WIKI_TARGET = "0.1.0-alpha.15"',
            f"{path}/project_wiki.json": json.dumps({"edition":"0.1.0-alpha.16","html":"Stale HTML\n","changelog":"## [0.1.0-alpha.16] - 2026-09-23\n"}),
            f"{path}/swagger_native/app-openapi.json": json.dumps({"info":{"version":"0.1.0-alpha.15"}}),
        }
        for file, value in variants.items():
            with self.subTest(file=file), self.assertRaisesRegex(ValueError,"DOCS heading|Wiki target|Wiki source|API version"):
                stale=self.commit_version(16,{**native("0.1.11"),file:value})
                release.paired_preflight(self.root,stale,old_app,old_native,"0.1.11",3)
        with self.assertRaisesRegex(ValueError, "newer"):
            release.paired_preflight(self.root, current, current, old_native, "0.1.11", 3)
        with self.assertRaises(subprocess.CalledProcessError):
            release.paired_preflight(self.root, current, old_app, "missing-ref", "0.1.11", 3)
        future = self.commit_version(16, native("0.1.8"))
        with self.assertRaises(subprocess.CalledProcessError):
            release.paired_preflight(self.root, current, old_app, future, "0.1.11", 3)

    def test_paired_changelogs_require_one_current_heading_and_matching_valid_date(self):
        version = "0.1.0-alpha.15"
        heading = f"## [{version}] - 2026-09-23"
        def inspect(overrides):
            commit = self.commit_version(15, overrides)
            release.inspect_paired_documentation(self.root, {"commit": commit, "version": version},
                                                 native_changed=False)
        # Distinct historical entries and body text are fine.
        inspect({"CHANGELOG.md": heading + "\nRoot body\n## [0.1.0-alpha.14] - 2026-08-01",
                 "pilotsuite/CHANGELOG.md": heading + "\nDifferent App body"})
        for path in ("CHANGELOG.md", "pilotsuite/CHANGELOG.md"):
            for duplicate in (heading, f"## [{version}] - unknown"):
                with self.subTest(path=path, duplicate=duplicate), self.assertRaisesRegex(ValueError, "exactly one"):
                    inspect({path: heading + "\n" + duplicate})
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "dates differ"):
                inspect({path: f"## [{version}] - 2026-09-24"})
            for value in ("2026-02-29", "2026-13-01", "2026-00-01", "2026-9-23"):
                with self.subTest(path=path, value=value), self.assertRaisesRegex(ValueError, "invalid changelog date"):
                    inspect({path: f"## [{version}] - {value}"})

    def test_companion_protocol_literal_and_constant_committed(self):
        path = "custom_components/pilotsuite_single_action"
        expressions = (
            'def panel():\n    return {"pilotsuite_control_protocol": 3}',
            'NATIVE_CONTROL_PROTOCOL = 3\ndef panel():\n    return {"pilotsuite_control_protocol": NATIVE_CONTROL_PROTOCOL}',
        )
        for expression in expressions:
            with self.subTest(expression=expression):
                candidate = self.commit_version(15, {
                    f"{path}/manifest.json": '{"domain":"pilotsuite_single_action","version":"0.0.3"}',
                    f"{path}/native.py": expression,
                })
                receipt = release.inspect_companion(self.root, {"commit": candidate}, "0.0.3", 3)
                self.assertEqual(receipt["control_protocol"], 3)
                self.assertEqual(receipt["tree"], self.git("rev-parse", f"{candidate}:{path}"))
                with self.assertRaisesRegex(ValueError, "protocol mismatch"):
                    release.inspect_companion(self.root, {"commit": candidate}, "0.0.3", 4)

    def test_companion_protocol_ambiguous_or_computed_fails_closed(self):
        field = '{"pilotsuite_control_protocol": NATIVE_CONTROL_PROTOCOL}'
        definition = "NATIVE_CONTROL_PROTOCOL = 3\n"
        for source in (
            'panel = {"pilotsuite_control_protocol": 3 + 0}',
            'panel = {"pilotsuite_control_protocol": True}',
            'panel = {"pilotsuite_control_protocol": 3, "pilotsuite_control_protocol": 3}',
            definition + f"panel = {field}\nother = {field}",
            'NATIVE_CONTROL_PROTOCOL = 1 + 2\n' + f"panel = {field}",
            definition + "NATIVE_CONTROL_PROTOCOL = 3\n" + f"panel = {field}",
            definition + "NATIVE_CONTROL_PROTOCOL += 1\n" + f"panel = {field}",
            definition + f"def panel(NATIVE_CONTROL_PROTOCOL):\n    return {field}",
            definition + "from other import protocol as NATIVE_CONTROL_PROTOCOL\n" + f"panel = {field}",
            f"panel = {field}\n" + definition,
            "if True:\n    " + definition + f"panel = {field}",
            definition + f"panel = {field}\ndel NATIVE_CONTROL_PROTOCOL",
        ):
            with self.subTest(source=source), self.assertRaisesRegex(ValueError, "protocol mismatch"):
                release.resolve_control_protocol(source)

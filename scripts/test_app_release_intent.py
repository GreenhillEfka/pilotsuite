"""Offline opt-in. Run python -B scripts/test_app_release_intent.py."""
import copy
import hashlib
import json
import contextlib
import io
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from app_release_intent import app_release_evidence, verify_app_checkout, validate_app_workflow_yaml


# These are display names in the existing CI workflow. needs uses the keys.
CHECKS = {"test": "test", "container": "container", "browser": "browser",
          "mobile-webkit": "Zone operation and navigation on WebKit",
          "source": "Reproducible source checkout", "protocol": "Disposable Home Assistant protocol"}


def gate_workflow():
    return {"name": "CI", "permissions": {"contents": "read"},
            "jobs": {key: {"name": name, "runs-on": "ubuntu-latest",
                           "steps": [{"run": "echo synthetic"}]} for key, name in CHECKS.items()}}


class AppIntent(unittest.TestCase):
    def git(self, *args):
        return subprocess.check_output(["git", "-C", self.root, *args], text=True).strip()

    def write(self, name, value):
        file = self.root / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(value + "\n", encoding="utf-8")

    def commit(self):
        self.git("add", ".")
        self.git("commit", "--allow-empty", "-qm", "synthetic")
        return self.git("rev-parse", "HEAD")

    def app(self, v):
        self.write("VERSION", v)
        self.write("pilotsuite/config.yaml", "version: " + v)
        self.write("pilotsuite/Dockerfile", f'ARG BUILD_VERSION="{v}"')
        self.write("pilotsuite/pilotsuite/__init__.py", f'VERSION = "{v}"')
        self.write("pilotsuite/DOCS.md", f"> Dokumentation für PilotSuite {v}. Test.\n- Release: `{v}`")
        self.write("pilotsuite/pilotsuite/workspace_api.py", f'PROJECT_WIKI_TARGET = "{v}"')
        for name in ("CHANGELOG.md", "pilotsuite/CHANGELOG.md"):
            self.write(name, f"## [{v}] - 2026-09-23")
        self.git("add", ".")
        return self.git("rev-parse", self.git("write-tree") + ":pilotsuite")

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.git("init", "-q", "--object-format=sha1")
        self.git("config", "user.name", "Synthetic test")
        self.git("config", "user.email", "test@example.invalid")
        self.write(".github/workflows/ci.yml", json.dumps(gate_workflow()))
        self.app("0.1.0-alpha.144")
        self.previous = self.commit()
        self.write("notes", "documentation only")
        self.before = self.commit()
        v = "0.1.0-alpha.145"
        self.marker = dict(schema="pilotsuite-release-intent/2", target="app-only", mode="manual",
                           version=v, previous_app_source=self.previous, app_tree=self.app(v))
        self.path = self.root / "docs/RELEASE_INTENT.json"
        self.set_marker(json.dumps(self.marker))

    def set_marker(self, raw):
        if raw is not None:
            self.write(self.path, raw)
        self.candidate = self.commit()
        self.tree = self.git("rev-parse", "HEAD^{tree}")
        self.event = dict(repository={"full_name": "GreenhillEfka/pilotsuite"}, ref="refs/heads/main",
                          forced=False, created=False, deleted=False, before=self.before, after=self.candidate)
        self.jobs = [dict(name=name, id=i, run_id=201, run_attempt=2, head_sha=self.candidate,
                          status="completed", conclusion="success") for i, name in enumerate(CHECKS.values(), 1)]
        self.needs = {key: {"result": "success", "outputs": {}} for key in CHECKS}

    def receipt(self, **change):
        kwargs = dict(candidate=self.candidate, expected_tree=self.tree, current_main=self.candidate,
                      previous_app_source=self.previous, event_name="push", event_json=json.dumps(self.event),
                      workflow_ref="GreenhillEfka/pilotsuite/.github/workflows/ci.yml@refs/heads/main",
                      run_id=201, run_attempt=2, needs_json=json.dumps(self.needs), jobs_json=json.dumps(self.jobs))
        return app_release_evidence(self.root, **{**kwargs, **change})

    def deny(self, **change):
        with self.subTest(change=list(change)), self.assertRaises(ValueError):
            self.receipt(**change)

    def test_exact_six_without_native(self):
        self.assertFalse((self.root / "custom_components").exists())
        proof = self.receipt()
        self.assertEqual((proof["commit"], proof["tree"], proof["app_tree"]),
                         (self.candidate, self.tree, self.marker["app_tree"]))
        self.assertEqual((proof["run_id"], proof["run_attempt"]), (201, 2))
        self.assertEqual(proof["jobs"], dict(zip(CHECKS, range(1, 7))))
        self.assertIs(proof["deployment_authorized"], False)
        self.assertIs(proof["publication_authorized"], False)
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_native_installable_and_hacs_delivery_are_not_app_only(self):
        for name in ("custom_components/pilotsuite_single_action/manifest.json",
                     "custom_components/renamed_bridge/manifest.json", "hacs.json"):
            with self.subTest(path=name):
                self.write(name, "{}")
                self.set_marker(json.dumps(self.marker))
                self.deny()
                (self.root / name).unlink()
        self.set_marker(json.dumps(self.marker))
        proof = self.receipt()
        self.assertIs(proof["native_installable"], False)
        self.assertIs(proof["native_publication_authorized"], False)


    def test_committed_workflow_has_no_active_native_delivery(self):
        workflow = ".github/workflows/ci.yml"
        variants = []
        old = gate_workflow()
        old["jobs"]["native-release-delivery"] = {"runs-on": "ubuntu-latest",
            "permissions": {"contents": "write"}, "steps": [{"run": "python scripts/native_release_github.py"}]}
        variants.append(old)
        renamed = gate_workflow()
        renamed["jobs"]["container"]["steps"] = [{"run": "python scripts/native_release_github.py"}]
        variants.append(renamed)
        extra = gate_workflow()
        extra["jobs"]["other"] = {"runs-on": "ubuntu-latest", "steps": [{"run": "echo x"}]}
        variants.append(extra)
        writes = gate_workflow()
        writes["jobs"]["test"]["permissions"] = {"contents": "write"}
        variants.append(writes)
        upload = gate_workflow()
        upload["jobs"]["mobile-webkit"]["steps"].append({
            "uses": "actions/upload-artifact@v4", "with": {
                "name": "pilotsuite-native-installable", "path": "native-package/pilotsuite-native.zip"}})
        variants.append(upload)
        for value in variants:
            self.write(workflow, json.dumps(value))
            self.set_marker(json.dumps(self.marker))
            self.deny()
        self.write(workflow, json.dumps(gate_workflow()))
        self.write(".github/workflows/extra.yml", "name: extra")
        self.set_marker(json.dumps(self.marker))
        self.deny()
        (self.root / ".github/workflows/extra.yml").unlink()
        self.set_marker(json.dumps(self.marker))
        proof = self.receipt()
        self.assertEqual(proof["workflow_blob"], self.git("rev-parse", self.candidate + ":" + workflow))
        self.assertEqual(proof["workflow_sha256"],
                         hashlib.sha256((self.root / workflow).read_bytes()).hexdigest())
        self.assertIs(proof["publication_authorized"], False)

    def test_shallow_even_with_exact_local_ancestors(self):
        self.write(".git/shallow", self.previous)
        self.assertEqual(self.git("rev-parse", "--is-shallow-repository"), "true")
        self.assertEqual(self.git("rev-parse", "HEAD"), self.candidate)
        self.assertEqual(self.git("rev-parse", "HEAD^{tree}"), self.tree)
        self.git("merge-base", "--is-ancestor", self.previous, self.before)
        self.deny()

    def test_untracked_and_ignored_app_inputs(self):
        self.write(".git/info/exclude", "/pilotsuite/pilotsuite/ignored.py")
        for name in ("extra.py", "ignored.py"):
            with self.subTest(name=name):
                path = self.root / "pilotsuite/pilotsuite" / name
                self.write(path, "unreviewed")
                if name == "ignored.py":
                    self.assertEqual(self.git("status", "--porcelain"), "")
                self.git("diff", "--quiet", self.candidate, "--")
                self.deny()
                path.unlink()
        self.assertEqual(self.receipt()["app_tree"], self.marker["app_tree"])

    def test_checkout_probe_must_be_exact(self):
        def result(out, err=b"", code=0):
            return subprocess.CompletedProcess([], code, out, err)

        ok = result(b"false\n")
        for replies in ([result(b"")], [result(b"false")], [result(b" false\n")],
                        [result(b"false\ntrue\n")], [result(b"false\n", code=1)],
                        [ok, result(b"\x00")], [ok, result(b"\n")],
                        [ok, result(b"", b"warning")], [ok, result(b"", code=1)]):
            with self.subTest(replies=replies), patch("app_release_intent.subprocess.run",
                                                      side_effect=replies), self.assertRaises(ValueError):
                verify_app_checkout(self.root)

    def test_legacy_marker_is_history_only(self):
        self.git("checkout", "-q", "--detach", self.before)
        self.write(self.path, json.dumps({"schema": "pilotsuite-release-intent/1", "mode": "daily"}))
        self.before = self.commit()
        self.app(self.marker["version"])
        self.set_marker(None)
        self.deny()
        self.set_marker(json.dumps(self.marker))
        self.assertEqual(self.receipt()["target"], "app-only")
        self.assertFalse((self.root / "custom_components").exists())

    def test_no_receipt_from_bare_execution(self):
        command = [sys.executable, "-B", str(Path(__file__).with_name("app_release_intent.py"))]
        result = subprocess.run(command, cwd=self.root, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, b"")

    def test_closed_intent(self):
        for key in self.marker:
            with self.subTest(missing=key):
                self.set_marker(json.dumps({k: v for k, v in self.marker.items() if k != key}))
                self.deny()
        for key, value in (("schema", "pilotsuite-release-intent/1"), ("mode", "daily"),
                           ("target", "native"), ("native_version", "0.1.17"), ("control_protocol", 3),
                           ("previous_native_source", self.previous), ("unknown", True),
                           ("app_version", self.marker["version"]), ("version", "0.1.0-alpha.146"),
                           ("app_tree", "a" * 40), ("previous_app_source", self.before)):
            with self.subTest(key=key):
                self.set_marker(json.dumps({**self.marker, key: value}))
                self.deny()
        raw = json.dumps(self.marker)
        for bad in (raw[:-1] + ',"mode":"manual"}', raw + " " * 2048, "[]"):
            self.set_marker(bad)
            self.deny()

    def test_regular_committed_marker_and_fresh_version(self):
        self.deny(event_json=json.dumps({**self.event, "before": self.candidate}))
        baseline = self.before, self.previous
        self.before = self.previous = self.candidate
        self.set_marker(None)
        self.deny()
        self.set_marker(json.dumps({**self.marker, "previous_app_source": self.before}))
        self.deny()
        self.before, self.previous = baseline
        self.path.unlink()
        self.set_marker(None)
        self.deny()
        self.path.symlink_to("../VERSION")
        self.set_marker(None)
        self.deny()

    def test_gate_set_and_attempt(self):
        for key in CHECKS:
            self.deny(needs_json=json.dumps({k: v for k, v in self.needs.items() if k != key}))
            for result in ("failure", "cancelled", "skipped", None):
                self.deny(needs_json=json.dumps({**self.needs, key: {"result": result}}))
        self.deny(needs_json=json.dumps({**self.needs, "extra": {"result": "success"}}))
        self.deny(needs_json=None)
        self.deny(jobs_json=None)
        self.deny(needs_json=json.dumps(self.needs)[:-1] + ',"browser":{"result":"success"}}')
        for jobs in (self.jobs[:-1], self.jobs + self.jobs[:1], self.jobs[1:] + self.jobs[1:2]):
            self.deny(jobs_json=json.dumps(jobs))
        for key, value in (("run_id", 202), ("run_attempt", 1), ("id", 2), ("id", True),
                           ("head_sha", self.before), ("name", "wrong job"), ("status", "in_progress"),
                           ("conclusion", "failure"), ("conclusion", "skipped"), ("conclusion", None)):
            with self.subTest(key=key, value=value):
                self.deny(jobs_json=json.dumps([{**self.jobs[0], key: value}, *self.jobs[1:]]))
        self.deny(jobs_json=json.dumps(self.jobs).replace('"run_id":', '"run_id":201,"run_id":', 1))

    def test_stale_context(self):
        for key, value in (("run_id", 200), ("run_attempt", True), ("event_name", "pull_request"),
                           ("workflow_ref", "foreign"), ("candidate", self.before), ("current_main", self.before),
                           ("expected_tree", self.marker["app_tree"]), ("previous_app_source", self.before)):
            self.deny(**{key: value})
        for key, value in (("forced", True), ("created", True), ("deleted", True), ("ref", "refs/heads/other"),
                           ("repository", {"full_name": "foreign"}), ("after", self.previous), ("before", "0" * 40)):
            self.deny(event_json=json.dumps({**self.event, key: value}))
        self.write("VERSION", "uncommitted")
        self.deny()
        self.commit()
        self.deny()

    def test_prior_nonregular_marker(self):
        self.git("checkout", "-q", "--detach", self.before)
        self.write(self.path, json.dumps(self.marker))
        self.path.chmod(0o755)
        self.before = self.commit()
        self.path.chmod(0o644)
        self.app(self.marker["version"])
        self.set_marker(json.dumps(self.marker))
        self.deny()

    def test_bound_app_markers(self):
        self.write("pilotsuite/pilotsuite/workspace_api.py", 'PROJECT_WIKI_TARGET = "0.1.0-alpha.144"')
        self.git("add", ".")
        current = self.git("rev-parse", self.git("write-tree") + ":pilotsuite")
        self.set_marker(json.dumps({**self.marker, "app_tree": current}))
        self.deny()

    def test_previous_tree_even_at_same_version(self):
        self.git("checkout", "-q", "--detach", self.before)
        self.write("pilotsuite/stale", "different tree")
        self.before = self.commit()
        self.git("rm", "-q", "pilotsuite/stale")
        self.app(self.marker["version"])
        self.set_marker(json.dumps(self.marker))
        self.deny()

class AppOnlyPreflightBoundary(unittest.TestCase):
    def test_committed_app_only_source_requires_absent_native_delivery(self):
        # Actual source preflight, with a closed synthetic read-only Git
        # transcript. Previous paired product history is allowed; candidate
        # active Native/HACS path, including a renamed integration, is not.
        import release_preflight as preflight
        before, candidate = "b" * 40, "a" * 40
        old_version, version = "0.1.0-alpha.144", "0.1.0-alpha.145"
        files = {"VERSION": version, "pilotsuite/config.yaml": "version: " + version,
                 "pilotsuite/Dockerfile": f'ARG BUILD_VERSION="{version}"',
                 "pilotsuite/pilotsuite/__init__.py": f'VERSION = "{version}"',
                 "pilotsuite/DOCS.md": f"> Dokumentation f\u00fcr PilotSuite {version}. Test.\n- Release: `{version}`",
                 "pilotsuite/pilotsuite/workspace_api.py": f'PROJECT_WIKI_TARGET = "{version}"',
                 "CHANGELOG.md": f"## [{version}] - 2026-09-23",
                 "pilotsuite/CHANGELOG.md": f"## [{version}] - 2026-09-23"}
        responses = {("rev-parse", "--verify", "--end-of-options", candidate + "^{commit}"): candidate,
                     ("rev-parse", "--verify", "--end-of-options", before + "^{commit}"): before,
                     ("show", before + ":VERSION"): old_version,
                     ("rev-parse", candidate + "^{tree}"): "d" * 40,
                     ("rev-parse", candidate + ":pilotsuite"): "e" * 40,
                     ("merge-base", "--is-ancestor", before, candidate): ""}
        responses.update({("show", candidate + ":" + path): value for path, value in files.items()})
        context = Path("/fixture-only")

        def run(listing):
            def read(root, *args):
                self.assertEqual(root, context)
                self.assertNotIn("pilotsuite_single_action/manifest.json", " ".join(args))
                if args == ("ls-tree", candidate, "--", "custom_components", "hacs.json"):
                    return listing
                self.assertIn(args, responses)
                return responses[args]

            def read_docs(argv, **kwargs):
                self.assertEqual(argv[:4], ["git", "-C", str(context), "show"])
                self.assertEqual(len(argv), 5)
                return (responses[("show", argv[4])] + "\n").encode()

            with patch.object(preflight, "git", side_effect=read), \
                    patch.object(preflight.subprocess, "check_output", side_effect=read_docs):
                return preflight.app_only_preflight(context, candidate, before)

        proof = run("")
        self.assertIs(proof["native_installable"], False)
        self.assertIs(proof["native_publication_authorized"], False)
        self.assertIs(proof["publication_authorized"], False)
        self.assertIs(proof["deployment_authorized"], False)
        self.assertEqual(proof["target"], "app-only")
        self.assertEqual(proof["candidate"]["commit"], candidate)
        for listing in ("040000 tree " + "f" * 40 + "\tcustom_components",
                        "100644 blob " + "f" * 40 + "\thacs.json",
                        "120000 blob " + "f" * 40 + "\tcustom_components"):
            with self.subTest(listing=listing), self.assertRaisesRegex(ValueError, "native product or HACS"):
                run(listing)


class AppComparisonSourceBoundary(unittest.TestCase):
    def comparison(self, *, candidate_version="0.1.0-alpha.145", before_version="0.1.0-alpha.145",
                   before_tree="e" * 40, current_native="", previous_native="", shallow="false",
                   ancestor=True, allow_unchanged=True, docs=True):
        # Actual source preflight against a closed immutable Git transcript.
        # Only the source reader is inert, not the comparison or marker logic.
        import release_preflight as preflight
        before, candidate = "b" * 40, "a" * 40
        files = {"VERSION": candidate_version, "pilotsuite/config.yaml": "version: " + candidate_version,
                 "pilotsuite/Dockerfile": f'ARG BUILD_VERSION="{candidate_version}"',
                 "pilotsuite/pilotsuite/__init__.py": f'VERSION = "{candidate_version}"',
                 "pilotsuite/DOCS.md": f"> Dokumentation für PilotSuite {candidate_version}. Test.\n- Release: `{candidate_version}`",
                 "pilotsuite/pilotsuite/workspace_api.py": f'PROJECT_WIKI_TARGET = "{candidate_version if docs else "0.1.0-alpha.143"}"',
                 "CHANGELOG.md": f"## [{candidate_version}] - 2026-09-23",
                 "pilotsuite/CHANGELOG.md": f"## [{candidate_version}] - 2026-09-23"}
        responses = {
            ("rev-parse", "--is-shallow-repository"): shallow,
            ("rev-parse", "--verify", "--end-of-options", candidate + "^{commit}"): candidate,
            ("rev-parse", "--verify", "--end-of-options", before + "^{commit}"): before,
            ("show", before + ":VERSION"): before_version,
            ("rev-parse", candidate + "^{tree}"): "d" * 40,
            ("rev-parse", candidate + ":pilotsuite"): "e" * 40,
            ("rev-parse", before + ":pilotsuite"): before_tree,
            ("ls-tree", candidate, "--", "custom_components", "hacs.json"): current_native,
            ("ls-tree", before, "--", "custom_components", "hacs.json"): previous_native,
            ("merge-base", "--is-ancestor", before, candidate): ""}
        responses.update({("show", candidate + ":" + path): value for path, value in files.items()})
        context = Path("/fixture-only")

        def read(root, *args):
            self.assertEqual(root, context)
            self.assertIn(args, responses)
            if args[0] == "merge-base" and not ancestor:
                raise subprocess.CalledProcessError(1, args)
            return responses[args]

        def read_docs(argv, **kwargs):
            self.assertEqual(argv[:4], ["git", "-C", str(context), "show"])
            return (responses[("show", argv[4])] + "\n").encode()

        with patch.object(preflight, "git", side_effect=read), \
                patch.object(preflight.subprocess, "check_output", side_effect=read_docs):
            return preflight.check_app_source(context, candidate, before, allow_unchanged=allow_unchanged)

    def test_exact_newer_retirement_and_ordinary_unchanged_are_distinct(self):
        for kwargs, expected in (({}, "unchanged_published_application"),
                                 ({"before_version": "0.1.0-alpha.144",
                                   "previous_native": "040000 tree " + "f" * 40 + "\tcustom_components"}, "passed"),
                                 ({"before_version": "0.1.0-alpha.144", "allow_unchanged": False}, "passed")):
            with self.subTest(kwargs=kwargs):
                proof = self.comparison(**kwargs)
                self.assertEqual(proof["target"], "app-only")
                self.assertEqual(proof["source_check"], expected)
                for key in ("native_installable", "native_publication_authorized",
                            "publication_authorized", "deployment_authorized"):
                    self.assertIs(proof[key], False)

    def test_comparison_denies_changed_version_reuse_incomplete_ancestry_and_native_paths(self):
        for kwargs in ({"before_tree": "0" * 40}, {"shallow": "true"}, {"shallow": ""},
                       {"ancestor": False}, {"before_version": "0.1.0-alpha.146"},
                       {"allow_unchanged": False}, {"allow_unchanged": 1}, {"docs": False},
                       {"current_native": "040000 tree " + "f" * 40 + "\tcustom_components"},
                       {"current_native": "120000 blob " + "f" * 40 + "\tcustom_components"},
                       {"current_native": "100644 blob " + "f" * 40 + "\thacs.json"},
                       {"previous_native": "040000 tree " + "f" * 40 + "\tcustom_components"},
                       {"previous_native": "100644 blob " + "f" * 40 + "\thacs.json"},
                       {"before_version": "0.1.0-alpha.144", "current_native": "100644 blob " + "f" * 40 + "\thacs.json"},
                       {"before_version": "0.1.0-alpha.144", "shallow": "true"},
                       {"before_version": "0.1.0-alpha.144", "ancestor": False}):
            with self.subTest(kwargs=kwargs), self.assertRaises((ValueError, subprocess.CalledProcessError)):
                self.comparison(**kwargs)

    def test_explicit_cli_mode_is_separate_from_paired_and_ordinary_legacy(self):
        import release_preflight as preflight
        base = ["release_preflight.py", "--candidate", "a" * 40, "--published", "b" * 40]
        with patch.object(preflight, "check_app_source", return_value={"source_check": "test"}) as app, \
                patch.object(preflight, "check_source", return_value={"source_check": "historical"}) as old:
            with patch.object(sys, "argv", base + ["--app-only", "--allow-unchanged"]), contextlib.redirect_stdout(io.StringIO()):
                preflight.main()
            self.assertIs(app.call_args.kwargs["allow_unchanged"], True)
            old.assert_not_called()
            with patch.object(sys, "argv", base + ["--app-only"]), contextlib.redirect_stdout(io.StringIO()):
                preflight.main()
            self.assertIs(app.call_args.kwargs["allow_unchanged"], False)
            with patch.object(sys, "argv", base + ["--app-only", "--companion-version", "0.1.17"]), \
                    contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                preflight.main()
            self.assertEqual(app.call_count, 2)
            with patch.object(sys, "argv", base + ["--allow-unchanged"]), contextlib.redirect_stdout(io.StringIO()):
                preflight.main()
            self.assertEqual(old.call_count, 1)
            self.assertEqual(app.call_count, 2)


class AppOnlyWorkflowSchema(unittest.TestCase):
    def test_current_private_workflow_preserves_exact_six_gates(self):
        import yaml
        raw = (Path(__file__).resolve().parents[1] / ".github/workflows/ci.yml").read_bytes()
        current = yaml.load(raw, Loader=yaml.BaseLoader)
        self.assertEqual({key: job.get("name", key) for key, job in current["jobs"].items()}, CHECKS)
        self.assertEqual(current["permissions"], {"contents": "read"})
        if b"pilotsuite-native-installable" in raw:
            # This exact mixed-source transition does not yet satisfy App-only.
            with self.assertRaisesRegex(ValueError, "unreviewed artifact upload"):
                validate_app_workflow_yaml(raw)
        else:
            self.assertEqual(validate_app_workflow_yaml(raw), CHECKS)

    def test_exact_gate_names_permissions_and_known_publisher(self):
        valid = gate_workflow()
        # The existing historical test artifact path is explicitly not the
        # Native publication adapter; retaining its tests is allowed here.
        valid["jobs"]["mobile-webkit"]["steps"].append(
            {"run": "python scripts/build_native_marketplace_zip.py --ref fixture --output-dir native-package"})
        self.assertEqual(validate_app_workflow_yaml(json.dumps(valid).encode()), CHECKS)
        for case in ("missing", "extra", "name", "permissions", "write-job", "publisher", "empty"):
            value = copy.deepcopy(valid)
            if case == "missing":
                del value["jobs"]["source"]
            elif case == "extra":
                value["jobs"]["native-release-delivery"] = value["jobs"]["source"]
            elif case == "name":
                value["jobs"]["protocol"]["name"] = "wrong"
            elif case == "permissions":
                value["permissions"] = "write-all"
            elif case == "write-job":
                value["jobs"]["protocol"]["permissions"] = {"contents": "write"}
            elif case == "publisher":
                value["jobs"]["protocol"]["steps"] = [{"run": "python scripts/native_release_github.py"}]
            else:
                value["jobs"]["protocol"]["steps"] = []
            with self.subTest(case=case), self.assertRaises(ValueError):
                validate_app_workflow_yaml(json.dumps(value).encode())


    def test_only_exact_source_and_ui_uploads_with_historical_local_native_tests(self):
        value = gate_workflow()
        ui = {"uses": "actions/upload-artifact@v4", "with": {
            "name": "usability-review", "path": "ui-review/*.png", "retention-days": 7}}
        source = {"uses": "actions/upload-artifact@v4", "with": {
            "name": "source-checkout", "path": "source-evidence/*", "retention-days": 1,
            "if-no-files-found": "error"}}
        value["jobs"]["browser"]["steps"].append(ui)
        value["jobs"]["source"]["steps"].append(source)
        value["jobs"]["mobile-webkit"]["steps"].append({"run":
            "python scripts/build_native_marketplace_zip.py --ref ARCHIVED --output-dir native-package\n"
            "python scripts/test_native_marketplace_upgrade_core.py --asset native-package/pilotsuite-native.zip"})
        self.assertEqual(validate_app_workflow_yaml(json.dumps(value).encode()), CHECKS)
        native = {"uses": "actions/upload-artifact@v4", "with": {
            "name": "pilotsuite-native-installable",
            "path": "native-package/pilotsuite-native.zip\nnative-package/pilotsuite-native-receipt.json",
            "retention-days": 7, "if-no-files-found": "error"}}
        for job, upload in [
            ("mobile-webkit", native), ("mobile-webkit", {**native, "with": {**native["with"], "name": "source-checkout"}}),
            ("browser", {**ui, "with": {**ui["with"], "path": "ui-review/*.png\nnative-package/*"}}),
            ("source", {**source, "with": {**source["with"], "path": "**/*"}}),
            ("source", {**source, "with": {**source["with"], "path": "${{ env.EVIDENCE_PATH }}"}}),
            ("source", {**source, "uses": "Actions/Upload-Artifact@v4"}),
            ("source", {**source, "with": {**source["with"], "retention-days": True}}),
            ("browser", {**ui, "uses": "actions/upload-artifact@v5"}),
            ("browser", {**ui, "uses": "actions/upload-artifact"}),
            ("browser", ui),
        ]:
            with self.subTest(job=job, artifact=upload):
                bad = copy.deepcopy(value)
                # Replacements also fail, not merely duplicate admissions.
                if job in ("browser", "source") and upload != ui:
                    bad["jobs"][job]["steps"][-1] = upload
                else:
                    bad["jobs"][job]["steps"].append(upload)
                with self.assertRaisesRegex(ValueError, "unreviewed artifact upload"):
                    validate_app_workflow_yaml(json.dumps(bad).encode())

    def test_workflow_yaml12_quoted_on_duplicate_is_rejected(self):
        import yaml
        raw = (Path(__file__).resolve().parents[1] / ".github/workflows/ci.yml").read_bytes()
        duplicate = raw + b'\n"on":\n  workflow_dispatch:\n'
        before = yaml.safe_load(b"on: yes\n")
        # Current mixed-source transition still uploads a native installable.
        # This actual workflow must fail App-only evidence until that delivery
        # path retires; the YAML duplicate checks remain independent.
        if b"pilotsuite-native-installable" in raw:
            with self.assertRaisesRegex(ValueError, "unreviewed artifact upload"):
                validate_app_workflow_yaml(raw)
        else:
            self.assertEqual(validate_app_workflow_yaml(raw), CHECKS)
        with self.assertRaisesRegex(ValueError, "duplicate or invalid workflow key"):
            validate_app_workflow_yaml(duplicate)
        for key in (b"true", b"false", b"123", b"null"):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "duplicate or invalid workflow key"):
                validate_app_workflow_yaml(raw + b"\n" + key + b": invalid\n")
        # No global mutation of PyYAML's historical SafeLoader resolver.
        self.assertEqual(yaml.safe_load(b"on: yes\n"), before)

    def test_duplicate_and_alias_workflow_cannot_hide_jobs(self):
        raw = json.dumps(gate_workflow()).encode()
        duplicate = raw[:-1] + b', "jobs": {}}'
        for value in (duplicate, b"jobs: &jobs {}\nother: *jobs\n", b"jobs: !!python/object/apply:os.system ['false']\n"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_app_workflow_yaml(value)


if __name__ == "__main__":
    unittest.main()

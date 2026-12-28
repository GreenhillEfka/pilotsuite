"""Offline-only private App source export checks; no Docker, HA or publication."""
from hashlib import sha256
import io
import json
from pathlib import Path
import sys
import types
import tarfile
import unittest
from unittest.mock import patch

import build_app_private_lab_source_artifact as artifact

COMMIT, TREE, APP = "1" * 40, "2" * 40, "3" * 40
VERSION = "0.1.0-alpha.145"
ROOT = Path("/inert-app-source")


def test_members():
    source = {"pilotsuite/" + name: name.encode() for name in artifact.TOP_FILES}
    for directory in artifact.TOP_DIRS:
        source["pilotsuite/" + directory + "/source.txt"] = directory.encode()
    source.update({name: name.encode() for name in artifact.START_INPUTS})
    source.update({
        "pilotsuite/config.yaml": b"version: 0.1.0-alpha.145\n",
        "pilotsuite/Dockerfile": b'ARG BUILD_VERSION="0.1.0-alpha.145"\n',
        "pilotsuite/DOCS.md": b"- Release: `0.1.0-alpha.145`\n",
        "pilotsuite/CHANGELOG.md": b"## [0.1.0-alpha.145] - 2026-12-27\n",
        artifact.PACKAGE + "__init__.py": b'VERSION = "0.1.0-alpha.145"\n',
    })
    return {name: ("100755" if name.endswith("/run.sh") else "100644",
                   artifact.blob_id(value), value) for name, value in source.items()}


def rows(members):
    return b"".join((mode + " blob " + oid + "\t" + name + "\0").encode("ascii")
                    for name, (mode, oid, _) in sorted(members.items()))


def inert_git(members):
    version = VERSION.encode("ascii") + b"\n"
    blob = artifact.blob_id(version)
    objects = {oid: content for _, oid, content in members.values()}
    objects[blob] = version

    def git(root, *args, data=None):
        assert root == ROOT
        fixed = {
            ("rev-parse", "--show-object-format"): b"sha1\n",
            ("rev-parse", "--verify", COMMIT + "^{commit}"): (COMMIT + "\n").encode(),
            ("rev-parse", "--verify", COMMIT + "^{tree}"): (TREE + "\n").encode(),
            ("ls-tree", COMMIT, "--", "pilotsuite"): f"040000 tree {APP}\tpilotsuite\n".encode(),
            ("ls-tree", "-rz", "--full-tree", COMMIT, "--", "pilotsuite"): rows(members),
            ("ls-tree", COMMIT, "--", "VERSION"): f"100644 blob {blob}\tVERSION\n".encode(),
        }
        if args == ("cat-file", "--batch"):
            return b"".join(f"{oid} blob {len(objects[oid])}\n".encode() + objects[oid] + b"\n"
                            for oid in data.decode().splitlines())
        return fixed[args]

    return git


class AppLabSource(unittest.TestCase):
    def test_exact_source_members_only_regular_git_objects(self):
        members = test_members()
        with patch.object(artifact, "git", side_effect=inert_git(members)) as read:
            self.assertEqual(artifact.source_members(ROOT, COMMIT, TREE, APP, VERSION), members)
        self.assertEqual(len([call for call in read.call_args_list if call.args[1] == "cat-file"]), 1)
        self.assertNotIn("VERSION", members)
        self.assertNotIn("custom_components/pilotsuite_single_action/manifest.json", members)

    def test_exact_identifiers_and_versions(self):
        with patch.object(artifact, "git", side_effect=inert_git(test_members())) as read:
            for commit, tree, app, version in (
                    ("HEAD", TREE, APP, VERSION), ("0" * 40, TREE, APP, VERSION),
                    (COMMIT, "2" * 10, APP, VERSION), (COMMIT, TREE, APP, "latest")):
                with self.subTest(commit=commit, tree=tree, app=app, version=version):
                    with self.assertRaises(ValueError):
                        artifact.source_members(ROOT, commit, tree, app, version)
            read.assert_not_called()
            for tree, app, version in (("9" * 40, APP, VERSION), (TREE, "9" * 40, VERSION),
                                      (TREE, APP, "0.1.0-alpha.146")):
                with self.assertRaises(ValueError):
                    artifact.source_members(ROOT, COMMIT, tree, app, version)

    def test_version_markers_and_executable_entrypoint(self):
        for name, mode, content in (
            ("pilotsuite/config.yaml", "100644", b"version: 0.1.0-alpha.144\n"),
            ("pilotsuite/DOCS.md", "100644", b"- Release: `0.1.0-alpha.145`\n- Release: `0.1.0-alpha.145`\n"),
            ("pilotsuite/run.sh", "100644", b"shell"),
        ):
            members = test_members()
            members[name] = (mode, artifact.blob_id(content), content)
            with self.subTest(name=name), patch.object(artifact, "git", side_effect=inert_git(members)):
                with self.assertRaises(ValueError):
                    artifact.source_members(ROOT, COMMIT, TREE, APP, VERSION)

    def test_no_native_archive_traversal_links_or_case_aliases(self):
        valid = rows(test_members())
        oid = "4" * 40
        for mode, kind, path in (
            ("120000", "blob", "pilotsuite/pilotsuite/link"),
            ("160000", "commit", "pilotsuite/pilotsuite/module"),
            ("100644", "blob", "pilotsuite/pilotsuite/../native"),
            ("100644", "blob", "custom_components/pilotsuite_single_action/manifest.json"),
            ("100644", "blob", "pilotsuite/pilotsuite/custom_components/native/manifest.json"),
            ("100644", "blob", "pilotsuite/pilotsuite/HACS.json"),
            ("100644", "blob", "pilotsuite/pilotsuite/source.TXT"),
            ("100644", "blob", "pilotsuite/Tests/x"),
            ("100644", "blob", "pilotsuite/.dockerignore"),
            ("100644", "blob", "pilotsuite/extra.zip"),
            ("100644", "blob", "pilotsuite/pilotsuite/native-package.ZIP"),
            ("100644", "blob", "pilotsuite/config.yaml"),
        ):
            with self.subTest(path=path, mode=mode):
                with self.assertRaises(ValueError):
                    artifact.tree_rows(valid + f"{mode} {kind} {oid}\t{path}\0".encode())
        with self.assertRaises(ValueError):
            artifact.tree_rows(valid[:-1])
        for missing in ("pilotsuite/model-bundle/source.txt", artifact.PACKAGE + "app.py"):
            broken = test_members()
            if missing.endswith("source.txt"):
                broken = {k: v for k, v in broken.items() if not k.startswith("pilotsuite/model-bundle/")}
            else:
                del broken[missing]
            with self.assertRaises(ValueError):
                artifact.tree_rows(rows(broken))

    def test_blob_exactness(self):
        content = b"exact source\0\n"
        oid = artifact.blob_id(content)
        exact = f"{oid} blob {len(content)}\n".encode() + content + b"\n"
        with patch.object(artifact, "git", return_value=exact):
            self.assertEqual(artifact.read_blobs(ROOT, [oid]), {oid: content})
        for bad in (exact[:-1], exact + b"unexpected", exact.replace(b"exact", b"other"),
                    f"{oid} missing\n".encode()):
            with self.subTest(bad=bad), patch.object(artifact, "git", return_value=bad):
                with self.assertRaises(ValueError):
                    artifact.read_blobs(ROOT, [oid])

    def test_metadata_missing_or_unreviewed_checker_blocks_before_archive(self):
        members = test_members()
        with patch.object(artifact, "source_members", return_value=members), patch.object(
                artifact, "archive_bytes") as archive, patch.object(artifact, "git") as read:
            with self.assertRaisesRegex(ValueError, "metadata missing"):
                artifact.prepare_app_lab_source(ROOT, COMMIT, TREE, APP, VERSION)
            archive.assert_not_called()
            read.assert_not_called()
        members[artifact.METADATA] = ("100644", artifact.blob_id(b"{}"), b"{}")
        with patch.object(artifact, "git", return_value=b""):
            with self.assertRaisesRegex(ValueError, "review and integrate|Review and integrate"):
                artifact.check_asset_identity(ROOT, COMMIT, members, VERSION)

    def test_source_export_and_verify_exact_archive_bytes(self):
        # This isolates the archive layer, not a positive final asset-identity
        # proof. The actual canonical metadata checker is required separately.
        members = test_members()
        with patch.object(artifact, "source_members", return_value=members), patch.object(
                artifact, "check_asset_identity", return_value="a" * 64) as identity:
            first = artifact.prepare_app_lab_source(ROOT, COMMIT, TREE, APP, VERSION)
            second = artifact.prepare_app_lab_source(ROOT, COMMIT, TREE, APP, VERSION)
            self.assertEqual(first, second)
            self.assertTrue(artifact.verify_app_lab_source(first, ROOT, COMMIT, TREE, APP, VERSION))
            self.assertFalse(artifact.verify_app_lab_source(first + b"x", ROOT, COMMIT, TREE, APP, VERSION))
            self.assertFalse(artifact.verify_app_lab_source(first[:-1], ROOT, COMMIT, TREE, APP, VERSION))
            self.assertFalse(artifact.verify_app_lab_source(b"malformed tar", ROOT, COMMIT, TREE, APP, VERSION))
            self.assertEqual(identity.call_count, 6)
        with tarfile.open(fileobj=io.BytesIO(first), mode="r:") as tar:
            info = tar.getmembers()
            self.assertEqual({row.name for row in info}, set(members) | {artifact.RECEIPT})
            self.assertEqual(len(info), len(members) + 1)
            for row in info:
                self.assertTrue(row.isfile())
                self.assertEqual((row.uid, row.gid, row.mtime, row.uname, row.gname), (0, 0, 0, "", ""))
                if row.name in members:
                    mode, _, content = members[row.name]
                    self.assertEqual(row.mode, int(mode[-3:], 8))
                    self.assertEqual(tar.extractfile(row).read(), content)
            receipt = json.loads(tar.extractfile(artifact.RECEIPT).read())
        self.assertEqual(receipt["members"], [
            {"path": name, "mode": mode, "blob": oid, "bytes": len(content), "sha256": sha256(content).hexdigest()}
            for name, (mode, oid, content) in sorted(members.items())])
        self.assertEqual((receipt["source_commit"], receipt["source_tree"], receipt["app_tree"], receipt["app_version"]),
                         (COMMIT, TREE, APP, VERSION))
        self.assertEqual((receipt["platform"], receipt["build_context"]), ("linux/amd64", "pilotsuite"))
        for key in ("native_package_included", "image_built", "supervisor_proof", "runtime_proof",
                    "publication_authorized", "deployment_authorized"):
            self.assertIs(receipt[key], False)

    def test_stale_metadata_never_reaches_archive(self):
        with patch.object(artifact, "source_members", return_value=test_members()), patch.object(
                artifact, "check_asset_identity", side_effect=ValueError("Stale App-owned asset metadata")), patch.object(
                artifact, "archive_bytes") as archive:
            with self.assertRaisesRegex(ValueError, "Stale App-owned"):
                artifact.prepare_app_lab_source(ROOT, COMMIT, TREE, APP, VERSION)
            archive.assert_not_called()

    def test_exact_checker_code_not_cached_or_locally_reopened(self):
        # Tiny explicitly pinned source fixtures exercise the production
        # exact-code boundary; the real reviewed V2 checker is replayed separately.
        helper_path = "scripts/app_panel_identity.py"
        sync_path = "scripts/sync_app_panel_assets.py"
        helper = b"""def reviewed_panel_manifest(raw):
    assert raw == b'fixture manifest'
    return {'PANEL_ASSETS': {}, 'PANEL_DATA_ASSETS': {}, 'PANEL_DATA_SHA256': {}}
"""
        sync = b"""raise AssertionError('top-level sync script must not execute')
def app_panel_asset_identity(records, classic): return 'fixture'
def app_panel_generation(records): return {'version': '0.1.0-alpha.145'}
def app_workspace_asset_contract(source): return ()
def app_web_asset_metadata(records, workspace):
    assert records == {'index.html': b'fixture'} and workspace == b'fixture workspace'
    return b'{\"app_panel_generation\":{\"version\":\"0.1.0-alpha.145\"},\"fixture\":true}\\n'
def verify_app_web_asset_metadata(metadata, records, workspace): return metadata == app_web_asset_metadata(records, workspace)
"""
        tools = {helper_path: helper, sync_path: sync}
        pins = {path: (artifact.blob_id(raw), sha256(raw).hexdigest()) for path, raw in tools.items()}
        expected = b'{"app_panel_generation":{"version":"0.1.0-alpha.145"},"fixture":true}\n'
        forged = b'{"app_panel_generation":{"version":"0.1.0-alpha.145"}}\n'
        members = test_members()

        def set_member(path, content):
            members[path] = ("100644", artifact.blob_id(content), content)

        set_member(artifact.PACKAGE + "panel_assets.py", b"fixture manifest")
        set_member(artifact.PACKAGE + "workspace_api.py", b"fixture workspace")
        set_member(artifact.PACKAGE + "web/index.html", b"fixture")
        set_member(artifact.METADATA, forged)
        cache = types.ModuleType("sync_app_panel_assets")
        cache.__file__ = str(ROOT / sync_path)
        cache.app_web_asset_metadata = lambda *args: forged
        stale_helper = types.ModuleType("app_panel_identity")
        stale_helper.__file__ = str(ROOT / helper_path)
        stale_helper.reviewed_panel_manifest = lambda raw: {}
        objects = {oid: tools[path] for path, (oid, _) in pins.items()}

        def git(root, *args, data=None):
            self.assertEqual(root, ROOT)
            if args == ("cat-file", "--batch"):
                return b"".join(f"{oid} blob {len(objects[oid])}\n".encode() + objects[oid] + b"\n"
                                for oid in data.decode().splitlines())
            self.assertEqual(args[:3], ("ls-tree", COMMIT, "--"))
            path = args[3]
            return f"100644 blob {pins[path][0]}\t{path}\n".encode()

        with patch.object(artifact, "IDENTITY_TOOLS", pins), patch.object(
                artifact, "git", side_effect=git), patch.dict(
                sys.modules, {"sync_app_panel_assets": cache, "app_panel_identity": stale_helper}), patch.object(
                Path, "read_bytes", side_effect=AssertionError("checker source must not reopen local paths")):
            with self.assertRaisesRegex(ValueError, "Stale App-owned asset metadata"):
                artifact.check_asset_identity(ROOT, COMMIT, members, VERSION)
            set_member(artifact.METADATA, expected)
            self.assertEqual(artifact.check_asset_identity(ROOT, COMMIT, members, VERSION), sha256(expected).hexdigest())
            # Even a caller bypassing the object transport cannot execute a
            # modified helper, a changed checker or an extra tool.
            for changed in ({**tools, helper_path: b"raise AssertionError('unreviewed')"},
                            {**tools, sync_path: sync + b"\n"},
                            {**tools, "extra.py": b"raise AssertionError('unreviewed')"}):
                with self.assertRaises(ValueError):
                    artifact.canonical_committed_metadata(changed, b"fixture manifest", {}, b"fixture workspace")


if __name__ == "__main__":
    unittest.main()

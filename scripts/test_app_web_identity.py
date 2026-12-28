"""Finite no-follow App identity checks; in-memory filesystem only."""
import errno
import hashlib
import os
from pathlib import Path
import runpy
import stat
from types import SimpleNamespace
import unittest
from unittest.mock import patch

HELPER = runpy.run_path(str(Path(__file__).with_name("app_panel_identity.py")))

ROOT = "/reviewed"
PK = ROOT + "/pilotsuite/pilotsuite"
M = PK + "/panel_assets.py"
WP = PK + "/web"
DATA = b"fixture-data"
MANIFEST = (
    "PANEL_ASSETS = {'zone-v27.js': 'zone.js'}\n"
    "PANEL_DATA_ASSETS = {'atlas.bin': 'atlas.bin'}\n"
    "PANEL_DATA_SHA256 = {'atlas.bin': '%s'}\n" % hashlib.sha256(DATA).hexdigest()).encode()


class ModelFS:
    """The prior manifest/ancestor race model, with the new FD API."""
    def __init__(self, mode="ordinary"):
        self.mode = mode
        self.files, self.fd = {}, {}
        self.serial = 10
        self.changes = 0
        self.opens = []
        self.reads = []
        for path in ("/", ROOT, ROOT + "/pilotsuite", PK, WP, WP + "/app-panel"):
            self.insert(path, stat.S_IFDIR | 0o700, b"")
        self.insert(M, stat.S_IFREG | 0o600, MANIFEST)
        for name, value in {
            "workspace_api.py": b"ASSETS = ()\n",
            "__init__.py": b'VERSION = "0.1.0-alpha.145"\n',
            "app_asset_identity.json": b"fixture\n",
            "web/app-panel/zone-v27.js": b"zone",
            "web/app-panel/atlas.bin": DATA,
            "web/workspace-model.js": b"model",
        }.items():
            self.insert(PK + "/" + name, stat.S_IFREG | 0o600, value)
        if mode == "pre-replace":
            self.change("wrong")
        if mode == "pre-symlink":
            self.change("link")

    def insert(self, path, mode, content):
        self.serial += 1
        self.files[path] = SimpleNamespace(st_dev=39, st_ino=self.serial, st_mode=mode,
            st_size=len(content), st_mtime_ns=1, st_ctime_ns=1, st_nlink=1, content=content)

    def touch(self, path):
        self.files[path].st_mtime_ns += 1
        self.files[path].st_ctime_ns += 1

    def change(self, kind):
        self.changes += 1
        if kind in ("link", "wrong", "same-bytes"):
            self.touch(PK)
            mode = stat.S_IFLNK | 0o777 if kind == "link" else stat.S_IFREG | 0o600
            self.insert(M, mode, b"raise SystemExit(0)\n" if kind == "wrong" else MANIFEST)
        elif kind == "ancestor":
            self.touch(ROOT)
            self.insert(ROOT + "/pilotsuite", stat.S_IFLNK | 0o777, b"")
        elif kind == "ancestor-restored":
            self.touch(ROOT)
            self.touch(ROOT + "/pilotsuite")
        elif kind == "file-same-bytes":
            self.touch(WP)
            self.insert(WP + "/workspace-model.js", stat.S_IFREG | 0o600, b"model")
        elif kind == "metadata-same-bytes":
            self.touch(PK)
            self.insert(PK + "/app_asset_identity.json", stat.S_IFREG | 0o600, b"fixture\n")
        else:
            raise AssertionError(kind)

    def path(self, name, dir_fd):
        if dir_fd is None:
            return str(name)
        return self.fd[dir_fd][0].rstrip("/") + "/" + str(name)

    def stat(self, name, *, dir_fd=None, follow_symlinks=True):
        self.assert_no_follow(follow_symlinks)
        path = self.path(name, dir_fd)
        r = self.files[path]
        value = SimpleNamespace(**vars(r))
        if path == M and self.mode == "late-symlink" and not self.changes:
            self.change("link")
        return value

    @staticmethod
    def assert_no_follow(follow):
        if follow:
            raise AssertionError("Unexpected following stat")

    def open(self, name, flags, *, dir_fd=None):
        path = self.path(name, dir_fd)
        assert flags & os.O_NOFOLLOW and flags & os.O_NONBLOCK and flags & os.O_CLOEXEC
        assert (dir_fd is None) == (path == "/")
        r = self.files[path]
        if stat.S_ISLNK(r.st_mode):
            raise OSError(errno.ELOOP, "no-follow")
        if flags & os.O_DIRECTORY and not stat.S_ISDIR(r.st_mode):
            raise OSError(errno.ENOTDIR, "directory")
        self.serial += 1
        self.fd[self.serial] = (path, r)
        self.opens.append((path, flags))
        return self.serial

    def close(self, fd):
        del self.fd[fd]

    def fstat(self, fd):
        return SimpleNamespace(**vars(self.fd[fd][1]))

    def pread(self, fd, n, offset):
        path, r = self.fd[fd]
        self.reads.append((path, n, offset))
        value = r.content[offset:offset+n]
        if path == M and self.mode == "late-replace" and not self.changes:
            self.change("wrong")
        return value

    def listdir(self, fd):
        path = self.fd[fd][0].rstrip("/") + "/"
        return sorted(p[len(path):] for p in self.files
                      if p.startswith(path) and p != path and "/" not in p[len(path):])

    def context(self):
        return patch.multiple(os, open=self.open, stat=self.stat, fstat=self.fstat,
                              pread=self.pread, listdir=self.listdir, close=self.close)


class AppWebIdentityRaceTests(unittest.TestCase):
    def load(self, fs):
        item = HELPER["read_regular_app_asset_snapshot"](Path(M))
        self.assertEqual(HELPER["reviewed_panel_manifest"](item[0])["PANEL_ASSETS"],
                         {"zone-v27.js": "zone.js"})
        return item

    def test_literal_manifest_is_not_executable_or_ambiguous(self):
        self.assertEqual(HELPER["reviewed_panel_manifest"](MANIFEST)["PANEL_DATA_SHA256"],
                         {"atlas.bin": hashlib.sha256(DATA).hexdigest()})
        for raw in (MANIFEST + b"raise SystemExit(0)\n",
                    MANIFEST.replace(b"'zone-v27.js': 'zone.js'", b"'zone-v27.js': 'one.js', 'zone-v27.js': 'zone.js'"),
                    MANIFEST.replace(b"'zone.js'", b"'../zone.js'")):
            with self.subTest(raw=raw):
                with self.assertRaises((ValueError, SyntaxError)):
                    HELPER["reviewed_panel_manifest"](raw)

    def test_prior_manifest_read_races_all_deny(self):
        for mode in ("ordinary", "pre-replace", "pre-symlink", "late-symlink", "late-replace"):
            with self.subTest(mode=mode):
                fs = ModelFS(mode)
                with fs.context():
                    if mode == "ordinary":
                        self.load(fs)
                    else:
                        with self.assertRaises((ValueError, OSError)):
                            self.load(fs)
                self.assertEqual(fs.fd, {})
                self.assertEqual(fs.changes, int(mode != "ordinary"))

    def test_bracketed_scan_manifest_and_ancestor_races_all_deny(self):
        for mode in ("ordinary", "same-bytes", "link", "ancestor", "ancestor-restored",
                     "file-same-bytes", "metadata-same-bytes"):
            with self.subTest(mode=mode):
                fs = ModelFS()
                with fs.context():
                    loaded = self.load(fs)
                    def compute(docs, web):
                        self.assertEqual(docs["panel_assets.py"], MANIFEST)
                        self.assertEqual(web["app-panel/atlas.bin"], DATA)
                        if mode != "ordinary":
                            fs.change(mode)
                        return len(web)
                    if mode == "ordinary":
                        self.assertEqual(HELPER["stable_app_identity_snapshot"](
                            Path(PK), loaded, compute, check_metadata=True), 3)
                        self.assertGreaterEqual(sum(p == M and offset == 0 for p,n,offset in fs.reads), 4)
                    else:
                        with self.assertRaises((ValueError, OSError)):
                            HELPER["stable_app_identity_snapshot"](Path(PK), loaded, compute, check_metadata=True)
                self.assertEqual(fs.fd, {})
                self.assertEqual(fs.changes, int(mode != "ordinary"))

    def test_replaced_web_entry_and_symlink_are_not_regular_files(self):
        fs = ModelFS()
        fs.insert(WP + "/unlisted.js", stat.S_IFLNK | 0o777, b"foreign")
        with fs.context(), self.assertRaises((ValueError, OSError)):
            HELPER["read_app_web_assets"](Path(WP))
        self.assertEqual(fs.fd, {})
        fs = ModelFS()
        with fs.context():
            self.assertEqual(HELPER["read_app_web_assets"](Path(WP))["workspace-model.js"], b"model")
        self.assertEqual(fs.fd, {})


class CurrentAppOwnedPanelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sync = runpy.run_path(str(Path(__file__).with_name("sync_app_panel_assets.py")))
        cls.package = cls.sync["package"]
        cls.records = HELPER["read_app_web_assets"](cls.package / "web")
        cls.workspace = HELPER["read_regular_app_asset"](cls.package / "workspace_api.py")
        cls.glyphs = HELPER["read_regular_app_asset"](cls.sync["root"] / "scripts/entity_glyphs_shared.js")
        cls.metadata = HELPER["read_regular_app_asset"](cls.package / "app_asset_identity.json")
        cls.version = cls.sync["app_panel_generation"](cls.records)["version"]

    def prepare(self, records=None, workspace=None, glyphs=None, version=None):
        # Pure current App source functions have no native filesystem input.
        with patch.object(Path, "read_bytes", side_effect=AssertionError("Unexpected source read")), patch.object(
                Path, "write_bytes", side_effect=AssertionError("Unexpected source mutation")):
            return self.sync["prepare_app_owned_panel"](
                self.records if records is None else records, self.workspace if workspace is None else workspace,
                self.glyphs if glyphs is None else glyphs, self.version if version is None else version)

    @staticmethod
    def changed_pair(records, names, old, new):
        result = dict(records)
        for name in names:
            assert result[name].count(old) == 1
            result[name] = result[name].replace(old, new)
        return result

    def test_exact_frozen_app_current_pair_and_full_web_metadata(self):
        proposed, metadata = self.prepare()
        self.assertEqual(proposed, self.records)
        self.assertEqual(metadata, self.metadata)
        self.assertEqual(len(proposed), 137)
        self.assertTrue(self.sync["verify_app_web_asset_metadata"](metadata, proposed, self.workspace))

    def test_deliberate_app_pair_change_regenerates_only_two_own_markers_and_exact_metadata(self):
        import json
        marker = b"// BEGIN SHARED STYX LOCAL MOUNT\n"
        changed = self.changed_pair(self.records, self.sync["APP_STYX_PAIR"], marker, marker + b"// App-only source witness\n")
        # The old current digest verifier rightly rejects stale App stamps;
        # no native quote or native source is consulted by the new producer.
        with self.assertRaises(ValueError):
            self.sync["app_web_asset_metadata"](changed, self.workspace)
        proposed, metadata = self.prepare(records=changed)
        self.assertEqual(set(name for name in proposed if proposed[name] != changed[name]), set(self.sync["APP_PANEL_BUILD_PATHS"]))
        self.assertNotEqual(metadata, self.metadata)
        self.assertEqual(len(json.loads(metadata)["files"]), 137)
        self.assertTrue(self.sync["verify_app_web_asset_metadata"](metadata, proposed, self.workspace))
        self.assertEqual(self.prepare(records=proposed), (proposed, metadata))
        for name in self.sync["APP_PANEL_BUILD_PATHS"]:
            import re
            marker = re.compile(rb"^ *const PS_NATIVE_BUILD=.*?;$", re.M)
            self.assertEqual(marker.findall(changed[name]), marker.findall(proposed[name]))
        self.assertEqual(changed[self.sync["APP_STYX_PAIR"][1]], proposed[self.sync["APP_STYX_PAIR"][1]])

    def test_divergent_app_pair_glyph_theme_alias_data_classic_and_workspace_fail_before_stamping(self):
        s, r = self.sync, self.records
        def one(name, old, new): return self.changed_pair(r, (name,), old, new)
        styx = b"// BEGIN SHARED STYX LOCAL MOUNT\n"
        glyph = b"// BEGIN SHARED ENTITY GLYPHS\n"
        config = b"/* BEGIN GENERATED STANDALONE THEME "
        examples = [
            one(s["APP_STYX_PAIR"][0], styx, styx + b"// divergent\n"),
            one(s["APP_STYX_PAIR"][1], styx, styx + styx),
            one(s["APP_GLYPH_PAIR"][1], glyph, glyph + b"// divergent\n"),
            one("styles.css", config, b"/* REMOVED GENERATED STANDALONE THEME "),
            one("workspace.css", b"/* END PILOT_THEME_TOKENS */", b".unprojected{color:red}\n/* END PILOT_THEME_TOKENS */"),
            one("app-panel/zone-v27.js", b"const PILOT_WORKSPACE_THEME=`", b"const PILOT_WORKSPACE_THEME=`/* wrong */"),
            {**r, s["APP_SCENE_ALIAS"][0]: r[s["APP_SCENE_ALIAS"][0]] + b"\n// divergent"},
            {**r, "app-panel/brain-anatomy-attribution-v1.txt": r["app-panel/brain-anatomy-attribution-v1.txt"] + b"x"},
            {**r, "brain-scene.js": r["brain-scene.js"] + b"\n// divergent"},
            {**r, "app-panel/unlisted.js": b"unlisted"},
            {name: raw for name, raw in r.items() if name != "app-panel/zone-v27.js"},
            {**r, "stock-unregistered.js": b"unlisted"}]
        # Previously a rehashed divergent Styx pair could still satisfy the
        # bare App metadata checksum. The current source contract is stronger.
        old = HELPER["regenerate_app_panel_markers"](examples[0], self.version)
        self.assertTrue(s["app_web_asset_metadata"](old, self.workspace))
        for index, records in enumerate(examples):
            with self.subTest(index=index), self.assertRaises((ValueError, KeyError)):
                self.prepare(records=records)
        with self.assertRaises(ValueError):
            self.prepare(glyphs=self.glyphs + b"// divergent")
        with self.assertRaises(ValueError):
            self.prepare(workspace=self.workspace + b"\nASSETS = ()\n")

    def test_own_marker_split_duplicate_and_fabricated_equal_legacy_reference_fail_closed(self):
        import re
        s, r = self.sync, self.records
        name = s["APP_PANEL_BUILD_PATHS"][0]
        marker = s["APP_PANEL_BUILD_MARKER"].search(r[name])
        split = self.changed_pair(r, (name,), marker[0], marker[0].replace(marker[3], b"0"*64))
        duplicate = self.changed_pair(r, (name,), marker[0], marker[0] + b"\n" + marker[0])
        legacy = re.search(rb"^ *const PS_NATIVE_BUILD=.*?;$", r[name], re.M)[0].lstrip(b" ")
        fake = legacy.replace(b'"version":"0.1.17"', b'"version":"0.1.18"')
        self.assertNotEqual(legacy, fake)
        wrong_single = self.changed_pair(r, (name,), legacy, fake)
        wrong_both = self.changed_pair(r, s["APP_PANEL_BUILD_PATHS"], legacy, fake)
        for case in (split, duplicate, wrong_single, wrong_both):
            with self.assertRaises(ValueError):
                self.prepare(records=case)
        with self.assertRaises(ValueError):
            self.prepare(version="not-a-version")
        next_version = "0.1.0-alpha." + str(int(self.version.rsplit(".", 1)[1]) + 1)
        proposed, metadata = self.prepare(version=next_version)
        self.assertEqual(set(name for name in proposed if proposed[name] != r[name]), set(s["APP_PANEL_BUILD_PATHS"]))
        self.assertEqual(s["app_panel_generation"](proposed)["version"], next_version)
        self.assertTrue(s["verify_app_web_asset_metadata"](metadata, proposed, self.workspace))

    def test_producer_rejects_non_marker_rewrite_even_if_both_mirror_bodies_agree(self):
        real = HELPER["regenerate_app_panel_markers"]
        def malicious(records, version):
            changed = self.changed_pair(records, self.sync["APP_STYX_PAIR"], b"// BEGIN SHARED STYX LOCAL MOUNT\n",
                b"// BEGIN SHARED STYX LOCAL MOUNT\n// unexpected rewrite\n")
            return real(changed, version)
        namespace = self.sync["prepare_app_owned_panel"].__globals__
        with patch.dict(namespace["_app_identity"], {"regenerate_app_panel_markers": malicious}):
            with self.assertRaisesRegex(ValueError, "non-marker byte"):
                self.prepare()

    def test_current_snapshot_requires_exact_store_version_and_stable_glyph_config_sources(self):
        namespace = self.sync["app_owned_panel_snapshot"].__globals__
        helper = namespace["_app_identity"]
        actual_snapshot, actual_scan = helper["read_regular_app_asset_snapshot"], helper["stable_app_identity_snapshot"]
        glyph_path = self.sync["root"] / "scripts/entity_glyphs_shared.js"
        config_path = self.sync["root"] / "pilotsuite/config.yaml"
        for target in (glyph_path, config_path):
            hits = 0
            def replaced(path):
                nonlocal hits
                raw, stamp = actual_snapshot(path)
                if path == target:
                    hits += 1
                    if hits == 2:
                        stamp = ("observed replacement",)
                return raw, stamp
            with patch.dict(helper, {"read_regular_app_asset_snapshot": replaced}):
                with self.assertRaisesRegex(ValueError, "Replaced App glyph or Store version"):
                    self.sync["app_owned_panel_snapshot"](check=True)
            self.assertEqual(hits, 2)
        def wrong_store(path):
            raw, stamp = actual_snapshot(path)
            if path == config_path:
                raw = raw.replace(b"version: " + self.version.encode(), b"version: 0.1.0-alpha.999")
            return raw, stamp
        with patch.dict(helper, {"read_regular_app_asset_snapshot": wrong_store, "stable_app_identity_snapshot": actual_scan}):
            with self.assertRaisesRegex(ValueError, "package/Store version mismatch"):
                self.sync["app_owned_panel_snapshot"](check=False)


if __name__ == "__main__":
    unittest.main()

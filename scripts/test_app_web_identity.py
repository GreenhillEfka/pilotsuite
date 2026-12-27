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


if __name__ == "__main__":
    unittest.main()

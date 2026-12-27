"""Reviewed native ZIP and source identity use the same exact inventory."""
import io
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
import zipfile


ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"
GEN = runpy.run_path(str(SCRIPTS / "sync_native_build_identity.py"))
MEMBERS = GEN["MEMBERS"]
PACKAGE = Path(MEMBERS["PREFIX"])
BUILDER = runpy.run_path(str(SCRIPTS / "build_native_marketplace_zip.py"))["build"]


class NativeBuildIdentityTests(unittest.TestCase):
    def setUp(self):
        self.records = MEMBERS["collect_worktree"](ROOT)
        self.marker = GEN["source_stamps"](self.records)[1]

    def test_exact_frontend_bytes_stamp_and_deterministic_order(self):
        altered = dict(self.records)
        altered["zone_media_detail.js"] += b"\n// An amended reviewed media presentation.\n"
        self.assertNotEqual(GEN["source_stamps"](altered)[1], self.marker)
        self.assertEqual(GEN["source_stamps"](dict(reversed(list(altered.items())))),
                         GEN["source_stamps"](altered))
        frontend = GEN["frontend_identity"]
        baseline = frontend(self.records)
        for name in ("native_wiki.js", "project_wiki.json", "swagger_native/LICENSE",
                     "swagger_native/swagger-ui.css", "brain-anatomy-indices-v1.bin"):
            with self.subTest(name=name):
                self.assertNotEqual(frontend({**self.records, name: self.records[name]+b"\n"}), baseline)
        self.assertEqual(frontend({**self.records, "native.py": self.records["native.py"]+b"\n"}), baseline)
        zone = self.records["zone.js"]
        stamp = json.loads(self.marker[self.marker.index(b'{'):self.marker.rindex(b'}')+1])
        patched = GEN["replace_once"](zone, GEN["SOURCE_TUPLE"],
            GEN["marker"](stamp['version'],stamp['protocol'],stamp['backend'],'f'*64))
        self.assertEqual(frontend({**self.records, "zone.js": patched}), baseline)
        protocol=stamp['protocol']
        altered_protocol=patched.replace(f'"protocol":{protocol},'.encode(),f'"protocol":{protocol+1},'.encode(),1)
        self.assertNotEqual(frontend({**self.records, "zone.js": altered_protocol}), baseline)
        with self.assertRaisesRegex(ValueError, "unsupported historical"):
            GEN["source_stamps"](self.records, historical_commit="b"*40)

    def test_historical_inventory_remains_exact_with_new_current_member(self):
        prior = "af1d0e2ec67f8cabd668e11175ad3e2a0d51ed65"
        # The exact twenty-four source additions and reviewed atlas assets postdate this frozen 199-member
        # ref. Preserve its independently frozen name fingerprint, not a generic
        # current-minus-one-member allowance.
        later = {"native_ai_data_authority.py", "stable_private_maintenance.py", "stable_private_enrollment.py",
                 "zone_light_observation.py", "zone_energy_observation.py", "house_presence_observation.py", "house_weather_observation.py",
                 "native_scene_aftercheck.py", "native_direct_undo_timeline.py", "sensor_comparison.py", "native_sensor_comparison.py",
                 "native_departure_coverage.py", "zone_schedule_window.py", "presence_civil_hours.py",
                 "hermes_transport/__init__.py", "hermes_transport/hermes_catalog_tls.py",
                 "hermes_transport/hermes_manual_chat.py", "hermes_transport/hermes_models_contract.py",
                 "hermes_transport/hermes_native_contract.py", "native_hermes_direct.py", "native_hermes_entry.py",
                 "native_hermes_options.py", "native_panel_retirement.py", "native_workspace_retired.js"}
        later |= set(MEMBERS["REVIEWED_DATA_SHA256"]) - set(MEMBERS["HISTORICAL_REVIEWED_DATA_SHA256"])
        self.assertTrue(later <= self.records.keys())
        old = {name: content for name, content in self.records.items() if name not in later}
        self.assertEqual(MEMBERS["validate_records"](old, historical_commit=prior), old)
        for name in later:
            with self.subTest(extra=name), self.assertRaisesRegex(ValueError, "historical native package inventory differs"):
                MEMBERS["validate_records"]({**old, name: self.records[name]}, historical_commit=prior)
        with self.assertRaisesRegex(ValueError, "historical native package inventory differs"):
            MEMBERS["validate_records"](self.records, historical_commit=prior)
        with self.assertRaisesRegex(ValueError, "unsupported historical"):
            MEMBERS["validate_records"](old, historical_commit="b"*40)
        with self.assertRaisesRegex(ValueError, "missing native package members"):
            MEMBERS["validate_records"](old)

    def test_candidate_receipt_binds_pair_and_rejects_tampering(self):
        builder = BUILDER.__globals__
        commit, version, data = BUILDER("HEAD")
        evidence = builder["candidate_receipt"](commit, version, data)
        self.assertEqual(evidence["commit"], commit)
        self.assertEqual(evidence["integration_version"], version)
        self.assertEqual(evidence["members"], len(self.records))
        self.assertEqual(evidence["repository_tree"], builder["git"]("rev-parse", f"{commit}^{{tree}}").decode().strip())
        self.assertEqual(evidence["app_tree"], builder["git"]("rev-parse", f"{commit}:pilotsuite").decode().strip())
        self.assertEqual(evidence["native_tree"], builder["git"]("rev-parse", f"{commit}:{str(PACKAGE)}").decode().strip())
        self.assertEqual(evidence["evidence"], "committed_source_reproduction_only")
        self.assertFalse(evidence["deployment_authorized"])
        with tempfile.TemporaryDirectory() as temp:
            asset = Path(temp, builder["ASSET_NAME"])
            receipt = Path(temp, builder["RECEIPT_NAME"])
            asset.write_bytes(data)
            receipt.write_bytes(builder["receipt_bytes"](evidence))
            verify = builder["verify_candidate"]
            self.assertEqual(verify(asset, receipt, commit), evidence)
            # Even a plausible unchanged ZIP and a forged paired App tree must
            # not pass a release handoff. Reproduce rather than trusting JSON.
            receipt.write_bytes(builder["receipt_bytes"]({**evidence, "app_tree": "f" * 40}))
            with self.assertRaisesRegex(ValueError, "receipt differs"):
                verify(asset, receipt, commit)
            receipt.write_bytes(builder["receipt_bytes"](evidence))
            asset.write_bytes(data + b"tampered")
            with self.assertRaisesRegex(ValueError, "not byte-identical"):
                verify(asset, receipt, commit)
            with self.assertRaisesRegex(ValueError, "full candidate SHA"):
                verify(asset, receipt, "HEAD")

    def test_exact_worktree_inventory_and_regular_file_boundary(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.materialize(root)
            missing = root / PACKAGE / "zone_media_detail.js"
            missing.unlink()
            with self.assertRaisesRegex(ValueError, "missing native package members"):
                GEN["expected"](root)
            missing.symlink_to("native_brain.js")
            with self.assertRaisesRegex(ValueError, "not a regular file"):
                GEN["expected"](root)
            missing.unlink()
            missing.write_bytes(self.records["zone_media_detail.js"])
            (root / PACKAGE / "unreviewed.js").write_bytes(b"// Not in the package inventory.\n")
            with self.assertRaisesRegex(ValueError, "unlisted native package member"):
                GEN["expected"](root)

    def materialize(self, root):
        for name,value in self.records.items():
            dest = root / PACKAGE / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(value)
        brain_assets = tuple(BUILDER.__globals__["REVIEWED_APP_MODULES"]) + tuple(BUILDER.__globals__["REVIEWED_DATA_SHA256"])
        app = Path("pilotsuite/pilotsuite")
        for name in (Path("hacs.json"), GEN["APP_MODEL"], GEN["APP_ZONE"],
                     app / "__init__.py", app / "panel_assets.py", app / "web/brain-scene.js",
                     *(app / "web/app-panel" / asset for asset in brain_assets)):
            dest = root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes((ROOT / name).read_bytes())

    def test_pure_committed_native_and_app_owned_generation_projection(self):
        """Exercise the strict pre-assembly source validator; no ZIP build."""
        app = Path("pilotsuite/pilotsuite")
        model = app / "web/workspace-model.js"
        zone = app / "web/app-panel/zone-v27.js"
        mirror = app / "web/app-panel/brain-v7.js"
        metadata = app / "__init__.py"
        helper = runpy.run_path(str(SCRIPTS / "app_panel_identity.py"))
        marker = helper["APP_PANEL_BUILD_MARKER"]
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.materialize(root)
            def git(*args):
                return subprocess.check_output(("git", "-C", str(root), *args), stderr=subprocess.STDOUT)
            def commit():
                git("add", ".")
                git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture")
                return git("rev-parse", "HEAD").decode().strip()
            git("init", "-q")
            base = commit()
            globals_ = BUILDER.__globals__
            previous = globals_["git"]
            globals_["git"] = git
            verify_app = globals_["verify_committed_app_brain"]
            verify_source = globals_["verify_committed_source_identity"]
            try:
                self.assertIsNone(verify_app(base, self.records))
                self.assertIsNone(verify_source(base, self.records))
                version = helper["app_panel_generation"](helper["read_app_web_assets"](root / app / "web"))["version"]
                def regenerate_markers_only():
                    # Even a valid fresh App generation cannot legitimize a
                    # noncanonical shared mirror or an unlisted panel asset.
                    web = helper["read_app_web_assets"](root / app / "web")
                    records = helper["regenerate_app_panel_markers"](web, version)
                    for name in helper["APP_PANEL_BUILD_PATHS"]:
                        (root / app / "web" / name).write_bytes(records[name])
                def wrong_generation():
                    for path in (model, zone):
                        p = root / path
                        p.write_bytes(marker.sub(lambda m: m[1]+b"f"*64+m[4], p.read_bytes(), count=1))
                def adulterated_zone():
                    with (root / zone).open("ab") as f:
                        f.write(b"\n// Extra App zone behavior.\n")
                    regenerate_markers_only()
                def adulterated_mirror():
                    with (root / mirror).open("ab") as f:
                        f.write(b"\n// Extra App Brain behavior.\n")
                    regenerate_markers_only()
                def extra_panel():
                    (root / app / "web/app-panel/extra.js").write_bytes(b"// Unlisted.\n")
                    regenerate_markers_only()
                def missing_panel():
                    (root / mirror).unlink()
                def symlink_panel():
                    (root / mirror).unlink()
                    (root / mirror).symlink_to("zone-v27.js")
                def remove_owned_generation():
                    (root / zone).write_bytes(self.records["zone.js"].replace(b"import('/pilotsuite-single-action/", b"import('./"))
                    p = root / model
                    altered = marker.sub(b"", p.read_bytes(), count=1).replace(
                        helper["MODEL_EXPORT"], b"const api=Object.freeze({nativeBuild:PS_NATIVE_BUILD,", 1)
                    p.write_bytes(altered)
                def wrong_version():
                    p = root / metadata
                    p.write_bytes(p.read_bytes().replace(version.encode(), b"0.1.0-alpha.999999", 1))
                for mutate in (wrong_generation, adulterated_zone, adulterated_mirror,
                               extra_panel, missing_panel, symlink_panel,
                               remove_owned_generation, wrong_version):
                    with self.subTest(case=mutate.__name__):
                        mutate()
                        candidate = commit()
                        with self.assertRaisesRegex(ValueError, "committed App Brain"):
                            verify_app(candidate, self.records)
                        with self.assertRaisesRegex(ValueError, "committed App Brain"):
                            verify_source(candidate, self.records)
                        # Candidate selection uses only exact committed bytes.
                        self.assertIsNone(verify_source(base, self.records))
                        git("reset", "--hard", base)
            finally:
                globals_["git"] = previous

    def test_exact_committed_brain_assets_cannot_drift_from_native_pair(self):
        app = Path("pilotsuite/pilotsuite")
        brain = app / "web/app-panel/brain-v7.js"
        media = app / "web/app-panel/zone-media-detail-v1.js"
        data = app / "web/app-panel/brain-anatomy-indices-v1.bin"
        classic = app / "web/brain-scene.js"
        manifest = app / "panel_assets.py"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.materialize(root)
            def git(*args):
                return subprocess.check_output(("git", "-C", str(root), *args), stderr=subprocess.STDOUT)
            def commit():
                git("add", ".")
                git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture")
            git("init", "-q")
            commit()
            base = git("rev-parse", "HEAD").decode().strip()
            globals_ = BUILDER.__globals__
            previous = globals_["git"]
            globals_["git"] = git
            try:
                baseline = BUILDER(base)
                for path, replacement in (
                    (brain, (root / brain).read_bytes() + b"\n// Stale App Brain.\n"),
                    (data, (root / data).read_bytes() + b"\0"),
                    (classic, (root / classic).read_bytes() + b"\n// Stale classic Brain.\n"),
                    (manifest, (root / manifest).read_bytes().replace(
                        b'"brain-v7.js": "native_brain.js"', b'"brain-v7.js": "shared_brain_scene.js"')),
                    (manifest, (root / manifest).read_bytes() +
                     b"\nPANEL_ASSETS['brain-v7.js'] = 'shared_brain_scene.js'\n"),
                    (manifest, (root / manifest).read_bytes() +
                     b"\nPANEL_ASSETS.update({'brain-v7.js': 'shared_brain_scene.js'})\n"),
                    (manifest, (root / manifest).read_bytes().replace(
                        b'PANEL_DATA_ASSETS = {', b'PANEL_DATA_ASSETS = {\n    "brain-v7.js": "brain-v7.js",')),
                    (manifest, (root / manifest).read_bytes().replace(
                        b'PANEL_DATA_SHA256 = {', b'PANEL_DATA_SHA256 = {\n    "foreign.bin": "stale",')),
                    (media, (root / media).read_bytes() + b"\n// Stale media module.\n"),
                    (media, None),
                    (brain, None),
                ):
                    with self.subTest(path=path, missing=replacement is None):
                        target = root / path
                        original = target.read_bytes()
                        if replacement is None:
                            target.unlink()
                        else:
                            self.assertNotEqual(replacement, original)
                            target.write_bytes(replacement)
                        commit()
                        # A dirty working copy cannot repair a mismatched exact Git ref.
                        target.write_bytes(original)
                        with self.assertRaisesRegex(ValueError, "committed App Brain"):
                            BUILDER("HEAD")
                        self.assertEqual(BUILDER(base), baseline)
                        git("reset", "--hard", base)
            finally:
                globals_["git"] = previous

    def test_current_zip_rejects_stale_app_and_stale_frontend(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.materialize(root)
            def git(*args):
                return subprocess.check_output(("git","-C",str(root),*args),stderr=subprocess.STDOUT)
            def commit():
                git("add", ".")
                git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","fixture")
            git("init","-q")
            commit()
            globals_ = BUILDER.__globals__
            previous = globals_["git"]
            globals_["git"]=git
            try:
                _, version, first = BUILDER("HEAD")
                self.assertEqual(version, json.loads(self.records["manifest.json"])["version"])
                with zipfile.ZipFile(io.BytesIO(first)) as archive:
                    self.assertEqual(archive.namelist(), sorted(self.records))
                self.assertEqual(BUILDER("HEAD")[2], first)
                media = root / PACKAGE / "zone_media_detail.js"
                with media.open("ab") as file:
                    file.write(b"\n// About to amend this same-version media module.\n")
                commit()
                with self.assertRaisesRegex(ValueError, "stale committed"):
                    BUILDER("HEAD")
                self.assertNotEqual(GEN["expected"](root)[PACKAGE/"zone.js"], self.records["zone.js"])
                old_app = (root / GEN["APP_MODEL"]).read_bytes()
                GEN["sync"](False, root)
                commit()
                # Current package validation covers every committed mirror.
                # Repairing generated identity alone is insufficient.
                with self.assertRaisesRegex(ValueError, "stale or missing committed App Brain asset: zone-media-detail-v1.js"):
                    BUILDER("HEAD")
                mirror = root / "pilotsuite/pilotsuite/web/app-panel/zone-media-detail-v1.js"
                mirror.write_bytes(media.read_bytes().replace(b"import('/pilotsuite-single-action/", b"import('./"))
                # The repaired mirror now also changes the independent App
                # generation. Rebuild only its canonical source markers.
                GEN["sync"](False, root)
                commit()
                self.assertNotEqual(BUILDER("HEAD")[2], first)
                app_model = root / GEN["APP_MODEL"]
                app_model.write_bytes(old_app)
                commit()
                with self.assertRaisesRegex(ValueError, "stale committed"):
                    BUILDER("HEAD")
                with self.assertRaisesRegex(SystemExit, "Stale generated"):
                    GEN["sync"](True, root)
                (root/PACKAGE/"unexpected.js").write_bytes(b"// not approved\n")
                commit()
                with self.assertRaisesRegex(ValueError, "unlisted native package member"):
                    BUILDER("HEAD")
            finally:
                globals_["git"]=previous


class NativeBuildIdentityTest(unittest.TestCase):
    def test_exact_generated_sources(self):
        expected=GEN['expected'](ROOT)
        self.assertTrue(all((ROOT/path).read_bytes()==content for path,content in expected.items()))
        self.assertEqual(expected,GEN['expected'](ROOT))

    def test_changed_source_same_version_distinct(self):
        zero='0'*64
        records={'native.py':f'NATIVE_BACKEND_BUILD = "{zero}"\n'.encode(),'manifest.json':b'{"version":"0.1.10"}','foo.py':b'x=1\n'}
        digest=GEN['backend_identity'](records)
        self.assertEqual(digest,GEN['backend_identity'](records|{'native.py':f'NATIVE_BACKEND_BUILD = "{digest}"\n'.encode()}))
        self.assertNotEqual(digest,GEN['backend_identity'](records|{'foo.py':b'x=2\n'}))
        marker=GEN['marker']('0.1.10',3,digest,zero)
        first=GEN['frontend_identity']({'zone.js':marker+b'\nconst x=1;'})
        self.assertEqual(first,GEN['frontend_identity']({'zone.js':GEN['marker']('0.1.10',3,digest,first)+b'\nconst x=1;'}))
        self.assertNotEqual(first,GEN['frontend_identity']({'zone.js':marker+b'\nconst x=2;'}))
        self.assertNotEqual(first,GEN['frontend_identity']({'zone.js':GEN['marker']('0.1.10',3,'f'*64,zero)+b'\nconst x=1;'}))

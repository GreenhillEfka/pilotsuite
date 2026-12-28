"""Reviewed anatomical geometry: byte-exact packaging and bounded slot metadata."""
import ast
import hashlib
import json
import math
from pathlib import Path
import re
import runpy
import struct
import unittest

from pilotsuite.panel_assets import PANEL_ASSETS, PANEL_DATA_ASSETS, PANEL_DATA_SHA256

ROOT = Path(__file__).resolve().parents[2]
NATIVE = ROOT / "custom_components" / "pilotsuite_single_action"
APP = ROOT / "pilotsuite" / "pilotsuite" / "web" / "app-panel"
VERTICES = "brain-anatomy-vertices-v1.bin"
INDICES = "brain-anatomy-indices-v1.bin"
SEGMENTS = "brain-anatomy-segments-v1.json"
ATTRIBUTION = "brain-anatomy-attribution-v1.txt"


class AnatomicalAssetTests(unittest.TestCase):
    def test_exact_frozen_copies_and_native_allowlist(self):
        views = ["overview", *[f"slot-{i}" for i in range(13)]]
        volume = {f"brain-volume-r48-v1-{view}.{suffix}" for view in views
                  for suffix in ("vertices.bin", "indices.bin", "ranges.json")}
        volume |= {"brain-volume-r48-v1-manifest.json", "brain-volume-r48-v1-attribution.txt"}
        names = {VERTICES, INDICES, SEGMENTS, ATTRIBUTION} | volume
        self.assertEqual(set(PANEL_DATA_ASSETS), names)
        self.assertEqual(set(PANEL_DATA_SHA256), names)
        self.assertFalse(names & set(PANEL_ASSETS))
        for name in names:
            self.assertEqual(PANEL_DATA_ASSETS[name], name)
            source = (NATIVE / name).read_bytes()
            self.assertEqual(hashlib.sha256(source).hexdigest(), PANEL_DATA_SHA256[name])
            self.assertEqual((APP / name).read_bytes(), source)
        tree = ast.parse((NATIVE / "native.py").read_text())
        data_routes = set()
        for call in ast.walk(tree):
            if (isinstance(call, ast.Call) and isinstance(call.func, ast.Name)
                    and call.func.id == "StaticPathConfig" and call.args
                    and isinstance(call.args[0], ast.Constant)
                    and isinstance(call.args[0].value, str)
                    and ("brain-anatomy-" in call.args[0].value or "brain-volume-r48-v1-" in call.args[0].value)):
                name = call.args[0].value.removeprefix("/pilotsuite-single-action/")
                modules = {"brain-anatomy-renderer-v1.js": "brain_anatomy_renderer.js",
                           "brain-anatomy-slots-v1.js": "brain_anatomy_slots.js",
                           "brain-anatomy-preferences-v1.js": "brain_anatomy_preferences.js",
                           "brain-anatomy-paint-v1.js": "brain_anatomy_paint.js"}
                if name in modules:
                    self.assertEqual(PANEL_ASSETS[name], modules[name])
                    self.assertEqual(call.args[1].args[0].args[0].value, modules[name])
                    self.assertIs(call.args[2].value, False)
                    continue
                self.assertIn(name, names)
                self.assertEqual(call.args[1].args[0].args[0].value, name)
                self.assertIs(call.args[2].value, False)
                data_routes.add(name)
        self.assertEqual(data_routes, names)
        build = runpy.run_path(str(ROOT / "scripts" / "build_native_marketplace_zip.py"))
        self.assertEqual(build["BINARY_ASSETS"], {VERTICES, INDICES} | {n for n in volume if n.endswith(".bin")})
        self.assertEqual(build["REVIEWED_DATA_SHA256"], PANEL_DATA_SHA256)
        self.assertTrue(names <= build["REQUIRED"])
        for name in names:
            self.assertEqual(build["member_name"](build["PREFIX"] + name), name)
        for name in ("other.bin", "brain-anatomy-vertices-v2.bin", "private/brain-anatomy-vertices-v1.bin", "brain-volume-r48-v1-slot-13.vertices.bin"):
            with self.assertRaises(ValueError):
                build["member_name"](build["PREFIX"] + name)

    def test_valid_positions_normals_indices_and_only_fourteen_symbolic_slots(self):
        vertices = list(struct.iter_unpack("<6f", (NATIVE / VERTICES).read_bytes()))
        indices = [row[0] for row in struct.iter_unpack("<I", (NATIVE / INDICES).read_bytes())]
        self.assertEqual(len(vertices), 25894)
        self.assertEqual(len(indices), 51514 * 3)
        self.assertTrue(all(math.isfinite(x) for vertex in vertices for x in vertex))
        self.assertTrue(all(abs(x) <= 2 for vertex in vertices for x in vertex[:3]))
        self.assertTrue(all(abs(sum(x*x for x in vertex[3:]) - 1) < 1e-5 for vertex in vertices))
        self.assertTrue(all(0 <= index < len(vertices) for index in indices))
        slots = json.loads((NATIVE / SEGMENTS).read_bytes())
        self.assertEqual([slot["id"] for slot in slots], list(range(14)))
        self.assertEqual(len({slot["color"] for slot in slots}), 14)
        offset = 0
        all_vertices = set()
        for slot in slots:
            self.assertEqual(set(slot), {"id", "color", "start", "count", "center", "extent"})
            self.assertTrue(re.fullmatch(r"#[a-f0-9]{6}", slot["color"]))
            self.assertIs(type(slot["start"]), int)
            self.assertIs(type(slot["count"]), int)
            self.assertEqual(slot["start"], offset)
            self.assertGreater(slot["count"], 0)
            self.assertEqual(slot["count"] % 3, 0)
            offset += slot["count"]
            self.assertLessEqual(offset, len(indices))
            keys = set(indices[slot["start"]:offset])
            self.assertFalse(keys & all_vertices)
            all_vertices |= keys
            for values in (slot["center"], slot["extent"]):
                self.assertEqual(len(values), 3)
                self.assertTrue(all(type(x) in (float, int) and math.isfinite(x) for x in values))
            for axis, (center, extent) in enumerate(zip(slot["center"], slot["extent"])):
                lo = min(vertices[i][axis] for i in keys)
                hi = max(vertices[i][axis] for i in keys)
                self.assertGreater(extent, 0)
                self.assertAlmostEqual(center, (lo + hi) / 2, delta=1e-6)
                self.assertAlmostEqual(extent, hi - lo, delta=1e-6)
        self.assertEqual(offset, len(indices))
        self.assertEqual(len(all_vertices), len(vertices))
        attribution = (NATIVE / ATTRIBUTION).read_text()
        for required in ("Kristen Browne", "Heidi Schlehlein", "10.48539/HBM929.XKCL.339",
                         "https://creativecommons.org/licenses/by/4.0/",
                         "2b9ad5b53e40e9f0936da74f7be38d2eed15604e26358c3870a0ea13499b9a35",
                         "Modifications by PilotSuite"):
            self.assertIn(required, attribution)

    def test_app_owned_panel_asset_identity(self):
        checker = runpy.run_path(str(ROOT / "scripts" / "sync_app_panel_assets.py"))
        identity = checker["app_panel_asset_identity"]
        records = {name: (APP / name).read_bytes() for name in set(PANEL_ASSETS) | set(PANEL_DATA_ASSETS)}
        classic = (APP.parent / "brain-scene.js").read_bytes()
        baseline = identity(records, classic)
        self.assertRegex(baseline, r"^[a-f0-9]{64}$")
        self.assertEqual(identity(dict(reversed(list(records.items()))), classic), baseline)
        for name in ("zone-v27.js", "brain-v7.js", "zone-media-detail-v1.js"):
            with self.subTest(changed=name):
                self.assertNotEqual(identity({**records, name: records[name] + b"\n"}, classic), baseline)
        # Exact byte identity is independent from interpreting a legacy native
        # marker. A future App-only entry has its own source digest.
        stamp_free = records["zone-v27.js"].replace(b"const PS_NATIVE_BUILD=", b"const PS_APP_SOURCE=", 1)
        self.assertNotEqual(stamp_free, records["zone-v27.js"])
        self.assertNotEqual(identity({**records, "zone-v27.js": stamp_free}, classic), baseline)
        for changed in (
            {name: content for name, content in records.items() if name != "brain-v7.js"},
            {**records, "unlisted.js": b"unexpected"},
            {**records, "brain-v7.js": "not bytes"},
            {**records, "brain-v7.js": b""},
        ):
            with self.assertRaisesRegex(ValueError, "inventory"):
                identity(changed, classic)
        for name in ("brain-anatomy-indices-v1.bin", "brain-volume-r48-v1-slot-12.ranges.json"):
            with self.subTest(tampered=name), self.assertRaisesRegex(ValueError, "static data"):
                identity({**records, name: records[name] + b"\x00"}, classic)
        with self.assertRaisesRegex(ValueError, "classic Brain"):
            identity(records, classic + b"\n")
        changed_scene = records["brain-scene-v5.js"].replace(
            b"\nexport {BrainScene,brainZoneColors};\n", b"\n// stale export\n", 1)
        with self.assertRaisesRegex(ValueError, "classic Brain"):
            identity({**records, "brain-scene-v5.js": changed_scene}, classic)

    def test_app_owned_web_asset_identity_metadata(self):
        checker = runpy.run_path(str(ROOT / "scripts" / "sync_app_panel_assets.py"))
        contract = checker["app_workspace_asset_contract"]
        metadata = checker["app_web_asset_metadata"]
        verify = checker["verify_app_web_asset_metadata"]
        workspace = (ROOT / "pilotsuite" / "pilotsuite" / "workspace_api.py").read_bytes()
        assets, pattern = contract(workspace)
        # Exact already-admitted App bytes; a complete package check is the
        # separate --check-app-identity mode, not a claim about this unit fixture.
        names = set(assets) | {"index.html", "styles.css", "brain-scene.js"}
        records = {name: (APP.parent / name).read_bytes() for name in names}
        records.update({f"app-panel/{name}": (APP / name).read_bytes()
                        for name in set(PANEL_ASSETS) | set(PANEL_DATA_ASSETS)})
        baseline = metadata(records, workspace)
        parsed = json.loads(baseline)
        self.assertEqual(parsed["schema"], "pilotsuite-app-web-assets-v1")
        self.assertEqual(parsed["workspace_assets"], sorted(assets))
        self.assertEqual(parsed["workspace_route_pattern"], pattern)
        self.assertEqual(parsed["workspace_source_sha256"], hashlib.sha256(workspace).hexdigest())
        self.assertFalse(verify(baseline, records, workspace + b"\n# changed route source\n"))
        self.assertRegex(parsed["sha256"], r"^[a-f0-9]{64}$")
        self.assertEqual({row["path"] for row in parsed["files"]}, set(records))
        for row in parsed["files"]:
            content = records[row["path"]]
            self.assertEqual((row["bytes"], row["sha256"]), (len(content), hashlib.sha256(content).hexdigest()))
        self.assertEqual(metadata(dict(reversed(list(records.items()))), workspace), baseline)
        self.assertTrue(verify(baseline, records, workspace))
        self.assertFalse(verify(baseline + b" ", records, workspace))
        self.assertFalse(verify(baseline, {**records, "workspace.js": records["workspace.js"] + b"\n"}, workspace))
        with self.assertRaisesRegex(ValueError, "Missing App web asset"):
            metadata({name: content for name, content in records.items() if name != "workspace.js"}, workspace)
        with self.assertRaisesRegex(ValueError, "web asset inventory"):
            metadata({**records, "../unexpected.js": b"test"}, workspace)
        with self.assertRaisesRegex(ValueError, "static data"):
            name = "app-panel/brain-anatomy-indices-v1.bin"
            metadata({**records, name: records[name] + b"\x00"}, workspace)
        # New stock helpers are not a stamp until explicitly routed and listed.
        helper = "stock-identity-fixture.js"
        changed = {**records, helper: b"export const fixture = true;\n"}
        with self.assertRaisesRegex(ValueError, "Unregistered App stock helper"):
            metadata(changed, workspace)

        def fixture_source(roster, route):
            return ("ASSETS = " + repr(tuple(roster)) + "\n"
                    "def register_workspace(app, web_dir):\n"
                    "    app.router.add_get(" + repr("/assets/{name:" + route + "}") + ", asset)\n")

        with self.assertRaisesRegex(ValueError, "asset route"):
            metadata(changed, fixture_source((*assets, helper), pattern))
        with self.assertRaisesRegex(ValueError, "asset inventory"):
            metadata(records, fixture_source((*assets, assets[0]), pattern))
        admitted = fixture_source((*assets, helper), pattern + "|" + re.escape(helper))
        upgraded = metadata(changed, admitted)
        self.assertNotEqual(upgraded, baseline)
        self.assertIn(helper, json.loads(upgraded)["workspace_assets"])
        self.assertTrue(verify(upgraded, changed, admitted))
        self.assertFalse(verify(upgraded, {**changed, helper: b"export const fixture = false;\n"}, admitted))

    def test_app_owned_web_asset_identity_complete_inventory(self):
        checker = runpy.run_path(str(ROOT / "scripts" / "sync_app_panel_assets.py"))
        metadata = checker["app_web_asset_metadata"]
        verify = checker["verify_app_web_asset_metadata"]
        workspace = (ROOT / "pilotsuite" / "pilotsuite" / "workspace_api.py").read_bytes()
        records = checker["read_app_web_assets"](APP.parent)
        # No stale fixed count: the exact generated snapshot tracks all packaged
        # files. Deliberate new assets require a fresh release manifest, not a
        # permanent allowance by extension or a native companion dependency.
        required = {"stock-brain-rule-projection.js", "stock-brain-trace-projection.js",
                    "stock-habitus-inventory.js", "stock-scene-preview.js",
                    "swagger-5.32.0/swagger-ui-bundle.js", "chat.html"}
        self.assertTrue(required <= set(records))
        baseline = metadata(records, workspace)
        parsed = json.loads(baseline)
        self.assertEqual({row["path"] for row in parsed["files"]}, set(records))
        self.assertEqual(parsed["workspace_source_sha256"], hashlib.sha256(workspace).hexdigest())
        self.assertTrue(verify(baseline, records, workspace))
        self.assertFalse(verify(baseline, {**records, "chat.html": records["chat.html"] + b"\n"}, workspace))
        # Added/removed non-panel files change the package identity even if
        # they are not an independently authorized web route.
        extra = {**records, "identity-fixture.html": b"<p>fixture</p>"}
        self.assertFalse(verify(baseline, extra, workspace))
        self.assertTrue(verify(metadata(extra, workspace), extra, workspace))
        omitted = {name: content for name, content in records.items() if name != "chat.html"}
        self.assertFalse(verify(baseline, omitted, workspace))
        mutated = {**parsed, "panel_sha256": "0" * 64}
        forged = json.dumps(mutated, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode("ascii") + b"\n"
        self.assertFalse(verify(forged, records, workspace))

    def test_app_loaded_generation_is_independent_and_self_normalizes_only_own_fields(self):
        checker = runpy.run_path(str(ROOT / "scripts" / "sync_app_panel_assets.py"))
        generation = checker["app_panel_generation"]
        metadata = checker["app_web_asset_metadata"]
        workspace = (ROOT / "pilotsuite" / "pilotsuite" / "workspace_api.py").read_bytes()
        records = checker["read_app_web_assets"](APP.parent)
        baseline = generation(records)
        self.assertRegex(baseline["generation"], r"^[a-f0-9]{64}$")
        self.assertEqual(json.loads(metadata(records, workspace))["app_panel_generation"], baseline)
        self.assertEqual(generation(dict(reversed(list(records.items())))), baseline)
        marker = checker["APP_PANEL_BUILD_MARKER"]
        for name in checker["APP_PANEL_BUILD_PATHS"]:
            old = records[name]
            patched = marker.sub(lambda m: m[1]+b"0"*64+m[4], old)
            changed = {**records, name: patched}
            self.assertEqual(generation(changed, require_current=False), baseline)
            with self.assertRaisesRegex(ValueError, "Stale App panel generation"):
                generation(changed)
            with self.assertRaisesRegex(ValueError, "Missing or ambiguous"):
                generation({**records, name: old + b"\n" + marker.search(old)[0] + b"\n"})
        changed = {**records, "app-panel/zone-v27.js": records["app-panel/zone-v27.js"] + b"\n// changed source\n"}
        self.assertNotEqual(generation(changed, require_current=False), baseline)
        with self.assertRaisesRegex(ValueError, "Stale App panel generation"):
            generation(changed)
        modified = {**records, "app-panel/zone-v27.js": records["app-panel/zone-v27.js"].replace(
            b'"version":"' + baseline["version"].encode() + b'","generation":',
            b'"version":"0.1.0-alpha.1","generation":', 1)}
        with self.assertRaisesRegex(ValueError, "version mismatch"):
            generation(modified)

    def test_exact_app_only_decoration_and_reproducible_owned_generation(self):
        checker = runpy.run_path(str(ROOT / "scripts" / "sync_app_panel_assets.py"))
        helper = runpy.run_path(str(ROOT / "scripts" / "app_panel_identity.py"))
        records = checker["read_app_web_assets"](APP.parent)
        native = (NATIVE / "zone.js").read_bytes()
        model, zone = records["workspace-model.js"], records["app-panel/zone-v27.js"]
        generation = checker["app_panel_generation"](records)
        plain = native.replace(b"import('/pilotsuite-single-action/", b"import('./")
        marker = helper["APP_PANEL_BUILD_MARKER"]
        # The canonical transformed zone is reproduced, not inferred from
        # whatever bytes are present in the App copy.
        projected_model, projected_zone = helper["project_decorated_app_panel"](
            native, model, zone, records, generation["version"])
        self.assertEqual((projected_model, projected_zone), (model, zone))
        self.assertEqual(native, (NATIVE / "zone.js").read_bytes())
        self.assertNotIn(b"PS_APP_PANEL_BUILD", native)
        self.assertEqual(zone.replace(marker.search(zone)[0] + b"\n", b"", 1)
                         .replace(helper["APP_ZONE_RECEIPT"], b"", 1), plain)
        # A divergent actual zone must never become the expected projection.
        unexpected = zone + b"\n// changed App-only source outside the marker\n"
        self.assertEqual(helper["project_decorated_app_panel"](
            native, model, unexpected, {**records, "app-panel/zone-v27.js": unexpected},
            generation["version"]), (model, zone))
        with self.assertRaisesRegex(ValueError, "Missing or ambiguous"):
            helper["project_decorated_app_panel"](native, model, plain, records, generation["version"])
        legacy_model = model.replace(marker.search(model)[0] + b"\n", b"", 1).replace(
            b"appPanelBuild:PS_APP_PANEL_BUILD,", b"", 1)
        self.assertEqual(helper["project_decorated_app_panel"](native, legacy_model, plain, records),
                         (legacy_model, plain))
        # Future App/model source changes regenerate only the exact two own
        # markers. Non-panel changes remain unchanged and tracked in full manifest.
        changed = {**records, "workspace-model.js": model + b"\n// final model change\n",
                   "workspace.js": records["workspace.js"] + b"\n// final owner change\n"}
        generated = helper["regenerate_app_panel_markers"](changed, "0.1.0-alpha.146")
        build = checker["app_panel_generation"](generated)
        self.assertEqual(build["version"], "0.1.0-alpha.146")
        self.assertNotEqual(build["generation"], generation["generation"])
        self.assertEqual(helper["regenerate_app_panel_markers"](generated, build["version"]), generated)
        self.assertEqual(generated["workspace.js"], changed["workspace.js"])
        self.assertEqual(generated["brain-scene.js"], records["brain-scene.js"])
        self.assertIn(b"// final model change", generated["workspace-model.js"])

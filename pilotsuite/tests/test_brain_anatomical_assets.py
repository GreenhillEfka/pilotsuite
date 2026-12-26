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

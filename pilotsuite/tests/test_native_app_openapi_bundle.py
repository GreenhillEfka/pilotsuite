"""Helper-level release contract for the inert, native App reference."""
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('ps_export', ROOT / 'scripts/sync_native_app_openapi.py')
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class NativeAppReference(unittest.TestCase):
    def test_exact_canonical_router_bundle_is_inert(self):
        rendered = MODULE.export()
        self.assertEqual(MODULE.OUTPUT.read_text(encoding="utf-8"), rendered)
        spec = json.loads(rendered)
        self.assertEqual(spec["x-pilotsuite-coverage"]["scope"], "legacy-app-router")
        self.assertEqual(spec["x-pilotsuite-coverage"]["mode"], "reference-only")
        self.assertIn("Historische Referenz", spec["info"]["description"])
        self.assertIn("/api/v1", spec["info"]["description"])
        self.assertNotIn("servers", spec)
        self.assertNotIn("security", spec)
        self.assertNotIn("components", spec)
        paths = spec["paths"]
        self.assertIn("post", paths["/api/v1/chat"])
        self.assertIn("put", paths["/api/v1/chat/settings"])
        self.assertIn("get", paths["/api/v1/chat/connections"])
        self.assertIn("get", paths["/api/v1/zones/{zone_id}/context"])
        self.assertNotIn("/api/v1/chat/brain/recorder", paths, "dev-only recorder route is not canonical")
        self.assertTrue(all(operation["x-pilotsuite-try"] is False
                            for operations in paths.values() for operation in operations.values()))
        schema = paths["/api/v1/chat"]["post"]["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(schema["required"], ["messages", "cloud_consent", "settings_revision"])

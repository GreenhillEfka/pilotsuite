"""Verify native workspace enrollment cannot silently take over an install."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest


ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("workspace_entry", ROOT / "custom_components" /
                                              "pilotsuite_single_action" / "native_workspace_entry.py")
workspace = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(workspace)


def entry(**overrides):
    fields = dict(domain=workspace.DOMAIN, unique_id=workspace.UNIQUE_ID, version=1,
                  data=workspace.workspace_payload(), options={}, disabled_by=None, entry_id="one")
    return SimpleNamespace(**(fields | overrides))


class WorkspaceEntryTest(unittest.TestCase):
    def test_exact_workspace_and_unrelated_managed_scenes(self):
        active = entry()
        scene = entry(unique_id="pilotsuite_managed_scenes", data={"kind": "managed_scenes"})
        self.assertIs(workspace.select_workspace({}, [scene, active]), active)
        self.assertIsNone(workspace.select_workspace({}, [scene]))

    def test_existing_yaml_is_not_adopted(self):
        for value in (None, {}, {"binding_peer_host": "example.local"},
                      {"native_zones": True, "native_sidebar": False}):
            with self.subTest(value=value):
                self.assertIsNone(workspace.select_workspace({workspace.DOMAIN: value}, [entry()]))

    def test_disabled_wrong_schema_and_ambiguous_are_denied(self):
        for wrong in (entry(version=2), entry(disabled_by="user"), entry(options={"x": True}),
                      entry(domain="other"), entry(data={"kind": workspace.KIND, "x": True})):
            self.assertIsNone(workspace.select_workspace({}, [wrong]))
            self.assertIsNone(workspace.select_workspace({}, [entry(), wrong]))
        self.assertIsNone(workspace.select_workspace({}, [entry(), entry(entry_id="two")]))

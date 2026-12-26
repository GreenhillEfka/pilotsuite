"""Focused source contract with stock Core panel API, no running Core/browser."""
import asyncio
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from homeassistant.components import frontend

ROOT = Path(__file__).resolve().parents[1]
PATH = ROOT / "custom_components/pilotsuite_single_action/native_panel_retirement.py"
SPEC = importlib.util.spec_from_file_location("retirement_test", PATH)
retirement = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(retirement)


class Contract(unittest.TestCase):
    def fixture(self):
        events, resources = [], []
        async def register(paths): resources.extend(paths)
        hass = SimpleNamespace(data={}, bus=SimpleNamespace(async_fire=events.append),
                               http=SimpleNamespace(async_register_static_paths=register))
        source = SimpleNamespace(workspace_entry_id="owned", workspace_revoked=False)
        source._serving = lambda: not source.workspace_revoked
        return hass, source, events, resources

    def registered(self, hass, source):
        for index, (path, (tag, url)) in enumerate(retirement.OWNED.items()):
            frontend.async_register_built_in_panel(hass, "custom", sidebar_title="Original",
                sidebar_icon="mdi:home", frontend_url_path=path, sidebar_default_visible=index == 0,
                require_admin=True, config={"active": True, "_panel_custom": {"name":tag,"module_url":url}})
            retirement.remember(hass, source, path)

    def test_gate_is_disabled_and_no_registration_or_replacement(self):
        hass, source, events, resources = self.fixture()
        self.assertIs(retirement.RETAINED_NATIVE_RETIREMENT_READY, False)
        asyncio.run(retirement.prepare(hass, source))
        self.assertFalse(resources)
        self.registered(hass, source)
        original = dict(hass.data[frontend.DATA_PANELS]);source.workspace_revoked = True
        self.assertFalse(retirement.retire(hass, source))
        self.assertEqual(hass.data[frontend.DATA_PANELS], original)

    def test_exact_owned_stock_replacement_only_after_revoke_and_preserves_audience(self):
        hass, source, events, resources = self.fixture()
        with patch.object(retirement, "RETAINED_NATIVE_RETIREMENT_READY", True):
            asyncio.run(retirement.prepare(hass, source));self.assertEqual(len(resources), 1)
            self.registered(hass, source)
            original = dict(hass.data[frontend.DATA_PANELS]);self.assertEqual(len(events), 3)
            with self.assertRaises(RuntimeError):retirement.retire(hass, source)
            self.assertEqual(hass.data[frontend.DATA_PANELS], original)
            source.workspace_revoked = True
            self.assertTrue(retirement.retire(hass, source));self.assertEqual(len(events), 6)
            for path, panel in hass.data[frontend.DATA_PANELS].items():
                self.assertIsNot(panel, original[path]);self.assertEqual(panel.component_name, "custom")
                self.assertEqual(panel.frontend_url_path, path);self.assertEqual(panel.require_admin, original[path].require_admin)
                self.assertEqual(panel.sidebar_default_visible, original[path].sidebar_default_visible)
                self.assertFalse(panel.show_in_sidebar);self.assertIsNone(panel.sidebar_title);self.assertIsNone(panel.sidebar_icon)
                self.assertEqual(set(panel.config), {retirement.MARKER,"_panel_custom"})
                self.assertIs(panel.config[retirement.MARKER],True);self.assertEqual(panel.config["_panel_custom"]["name"],retirement.TAG)
                self.assertEqual(panel.config["_panel_custom"]["module_url"],retirement.MODULE)
                override=panel.to_response({"require_admin":False,"show_in_sidebar":True,"title":"Explicit"})
                self.assertFalse(override["require_admin"]);self.assertTrue(override["show_in_sidebar"]);self.assertEqual(override["title"],"Explicit")
            self.assertTrue(retirement.retire(hass, source));self.assertEqual(len(events), 6)

    def test_missing_or_foreign_route_never_recreated_or_overwritten(self):
        hass, source, events, resources = self.fixture()
        with patch.object(retirement, "RETAINED_NATIVE_RETIREMENT_READY", True):
            asyncio.run(retirement.prepare(hass, source));self.registered(hass, source)
            main,wiki,swagger=retirement.OWNED
            frontend.async_remove_panel(hass, wiki)
            frontend.async_register_built_in_panel(hass,"custom",frontend_url_path=swagger,update=True,config={"foreign":True})
            foreign=hass.data[frontend.DATA_PANELS][swagger]
            source.workspace_revoked=True;self.assertTrue(retirement.retire(hass, source))
            self.assertFalse(frontend.async_panel_exists(hass,wiki))
            self.assertIs(hass.data[frontend.DATA_PANELS][swagger],foreign)
            self.assertIs(hass.data[frontend.DATA_PANELS][main].config[retirement.MARKER],True)

    def test_late_startup_registration_after_revoke_is_replaced_immediately(self):
        hass, source, events, resources = self.fixture()
        with patch.object(retirement, "RETAINED_NATIVE_RETIREMENT_READY", True):
            asyncio.run(retirement.prepare(hass,source));source.workspace_revoked=True
            self.assertTrue(retirement.retire(hass,source))
            self.registered(hass,source)
            self.assertTrue(all(panel.config[retirement.MARKER] is True for panel in hass.data[frontend.DATA_PANELS].values()))
            self.assertEqual(len(events),6)

    def test_enabled_missing_prepare_never_falls_back_to_remove(self):
        hass, source, events, resources = self.fixture()
        with patch.object(retirement, "RETAINED_NATIVE_RETIREMENT_READY", True):
            self.registered(hass,source);before=dict(hass.data[frontend.DATA_PANELS]);source.workspace_revoked=True
            self.assertTrue(retirement.retire(hass,source));self.assertEqual(hass.data[frontend.DATA_PANELS],before)


if __name__ == "__main__":unittest.main()

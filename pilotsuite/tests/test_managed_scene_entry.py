import importlib
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

package=types.ModuleType("ps_managed_entry_fixture")
package.DOMAIN="pilotsuite_single_action"
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components"/"pilotsuite_single_action")]
sys.modules[package.__name__]=package
const=types.ModuleType("homeassistant.const")
const.Platform=types.SimpleNamespace(SCENE="scene")
ha=types.ModuleType("homeassistant")
entries=types.ModuleType("homeassistant.config_entries")
ha.config_entries=entries
# The disabled native Hermes flow imports the stock selector module. Keep
# this fixture import-only; it must never simulate a selector operation.
helpers=types.ModuleType("homeassistant.helpers")
selector=types.ModuleType("homeassistant.helpers.selector")
helpers.selector=selector
ha.helpers=helpers
probatio=types.ModuleType("probatio")
probatio.Required=lambda key:key
probatio.Schema=lambda schema:schema


class AlreadyConfigured(Exception):
    pass


class FakeFlow:
    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__()
    def __init__(self):
        self.duplicate=False
        self.hass=types.SimpleNamespace(data={})
    def async_abort(self,**kwargs):
        return "abort",kwargs
    async def async_set_unique_id(self,uid):
        self.uid=uid
    def _abort_if_unique_id_configured(self):
        if self.duplicate:
            raise AlreadyConfigured()
    def async_create_entry(self,**kwargs):
        return "entry",kwargs
    def async_show_menu(self,**kwargs):
        return "menu",kwargs
    def async_show_form(self,**kwargs):
        return "form",kwargs


entries.ConfigFlow=FakeFlow
with patch.dict(sys.modules,{mod.__name__:mod for mod in (const,ha,entries,helpers,selector,probatio)}):
    lifecycle=importlib.import_module(package.__name__+".managed_scene_entry")
    flow=importlib.import_module(package.__name__+".config_flow")


class EntryTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.calls=[]
        self.unload_ok=True
        self.fail=False
        async def forward(entry,platforms):
            self.calls.append(("setup",entry.entry_id,platforms))
            if self.fail:
                raise RuntimeError("fixture failure")
        async def remove(entry,platforms):
            self.calls.append(("unload",entry.entry_id,platforms))
            return self.unload_ok
        self.hass=types.SimpleNamespace(data={"pilotsuite_single_action":"existing-owner"},
            config_entries=types.SimpleNamespace(async_forward_entry_setups=forward,async_unload_platforms=remove))
        self.entry=types.SimpleNamespace(unique_id=lifecycle.UNIQUE_ID,data={"kind":lifecycle.KIND},
                                         version=1,entry_id="entry1")

    async def test_stock_add_integration_is_passive_until_explicit_enrollment(self):
        self.assertTrue(lifecycle.STAGING_READY)
        self.assertEqual((await flow.PilotSuiteConfigFlow().async_step_user()),
                         ("menu",{"step_id":"user","menu_options":["native_workspace","managed_scenes"]}))
        self.assertEqual(self.hass.data,{"pilotsuite_single_action":"existing-owner"})
        self.assertEqual(self.calls,[])

    async def test_enrollment_requires_explicit_checkbox_and_rejects_duplicate(self):
        with patch.object(lifecycle,"STAGING_READY",True):
            result=flow.PilotSuiteConfigFlow()
            self.assertEqual((await result.async_step_managed_scenes())[0],"form")
            self.assertEqual((await result.async_step_managed_scenes({"confirm":False}))[1]["errors"],
                             {"base":"confirmation_required"})
            self.assertEqual((await result.async_step_managed_scenes({"confirm":True}))[0],"entry")
            result.duplicate=True
            with self.assertRaises(AlreadyConfigured):
                await result.async_step_managed_scenes({"confirm":True})

    async def test_workspace_is_explicit_and_never_takes_over_legacy_yaml(self):
        dialog=flow.PilotSuiteConfigFlow()
        self.assertEqual((await dialog.async_step_native_workspace())[0], "form")
        self.assertEqual((await dialog.async_step_native_workspace({"confirm":False}))[0], "form")
        self.assertEqual((await dialog.async_step_native_workspace({"confirm":True})),
                         ("entry",{"title":"PilotSuite","data":{"kind":"native_workspace"}}))
        self.assertEqual(dialog.uid,"pilotsuite_native_workspace")
        dialog.hass.data[flow.workspace_entry.YAML_OWNER]=True
        self.assertEqual((await dialog.async_step_native_workspace({"confirm":True})),
                         ("abort",{"reason":"workspace_owned_by_yaml"}))

    async def test_single_platform_owner_unload_and_existing_state(self):
        with patch.object(lifecycle,"STAGING_READY",True):
            self.assertTrue(await lifecycle.setup_managed_entry(self.hass,self.entry))
            other=types.SimpleNamespace(**(vars(self.entry)|{"entry_id":"entry2"}))
            self.assertFalse(await lifecycle.setup_managed_entry(self.hass,other))
            self.assertTrue(await lifecycle.unload_managed_entry(self.hass,other))
            self.unload_ok=False
            self.assertFalse(await lifecycle.unload_managed_entry(self.hass,self.entry))
            self.assertEqual(self.hass.data[lifecycle.DATA_KEY],"entry1")
            self.unload_ok=True
            self.assertTrue(await lifecycle.unload_managed_entry(self.hass,self.entry))
            self.assertNotIn(lifecycle.DATA_KEY,self.hass.data)
            self.assertEqual(self.calls,[("setup","entry1",("scene",)),("unload","entry1",("scene",)),
                                        ("unload","entry1",("scene",))])
            self.assertEqual(self.hass.data["pilotsuite_single_action"],"existing-owner")

    async def test_platform_setup_exception_releases_its_own_claim(self):
        self.fail=True
        with patch.object(lifecycle,"STAGING_READY",True):
            with self.assertRaises(RuntimeError):
                await lifecycle.setup_managed_entry(self.hass,self.entry)
        self.assertNotIn(lifecycle.DATA_KEY,self.hass.data)

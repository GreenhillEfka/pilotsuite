"""Genuine Native automation -> device action -> read-only origin probe."""
import asyncio
from pathlib import Path
import tempfile
from types import SimpleNamespace
import custom_components

from homeassistant import config_entries,loader
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.automation.const import DATA_COMPONENT
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.device_automation import action as core_action
from homeassistant.components.trace.const import DATA_TRACE
from homeassistant.core import Context,HomeAssistant,callback
from homeassistant.helpers.script import Script

from custom_components.pilotsuite_single_action.automation_yaml import revision
from custom_components.pilotsuite_single_action.managed_scene_action_origin import capture_action_origin


async def run():
    with tempfile.TemporaryDirectory(prefix="ps-device-origin-") as directory:
        path=Path(directory)/"custom_components"/"fixture_device_origin"
        path.mkdir(parents=True)
        path.joinpath("__init__.py").write_text("")
        path.joinpath("manifest.json").write_text('{"domain":"fixture_device_origin",'
            '"name":"Inert origin fixture","version":"1.0.0","requirements":[],"codeowners":[]}')
        path.joinpath("device_action.py").write_text(
            "async def async_call_action_from_config(hass, config, variables, context):\n"
            "    hass.data['fixture_origin_callback'](config, context)\n")
        custom_components.__path__=[*custom_components.__path__,str(path.parent)]
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.data[DATA_TRACE]={}
        config={"domain":"fixture_device_origin","device_id":"inert","type":"probe"}
        raw={"id":"fixture_rule","actions":[config]}
        script=Script(hass,[config],"Inert device action","automation")
        rule=AutomationEntity("fixture_rule","Inert device action",[],None,script,False,None,None,
                              raw,None,{"stored_traces":4})
        rule.hass=hass
        rule.entity_id="automation.fixture_rule"
        @callback
        def no_publication():
            pass
        script.change_listener=no_publication
        hass.data[DATA_COMPONENT]=SimpleNamespace(get_entity=lambda key:rule if key==rule.entity_id else None)
        seen=[]
        def inspect_origin(action,context):
            seen.append(capture_action_origin(hass,rule.entity_id,action,context))
            assert capture_action_origin(hass,rule.entity_id,dict(action),context) is None
            assert capture_action_origin(hass,rule.entity_id,action,Context(id=context.id)) is None
            assert capture_action_origin(hass,"automation.foreign",action,context) is None
        hass.data["fixture_origin_callback"]=inspect_origin
        try:
            await rule.async_trigger({})
            direct=[*seen]
            assert len(direct)==1 and direct[0] is not None,seen
            origin=direct[0]
            assert origin.automation_id=="fixture_rule" and origin.step==0
            assert origin.config_revision==revision(raw) and origin.context.user_id is None
            await core_action.async_call_action_from_config(hass,config,{},origin.context)
            assert seen[-1] is None
            forced={"sequence":[config]}
            nested=Script(hass,[forced],"Nested device action","automation")
            rule.action_script=nested
            rule.raw_config={"id":"fixture_rule","actions":[forced]}
            await rule.async_trigger({})
            assert len(seen)==3 and seen[-1] is None,seen
        finally:
            await hass.async_stop()
    print("PASS Core dedicated device-action origin: exact live top-level step; reject outside, nested, copied step/context and foreign rule")


if __name__=="__main__":
    asyncio.run(run())

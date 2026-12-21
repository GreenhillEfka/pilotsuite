"""Isolated Core tests of the shipped config adapter, without device commands."""
import asyncio
from importlib.metadata import version
import tempfile
from types import MappingProxyType

import probatio as vol
from homeassistant import config_entries,loader
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.device_automation import action
from homeassistant.components.device_automation.exceptions import InvalidDeviceAutomationConfig
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import Context,HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr

from custom_components.pilotsuite_single_action import device_action,managed_scene_entry
from custom_components.pilotsuite_single_action.managed_scene_device_config import (
    ACTION_TYPE,DEVICE_IDENTIFIER,DOMAIN,
)


async def run():
    assert version("homeassistant")=="2026.12.2"
    with tempfile.TemporaryDirectory(prefix="ps-device-grant-") as directory:
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        entry=config_entries.ConfigEntry(data={"kind":managed_scene_entry.KIND},domain=DOMAIN,
            source=config_entries.SOURCE_IGNORE,version=1,minor_version=1,options={},
            subentries_data=None,discovery_keys=MappingProxyType({}),title="Inert Fixture",
            unique_id=managed_scene_entry.UNIQUE_ID)
        # Registry-only test: ignored entry avoids booting unrelated integrations.
        # Enrollment lifecycle and logged-in command path are separate tests.
        await hass.config_entries.async_add(entry)
        hass.data[managed_scene_entry.DATA_KEY]=entry.entry_id
        device=dr.async_get(hass).async_get_or_create(config_entry_id=entry.entry_id,
            identifiers={DEVICE_IDENTIFIER},name="Inert PilotSuite fixture")
        current={"domain":DOMAIN,"type":ACTION_TYPE,"device_id":device.id,
                 "scene_uid":"pilotsuite_"+"a"*32}
        calls=[]
        remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
        try:
            assert await action.async_validate_action_config(hass,current)==current
            assert device_action.validate_enrolled_action_config(hass,current)==current
            assert await device_action.async_get_actions(hass,device.id)==[]
            for bad in (current|{"device_id":"0"*32},current|{"service":"scene.turn_on"},
                        current|{"scene_uid":"{{ input }}" }):
                try:
                    await action.async_validate_action_config(hass,bad)
                except (vol.Invalid,InvalidDeviceAutomationConfig):
                    pass
                else:
                    raise AssertionError("unapproved device action config accepted")
            try:
                await action.async_call_action_from_config(hass,current,{},Context())
            except HomeAssistantError as err:
                assert "execution is not enabled" in str(err)
            else:
                raise AssertionError("a config-only action must not run")
            assert calls==[]
        finally:
            remove()
            await hass.async_stop()
    print("PASS Core managed scene device config: exact synthetic registry capability; denied invalid/reflected inputs and dispatch; zero service calls")


if __name__=="__main__":
    asyncio.run(run())

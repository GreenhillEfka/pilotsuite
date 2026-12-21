"""Isolated admin provisioning using Core's genuine device registry."""
import asyncio
from importlib.metadata import version
import tempfile
from types import MappingProxyType,SimpleNamespace

from homeassistant import config_entries,loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr

from custom_components.pilotsuite_single_action import managed_scene_entry
from custom_components.pilotsuite_single_action.managed_scene_device_config import DEVICE_IDENTIFIER,DOMAIN
from custom_components.pilotsuite_single_action.managed_scene_device_setup import ManagedSceneDeviceSetup


async def run():
    assert version("homeassistant")=="2026.12.2"
    with tempfile.TemporaryDirectory(prefix="ps-device-setup-") as directory:
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user("Inert admin",group_ids=[GROUP_ID_ADMIN])
        reader=await hass.auth.async_create_user("Inert reader",group_ids=[GROUP_ID_READ_ONLY])
        conn=SimpleNamespace(user_id=admin.id,refresh_token_id="fixture-admin-session")
        same_actor=SimpleNamespace(user_id=admin.id,refresh_token_id=conn.refresh_token_id)
        other=SimpleNamespace(user_id=reader.id,refresh_token_id="fixture-reader-session")

        async def auth(transport):
            return await hass.auth.async_get_user(transport.user_id)

        def entry_data(domain,uid):
            return config_entries.ConfigEntry(data={"kind":managed_scene_entry.KIND},domain=domain,
                source=config_entries.SOURCE_IGNORE,version=1,minor_version=1,options={},
                subentries_data=None,discovery_keys=MappingProxyType({}),title="Inert setup fixture",
                unique_id=uid,state=config_entries.ConfigEntryState.LOADED)

        entry=entry_data(DOMAIN,managed_scene_entry.UNIQUE_ID)
        foreign=entry_data("fixture_other","inert-foreign")
        await hass.config_entries.async_add(entry)
        await hass.config_entries.async_add(foreign)
        runtime=SimpleNamespace(entry_id=entry.entry_id)
        lock=asyncio.Lock()
        now=10
        setup=ManagedSceneDeviceSetup(hass,auth,lock,clock=lambda:now)
        registry=dr.async_get(hass)
        calls=[]
        remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
        states_before=tuple(hass.states.async_all())
        async def cmd(operation,actor=conn,**extra):
            return await setup.command(actor,{"operation":operation,**extra})
        try:
            assert (await cmd("status"))["status"]=="unavailable"
            hass.data[managed_scene_entry.DATA_KEY]=entry.entry_id
            hass.data[managed_scene_entry.RUNTIME_KEY]=runtime
            assert (await cmd("status",other))["status"]=="unavailable"
            assert (await cmd("status"))=={"status":"not_provisioned"}
            preview=await cmd("preview")
            assert preview["metadata_only"] and not registry.async_get_devices(identifiers={DEVICE_IDENTIFIER})
            assert (await cmd("confirm",same_actor,proof=preview["proof"],confirmed=True))["status"]=="unavailable"
            assert (await cmd("confirm",proof=preview["proof"],confirmed=False))["status"]=="unavailable"
            assert (await cmd("confirm",proof=preview["proof"],confirmed=True))["status"]=="unavailable"
            preview=await cmd("preview")
            now+=31
            assert (await cmd("confirm",proof=preview["proof"],confirmed=True))["status"]=="unavailable"
            preview=await cmd("preview")
            provisioned=await cmd("confirm",proof=preview["proof"],confirmed=True)
            assert provisioned["status"]=="provisioned"
            created=registry.async_get(provisioned["device_id"])
            assert created.config_entry_id==entry.entry_id and created.entry_type is dr.DeviceEntryType.SERVICE
            assert (await cmd("confirm",proof=preview["proof"],confirmed=True))["status"]=="unavailable"
            setup=ManagedSceneDeviceSetup(hass,auth,lock)
            assert await cmd("status")==await cmd("preview")==provisioned
            assert registry.async_get(created.id) is created
            conflicting=registry.async_get_or_create(config_entry_id=foreign.entry_id,
                identifiers={DEVICE_IDENTIFIER},name="Foreign fixture")
            assert (await cmd("preview"))["status"]=="conflict"
            assert registry.async_get(conflicting.id) is conflicting and registry.async_get(created.id) is created
            assert calls==[] and tuple(hass.states.async_all())==states_before
        finally:
            remove()
            await hass.async_stop()
    print("PASS Core scene device setup: opt-in, real metadata-only service device, idempotence, foreign conflict, zero state or service changes")


if __name__=="__main__":
    asyncio.run(run())

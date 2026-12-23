"""Optional staged config-entry lifecycle, independent of the YAML companion."""
import asyncio

from homeassistant.const import Platform

KIND="managed_scenes"
UNIQUE_ID="pilotsuite_managed_scenes"
DATA_KEY="pilotsuite_single_action.managed_scene_entries"
LOCK_KEY=DATA_KEY+".lock"
RUNTIME_KEY=DATA_KEY+".scene_runtime"
INVOCATION_KEY=DATA_KEY+".manual_invocation"
REVISION_FENCE_KEY=DATA_KEY+".revision_recovery_fences"
PLATFORMS=(Platform.SCENE,)

# Native scene enrollment is available after explicit HA config-flow opt-in.
# Existing YAML and the ordinary PilotSuite workspace do not auto-enroll.
STAGING_READY=True


async def setup_managed_entry(hass,entry):
    if (STAGING_READY is not True or entry.unique_id!=UNIQUE_ID or
        entry.data!={"kind":KIND} or entry.version!=1):
        return False
    lock=hass.data.setdefault(LOCK_KEY,asyncio.Lock())
    async with lock:
        if hass.data.get(DATA_KEY) is not None:
            return False
        hass.data[DATA_KEY]=entry.entry_id
        try:
            await hass.config_entries.async_forward_entry_setups(entry,PLATFORMS)
        except BaseException:
            if hass.data.get(DATA_KEY)==entry.entry_id:
                hass.data.pop(DATA_KEY)
                hass.data.pop(RUNTIME_KEY,None)
            raise
        return True


async def unload_managed_entry(hass,entry):
    lock=hass.data.setdefault(LOCK_KEY,asyncio.Lock())
    async with lock:
        if hass.data.get(DATA_KEY)!=entry.entry_id:
            return True
        runtime=hass.data.get(RUNTIME_KEY)
        if runtime is not None:
            if runtime.busy:
                return False
            runtime.closing=True
        try:
            unloaded=await hass.config_entries.async_unload_platforms(entry,PLATFORMS)
        except BaseException:
            if runtime is not None:runtime.closing=False
            raise
        if not unloaded and runtime is not None:runtime.closing=False
        if unloaded:
            hass.data.pop(DATA_KEY)
            hass.data.pop(RUNTIME_KEY,None)
        return unloaded

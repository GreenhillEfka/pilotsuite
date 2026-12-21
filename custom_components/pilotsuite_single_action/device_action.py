"""Home Assistant exact config adapter and private optional dispatch connector."""
import probatio as vol
from homeassistant.const import __version__ as CORE_VERSION
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr

from . import managed_scene_entry
from .managed_scene_device_config import device_action_config,exact_companion_device


def _literal(config):
    accepted=device_action_config(config)
    if not accepted:
        raise vol.Invalid("Not an exact PilotSuite managed scene action")
    return accepted


# Core may skip dynamic validators for unloaded config entries. Keep the
# literal syntax validator static so Core cannot skip it on that branch.
ACTION_SCHEMA=vol.Schema(_literal)


def validate_enrolled_action_config(hass, config):
    accepted=_literal(config)
    device=dr.async_get(hass).async_get(accepted["device_id"],include_composite_devices=False)
    if not exact_companion_device(device,hass.data.get(managed_scene_entry.DATA_KEY)):
        raise vol.Invalid("Managed scene action device is not enrolled")
    return accepted


async def async_get_actions(hass, device_id):
    # No selectable action in HA until a runtime dispatcher has passed
    # authority and no-device acceptance.
    return []


async def async_call_action_from_config(hass, config, variables, context):
    if CORE_VERSION!='2026.12.2':
        raise HomeAssistantError("PilotSuite managed scene automation execution is not enabled")
    from .managed_scene_device_dispatch import DedicatedSceneDispatcher,RUNTIME_KEY
    runtime=hass.data.get(RUNTIME_KEY)
    if type(runtime) is not DedicatedSceneDispatcher or runtime.hass is not hass:
        raise HomeAssistantError("PilotSuite managed scene automation execution is not enabled")
    validate_enrolled_action_config(hass,config)
    await runtime.execute(config,context)

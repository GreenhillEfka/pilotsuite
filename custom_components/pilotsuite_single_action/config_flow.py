"""Explicit admin-side enrollment for PilotSuite and optional scenes."""
import probatio as vol
from homeassistant import config_entries
from . import DOMAIN
from . import managed_scene_entry as scene_entry
from . import native_workspace_entry as workspace_entry
from . import ai_data_inference_entry as ai_entry,ai_decision_inference_entry as decision_entry


class PilotSuiteConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION=1

    async def async_step_user(self,user_input=None):
        options=["native_workspace","managed_scenes"]
        if ai_entry.PLATFORM_READY is True:options.append("ai_data_inference")
        if decision_entry.PLATFORM_READY is True:options.append("ai_decision_inference")
        return self.async_show_menu(step_id="user",menu_options=options)

    async def async_step_native_workspace(self,user_input=None):
        if self.hass.data.get(workspace_entry.YAML_OWNER) is True:
            return self.async_abort(reason="workspace_owned_by_yaml")
        await self.async_set_unique_id(workspace_entry.UNIQUE_ID)
        self._abort_if_unique_id_configured()
        if user_input is not None and user_input.get("confirm") is True:
            return self.async_create_entry(title="PilotSuite",data=workspace_entry.workspace_payload())
        errors={"base":"confirmation_required"} if user_input is not None else None
        return self.async_show_form(step_id="native_workspace",data_schema=vol.Schema({vol.Required("confirm"):bool}),
                                    errors=errors)

    async def async_step_managed_scenes(self,user_input=None):
        if scene_entry.STAGING_READY is not True:
            return self.async_abort(reason="managed_scenes_unavailable")
        await self.async_set_unique_id(scene_entry.UNIQUE_ID)
        self._abort_if_unique_id_configured()
        if user_input is not None and user_input.get("confirm") is True:
            return self.async_create_entry(title="PilotSuite: Managed Scenes",data={"kind":scene_entry.KIND})
        errors={"base":"confirmation_required"} if user_input is not None else None
        return self.async_show_form(step_id="managed_scenes",data_schema=vol.Schema({vol.Required("confirm"):bool}),
                                    errors=errors)

    async def async_step_ai_data_inference(self,user_input=None):
        if ai_entry.PLATFORM_READY is not True:
            return self.async_abort(reason="ai_data_inference_unavailable")
        await self.async_set_unique_id(ai_entry.UNIQUE_ID)
        self._abort_if_unique_id_configured()
        if user_input is not None:
            data={**user_input,"kind":ai_entry.KIND}
            if ai_entry.profile_from_data(data) is not None:
                return self.async_create_entry(title="PilotSuite Local Data",data=data)
        return self.async_show_form(step_id="ai_data_inference",data_schema=vol.Schema({
            vol.Required("host"):str,vol.Required("model"):str,
            vol.Required("global_confirm"):bool,vol.Required("local_inference_confirm"):bool,
        }),errors={"base":"ai_data_inference_invalid"} if user_input is not None else None)


    async def async_step_ai_decision_inference(self,user_input=None):
        if decision_entry.PLATFORM_READY is not True:
            return self.async_abort(reason="ai_decision_inference_unavailable")
        await self.async_set_unique_id(decision_entry.UNIQUE_ID)
        self._abort_if_unique_id_configured()
        if user_input is not None:
            data={**user_input,"kind":decision_entry.KIND}
            if decision_entry.profile_from_data(data) is not None:
                return self.async_create_entry(title="PilotSuite Local Decisions",data=data)
        return self.async_show_form(step_id="ai_decision_inference",data_schema=vol.Schema({
            vol.Required("host"):str,vol.Required("model"):str,vol.Required("global_confirm"):bool,
            vol.Required("local_inference_confirm"):bool,vol.Required("decision_estimates_confirm"):bool,
        }),errors={"base":"ai_decision_inference_invalid"} if user_input is not None else None)

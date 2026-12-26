"""Explicit admin-side enrollment for PilotSuite and optional scenes."""
import probatio as vol
from homeassistant import config_entries
from homeassistant.helpers import selector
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

    async def async_step_hassio(self,discovery_info):
        """The App discovery proposal never enrolls itself."""
        from homeassistant.helpers.service_info.hassio import HassioServiceInfo
        from . import stable_presentation_binding as presentation
        source=self.hass.data.get(DOMAIN)
        if (presentation.DISCOVERY_READY is not True or self.context.get('source')!=config_entries.SOURCE_HASSIO
                or type(discovery_info) is not HassioServiceInfo or not source or not source.native_workspace_active or not source._active()):
            return self.async_abort(reason='presentation_unavailable')
        if type(discovery_info.config) is not dict or discovery_info.config.get('addon')!=discovery_info.name:
            return self.async_abort(reason='presentation_changed')
        proposed=presentation.binding_from_discovery(slug=discovery_info.slug,uuid=discovery_info.uuid,
            config={key:value for key,value in discovery_info.config.items() if key!='addon'})
        current=await presentation.current_discovery(self.hass,discovery_info.uuid)
        if not proposed or not current or current[0]!=proposed:
            return self.async_abort(reason='presentation_changed')
        await self.async_set_unique_id(presentation.UNIQUE_ID)
        self._abort_if_unique_id_configured()
        self._presentation_proposal=current
        return await self.async_step_hassio_confirm()

    async def async_step_hassio_confirm(self,user_input=None):
        from . import stable_presentation_binding as presentation
        source=self.hass.data.get(DOMAIN)
        proposed=getattr(self,'_presentation_proposal',None)
        if presentation.DISCOVERY_READY is not True or not proposed or not source or not source.native_workspace_active or not source._active():
            return self.async_abort(reason='presentation_unavailable')
        binding,_version=proposed
        errors=None
        if user_input is not None:
            # Native Core's config-entry flow API has its own admin gate.
            # Require the administrator to compare the independently visible
            # public CA fingerprint; no automatic pairing from discovery.
            if user_input.get('confirm') is not True or user_input.get('fingerprint')!=binding.fingerprint:
                errors={'base':'presentation_confirmation_required'}
            else:
                current=await presentation.current_discovery(self.hass,binding.discovery_uuid)
                if current!=proposed or not source._active():return self.async_abort(reason='presentation_changed')
                async def still_context():
                    return source._active() and source.native_workspace_active and await presentation.current_discovery(self.hass,binding.discovery_uuid)==current
                verified=await presentation.read_bound_snapshot(binding,current[1],current=still_context)
                if not verified or await presentation.current_discovery(self.hass,binding.discovery_uuid)!=current or not source._active():
                    return self.async_abort(reason='presentation_changed')
                return self.async_create_entry(title='PilotSuite · Presentation binding',data=binding.data())
        return self.async_show_form(step_id='hassio_confirm',data_schema=vol.Schema({vol.Required('confirm'):bool,vol.Required('fingerprint'):str}),
            description_placeholders={'host':presentation.HOST,'fingerprint':binding.fingerprint},errors=errors)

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

    async def async_step_native_hermes(self,user_input=None):
        # The stock PilotSuite App configuration is the single credential
        # owner. An old/stale native flow must never create or replace it.
        return self.async_abort(reason="native_hermes_unavailable")

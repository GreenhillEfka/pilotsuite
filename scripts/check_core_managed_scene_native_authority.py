"""Actual rule-file/scene-store authority with genuine Core and one inert light."""
import asyncio
import json
import logging
from datetime import timedelta
from pathlib import Path
from importlib.metadata import version
import tempfile
from types import MappingProxyType,SimpleNamespace
from unittest.mock import patch

from homeassistant import config_entries,loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.auth.permissions.const import POLICY_READ,POLICY_CONTROL
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.automation.const import DATA_COMPONENT
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.device_automation import action
from homeassistant.components.scene.const import DATA_COMPONENT as SCENE_COMPONENT
from homeassistant.components.config.automation import EditAutomationConfigView
from homeassistant.config import AUTOMATION_CONFIG_PATH
from homeassistant.components.trace.const import DATA_TRACE
from homeassistant.core import Context,HomeAssistant,callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr
from homeassistant.helpers.config_validation import string
from homeassistant.helpers.entity_component import EntityComponent
from homeassistant.helpers.entity_platform import EntityPlatform
from homeassistant.helpers.script import Script
from homeassistant.helpers.storage import Store

from custom_components.pilotsuite_single_action import Decisions,device_action,managed_scene_entry
from custom_components.pilotsuite_single_action.managed_scene_device_authority import DedicatedSceneAuthority,native_automation_identity
from custom_components.pilotsuite_single_action.managed_scene_native_adapter import ManagedSceneNativeAdapter
from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore
from custom_components.pilotsuite_single_action.native import current,workspace_listing
from custom_components.pilotsuite_single_action.scene import async_setup_entry
from custom_components.pilotsuite_single_action.managed_scene_device_config import (
    ACTION_TYPE,DEVICE_IDENTIFIER,DOMAIN,KIND,
)
from custom_components.pilotsuite_single_action.managed_scene_device_dispatch import (
    DedicatedSceneDispatcher,RUNTIME_KEY,
)
from custom_components.pilotsuite_single_action.managed_scene_invocation import ManualSceneInvocation


async def run():
    assert version("homeassistant")=="2026.12.2"
    with tempfile.TemporaryDirectory(prefix="ps-device-dispatch-") as directory:
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        hass.data[DATA_TRACE]={}
        owner=await hass.auth.async_create_user("Inert scene admin",group_ids=[GROUP_ID_ADMIN])
        entry=config_entries.ConfigEntry(data={"kind":managed_scene_entry.KIND},domain=DOMAIN,
            source=config_entries.SOURCE_IGNORE,version=1,minor_version=1,options={},
            subentries_data=None,discovery_keys=MappingProxyType({}),title="Inert Fixture",
            unique_id=managed_scene_entry.UNIQUE_ID,state=config_entries.ConfigEntryState.LOADED)
        await hass.config_entries.async_add(entry)
        hass.data[managed_scene_entry.DATA_KEY]=entry.entry_id
        device=dr.async_get(hass).async_get_or_create(config_entry_id=entry.entry_id,
            identifiers={DEVICE_IDENTIFIER},name="Inert PilotSuite fixture")
        uid="pilotsuite_"+"a"*32
        labels=lr.async_get(hass)
        ancestor=labels.async_create("Habitus Zone").label_id
        tag=labels.async_create("Fixture Scene Scope").label_id
        area=ar.async_get(hass).async_create("Fixture Scene Scope",labels={tag})
        registry=er.async_get(hass)
        anchor=registry.async_get_or_create("binary_sensor","fixture_inert","presence",suggested_object_id="fixture_zone")
        registry.async_update_entity(anchor.entity_id,area_id=area.id,labels={tag,ancestor})
        scene_zone=anchor.entity_id
        hass.states.async_set(scene_zone,"on",{"device_class":"occupancy"})
        rule_reg=registry.async_get_or_create("automation","automation","inert_rule",suggested_object_id="inert_rule")
        registry.async_update_entity(rule_reg.entity_id,area_id=area.id,labels={tag})
        hass.states.async_set(rule_reg.entity_id,"on",{"id":"inert_rule"})
        active_config={"domain":DOMAIN,"type":ACTION_TYPE,"device_id":device.id,"scene_uid":uid}
        raw={"id":"inert_rule","actions":[active_config]}
        script=Script(hass,[active_config],"Inert dedicated action","automation")
        rule=AutomationEntity("inert_rule","Inert dedicated action",[],None,script,False,None,None,
                              raw,None,{"stored_traces":4})
        rule.hass=hass
        rule.entity_id=rule_reg.entity_id
        @callback
        def no_publication():
            pass
        script.change_listener=no_publication
        hass.data[DATA_COMPONENT]=SimpleNamespace(get_entity=lambda key:rule if key==rule.entity_id else None)

        lamp=registry.async_get_or_create("light","fixture_inert","light1",suggested_object_id="fixture_inert")
        registry.async_update_entity(lamp.entity_id,area_id=area.id,labels={tag})
        hass.states.async_set(lamp.entity_id,"on")
        scene_store=ManagedSceneStore(Path(hass.config.path(".storage")))
        scene_store.path.parent.mkdir(exist_ok=True)
        scene_store.add(scene_zone,"Fixture managed scene",{lamp.entity_id:{"state":"off"}},
                        {lamp.entity_id:lamp.id},uid=uid)
        logger=logging.getLogger(__name__)
        hass.data[SCENE_COMPONENT]=EntityComponent(logger,"scene",hass)
        scene_platform=EntityPlatform(hass=hass,logger=logger,domain="scene",platform_name=DOMAIN,
            platform=None,scan_interval=timedelta(seconds=30),entity_namespace=None)
        scene_platform.config_entry=entry
        pending=[]
        def enqueue(entities):
            pending.append(hass.async_create_task(scene_platform.async_add_entities(entities)))
        await async_setup_entry(hass,entry,enqueue)
        await asyncio.gather(*pending)
        scene_id=registry.async_get_entity_id("scene",DOMAIN,uid)
        assert scene_id and hass.data[SCENE_COMPONENT].get_entity(scene_id) is not None
        source=await Decisions.open(hass)
        hass.data[DOMAIN]=source
        view=EditAutomationConfigView("automation","config",AUTOMATION_CONFIG_PATH,string,data_schema=lambda x:x)
        rule_file=Path(hass.config.path(AUTOMATION_CONFIG_PATH))
        rule_file.write_text(json.dumps([raw]),encoding="utf-8")
        adapter=ManagedSceneNativeAdapter(hass,source,scene_store,registry=registry,workspace_listing=workspace_listing,
            current=current,policy_read=POLICY_READ,policy_control=POLICY_CONTROL,
            enabled_check=lambda:hass.data.get(managed_scene_entry.RUNTIME_KEY) is not None)
        authority=DedicatedSceneAuthority(hass,source=source,scene_adapter=adapter,view_for=lambda _:view)
        assert authority._active_owner(owner),(owner.is_active,owner.is_admin,source._active(),entry.state)
        assert native_automation_identity(hass,owner,scene_zone,rule.entity_id)
        scope=adapter.current_scope(owner,scene_zone)
        assert scope and lamp.entity_id in scope[1],(scope,workspace_listing(hass,registry,owner,scene_zone),current(hass,scene_zone,lamp.entity_id))
        assert await view.read_config(hass)==[raw]
        approved=await authority.current(owner.id,scene_zone,rule.entity_id,uid,0)
        assert approved is not None
        grant={"action_kind":KIND,"owner":owner.id,"zone":scene_zone,"rule":rule.entity_id,
               "scene_uid":uid,"step":0,"original_fingerprint":approved.draft.fingerprint,
               "original_rule_revision":approved.draft.rule_revision}
        viewer=await hass.auth.async_create_user("Inert scene viewer",group_ids=[GROUP_ID_READ_ONLY])
        assert await authority.current(viewer.id,scene_zone,rule.entity_id,uid,0) is None
        recorded=[];entered=asyncio.Event();release=asyncio.Event()
        async def inert(call):
            assert call.data["entity_id"]==lamp.entity_id,call.data
            recorded.append(call.context)
            entered.set();await release.wait()
            hass.states.async_set(lamp.entity_id,"off",context=call.context)
        hass.services.async_register("light","turn_off",inert)
        store=Store(hass,1,"fixture_private_grant",private=True,atomic_writes=True)
        async def read_grants():
            return await Store(hass,1,"fixture_private_grant",private=True,read_only=True).async_load()

        mode="exact"
        validator=ManualSceneInvocation(hass,registry=registry,workspace_listing=workspace_listing,
            current=current,enabled=lambda:source._active())
        dispatcher=DedicatedSceneDispatcher(hass,grant_lock=asyncio.Lock(),read_persisted=read_grants,
                                            resolve_current=authority.resolve_current,validator=validator,
                                            activation_permit=lambda intent:hass.data[managed_scene_entry.RUNTIME_KEY].activation_permit(intent))
        hass.data[RUNTIME_KEY]=dispatcher
        positive=device_action.async_call_action_from_config
        rejected=[]
        contexts=[]
        async def record_callback(hass,config,variables,context):
            contexts.append(context)
            try:
                await positive(hass,config,variables,context)
            except HomeAssistantError:
                rejected.append(mode)
                return
            if mode=="exact":
                try:
                    await positive(hass,config,variables,context)
                except HomeAssistantError:
                    rejected.append("replay")
                else:
                    raise AssertionError("same native step was allowed twice")
        try:
            assert await action.async_validate_action_config(hass,active_config)==active_config
            await store.async_save([grant])
            with patch.object(device_action,"async_call_action_from_config",record_callback):
                execution=hass.async_create_task(rule.async_trigger({}))
                await asyncio.wait_for(entered.wait(),5)
                live_runtime=hass.data[managed_scene_entry.RUNTIME_KEY]
                assert uid in live_runtime.busy and not live_runtime.fence_edit(scene_store.list()[0])
                release.set();await execution
                assert len(recorded)==1 and recorded[0] is contexts[0]
                assert recorded[0].user_id is None
                assert hass.states.get(lamp.entity_id).state=="off"
                for denied in ("stale","changed_target","ambiguous","revoked"):
                    mode=denied
                    hass.states.async_set(lamp.entity_id,"on")
                    if denied=="stale":
                        rule_file.write_text(json.dumps([raw|{"alias":"Changed on disk"}]),encoding="utf-8")
                    else:
                        rule_file.write_text(json.dumps([raw]),encoding="utf-8")
                    registry.async_update_entity(lamp.entity_id,labels=set() if denied=="changed_target" else {tag})
                    await store.async_save([] if denied=="revoked" else [grant,grant] if denied=="ambiguous" else [grant])
                    await rule.async_trigger({})
                    assert hass.states.get(lamp.entity_id).state=="on",denied
            assert rejected==["replay","stale","changed_target","ambiguous","revoked"],rejected
            assert len(recorded)==1
            # Keep the original contents: the monotonic revision alone must
            # invalidate the old persisted native grant after reload.
            runtime=hass.data[managed_scene_entry.RUNTIME_KEY]
            original,=scene_store.list()
            async with runtime.activation_permit(approved.intent):
                assert not runtime.fence_edit(original)
            assert runtime.fence_edit(original)
            assert await authority.current(owner.id,scene_zone,rule.entity_id,uid,0) is None
            await scene_platform.async_reset()
            updated=scene_store.replace_owned_revision(original,original.name,
                {lamp.entity_id:original.targets[lamp.id]["state"]},{lamp.entity_id:lamp.id})
            assert updated.revision==2
            hass.data.pop(managed_scene_entry.RUNTIME_KEY)
            pending.clear();await async_setup_entry(hass,entry,enqueue);await asyncio.gather(*pending)
            fresh=await authority.current(owner.id,scene_zone,rule.entity_id,uid,0)
            assert fresh and fresh.draft.fingerprint!=approved.draft.fingerprint and fresh.intent.revision==2
            await store.async_save([grant]);mode="revision_stale"
            with patch.object(device_action,"async_call_action_from_config",record_callback):
                await rule.async_trigger({})
            assert rejected[-1]=="revision_stale" and len(recorded)==1
        finally:
            hass.data.pop(RUNTIME_KEY,None)
            await hass.async_stop()
    print("PASS Core native authority: actual editable disk rule and loaded rule, native zone and scene store authorize one inert action; subsequent stale/removal/replay/revoke denied")


if __name__=="__main__":
    asyncio.run(run())

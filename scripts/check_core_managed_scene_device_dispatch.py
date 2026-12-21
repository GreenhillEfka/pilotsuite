"""Disposable Core dedicated action with a real, inert light service.

No config flow, production grant resolver, household data, or network access.
"""
import asyncio
from importlib.metadata import version
import tempfile
from types import MappingProxyType,SimpleNamespace
from unittest.mock import patch

from homeassistant import config_entries,loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.automation.const import DATA_COMPONENT
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.device_automation import action
from homeassistant.components.trace.const import DATA_TRACE
from homeassistant.core import Context,HomeAssistant,callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr,entity_registry as er
from homeassistant.helpers.script import Script
from homeassistant.helpers.storage import Store

from custom_components.pilotsuite_single_action import device_action,managed_scene_entry
from custom_components.pilotsuite_single_action.automation_yaml import revision
from custom_components.pilotsuite_single_action.managed_scene_device_config import (
    ACTION_TYPE,DEVICE_IDENTIFIER,DOMAIN,KIND,
)
from custom_components.pilotsuite_single_action.managed_scene_device_dispatch import (
    DedicatedSceneDispatcher,RUNTIME_KEY,VerifiedGrant,
)
from custom_components.pilotsuite_single_action.managed_scene_invocation import ManualSceneInvocation
from custom_components.pilotsuite_single_action.managed_scene_platform import Binding,SceneIntent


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
            unique_id=managed_scene_entry.UNIQUE_ID)
        await hass.config_entries.async_add(entry)
        hass.data[managed_scene_entry.DATA_KEY]=entry.entry_id
        device=dr.async_get(hass).async_get_or_create(config_entry_id=entry.entry_id,
            identifiers={DEVICE_IDENTIFIER},name="Inert PilotSuite fixture")
        uid="pilotsuite_"+"a"*32
        scene_zone="binary_sensor.fixture_zone"
        active_config={"domain":DOMAIN,"type":ACTION_TYPE,"device_id":device.id,"scene_uid":uid}
        raw={"id":"inert_rule","actions":[active_config]}
        script=Script(hass,[active_config],"Inert dedicated action","automation")
        rule=AutomationEntity("inert_rule","Inert dedicated action",[],None,script,False,None,None,
                              raw,None,{"stored_traces":4})
        rule.hass=hass
        rule.entity_id="automation.inert_rule"
        @callback
        def no_publication():
            pass
        script.change_listener=no_publication
        hass.data[DATA_COMPONENT]=SimpleNamespace(get_entity=lambda key:rule if key==rule.entity_id else None)

        registry=er.async_get(hass)
        lamp=registry.async_get_or_create("light","fixture_inert","light1",suggested_object_id="fixture_inert")
        hass.states.async_set(lamp.entity_id,"on")
        bound=Binding(lamp.id,lamp.entity_id,scene_zone,"b1")
        intent=SceneIntent(uid,scene_zone,(bound,),{lamp.entity_id:{"state":"off"}})
        fingerprint="a"*64
        grant={"action_kind":KIND,"owner":owner.id,"zone":scene_zone,"rule":rule.entity_id,
               "scene_uid":uid,"step":0,"original_fingerprint":fingerprint,"original_rule_revision":revision(raw)}
        recorded=[]
        async def inert(call):
            assert call.data["entity_id"]==lamp.entity_id,call.data
            recorded.append(call.context)
            hass.states.async_set(lamp.entity_id,"off",context=call.context)
        hass.services.async_register("light","turn_off",inert)
        store=Store(hass,1,"fixture_private_grant",private=True,atomic_writes=True)
        async def read_grants():
            return await Store(hass,1,"fixture_private_grant",private=True,read_only=True).async_load()

        mode="exact"
        async def resolve_current(row,origin,sanitized):
            assert origin.context.user_id is None and sanitized==active_config
            assert row==grant
            return VerifiedGrant(owner.id,"b"*64 if mode=="stale" else fingerprint,intent)
        validator=ManualSceneInvocation(hass,registry=registry,
            workspace_listing=lambda *_:{"members":[{"entity":lamp.entity_id}]},
            current=lambda *_:(SimpleNamespace(registry_id=lamp.id,zone_id=scene_zone,member_id=lamp.entity_id,
                revision="changed" if mode=="changed_target" else "b1"),hass.states.get(lamp.entity_id)),
            enabled=lambda:True)
        dispatcher=DedicatedSceneDispatcher(hass,grant_lock=asyncio.Lock(),read_persisted=read_grants,
                                            resolve_current=resolve_current,validator=validator)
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
                await rule.async_trigger({})
                assert len(recorded)==1 and recorded[0] is contexts[0]
                assert recorded[0].user_id is None
                assert hass.states.get(lamp.entity_id).state=="off"
                for denied in ("stale","changed_target","ambiguous","revoked"):
                    mode=denied
                    hass.states.async_set(lamp.entity_id,"on")
                    await store.async_save([] if denied=="revoked" else [grant,grant] if denied=="ambiguous" else [grant])
                    await rule.async_trigger({})
                    assert hass.states.get(lamp.entity_id).state=="on",denied
            assert rejected==["replay","stale","changed_target","ambiguous","revoked"],rejected
            assert len(recorded)==1
        finally:
            hass.data.pop(RUNTIME_KEY,None)
            await hass.async_stop()
    print("PASS Core dedicated one-shot scene dispatch: exact context to one inert leaf; stale/replay/ambiguity/revocation denied")


if __name__=="__main__":
    asyncio.run(run())

"""Isolated genuine Core ownership, unload/edit/reload revision seam.

This is not a config flow/deployment or installed-catalog acceptance test.
No live HA, network, or dependency replacement is used.
"""
import asyncio
from datetime import timedelta
from importlib.metadata import version
import logging
from pathlib import Path
import tempfile
from types import SimpleNamespace

from homeassistant import config_entries,loader
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.homeassistant.scene import HomeAssistantScene,SceneConfig
from homeassistant.const import EVENT_CALL_SERVICE,STATE_UNAVAILABLE
from homeassistant.core import HomeAssistant,State
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_platform import EntityPlatform

from custom_components.pilotsuite_single_action import managed_scene_entry,scene
from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore
from custom_components.pilotsuite_single_action.managed_scene_revision import prepare_revision,commit_revision,REVISION_EDIT_READY
from custom_components.pilotsuite_single_action.managed_scene_save import Preview,ScopeBinding,SaveRefused
from custom_components.pilotsuite_single_action.managed_scene_edited_draft import DraftCapability
from custom_components.pilotsuite_single_action.managed_scene_receipts import Principal
from dataclasses import replace
from homeassistant.helpers import label_registry as lr


async def run():
    assert version("homeassistant") in ("2026.12.2","2026.12.3")
    assert REVISION_EDIT_READY is False
    assert managed_scene_entry.STAGING_READY is True
    with tempfile.TemporaryDirectory(prefix="ps-r5-registry-") as directory:
        path=Path(directory)
        path.joinpath(".storage").mkdir()
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        platform=EntityPlatform(hass=hass,logger=logging.getLogger(__name__),domain="scene",
                                platform_name="pilotsuite_single_action",platform=None,
                                scan_interval=timedelta(seconds=30),entity_namespace=None)
        entry=SimpleNamespace(entry_id="fixture-entry")
        # No mock for entity registration: the callback queues genuine Core
        # EntityPlatform.async_add_entities, then the fixture awaits that task.
        pending=[]
        def enqueue(entities):
            pending.append(hass.async_create_task(platform.async_add_entities(entities)))
        store=ManagedSceneStore(path/".storage")
        hass.states.async_set("light.fixture_inert","off")
        legacy_platform=EntityPlatform(hass=hass,logger=logging.getLogger(__name__),domain="scene",
                                       platform_name="homeassistant",platform=None,
                                       scan_interval=timedelta(seconds=30),entity_namespace=None)
        legacy_entity=HomeAssistantScene(hass,SceneConfig("fixture-legacy","Legacy fixture",None,
            {"light.fixture_inert":State("light.fixture_inert","off")}))
        await legacy_platform.async_add_entities([legacy_entity])
        assert legacy_entity.entity_id=="scene.legacy_fixture"
        initial=hass.states.get("light.fixture_inert")
        legacy=hass.states.get("scene.legacy_fixture")
        calls=[]
        remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
        record=store.add("binary_sensor.fixture_zone","New room scene",
                        {"light.fixture_inert":{"state":"off"}},{"light.fixture_inert":"fixture-id"})
        try:
            try:
                await scene.async_setup_entry(hass,entry,enqueue)
            except RuntimeError as err:
                assert "not enrolled" in str(err)
            else:
                raise AssertionError("production staging unexpectedly active")
            registry=er.async_get(hass)
            assert registry.async_get_entity_id("scene","pilotsuite_single_action",record.uid) is None
            assert not pending
            hass.data[managed_scene_entry.DATA_KEY]=entry.entry_id
            await scene.async_setup_entry(hass,entry,enqueue)
            await asyncio.gather(*pending)
            found=registry.async_get_entity_id("scene","pilotsuite_single_action",record.uid)
            assert found and hass.states.get(found) is not None
            assert hass.states.get("scene.legacy_fixture") is legacy
            assert hass.states.get("light.fixture_inert") is initial
            assert calls==[]
            label=lr.async_get(hass).async_create("Fixture preserved scene label")
            registry.async_update_entity(found,labels={label.label_id})
            principal=Principal(object(),"fixture-admin","fixture-session")
            preview=Preview(principal.actor,principal.refresh,record.zone,"scope-v1",
                {"light.fixture_inert":ScopeBinding("fixture-id","binding-v1")},
                {"light.fixture_inert":{"state":"off"}})
            capabilities={"light.fixture_inert":DraftCapability(("onoff",),True,True)}
            plan=prepare_revision(principal,preview,capabilities,record=record,name="Edited room scene",
                desired=[{"entity":"light.fixture_inert","state":"on"}],now=1)
            assert store.list()==(record,)
            args=dict(principal=principal,preview=preview,capabilities=capabilities,now=2,
                      confirmed=True,currently_authorized=True,unloaded_proved=False)
            try:
                commit_revision(store,plan,**args)
            except SaveRefused:pass
            else:raise AssertionError("loaded runtime edit")
            await platform.async_reset()
            # Core retains the native registry identity and writes its
            # unavailable placeholder after unloading an enabled entity.
            assert found not in platform.entities
            assert hass.states.get(found).state==STATE_UNAVAILABLE
            assert registry.async_get_entity_id("scene","pilotsuite_single_action",record.uid)==found
            assert hass.states.get("scene.legacy_fixture") is legacy
            assert hass.states.get("light.fixture_inert") is initial and not calls
            # Explicitly unloaded fixture platform; no production API accepts
            # this proof yet. A caller-supplied boolean is not a trusted proof.
            args["unloaded_proved"]=True
            for change in ({"confirmed":False},{"currently_authorized":False},{"now":31},
                           {"principal":Principal(object(),principal.actor,principal.refresh)},
                           {"preview":replace(preview,config_revision="other")}):
                try:commit_revision(store,plan,**{**args,**change})
                except SaveRefused:pass
                else:raise AssertionError("invalid revision intent accepted")
            assert store.list()==(record,)
            edited=commit_revision(store,plan,**args)
            assert edited.uid==record.uid and edited.revision==2
            assert edited.targets["fixture-id"]["state"]=={"state":"on","color_mode":"onoff"}
            try:commit_revision(store,plan,**args)
            except ValueError as error:assert str(error)=="revision_conflict"
            else:raise AssertionError("stale revision accepted")
            hass.data.pop(managed_scene_entry.RUNTIME_KEY)
            pending.clear()
            await scene.async_setup_entry(hass,entry,enqueue)
            await asyncio.gather(*pending)
            assert registry.async_get_entity_id("scene","pilotsuite_single_action",record.uid)==found
            assert registry.async_get(found).labels=={label.label_id}
            assert platform.entities[found]._record==edited
            assert hass.states.get("light.fixture_inert") is initial and not calls
            assert hass.states.get("scene.legacy_fixture") is legacy
        finally:
            remove()
            await hass.async_stop()
    print("PASS Core staged owned scene revision, stable registry/label, stale and loaded denial, zero service calls")


if __name__=="__main__":
    asyncio.run(run())

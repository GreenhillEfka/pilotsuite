"""Disposable Core fixture: only synthetic registry/state, no device services."""
import argparse
import asyncio
from importlib.metadata import version
import json
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path
import shutil
import tempfile

from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.components.network import network
from homeassistant.core import Context, SupportsResponse
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr

from test_native_workspace_install_core import DOMAIN, ROOT, boot, no_adapters


async def main(expected_core):
    assert version("homeassistant")==expected_core,version("homeassistant")
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix="pilotsuite-zone-context-") as temp:
        shutil.copytree(ROOT / "custom_components" / DOMAIN, Path(temp) / "custom_components" / DOMAIN,
                        ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        hass = await boot(temp, yaml_owned=True, fixture_scene=True)
        try:
            admin = await hass.auth.async_create_user("Synthetic admin", group_ids=[GROUP_ID_ADMIN])
            reader = await hass.auth.async_create_user("Synthetic reader", group_ids=[GROUP_ID_USER])
            labels = lr.async_get(hass)
            general = labels.async_create("Habitus Zone").label_id
            tag = labels.async_create("Fixture Context").label_id
            area = ar.async_get(hass).async_create("Fixture Context", labels={tag})
            registry = er.async_get(hass)
            anchor = registry.async_get_or_create("binary_sensor", "fixture", "context_presence", suggested_object_id="fixture_zone")
            registry.async_update_entity(anchor.entity_id, area_id=area.id, labels={tag, general})
            sensor = registry.async_get_or_create("sensor", "fixture", "context_temp", suggested_object_id="fixture_temp")
            registry.async_update_entity(sensor.entity_id, area_id=area.id, labels={tag})
            hass.states.async_set(anchor.entity_id, "on", {"device_class": "occupancy", "friendly_name": "Fixture Zone"})
            hass.states.async_set(sensor.entity_id, "21.5", {"device_class": "temperature", "unit_of_measurement": "°C"})
            # Neither arbitrary activation nor ending through an actor-id-only
            # service may be exposed. A real user attribution alone is not the
            # native session/preview still required by the established end route.
            for mutating in ("activate_zone", "end_zone", "set_zone_presence"):
                assert not hass.services.has_service(DOMAIN,mutating)
            for registered in hass.services.async_services()[DOMAIN]:
                assert hass.services.supports_response(DOMAIN,registered) is SupportsResponse.ONLY
            name = "get_zone_context"
            assert hass.services.has_service(DOMAIN, name)
            assert hass.services.supports_response(DOMAIN, name) is SupportsResponse.ONLY
            async def read(user_id, target=anchor.entity_id):
                return await hass.services.async_call(DOMAIN, name, {"anchor": target}, blocking=True,
                                                      return_response=True, context=Context(user_id=user_id))
            assert await read(admin.id) == {"zone": "Fixture Zone", "presence": "on",
                                            "readings": [{"kind": "temperature", "value": 21.5, "unit": "°C"}]}
            for actor, target in [(None, anchor.entity_id), (reader.id, anchor.entity_id), (admin.id, "binary_sensor.other")]:
                try:
                    await read(actor, target)
                except ServiceValidationError:
                    pass
                else:
                    raise AssertionError("unexpected context response")
            hass.states.async_set(anchor.entity_id, "unknown", {"device_class": "occupancy", "friendly_name": "Fixture Zone"})
            assert await read(admin.id) == {"zone": "Fixture Zone", "presence": "unknown", "readings": [{"kind": "temperature", "value": 21.5, "unit": "°C"}]}
            assert hass.states.get(sensor.entity_id).state == "21.5"
            # Genuine Core service registration/auth/registry dispatch and
            # production aggregate projection; synthetic Recorder rows only.
            hass.states.async_set(anchor.entity_id,"on",{"device_class":"occupancy","friendly_name":"Fixture Zone"})
            # Actual Core registry and state machine; deliberately no Cover service or hardware.
            from custom_components.pilotsuite_single_action.native import workspace_listing,current
            cover=registry.async_get_or_create("cover","fixture","read_only_shade",suggested_object_id="fixture_shade")
            registry.async_update_entity(cover.entity_id, area_id=area.id,labels={tag})
            hass.states.async_set(cover.entity_id,"open",{"device_class":"shade","current_position":40,"supported_features":15})
            projection=workspace_listing(hass,registry,admin,anchor.entity_id)
            row,=projection["covers"]
            assert row["entity"]==cover.entity_id and row["kind"]=="shade" and row["position"]==40 and row["original"] is True
            assert cover.entity_id not in {item["entity"] for item in projection["members"]}
            assert current(hass,anchor.entity_id,cover.entity_id) is None  # generic grants/actions remain out
            hass.states.async_set(cover.entity_id,"open",{"device_class":"garage","current_position":40,"supported_features":15})
            assert workspace_listing(hass,registry,admin,anchor.entity_id)["covers"]==[]
            hass.states.async_set(cover.entity_id,"unknown",{"device_class":"shade","current_position":40,"supported_features":15})
            assert workspace_listing(hass,registry,admin,anchor.entity_id)["covers"]==[]
            hass.states.async_set(cover.entity_id,"open",{"device_class":"shade","current_position":40,"supported_features":15})
            registry.async_update_entity(cover.entity_id,labels=set())
            assert workspace_listing(hass,registry,admin,anchor.entity_id)["covers"]==[]
            hass.states.async_remove(cover.entity_id)
            light=registry.async_get_or_create("light","fixture","activity_light",suggested_object_id="fixture_lamp")
            registry.async_update_entity(light.entity_id,area_id=area.id,labels={tag})
            hass.states.async_set(light.entity_id,"on",{"friendly_name":"Fixture light"})
            activity="get_zone_activity"
            assert hass.services.has_service(DOMAIN,activity)
            assert hass.services.supports_response(DOMAIN,activity) is SupportsResponse.ONLY
            calls=[]
            async def recorder_executor(fn,h,start,end,entities,*args):
                assert set(entities)=={anchor.entity_id,light.entity_id}
                assert end-start==timedelta(hours=2)
                calls.append(tuple(entities))
                def row(entity,value,when):
                    return SimpleNamespace(entity_id=entity,state=value,last_changed=when,attributes={})
                return {anchor.entity_id:[row(anchor.entity_id,"off",start),row(anchor.entity_id,"on",start+timedelta(minutes=1))],
                        light.entity_id:[row(light.entity_id,"off",start),row(light.entity_id,"on",start+timedelta(minutes=2))]}
            async def activity_read(user_id):
                return await hass.services.async_call(DOMAIN,activity,{"anchor":anchor.entity_id},blocking=True,
                                                       return_response=True,context=Context(user_id=user_id))
            from homeassistant.components import recorder
            with patch.object(recorder,"get_instance",return_value=SimpleNamespace(async_add_executor_job=recorder_executor)):
                result=await activity_read(admin.id)
                assert result=={"status":"observed","observation_hours":2,"coverage_confirmed":False,"origin":"unknown",
                    "light_entities":1,"series_with_known_gaps":0,"presence_starts":1,"light_ons":1,
                    "starts_with_near_light_on":1,"near_light_ons":1},result
                for actor in (None,reader.id):
                    try:await activity_read(actor)
                    except ServiceValidationError:pass
                    else:raise AssertionError("unexpected activity result")
                assert len(calls)==1
            assert hass.states.get(light.entity_id).state=="on"
            # Genuine current Core registry binding, canonical bounded read
            # and pattern projection with synthetic six-hour Recorder rows.
            # The WS response boundary is separately exercised by AST tests.
            from custom_components.pilotsuite_single_action.services import _activity_scope
            from custom_components.pilotsuite_single_action.zone_recorder_window import read_significant_zone_window
            from custom_components.pilotsuite_single_action.zone_activity_evidence import observed_habitus_summary
            identity=_activity_scope(hass,admin,anchor.entity_id)
            assert identity and [row[0] for row in identity[1]]==[light.entity_id]
            async def pattern_executor(fn,h,start,end,entities,*args):
                assert set(entities)=={anchor.entity_id,light.entity_id} and end-start==timedelta(hours=6)
                def row(entity,value,minutes):
                    return SimpleNamespace(entity_id=entity,state=value,last_changed=start+timedelta(minutes=minutes),attributes={})
                return {anchor.entity_id:[row(anchor.entity_id,"off",0),row(anchor.entity_id,"on",1),
                                          row(anchor.entity_id,"off",4),row(anchor.entity_id,"on",5)],
                        light.entity_id:[row(light.entity_id,"off",0),row(light.entity_id,"on",2),
                                         row(light.entity_id,"off",3),row(light.entity_id,"on",6)]}
            scope={anchor.entity_id,light.entity_id}
            with patch.object(recorder,"get_instance",return_value=SimpleNamespace(async_add_executor_job=pattern_executor)):
                rows,start,end=await read_significant_zone_window(hass,scope,hours=6)
                pattern=await hass.async_add_executor_job(observed_habitus_summary,anchor.entity_id,rows,scope,start,end,True)
            assert _activity_scope(hass,admin,anchor.entity_id)==identity
            assert pattern["light_patterns"]["lights"]==[{"entity":light.entity_id,"light_ons":2,"near_light_ons":2,
                "arrival_starts_with_near_light_on":2,"light_series_known_gap":False}]
            assert pattern["coverage_confirmed"] is False and pattern["origin"]=="unknown"
            # Native direction action uses the same assigned motion roster;
            # real HA actor/registry and production projection, synthetic history.
            other_tag=labels.async_create("Fixture Other").label_id
            other_area=ar.async_get(hass).async_create("Fixture Other",labels={other_tag})
            other=registry.async_get_or_create("binary_sensor","fixture","other_presence",suggested_object_id="fixture_other")
            registry.async_update_entity(other.entity_id,area_id=other_area.id,labels={other_tag,general})
            hass.states.async_set(other.entity_id,"on",{"device_class":"occupancy"})
            motion=[]
            for suffix,a_id,label in (("a",area.id,tag),("b",other_area.id,other_tag)):
                row=registry.async_get_or_create("binary_sensor","fixture","motion_"+suffix,suggested_object_id="fixture_motion_"+suffix)
                registry.async_update_entity(row.entity_id,area_id=a_id,labels={label})
                hass.states.async_set(row.entity_id,"off",{"device_class":"motion"})
                motion.append(row.entity_id)
            Path(temp,"pilotsuite_motion_topology.json").write_text(json.dumps({"schema":"pilotsuite-motion-topology/1",
                "links":[[{"zone":anchor.entity_id},{"zone":other.entity_id}]]}))
            routes="get_zone_routes"
            assert hass.services.has_service(DOMAIN,routes)
            assert hass.services.supports_response(DOMAIN,routes) is SupportsResponse.ONLY
            route_calls=[]
            async def routes_executor(fn,h,start,end,entities,*args):
                assert set(entities)==set(motion) and end-start==timedelta(hours=6)
                route_calls.append(tuple(entities))
                def row(value,seconds):return SimpleNamespace(state=value,last_changed=start+timedelta(seconds=seconds),attributes={})
                return {motion[0]:[row("off",0),row("on",1),row("off",3),row("on",6)],
                        motion[1]:[row("off",0),row("on",2),row("off",4),row("on",5)]}
            async def routes_read(user_id):
                return await hass.services.async_call(DOMAIN,routes,{"anchor":anchor.entity_id},blocking=True,
                                                       return_response=True,context=Context(user_id=user_id))
            with patch.object(recorder,"get_instance",return_value=SimpleNamespace(async_add_executor_job=routes_executor)):
                result=await routes_read(admin.id)
                assert result=={"status":"observed","observation_hours":6,"coverage_confirmed":False,"origin":"unknown",
                    "assigned_inputs":2,"recorded_inputs":2,"inputs_without_records":0,"topology_status":"scoped",
                    "directions":[{"other_zone":other.entity_id,"outbound":1,"inbound":1,"confirmed_topology":True}]},result
                try:await routes_read(reader.id)
                except ServiceValidationError:pass
                else:raise AssertionError("unexpected routes result")
                assert len(route_calls)==1
            # Existing Core-loaded native scene, exact labels and light state.
            # No scene activation or device service is called.
            scene_id="scene.legacy_pilotsuite_scene"
            scene_entry=registry.async_get(scene_id)
            assert scene_entry is not None
            scene_label=labels.async_create("PilotSuite Zone Scene").label_id
            control_label=labels.async_create("PilotSuite Control").label_id
            registry.async_update_entity(scene_id,area_id=area.id,labels={tag,scene_label,control_label})
            existing=registry.async_get_or_create("light","fixture","existing",suggested_object_id="existing")
            assert existing.entity_id=="light.existing"
            registry.async_update_entity(existing.entity_id,area_id=area.id,labels={tag})
            hass.states.async_set(existing.entity_id,"on",{"color_mode":"onoff","friendly_name":"Existing fixture"})
            async def scene_read(user_id):
                return await hass.services.async_call(DOMAIN,"preview_zone_scene",{"anchor":anchor.entity_id,"scene":scene_id},
                    blocking=True,return_response=True,context=Context(user_id=user_id))
            assert hass.services.supports_response(DOMAIN,"preview_zone_scene") is SupportsResponse.ONLY
            result=await scene_read(admin.id)
            assert result=={"status":"preview","scene":scene_id,"target_count":1,"changed":1,"unchanged":0,"unknown":0,
                "rows":[{"entity":"light.existing","status":"changed","current":{"state":"on","color_mode":"onoff"},
                         "target":{"state":"off"}}]},result
            assert hass.states.get(existing.entity_id).state=="on"
            try:await scene_read(reader.id)
            except ServiceValidationError:pass
            else:raise AssertionError("unexpected scene preview")

            if expected_core=="2026.12.3":
                # Keep the executor witness fixture pinned to .2. This
                # actual .3 Core checks the dormant gate and absence of any
                # scene-live execution path, never grants or switches.
                from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
                from homeassistant.components.websocket_api.connection import ActiveConnection
                from custom_components.pilotsuite_single_action import managed_scene_ws
                from custom_components.pilotsuite_single_action.native import capable,current
                from custom_components.pilotsuite_single_action.managed_scene_save import Preview,ScopeBinding
                from custom_components.pilotsuite_single_action.managed_scene_edited_draft import DraftCapability
                from custom_components.pilotsuite_single_action.scene_live_test_contract import TestLeaf,SceneTestReceipts,plan_scene_test
                assert managed_scene_ws.EDITED_SCENE_SAVE_READY is False
                handlers=hass.data["websocket_api"]
                assert not any(name.startswith(DOMAIN+"/") and ("scene_live" in name or "scene_test" in name)
                               for name in handlers)
                assert not any(hass.services.has_service(DOMAIN,name) for name in (
                    "scene_live_test","managed_scene_live_test","execute_scene_test","undo_scene_test"))
                service_calls=[]
                async def never(call):
                    service_calls.append(call);raise AssertionError("Dormant .3 scene contract attempted device command")
                for command in ("turn_on","turn_off"):
                    hass.services.async_register("light",command,never)
                hass.states.async_set(existing.entity_id,"off",{"supported_features":0,"supported_color_modes":["onoff"]},
                                      context=Context(user_id=admin.id))
                native,state=current(hass,anchor.entity_id,existing.entity_id)
                assert native is not None
                refresh=await hass.auth.async_create_refresh_token(admin,client_id="http://127.0.0.1/")
                connection=ActiveConnection(None,hass,lambda _:None,admin,refresh,"127.0.0.1")
                row=registry.async_get(existing.entity_id)
                # Synthetic planner epochs are test data, not installed or
                # persisted grants. No Executor is constructed or called.
                leaf=TestLeaf(existing.entity_id,ScopeBinding(native.registry_id,native.revision),row.platform,state,
                    not row.disabled,not row.hidden_by,row.entity_category is None,
                    admin.permissions.check_entity(existing.entity_id,POLICY_READ),
                    admin.permissions.check_entity(existing.entity_id,POLICY_CONTROL),
                    capable(hass,state,"turn_on"),capable(hass,state,"turn_off"),0,0)
                view=Preview(admin.id,connection.refresh_token_id,anchor.entity_id,native.revision,
                             {existing.entity_id:leaf.binding},{existing.entity_id:{"state":"off"}})
                plan=plan_scene_test(view,{existing.entity_id:DraftCapability(("onoff",),True,True)},
                                     [{"entity":existing.entity_id,"state":"on"}],leaf)
                assert plan and plan.display()["execution_available"] is False
                assert plan.display()["undo_available"] is False
                assert SceneTestReceipts().issue(connection,plan) is None
                assert hass.states.get(existing.entity_id).state=="off" and not service_calls
                print("Core 2026.12.3: scene live contract remains preview-only, default receipt gate and routes closed")




        finally:
            await hass.async_stop()
    print(f"Core {expected_core} zone context, observed activity/directions and native scene preview: response-only scoped data, synthetic Recorder, unauthorized and unknown anchor refused, no device mutation")


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-core",choices=("2026.12.2","2026.12.3"),default="2026.12.2")
    args=parser.parse_args()
    asyncio.run(asyncio.wait_for(main(args.expected_core),90))

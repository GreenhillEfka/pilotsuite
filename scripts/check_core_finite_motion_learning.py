"""Five real elapsed minutes, disposable pinned Core and SQLite Recorder.

No actual household, external requests, provider keys, or device services.
Exact state changes are written by this test fixture; no fabricated Recorder
rows or accelerated clock. Product route and capability stay disabled.
"""
import argparse
import asyncio
from datetime import datetime,timezone
from importlib.metadata import version
from pathlib import Path
from types import SimpleNamespace
import tempfile

from homeassistant import config_entries,loader,setup
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.recorder import get_instance
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from custom_components.pilotsuite_single_action.native import workspace_listing
from custom_components.pilotsuite_single_action.native_finite_learning import resolve_route_scope
from homeassistant.helpers.recorder import async_initialize_recorder
from homeassistant.helpers.storage import Store
from custom_components.pilotsuite_single_action.brain_motion_routes import Place
from custom_components.pilotsuite_single_action.finite_motion_profile import RouteScope
from custom_components.pilotsuite_single_action.finite_learning_sessions import FiniteLearningSessions
from custom_components.pilotsuite_single_action.native_motion_proposal_source import MOTION_PROPOSALS_READY,start_motion_proposal_source


async def run(expected_core):
    assert version("homeassistant")==expected_core and MOTION_PROPOSALS_READY is False
    with tempfile.TemporaryDirectory(prefix="ps-route-core-") as directory:
        Path(directory,".storage").mkdir()
        hass=HomeAssistant(directory);loader.async_setup(hass);hass.config.skip_pip=True
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        async_initialize_recorder(hass)
        x,y="binary_sensor.motion_a","binary_sensor.motion_b"
        excluded="binary_sensor.motion_excluded"
        assert await setup.async_setup_component(hass,"recorder",{"recorder":{"exclude":{"entities":[excluded]},
           "commit_interval":0,"auto_purge":False,"auto_repack":False}})
        await hass.async_start()
        recorder=get_instance(hass);await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
        pair=("binary_sensor.anchor_a","binary_sensor.anchor_b")
        registry,areas,labels=er.async_get(hass),ar.async_get(hass),lr.async_get(hass)
        marker=labels.async_create(name="habitus_zone").label_id
        for anchor,motion in zip(pair,(x,y),strict=True):
            tag=labels.async_create(name=anchor).label_id
            area=areas.async_create(anchor,labels={tag}).id
            for key,kind in ((anchor,"occupancy"),(motion,"motion")):
                entry=registry.async_get_or_create("binary_sensor","route_fixture",key,
                    suggested_object_id=key.split(".",1)[1],original_device_class=kind)
                assert entry.entity_id==key
                registry.async_update_entity(key,area_id=area,labels={marker,tag} if key==anchor else {tag})
                hass.states.async_set(key,"off",{"device_class":kind})
        await hass.async_block_till_done()
        actor=SimpleNamespace(id="fixture-actor",permissions=SimpleNamespace(check_entity=lambda *_:True))
        scope=resolve_route_scope(hass,registry,actor,pair,"fixture-session",workspace_listing)
        assert type(scope) is RouteScope,scope
        assignments={key:Place(anchor) for key,anchor in zip(scope.sensors,scope.target,strict=True)}
        denied_actor=SimpleNamespace(id=actor.id,permissions=SimpleNamespace(check_entity=lambda key,*_:key!=y))
        assert resolve_route_scope(hass,registry,denied_actor,pair,"fixture-session",workspace_listing) is None
        allowed=True;connection=SimpleNamespace(subscriptions={});completion=[]
        async def change(key,value):
            hass.states.async_set(key,value,{"device_class":"motion"})
            await hass.async_block_till_done()
        async def pulse(key):
            await asyncio.sleep(.075);await change(key,"on");await asyncio.sleep(.075);await change(key,"off")
        async def resolve(conn,target):return resolve_route_scope(hass,registry,actor,target,"fixture-session",workspace_listing) if conn is connection and target==pair and allowed else None
        def lease(conn,wanted):return conn is connection and allowed and resolve_route_scope(hass,registry,actor,pair,"fixture-session",workspace_listing)==wanted
        def schedule(delay,finish):
            assert delay==300.25
            completion.append(finish);return lambda:None
        def observer(wanted,guard):
            return start_motion_proposal_source(hass,assignments,opted_in=True,seconds=300,
                still_authorized=lambda candidate:candidate==assignments and guard(wanted))
        storage=Store(hass,1,"fixture.motion_learning",private=True,atomic_writes=True)
        manager=FiniteLearningSessions(store=storage,resolve=resolve,allowed=lease,schedule=schedule,
            start_observer=observer,seconds=300)
        calls=[]
        remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
        try:
            for key in (x,y,excluded):await change(key,"off")
            await recorder.async_block_till_done()
            assert start_motion_proposal_source(hass,assignments,opted_in=False,seconds=300,still_authorized=lambda _:True) is None
            assert start_motion_proposal_source(hass,{x:Place(pair[0]),excluded:Place(pair[1])},
                opted_in=True,seconds=300,still_authorized=lambda _:True) is None
            assert await manager.command(connection,pair,"start",scope.revision) is None
            assert (await manager.command(connection,pair,"enroll",scope.revision,True))["status"]=="enrolled"
            assert (await manager.command(connection,pair,"start",scope.revision))["status"]=="observing"
            active=manager.active
            assert await active.finish() is None
            for key in (x,y,x,y,x):await pulse(key)
            await asyncio.sleep(61)
            for key in (y,x,y,x,y,x):await pulse(key)
            # Same-side impulses and a complete interval with no next motion.
            await pulse(x)
            delay=(active.ended-datetime.now(timezone.utc)).total_seconds()+.25
            assert delay>0;await asyncio.sleep(delay)
            await completion[0]()
            result=await manager.command(connection,pair,"status")
            assert result["summary"]["windows"]==1,result
            review=result["summary"]["review"]
            assert review["status"]=="reconciled_observation",review
            assert all(row["observed_follows"]>=3 and row["distinct_minute_bins"]>=2 for row in review["proposals"])
            assert any(row["counterexamples"] for row in review["proposals"])
            saved=await Store(hass,1,"fixture.motion_learning",private=True,read_only=True).async_load()
            assert len(saved["profiles"])==1 and x not in repr(saved) and "fixture-session" not in repr(saved),saved
            assert (await manager.command(connection,pair,"start",scope.revision))["status"]=="observing"
            assert (await manager.command(connection,pair,"status"))["summary"]["review"] is None
            # Revoke while active: even a late callback cannot restore proposal.
            assert (await manager.command(connection,pair,"revoke",scope.revision,True))["status"]=="available"
            await completion[1]()
            assert (await manager.command(connection,pair,"status"))["summary"]["review"] is None
            assert await manager.command(connection,pair,"start",scope.revision) is None
            assert calls==[],calls
        finally:
            manager.cancel();remove();await hass.async_stop()
    print(f"PASS Core {expected_core}: complete five-minute finite route observation, real Recorder, enrollment, stale/revoked completion, zero services")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--expected-core",required=True,choices=("2026.12.2","2026.12.3"))
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),360))

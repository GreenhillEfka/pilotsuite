"""Actual Core 2026.12.2 registries, policy and SQLite Recorder for Wegkarte.

Only delivery and identity admission are local test seams. No network, external
HA, manufactured Recorder rows, service commands or supplied credentials.
"""
import argparse
import ast
import asyncio
from datetime import datetime, timedelta, timezone
from importlib.metadata import version
from pathlib import Path
import tempfile
from types import SimpleNamespace

from homeassistant import config_entries, loader, setup
from homeassistant.auth.permissions import PolicyPermissions
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.auth.permissions.models import PermissionLookup
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.recorder import get_instance, history
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant
from homeassistant.helpers.recorder import async_initialize_recorder
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr

from custom_components.pilotsuite_single_action import native


async def run(expected_core):
    assert version("homeassistant") == expected_core
    with tempfile.TemporaryDirectory(prefix="ps-r4-core-recorder-") as directory:
        path=Path(directory)
        path.joinpath(".storage").mkdir()
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config.skip_pip=True
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        async_initialize_recorder(hass)
        excluded="binary_sensor.motion_excluded"
        assert await setup.async_setup_component(hass,"recorder",{
            "recorder":{"exclude":{"entities":[excluded]},"commit_interval":0,
                        "auto_purge":False,"auto_repack":False}
        })
        await hass.async_start()
        recorder=get_instance(hass)
        await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
        registry,areas,labels=er.async_get(hass),ar.async_get(hass),lr.async_get(hass)
        marker=labels.async_create(name="habitus_zone").label_id
        assert marker=="habitus_zone"
        def zone(area_name):
            tag=labels.async_create(name=area_name).label_id
            area=areas.async_create(area_name,labels={tag}).id
            return tag,area
        a_tag,a_area=zone("R4 Fixture A")
        b_tag,b_area=zone("R4 Fixture B")
        def member(name,tag,area,kind):
            entry=registry.async_get_or_create("binary_sensor","r4_fixture",name,
                suggested_object_id=name,original_device_class=kind)
            registry.async_update_entity(entry.entity_id,area_id=area,labels={tag,marker} if kind=="occupancy" else {tag})
            return entry.entity_id
        a=member("anchor_a",a_tag,a_area,"occupancy")
        b=member("anchor_b",b_tag,b_area,"occupancy")
        x=member("motion_a",a_tag,a_area,"motion")
        y=member("motion_b",b_tag,b_area,"motion")
        c=member("motion_excluded",b_tag,b_area,"motion")
        d=member("motion_denied",a_tag,a_area,"motion")
        assert c==excluded
        states=(x,y,c,d)
        for key in (a,b,*states):
            hass.states.async_set(key,"on" if key==x else "off")
        await hass.async_block_till_done()
        await recorder.async_block_till_done()
        start=datetime.now(timezone.utc)
        async def change(key,value):
            await asyncio.sleep(.01)
            hass.states.async_set(key,value)
            await hass.async_block_till_done()
        calls=[]
        remove=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:calls.append(event.data))
        try:
            # First A=on is a real pre-window Recorder baseline, not motion.
            await change(y,"on")
            await change(x,"off")
            await change(x,"on")
            await change(y,"unavailable")
            await change(x,"off")
            await change(x,"on")
            await change(x,"off")
            await change(y,"off")
            await change(x,"on")
            await change(y,"on")
            await change(c,"on")
            await change(d,"on")
            await recorder.async_block_till_done()
            end=start+timedelta(hours=6)
            policy=PolicyPermissions({"entities":{"entity_ids":{
                key:{POLICY_READ:True} for key in (a,b,x,y,c)
            }}},PermissionLookup(registry,dr.async_get(hass)))
            assert policy.check_entity(c,POLICY_READ) and not policy.check_entity(d,POLICY_READ)
            principal=SimpleNamespace(id="fixture-actor",permissions=policy)
            async def actor(_):return principal
            frozen=SimpleNamespace(now=lambda tz:end)
            # Pieces are exact endpoint bodies from the installed Companion.
            # Registered command transport is not claimed by this fixture.
            names={"route_assignments","brain_motion_routes"}
            nodes=[n for n in ast.walk(ast.parse(Path(native.__file__).read_text()))
                   if isinstance(n,ast.AsyncFunctionDef) and n.name in names]
            assert len(nodes)==2
            for node in nodes:node.decorator_list=[]
            scope=dict(vars(native),hass=hass,datetime=frozen,
                source=SimpleNamespace(_principal=actor,_active=lambda:True))
            exec(compile(ast.Module(body=nodes,type_ignores=[]),native.__file__,"exec"),scope)
            assignments=await scope["route_assignments"](hass,principal)
            assert set(assignments)=={x,y,c},assignments
            # Verify actual Core API output is full lazy State rows, with
            # start snapshot and explicitly filtered Recorder input absent.
            found=await recorder.async_add_executor_job(history.get_significant_states,
                hass,start,end,sorted(assignments),None,True,False,False,False,False)
            assert set(found)=={x,y},found
            assert found[x][0].state=="on" and found[x][0].last_changed<=start
            assert any(row.state=="unavailable" for row in found[y])
            reply=[]
            conn=SimpleNamespace(send_result=lambda *args:reply.append(("result",*args)),
                                 send_error=lambda *args:reply.append(("error",*args)))
            await scope["brain_motion_routes"](hass,conn,{"id":7})
            assert len(reply)==1 and reply[0][:2]==("result",7),reply
            report=reply[0][2]
            assert (report["assigned_inputs"],report["recorded_inputs"])==(3,2),report
            assert report["sensor_sequences"]==[
                {"from":x,"to":y,"count":1},{"from":y,"to":x,"count":1},
            ],report
            assert report["proposal_review"] == {"schema":"pilotsuite-motion-proposals/1",
                "status":"coverage_unverified","proposals":[]}
            # Exercise private witness admission and revocation on actual Core.
            from custom_components.pilotsuite_single_action.native_motion_proposal_source import (
                MOTION_PROPOSALS_READY,start_motion_proposal_source)
            assert MOTION_PROPOSALS_READY is False
            for key in (x,y,c):
                hass.states.async_set(key,"off",{"device_class":"motion"})
            await hass.async_block_till_done()
            await recorder.async_block_till_done()
            allowed=True
            pair={key:assignments[key] for key in (x,y)}
            lease=lambda candidate:allowed and candidate==pair
            assert start_motion_proposal_source(hass,pair,opted_in=False,still_authorized=lease) is None
            denied={key:assignments[key] for key in (x,c)}
            assert start_motion_proposal_source(hass,denied,opted_in=True,
                still_authorized=lambda candidate:candidate==denied) is None
            cohort=start_motion_proposal_source(hass,pair,opted_in=True,still_authorized=lease)
            assert cohort is not None
            finish,cancel=cohort
            try:
                assert await finish() is None
                allowed=False
                hass.states.async_set(x,"on",{"device_class":"motion"})
                await hass.async_block_till_done()
                assert await finish() is None
            finally:
                cancel()
            assert calls==[],calls
        finally:
            remove()
            await hass.async_stop()
    print(f"PASS Core {expected_core} SQLite Recorder → native Wegkarte: baseline, unavailable, permission denial, excluded input; zero commands")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--expected-core", choices=("2026.12.2","2026.12.3"),default="2026.12.2")
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),60))

"""Exact native read-only cap WS; --native-recorder uses real disposable SQLite."""
import argparse
import asyncio
from datetime import datetime,timedelta,timezone
from importlib.metadata import version
import time
from unittest.mock import patch
from copy import deepcopy
from hashlib import sha256
import json
import logging
from pathlib import Path
import socket
import tempfile
from types import SimpleNamespace

from aiohttp import ClientSession,web
from homeassistant import config_entries,loader,setup
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.automation.const import DATA_COMPONENT
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.components.input_boolean import InputBoolean
from homeassistant.components.input_number import InputNumber
from homeassistant.components.timer import Timer,_format_timedelta
from homeassistant.components import websocket_api as ws
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.entity_component import EntityComponent
from homeassistant.helpers.http import KEY_HASS
from homeassistant.helpers.script import Script
from homeassistant.helpers.template import async_load_custom_templates
from homeassistant.util.ssl import SSLProfile

from custom_components.pilotsuite_single_action import DOMAIN,Decisions
from custom_components.pilotsuite_single_action.afterrun_cap_scope import MODEL
from custom_components.pilotsuite_single_action.afterrun_nearby import EligibleInterval
from custom_components.pilotsuite_single_action.native_afterrun_cap import register_afterrun_cap_comparison
from custom_components.pilotsuite_single_action import native_afterrun_cap_helpers as cap_helpers
from custom_components.pilotsuite_single_action.native_afterrun_cap_helpers import NativeCapCapabilitySource
from custom_components.pilotsuite_single_action.native_afterrun_cap_reviews import STORAGE_KEY, load_cap_preview_source


async def native_recorder_start(hass):
    from homeassistant.components.recorder import get_instance
    from homeassistant.helpers.recorder import async_initialize_recorder
    async_initialize_recorder(hass)
    # This fixture is explicitly offline and only accepts already-installed
    # Core+Recorder dependencies. Keep normal native Recorder component setup.
    hass.config.skip_pip=True
    assert await setup.async_setup_component(hass,"recorder",{
        "recorder":{"commit_interval":0,"auto_purge":False,"auto_repack":False}
    })
    await hass.async_start()
    recorder=get_instance(hass)
    await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
    return recorder


async def run(native_recorder=False):
    assert version("homeassistant")=="2026.12.2"
    with tempfile.TemporaryDirectory(prefix="ps-native-cap-") as directory, socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
        url=f"http://127.0.0.1:{port}"
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        recorder=await native_recorder_start(hass) if native_recorder else None
        admin=await hass.auth.async_create_user("Fixture cap admin",group_ids=[GROUP_ID_ADMIN])
        reader=await hass.auth.async_create_user("Fixture reader",group_ids=[GROUP_ID_READ_ONLY])
        refresh=[await hass.auth.async_create_refresh_token(user,client_id=url+"/") for user in (admin,reader)]
        source=await Decisions.open(hass)
        hass.data[DOMAIN]=source
        labels=lr.async_get(hass)
        ancestor=labels.async_create("Habitus Zone").label_id
        tag=labels.async_create("Fixture Cap Scope").label_id
        area=ar.async_get(hass).async_create("Fixture Cap Scope",labels={tag})
        registry=er.async_get(hass)
        logger=logging.getLogger(__name__)

        def assigned(entity,zone_labels):
            registry.async_update_entity(entity,area_id=area.id,labels=zone_labels)

        def sensor(name,zone_labels):
            row=registry.async_get_or_create("binary_sensor","fixture",name,suggested_object_id=name)
            assigned(row.entity_id,zone_labels)
            hass.states.async_set(row.entity_id,"off",{"device_class":"occupancy"})
            return row.entity_id

        anchor=sensor("fixture_zone",{tag,ancestor})
        occupancy=sensor("fixture_source",{tag})
        clock=Timer.from_storage({"id":"fixture_afterrun","duration":"00:10:00"})
        usage=Timer.from_storage({"id":"fixture_usage","duration":"00:05:00"})
        await EntityComponent(logger,"timer",hass).async_add_entities([clock,usage])
        latch_obj=InputBoolean.from_storage({"id":"fixture_latch","initial":True})
        guard=InputBoolean.from_storage({"id":"fixture_guard","initial":False})
        await EntityComponent(logger,"input_boolean",hass).async_add_entities([latch_obj,guard])
        for entity in (clock,usage,latch_obj,guard):assigned(entity.entity_id,{tag})
        values={"baseline":5,"maximum":11,"occupied_step_minutes":3,"extra_per_step":2}
        numbers={k:InputNumber.from_storage({"id":"fixture_"+k,"name":k,"min":1,"max":25,
            "step":1,"mode":"box","unit_of_measurement":"min","initial":v}) for k,v in values.items()}
        await EntityComponent(logger,"input_number",hass).async_add_entities(list(numbers.values()))
        axes={key:number.entity_id for key,number in numbers.items()}
        for key in values.keys()-{"extra_per_step"}:assigned(axes[key],{tag})
        registered=registry.async_get_or_create("automation","automation","fixture_cap",suggested_object_id="fixture_cap")
        assigned(registered.entity_id,{tag})
        hass.states.async_set(registered.entity_id,"on",{"id":"fixture_cap"})
        macro=Path(directory)/"custom_templates"/"fixture_cap.jinja"
        macro.parent.mkdir()
        text="{% macro cap(base) %}{{ deliberately_unavailable_marker(base) }}{% endmacro %}"
        macro.write_text(text,encoding="utf-8")
        await async_load_custom_templates(hass)
        duration={"duration":"{% from 'fixture_cap.jinja' import cap %}{{ cap(5) }}"}
        def c(entity,state):return {"condition":"state","entity_id":entity,"state":state}
        branch={"conditions":[{"condition":"trigger","id":["ruhe","neustart","nutzung_ende","manuell_gesetzt"]},
            c(occupancy,"off"),c(latch_obj.entity_id,"on"),c(usage.entity_id,["idle","paused"]),c(clock.entity_id,"idle")],
            "sequence":[{"action":"timer.start","target":{"entity_id":clock.entity_id},"data":duration}]}
        raw={"id":"fixture_cap","triggers":[{"trigger":"state","entity_id":occupancy,"to":"off","id":"ruhe"}],
             "actions":[{"choose":[{} for _ in range(6)]+[branch]}]}
        active=AutomationEntity("fixture_cap","Inert cap",[],None,Script(hass,[],"Never run","automation"),
                                False,None,None,raw,None,{"stored_traces":4})
        active.hass=hass
        active.entity_id=registered.entity_id
        hass.data[DATA_COMPONENT]=SimpleNamespace(get_entity=lambda entity:active if entity==registered.entity_id else None)
        scope=(anchor,registered.entity_id,axes["maximum"],"action/0/choose/6/sequence/0")
        review={"model":MODEL,"scope":scope,"macro_file":macro.name,"macro_name":"cap",
            "macro_sha256":sha256(text.encode()).hexdigest(),"native_rule_id":"fixture_cap","config":deepcopy(raw),
            "duration_data":deepcopy(duration),"helpers":axes,"source":occupancy,"latch":latch_obj.entity_id,
            "usage_timer":usage.entity_id,"timer":clock.entity_id,"recorder_guards":(guard.entity_id,)}
        async def sample(_user,proof):
            assert proof["scope"]==scope
            return [EligibleInterval(900,660,None,900)]
        if recorder:
            # Exercise the shipped source loader against a fixture-only review.
            assert await load_cap_preview_source(hass) is None
            review_path=Path(directory)/".storage"/STORAGE_KEY
            review_path.parent.mkdir(exist_ok=True)
            data=json.dumps(dict(version=1,minor_version=1,key=STORAGE_KEY,data={"reviews":[review]}))
            review_path.write_text(data)
            capabilities=await load_cap_preview_source(hass)
            assert capabilities is not None
            assert review_path.read_text()==data
        else:
            capabilities=NativeCapCapabilitySource(hass,[review],read_eligible=sample)
        service_calls=[]
        unlisten=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:service_calls.append(event.data))
        base=time.time()+2
        # The production query still reads the actual real SQLite Recorder.
        # Move only its window endpoint so simulated StateMachine timestamps
        # can span 15 minutes without a wall-clock wait or modifying DB rows.
        fixture_clock=SimpleNamespace(now=lambda tz:datetime.fromtimestamp(base+2400,tz))
        http=HomeAssistantHTTP(hass,None,None,None,["127.0.0.1"],port,[],SSLProfile.MODERN_V4)
        hass.http=http
        http.app[KEY_HASS]=hass
        assert await ws.async_setup(hass,{})
        register_afterrun_cap_comparison(hass,principal=source._principal,capability_source=capabilities,policy_read=POLICY_READ)
        runner=web.AppRunner(http.app)
        await runner.setup()
        await web.SockSite(runner,sock).start()
        reply_id=0
        async def authenticate(sock,token):
            assert (await sock.receive_json(timeout=4))["type"]=="auth_required"
            await sock.send_json({"type":"auth","access_token":hass.auth.async_create_access_token(token)})
            assert (await sock.receive_json(timeout=4))["type"]=="auth_ok"
        async def request(client,method,**fields):
            nonlocal reply_id
            reply_id+=1
            await client.send_json({"id":reply_id,"type":DOMAIN+"/"+method,**fields})
            payload=await client.receive_json(timeout=4)
            assert payload["id"]==reply_id
            return payload
        fields=dict(zip(("anchor","rule","helper","path"),scope,strict=True))
        try:
            async with ClientSession() as session:
                async with session.ws_connect(url+"/api/websocket") as client:
                    await authenticate(client,refresh[0])
                    locations=await request(client,"afterrun_cap_locations",anchor=anchor)
                    assert locations["success"] and locations["result"]["locations"]==[dict(fields,maximum=11)],locations
                    if recorder:
                        await hass.async_block_till_done()
                        await recorder.async_block_till_done()
                        with patch.object(cap_helpers,"datetime",fixture_clock):
                            incomplete=await request(client,"afterrun_cap_comparison",**fields)
                        assert incomplete["success"] and incomplete["result"]["status"]=="insufficient_evidence",incomplete
                        assert incomplete["result"]["comparison"] is None
                        baseline_attrs=dict(hass.states.get(occupancy).attributes)
                        clock_attrs=dict(hass.states.get(clock.entity_id).attributes)
                        hass.states.async_set(occupancy,"on",baseline_attrs,timestamp=base+5)
                        hass.states.async_set(occupancy,"off",baseline_attrs,timestamp=base+905)
                        hass.states.async_set(clock.entity_id,"active",clock_attrs|{"duration":_format_timedelta(timedelta(minutes=11))},
                                              timestamp=base+906)
                        hass.states.async_set(clock.entity_id,"idle",clock_attrs,timestamp=base+1566)
                        await hass.async_block_till_done()
                        await recorder.async_block_till_done()
                        with patch.object(cap_helpers,"datetime",fixture_clock):
                            result=await request(client,"afterrun_cap_comparison",**fields)
                        assert result["result"]["status"]=="indicative_preview",result
                        comparison=result["result"]["comparison"]
                        assert comparison["basis"]=="recorder_indicative" and comparison["cases"]==1,comparison
                        assert comparison["suggested_minutes"] is None and not comparison["execution_available"],comparison
                    else:
                        result=await request(client,"afterrun_cap_comparison",**fields)
                    assert result["success"] and not result["result"]["execution_available"],result
                    assert [row["minutes"] for row in result["result"]["comparison"]["variants"]]==[9,10,11,12,13],result
                    assigned(axes["maximum"],set())
                    assert not (await request(client,"afterrun_cap_comparison",**fields))["success"]
                    assigned(axes["maximum"],{tag})
                    assigned(axes["extra_per_step"],{tag})
                    assert not (await request(client,"afterrun_cap_comparison",**fields))["success"]
                    assigned(axes["extra_per_step"],set())
                    max_state=hass.states.get(axes["maximum"])
                    hass.states.async_set(axes["maximum"],"unavailable",dict(max_state.attributes))
                    assert not (await request(client,"afterrun_cap_comparison",**fields))["success"]
                    hass.states.async_set(axes["maximum"],"12",dict(max_state.attributes))
                    assert not (await request(client,"afterrun_cap_comparison",**fields))["success"]
                async with session.ws_connect(url+"/api/websocket") as client:
                    await authenticate(client,refresh[1])
                    assert not (await request(client,"afterrun_cap_comparison",**fields))["success"]
            assert service_calls==[]
        finally:
            unlisten()
            await runner.cleanup()
            await hass.async_stop()
    print("PASS Core authenticated cap locations/comparison: "+
          ("real SQLite Recorder, simulated state transitions, incomplete/indicative and no service calls" if native_recorder
           else "loaded helper identities, synthetic history, read-only and denied cases"))


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--native-recorder",action="store_true")
    asyncio.run(asyncio.wait_for(run(parser.parse_args().native_recorder),60))

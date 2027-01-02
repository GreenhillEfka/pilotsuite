"""Four planned N06/N09 backend cases at actual native Core/product seams.

Core 2026.12.3/aiohttp 3.14.5 and product ee4728bb/aiohttp 3.13.5 are
different venvs. Native fixtures are independent artificial groups, labels,
automations and input_boolean only. No output simulates a product response.
"""
import asyncio
from copy import deepcopy
from importlib import metadata
import json
import os
from pathlib import Path
import sys

import pytest

from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED
from homeassistant.const import __version__, EVENT_CALL_SERVICE, EVENT_STATE_CHANGED
from homeassistant.core import callback
from homeassistant.helpers import label_registry as lr
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.setup import async_setup_component

from .test_pilotsuite_native_group_read_contract import (
    LUX, native_http, make_leaf, make_group, ws_request,
    options_snapshot, registry_snapshot, state_snapshot,
)
from .test_native_group_readonly_projection import make_zone

pytestmark=pytest.mark.skipif(__version__!="2026.12.3",reason="Native pinned fixture only")

SENTINEL="input_boolean.ps_lab_consumer"
RULE="automation.ps_lab_rule"


def require_environment():
    app_python=os.environ.get("PS_STAGE2_PRODUCT_PYTHON")
    product=os.environ.get("PS_STAGE2_PRODUCT_REPO")
    assert app_python and product,"Stage 2 requires separate pinned App interpreter and sparse checkout"
    assert Path(app_python).is_absolute() and Path(app_python)!=Path(sys.executable)
    # Never downgrade native Core to obtain a false qualification.
    assert metadata.version("aiohttp")=="3.14.5"
    return Path(app_python),Path(product)


async def provision_fixture(hass,registry,variant):
    marker=lr.async_get(hass).async_create("PS synthetic zone anchor marker")
    room=await make_zone(hass,registry,suffix="one",marker=marker)
    role=lr.async_get(hass).async_create("PilotSuite Außenhelligkeit")
    assert role.label_id=="pilotsuite_aussenhelligkeit"
    a,b=[make_leaf(hass,registry,kind="sensor",suffix=tail,value=value,attributes=LUX)
         for tail,value in (("a","10"),("b","30"))]
    for row in (a,b):
        registry.async_update_entity(row.entity_id,area_id=room["area"],labels={room["zone"]})
    entry,anchor=await make_group(hass,registry,kind="sensor",title="PS Lab anchor",
                                  tokens=[a.id,b.entity_id],type="mean",ignore_non_numeric=True)
    assert anchor.entity_id=="sensor.ps_lab_anchor"
    registry.async_update_entity(anchor.entity_id,area_id=room["area"],
                                 labels={role.label_id,room["zone"]})
    assert await async_setup_component(hass,"input_boolean",{"input_boolean":{"ps_lab_consumer":{"initial":False}}})
    trigger={"trigger":"numeric_state","entity_id":anchor.entity_id,"above":50}
    conditions=([{"condition":"numeric_state","entity_id":anchor.entity_id,"above":50}]
                if variant=="same_rule" else [])
    rule={"id":"ps_lab_rule","alias":"PS Lab rule","triggers":[trigger],
          "conditions":conditions,
          "actions":[{"action":"input_boolean.turn_on","target":{"entity_id":SENTINEL}}]}
    assert await async_setup_component(hass,"automation",{"automation":[rule]})
    await hass.async_block_till_done()
    r=registry.async_get(RULE)
    assert r is not None and r.unique_id=="ps_lab_rule"
    registry.async_update_entity(RULE,area_id=room["area"],labels={room["zone"]})
    if registry.async_get(SENTINEL):
        registry.async_update_entity(SENTINEL,area_id=room["area"],labels={room["zone"]})
    await hass.async_block_till_done()
    assert float(hass.states.get(anchor.entity_id).state)==20
    assert hass.states.get(SENTINEL).state=="off"
    return room,marker,entry,anchor,a,b


async def native_manifest(hass,registry,ws):
    # Independent actual fixture read, never an app-translated fake proof.
    native_rule=(await ws_request(ws,{"type":"automation/config","entity_id":RULE}))["result"]["config"]
    assert native_rule["id"]=="ps_lab_rule"
    areas=(await ws_request(ws,{"type":"config/area_registry/list"}))["result"]
    labels=(await ws_request(ws,{"type":"config/label_registry/list"}))["result"]
    devices=(await ws_request(ws,{"type":"config/device_registry/list"}))["result"]
    return dict(group_entries=options_snapshot(hass), registry=registry_snapshot(registry),
                states=state_snapshot(hass), reference_roles={"areas":areas,"labels":labels,"devices":devices},
                rules={RULE:deepcopy(native_rule)},
                scenes=[s.entity_id for s in hass.states.async_all("scene")],
                scripts=[s.entity_id for s in hass.states.async_all("script")],
                pending_forms=sorted(row["flow_id"] for row in hass.config_entries.options.async_progress()))


async def run_product(hass,native_http,app_python,product,token,owner,room,marker,anchor,registry,tmp_path):
    ws_url=str(native_http.server.make_url("/api/websocket").with_scheme("ws"))
    root=Path(__file__).parent
    request={"product":str(product),"app_store":str(tmp_path/"app"),"ws_url":ws_url,
             "fixture_token":token,"owner":owner.id,"marker":marker.label_id,"zone_label":room["zone"],
             "lux_anchor":anchor.entity_id,
             "presence_selection":[room["a"].entity_id,room["b"].entity_id,room["c"].entity_id],
             "allowed_entities":sorted(r.entity_id for r in registry.entities.values()),
             "allowed_automations":[RULE]}
    # Existing native test server stays on Core's loop; product executes in
    # a separate venv. Synthetic token is stdin only, never args/env/artifact.
    home=tmp_path/"worker-home";home.mkdir(mode=0o700)
    env={"PATH":"/usr/bin:/bin","LANG":"C.UTF-8","PYTHONDONTWRITEBYTECODE":"1",
         "PYTHONNOUSERSITE":"1","HOME":str(home),"TMPDIR":str(home)}
    proc=await asyncio.create_subprocess_exec(
        str(app_python),"-B",str(root/"stage2_app_worker.py"),str(root),
        stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE,
        env=env)
    try:
        out,err=await asyncio.wait_for(proc.communicate(json.dumps(request).encode()),timeout=70)
    except TimeoutError:
        proc.kill();await proc.wait()
        raise
    assert proc.returncode==0,err.decode(errors="replace").replace(token,"<redacted>")[-4000:]
    assert token.encode() not in out
    actual=json.loads(out)
    assert actual["forbidden"]==[] and actual["write_plan_count"]==0
    return actual


def save_evidence(tmp_path,case,observations):
    # Read-only independent fixture/transport evidence, no token or real data.
    def normalize(value):
        if isinstance(value,dict):return {str(k):normalize(v) for k,v in value.items()}
        if isinstance(value,(list,tuple)):return [normalize(v) for v in value]
        if isinstance(value,(set,frozenset)):return sorted(normalize(v) for v in value)
        if hasattr(value,"isoformat"):return value.isoformat()
        return value
    with (tmp_path/(case+".json")).open("x") as f:
        json.dump(normalize(observations),f,ensure_ascii=True,default=str)


async def exercise(hass,registry,native_http,hass_ws_client,token,owner,tmp_path,variant):
    app_python,product=require_environment()
    room,marker,entry,anchor,a,b=await provision_fixture(hass,registry,variant)
    ws=await hass_ws_client(hass)
    before=await native_manifest(hass,registry,ws)
    events=[]
    @callback
    def track(event):events.append({"type":event.event_type,"data":dict(event.data)})
    removers=[hass.bus.async_listen(event,track) for event in (
        EVENT_STATE_CHANGED,EVENT_CALL_SERVICE,"automation_triggered",
        "entity_registry_updated","device_registry_updated","area_registry_updated","label_registry_updated")]
    # Core dispatches config-entry state transitions on its dispatcher,
    # not the event bus. Catch unload/reload even if final state is identical.
    @callback
    def track_entry(change,entry):
        events.append({"type":"config_entry_dispatcher","entry_id":entry.entry_id,
                       "change":str(change),"state":str(entry.state)})
    removers.append(async_dispatcher_connect(hass,SIGNAL_CONFIG_ENTRY_CHANGED,track_entry))
    try:
        actual=await run_product(hass,native_http,app_python,product,token,owner,room,marker,anchor,registry,tmp_path)
        await hass.async_block_till_done()
        after=await native_manifest(hass,registry,ws)
        assert before==after,"read changed native groups, registry, reference, rule or live state"
        assert not events,"read caused native mutation/reload/automation events"
        assert hass.states.get(SENTINEL).state=="off"
    finally:
        for remove in removers:remove()
    assert actual["house_observation"]["status"]=="observed"
    assert actual["house_observation"]["entity_id"]==anchor.entity_id
    assert actual["house_observation"]["values"]=={"value":20.0,"unit":"lx"}
    lux=actual["house_lux"]
    assert lux["member_id"]=="registry:"+anchor.id and lux["role"]=="lux"
    assert lux["kind"]=="derived" and lux["sources_complete"] is False
    assert lux["consumers_complete"] is False and "method" not in lux
    hr=actual["house_reply"];pr=actual["presence_reply"]
    assert hr["status"]=="reference_role" and hr["configured_reference"]==hr["display_reference"]
    assert hr["configured_reference"]["entity_id"]==anchor.entity_id
    assert pr["status"]=="presence_source_review" and pr["native_group"] is True
    assert pr["anchor"]["entity_id"]==room["anchor"].entity_id
    assert pr["configured_group_operator"] is None and pr["all_consumers_proven"] is False
    for result in (hr,pr):
        assert result["mode"]=="draft" and result["effect"]=="none"
        assert result["write_supported"] is False and "ticket" not in result
    assert all(item["channel"]=="ws" and "response" in item for item in actual["trace"])
    assert any(item["request"]["type"]=="automation/config" and item["request"]["entity_id"]==RULE
               for item in actual["trace"])
    assert sum(item["request"]["type"]=="config/auth/list" for item in actual["trace"])>=3
    assert not any(item["request"]["type"] in ("call_service","group/start_preview")
                   for item in actual["trace"])
    proof=dict(actual=actual,native_before=before,native_after=after,read_window_events=events,
               entry_id=entry.entry_id,anchor_registry_id=anchor.id,
               source_registry_ids=[a.id,b.id])
    return room,marker,anchor,a,b,proof


@pytest.mark.parametrize("variant",["direct","same_rule"])
async def test_stage2_n06_actual_gateway_literal_consumer(
    hass,entity_registry,native_http,hass_ws_client,hass_access_token,hass_owner_user,tmp_path,variant
):
    """N06/direct and N06/same_rule backend: exact literal rule references."""
    room,marker,anchor,a,b,proof=await exercise(
        hass,entity_registry,native_http,hass_ws_client,hass_access_token,hass_owner_user,tmp_path,variant)
    actual=proof["actual"]
    # One physical rule ID, even when anchor appears in trigger AND condition.
    assert [row["entity_id"] for row in actual["house_lux"]["consumers"]]==[RULE]
    rule=actual["programs"][RULE]
    assert [row["revision"] for row in actual["house_lux"]["consumers"]]==[rule["revision"]]
    steps=[step for step in rule["steps"] if step.get("entity")==anchor.entity_id]
    assert [s["kind"] for s in steps]==(["trigger","condition"] if variant=="same_rule" else ["trigger"])
    save_evidence(tmp_path,"N06-"+variant,proof)


@pytest.mark.parametrize("variant",["read","fixture_consumer"])
async def test_stage2_n09_actual_gateway_read_no_operational_effect(
    hass,entity_registry,native_http,hass_ws_client,hass_access_token,hass_owner_user,tmp_path,variant
):
    """N09/read and N09/fixture_consumer backend: no operational effect."""
    room,marker,anchor,a,b,proof=await exercise(
        hass,entity_registry,native_http,hass_ws_client,hass_access_token,hass_owner_user,tmp_path,variant)
    # Actual artificial positive control only AFTER the product process
    # exited and the independent read-window manifests were unchanged.
    if variant=="fixture_consumer":
        assert hass.states.get(SENTINEL).state=="off"
        hass.states.async_set(a.entity_id,"100",LUX)
        await hass.async_block_till_done()
        assert float(hass.states.get(anchor.entity_id).state)==65
        assert hass.states.get(SENTINEL).state=="on"
        proof["fixture_positive_control"]={"sentinel_during_read":"off",
             "sentinel_on_after_actual_change":True,"anchor_after":65.0}
    save_evidence(tmp_path,"N09-"+variant,proof)

"""Proposed first App+Core *projection* stage after 24 native tests passed.

Copy this test and projection_read.py/product-source.json into the isolated
pinned Core group test directory alongside the verified native test files.
Requires separately pinned product checkout via PS_APP_CORE_REPO.
Uses actual Core registry/state WebSocket responses from in-process test
fixtures; product's read-only functions consume only those captured values.
Does not initialize a product gateway/link, implement options writes, run
the full 66 App gate variants, or contact the user's actual HA.
"""
from copy import deepcopy
import os
from pathlib import Path

import pytest

from homeassistant.const import __version__, EVENT_CALL_SERVICE
from homeassistant.core import callback
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr

from .test_pilotsuite_native_group_read_contract import (
    MOTION, LUX, native_http, make_leaf, make_group, ws_request,
    open_form, close_form, suggested, options_snapshot, registry_snapshot, state_snapshot,
)
from .projection_read import READS, load_pinned_product, replay_raw, role_projection, review

pytestmark = pytest.mark.skipif(__version__ != "2026.12.3", reason="Native pinned fixture only")
TEMP = {"device_class":"temperature", "unit_of_measurement":"°C", "state_class":"measurement"}


@pytest.fixture(scope="session")
def product():
    path = os.environ.get("PS_APP_CORE_REPO")
    assert path, "Stage 1 BLOCKED: provide the exact separately pinned product checkout"
    return load_pinned_product(path, Path(__file__).with_name("product-source.json"))


async def native_capture(product, ws):
    requests, responses = [], {}
    for _, cmd in READS:
        reply = await ws_request(ws, {"type":cmd})
        responses[cmd] = reply["result"]
        requests.append(cmd)
    assert tuple(requests) == tuple(cmd for _,cmd in READS)
    return replay_raw(product,responses), tuple(requests)


def locked_snapshot(hass, registry, raw):
    return (options_snapshot(hass), registry_snapshot(registry),
            state_snapshot(hass), deepcopy(raw["areas"]), deepcopy(raw["labels"]))


def current_registry(registry, row):
    found=registry.async_get(row.entity_id)
    assert found.id==row.id
    return found


async def make_zone(hass, registry, *, suffix, marker, mode=False):
    """All membership and labels created only in the artificial Core fixture."""
    labels=lr.async_get(hass); areas=ar.async_get(hass)
    zone=labels.async_create("PS synthetic zone "+suffix)
    area=areas.async_create("PS synthetic area "+suffix, labels={zone.label_id})
    a,b,c=[
        make_leaf(hass,registry,kind="binary_sensor",suffix=suffix+"_"+tail,
                  value=state,attributes=MOTION)
        for tail,state in (("a","on"),("b","off"),("candidate","off"))
    ]
    for row in (a,b,c):
        registry.async_update_entity(row.entity_id, area_id=area.id, labels={zone.label_id})
    entry,anchor=await make_group(
        hass,registry,kind="binary_sensor",title="PS synthetic anchor "+suffix,
        tokens=[a.id,b.entity_id],all=mode,
    )
    registry.async_update_entity(anchor.entity_id,area_id=area.id,
                                 labels={marker.label_id,zone.label_id},device_class="occupancy")
    await hass.async_block_till_done()
    return dict(zone=zone.label_id,area=area.id,entry=entry,anchor=anchor,a=a,b=b,c=c)


@pytest.fixture
async def native_case(hass,entity_registry,native_http,hass_ws_client,product):
    # native_http fixture setups the authentic config component.
    marker=lr.async_get(hass).async_create("PS synthetic zone anchor marker")
    room=await make_zone(hass,entity_registry,suffix="one",marker=marker)
    ws=await hass_ws_client(hass)
    return room,marker,ws


def find_role(roles, room):
    role=next(r for r in roles if r["label_id"]==room["zone"])
    assert role["configured_reference"]["entity_id"]==room["anchor"].entity_id
    assert role["configured_reference"]["member_id"]=="registry:"+room["anchor"].id
    return role


async def native_method(http, entry, kind, field):
    form=await open_form(http,entry,kind)
    try:return suggested(form,field)
    finally:await close_form(http,form)


async def unchanged_after(product, ws, hass, registry, before, calls):
    raw, last=await native_capture(product,ws)
    assert calls==last
    assert locked_snapshot(hass,registry,raw)==before


async def test_stage1_n01_native_presence_roster_identity_and_conditional_hypotheses(
    hass,entity_registry,native_http,native_case,product
):
    room,marker,ws=native_case
    # A same-title group with a different native identity is not the anchor.
    other,other_row=await make_group(hass,entity_registry,kind="binary_sensor",
        title=room["entry"].title,tokens=[room["c"].id],all=True)
    assert other.entry_id!=room["entry"].entry_id and other_row.id!=room["anchor"].id
    assert await native_method(native_http,room["entry"],"binary_sensor","all") is False
    initial,calls=await native_capture(product,ws)
    current,_=await native_capture(product,ws)
    before=locked_snapshot(hass,entity_registry,current)
    view,roles=role_projection(product,initial,current,marker.label_id)
    role=find_role(roles,room)
    assert {x["entity_id"] for x in role["configured_reference"]["source_ids"]}=={
        room["a"].entity_id,room["b"].entity_id}
    assert other_row.entity_id not in {x["entity_id"] for x in role["candidates"]}
    result=review(product,role,current,view,[room["a"].entity_id,room["b"].entity_id,room["c"].entity_id],marker.label_id)
    assert {r["entity_id"] for r in result["existing"]}=={room["a"].entity_id,room["b"].entity_id}
    assert [r["entity_id"] for r in result["added"]]==[room["c"].entity_id]
    assert result["omitted"]==[]
    assert result["examples"]==dict(existing=dict(any="on",all="off"),selection=dict(any="on",all="off"))
    # Independent native form knows ALL=false; product projection does not
    # yet read that form and must not claim configured group semantics.
    assert result["configured_group_operator"] is None
    await unchanged_after(product,ws,hass,entity_registry,before,calls)


@pytest.mark.parametrize("drift",["unknown-state","hidden-source","foreign-label"])
async def test_stage1_n04_n05_native_member_drift_remains_unproven(
    hass,entity_registry,native_case,product,drift
):
    room,marker,ws=native_case
    initial,calls=await native_capture(product,ws)
    view,roles=role_projection(product,initial,initial,marker.label_id)
    role=find_role(roles,room)
    # Deliberate external *fixture* change, outside product inspection.
    if drift=="unknown-state":
        hass.states.async_set(room["c"].entity_id,"unknown",MOTION)
    elif drift=="hidden-source":
        entity_registry.async_update_entity(room["b"].entity_id,hidden_by=er.RegistryEntryHider.USER)
    else:
        foreign=lr.async_get(hass).async_create("PS synthetic foreign assignment")
        entity_registry.async_update_entity(room["c"].entity_id,labels={foreign.label_id})
    await hass.async_block_till_done()
    current,_=await native_capture(product,ws)
    before=locked_snapshot(hass,entity_registry,current)
    view=product.ha_user_data.narrow(current,marker.label_id)
    chosen=[room["a"].entity_id,room["b"].entity_id,room["c"].entity_id]
    if drift=="unknown-state":
        result=review(product,role,current,view,chosen,marker.label_id)
        assert result["examples"]["selection"] is None
        assert next(row for row in result["selection"] if row["entity_id"]==room["c"].entity_id)["state"] is None
    else:
        # Exact identity/authority changed. No stale group comparison.
        with pytest.raises(ValueError,match="source_changed"):
            review(product,role,current,view,chosen,marker.label_id)
    await unchanged_after(product,ws,hass,entity_registry,before,calls)


async def test_stage1_n04_existing_shared_source_is_reported_but_not_admitted_as_new_selection(
    hass,entity_registry,native_case,product
):
    room,marker,ws=native_case
    second=await make_zone(hass,entity_registry,suffix="two",marker=marker)
    entity_registry.async_update_entity(room["b"].entity_id,labels={room["zone"],second["zone"]})
    await hass.async_block_till_done()
    initial,calls=await native_capture(product,ws);current,_=await native_capture(product,ws)
    before=locked_snapshot(hass,entity_registry,current)
    view,roles=role_projection(product,initial,current,marker.label_id)
    role=find_role(roles,room)
    shown=review(product,role,current,view,[room["a"].entity_id],marker.label_id)
    prior=next(r for r in shown["existing"] if r["entity_id"]==room["b"].entity_id)
    assert prior["local"] is True and prior["shared"] is True
    assert any(z["label_id"]==second["zone"] for z in prior["other_zones"])
    with pytest.raises(ValueError,match="source_changed"):
        review(product,role,current,view,[room["b"].entity_id],marker.label_id)
    await unchanged_after(product,ws,hass,entity_registry,before,calls)


async def test_stage1_n03_n11_numeric_native_area_group_is_reference_not_an_assumed_mean(
    hass,entity_registry,native_http,native_case,product
):
    room,marker,ws=native_case
    a,b=[make_leaf(hass,entity_registry,kind="sensor",suffix=tail,value=value,attributes=TEMP)
         for tail,value in (("temperature_a","18"),("temperature_b","24"))]
    for row in (a,b):entity_registry.async_update_entity(row.entity_id,area_id=room["area"],labels={room["zone"]})
    entry,group=await make_group(hass,entity_registry,kind="sensor",
        title="PS synthetic area temperature",tokens=[b.id,a.entity_id],
        type="first_available",ignore_non_numeric=True)
    entity_registry.async_update_entity(group.entity_id,area_id=room["area"],labels={room["zone"]})
    ar.async_get(hass).async_update(room["area"],temperature_entity_id=group.entity_id)
    await hass.async_block_till_done()
    assert float(hass.states.get(group.entity_id).state)==24
    assert await native_method(native_http,entry,"sensor","type")=="first_available"
    initial,calls=await native_capture(product,ws);current,_=await native_capture(product,ws)
    before=locked_snapshot(hass,entity_registry,current)
    prev=product.ha_user_data.narrow(initial,marker.label_id)
    view=product.ha_user_data.narrow(current,marker.label_id)
    history=product.ha_reference_roles.stable_climate_history_rows(initial,current,prev,view,marker.label_id)
    row=next(x for x in history if x["role"]=="temperature" and x["label_id"]==room["zone"])
    assert row["entity_id"]==group.entity_id and row["member_id"]=="registry:"+group.id
    assert row["sources_complete"] is True and row["kind"]=="aggregate"
    assert row["source_ids"]==sorted([a.entity_id,b.entity_id])
    assert "method" not in row and "operator" not in row
    assert row.get("unit")=="°C"
    await unchanged_after(product,ws,hass,entity_registry,before,calls)
    # Independent role drift after the read invalidates the historical
    # aggregate membership proof, not the underlying native measurement.
    entity_registry.async_update_entity(a.entity_id,hidden_by=er.RegistryEntryHider.USER)
    await hass.async_block_till_done()
    changed,_=await native_capture(product,ws)
    current_view=product.ha_user_data.narrow(changed,marker.label_id)
    rows=product.ha_reference_roles.stable_climate_history_rows(initial,changed,prev,current_view,marker.label_id)
    assert not any(x["entity_id"]==group.entity_id for x in rows)
    assert float(hass.states.get(group.entity_id).state)==24


async def test_stage1_n03_house_native_lux_group_value_is_visible_but_method_unproven(
    hass,entity_registry,native_http,native_case,product
):
    room,marker,ws=native_case
    roles=lr.async_get(hass)
    lux=roles.async_create("PilotSuite Außenhelligkeit")
    assert lux.label_id=="pilotsuite_aussenhelligkeit"
    a,b=[make_leaf(hass,entity_registry,kind="sensor",suffix=tail,value=value,attributes=LUX)
         for tail,value in (("outdoor_lux_a","100"),("outdoor_lux_b","700"))]
    entry,group=await make_group(hass,entity_registry,kind="sensor",
        title="PS synthetic outdoor lux",tokens=[a.id,b.entity_id],
        type="max",ignore_non_numeric=True)
    entity_registry.async_update_entity(group.entity_id,labels={lux.label_id})
    await hass.async_block_till_done()
    assert float(hass.states.get(group.entity_id).state)==700
    assert await native_method(native_http,entry,"sensor","type")=="max"
    initial,calls=await native_capture(product,ws)
    current,_=await native_capture(product,ws)
    before=locked_snapshot(hass,entity_registry,current)
    ctx=product.ha_user_data.house_context(initial,current)
    assert ctx["sources"]["lux"]["status"]=="observed"
    assert ctx["sources"]["lux"]["entity_id"]==group.entity_id
    assert ctx["sources"]["lux"]["values"]=={"value":700.0,"unit":"lx"}
    row=next(x for x in ctx["lux_candidates"] if x["entity_id"]==group.entity_id)
    # Current 203 does not qualify generic native group Options. It may show
    # the native reported value, but must not claim configured mean/method,
    # full operand coverage or complete consumer proof.
    assert row["kind"]=="derived" and row["sources_complete"] is False
    assert row["source_ids"]==[] and row["consumers_complete"] is False
    assert "method" not in row
    await unchanged_after(product,ws,hass,entity_registry,before,calls)

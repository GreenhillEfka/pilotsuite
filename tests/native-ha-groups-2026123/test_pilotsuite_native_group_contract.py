"""PREREQUISITE: isolated HA Core 2026.12.3 upstream pytest fixture only.

This is NOT a PilotSuite gateway or an HA client. Every ID and state is
created by a fresh in-memory hass test fixture; no real household/network.
The file is an acceptance-test proposal, not a passed native qualification.
"""
from copy import deepcopy
from importlib.metadata import version

import pytest
from pytest_homeassistant.common import MockConfigEntry, get_schema_suggested_value
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.setup import async_setup_component
from homeassistant.helpers import entity_registry as er

pytestmark = pytest.mark.skipif(version("homeassistant") != "2026.12.3",
                               reason="Exact native contract version required")


async def binary_fixture(hass, registry, *, all_mode=True):
    ids=[]
    for suffix in ("one","two","three"):
        row=registry.async_get_or_create("binary_sensor","ps_qa_fixture","qa-"+suffix,
                                        suggested_object_id="qa_"+suffix)
        hass.states.async_set(row.entity_id, "off" if suffix=="three" else "on",
                              {"device_class":"motion"})
        ids.append(row.entity_id)
    entry=MockConfigEntry(domain="group",title="QA Native Anchor",data={},
        options={"name":"QA Native Anchor","group_type":"binary_sensor",
                 "entities":[registry.async_get(ids[0]).id,ids[1]],
                 "hide_members":False,"all":all_mode})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    anchor=registry.async_get("binary_sensor.qa_native_anchor")
    assert anchor is not None
    assert anchor.unique_id==entry.entry_id
    assert anchor.config_entry_id==entry.entry_id
    assert hass.states.get(anchor.entity_id).attributes["entity_id"]==ids[:2]
    return entry,anchor,ids


async def open_form(hass,entry):
    form=await hass.config_entries.options.async_init(entry.entry_id)
    assert form["type"] is FlowResultType.FORM
    return form


def suggested(form,key):
    return get_schema_suggested_value(form["data_schema"].schema,key)


def registry_snapshot(registry,ids):
    return {eid:(registry.async_get(eid).id,registry.async_get(eid).unique_id,
                 registry.async_get(eid).hidden_by,registry.async_get(eid).disabled_by,
                 registry.async_get(eid).area_id,frozenset(registry.async_get(eid).labels))
            for eid in ids}


async def test_read_abort_and_fresh_native_suggestions(hass,entity_registry):
    entry,anchor,ids=await binary_fixture(hass,entity_registry)
    old=deepcopy(dict(entry.options))
    before=registry_snapshot(entity_registry,ids+[anchor.entity_id])
    form=await open_form(hass,entry)
    assert form["step_id"]=="binary_sensor"
    assert suggested(form,"entities")==old["entities"]
    assert suggested(form,"all") is True
    assert suggested(form,"hide_members") is False
    hass.config_entries.options.async_abort(form["flow_id"])
    await hass.async_block_till_done()
    assert dict(entry.options)==old
    assert registry_snapshot(entity_registry,ids+[anchor.entity_id])==before
    assert hass.states.get(anchor.entity_id).attributes["entity_id"]==ids[:2]
    fresh=await open_form(hass,entry)
    assert suggested(fresh,"entities")==old["entities"]
    assert suggested(fresh,"all") is True
    hass.config_entries.options.async_abort(fresh["flow_id"])


async def test_visible_member_change_exact_readback_and_reload_events(hass,entity_registry):
    entry,anchor,ids=await binary_fixture(hass,entity_registry)
    old=deepcopy(dict(entry.options)); before=registry_snapshot(entity_registry,ids+[anchor.entity_id])
    events=[]
    def record(event):
        if event.data.get("entity_id")==anchor.entity_id:
            a,b=event.data.get("old_state"),event.data.get("new_state")
            events.append((a.state if a else None,b.state if b else None))
    unsub=hass.bus.async_listen(EVENT_STATE_CHANGED,record)
    try:
        form=await open_form(hass,entry)
        selected=[old["entities"][0],ids[2]]
        result=await hass.config_entries.options.async_configure(form["flow_id"],
                 user_input={"entities":selected,"hide_members":False,"all":True})
        assert result["type"] is FlowResultType.CREATE_ENTRY
        await hass.async_block_till_done()
        assert dict(entry.options)==dict(old,entities=selected)
        assert registry_snapshot(entity_registry,ids+[anchor.entity_id])==before
        assert hass.states.get(anchor.entity_id).attributes["entity_id"]==[ids[0],ids[2]]
        assert hass.states.get(anchor.entity_id).state=="off"
        assert any(new=="off" for _,new in events)
        fresh=await open_form(hass,entry)
        assert suggested(fresh,"entities")==selected
        assert suggested(fresh,"all") is True
        assert suggested(fresh,"hide_members") is False
        hass.config_entries.options.async_abort(fresh["flow_id"])
    finally:unsub()


async def test_visibility_callback_changes_newly_selected_not_removed_member(hass,entity_registry):
    entry,anchor,ids=await binary_fixture(hass,entity_registry)
    entity_registry.async_update_entity(ids[1],hidden_by=er.RegistryEntryHider.INTEGRATION)
    entity_registry.async_update_entity(ids[2],hidden_by=er.RegistryEntryHider.USER)
    form=await open_form(hass,entry)
    # This intentionally probes the native side effect in a disposable fixture;
    # no PilotSuite write adapter may admit this situation.
    result=await hass.config_entries.options.async_configure(form["flow_id"],
           user_input={"entities":[ids[0],ids[2]],"hide_members":False,"all":True})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert entity_registry.async_get(ids[1]).hidden_by is er.RegistryEntryHider.INTEGRATION
    assert entity_registry.async_get(ids[2]).hidden_by is None


async def test_and_distinguishes_absent_state_unknown_and_unavailable(hass,entity_registry):
    _,anchor,ids=await binary_fixture(hass,entity_registry)
    assert hass.states.get(anchor.entity_id).state=="on"
    # A registered member may temporarily have no state during reload.
    hass.states.async_remove(ids[1])
    await hass.async_block_till_done()
    assert hass.states.get(anchor.entity_id).state=="on"
    for state in ("unknown","unavailable"):
        hass.states.async_set(ids[1],state,{"device_class":"motion"})
        await hass.async_block_till_done()
        assert hass.states.get(anchor.entity_id).state=="unknown"
    hass.states.async_remove(ids[0]);hass.states.async_remove(ids[1])
    await hass.async_block_till_done()
    assert hass.states.get(anchor.entity_id).state=="unavailable"


async def test_old_flow_is_not_authoritative_after_other_editor_changes_options(hass,entity_registry):
    entry,_,ids=await binary_fixture(hass,entity_registry)
    old=deepcopy(dict(entry.options))
    form=await open_form(hass,entry)
    assert suggested(form,"all") is True
    # In-memory fixture models an independently completed native edit.
    hass.config_entries.async_update_entry(entry,options=dict(old,all=False,entities=[ids[0],ids[2]]))
    assert suggested(form,"entities")==old["entities"]
    assert suggested(form,"all") is True
    hass.config_entries.options.async_abort(form["flow_id"])
    reread=await open_form(hass,entry)
    assert suggested(reread,"entities")==[ids[0],ids[2]]
    assert suggested(reread,"all") is False
    hass.config_entries.options.async_abort(reread["flow_id"])


async def test_numeric_same_set_reorder_changes_first_available_value(hass,entity_registry):
    a,b="sensor.qa_num_one","sensor.qa_num_two"
    hass.states.async_set(a,"10",{"unit_of_measurement":"°C","device_class":"temperature"})
    hass.states.async_set(b,"30",{"unit_of_measurement":"°C","device_class":"temperature"})
    entry=MockConfigEntry(domain="group",title="QA Numeric Anchor",data={},
          options={"name":"QA Numeric Anchor","group_type":"sensor","entities":[a,b],
                   "hide_members":False,"type":"first_available","ignore_non_numeric":True})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    group="sensor.qa_numeric_anchor"
    assert float(hass.states.get(group).state)==10
    before=deepcopy(dict(entry.options));ident=entity_registry.async_get(group).id
    form=await open_form(hass,entry)
    assert suggested(form,"entities")==[a,b]
    assert suggested(form,"type")=="first_available"
    assert suggested(form,"ignore_non_numeric") is True
    done=await hass.config_entries.options.async_configure(form["flow_id"],
           user_input={"entities":[b,a],"hide_members":False,"type":"first_available","ignore_non_numeric":True})
    assert done["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert dict(entry.options)==dict(before,entities=[b,a])
    assert entity_registry.async_get(group).id==ident
    assert float(hass.states.get(group).state)==30


async def test_membership_reload_can_reach_native_transition_consumers(hass,entity_registry):
    entry,anchor,ids=await binary_fixture(hass,entity_registry)
    # Synthetic local input_booleans stand in for consumers; no light, music
    # or other household action. Compare strict from/to with to-only.
    assert await async_setup_component(hass,"input_boolean",{"input_boolean":{
        "qa_to_only":{"initial":False},"qa_strict":{"initial":False}}})
    cfg=[]
    for suffix,transition in (("to_only",{"to":"off"}),("strict",{"from":"on","to":"off"})):
        cfg.append({"alias":"QA "+suffix,
                    "triggers":[{"trigger":"state","entity_id":anchor.entity_id,**transition}],
                    "actions":[{"action":"input_boolean.turn_on","target":{"entity_id":"input_boolean.qa_"+suffix}}]})
    assert await async_setup_component(hass,"automation",{"automation":cfg})
    await hass.async_block_till_done()
    events=[]
    def record(event):
        if event.data.get("entity_id")==anchor.entity_id:
            a,b=event.data.get("old_state"),event.data.get("new_state")
            events.append((a.state if a else None,b.state if b else None))
    unsub=hass.bus.async_listen(EVENT_STATE_CHANGED,record)
    try:
        form=await open_form(hass,entry)
        done=await hass.config_entries.options.async_configure(form["flow_id"],user_input={
            "entities":[ids[0],ids[2]],"hide_members":False,"all":True})
        assert done["type"] is FlowResultType.CREATE_ENTRY
        await hass.async_block_till_done()
        assert hass.states.get(anchor.entity_id).state=="off"
        assert any(b=="off" for _,b in events)
        assert hass.states.get("input_boolean.qa_to_only").state=="on"
        assert (hass.states.get("input_boolean.qa_strict").state=="on")==(("on","off") in events)
    finally:unsub()

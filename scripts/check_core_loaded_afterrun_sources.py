"""Prove the in-memory HA Jinja and loaded automation authority without evaluation."""
import asyncio
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
import tempfile
from types import SimpleNamespace

from homeassistant import config_entries,loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.automation.const import DATA_COMPONENT
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.script import Script
from homeassistant.helpers.template import async_load_custom_templates

from custom_components.pilotsuite_single_action.automation_yaml import revision
from custom_components.pilotsuite_single_action.native_afterrun_loaded_sources import attest_loaded_cap_sources


async def run():
    with tempfile.TemporaryDirectory(prefix="ps-loaded-cap-") as directory:
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        admin=await hass.auth.async_create_user("Fixture admin",group_ids=[GROUP_ID_ADMIN])
        reader=await hass.auth.async_create_user("Fixture reader",group_ids=[GROUP_ID_READ_ONLY])
        labels=lr.async_get(hass)
        ancestor=labels.async_create("Habitus Zone").label_id
        tag=labels.async_create("Fixture Cap Scope").label_id
        area=ar.async_get(hass).async_create("Fixture Cap Scope",labels={tag})
        registry=er.async_get(hass)
        anchor=registry.async_get_or_create("binary_sensor","fixture","presence",suggested_object_id="fixture_cap_zone")
        registry.async_update_entity(anchor.entity_id,area_id=area.id,labels={tag,ancestor})
        hass.states.async_set(anchor.entity_id,"on",{"device_class":"occupancy"})
        rule=registry.async_get_or_create("automation","automation","cap_fixture",suggested_object_id="cap_fixture")
        registry.async_update_entity(rule.entity_id,area_id=area.id,labels={tag})
        hass.states.async_set(rule.entity_id,"on",{"id":"cap_fixture"})
        path=Path(directory)/"custom_templates"/"reviewed_cap.jinja"
        path.parent.mkdir()
        original="{% macro cap(base) %}{{ deliberately_unavailable_marker(base) }}{% endmacro %}"
        duration={"duration":"{% from 'reviewed_cap.jinja' import cap as exact_cap %}{{ exact_cap(5) }}"}
        raw={"id":"cap_fixture","actions":[{"choose":[{}]*6+[{"sequence":[{"data":duration}]}]}]}
        active=AutomationEntity("cap_fixture","Inert cap fixture",[],None,Script(hass,[],"Never run","automation"),
                                False,None,None,raw,None,{"stored_traces":4})
        active.hass=hass
        active.entity_id=rule.entity_id
        hass.data[DATA_COMPONENT]=SimpleNamespace(get_entity=lambda entity:active if entity==rule.entity_id else None)
        scope=(anchor.entity_id,rule.entity_id,"input_number.fixture_maximum","action/0/choose/6/sequence/0")
        review={"scope":scope,"macro_file":path.name,"macro_name":"cap",
                "macro_sha256":sha256(original.encode()).hexdigest(),"native_rule_id":"cap_fixture",
                "config":deepcopy(raw),"duration_data":deepcopy(duration),
                "helpers":dict(baseline="input_number.fixture_base",maximum=scope[2],
                    occupied_step_minutes="input_number.fixture_scale",extra_per_step="input_number.fixture_extra")}
        def attest(user=admin,descriptor=review):
            return attest_loaded_cap_sources(hass,user,scope,descriptor)
        try:
            path.write_text(original,encoding="utf-8")
            assert attest() is None,"unloaded disk file is not evidence"
            await async_load_custom_templates(hass)
            proof=attest()
            assert proof and proof["revision"]==revision(raw)
            assert proof["config"]==raw and proof["config"] is not raw
            assert attest(reader) is None
            path.write_text(original+"\n",encoding="utf-8")
            assert attest()==proof,"disk changed without refreshing loaded cache"
            await async_load_custom_templates(hass)
            assert attest() is None,"loaded macro revision changed"
            path.write_text(original,encoding="utf-8")
            await async_load_custom_templates(hass)
            active.raw_config=raw|{"alias":"Another loaded revision"}
            assert attest() is None
            active.raw_config=raw
            linked=original+"{% include 'unreviewed.jinja' %}"
            path.write_text(linked,encoding="utf-8")
            await async_load_custom_templates(hass)
            assert attest(descriptor=review|{"macro_sha256":sha256(linked.encode()).hexdigest()}) is None
        finally:
            await hass.async_stop()
    print("PASS Core loaded afterrun source: disk alone and changed loaded revisions denied; reviewed exact cache and rule accepted without evaluation")


if __name__=="__main__":
    asyncio.run(run())

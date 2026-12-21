"""Prove the Core rule→service boundary does not assert an actor or a source rule."""
import asyncio
from importlib.metadata import version
import tempfile

from homeassistant import config_entries,loader
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.trace.const import DATA_TRACE
from homeassistant.core import Context,HomeAssistant,callback
from homeassistant.helpers.script import Script


async def run():
    assert version("homeassistant")=="2026.12.2"
    with tempfile.TemporaryDirectory(prefix="ps-automation-context-") as directory:
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.data[DATA_TRACE]={}
        observed=[]
        async def inert(call):
            observed.append(call.context)
        hass.services.async_register("fixture_probe","observe",inert)
        script=Script(hass,[{"action":"fixture_probe.observe"}],"Inert automation","automation")
        rule=AutomationEntity("fixture_rule","Inert automation",[],None,script,False,None,None,
                              {"id":"fixture_rule"},None,{"stored_traces":2})
        rule.hass=hass
        rule.entity_id="automation.fixture_rule"
        # This is not a platform boot test. Inert local service and no entity
        # state publication; actual Core automation, Script and ServiceRegistry
        # still carry and dispatch the invocation.
        @callback
        def skip_state_publication():
            pass
        script.change_listener=skip_state_publication
        try:
            initiating=Context(user_id="fixture-initiating-user")
            await rule.async_trigger({},context=initiating)
            await rule.async_trigger({})
            with_parent,actorless=observed
            assert with_parent.user_id is None and with_parent.parent_id==initiating.id
            assert actorless.user_id is None and actorless.parent_id is None
            assert all(not hasattr(item,"entity_id") for item in (with_parent,actorless))
        finally:
            await hass.async_stop()
    print("PASS Core automation→service: authentic manual trigger drops initiating user; scheduled-style trigger has neither actor nor parent")


if __name__=="__main__":
    asyncio.run(run())

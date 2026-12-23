"""One lifecycle for explicitly enrolled, capability-specific local AI Tasks."""
import asyncio

VERIFIED_CORE=frozenset({'2026.12.2','2026.12.3'})


class LocalTaskRuntime:
    def __init__(self,hass,entry,enrollment):
        self.hass=hass;self.entry=entry;self.enrollment=enrollment
        self.profile=enrollment.profile_from_data(entry.data)
        self.active=True;self.attached=False;self.busy=False

    def current(self,*,loading=False):
        e=self.enrollment
        if e.PLATFORM_READY is not True:return False
        from homeassistant.config_entries import ConfigEntryState
        return (self.active and self.attached and self.profile is not None
                and self.hass.data.get(e.DATA_KEY) is self and (self.entry.state is ConfigEntryState.LOADED
                    or loading and self.entry.state is ConfigEntryState.SETUP_IN_PROGRESS)
                and self.hass.config_entries.async_get_entry(self.entry.entry_id) is self.entry
                and e.valid_entry(self.entry) and e.profile_from_data(self.entry.data)==self.profile)


async def setup_local_entry(hass,entry,enrollment):
    if enrollment.PLATFORM_READY is not True:return False
    from homeassistant.const import Platform,__version__ as core
    e=enrollment
    if core not in VERIFIED_CORE or not e.valid_entry(entry):return False
    async with hass.data.setdefault(e.LOCK_KEY,asyncio.Lock()):
        if hass.data.get(e.DATA_KEY) is not None:return False
        runtime=e.Runtime(hass,entry);hass.data[e.DATA_KEY]=runtime
        try:
            from homeassistant.setup import async_setup_component
            if not await async_setup_component(hass,'ai_task',{}):
                hass.data.pop(e.DATA_KEY,None);return False
            await hass.config_entries.async_forward_entry_setups(entry,[Platform.AI_TASK])
        except BaseException:
            runtime.active=False
            if hass.data.get(e.DATA_KEY) is runtime:hass.data.pop(e.DATA_KEY)
            raise
        return True


async def unload_local_entry(hass,entry,enrollment):
    from homeassistant.const import Platform
    e=enrollment
    async with hass.data.setdefault(e.LOCK_KEY,asyncio.Lock()):
        runtime=hass.data.get(e.DATA_KEY)
        if runtime is None or runtime.entry is not entry:return True
        runtime.active=False
        unloaded=await hass.config_entries.async_unload_platforms(entry,[Platform.AI_TASK])
        if unloaded and hass.data.get(e.DATA_KEY) is runtime:hass.data.pop(e.DATA_KEY)
        return unloaded

def public_local_tasks(hass,actor):
    """Diagnostic listing only, never inspect host/model/options or invoke a task."""
    from . import ai_data_inference_entry as data,ai_decision_inference_entry as decision
    profiles=[]
    for capability,e,feature in (('generate_data',data,1),('evaluate',decision,8)):
        row={'capability':capability,'status':'not_enabled'}
        if e.PLATFORM_READY is True:
            row['status']='not_configured'
            runtime=hass.data.get(e.DATA_KEY)
            if runtime is not None:
                row['status']='unavailable'
                try:
                    from homeassistant.auth.permissions.const import POLICY_READ
                    from homeassistant.components.ai_task.const import DATA_COMPONENT,DATA_PREFERENCES
                    from homeassistant.helpers import entity_registry as er
                    from . import ai_task
                    cls=ai_task.PilotSuiteDataTask if e is data else ai_task.PilotSuiteDecisionTask
                    registry=er.async_get(hass);component=hass.data.get(DATA_COMPONENT)
                    entry=runtime.entry
                    matches=[item for item in er.async_entries_for_config_entry(registry,entry.entry_id)
                        if item.domain=='ai_task' and item.unique_id==e.UNIQUE_ID and item.platform=='pilotsuite_single_action']
                    if len(matches)==1 and runtime.current() and component is not None:
                        item=matches[0];entity=component.get_entity(item.entity_id);state=hass.states.get(item.entity_id)
                        preferences=hass.data.get(DATA_PREFERENCES)
                        supported_default=e is not data or preferences is not None and preferences.gen_data_entity_id!=item.entity_id
                        if (supported_default and not item.disabled_by and not item.hidden_by and actor.permissions.check_entity(item.entity_id,POLICY_READ)
                                and type(entity) is cls and entity.runtime is runtime and entity.available
                                and entity.supported_features==feature and state is not None and state.state!='unavailable'
                                and state.attributes.get('supported_features')==feature):
                            row={'capability':capability,'status':'available','entity':item.entity_id}
                except (ImportError,AttributeError,TypeError,ValueError):pass
        profiles.append(row)
    profiles.insert(1,{'capability':'generate_image','status':'provider_missing'})
    return profiles

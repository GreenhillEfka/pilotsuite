"""Independent, explicitly enrolled native evaluation model. No data/image flag."""
import sys

_ENROLLMENT=sys.modules[__name__]

from .ai_decision_inference import KIND,UNIQUE_ID,profile_from_data
from .ai_local_task_runtime import LocalTaskRuntime,VERIFIED_CORE,setup_local_entry,unload_local_entry

DATA_KEY='pilotsuite_single_action.ai_decision_inference_runtime'
LOCK_KEY=DATA_KEY+'.lock'
PLATFORM_READY=False  # Must first pass the genuine pinned evaluation fixture.


def valid_entry(entry):
    return entry.unique_id==UNIQUE_ID and entry.version==1 and profile_from_data(entry.data) is not None


class Runtime(LocalTaskRuntime):
    def __init__(self,hass,entry):super().__init__(hass,entry,_ENROLLMENT)


async def setup_entry(hass,entry):return await setup_local_entry(hass,entry,_ENROLLMENT)


async def unload_entry(hass,entry):return await unload_local_entry(hass,entry,_ENROLLMENT)

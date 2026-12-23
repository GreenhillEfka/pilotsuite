"""Dedicated staged global AI Task configuration, separate from private drafts."""
import sys

_ENROLLMENT=sys.modules[__name__]

from .ai_data_inference import KIND, UNIQUE_ID, profile_from_data
from .ai_local_task_runtime import LocalTaskRuntime, VERIFIED_CORE, setup_local_entry, unload_local_entry

DATA_KEY="pilotsuite_single_action.ai_data_inference_runtime"
LOCK_KEY=DATA_KEY+".lock"
# Genuine direct transport passed, but the Core native hook omits explicit
# selection provenance. The independent actor recheck is staged only; do not
# advertise this entity or permit enrollment until that boundary is resolved.
PLATFORM_READY=False


def valid_entry(entry):
    return (entry.unique_id==UNIQUE_ID and entry.version==1 and profile_from_data(entry.data) is not None)


class Runtime(LocalTaskRuntime):
    def __init__(self,hass,entry):super().__init__(hass,entry,_ENROLLMENT)


async def setup_entry(hass,entry):return await setup_local_entry(hass,entry,_ENROLLMENT)


async def unload_entry(hass,entry):return await unload_local_entry(hass,entry,_ENROLLMENT)

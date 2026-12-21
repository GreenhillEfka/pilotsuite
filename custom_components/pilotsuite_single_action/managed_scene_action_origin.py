"""Pinned Core action-origin evidence. Not an enrollment check or dispatcher."""
from dataclasses import dataclass
from importlib.metadata import version
import re

from homeassistant.components.automation.const import DATA_COMPONENT
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.automation.trace import AutomationTrace
from homeassistant.components.trace.const import DATA_TRACE
from homeassistant.core import Context
from homeassistant.helpers.script import script_stack_cv
from homeassistant.helpers.trace import trace_get,trace_id_get,trace_path_get,trace_stack_cv,trace_stack_top

from .automation_yaml import revision

_CORE_REVISION="2026.12.2"


@dataclass(frozen=True)
class NativeActionOrigin:
    automation_id: str
    run_id: str
    config_revision: str
    step: int
    context: Context
    trace: AutomationTrace


def capture_action_origin(hass,entity_id,config,context):
    """Match the exact live AutomationEntity, Script run, and in-task device step.

    Core trace state is a version-specific implementation detail, not a security
    principal. Call only from the dedicated native device-action implementation.
    Even a matching Origin supplies no permission to act unless separately
    compared against a current, independently enrolled owner grant.
    """
    if version("homeassistant")!=_CORE_REVISION or type(context) is not Context:
        return None
    if not isinstance(entity_id,str) or not re.fullmatch(r"automation\.[a-z0-9_]{1,220}",entity_id):
        return None
    component=hass.data.get(DATA_COMPONENT)
    rule=component.get_entity(entity_id) if component is not None else None
    if (type(rule) is not AutomationEntity or rule.hass is not hass or rule.entity_id!=entity_id
        or not isinstance(rule.unique_id,str) or not rule.unique_id or rule.raw_blueprint_inputs is not None):
        return None
    trace_id=trace_id_get()
    key=f"automation.{rule.unique_id}"
    if not isinstance(trace_id,tuple) or len(trace_id)!=2 or trace_id[0]!=key:
        return None
    path=re.fullmatch(r"action/(0|[1-9][0-9]{0,2})",trace_path_get())
    node=trace_stack_top(trace_stack_cv)
    if not path or node is None or node.path!=path.group():
        return None
    step=int(path[1])
    traces=hass.data.get(DATA_TRACE,{}).get(key)
    trace=traces.runs.get(trace_id[1]) if traces is not None else None
    if (type(trace) is not AutomationTrace or trace.context is not context
        or trace.not_triggered or trace._config is not rule.raw_config
        or trace._timestamp_finish is not None or trace._trace is not trace_get(clear=False)
        or not trace._trace or trace._trace.get(path.group())!=[node]):
        return None
    script=rule.action_script
    if script_stack_cv.get()!=[script.unique_id]:
        return None
    runs=[run for run in script._runs if run._context is context and run._step==step
          and run._action is config and run._started and not run._stop.done()]
    if len(runs)!=1:
        return None
    try:
        fingerprint=revision(rule.raw_config)
    except (TypeError,ValueError):
        return None
    return NativeActionOrigin(rule.unique_id,trace.run_id,fingerprint,step,context,trace)

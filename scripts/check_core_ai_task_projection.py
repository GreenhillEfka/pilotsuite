"""Pinned genuine Core task/ChatLog/Context classes; never run a model."""
from importlib.metadata import version
from homeassistant.components.ai_task import GenDataTask, GenDataTaskResult
from homeassistant.components.conversation import ChatLog, SystemContent, UserContent
from homeassistant.core import Context, HomeAssistant
from custom_components.pilotsuite_single_action.native_ai_task_projection import (
    project_native_data_task, native_data_result, TaskUnavailable,
)
from custom_components.pilotsuite_single_action.native_ai_task_contract import DataTask


def main():
    runtime=version("homeassistant")
    assert runtime in ("2026.12.2","2026.12.3")
    # ChatLog initialization is a plain dataclass; no Core boot or network.
    log=ChatLog(hass=None,conversation_id="local-fixture",
                content=[SystemContent(content="Never forwarded"),UserContent("Fixture text")])
    task=GenDataTask(name="Not forwarded",instructions="Fixture text")
    context=Context(user_id="fixture-user")
    projected=project_native_data_task(task,log,context=context)
    assert projected==DataTask("Fixture text")
    output=native_data_result(projected,log,"Synthetic response")
    assert type(output) is GenDataTaskResult and output.data=="Synthetic response"
    for context_value in (None,Context(),object()):
        try:project_native_data_task(task,log,context=context_value)
        except TaskUnavailable:pass
        else:raise AssertionError("Missing or untyped caller context accepted")
    task.attachments=[object()]
    try:project_native_data_task(task,log,context=context)
    except TaskUnavailable:pass
    else:raise AssertionError("Attachment accepted")
    print(f"PASS genuine Core {runtime} unregistered native input/result projection (no provider or enrollment)")


if __name__=="__main__":main()

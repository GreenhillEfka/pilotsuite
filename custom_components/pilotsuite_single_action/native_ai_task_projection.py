"""Unregistered projection of genuine HA AI task inputs; never dispatches.

A trusted per-invocation HA Context and independently established execution
enrollment are still required. The published platform hook does not expose
that Context, so this adapter is not mounted as a platform or service.
"""
from .native_ai_task_contract import DataTask, Field, TaskUnavailable, _valid_request, _validate_data


def strict_fields(document):
    """Only closed, required, flat scalar schemas; never silently drop constraints."""
    try:
        if (type(document) is not dict or set(document) != {
            "type", "properties", "required", "additionalProperties"
        } or document["type"] != "object" or document["additionalProperties"] is not False):
            raise ValueError
        properties, required = document["properties"], document["required"]
        if (type(properties) is not dict or type(required) is not list
                or len(required) != len(properties) or set(required) != set(properties)):
            raise ValueError
        fields = []
        for name, value in properties.items():
            if type(value) is not dict or set(value) != {"type"}:
                raise ValueError
            fields.append(Field(name, value["type"]))
        result = tuple(fields)
        if not _valid_request(DataTask("fixture", result)):
            raise ValueError
        return result
    except Exception:
        raise TaskUnavailable("task unavailable") from None


def project_native_data_task(task, chat_log, *, context):
    """Project explicit text only; Context must originate at a trusted caller.

    This checks types and correlation of the input text, not authorization.
    No actor, HA instance, history, prompt, task name or chat content is
    passed to the pure contract. No private ChatLog/entity context is read.
    """
    from homeassistant.components.ai_task import GenDataTask
    from homeassistant.components.conversation import ChatLog, SystemContent, UserContent
    from homeassistant.core import Context
    import probatio

    try:
        if (type(context) is not Context or not context.user_id
                or type(task) is not GenDataTask or type(chat_log) is not ChatLog
                or task.attachments or task.llm_api is not None or chat_log.llm_api is not None
                or len(chat_log.content) != 2 or type(chat_log.content[0]) is not SystemContent
                or type(chat_log.content[1]) is not UserContent
                or chat_log.content[1].content != task.instructions or chat_log.content[1].attachments):
            raise ValueError
        fields = None
        if task.structure is not None:
            if type(task.structure) is not probatio.Schema:
                raise ValueError
            fields = strict_fields(probatio.to_openapi(task.structure, openapi_version="3.1.0"))
        result = DataTask(task.instructions, fields)
        if not _valid_request(result):
            raise ValueError
        return result
    except Exception:
        raise TaskUnavailable("task unavailable") from None


def native_data_result(task, chat_log, data):
    """Return HA's native result only after the pure strict result check."""
    from homeassistant.components.ai_task import GenDataTaskResult
    from homeassistant.components.conversation import ChatLog

    if type(task) is not DataTask or type(chat_log) is not ChatLog or not _valid_request(task):
        raise TaskUnavailable("task unavailable")
    return GenDataTaskResult(conversation_id=chat_log.conversation_id,
                             data=_validate_data(task.fields, data))

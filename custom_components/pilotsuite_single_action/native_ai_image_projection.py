"""Staged strict native AI image boundary, not a registered provider.

Only an independently enrolled, exact image model could call this adapter.
The current native public entity hook does not expose a trusted invocation
actor; this module does not claim that authority or make any provider requests.
"""
from io import BytesIO
from .native_ai_task_contract import DataTask, TaskUnavailable, _valid_request

MAX_BYTES = 4 * 1024 * 1024
MAX_DIMENSION = 1024


def project_image(task, chat_log):
    """Return only explicitly supplied instructions from a fresh task."""
    from homeassistant.components.ai_task import GenImageTask
    from homeassistant.components.conversation import ChatLog, SystemContent, UserContent
    try:
        if (type(task) is not GenImageTask or type(chat_log) is not ChatLog
                or task.attachments or chat_log.llm_api is not None
                or len(chat_log.content) != 2 or type(chat_log.content[0]) is not SystemContent
                or type(chat_log.content[1]) is not UserContent
                or chat_log.content[1].attachments or chat_log.content[1].content != task.instructions
                or not _valid_request(DataTask(task.instructions))):
            raise ValueError
        return task.instructions
    except Exception:
        raise TaskUnavailable('image task unavailable') from None


def canonical_png(raw):
    """Validate complete static PNG and return pixels only, without metadata.

    Call off the event loop. Input/output bytes and decoded dimensions are
    bounded before decompression; the Core media service owns storage/URLs.
    """
    from PIL import Image
    try:
        if type(raw) is not bytes or not 1 <= len(raw) <= MAX_BYTES:
            raise ValueError
        with Image.open(BytesIO(raw), formats=['PNG']) as image:
            if (image.format != 'PNG' or image.mode not in ('RGB','RGBA')
                    or not all(1 <= dim <= MAX_DIMENSION for dim in image.size)
                    or getattr(image, 'n_frames', 1) != 1 or getattr(image,'is_animated',False)):
                raise ValueError
            size=image.size;mode=image.mode
            image.verify()
        with Image.open(BytesIO(raw), formats=['PNG']) as image:
            image.load()
            if image.size != size or image.mode != mode:
                raise ValueError
            clean=Image.frombytes(mode,size,image.tobytes())
        output=BytesIO();clean.save(output,format='PNG');clean.close()
        data=output.getvalue()
        if not 1 <= len(data) <= MAX_BYTES:raise ValueError
        return data,*size
    except Exception:
        raise TaskUnavailable('image task unavailable') from None


async def native_image_result(hass, chat_log, raw, *, expected_model, supplied_model, current):
    """Return Core's image result only for the exact still-current model.

    `current` must be a trusted synchronous enrollment/permission assertion,
    never a caller assertion or model claim. No enrollment/runtime uses this
    staged function today. The caller must independently verify model origin.
    """
    from homeassistant.components.ai_task import GenImageTaskResult
    from homeassistant.components.conversation import ChatLog
    try:
        if (type(chat_log) is not ChatLog or type(expected_model) is not str
                or not 1 <= len(expected_model) <= 128 or type(supplied_model) is not str
                or supplied_model != expected_model or not current()):raise ValueError
        data,width,height=await hass.async_add_executor_job(canonical_png,raw)
        if not current():raise ValueError
        return GenImageTaskResult(image_data=data,conversation_id=chat_log.conversation_id,
            mime_type='image/png',width=width,height=height,model=expected_model)
    except Exception:
        raise TaskUnavailable('image task unavailable') from None

"""Load opt-in server-side preview scope without creating or changing storage."""
from collections.abc import Mapping
import json
import os
from stat import S_ISREG

from .afterrun_cap_scope import MODEL
from .native_afterrun_recorder import ReviewedRecorderScope

STORAGE_KEY = 'pilotsuite_single_action.afterrun_cap_reviews'
_AXES = ('baseline', 'maximum', 'occupied_step_minutes', 'extra_per_step')
_KEYS = {'model', 'scope', 'helpers', 'source', 'timer', 'usage_timer', 'latch',
         'recorder_guards', 'native_rule_id', 'config', 'duration_data', 'macro_file',
         'macro_name', 'macro_sha256'}


def reviewed_scopes(data):
    if (type(data) is not dict or set(data) != {'reviews'}
            or type(data['reviews']) is not list or not 1 <= len(data['reviews']) <= 16):
        return ()
    result = []
    seen = set()
    for row in data['reviews']:
        if (type(row) is not dict or set(row) != _KEYS or row['model'] != MODEL
                or type(row['scope']) is not list or len(row['scope']) != 4
                or not all(type(x) is str for x in row['scope'])
                or type(row['recorder_guards']) is not list
                or not isinstance(row['helpers'], Mapping) or set(row['helpers']) != set(_AXES)
                or type(row['config']) is not dict or type(row['duration_data']) is not dict):
            return ()
        scope = tuple(row['scope'])
        guards = tuple(row['recorder_guards'])
        if scope in seen or not ReviewedRecorderScope(
                scope, row['source'], row['timer'], row['latch'], row['usage_timer'],
                guards, tuple(row['helpers'][axis] for axis in _AXES)).ids():
            return ()
        seen.add(scope)
        result.append(dict(row, scope=scope, recorder_guards=guards))
    return tuple(result)


def _read_local_review_file(path):
    # HA Store recovery can move corrupt files even when configured read-only.
    # This optional import must never create, rename, or migrate owner's files.
    limit = 512 * 1024
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
        with os.fdopen(fd, 'rb') as stream:
            meta = os.fstat(stream.fileno())
            if not S_ISREG(meta.st_mode) or meta.st_size > limit:
                return ()
            raw = stream.read(limit + 1)
        if len(raw) > limit:
            return ()
        data = json.loads(raw)
    except (OSError, ValueError, RecursionError):
        return ()
    if (type(data) is not dict or set(data) != {'version', 'minor_version', 'key', 'data'}
            or type(data['version']) is not int or data['version'] != 1
            or type(data['minor_version']) is not int or data['minor_version'] != 1
            or data['key'] != STORAGE_KEY):
        return ()
    return reviewed_scopes(data['data'])


async def load_cap_preview_source(hass):
    from .native_afterrun_cap_helpers import NativeCapCapabilitySource

    path = hass.config.path('.storage', STORAGE_KEY)
    scopes = await hass.async_add_executor_job(_read_local_review_file, path)
    return NativeCapCapabilitySource(hass, scopes) if scopes else None

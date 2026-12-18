"""Private deployment configuration and guarded archive bridge for native capture."""
from dataclasses import fields
from hashlib import sha256
from hmac import compare_digest
import json
from pathlib import Path
import re

from .reviewed_product_runs import _read_bytes, _reject_constant, _unique_object

FILE = 'native-capture-bindings.json'
SCHEMA = 'pilotsuite-native-capture-v1'
PIN = re.compile(r'[a-f0-9]{64}')


def read_bindings(data_dir, pin, binding_type):
    if not isinstance(pin, str) or not PIN.fullmatch(pin):
        return ()
    try:
        raw = _read_bytes(Path(data_dir), filename=FILE)
        if not compare_digest(sha256(raw).hexdigest(), pin):
            return ()
        data = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object, parse_constant=_reject_constant)
        if (type(data) is not dict or set(data) != {'schema', 'bindings'} or data['schema'] != SCHEMA
                or type(data['bindings']) is not list or not 1 <= len(data['bindings']) <= 24):
            return ()
        allowed = {field.name for field in fields(binding_type)}
        found = []
        for row in data['bindings']:
            if type(row) is not dict or set(row) not in (allowed, allowed - {'output'}):
                return ()
            found.append(binding_type(**row))
        return tuple(found)
    except (OSError, ValueError, TypeError, RecursionError):
        return ()


def scope_key(value):
    keys = ('zone_id', 'zone_revision', 'area_id', 'signal', 'rule_revision')
    return tuple(value[k] if isinstance(value, dict) else getattr(value, k) for k in keys)


class ScopedCaptureArchive:
    """Check current native inventory independently before storing verified rows."""

    def __init__(self, archive, bindings, admitted, recorded=None):
        self._archive = archive
        self._admitted = admitted
        self._recorded = recorded
        self._bindings = {scope_key(binding):binding for binding in bindings}
        if len(self._bindings) != len(bindings):
            raise ValueError('Ambiguous native capture scope')

    async def replace_brain_replay(self, scope, rows):
        binding = self._bindings.get(scope_key(scope))
        if binding is None or not await self._admitted(binding):
            return
        if await self._archive.replace_brain_native_capture(scope, rows) and self._recorded:
            self._recorded(scope)

"""Read an explicitly pinned synthetic run catalog from local app data.

This verifies a local fixture, not HA history, a current registry binding or
causality. A run with empty or partial evidence is still a valid selection.
Authorization and zone/automation scope checks belong to the caller.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat
from typing import Literal, TypedDict, cast

CATALOG_FILE = 'product-runs.json'
CATALOG_SCHEMA = 'pilotsuite-product-runs-v1'
SOURCE = 'synthetic_local'
MAX_BYTES = 1024 * 1024
_PIN = re.compile(r'[0-9a-f]{64}')
_TOKEN = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,127}')
_ZONE = re.compile(r'hz_[0-9a-f]{32}')
_AUTOMATION = re.compile(r'automation\.[a-z0-9_]{1,128}')
_PLATFORM = re.compile(r'[a-z0-9_]{1,64}')
_UTC = re.compile(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?Z')


class AutomationIdentity(TypedDict):
    entity_id: str
    platform: str
    unique_id: str


class EvidenceRecord(TypedDict):
    ref: str
    kind: Literal['sensor', 'trace', 'device_report']
    at: str


class RunRecord(TypedDict):
    run_id: str
    source: Literal['synthetic_local']
    revision: str
    zone_id: str
    automation: AutomationIdentity
    evidence: list[EvidenceRecord]


class CatalogResult(TypedDict):
    status: Literal['verified', 'unavailable']
    runs: list[RunRecord]


def _matches(pattern: re.Pattern[str], value: object) -> bool:
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate JSON key')
        result[key] = value
    return result


def _run_key(run: RunRecord) -> tuple[str, str, str]:
    return run['run_id'], run['source'], run['revision']


@contextmanager
def _directory_fd(path: Path) -> Iterator[int]:
    # Do not resolve aliases: each component must itself be a directory.
    if '..' in path.parts:
        raise ValueError('parent traversal is not a catalog directory')
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open(path.anchor or '.', flags)
    try:
        for component in path.parts[bool(path.anchor):]:
            next_fd = os.open(component, flags, dir_fd=fd)
            os.close(fd)
            fd = next_fd
        yield fd
    finally:
        os.close(fd)


def _file_stamp(meta: os.stat_result) -> tuple[int, ...]:
    if not stat.S_ISREG(meta.st_mode) or meta.st_nlink != 1 or meta.st_size > MAX_BYTES:
        raise ValueError('not a bounded, single-link regular file')
    return meta.st_dev, meta.st_ino, meta.st_size, meta.st_mtime_ns, meta.st_ctime_ns


def _read_bytes(data_dir: Path) -> bytes:
    with _directory_fd(data_dir) as directory:
        stamp = _file_stamp(os.stat(CATALOG_FILE, dir_fd=directory, follow_symlinks=False))

        def open_catalog(name: str, flags: int) -> int:
            return os.open(name, flags | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)

        with open(CATALOG_FILE, 'rb', opener=open_catalog) as file:
            if _file_stamp(os.fstat(file.fileno())) != stamp:
                raise ValueError('source changed while opening')
            raw = file.read(MAX_BYTES + 1)
            if len(raw) != stamp[2] or _file_stamp(os.fstat(file.fileno())) != stamp:
                raise ValueError('source changed while reading')
            with _directory_fd(data_dir) as current:
                if _file_stamp(os.stat(CATALOG_FILE, dir_fd=current, follow_symlinks=False)) != stamp:
                    raise ValueError('source changed while reading')
            return raw


def _validated_runs(catalog: object) -> list[RunRecord]:
    if (not isinstance(catalog, dict) or set(catalog) != {'schema', 'runs'}
            or catalog['schema'] != CATALOG_SCHEMA or not isinstance(catalog['runs'], list)):
        raise ValueError('invalid catalog')
    seen: set[tuple[str, str, str]] = set()
    for run in catalog['runs']:
        if (not isinstance(run, dict) or set(run) != RunRecord.__required_keys__
                or not _matches(_TOKEN, run['run_id']) or run['source'] != SOURCE
                or not _matches(_TOKEN, run['revision']) or not _matches(_ZONE, run['zone_id'])
                or not isinstance(run['evidence'], list)):
            raise ValueError('invalid run')
        key = _run_key(cast(RunRecord, run))
        if key in seen:
            raise ValueError('duplicate run tuple')
        seen.add(key)
        automation = run['automation']
        if (not isinstance(automation, dict) or set(automation) != AutomationIdentity.__required_keys__
                or not _matches(_AUTOMATION, automation['entity_id'])
                or not _matches(_PLATFORM, automation['platform'])
                or not _matches(_TOKEN, automation['unique_id'])):
            raise ValueError('invalid automation identity')
        refs: set[str] = set()
        for row in run['evidence']:
            if (not isinstance(row, dict) or set(row) != EvidenceRecord.__required_keys__
                    or not _matches(_TOKEN, row['ref']) or row['ref'] in refs
                    or row['kind'] not in ('sensor', 'trace', 'device_report')
                    or not _matches(_UTC, row['at'])):
                raise ValueError('invalid evidence')
            datetime.fromisoformat(row['at'][:-1] + '+00:00')
            refs.add(row['ref'])
    return cast(list[RunRecord], catalog['runs'])


def read_catalog(data_dir: Path, pin: str) -> CatalogResult:
    """Freshly read ``product-runs.json`` using a trusted lowercase SHA-256 pin."""
    try:
        if not _matches(_PIN, pin):
            raise ValueError('invalid pin')
        raw = _read_bytes(data_dir)
        if sha256(raw).hexdigest() != pin:
            raise ValueError('pin mismatch')
        catalog = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object)
        return {'status': 'verified', 'runs': _validated_runs(catalog)}
    except (OSError, ValueError, RecursionError):
        return {'status': 'unavailable', 'runs': []}


def select_run(data_dir: Path, pin: str, *, run_id: str, source: str, revision: str) -> RunRecord | None:
    """Re-read and match exactly; neither timestamps nor other revisions can select a run."""
    if not _matches(_TOKEN, run_id) or source != SOURCE or not _matches(_TOKEN, revision):
        return None
    key = run_id, source, revision
    return next((run for run in read_catalog(data_dir, pin)['runs'] if _run_key(run) == key), None)

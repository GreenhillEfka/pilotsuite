"""Read an operator-reviewed run catalog, not Home Assistant history.

The operator supplies ``reviewed-product-runs.json`` and sets the trusted
SHA-256 of its exact UTF-8 bytes separately. The file is a strict object
with ``schema: pilotsuite-reviewed-product-runs-v1`` and a ``runs`` array.
No alternate file or source is consulted. See the record types for exact keys.

An ``exact_trace_review`` attestation is the operator's statement that the
named trace run and historical automation revision in the named HA instance
were reviewed for this exact enclosing run. Its scope includes the entire
run object (selector, zone/revision, stable automation identity, time, answer
and evidence), bound together by the file pin. ``trace_ref`` names the reviewed
trace citation; if citations are supplied it must occur in that run's evidence.
A reviewed run with no publishable citations is only a selection, not evidence.
Recorder timestamps alone do not qualify for this attestation.

``verified`` means structurally valid, exact pinned bytes, not independent
validation of the operator's attestation, HA causality, coverage, or device
outcome. The caller must enforce authorization and trusted instance, current
zone revision and automation identity, and use the exact (run_id, source,
revision) tuple on a fresh read for resolution. Text is plain data, not HTML.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from errno import ELOOP, ENOTDIR
from hashlib import sha256
from hmac import compare_digest
import json
import os
from pathlib import Path
import re
import stat
from typing import Literal, TypedDict, cast


CATALOG_FILE = 'reviewed-product-runs.json'
CATALOG_SCHEMA = 'pilotsuite-reviewed-product-runs-v1'
MAX_BYTES = 1024 * 1024
MAX_RUNS = 256
MAX_EVIDENCE_PER_RUN = 32
_MAX_SAFE_INT = 2**53 - 1
_MAX_TEXT = 4096
_PIN = re.compile(r'[0-9a-f]{64}')
_TOKEN = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,127}')
_SOURCE = re.compile(r'reviewed-[A-Za-z0-9][A-Za-z0-9_.-]{0,118}')
_ZONE = re.compile(r'hz_[0-9a-f]{32}')
_ENTITY = re.compile(r'automation\.[a-z0-9_]{1,128}')
_PLATFORM = re.compile(r'[a-z0-9_]{1,64}')
_UTC = re.compile(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]{1,6})?Z')
_BAD_TEXT = re.compile(r'[\x00-\x08\x0b-\x1f\x7f-\x9f\ud800-\udfff]')


class AutomationIdentity(TypedDict):
    entity_id: str
    platform: str
    unique_id: str


class EvidenceRecord(TypedDict):
    ref: str
    observed_at: str
    text: str


class ReviewAttestation(TypedDict):
    kind: Literal['exact_trace_review']
    review_id: str
    instance_id: str
    trace_run_id: str
    automation_revision: str
    trace_ref: str


class ReviewedRun(TypedDict):
    run_id: str
    source: str
    revision: str
    zone_id: str
    zone_revision: int
    automation: AutomationIdentity
    observed_at: str
    answer: str
    evidence: list[EvidenceRecord]
    attestation: ReviewAttestation


class ReviewedRunsResult(TypedDict):
    status: Literal['verified', 'disabled', 'unavailable', 'invalid']
    runs: list[ReviewedRun]


def _matches(pattern: re.Pattern[str], value: object) -> bool:
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _text(value: object) -> bool:
    return (isinstance(value, str) and 0 < len(value) <= _MAX_TEXT
            and bool(value.strip()) and _BAD_TEXT.search(value) is None)


def _check_utc(value: object) -> None:
    if not isinstance(value, str) or not _UTC.fullmatch(value):
        raise ValueError('invalid UTC timestamp')
    datetime.fromisoformat(value[:-1] + '+00:00')


def _unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    obj: dict[str, object] = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError('duplicate JSON key')
        obj[key] = value
    return obj


def _reject_constant(_value: str) -> None:
    raise ValueError('invalid JSON constant')


@contextmanager
def _directory_fd(path: Path) -> Iterator[int]:
    # Walk by descriptor, refusing aliases to the file or any directory.
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open(path.anchor, flags)
    try:
        for component in path.parts[1:]:
            child = os.open(component, flags, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def _file_stamp(info: os.stat_result) -> tuple[int, ...]:
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > MAX_BYTES:
        raise ValueError('not a bounded, single-link regular file')
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def _read_bytes(data_dir: Path, *, filename: str = CATALOG_FILE) -> bytes:
    if '..' in data_dir.parts:
        raise ValueError('parent traversal is not a catalog directory')
    data_dir = data_dir.absolute()
    with _directory_fd(data_dir) as directory:
        stamp = _file_stamp(os.stat(filename, dir_fd=directory, follow_symlinks=False))

        def open_catalog(name: str, flags: int) -> int:
            return os.open(name, flags | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)

        with open(filename, 'rb', opener=open_catalog) as file:
            if _file_stamp(os.fstat(file.fileno())) != stamp:
                raise ValueError('catalog changed while opening')
            raw = file.read(MAX_BYTES + 1)
            if len(raw) != stamp[2] or _file_stamp(os.fstat(file.fileno())) != stamp:
                raise ValueError('catalog changed while reading')
            with _directory_fd(data_dir) as current:
                if _file_stamp(os.stat(filename, dir_fd=current, follow_symlinks=False)) != stamp:
                    raise ValueError('catalog changed while reading')
    return raw


def _validated_runs(catalog: object) -> list[ReviewedRun]:
    if (not isinstance(catalog, dict) or set(catalog) != {'schema', 'runs'}
            or catalog['schema'] != CATALOG_SCHEMA or not isinstance(catalog['runs'], list)
            or len(catalog['runs']) > MAX_RUNS):
        raise ValueError('invalid catalog')
    seen: set[tuple[str, str, str]] = set()
    for run in catalog['runs']:
        if (not isinstance(run, dict) or set(run) != ReviewedRun.__required_keys__
                or not _matches(_TOKEN, run['run_id']) or not _matches(_SOURCE, run['source'])
                or not _matches(_TOKEN, run['revision']) or not _matches(_ZONE, run['zone_id'])
                or type(run['zone_revision']) is not int or not 0 <= run['zone_revision'] <= _MAX_SAFE_INT
                or not _text(run['answer']) or not isinstance(run['evidence'], list)
                or len(run['evidence']) > MAX_EVIDENCE_PER_RUN):
            raise ValueError('invalid run')
        key = run['run_id'], run['source'], run['revision']
        if key in seen:
            raise ValueError('duplicate run selector')
        seen.add(key)
        _check_utc(run['observed_at'])
        automation = run['automation']
        if (not isinstance(automation, dict) or set(automation) != AutomationIdentity.__required_keys__
                or not _matches(_ENTITY, automation['entity_id'])
                or not _matches(_PLATFORM, automation['platform'])
                or not _matches(_TOKEN, automation['unique_id'])):
            raise ValueError('invalid automation identity')
        attestation = run['attestation']
        if (not isinstance(attestation, dict) or set(attestation) != ReviewAttestation.__required_keys__
                or attestation['kind'] != 'exact_trace_review'
                or any(not _matches(_TOKEN, attestation[field]) for field in attestation if field != 'kind')):
            raise ValueError('invalid review attestation')
        refs: set[str] = set()
        for row in run['evidence']:
            if (not isinstance(row, dict) or set(row) != EvidenceRecord.__required_keys__
                    or not _matches(_TOKEN, row['ref']) or row['ref'] in refs or not _text(row['text'])):
                raise ValueError('invalid evidence row')
            _check_utc(row['observed_at'])
            refs.add(row['ref'])
        if refs and attestation['trace_ref'] not in refs:
            raise ValueError('reviewed trace citation missing')
    return cast(list[ReviewedRun], catalog['runs'])


def read_reviewed_runs(data_dir: Path | str, pin: str | None) -> ReviewedRunsResult:
    """Freshly validate the reviewed file using a trusted lowercase hex SHA-256.

    No pin (``None`` or empty string) disables the reader without opening
    anything. Missing/unreadable files are unavailable; unsafe paths, mismatched
    bytes or invalid records are invalid. No failure returns any runs.
    """
    if pin is None or pin == '':
        return {'status': 'disabled', 'runs': []}
    if not isinstance(pin, str) or not _PIN.fullmatch(pin):
        return {'status': 'invalid', 'runs': []}
    try:
        raw = _read_bytes(Path(data_dir))
        if not compare_digest(sha256(raw).hexdigest(), pin):
            raise ValueError('catalog pin mismatch')
        catalog = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object,
                             parse_constant=_reject_constant)
        return {'status': 'verified', 'runs': _validated_runs(catalog)}
    except (ValueError, TypeError, RecursionError):
        return {'status': 'invalid', 'runs': []}
    except OSError as exc:
        status = 'invalid' if exc.errno in (ELOOP, ENOTDIR) else 'unavailable'
        return {'status': status, 'runs': []}

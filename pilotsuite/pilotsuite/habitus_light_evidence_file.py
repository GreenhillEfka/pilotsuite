"""Load an owner-private, bound local report; no creation or upstream reads."""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import asyncio
import json
import os
from pathlib import Path
import re
import stat

from .habitus_light_review import LightOpportunity
from .habitus_light_review_api import ScopedLightEvidence

FILENAME = 'habitus-light-evidence-v1.json'
MAX_BYTES = 192 * 1024
LIGHT = re.compile(r'light\.[a-z0-9_]{1,128}\Z')
ZONE = re.compile(r'binary_sensor\.[a-z0-9_]{1,128}\Z')
RULE = re.compile(r'automation\.[a-z0-9_]{1,128}\Z')
REVISION = re.compile(r'[A-Za-z0-9._:-]{1,128}\Z')


@dataclass(frozen=True)
class AuthorizedLightScope:
    """Only construct from server-authorized identities and exact revisions."""
    anchor: str
    rule: str
    revision: str


def _unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('duplicate evidence key')
    return result


def _timestamp(value):
    if not isinstance(value, str) or len(value) > 40:
        raise ValueError('invalid timestamp')
    stamp = datetime.fromisoformat(value)
    if stamp.utcoffset() is None:
        raise ValueError('timezone required')
    return stamp


def _ids(values, limit=128):
    if not isinstance(values, list) or len(values) > limit or any(
        not isinstance(value, str) or not LIGHT.fullmatch(value) for value in values
    ) or len(set(values)) != len(values):
        raise ValueError('unresolved light scope')
    return frozenset(values)


def load_evidence(directory: Path, scope: AuthorizedLightScope, *, now=None):
    """Read fixed file owned by app UID. The producer owns source verification.

    POSIX secure open: no symlinks, no shared directory, no non-regular file,
    and no group/other access. Must be called after owner/session authorization.
    """
    if not isinstance(scope, AuthorizedLightScope) or not all(
        isinstance(value, str) and pattern.fullmatch(value)
        for value, pattern in ((scope.anchor, ZONE), (scope.rule, RULE), (scope.revision, REVISION))
    ):
        return None
    now = now or datetime.now(timezone.utc)
    try:
        directory_fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            d = os.fstat(directory_fd)
            if d.st_uid != os.getuid() or d.st_mode & 0o077:
                return None
            fd = os.open(FILENAME, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory_fd)
            with os.fdopen(fd, 'rb') as file:
                meta = os.fstat(file.fileno())
                if (meta.st_uid != os.getuid() or not stat.S_ISREG(meta.st_mode)
                    or meta.st_nlink != 1 or meta.st_mode & 0o177 or meta.st_size > MAX_BYTES):
                    return None
                raw = file.read(MAX_BYTES + 1)
        finally:
            os.close(directory_fd)
        if len(raw) > MAX_BYTES:
            return None
        row = json.loads(raw, object_pairs_hook=_unique)
        if (set(row) != {'schema','source','binding','recorded_at','zone_lights','rule_targets','group_members','episodes'}
            or row['schema'] != 1 or row['source'] != 'authorized_local_ha_recorder_and_trace'
            or row['binding'] != dict(anchor=scope.anchor, rule=scope.rule, revision=scope.revision)):
            return None
        recorded = _timestamp(row['recorded_at'])
        if not now-timedelta(hours=24) <= recorded <= now:
            return None
        lights = _ids(row['zone_lights'])
        groups = row['group_members']
        if not isinstance(groups, dict) or len(groups) > 32 or any(not LIGHT.fullmatch(key) for key in groups):
            return None
        groups = {key:_ids(ids) for key, ids in groups.items()}
        if sum(map(len, groups.values())) > 128:
            return None
        targets = _ids(row['rule_targets'])
        for target in targets:
            if target not in lights and target not in groups:
                return None
        if not isinstance(row['episodes'], list) or len(row['episodes']) > 256:
            return None
        episodes = []
        for ep in row['episodes']:
            if set(ep) != {'started','comparable_lights','actions','complete'} or type(ep['complete']) is not bool:
                return None
            comparable = _ids(ep['comparable_lights'])
            started = _timestamp(ep['started'])
            if comparable-lights or not recorded-timedelta(days=31) <= started <= recorded:
                return None
            actions = ep['actions']
            if not isinstance(actions, list) or len(actions) > 128:
                return None
            if any(not isinstance(action, list) or len(action) != 2 or not isinstance(action[0], str)
                   or action[0] not in comparable or action[1] not in ('manual','automation','ambiguous')
                   for action in actions):
                return None
            episodes.append(LightOpportunity(started, comparable, tuple(map(tuple,actions)), ep['complete']))
        return ScopedLightEvidence(lights, targets, groups, tuple(episodes))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError):
        return None


def local_light_evidence_reader(directory: Path):
    """Adapter for register_habitus_light_review; directory is server-owned."""
    async def read(scope):
        return await asyncio.to_thread(load_evidence, directory, scope)
    return read

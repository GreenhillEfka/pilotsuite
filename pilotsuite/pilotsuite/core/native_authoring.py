"""Private revision-bound draft basis. No write adapter or public route."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
from dataclasses import dataclass, field

MAX_BYTES = 128 * 1024
KEY = re.compile(r'[A-Za-z0-9_-]{1,128}')
DIGEST = re.compile(r'[0-9a-f]{64}')
EDITABLE = frozenset({'alias', 'description'})


class NativeDraftBlocked(ValueError):
    """Stable reason with no raw document or credentials."""


@dataclass(frozen=True)
class Definition:
    """Construct only from a server-owned, independently verified source."""
    instance: str
    domain: str
    entity_id: str
    registry_id: str
    registry_key: str
    source_key: str
    source_class: str
    complete: bool
    raw: bytes = field(repr=False)


def _mapping(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise NativeDraftBlocked('ambiguous_config')
        out[key] = value
    return out


def _constant(_value):
    raise NativeDraftBlocked('invalid_config')


def _checked(source):
    if (type(source) is not Definition or source.domain not in ('automation', 'script')
            or source.source_class != 'native_editor'
            or any(not isinstance(value, str) or not KEY.fullmatch(value) for value in (
                source.instance, source.registry_id, source.registry_key, source.source_key))
            or not isinstance(source.entity_id, str)
            or not re.fullmatch(source.domain + r'\.[a-z0-9_]{1,128}', source.entity_id)
            or source.registry_key != source.source_key):
        raise NativeDraftBlocked('unverified_source')
    if source.complete is not True or type(source.raw) is not bytes or not 1 <= len(source.raw) <= MAX_BYTES:
        raise NativeDraftBlocked('incomplete_config')
    try:
        doc = json.loads(source.raw.decode('utf-8'), object_pairs_hook=_mapping, parse_constant=_constant)
    except NativeDraftBlocked:
        raise
    except (UnicodeError, RecursionError, ValueError):
        raise NativeDraftBlocked('invalid_config') from None
    if not isinstance(doc, dict) or 'use_blueprint' in doc:
        raise NativeDraftBlocked('unverified_document')
    if source.domain == 'automation':
        actions = set(doc) & {'action', 'actions'}
        if (len(actions) != 1 or doc.get('id') != source.source_key
                or not isinstance(doc[next(iter(actions))], (list, dict))):
            raise NativeDraftBlocked('unverified_document')
    elif not isinstance(doc.get('sequence'), list):
        raise NativeDraftBlocked('unverified_document')
    return doc


def _identity(source):
    return [source.instance, source.domain, source.registry_id, source.registry_key, source.entity_id]


def _mac(secret, value):
    if type(secret) is not bytes or len(secret) < 32:
        raise NativeDraftBlocked('revision_key_unavailable')
    return hmac.new(secret, value, hashlib.sha256).hexdigest()


def basis(source, secret):
    _checked(source)
    envelope = json.dumps(_identity(source), separators=(',', ':')).encode() + b'\x00' + source.raw
    return _mac(secret, b'native-authoring-v1\x00' + envelope)


def preview(source, secret, expected, changes):
    current = basis(source, secret)
    if not isinstance(expected, str) or not DIGEST.fullmatch(expected) or not hmac.compare_digest(current, expected):
        raise NativeDraftBlocked('revision_conflict')
    if type(changes) is not dict or not changes or changes.keys() - EDITABLE:
        raise NativeDraftBlocked('unsupported_fields')
    if any(type(value) is not str or len(value) > 1024 or any(ord(char) < 32 for char in value)
           for value in changes.values()):
        raise NativeDraftBlocked('invalid_fields')
    doc = _checked(source)
    fields = sorted(key for key, value in changes.items() if doc.get(key) != value)
    operations = [{'field': key, 'operation': 'replace' if key in doc else 'add'} for key in fields]
    draft = json.dumps([[name, changes[name]] for name in fields], ensure_ascii=True,
                       separators=(',', ':')).encode()
    return {'revision': current, 'operations': operations,
            'draft': _mac(secret, b'native-draft-v1\x00' + current.encode() + b'\x00' + draft),
            'apply_supported': False}


def exact_fixture_rollback(before, applied, current, secret):
    """Eligibility only; a real adapter needs atomic CAS and exact physical bytes."""
    before_token, applied_token, current_token = [basis(source, secret) for source in (before, applied, current)]
    return (_identity(before) == _identity(applied) == _identity(current)
            and not hmac.compare_digest(before_token, applied_token)
            and hmac.compare_digest(applied_token, current_token))

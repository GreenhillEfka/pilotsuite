"""Inactive, deployment-bound Hermes model-list contract. No network implementation.

The caller must supply a trusted, TLS-verified, exact-origin transport. The
standalone App must not derive transport authority from browser input.
"""
from dataclasses import dataclass, field
from hashlib import sha256
from urllib.parse import urlsplit
import asyncio
import re

DEFAULT_HERMES_BASE = 'https://homeassistant.local:8443'


def canonical_base(value):
    if not isinstance(value, str) or len(value) > 256 or not value.isascii() or any(c.isspace() for c in value):
        raise ValueError('invalid Hermes HTTPS origin')
    parsed = urlsplit(value)
    if (parsed.scheme != 'https' or parsed.username is not None or parsed.password is not None
            or parsed.path not in ('', '/') or parsed.query or parsed.fragment or not parsed.hostname
            or not re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9.-]{0,250}[A-Za-z0-9])?', parsed.hostname)):
        raise ValueError('invalid Hermes HTTPS origin')
    port = parsed.port or 443
    if not 1 <= port <= 65535:
        raise ValueError('invalid Hermes HTTPS port')
    return 'https://' + parsed.hostname.lower() + (f':{port}' if port != 443 else '')



def valid_key(value):
    return isinstance(value, str) and 16 <= len(value) <= 512 and all(33 <= ord(c) <= 126 for c in value)


def option_password_fingerprint(value):
    """Bounded operation-local exclusion only; never retain the option value."""
    if value is None:
        return None
    if type(value) is not str or len(value) > 512:
        raise ValueError('invalid option password')
    return (len(value), sha256(value.encode('utf-8')).hexdigest()) if value else None


def valid_other_password_fingerprints(values):
    # Three known optional App password fields, in their fixed schema order.
    return (type(values) is tuple and len(values) == 3 and
            all(value is None or (type(value) is tuple and len(value) == 2 and
                type(value[0]) is int and 1 <= value[0] <= 512 and
                type(value[1]) is str and re.fullmatch(r'[a-f0-9]{64}', value[1]))
                for value in values))


def text_contains_other_password(text, values):
    """Compare exact known-secret substrings of a bounded UTF-8 text."""
    try:
        if (type(text) is not str or not 1 <= len(text) <= 4000 or
                len(text.encode('utf-8')) > 8192 or not valid_other_password_fingerprints(values)):
            return True
        # The stored length counts characters, so Unicode surrounding a
        # password does not shift its UTF-8 fingerprint boundaries.
        for value in values:
            if value is None:
                continue
            size, digest = value
            if any(sha256(text[start:start+size].encode('utf-8')).hexdigest() == digest
                   for start in range(len(text) - size + 1)):
                return True
        return False
    except UnicodeError:
        return True


def model_contains_other_password(model, values):
    """Reject any full known-secret substring in an already-bounded ASCII alias."""
    return (type(model) is not str or not 1 <= len(model) <= 96 or not model.isascii() or
            text_contains_other_password(model, values))


def catalog_options_status(options):
    """Read only the dedicated Supervisor option; never copy a secret into Settings."""
    try:
        if canonical_base(options.get('styx_hermes_catalog_url', DEFAULT_HERMES_BASE)) != DEFAULT_HERMES_BASE:
            return 'invalid_origin'
        return 'configured' if valid_key(options.get('styx_hermes_catalog_key')) else 'not_configured'
    except (ValueError, TypeError, AttributeError):
        return 'invalid_origin'


@dataclass(frozen=True)
class ModelsRequest:
    origin: str
    path: str = '/v1/models'
    method: str = 'GET'
    authorization: str = field(default='', repr=False)


async def _probe_model_ids(*, configured_origin, requested_origin, key, read_models):
    """Existing bounded catalogue grammar; keep raw provider payload private."""
    try:
        configured = canonical_base(configured_origin)
        if configured != canonical_base(requested_origin):
            return 'origin_not_approved', ()
        if not valid_key(key):
            return 'invalid_key', ()
        async with asyncio.timeout(5):
            status, payload = await read_models(ModelsRequest(configured, authorization='Bearer '+key))
        if status == 495:
            return 'tls_untrusted', ()
        if status in (401, 403):
            return 'auth_failed', ()
        if status != 200 or not isinstance(payload, dict) or payload.get('object') != 'list':
            return 'unavailable', ()
        rows = payload.get('data')
        if not isinstance(rows, list) or len(rows) > 64:
            return 'unavailable', ()
        ids = []
        for row in rows:
            model = row.get('id') if isinstance(row, dict) else None
            if (not isinstance(model, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}', model)
                    or key in model or model in ids):
                return 'unavailable', ()
            ids.append(model)
        return 'connected', tuple(ids)
    except (ValueError, TypeError, OSError, TimeoutError, AttributeError):
        return 'unavailable', ()


async def probe_models(*, configured_origin, requested_origin, key, read_models):
    """Legacy one explicit authenticated catalogue request; no model/secret echoed.

    This is pure orchestration, not a network proxy. The transport must already
    be bound to the provisioned origin, verify TLS and reject redirects, cap
    the decoded response and body, and not log the request or credential.
    """
    status, ids = await _probe_model_ids(configured_origin=configured_origin,
        requested_origin=requested_origin, key=key, read_models=read_models)
    return {'status': status, 'model_count': len(ids)} if status == 'connected' else {'status': status}


async def probe_setup_models(*, key, read_models, current, other_password_fingerprints):
    """Explicit native setup model catalogue, gated by the caller.

    Caller owns the existing live human/session/entry proof and fixed TLS
    transport. Validate that proof before GET and after any response. Only
    safe complete aliases are returned; the current App option snapshot supplies
    only bounded exclusions for its other known passwords. No default selection,
    raw metadata, credential, chat completion, retry, mutation or fallback.
    """
    try:
        # This whole catalogue budget is conservative: nested current-profile
        # verification and the existing five-second GET must all fit, or deny.
        async with asyncio.timeout(12):
            if (not valid_other_password_fingerprints(other_password_fingerprints) or
                    (await current()) is not True):
                return {'status': 'authority_unavailable'}
            status, ids = await _probe_model_ids(configured_origin=DEFAULT_HERMES_BASE,
                requested_origin=DEFAULT_HERMES_BASE, key=key, read_models=read_models)
            if (await current()) is not True:
                return {'status': 'authority_unavailable'}
            if status != 'connected':
                return {'status': status}
            if not ids:
                return {'status': 'no_models'}
            # Native setup forbids URL-shaped model identities, even though
            # the historical count-only grammar must remain unchanged.
            if any('://' in model or re.fullmatch(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',model)
                   or model_contains_other_password(model, other_password_fingerprints) for model in ids):
                return {'status': 'unavailable'}
            return {'status': 'connected', 'models': sorted(ids)}
    except Exception:
        return {'status': 'authority_unavailable'}

"""Inactive, deployment-bound Hermes model-list contract. No network implementation.

The caller must supply a trusted, TLS-verified, exact-origin transport. The
standalone App must not derive transport authority from browser input.
"""
from dataclasses import dataclass, field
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


async def probe_models(*, configured_origin, requested_origin, key, read_models):
    """One explicit, authenticated catalogue request; no model or secret echoed.

    This is pure orchestration, not a network proxy. The transport must already
    be bound to the provisioned origin, verify TLS and reject redirects, cap
    the decoded response and body, and not log the request or credential.
    """
    try:
        configured = canonical_base(configured_origin)
        if configured != canonical_base(requested_origin):
            return {'status': 'origin_not_approved'}
        if not valid_key(key):
            return {'status': 'invalid_key'}
        async with asyncio.timeout(5):
            status, payload = await read_models(ModelsRequest(configured, authorization='Bearer '+key))
        if status == 495:
            return {'status': 'tls_untrusted'}
        if status in (401, 403):
            return {'status': 'auth_failed'}
        if status != 200 or not isinstance(payload, dict) or payload.get('object') != 'list':
            return {'status': 'unavailable'}
        rows = payload.get('data')
        if not isinstance(rows, list) or len(rows) > 64:
            return {'status': 'unavailable'}
        ids = []
        for row in rows:
            model = row.get('id') if isinstance(row, dict) else None
            if (not isinstance(model, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}', model)
                    or key in model or model in ids):
                return {'status': 'unavailable'}
            ids.append(model)
        return {'status': 'connected', 'model_count': len(ids)}
    except (ValueError, TypeError, OSError, TimeoutError, AttributeError):
        return {'status': 'unavailable'}

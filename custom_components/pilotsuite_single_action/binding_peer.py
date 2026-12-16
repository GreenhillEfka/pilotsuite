"""Core client for the dedicated PilotSuite ZoneStore binding peer."""
from contextlib import asynccontextmanager
import json
from pathlib import Path
import re
import ssl

from aiohttp import ClientError, ClientSession, ClientTimeout, DummyCookieJar, TCPConnector
from homeassistant.helpers import entity_registry as er
from yarl import URL

_HOST = re.compile(r'[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?')
_REVISION = re.compile(r'[1-9][0-9]{0,18}')
_TICKET = re.compile(r'[0-9a-f]{64}')
_PORT = 8107


def valid_host(value):
    return type(value) is str and _HOST.fullmatch(value) is not None


def _client_tls(directory: Path):
    # Use only the dedicated App CA; never the host trust store. The configured
    # private hostname must match the server cert SAN at the TLS handshake.
    tls = ssl.create_default_context(cafile=str(directory / 'app-ca.pem'))
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.hostname_checks_common_name = False
    tls.load_cert_chain(directory / 'core-cert.pem', directory / 'core-key.pem')
    return tls


def _unique_object(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError('duplicate key')
    return value


class BindingPeer:
    def __init__(self, hass, host, tls):
        self._hass = hass
        self._base = URL.build(scheme='https', host=host, port=_PORT)
        self._session = ClientSession(connector=TCPConnector(ssl=tls, limit=1, force_close=True),
                                      timeout=ClientTimeout(total=2), cookie_jar=DummyCookieJar(),
                                      trust_env=False, auto_decompress=False)

    @classmethod
    async def open(cls, hass, host):
        if not valid_host(host):
            raise ValueError('invalid binding peer host')
        directory = Path(hass.config.path('pilotsuite-binding-peer'))
        tls = await hass.async_add_executor_job(_client_tls, directory)
        return cls(hass, host, tls)

    async def close(self, _event):
        await self._session.close()

    def _row(self, binding):
        registry = er.async_get(self._hass)
        target = registry.async_get(binding.registry_id)
        if (target is None or target.id != binding.registry_id or target.disabled
                or target.domain not in ('light', 'switch') or target.platform == 'group'
                or not target.unique_id or registry.async_get(target.entity_id) is not target):
            return None
        key = (target.domain, target.platform, target.unique_id)
        # Include disabled entries when checking uniqueness; do not filter the
        # registry by zone or state. Never substitute by name, area or old ID.
        if sum((row.domain, row.platform, row.unique_id) == key or row.id == target.id
               for row in registry.entities.values()) != 1:
            return None
        return {'entity_id': target.entity_id, 'platform': target.platform,
                'unique_id': target.unique_id, 'registry_id': target.id, 'in_registry': True}

    def _payload(self, binding):
        if not _REVISION.fullmatch(binding.revision) or int(binding.revision) >= 2**63:
            return None
        row = self._row(binding)
        if row is None:
            return None
        return {'zone_id': binding.zone_id, 'member_id': binding.member_id or row['entity_id'],
                'revision': int(binding.revision), 'entry': row}

    async def _rpc(self, path, payload):
        try:
            async with self._session.post(self._base / 'v1' / path, json=payload,
                                           allow_redirects=False) as response:
                if (response.status != 200 or response.content_type != 'application/json'
                        or response.headers.get('Content-Encoding', 'identity') != 'identity'):
                    return None
                raw = bytearray()
                async for chunk in response.content.iter_chunked(256):
                    raw.extend(chunk)
                    if len(raw) > 256:
                        return None
                data = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object)
                return data if type(data) is dict else None
        except (ClientError, OSError, RuntimeError, ValueError, RecursionError, TimeoutError):
            return None

    async def matches(self, binding):
        payload = self._payload(binding)
        if payload is None:
            return False
        result = await self._rpc('check', payload)
        return (result is not None and set(result) == {'bound'} and result['bound'] is True
                and self._payload(binding) == payload)

    def identity_binding(self, zone, member, revision, entity):
        # Local import avoids a cycle while the Core loader initializes Binding.
        from . import Binding

        if not re.fullmatch(r'(light|switch)\.[a-z0-9_]{1,248}', entity):
            return None
        entry = er.async_get(self._hass).async_get(entity)
        if entry is None:
            return None
        binding = Binding(zone, entry.id, revision, member)
        row = self._row(binding) if binding.valid() else None
        return binding if row is not None and row['entity_id'] == entity else None

    async def identity_request(self, operation, binding, entity):
        payload = self._payload(binding)
        if payload is None or payload['entry']['entity_id'] != entity or operation not in (
                'identity-preview', 'identity-confirm'):
            return None
        result = await self._rpc(operation, payload)
        return result if self._payload(binding) == payload else None

    @asynccontextmanager
    async def fence(self, binding):
        payload = self._payload(binding)
        result = None if payload is None else await self._rpc('acquire', payload)
        ticket = None if result is None or set(result) != {'ticket'} else result['ticket']
        if type(ticket) is not str or not _TICKET.fullmatch(ticket):
            # Missing/uncertain receipt is never retried or automatically cleared.
            raise RuntimeError('binding fence unavailable')
        try:
            yield lambda: not self._session.closed and self._payload(binding) == payload
        finally:
            result = await self._rpc('release', {'zone_id': binding.zone_id, 'ticket': ticket})
            if result is None or set(result) != {'released'} or result['released'] is not True:
                raise RuntimeError('binding fence release unconfirmed')

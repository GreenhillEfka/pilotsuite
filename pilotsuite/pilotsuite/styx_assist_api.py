"""Opt-in, read-only HA Core to Styx machine bridge, separate from Ingress auth."""

import asyncio
import json
import logging
import re
from hmac import compare_digest
from ipaddress import ip_address, ip_network
from urllib.parse import urlsplit

from aiohttp import ClientError, ClientSession, ClientTimeout, web

from .chat_api import HouseChat, NO_STORE, ProviderUnavailable
from .core.chat_archive import bounded
from .core.settings import _read_options

ROUTE = '/api/v1/styx/assist'
_ROUTE_NAME = 'styx-assist-machine'
_PEER = web.AppKey(_ROUTE_NAME, str)
_PRIVATE_V4 = tuple(map(ip_network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')))
_LIMITS = 'Kein Live-Zustand, kein Verlauf; ich habe nichts geschaltet oder geändert.'
_LOGGER = logging.getLogger(__name__)


def _private(address):
    return address.is_loopback or (address.version == 4 and any(address in net for net in _PRIVATE_V4))


def _local_model_url(endpoint):
    if not isinstance(endpoint, str):
        raise ValueError()
    url = urlsplit(endpoint)
    host = ip_address(url.hostname or '')
    if (url.scheme not in ('http', 'https') or not url.port or url.username is not None
            or not _private(host)
            or endpoint != f'{url.scheme}://{url.netloc}'):
        raise ValueError()
    return endpoint


def _machine_key(value):
    return isinstance(value, str) and bool(re.fullmatch(r'[A-Za-z0-9_-]{43,128}', value))


async def _hermes_focus(endpoint, key, model, text):
    try:
        async with ClientSession(timeout=ClientTimeout(total=16, connect=3), trust_env=False) as client:
            async with client.post(endpoint + '/v1/styx/infer', json={'text': text},
                    headers={'Authorization': 'Bearer ' + key}, allow_redirects=False) as response:
                if response.status != 200 or response.content_type != 'application/json':
                    raise ProviderUnavailable()
                try:
                    await response.content.readexactly(1025)
                except asyncio.IncompleteReadError as exc:
                    receipt = json.loads(exc.partial)
                    if (isinstance(receipt, dict) and set(receipt) == {'model', 'focus'}
                            and receipt['model'] == model and receipt['focus'] in ('struktur', 'grenzen')):
                        return receipt['focus']
    except (ClientError, TimeoutError, ValueError, RecursionError):
        raise ProviderUnavailable() from None
    raise ProviderUnavailable()


def assist_peer(request):
    """Exempt only the exact machine route and configured TCP peer, not header claims."""
    return (request.match_info.route.name == _ROUTE_NAME and request.path == ROUTE
            and request.remote == request.app.get(_PEER))


def register_styx_assist(app, settings, zones, context):
    options = _read_options(settings.options_path)
    key = options.get('styx_assist_key', '')
    if key == '':
        return
    try:
        peer_option = options.get('styx_assist_peer')
        if not isinstance(peer_option, str):
            raise ValueError()
        peer_address = ip_address(peer_option)
        peer = str(peer_address)
        zone_id = options.get('styx_assist_zone_id')
        revision = options.get('styx_assist_zone_revision')
        model = options.get('styx_assist_model')
        provider = options.get('styx_assist_provider', 'ollama_local')
        if (not _machine_key(key)
                or not _private(peer_address) or peer in settings.ingress_allowed_peers
                or not bounded(zone_id, 128) or type(revision) is not int or revision < 0
                or not isinstance(model, str) or not re.fullmatch(r'[A-Za-z0-9._:/-]{1,96}', model)
                or re.search(r'(?:[:-]|^)cloud(?:$|:)', model, re.I)):
            raise ValueError()
        if provider == 'ollama_local':
            endpoint = _local_model_url(options.get('styx_assist_ollama_url'))
            chat = HouseChat(settings, context, local_url=endpoint)

            async def infer(text):
                return await chat.assist_focus(model, text)
        elif provider == 'hermes_inference':
            endpoint = _local_model_url(options.get('styx_assist_hermes_url'))
            broker_key = options.get('styx_assist_hermes_key')
            endpoint_parts = urlsplit(endpoint)
            if (not _machine_key(broker_key) or broker_key == key
                    or (endpoint_parts.scheme != 'https' and not ip_address(endpoint_parts.hostname or '').is_loopback)):
                raise ValueError()

            async def infer(text):
                return await _hermes_focus(endpoint, broker_key, model, text)
        else:
            raise ValueError()
    except ValueError:
        _LOGGER.warning('Styx Assist bridge disabled: invalid or conflicting options')
        return
    app[_PEER] = peer
    lock = asyncio.Lock()

    async def scope():
        saved = await zones.list()
        for row in saved:
            if row['zone_id'] != zone_id or row['revision'] != revision or not row['enabled']:
                continue
            areas = tuple(area for area in row['area_ids'] if not any(other['enabled']
                          and other['zone_id'] != zone_id and area in other['area_ids'] for other in saved))
            return row['name'], areas, len(areas) != len(row['area_ids'])
        return None

    def reply(status, **fields):
        return web.json_response(fields, status=status, headers=NO_STORE)

    async def ask(request):
        header = request.headers.get('Authorization', '')
        if (not assist_peer(request) or not header.isascii()
                or not compare_digest(header, 'Bearer ' + key)):
            return reply(403, error='denied')
        if request.content_type != 'application/json' or request.query:
            return reply(400, error='request')
        if lock.locked():
            return reply(429, error='busy')
        async with lock:
            try:
                async with asyncio.timeout(2):
                    await request.content.readexactly(4097)
                return reply(400, error='request')
            except asyncio.IncompleteReadError as exc:
                raw = exc.partial
            except TimeoutError:
                return reply(400, error='request')
            try:
                payload = json.loads(raw)
            except (ValueError, RecursionError):
                return reply(400, error='request')
            if not isinstance(payload, dict) or set(payload) != {'text'} or not bounded(payload['text'], 500):
                return reply(400, error='request')
            before = await scope()
            if before is None:
                return reply(409, error='scope')
            try:
                async with asyncio.timeout(17):
                    focus = await infer(payload['text'])
            except (ProviderUnavailable, TimeoutError):
                return reply(503, error='model')
            if await scope() != before:
                return reply(409, error='scope')
            name, areas, ambiguous = before
            structure = f'Gespeicherte Habituszone {name}, Revision {revision}. '
            if areas:
                structure += 'Bereichs-IDs: ' + ', '.join(areas[:5]) + (', weitere.' if len(areas) > 5 else '.')
            else:
                structure += 'Keine eindeutigen Bereichszuordnungen im gespeicherten Stand.'
            if ambiguous:
                structure += ' Mehrdeutig zugeordnete Bereiche sind nicht enthalten.'
            answer = f'{structure} {_LIMITS}' if focus == 'struktur' else f'{_LIMITS} {structure}'
            return reply(200, speech=answer)

    app.router.add_post(ROUTE, ask, name=_ROUTE_NAME)

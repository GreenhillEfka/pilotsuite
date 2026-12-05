"""Opt-in, read-only HA Core to Styx machine bridge, separate from Ingress auth."""

import asyncio
import json
import logging
import re
from hmac import compare_digest
from ipaddress import ip_address, ip_network
from time import time
from urllib.parse import urlsplit
from uuid import uuid4

from aiohttp import ClientError, ClientSession, ClientTimeout, web

from .chat_api import HouseChat, NO_STORE, ProviderUnavailable
from .core.chat_archive import bounded
from .core.settings import _read_options

ROUTE = '/api/v1/styx/assist'
_ROUTE_NAME = 'styx-assist-machine'
LITELLM_MODEL = 'pilotsuite-styx'
LITELLM_MODELS = '/api/v1/styx/openai/v1/models'
LITELLM_INFO = '/api/v1/styx/openai/v1/model/info'
LITELLM_CHAT = '/api/v1/styx/openai/v1/chat/completions'
_MODELS_NAME, _INFO_NAME, _CHAT_NAME = 'styx-litellm-models', 'styx-litellm-model-info', 'styx-litellm-chat'
_MACHINE_ROUTES = {
    _ROUTE_NAME: ('POST', ROUTE),
    _MODELS_NAME: ('GET', LITELLM_MODELS),
    _INFO_NAME: ('GET', LITELLM_INFO),
    _CHAT_NAME: ('POST', LITELLM_CHAT),
}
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
    return (_MACHINE_ROUTES.get(request.match_info.route.name or '') == (request.method, request.rel_url.raw_path)
            and request.remote is not None and request.remote == request.app.get(_PEER))


def _authorized(request, key):
    header = request.headers.get('Authorization', '')
    return (assist_peer(request) and len(request.headers.getall('Authorization', ())) == 1
            and header.isascii() and compare_digest(header, 'Bearer ' + key))


def register_styx_assist(app, settings, zones, context):
    options = _read_options(settings.options_path)
    key = options.get('styx_assist_key', '')
    lite_key = options.get('styx_litellm_key', '')
    if not settings.canonical_build or not _machine_key(lite_key) or lite_key == key:
        lite_key = ''
    if key == '' and lite_key == '':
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
        if ((key != '' and not _machine_key(key))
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
            if broker_key == lite_key:
                lite_key = ''

            async def infer(text):
                return await _hermes_focus(endpoint, broker_key, model, text)
        else:
            raise ValueError()
    except ValueError:
        _LOGGER.warning('Styx Assist bridge disabled: invalid or conflicting options')
        return
    if not key and not lite_key:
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

    async def answer(text):
        before = await scope()
        if before is None:
            return 409, 'scope'
        try:
            async with asyncio.timeout(17):
                focus = await infer(text)
        except (ProviderUnavailable, TimeoutError):
            return 503, 'model'
        if await scope() != before:
            return 409, 'scope'
        name, areas, ambiguous = before
        structure = f'Gespeicherte Habituszone {name}, Revision {revision}. '
        if areas:
            structure += 'Bereichs-IDs: ' + ', '.join(areas[:5]) + (', weitere.' if len(areas) > 5 else '.')
        else:
            structure += 'Keine eindeutigen Bereichszuordnungen im gespeicherten Stand.'
        if ambiguous:
            structure += ' Mehrdeutig zugeordnete Bereiche sind nicht enthalten.'
        return 200, f'{structure} {_LIMITS}' if focus == 'struktur' else f'{_LIMITS} {structure}'

    async def ask(request):
        if not _authorized(request, key):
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
            status, value = await answer(payload['text'])
            return reply(status, speech=value) if status == 200 else reply(status, error=value)

    if key:
        app.router.add_post(ROUTE, ask, name=_ROUTE_NAME)
    if lite_key:
        _register_litellm(app, lite_key, lock, answer, reply)


def _register_litellm(app, key, lock, answer, reply):
    """Minimal non-streaming OpenAI dialect used by HA Core's LiteLLM client."""
    def error(status, code):
        return reply(status, error={'message': code, 'type': 'styx_request_error', 'code': code})

    async def handle(request):
        if not _authorized(request, key):
            return error(403, 'denied')
        if request.query_string:
            return error(400, 'request')
        route = request.match_info.route.name
        if route == _MODELS_NAME:
            return reply(200, object='list', data=[dict(id=LITELLM_MODEL, object='model', created=0,
                                                        owned_by='pilotsuite')])
        if route == _INFO_NAME:
            return reply(200, data=[dict(model_name=LITELLM_MODEL, model_info={'mode': 'chat'})])
        if request.content_type != 'application/json':
            return error(400, 'request')
        if lock.locked():
            return error(429, 'busy')
        async with lock:
            try:
                async with asyncio.timeout(2):
                    await request.content.readexactly(32769)
                return error(400, 'request')
            except asyncio.IncompleteReadError as exc:
                try:
                    payload = json.loads(exc.partial)
                except (ValueError, RecursionError):
                    return error(400, 'request')
            except TimeoutError:
                return error(400, 'request')
            if (not isinstance(payload, dict) or set(payload) - {'model', 'messages', 'user', 'stream'}
                    or payload.get('model') != LITELLM_MODEL or payload.get('stream', False) is not False):
                return error(400, 'request')
            messages = payload.get('messages')
            if (not isinstance(messages, list) or not 1 <= len(messages) <= 64
                    or any(not isinstance(item, dict) or set(item) != {'role', 'content'}
                           or item['role'] not in ('system', 'assistant', 'user')
                           or not isinstance(item['content'], str) for item in messages)
                    or messages[-1]['role'] != 'user' or not bounded(messages[-1]['content'], 500)):
                return error(400, 'request')
            status, value = await answer(messages[-1]['content'])
            if status != 200:
                return error(status, value)
            return reply(200, id='chatcmpl-' + uuid4().hex, object='chat.completion', created=int(time()),
                         model=LITELLM_MODEL, choices=[dict(index=0, finish_reason='stop',
                             message={'role': 'assistant', 'content': value})])

    app.router.add_get(LITELLM_MODELS, handle, name=_MODELS_NAME, allow_head=False)
    app.router.add_get(LITELLM_INFO, handle, name=_INFO_NAME, allow_head=False)
    app.router.add_post(LITELLM_CHAT, handle, name=_CHAT_NAME)

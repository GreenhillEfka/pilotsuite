"""Opt-in, read-only HA Core to Styx machine bridge, separate from Ingress auth."""

import asyncio
import json
import logging
import re
from hmac import compare_digest
from ipaddress import ip_address, ip_network
from pathlib import Path
from time import time
from urllib.parse import urlsplit
from uuid import uuid4

from aiohttp import ClientError, ClientSession, ClientTimeout, web

from .bundled_ollama import bundled_running
from .chat_api import HouseChat, NO_STORE, PRODUCT_PROMPT, ProviderUnavailable
from .core.chat_archive import bounded
from .core.settings import _read_options
from .core.styx_settings import ProviderError, unique_fields

ROUTE = '/api/v1/styx/assist'
_ROUTE_NAME = 'styx-assist-machine'
LITELLM_MODEL = 'pilotsuite-styx'
LITELLM_MODELS = '/api/v1/styx/openai/v1/models'
LITELLM_INFO = '/api/v1/styx/openai/v1/model/info'
LITELLM_CHAT = '/api/v1/styx/openai/v1/chat/completions'
ASSIST_CONNECTIONS_FILE = Path('/run/secrets/pilotsuite-styx-assist-connections.json')
_MODELS_NAME, _INFO_NAME, _CHAT_NAME = 'styx-litellm-models', 'styx-litellm-model-info', 'styx-litellm-chat'
_MACHINE_ROUTES = {
    _ROUTE_NAME: ('POST', ROUTE),
    _MODELS_NAME: ('GET', LITELLM_MODELS),
    _INFO_NAME: ('GET', LITELLM_INFO),
    _CHAT_NAME: ('POST', LITELLM_CHAT),
}
_PEER = web.AppKey(_ROUTE_NAME, str)
_LITE_PEER = web.AppKey('styx-litellm-peer', str)
_LITE_SHARED = web.AppKey('styx-litellm-shared', bool)
_PRIVATE_V4 = tuple(map(ip_network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')))
_LIMITS = 'Kein Live-Zustand, kein Verlauf; ich habe nichts geschaltet oder geändert.'
_DIALOG_NOTICE = ('Diese Antwort berücksichtigt nur deine aktuelle Frage. '
                  'Wenn du dich auf etwas aus dem bisherigen Gespräch beziehst, nenne es bitte noch einmal.')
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


def assist_setup_summary(options):
    """Only report option presence; no credential, endpoint, or connection probe."""
    profile = options.get('styx_assist_provider', 'ollama_local')
    profile = profile if profile in ('ollama_local', 'hermes_inference') else 'unsupported'
    hermes_endpoint = False
    try:
        parts = urlsplit(_local_model_url(options.get('styx_assist_hermes_url')))
        hermes_endpoint = parts.scheme == 'https' or ip_address(parts.hostname or '').is_loopback
    except ValueError:
        pass
    broker = options.get('styx_assist_hermes_key')
    bridge_key = options.get('styx_assist_key')
    return {'profile': profile, 'hermes_endpoint_valid': hermes_endpoint,
            'hermes_key_present': _machine_key(broker),
            'hermes_key_distinct': _machine_key(broker) and broker not in (bridge_key, options.get('styx_litellm_key')),
            'assist_bridge_key_present': _machine_key(bridge_key),
            'local_ollama_preset': 'http://127.0.0.1:11434'}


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
    route = request.match_info.route.name
    if _MACHINE_ROUTES.get(route or '') != (request.method, request.rel_url.raw_path):
        return False
    if route == _ROUTE_NAME:
        peer = request.app.get(_PEER)
    else:
        peer = request.app.get(_LITE_PEER)
        if request.app.get(_LITE_SHARED) and any(
                name.lower().startswith(('x-forwarded-', 'x-ingress-')) or name.lower() == 'forwarded'
                for name in request.headers):
            return False
    return peer is not None and request.remote == peer


def _authorized(request, key):
    header = request.headers.get('Authorization', '')
    return (assist_peer(request) and len(request.headers.getall('Authorization', ())) == 1
            and header.isascii() and compare_digest(header, 'Bearer ' + key))


def _configured_peer(value, ingress_peers):
    if not isinstance(value, str):
        return None
    try:
        address = ip_address(value)
    except ValueError:
        return None
    peer = str(address)
    return peer if _private(address) and peer not in ingress_peers else None


def _text_answer(chat, app):
    async def answer(text):
        try:
            preferences = chat.read()
            status = chat.assist_selection_status(preferences)
            if status not in ('configured_selection', 'offline_selection'):
                raise ProviderError('assist_legacy_conflict' if status == 'legacy_conflict'
                                    else 'assist_selection_required')
            # Keep the existing secret redaction and binding rechecks for local text
            # too. Only the OpenAI-primary route requires an outbound Assist grant.
            cloud_primary = status == 'configured_selection'
            connections = chat.assist_connections()
            if cloud_primary and 'openai' not in connections.records:
                raise ProviderError('provider_not_configured')
            result = await chat.route_text(preferences, text, connections, bundled_running(app),
                                           PRODUCT_PROMPT, read_connections=chat.assist_connections,
                                           consent=cloud_primary, pre_dispatch_only=True)
            value = result['answer']
            if result['fallback_reason']:
                value = 'Ollama-Fallback (lokal, OpenAI nicht erreichbar): ' + value
            return 200, value
        except ProviderError as exc:
            return exc.status, exc.code

    return answer


def register_styx_assist(app, settings, zones, context, *, styx_settings=None):
    options = _read_options(settings.options_path)
    key = options.get('styx_assist_key', '')
    lite_key = options.get('styx_litellm_key', '')
    broker_key = options.get('styx_assist_hermes_key')
    if styx_settings is not None:
        machine_keys = tuple(k for k in (key, lite_key, broker_key) if _machine_key(k))
        styx_settings.configure_assist_boundary(machine_keys, ASSIST_CONNECTIONS_FILE)
    if not settings.canonical_build or not _machine_key(lite_key) or lite_key == key:
        lite_key = ''
    if key == '' and lite_key == '':
        return
    peer = _configured_peer(options.get('styx_assist_peer'), settings.ingress_allowed_peers)
    shared = 'styx_litellm_shared_peer' in options
    lite_peer = (_configured_peer(options.get('styx_litellm_shared_peer'), settings.ingress_allowed_peers)
                 if shared else peer)
    # A transport declared shared cannot also identify the legacy Core bridge.
    if shared and peer == lite_peer:
        peer = None
    lock = asyncio.Lock()
    lite_mode = options.get('styx_litellm_mode', 'zone_focus')

    def reply(status, **fields):
        return web.json_response(fields, status=status, headers=NO_STORE)

    if lite_mode == 'text' and lite_key and lite_peer and styx_settings is not None:
        if lite_key != broker_key:
            styx_settings.configure_assist_text(options)
            app[_LITE_PEER] = lite_peer
            app[_LITE_SHARED] = shared
            _register_litellm(app, lite_key, lock, _text_answer(styx_settings, app),
                              reply, no_retry=True)
    if lite_mode != 'zone_focus':
        lite_key = ''  # Never fall through to zoned or local-only inference.
    if not ((key and peer) or (lite_key and lite_peer)):
        return
    try:
        zone_id = options.get('styx_assist_zone_id')
        revision = options.get('styx_assist_zone_revision')
        model = options.get('styx_assist_model')
        provider = options.get('styx_assist_provider', 'ollama_local')
        if ((key != '' and not _machine_key(key))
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
    if not ((key and peer) or (lite_key and lite_peer)):
        return

    async def scope():
        saved = await zones.list()
        for row in saved:
            if row['zone_id'] != zone_id or row['revision'] != revision or not row['enabled']:
                continue
            areas = tuple(area for area in row['area_ids'] if not any(other['enabled']
                          and other['zone_id'] != zone_id and area in other['area_ids'] for other in saved))
            return row['name'], areas, len(areas) != len(row['area_ids'])
        return None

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

    if key and peer:
        app[_PEER] = peer
        app.router.add_post(ROUTE, ask, name=_ROUTE_NAME)
    if lite_key and lite_peer:
        app[_LITE_PEER] = lite_peer
        app[_LITE_SHARED] = shared
        _register_litellm(app, lite_key, lock, answer, reply)


def _register_litellm(app, key, lock, answer, reply, *, no_retry=False):
    """Minimal non-streaming OpenAI dialect used by HA Core's LiteLLM client."""
    def error(status, code):
        response = reply(status, error={'message': code, 'type': 'styx_request_error', 'code': code})
        if no_retry or status == 429:
            response.headers['x-should-retry'] = 'false'
        return response

    async def answer_while_connected(request, text):
        # aiohttp handler cancellation stays off globally. Body EOF is not peer EOF.
        transport = request.transport
        if transport is None or transport.is_closing():
            raise asyncio.CancelledError
        work = asyncio.create_task(answer(text))
        try:
            while not transport.is_closing():
                if work.done():
                    return work.result()
                await asyncio.wait((work,), timeout=0.05)
            raise asyncio.CancelledError
        except BaseException:
            # Unwind the outbound request and join before releasing the route lock.
            work.cancel()
            await asyncio.gather(work, return_exceptions=True)
            raise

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
            # Core's OpenAI SDK would otherwise retry this local rejection.
            return error(429, 'busy')
        async with lock:
            try:
                async with asyncio.timeout(2):
                    await request.content.readexactly(32769)
                return error(400, 'request')
            except asyncio.IncompleteReadError as exc:
                try:
                    payload = json.loads(exc.partial, object_pairs_hook=unique_fields)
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
            status, value = await answer_while_connected(request, messages[-1]['content'])
            if status != 200:
                return error(status, value)
            prior_user = False
            for message in messages[:-1]:
                if message['role'] == 'user':
                    prior_user = bool(message['content'].strip())
                elif message['role'] == 'assistant' and prior_user and message['content'].strip():
                    value += f'\n\n{_DIALOG_NOTICE}'
                    break
            return reply(200, id='chatcmpl-' + uuid4().hex, object='chat.completion', created=int(time()),
                         model=LITELLM_MODEL, choices=[dict(index=0, finish_reason='stop',
                             message={'role': 'assistant', 'content': value})])

    app.router.add_get(LITELLM_MODELS, handle, name=_MODELS_NAME, allow_head=False)
    app.router.add_get(LITELLM_INFO, handle, name=_INFO_NAME, allow_head=False)
    app.router.add_post(LITELLM_CHAT, handle, name=_CHAT_NAME)

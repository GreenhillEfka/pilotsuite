"""Private in-memory verifier for one reviewed HA trace and its historical origin.

The only live transport here is a local loopback fixture. It does not expose an
HTTP tool, listen on the network, or accept a caller-selected WebSocket command.
"""
import asyncio
from dataclasses import dataclass
import re

from aiohttp import ClientSession, ClientTimeout, WSMsgType

from .brain_mcp import ReviewedRun, _instant, _scope_key, rule_revision
from .brain_replay import timestamp


@dataclass(frozen=True)
class TraceOrigin:
    signal_platform: str
    signal_unique_id: str
    event_context: str
    event_time: str


def _get(mapping, *keys):
    for key in keys:
        if not isinstance(mapping, dict):
            return None
        mapping = mapping.get(key)
    return mapping


def _identity(link, origin, registry):
    if not isinstance(registry, dict) or 'disabled_by' not in registry:
        return 'unavailable'
    expected = (link.scope['signal'], origin.signal_platform, origin.signal_unique_id, link.scope['area_id'], None)
    keys = ('entity_id', 'platform', 'unique_id', 'area_id', 'disabled_by')
    return 'attested' if tuple(registry.get(key) for key in keys) == expected else 'identity_mismatch'


def attest_source(link: ReviewedRun, origin: TraceOrigin, registry, raw):
    """Validate the exact historical source, returning only an enumerated verdict."""
    ident = _identity(link, origin, registry)
    if ident != 'attested':
        return ident
    if not isinstance(raw, dict):
        return 'unavailable'
    config = raw.get('config')
    if (not isinstance(config, dict) or config.get('id') != link.config_id
            or raw.get('run_id') != link.run_id or raw.get('state') != 'stopped'
            or raw.get('error') is not None or _get(raw, 'context', 'parent_id') != origin.event_context):
        return 'incomplete_trace'
    try:
        if rule_revision(config) != link.scope['rule_revision']:
            return 'stale_rule'
        scope_time = timestamp(link.scope['timestamp'])
        source_time = _instant(origin.event_time)
        if source_time.replace(microsecond=0) != scope_time:
            return 'incomplete_trace'
        steps = raw.get('trace')
        if not isinstance(steps, dict) or len(steps) > 128:
            return 'incomplete_trace'
        branch = steps.get(link.action_path)
        if (not isinstance(branch, list) or len(branch) != 1 or not isinstance(branch[0], dict)
                or branch[0].get('error') is not None or _instant(branch[0].get('timestamp')) < source_time):
            return 'incomplete_trace'
        trigger_keys = [key for key in steps if isinstance(key, str) and re.fullmatch(r'trigger/[0-9]+', key)]
        if len(trigger_keys) != 1:
            return 'incomplete_trace'
        trigger = steps[trigger_keys[0]]
        if not isinstance(trigger, list) or len(trigger) != 1:
            return 'incomplete_trace'
        event = _get(trigger[0], 'changed_variables', 'trigger') or _get(trigger[0], 'variables', 'trigger')
        if (_get(event, 'platform') != 'state' or _get(event, 'entity_id') != link.scope['signal']
                or _get(event, 'to_state', 'entity_id') != link.scope['signal']
                or _get(event, 'to_state', 'state') != 'on'
                or _get(event, 'to_state', 'context', 'id') != origin.event_context
                or _instant(_get(event, 'to_state', 'last_changed')) != source_time):
            return 'incomplete_trace'
    except (ValueError, TypeError, OverflowError, RecursionError):
        return 'incomplete_trace'
    return 'attested'


async def _message(socket):
    message = await socket.receive()
    if message.type != WSMsgType.TEXT:
        return None
    body = message.json()
    return body if isinstance(body, dict) else None


async def _result(socket, request_id):
    reply = await _message(socket)
    if not reply or reply.get('type') != 'result' or type(reply.get('id')) is not int or reply['id'] != request_id:
        return 'unavailable', None
    if reply.get('success') is True:
        return 'attested', reply.get('result')
    code = _get(reply, 'error', 'code')
    if code in ('unauthorized', 'forbidden'):
        return 'source_denied', None
    if request_id == 2 and code == 'not_found':
        return 'trace_missing', None
    return 'unavailable', None


WS_URL = 'http://127.0.0.1:8123/api/websocket'


async def _loopback_only(request, handler):
    if request.method != 'GET' or str(request.url) != WS_URL:
        raise ValueError('Unexpected trace snapshot endpoint')
    return await handler(request)


def _origin_key(link):
    return (_scope_key(dict(link.scope)), link.automation, link.config_id, link.run_id, link.action_path)


class LoopbackTraceSource:
    """Execute only fixed registry/get and trace/get reads in a private fixture.

    The source target and event identity must come from a private reviewed
    binding, not a browser payload. Never use a household admin token here.
    """

    def __init__(self, token: str, origins):
        self._token = token
        self._origins = {}
        for link, origin in origins:
            key = _origin_key(link)
            if key in self._origins:
                raise ValueError('Duplicate reviewed origin')
            self._origins[key] = origin

    async def attest(self, link: ReviewedRun):
        try:
            origin = self._origins.get(_origin_key(link))
            if origin is None:
                return 'denied'
            async with asyncio.timeout(6), ClientSession(trust_env=False, timeout=ClientTimeout(total=5),
                                                        middlewares=(_loopback_only,)) as session:
                async with session.ws_connect(WS_URL, max_msg_size=512 * 1024) as socket:
                    if _get(await _message(socket), 'type') != 'auth_required':
                        return 'unavailable'
                    await socket.send_json({'type':'auth', 'access_token':self._token})
                    auth = _get(await _message(socket), 'type')
                    if auth != 'auth_ok':
                        return 'source_denied' if auth == 'auth_invalid' else 'unavailable'
                    signal = link.scope['signal']
                    await socket.send_json({'id':1, 'type':'config/entity_registry/get', 'entity_id':signal})
                    status, registry = await _result(socket, 1)
                    if status != 'attested':
                        return status
                    identity = _identity(link, origin, registry)
                    if identity != 'attested':
                        return identity
                    await socket.send_json({'id':2, 'type':'trace/get', 'domain':'automation',
                                            'item_id':link.config_id, 'run_id':link.run_id})
                    status, raw = await _result(socket, 2)
                    if status != 'attested':
                        return status
                    verdict = attest_source(link, origin, registry, raw)
                    del raw, registry
                    if verdict != 'attested':
                        return verdict
                    await socket.send_json({'id':3, 'type':'config/entity_registry/get', 'entity_id':signal})
                    status, registry = await _result(socket, 3)
                    return _identity(link, origin, registry) if status == 'attested' else status
        except Exception:
            # Never echo native HA errors, auth material, snapshots or event data.
            return 'unavailable'


class SupervisorTraceSource:
    """Optional Brain reader for private, server-owned exact run bindings.

    Default construction elsewhere does not install this source. Stock HA needs
    admin permission for trace/get, so denied transport stays unavailable;
    no alternate credential or generic passthrough is attempted.
    """

    def __init__(self, client, bindings):
        from .brain_mcp import ScopedRuleTrace

        if not isinstance(bindings, (tuple, list)) or len(bindings) > 64:
            raise ValueError('Invalid native trace review bindings')
        self._client = client
        links = ScopedRuleTrace(None, [link for link, _ in bindings])
        if links._ambiguous:
            raise ValueError('Ambiguous native trace review binding')
        self._bindings = {}
        for link, origin in bindings:
            if not isinstance(origin, TraceOrigin):
                raise ValueError('Expected privately verified native source origin')
            key = _scope_key(dict(link.scope))
            owned = links._links[key]
            self._bindings[key] = (owned, origin)

    async def read(self, scope, output=None):
        from datetime import timedelta
        try:
            binding = self._bindings.get(_scope_key(scope))
        except (ValueError, KeyError, TypeError, RecursionError):
            return 'denied', None
        if binding is None:
            return 'denied', None
        link, origin = binding
        try:
            verdict, action = await (self._client._reviewed_trace_snapshot(link, origin, output)
                                     if output else self._client._reviewed_trace_snapshot(link, origin))
            if verdict != 'attested':
                return verdict, None
            if output:
                action, device = action
            start = timestamp(link.scope['timestamp'])
            if not start <= action <= start + timedelta(minutes=5):
                return 'incomplete_trace', None
            row = {'kind':'trace', 'timestamp':action.isoformat(timespec='seconds').replace('+00:00','Z'),
                   'source':'ha-native:trace', 'text':link.caption}
            return 'available', (row, device) if output else row
        except Exception:
            return 'unavailable', None

"""One read-only, scoped resolver for the canonical Inspector and Styx."""

import asyncio
import json
import re
from time import time

from aiohttp import web

from .core.organization import validate_saved

_NO_STORE = {'Cache-Control': 'no-store'}
_ZONE = re.compile(r'hz_[0-9a-f]{32}')
_TOKEN = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,127}')
_AUTOMATION = re.compile(r'automation\.[a-z0-9_]{1,128}')
_MAX_SAFE = (1 << 53) - 1


def _string(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _revision(value):
    return type(value) is int and 0 <= value <= _MAX_SAFE


def _unique_json_object(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError('duplicate JSON key')
        obj[key] = value
    return obj


def _load_request_json(raw):
    return json.loads(raw, object_pairs_hook=_unique_json_object)


def _view(run):
    return {key: run[key] for key in ('run_id', 'source', 'revision', 'observed_at')} | {
        'automation_id': run['automation']['entity_id'],
    }


_MESSAGES = {
    'source_disabled': 'Keine freigegebene Laufquelle verbunden.',
    'source_unavailable': 'Die freigegebene Laufquelle ist nicht verfügbar.',
    'source_invalid': 'Die Laufquelle konnte nicht verifiziert werden.',
    'run_not_found': 'Dieser Lauf ist für die gewählte Zone nicht belegt.',
    'selection_stale': 'Die Laufwahl ist nicht mehr gültig. Bitte neu laden.',
    'evidence_unavailable': 'Für diesen Lauf ist kein zitierbarer Beleg verfügbar.',
}


def _gap(reason, status, run=None):
    return web.json_response({'answer': _MESSAGES[reason], 'evidence_view': {
        'status': 'gap', 'reason': reason, 'run': _view(run) if run is not None else None,
        'provenance': None, 'evidence': [],
    }}, status=status, headers=_NO_STORE)


def _list(status, runs=(), *, code=200, reason=None):
    return web.json_response({'source_status': status, 'runs': [_view(run) for run in runs],
                              'message': _MESSAGES.get(reason or f'source_{status}')},
                             status=code, headers=_NO_STORE)


def _exact_identity(expected, candidate):
    return all(candidate.get(key) == expected[key] for key in ('entity_id', 'platform', 'unique_id'))


def _registry_matches(ident, registry):
    stable = [row for row in registry if row.get('in_registry') and row['entity_id'].startswith('automation.')
              and row.get('platform') == ident['platform'] and row.get('unique_id') == ident['unique_id']]
    return len(stable) == 1 and not stable[0].get('disabled') and _exact_identity(ident, stable[0])


def _admitted(run, revision, assignments, registries):
    ident = run['automation']
    before, after = registries
    return (run['zone_revision'] == revision
            and sum(_exact_identity(ident, row) for row in assignments) == 1
            and _registry_matches(ident, before) and _registry_matches(ident, after))


def register_product_runs(app, service, *, read_catalog, pin, read_authority=None):
    """Require live connection identity and current registry from one trusted authority per read.

    Stock HA does not supply this authority through the current app protocol.
    No settings, catalog fields, or cached projection can substitute for it.
    """
    async def ready_registry(instance):
        if read_authority is None or not service._presence_inputs_fresh(time()):
            return None
        try:
            async with asyncio.timeout(3):
                result = await read_authority()
        except (TimeoutError, OSError):
            return None
        if (result is None or result[0] != instance or not service._presence_inputs_fresh(time())):
            return None
        return result[1]

    async def scoped(zone, revision):
        async with service._projection_lock:
            if not any(row['zone_id'] == zone for row in await service.zones.list()):
                return 'selection_stale', [], (), ()
            if (await service.selections.get(zone))['revision'] != revision:
                return 'selection_stale', [], (), ()
            if not pin:
                return 'disabled', [], (), ()
            instance = getattr(service.settings, 'product_run_instance_id', None)
            if not _string(_TOKEN, instance):
                return 'invalid', [], (), ()
            config = await service.context.get(zone)
            try:
                assignments = validate_saved(config['organization'])['assignments'].get('presence_automations', ())
            except (TypeError, ValueError, KeyError):
                assignments = ()
            before = await ready_registry(instance)
            if before is None:
                return 'unavailable', [], (), ()
            try:
                async with asyncio.timeout(3):
                    result = await asyncio.to_thread(read_catalog, service.settings.data_dir, pin)
            except (TimeoutError, OSError):
                return 'unavailable', [], (), ()
            after = await ready_registry(instance)
            if after is None:
                return 'unavailable', [], (), ()
            rows = [row for row in result['runs'] if row['zone_id'] == zone
                    and row['attestation']['instance_id'] == instance]
            return result['status'], rows, assignments, (before, after)

    async def index(request):
        zone = request.match_info['zone_id']
        raw = request.query.get('zone_revision', '')
        if (list(request.query) != ['zone_revision'] or not _string(re.compile(r'0|[1-9][0-9]{0,15}'), raw)
                or not _revision(int(raw)) or not _string(_ZONE, zone)):
            raise web.HTTPBadRequest(headers=_NO_STORE)
        revision = int(raw)
        status, rows, assignments, registries = await scoped(zone, revision)
        if status == 'selection_stale':
            return _list('invalid', code=409, reason=status)
        eligible = (run for run in rows if _admitted(run, revision, assignments, registries))
        return _list(status, eligible, code=200 if status in ('verified', 'disabled') else 503)

    async def resolve(request):
        zone = request.match_info['zone_id']
        if (request.headers.getall('X-PilotSuite-Read', []) != ['1']
                or request.headers.getall('Sec-Fetch-Site', []) not in ([], ['same-origin'])):
            raise web.HTTPForbidden(headers=_NO_STORE)
        if request.content_type != 'application/json':
            raise web.HTTPUnsupportedMediaType(headers=_NO_STORE)
        try:
            body = await request.json(loads=_load_request_json)
            if (request.query or not _string(_ZONE, zone) or type(body) is not dict
                    or set(body) != {'zone_revision', 'automation_id', 'selection'}
                    or not _revision(body['zone_revision']) or not _string(_AUTOMATION, body['automation_id'])):
                raise ValueError()
            wanted = body['selection']
            if (type(wanted) is not dict or set(wanted) != {'run_id', 'source', 'revision'}
                    or not all(_string(_TOKEN, value) for value in wanted.values())):
                raise ValueError()
        except (ValueError, RecursionError):
            raise web.HTTPBadRequest(headers=_NO_STORE)
        revision = body['zone_revision']
        status, rows, assignments, registries = await scoped(zone, revision)
        if status == 'selection_stale':
            return _gap(status, 409)
        if status != 'verified':
            return _gap('source_' + status, 503)
        exact = [run for run in rows if all(run[k] == v for k, v in wanted.items())]
        if len(exact) != 1:
            obsolete = any(run['run_id'] == wanted['run_id'] and run['source'] == wanted['source'] for run in rows)
            return _gap('selection_stale' if obsolete else 'run_not_found', 409 if obsolete else 404)
        run = exact[0]
        if body['automation_id'] != run['automation']['entity_id'] or not _admitted(run, revision, assignments, registries):
            return _gap('selection_stale', 409)
        if not run['evidence']:
            return _gap('evidence_unavailable', 200, run)
        return web.json_response({'answer': run['answer'], 'evidence_view': {
            'status': 'verified', 'reason': None, 'run': _view(run), 'evidence': run['evidence'],
            'provenance': {'source': run['source'], 'revision': run['revision'], 'sha256': pin},
        }}, headers=_NO_STORE)

    app.router.add_get('/api/v1/zones/{zone_id}/product-runs', index, allow_head=False)
    app.router.add_post('/api/v1/zones/{zone_id}/product-runs/resolve', resolve)

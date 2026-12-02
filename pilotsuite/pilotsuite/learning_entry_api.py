"""Scoped activity learning entry, installed under the app's normal Ingress guard."""
import json
from pathlib import Path
import re

from aiohttp import web


_PATH = '/api/v1/zones/{zone_id}/learning-entry'
_CACHE = {'Cache-Control': 'no-store'}
_INGRESS_ACTION = 'activity-learning-consent-v1'
_STOP_ACTION = 'activity-learning-stop-v1'
TEST_STOP_SCOPES = web.AppKey('synthetic_learning_stop_scopes', frozenset)
_LIVE_SOURCE = 'home_assistant_entity_registry:habitus_zone'
_REVISION = re.compile(r'(?:0|[1-9][0-9]{0,18})\Z')
_ASSET = Path(__file__).with_name('web') / 'learning-entry.js'


def _problem(status, error):
    return web.json_response({'error': error}, status=status, headers=_CACHE)


def _unique_object(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError('duplicate JSON field')
    return value


def _bound(data, zone_id, anchor_id, revision):
    if data.get('source') != _LIVE_SOURCE or data.get('source_status') != 'current':
        return False
    matches = [row for row in data['items'] if row.get('zone_id') == zone_id or row.get('anchor_id') == anchor_id]
    return (len(matches) == 1 and matches[0].get('status') == 'bound'
            and matches[0].get('reason') == 'saved_label_and_anchor_confirmed'
            and matches[0].get('zone_id') == zone_id and matches[0].get('anchor_id') == anchor_id
            and str(matches[0].get('revision')) == revision)


def _can_consent(inventory, config, anchor_id):
    return (inventory['enabled'] and not config['learning'] and not config['context_learning']
            and config['roles'].get('presence') == [anchor_id]
            and any(row['entity_id'] == anchor_id and row['decision'] == 'relevant'
                    and row['suggested_role'] in {'occupancy', 'presence'} for row in inventory['items']))


def _revisions(zones):
    return {zone['zone_id']: zone['revision'] for zone in zones}


async def _status(service, inventory, config, anchor_id, allow_consent, allow_stop):
    zone_id = inventory['zone_id']
    if not config['learning']:
        state = 'off'
    elif not inventory['enabled']:
        state = 'paused'
    elif not (await service.status())['ready']:
        state = 'disconnected'
    elif zone_id not in service._learning_sources:
        state = 'no_source'
    else:
        state = 'collecting'
    return {'zone_id': zone_id, 'anchor_id': anchor_id, 'revision': str(inventory['revision']),
            'collection_state': state, 'learning': config['learning'],
            'context_learning': config['context_learning'],
            'can_consent': allow_consent and _can_consent(inventory, config, anchor_id),
            'can_stop': allow_stop and bool(config['learning'] or config['context_learning'])}


def _test_stop_allowed(request, service, zone_id, anchor_id):
    # No setting, environment flag or header can grant stop. Only an embedding
    # test can install these exact synthetic zone/anchor pairs before startup.
    return (not service.settings.supervisor_token and not service.settings.ha_lab_inventory_sha256
            and request.remote in {'127.0.0.1', '::1'}
            and (zone_id, anchor_id) in request.app.get(TEST_STOP_SCOPES, ()))


def register_learning_entry(app, *, service_key, read_inventory, allow_consent=False, read_stop_inventory=None):
    """Use the stock fresh Habitus inventory handler on this same guarded app.

    It acquires the projection lock internally. Resolve it first, then verify the
    local selection revision under the writer lock before reading or committing.
    """
    async def entry(request):
        if set(request.query) != {'anchor_id', 'revision'} or len(request.query) != 2:
            return _problem(400, 'invalid_scope')
        zone_id = request.match_info['zone_id']
        anchor_id, revision = request.query['anchor_id'], request.query['revision']
        if not anchor_id.startswith('binary_sensor.') or len(anchor_id) > 255 or not _REVISION.fullmatch(revision):
            return _problem(400, 'invalid_scope')
        service = request.app[service_key]
        grant = request.method == 'POST'
        stop = request.method == 'PATCH'
        allow_stop = read_stop_inventory is not None and _test_stop_allowed(request, service, zone_id, anchor_id)
        if grant:
            if not allow_consent:
                return _problem(403, 'consent_unavailable')
            # Ingress supplies authentication. A non-simple request prevents
            # cross-origin form submissions; the app must not enable CORS here.
            if (request.content_type != 'application/json' or
                    request.headers.get('X-PilotSuite-Intent') != _INGRESS_ACTION or
                    request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')):
                return _problem(403, 'explicit_consent_required')
        if stop:
            if not allow_stop:
                return _problem(403, 'stop_unavailable')
            if (request.content_type != 'application/json' or
                    request.headers.getall('X-PilotSuite-Intent', []) != [_STOP_ACTION] or
                    request.headers.getall('Origin', []) != [str(request.url.origin())] or
                    request.headers.getall('Sec-Fetch-Site', []) not in ([], ['same-origin'])):
                return _problem(403, 'explicit_stop_required')
        if grant or stop:
            error = 'invalid_consent' if grant else 'invalid_stop'
            try:
                payload = await request.json(loads=lambda text: json.loads(text, object_pairs_hook=_unique_object))
            except ValueError:
                return _problem(400, error)
            if not isinstance(payload, dict) or set(payload) != {'activity_learning', 'context_learning'} or (
                    payload['activity_learning'] is not grant or payload['context_learning'] is not False):
                return _problem(400, error)

        async def verify_binding(reader):
            projected = await reader(request)
            if projected.status != 200 or projected.body is None:
                return _problem(503, 'inventory_unavailable')
            if not _bound(json.loads(projected.body), zone_id, anchor_id, revision):
                return _problem(409, 'binding_changed')
            return None

        def receipt(learning):
            return web.json_response({'zone_id': zone_id, 'anchor_id': anchor_id,
                                      'revision': str(int(revision) + 1), 'learning': learning,
                                      'context_learning': False}, headers=_CACHE)

        if stop:
            async with service._projection_lock:
                # The W13 read takes a snapshot before its projection lock.
                # Do not let a queued stop inherit that pre-lock observation.
                if str(_revisions(await service.zones.list()).get(zone_id)) != revision:
                    return _problem(409, 'binding_changed')
                problem = await verify_binding(read_stop_inventory)
                if problem is not None:
                    return problem
                if not await service.context.stop_learning(zone_id, int(revision)):
                    return _problem(409, 'already_stopped')
                return receipt(False)

        # A concurrent edit of another zone can introduce a competing saved
        # claim without changing this zone's revision. Fence the entire set.
        before = _revisions(await service.zones.list())
        if str(before.get(zone_id)) != revision:
            return _problem(409, 'binding_changed')
        problem = await verify_binding(read_inventory)
        if problem is not None:
            return problem
        async with service._projection_lock:
            if _revisions(await service.zones.list()) != before:
                return _problem(409, 'binding_changed')
            inventory = await service.selection_inventory(zone_id, bootstrap=False)
            if str(inventory['revision']) != revision:
                return _problem(409, 'binding_changed')
            config = await service.context.get(zone_id)
            if not grant:
                return web.json_response(await _status(service, inventory, config, anchor_id, allow_consent, allow_stop), headers=_CACHE)
            if not _can_consent(inventory, config, anchor_id):
                return _problem(409, 'consent_unavailable')

            # Preserve roles, detector and evidence; never route through the
            # legacy editor or derive/maintain unrelated zones from this handler.
            await service.context.configure(zone_id, inventory['revision'], config['roles'], True,
                                            context_learning=False)
            return receipt(True)

    async def asset(_request):
        return web.FileResponse(_ASSET, headers={'Content-Type': 'text/javascript; charset=utf-8'})

    app.router.add_get(_PATH, entry, allow_head=False)
    app.router.add_post(_PATH, entry)
    app.router.add_patch(_PATH, entry)
    app.router.add_get('/assets/learning-entry.js', asset)

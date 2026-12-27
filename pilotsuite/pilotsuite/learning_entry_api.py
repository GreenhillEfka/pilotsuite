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

# The direct App's local motion comparison is not the old consent/stop or
# service-token History path. This endpoint never contacts HA data APIs.
MOTION_PROVENANCE_PATH = '/api/v1/motion-provenance'
_MOTION_BODY_LIMIT = 32768
_MOTION_SCOPE_LIMIT = 48
_MOTION_TIMEOUT = 12
_MOTION_ENTITY = re.compile(r'binary_sensor\.[a-z0-9_]{1,192}\Z')


def _motion_payload(value, store):
    if type(value) is not dict:
        return None
    operation = value.get('operation')
    if operation not in ('prepare', 'revalidate') or set(value) != (
            {'operation', 'nonce', 'zones'} if operation == 'prepare' else {'operation', 'zones'}):
        return None
    nonce = value.get('nonce')
    if operation == 'prepare' and (type(nonce) is not str or not re.fullmatch(r'[a-f0-9]{32}', nonce)):
        return None
    rows = value['zones']
    if type(rows) is not list or not 2 <= len(rows) <= _MOTION_SCOPE_LIMIT:
        return None
    labels, entity_ids, digests, zone_ids, scope = set(), set(), set(), set(), []
    for row in rows:
        wanted = {'label_id', 'candidates'} if operation == 'prepare' else {'zone_id', 'revision', 'label_id', 'relevant'}
        if type(row) is not dict or set(row) != wanted:
            return None
        label = row['label_id']
        if not store._motion_label_id(label) or label in labels:
            return None
        labels.add(label)
        group = row['candidates'] if operation == 'prepare' else row['relevant']
        if type(group) is not list or not 1 <= len(group) <= _MOTION_SCOPE_LIMIT:
            return None
        members = []
        for candidate in group:
            if operation == 'prepare':
                if type(candidate) is not dict or set(candidate) != {'entity', 'digest'}:
                    return None
                entity, digest = candidate['entity'], candidate['digest']
                if type(digest) is not str or not re.fullmatch(r'[a-f0-9]{64}', digest) or digest in digests:
                    return None
                digests.add(digest)
                member = (entity, digest)
            else:
                entity = member = candidate
            if type(entity) is not str or not _MOTION_ENTITY.fullmatch(entity) or entity in entity_ids:
                return None
            entity_ids.add(entity)
            if len(entity_ids) > _MOTION_SCOPE_LIMIT:
                return None
            members.append(member)
        if operation == 'prepare':
            scope.append((label, tuple(members)))
        else:
            zone_id, revision = row['zone_id'], row['revision']
            if (type(zone_id) is not str or not zone_id.strip() or len(zone_id) > 128 or zone_id in zone_ids
                    or type(revision) is not int or not 1 <= revision <= 5000):
                return None
            zone_ids.add(zone_id)
            scope.append((zone_id, revision, label, tuple(members)))
    return operation, tuple(scope), nonce


async def _motion_body(request):
    if (len(request.headers.getall('Content-Type', [])) != 1
            or request.content_type != 'application/json'
            or request.charset not in (None, 'utf-8', 'UTF-8')
            or request.headers.getall('Content-Encoding', []) not in ([], ['identity'])
            or request.content_length is not None and not 1 <= request.content_length <= _MOTION_BODY_LIMIT):
        return None
    raw = bytearray()
    async for chunk in request.content.iter_chunked(4096):
        raw.extend(chunk)
        if len(raw) > _MOTION_BODY_LIMIT:
            return None
    if not raw:
        return None
    def invalid_constant(_):
        raise ValueError('invalid JSON constant')
    try:
        return json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object, parse_constant=invalid_constant)
    except (ValueError, UnicodeError, RecursionError):
        return None


def register_motion_provenance(app, *, service_key, read_owner):
    """Fixed local candidate mapping/revalidation, not a transferable session."""
    import asyncio
    from .core.selections import SelectionStore
    from .zone_adoption import preview_motion_provenance_by_labels

    async def entry(request):
        deadline = asyncio.get_running_loop().time() + _MOTION_TIMEOUT

        async def read(exact_request, owner_current):
            if exact_request is not request or not owner_current():
                return _problem(403, 'authority_unavailable')
            service = request.app[service_key]
            store = service.selections
            if type(store) is not SelectionStore:
                return _problem(403, 'authority_unavailable')
            payload = _motion_payload(await _motion_body(request), store)
            if payload is None:
                return _problem(400, 'invalid_motion_scope')
            operation, scope, nonce = payload
            owner, retired = object(), False

            def current(actual_store, actual_scope):
                nonlocal retired
                if retired:
                    return None
                try:
                    if (actual_store is store and actual_scope is scope and request.app[service_key] is service
                            and service.selections is store and owner_current()
                            and asyncio.get_running_loop().time() < deadline):
                        return owner
                except Exception:
                    pass
                retired = True
                return None

            # This token and optional comparison nonce live only in this request;
            # neither is a credential, current Registry fact, nor History grant.
            try:
                if operation == 'prepare':
                    result = await preview_motion_provenance_by_labels(
                        store, scope, owner=owner, current=current, nonce=nonce)
                else:
                    result = {'current': await store.motion_provenance_revalidate(
                        scope, owner=owner, current=current)}
                if current(store, scope) is not owner:
                    return _problem(403, 'authority_unavailable')
                return web.json_response(result, headers=_CACHE)
            finally:
                retired = True

        try:
            async with asyncio.timeout_at(deadline):
                response = await read_owner(request, read, motion_local=True)
            if asyncio.get_running_loop().time() >= deadline:
                return _problem(503, 'motion_provenance_unavailable')
            return response
        except TimeoutError:
            return _problem(503, 'motion_provenance_unavailable')

    app.router.add_post(MOTION_PROVENANCE_PATH, entry)

# A distinct selected local choice; no HA data read, Registry assertion, learning
# activation or raw saved identity can be supplied or returned by this route.
MOTION_RELEVANCE_PATH = '/api/v1/motion-relevance-choice'


def _direct_relevance_payload(value, store):
    if type(value) is not dict:
        return None
    operation = value.get('operation')
    base = {'operation', 'label_id', 'nonce', 'anchor'}
    if operation not in ('inspect', 'choose') or set(value) != (
            base | {'candidates'} if operation == 'inspect'
            else base | {'zone_id', 'revision', 'candidate', 'decision', 'confirm'}):
        return None
    label, nonce = value['label_id'], value['nonce']
    if not store._motion_label_id(label) or type(nonce) is not str or not re.fullmatch(r'[a-f0-9]{32}', nonce):
        return None
    group = value['candidates'] if operation == 'inspect' else [value['candidate']]
    if type(group) is not list or not 1 <= len(group) <= _MOTION_SCOPE_LIMIT:
        return None
    candidates, entities, digests = [], set(), set()
    for row in group:
        if type(row) is not dict or set(row) != {'entity', 'digest'}:
            return None
        entity, digest = row['entity'], row['digest']
        if (type(entity) is not str or not _MOTION_ENTITY.fullmatch(entity) or entity in entities
                or type(digest) is not str or not re.fullmatch(r'[a-f0-9]{64}', digest) or digest in digests):
            return None
        entities.add(entity)
        digests.add(digest)
        candidates.append((entity, digest))
    anchor = value['anchor']
    if type(anchor) is not dict or set(anchor) != {'entity', 'digest'}:
        return None
    anchor = (anchor['entity'], anchor['digest'])
    if store._direct_relevance_hypotheses(anchor, tuple(candidates), nonce) is None:
        return None
    if operation == 'inspect':
        return operation, label, nonce, anchor, tuple(candidates)
    zid, revision, decision, confirm = (value[key] for key in ('zone_id', 'revision', 'decision', 'confirm'))
    if (type(zid) is not str or not zid.strip() or len(zid) > 128
            or type(revision) is not int or not 1 <= revision <= 5000
            or type(decision) is not str or decision not in ('relevant', 'ignored')
            or type(confirm) is not bool or confirm and decision != 'relevant'):
        return None
    try:
        if re.search(r'[\x00-\x1f\x7f]', zid):
            return None
        zid.encode('utf-8')
    except UnicodeError:
        return None
    return operation, label, nonce, anchor, tuple(candidates), zid, revision, decision, confirm


def register_motion_relevance(app, *, service_key, read_owner):
    """Same fixed ingress actor check; one local read or explicit CAS write."""
    import asyncio
    import sqlite3
    import time
    from .core.selections import SelectionStore, SelectionConflict, InvalidSelection
    from .core.zones import ZoneStore

    async def entry(request):
        loop = asyncio.get_running_loop()
        deadline = loop.time() + _MOTION_TIMEOUT
        worker_deadline = time.monotonic() + _MOTION_TIMEOUT
        service = request.app[service_key]
        store, zones = service.selections, service.zones
        scope = None
        dispatched = False
        owner = object()

        def active():
            return (loop.time() < deadline and request.app[service_key] is service
                    and service.selections is store and service.zones is zones
                    and type(store) is SelectionStore and type(zones) is ZoneStore and zones.selections is store)

        async def prepare():
            nonlocal scope
            if not active():
                return _problem(403, 'authority_unavailable')
            scope = _direct_relevance_payload(await _motion_body(request), store)
            if scope is None:
                return _problem(400, 'invalid_motion_scope')
            return None

        def uncertain():
            return _problem(503, 'outcome_uncertain')

        async def read(exact_request, owner_current):
            nonlocal dispatched
            if exact_request is not request or scope is None or not active() or not owner_current():
                return _problem(403, 'authority_unavailable')
            operation, label, nonce, anchor, candidates = scope[:5]
            if operation == 'inspect':
                result = await store.direct_relevance_inspect(
                    label, candidates, nonce, anchor=anchor, owner=owner,
                    current=lambda actual: owner if actual is store and active() and owner_current() else None)
                if not active() or not owner_current():
                    return _problem(403, 'authority_unavailable')
                if result is None:
                    return _problem(409, 'local_binding_unavailable')
                return web.json_response(result, headers=_CACHE)

            zid, revision, decision, confirm = scope[5:]
            entity, digest = candidates[0]
            # A request-specific local monotonic worker gate, not a way to ask
            # Home Assistant for authority from SQLite's worker thread.
            if not active() or not owner_current():
                return _problem(403, 'authority_unavailable')
            dispatched = True
            try:
                result = await zones.set_direct_relevance(
                    zid, revision, label, entity, nonce, digest, decision, anchor=anchor, confirm=confirm,
                    current=lambda: time.monotonic() < worker_deadline)
            except (InvalidSelection, SelectionConflict):
                return _problem(409, 'local_binding_unavailable')
            except (OSError, sqlite3.Error):
                return uncertain()
            if not active() or not owner_current():
                return uncertain()
            return web.json_response({**result, 'label_id': label, 'entity': entity}, headers=_CACHE)

        try:
            async with asyncio.timeout_at(deadline):
                response = await read_owner(request, read, relevance_prepare=prepare,
                                            relevance_dispatched=lambda: dispatched, relevance_active=active)
            if loop.time() >= deadline:
                return uncertain() if dispatched else _problem(503, 'motion_provenance_unavailable')
            return response
        except TimeoutError:
            return uncertain() if dispatched else _problem(503, 'motion_provenance_unavailable')

    app.router.add_post(MOTION_RELEVANCE_PATH, entry)

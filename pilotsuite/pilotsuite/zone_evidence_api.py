"""One revision-pinned GET for the event-first section of zone documentation."""

import asyncio
from datetime import UTC, datetime
import re
import time

from aiohttp import web

from .core.bound_run import supports_binding
from .core.organization import resolve
from .core.scoped_chat_evidence import latest_zone_event
from .core.selections import InvalidSelection
from .core.zone_evidence import Observation, Optical, age_seconds, project_change, project_optical
from .core.zone_structure import KEY


async def _native_optics(service, zone, revision, now):
    async with service._projection_lock:
        profile = (await service.context.get(zone)).get(KEY) or {}
        link = profile.get('ha_links', {}).get('illuminance_source')
        if not link:
            return None
        profile = Optical('illuminance')
        if not service._presence_inputs_fresh(now.timestamp()):
            return profile
        found = resolve(link['identity'], await service.world.organization_catalog())
        if found['status'] != 'bound' or not found.get('in_registry') or found.get('disabled'):
            return profile
        scope = await service.world.scope((), (found['entity_id'],))
        state = next((row['state'] for row in scope['entities'] if row['entity_id'] == found['entity_id']), {})
        attrs = state.get('attributes', {})
        at = state.get('last_updated')
        if not isinstance(at, str) or (attrs.get('device_class'), attrs.get('unit_of_measurement')) != ('illuminance', 'lx'):
            return profile
        try:
            value = float(state['state']) if type(state.get('state')) in (str, float, int) else -1
        except (ValueError, OverflowError):
            return profile
        return Optical('illuminance', measurement=Observation(zone, revision, found['entity_id'],
                                                              at, value))


def _session_event(presence, now):
    candidates = []
    if (motion := presence['last_motion']) is not None:
        candidates.append(dict(at=motion['observed_at'], source=motion['entity_id'], kind='motion',
                               text='Letzte belegte Bewegung in der laufenden Zonenauswertung.'))
    if end := presence['last_zone_end']:
        candidates.append(dict(at=end, source='PilotSuite · Präsenzbewertung', kind='zone_end',
                               text='Nachlauf beendet · sensorisch frei. Kein bestätigter Abgang.'))
    for event in candidates:
        event['age_seconds'] = age_seconds(now, event['at'])
    return min((event for event in candidates if event['age_seconds'] is not None),
               key=lambda event: event['age_seconds'], default=None)


def register_zone_evidence(app, service, source):
    no_store = {'Cache-Control': 'no-store'}
    synthetic = supports_binding(source) and not service.settings.supervisor_token
    fixture_read = getattr(source, 'zone_readback', None) if synthetic else None
    reader_lock = asyncio.Lock()

    async def current_revision(zone):
        return next((row['revision'] for row in await service.zones.list() if row['zone_id'] == zone), None)

    async def read(request):
        zone = request.match_info['zone_id']
        raw = request.query.get('zone_revision', '')
        if (request.query.getall('zone_revision', []) != [raw] or len(request.query) != 1
                or not re.fullmatch(r'0|[1-9][0-9]{0,15}', raw) or int(raw) > (1 << 53) - 1
                or not zone or len(zone) > 255):
            raise web.HTTPBadRequest(headers=no_store)
        revision = int(raw)
        if await current_revision(zone) != revision:
            raise web.HTTPConflict(headers=no_store)
        event = optics = change = receipt = None
        now = datetime.now(UTC).isoformat()
        if synthetic:
            if reader_lock.locked():
                raise web.HTTPTooManyRequests(headers=no_store)
            async with reader_lock:
                try:
                    async with asyncio.timeout(5):
                        if fixture_read is not None:
                            now, optics, change, receipt = await fixture_read(zone, revision)
                        event = await latest_zone_event(source, service.context, zone, revision)
                except (OSError, TimeoutError, ValueError):
                    event = None
                if event is not None:
                    event['age_seconds'] = age_seconds(now, event['at'])
                    event['kind'] = 'bound_signal'
                    if event['age_seconds'] is None:
                        event = None
        else:
            try:
                presence = await service.zone_presence_view(zone, bootstrap=False)
            except InvalidSelection:
                raise web.HTTPConflict(headers=no_store) from None
            if presence['revision'] != revision:
                raise web.HTTPConflict(headers=no_store)
            instant = datetime.fromtimestamp(time.time(), UTC)
            now = instant.isoformat()
            event = _session_event(presence, now)
            optics = await _native_optics(service, zone, revision, instant)
        if await current_revision(zone) != revision:
            raise web.HTTPConflict(headers=no_store)
        if not synthetic and not service._presence_inputs_fresh(time.time()):
            event = None
            if optics is not None:
                optics = Optical('illuminance')
        return web.json_response(dict(schema='pilotsuite-zone-evidence-v1', zone_id=zone, revision=revision,
            basis='synthetic_replay' if synthetic else 'process_snapshot', event=event,
            optical=project_optical(optics, zone, revision, now), change=project_change(change, receipt, zone, revision, now)),
            headers=no_store)

    app.router.add_get('/api/v1/zones/{zone_id}/zone-evidence', read, allow_head=False)

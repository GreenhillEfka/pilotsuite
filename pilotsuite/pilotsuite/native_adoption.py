"""Reviewed native-zone enrollment for the local observation profile only."""
from hashlib import sha256
from hmac import compare_digest
import json
import re

from aiohttp import web

from .core.habitus_inventory import ANCHOR_LABEL, ANCHOR_ROLE, _identity_key
from .core.zone_structure import setup_profile

ANCHOR = re.compile(r'binary_sensor\.[a-z0-9_]{1,128}')
TOKEN = re.compile(r'[a-f0-9]{64}')


def candidate(inventory, basis, saved, anchor, validate):
    snapshot, catalog = basis
    matches = [z for z in inventory['items'] if z['anchor_id'] == anchor]
    if len(matches) != 1 or inventory.get('native_objects_status') == 'limit_exceeded':
        return None
    zone, = matches
    if (zone.get('status') != 'open' or zone.get('reason') != 'saved_zone_label_not_confirmed'
            or not zone.get('native_anchor_valid') or zone['physical_inventory']['status'] != 'current'):
        return None
    labels = [tag['label_id'] for tag in zone['area_labels']
              if tag['status'] == 'confirmed' and tag['label_id'] != ANCHOR_LABEL]
    area_ids = zone.get('covered_area_ids', ())
    if len(labels) != 1 or zone.get('area_id') not in area_ids:
        return None
    label, = labels
    if any(profile.get('label_id') == label for _,profile in saved):
        return None
    matches = [row for row in catalog if row['entity_id'] == anchor]
    if len(matches) != 1 or not _identity_key(matches[0]) or label not in matches[0]['labels']:
        return None
    definition = validate(dict(name=zone['name'],area_ids=list(area_ids),extra_entity_ids=[anchor],
                               enabled=True,profile='observe'))
    setup = setup_profile(dict(label_id=label,entity_ids=[anchor],relevant_entity_ids=[],
                               roles={anchor:[ANCHOR_ROLE]}),snapshot['labels'],catalog)
    key = sha256(json.dumps([definition,setup,anchor],sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest()
    return key,definition,setup


def register_native_adoption(app, service, inventory_reader, profiles_reader):
    async def enroll(request):
        headers = {'Cache-Control':'no-store'}
        def reply(state, code=200, **details):
            return web.json_response({'status':state, **details},status=code,headers=headers)
        if (request.headers.getall('X-PilotSuite-Intent',[]) != ['native-profile']
                or request.headers.getall('Sec-Fetch-Site',[]) not in ([],['same-origin'])
                or request.content_type != 'application/json' or request.query
                or service.settings.ha_lab_inventory_sha256):
            return reply('denied',403)
        try:
            raw = await request.json()
            if (type(raw) is not dict or set(raw) not in ({'anchor'},{'anchor','review'})
                    or not ANCHOR.fullmatch(raw['anchor']) or ('review' in raw and not TOKEN.fullmatch(raw['review']))):
                return reply('invalid_selection',400)
            async with service._projection_lock:
                profiles = await profiles_reader(service)
                state,inventory,basis = await inventory_reader(service,profiles=profiles,include_snapshot=True)
                if state != 'current' or not inventory or not basis:
                    return reply('unavailable',503)
                found = candidate(inventory,basis,profiles[0],raw['anchor'],service.zones.validate)
                if found is None:
                    return reply('unverified_or_already_enrolled',409)
                key,definition,setup = found
                if 'review' not in raw:
                    return reply('review',review=key,name=definition['name'],areas=len(definition['area_ids']),
                                 learning=False,home_changes=False)
                if not compare_digest(raw['review'],key):
                    return reply('changed',409)
                saved = await service.zones.save(definition,setup=setup,relevant=[])
                return reply('enrolled',201,zone_id=saved['zone_id'],revision=saved['revision'],
                             learning=False,home_changes=False)
        except (ValueError,TypeError,KeyError,RecursionError):
            return reply('invalid_selection',400)
    app.router.add_post('/api/v1/habitus-native-profile',enroll)

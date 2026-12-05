"""One reviewed Sonos source binding through the existing native inventory reader."""
import asyncio
from collections import Counter
from datetime import datetime, UTC
from hashlib import sha256
import json
import os
import re
import stat

from aiohttp import ClientError
from ..ha.client import HomeAssistantError
from ..soundcloud_favorite import FavoriteEvidence
from .habitus_attention import report_time
from .habitus_guidance import _unique_object
from .zone_light_configuration import revision

FILE = 'zone-sonos-favorite-evidence.json'
MAX_BYTES = 8192
READ_BUDGET_SECONDS = 5
SOURCES = {'room_choice': ('input_select', 'input_select'), 'central_choice': ('input_select', 'input_select'),
           'saved': ('input_text', 'input_text'), 'player': ('media_player', 'sonos'), 'catalog': ('sensor', 'sonos')}


def _matches(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def _reference(row, domain, *, rule=False):
    return (isinstance(row, dict) and row.keys() == ({'entity_id', 'registry_id', 'revision'} if rule else
                                                    {'entity_id', 'registry_id'})
            and _matches(row['entity_id'], rf'{domain}\.[a-z0-9_]{{1,128}}')
            and _matches(row['registry_id'], r'[0-9a-f]{32}')
            and (not rule or _matches(row['revision'], r'[0-9a-f]{64}')))


def load_binding(data_dir, pin):
    """Owner-reviewed identity/role metadata only. Values never come from disk."""
    if not _matches(pin, r'[0-9a-f]{64}'):
        return None
    try:
        fd = os.open(data_dir / FILE, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
        with os.fdopen(fd, 'rb') as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                return None
            raw = source.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES or sha256(raw).hexdigest() != pin:
            return None
        doc = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object)
    except (OSError, ValueError, RecursionError):
        return None
    if (not isinstance(doc, dict) or doc.keys() != {'schema', 'zone', 'label', 'valid_until', 'rules', 'sources',
                                                  'saved_keys', 'catalog_max_age_seconds'}
            or doc['schema'] != 'pilotsuite-zone-sonos-favorite-v1'
            or not _reference(doc['zone'], 'binary_sensor') or not _matches(doc['label'], r'[a-z0-9_]{1,128}')
            or not _current(doc) or type(doc['catalog_max_age_seconds']) is not int
            or not 1 <= doc['catalog_max_age_seconds'] <= 86400):
        return None
    rules, sources, keys = doc['rules'], doc['sources'], doc['saved_keys']
    if (not isinstance(rules, list) or len(rules) != 3 or not all(
            _reference(row, domain, rule=True) for row, domain in zip(rules, ('automation', 'script', 'script')))
            or not isinstance(sources, dict) or sources.keys() != SOURCES.keys()
            or not all(_reference(sources[name], domain) for name, (domain, _) in SOURCES.items())
            or not isinstance(keys, dict) or keys.keys() != {'room', 'central'}
            or not all(_matches(key, r'[a-zA-Z0-9_-]{1,64}') for key in keys.values())
            or keys['room'] == keys['central']):
        return None
    refs = [doc['zone'], *rules, *sources.values()]
    return doc if all(len({ref[key] for ref in refs}) == len(refs) for key in ('entity_id', 'registry_id')) else None


def _current(doc):
    until = report_time(doc['valid_until'])
    return until is not None and until > datetime.now(UTC)


class _Registry:
    def __init__(self, snapshot):
        self.rows = {row['entity_id']: row for row in snapshot['entities']}
        self.ids = Counter(row['id'] for row in self.rows.values() if isinstance(row.get('id'), str))
        self.keys = Counter(self._key(row) for row in self.rows.values())

    @staticmethod
    def _key(row):
        return (row['entity_id'].split('.', 1)[0], *(row.get(field) if isinstance(row.get(field), str) else ''
                                                     for field in ('platform', 'unique_id')))

    def identity(self, ref, platform=None):
        row = self.rows.get(ref['entity_id'])
        if row is None or row.get('id') != ref['registry_id'] or self.ids[ref['registry_id']] != 1:
            return None
        key = self._key(row)
        if not (key[1] and key[2]) or self.keys[key] != 1 or row.get('disabled_by') or (platform and key[1] != platform):
            return None
        entry = row.get('config_entry_id')
        return (*key, entry if isinstance(entry, str) else '')


def _zone(doc, inventory):
    matches = [z for z in inventory['items'] if z['native_anchor_valid'] and
               any(t['label_id'] == doc['label'] and t['status'] == 'confirmed' for t in z['area_labels'])]
    return (matches[0] if len(matches) == 1 and matches[0]['anchor_id'] == doc['zone']['entity_id']
            and matches[0]['physical_inventory']['status'] == 'current' else None)


def _rules(doc, registry):
    return (registry.identity(doc['zone']), *(registry.identity(rule, rule['entity_id'].split('.')[0])
                                             for rule in doc['rules']))


def _state(record):
    value = record.get('state')
    return value if isinstance(value, str) and len(value) <= 1024 and value not in ('unknown', 'unavailable') else None


def _selection(record):
    value = _state(record)
    options = record.get('attributes', {}).get('options')
    return value if isinstance(options, list) and len(options) <= 1000 and value is not None and value in options else None


def _saved(record, key):
    value = record.get(key)
    return value if isinstance(value, str) and len(value) <= 255 and value not in ('unknown', 'unavailable') else None


def _catalog(record, observed, max_age):
    reported = report_time(record.get('last_reported'))
    items = record.get('attributes', {}).get('items')
    if (reported is None or observed is None or not 0 <= (observed - reported).total_seconds() <= max_age
            or not isinstance(items, dict) or len(items) > 1000 or _state(record) != str(len(items))):
        return None
    # Native sensor inventories may include playlist IDs as well as FV items.
    if any(not isinstance(key, str) or not 1 <= len(key) <= 255 or not isinstance(title, str)
           or not title.strip() or len(title) > 512 for key, title in items.items()):
        return None
    return items


def _values(doc, before, after, snapshot, observed_at):
    states = {row['entity_id']: row for row in snapshot['states']}

    def bound(name):
        ref = doc['sources'][name]
        identity = before.identity(ref, SOURCES[name][1])
        return identity if identity and identity == after.identity(ref, SOURCES[name][1]) else None

    def record(name):
        return states.get(doc['sources'][name]['entity_id'], {}) if bound(name) else {}

    player, catalog = bound('player'), bound('catalog')
    items = (_catalog(record('catalog'), report_time(observed_at), doc['catalog_max_age_seconds'])
             if player and catalog and player[-1] and player[-1] == catalog[-1] else None)
    try:
        saved = json.loads(_state(record('saved')) or '{}', object_pairs_hook=_unique_object)
    except (ValueError, RecursionError):
        saved = {}
    if not isinstance(saved, dict):
        saved = {}
    # Config is not a trace. The stock reader cannot attest the external Jinja
    # revision or which branch ran, so no effective value is inferred here.
    return FavoriteEvidence(_selection(record('room_choice')), _saved(saved, doc['saved_keys']['room']),
                            _selection(record('central_choice')), _saved(saved, doc['saved_keys']['central']),
                            items, 'unknown').display_fields()


async def project_favorite(doc, inventory, snapshot, client, reread, *, deadline):
    """Annotate the admitted zone only. Return a failure if the whole source disappears."""
    zone = _zone(doc, inventory)
    if zone is None:
        return None
    before = _Registry(snapshot)
    scope = _rules(doc, before)

    def unknown(reason):
        zone['sonos_favorite'] = dict.fromkeys(('room_choice', 'saved_room', 'central_choice', 'saved_central'),
                                             'Unbekannt · ' + reason)
        zone['sonos_favorite']['effective'] = 'Unbekannt · Favoritenzweig nicht belegt.'

    async def revisions_match():
        for rule in doc['rules']:
            read = client.automation_config if rule['entity_id'].startswith('automation.') else client.script_config
            config = await read(rule['entity_id'])
            if not isinstance(config, dict) or revision(config) != rule['revision']:
                return False
        return True

    if not all(scope):
        unknown('Native Quellbindung nicht bestätigt.')
        return None
    now = asyncio.get_running_loop().time()
    if now >= deadline:
        unknown('Native Regelbindung im Lesebudget nicht bestätigt.')
        return None
    try:
        async with asyncio.timeout_at(min(now + READ_BUDGET_SECONDS, deadline)):
            if not await revisions_match():
                unknown('Native Regelrevision stimmt nicht überein.')
                return None
            status, fresh, basis = await reread()
            if status != 'current':
                return status
            after = _Registry(basis[0])
            fresh_zone = _zone(doc, fresh)
            if (fresh_zone is None or _rules(doc, after) != scope
                    or fresh_zone['covered_area_ids'] != zone['covered_area_ids']):
                unknown('Native Zonen- oder Quellbindung hat sich geändert.')
            elif not await revisions_match() or not _current(doc):
                unknown('Aktuelle native Regelbindung nicht bestätigt.')
            else:
                zone['sonos_favorite'] = _values(doc, before, after, basis[0], fresh['observed_at'])
    except (HomeAssistantError, ClientError, TimeoutError, ValueError, RecursionError):
        unknown('Native Regeldefinition nicht lesbar.')
    return None

"""Read-only reconciliation of HA's explicit zone anchors with saved PilotSuite roles."""
from collections import Counter, defaultdict
from math import isfinite
import re

from .habitus_attention import project_attention, report_time, state_issue
from .organization import ROLES, same_identity
from .zone_structure import HA_LINK_DOMAINS
from .zone_light_tile import MetricBinding, MetricReading, project_light_tile

ANCHOR_LABEL = 'habitus_zone'
ANCHOR_ROLE = 'Habitus Zone'
NATIVE_TYPES = frozenset(('automation', 'scene', 'script'))
PHYSICAL_INVENTORY_BUDGET = 2 * 1024 * 1024
STOCK_PHYSICAL_INVENTORY_BUDGET = 6 * 1024 * 1024
NATIVE_OBJECT_BUDGET = 2 * 1024 * 1024
AREA_LABEL_BUDGET = 512 * 1024
LIVE_INVENTORY_RESPONSE_BUDGET = 10 * 1024 * 1024
SENSOR_READINGS = {
    'temperature': (('°C', '°F'), -300, 1000),
    'humidity': (('%',), 0, 100),
    'illuminance': (('lx',), 0, 1_000_000),
    'power': (('W',), -10_000_000, 10_000_000),
}
NUMERIC_STATE = re.compile(r'[+-]?\d{1,8}(?:\.\d{1,6})?', re.ASCII)
DOMAIN_STATES = {
    'fan': ('on', 'off'), 'binary_sensor': ('on', 'off'), 'light': ('on', 'off'), 'switch': ('on', 'off'),
    'input_boolean': ('on', 'off'),
    'timer': ('active', 'paused', 'idle'),
    'media_player': ('on', 'off', 'playing', 'paused', 'idle', 'standby', 'buffering'),
    'climate': ('off', 'heat', 'cool', 'heat_cool', 'dry', 'fan_only', 'auto'),
}


class _PhysicalInventoryLimit(Exception):
    pass


class _NativeObjectLimit(Exception):
    pass


class _AreaLabelLimit(Exception):
    pass


def _physical_json_size(value):
    """Count default ASCII JSON bytes for the physical projection's scalar/mapping fields."""
    if isinstance(value, str):
        if value.isascii() and value.isprintable():
            return 2 + len(value) + value.count('\\') + value.count('"')
        short_escapes = '\\"\b\t\n\f\r'
        return 2 + sum(2 if char in short_escapes else 1 if 32 <= ord(char) < 127
                       else 6 if ord(char) < 0x10000 else 12 for char in value)
    if isinstance(value, dict):
        # The only sequence here is an empty list. List items are budgeted separately.
        return 2 + sum(_physical_json_size(key) + 2 + _physical_json_size(part)
                       for key, part in value.items()) + max(0, len(value) - 1) * 2
    if type(value) in (float, int):
        return len(str(value))
    return 2 if value == [] else 5  # [] / null / true / false


def _stable_key(row):
    platform, unique_id = row.get('platform'), row.get('unique_id')
    if all(isinstance(part, str) and part.strip() for part in (platform, unique_id)):
        return (row['entity_id'].split('.')[0], platform, unique_id)
    return None


def _identity_key(row):
    return _stable_key(row) if row.get('in_registry') else None


def _object_type(entity_id):
    domain = entity_id.split('.')[0]
    if domain in NATIVE_TYPES:
        return domain
    if domain.startswith('input_') or domain in ('timer', 'counter', 'schedule'):
        return 'helper'
    if domain in ('sensor', 'binary_sensor'):
        return 'sensor'
    return 'entity'


def reconcile_memberships(item, native_objects, native_complete=True):
    """Classify exact current assignments against locally confirmed saved links."""
    kinds = ('helper', 'automation', 'script', 'scene')
    if (not native_complete or item['physical_inventory']['status'] != 'current'
            or not any(tag['status'] == 'confirmed' for tag in item['area_labels'])):
        return {'status': 'unknown', 'types': None}
    assigned, unresolved, disabled = set(), set(), set()
    for row in native_objects:
        links = {e['kind'] for e in row['zone_links'] if e['anchor_id'] == item['anchor_id']}
        key = (row['object_type'], row['entity_id'])
        if 'native_membership' in links:
            assigned.add(key)
            if row['disabled']:
                disabled.add(key)
        elif 'unresolved_label_context' in links:
            unresolved.add(key)
    confirmed_labels = {tag['label_id'] for tag in item['area_labels'] if tag['status'] == 'confirmed'}
    for row in item['physical_inventory']['entities']:
        if _object_type(row['id']) != 'helper':
            continue
        key = ('helper', row['id'])
        relations = {e['kind'] for e in row['relations']}
        if 'native_membership' in relations:
            assigned.add(key)
        elif ('unresolved_label_context' in relations and row['disabled']
                and any(e['kind'] == 'unresolved_label_context' and e.get('label_id') in confirmed_labels
                        for e in row['relations'])):
            unresolved.add(key)
            disabled.add(key)
        elif 'unresolved_label_context' in relations:
            unresolved.add(key)
    saved = {(edge['object_type'], edge['target']) for edge in item['edges']
             if edge['kind'] in ('confirmed_member','configured_reference','organization_role')}
    comparable = item['status'] == 'bound'
    count = lambda rows, kind: sum(key[0] == kind for key in rows)
    return {
        'status': 'current' if comparable else 'saved_binding_unknown',
        'types': {kind: {'assigned': count(assigned, kind),
                         'disabled': count(disabled, kind),
                         'unresolved': count(unresolved, kind),
                         'saved_without_native_confirmation': count(saved - assigned - unresolved, kind) if comparable else None,
                         'native_without_saved_reference': count(assigned - saved, kind) if comparable else None}
                  for kind in kinds},
    }


def _native_inventory(catalog, areas, items, labels, identities, *, states=None):
    stock_zones = states is not None
    known = {row['label_id']: row for row in labels}
    area_tags = {aid: sorted(set(area.get('labels', ())) - {ANCHOR_LABEL}) for aid, area in areas.items()}
    # Charge multiplicity before constructing tag claims or copying labels per anchor.
    remaining_area_labels = AREA_LABEL_BUDGET
    for area_id, copies in Counter(item['area_id'] for item in items).items():
        for tag in area_tags.get(area_id, ()):
            label = known.get(tag, {})
            upper_bound = {'label_id': tag, 'name': text_or_none(label.get('name')) or tag, 'status': 'unresolved',
                           'source': 'ha_area_registry', 'description': text_or_none(label.get('description'))}
            remaining_area_labels -= copies * (_physical_json_size(upper_bound) + 2)
            if remaining_area_labels < 0:
                raise _AreaLabelLimit
    area_claims = Counter(tag for tags in area_tags.values() for tag in tags)
    claims, locations = defaultdict(list), defaultdict(list)
    tagged_anchors = defaultdict(set)
    for row in catalog:
        if ANCHOR_LABEL in row.get('labels', ()):
            for tag in row['labels']:
                tagged_anchors[tag].add(row['entity_id'])
    for item in items:
        area = item['area_id'] in areas
        tags = area_tags.get(item['area_id'], ())
        item['area_label_status'] = 'has_labels' if tags else ('no_label' if area else 'no_area')
        if area:
            locations[item['area_id']].append(item)
        for tag in tags:
            claims[tag].append(item)

    direct_claims = defaultdict(list)
    direct_labels = defaultdict(set)
    if stock_zones:
        # A zone label can legitimately cover several native areas. Only a marked
        # anchor with the same direct label as its own area can claim that label.
        for tag, owners in claims.items():
            for item in owners:
                anchor = item['anchor_id']
                if tag in known and anchor in tagged_anchors[tag]:
                    direct_claims[tag].append(item)
                    direct_labels[anchor].add(tag)
        areas_for = defaultdict(list)
        for area_id, tags in area_tags.items():
            for tag in tags:
                areas_for[tag].append(area_id)
        for item in items:
            anchor = item['anchor_id']
            candidates = direct_labels[anchor]
            cover = set()
            if item['native_anchor_valid'] and len(candidates) == 1:
                tag = next(iter(candidates))
                if len(direct_claims[tag]) == 1 and tagged_anchors[tag] == {anchor}:
                    cover.update(areas_for[tag])
            item['covered_area_ids'] = sorted(cover)
            item['covered_subareas'] = []
            for area_id in item['covered_area_ids']:
                if area_id == item['area_id']:
                    continue
                subarea = {'area_id': area_id, 'name': text_or_none(areas[area_id].get('name')) or area_id}
                remaining_area_labels -= _physical_json_size(subarea) + 2
                if remaining_area_labels < 0:
                    raise _AreaLabelLimit
                item['covered_subareas'].append(subarea)
            for area_id in cover - {item['area_id']}:
                locations[area_id].append(item)

    def describe(tag):
        label = known.get(tag)
        owners = claims.get(tag, ())
        # A label shared with even an unanchored area is not an unambiguous zone label.
        status = ('missing' if label is None else 'other' if not owners else
                  'ambiguous' if area_claims[tag] != 1 or len(owners) != 1 or not owners[0]['native_anchor_valid']
                  else 'confirmed')
        if stock_zones and label is not None:
            matched = direct_claims[tag]
            status = ('other' if not matched else 'confirmed' if len(matched) == 1
                      and matched[0]['covered_area_ids'] and tagged_anchors[tag] == {matched[0]['anchor_id']}
                      else 'ambiguous')
        return {'label_id': tag, 'name': text_or_none((label or {}).get('name')) or tag, 'status': status}

    for item in items:
        item['area_labels'] = []
        for tag in area_tags.get(item['area_id'], ()):
            described = describe(tag)
            if stock_zones and described['status'] == 'confirmed' and item is not direct_claims[tag][0]:
                described['status'] = 'other'
            item['area_labels'].append(dict(described, source='ha_area_registry',
                                            description=text_or_none(known.get(tag, {}).get('description'))))

    remaining = NATIVE_OBJECT_BUDGET

    def charge(node):
        nonlocal remaining
        remaining -= _physical_json_size(node) + 2
        if remaining < 0:
            raise _NativeObjectLimit

    def tagged_links(tags, kind, source, links):
        lookup = direct_claims if stock_zones else claims
        for tag in tags:
            if tag['status'] == 'confirmed':
                add_link(links, anchor_id=lookup[tag['label_id']][0]['anchor_id'], kind=kind,
                         source=source, label_id=tag['label_id'])

    def add_link(links, **edge):
        charge(edge)
        links.append(edge)

    result = []
    for row in sorted(catalog, key=lambda r: r['entity_id']):
        eid = row['entity_id']
        kind = _object_type(eid)
        if kind not in NATIVE_TYPES:
            continue
        explicit, inherited, links = [], [], []
        for source_key, target in (('labels', explicit), ('device_labels', inherited)):
            for tag in sorted(set(row.get(source_key, ()))):
                described = describe(tag)
                charge(dict(described, status='unresolved'))  # includes later status replacement
                target.append(described)
        key = _identity_key(row)
        identity_gap = ('registry_missing' if not row.get('in_registry') else
                        'identity_missing' if explicit and key is None else
                        'identity_ambiguous' if explicit and identities[key] > 1 else None)
        if identity_gap:
            for tag in explicit:
                if tag['status'] == 'confirmed':
                    tag['status'] = 'unresolved'
        tagged_links(explicit, 'native_membership', 'ha_entity_registry', links)
        status = (identity_gap or ('member' if links else
                  'ambiguous' if any(tag['status'] in ('missing', 'ambiguous') for tag in explicit) else 'unassigned'))
        if identity_gap is None:
            for tag in explicit:
                label_id = tag['label_id']
                owners = claims.get(label_id, ())
                if tag['status'] == 'ambiguous' and len(owners) == 1:
                    owner = owners[0]
                    # A repeated area label can still be inspected from its one marked anchor.
                    # This is a navigation context, never a membership or run binding.
                    if owner['native_anchor_valid'] and tagged_anchors[label_id] == {owner['anchor_id']}:
                        add_link(links, anchor_id=owner['anchor_id'], kind='unresolved_label_context',
                                 source='ha_entity_registry', label_id=label_id)
        tagged_links(inherited, 'device_label_inheritance', 'ha_device_registry', links)
        area_id = row.get('area_id')
        inherited_area = bool(area_id and row.get('device_id') and not row.get('direct_area_id'))
        for item in locations.get(area_id, ()):
            add_link(links, anchor_id=item['anchor_id'], kind='area_location', area_id=area_id,
                     source='ha_device_registry' if inherited_area else 'ha_entity_registry')
        projected = {'entity_id': eid, 'name': row.get('name') or eid, 'object_type': kind,
                     'status': status, 'disabled': bool(row.get('disabled')), 'area_id': area_id,
                     'area_name': areas.get(area_id, {}).get('name'), 'area_inherited': inherited_area}
        if stock_zones and status == 'member' and kind in ('automation', 'script'):
            record = states.get(eid)
            state = (record or {}).get('state')
            reading = {'state': state} if state in ('on', 'off', 'unknown', 'unavailable') else {}
            if reading:
                reading['kind'] = 'automation_enabled' if kind == 'automation' else 'script_state'
            projected.update(reading=reading, reading_status=_reading_status(record, reading))
        charge(dict(projected, entity_labels=[], device_labels=[], zone_links=[]))
        result.append(dict(projected, entity_labels=explicit, device_labels=inherited, zone_links=links))
    return result


def _attach_physical_inventory(items, catalog, devices, known_labels, *, states=None,
                               identities=None, temperature_unit=None):
    by_area, by_label = defaultdict(list), defaultdict(list)
    area_label_owners = Counter(tag['label_id'] for item in items for tag in item['area_labels'])
    anchors_by_label = defaultdict(set)
    for row in catalog:
        if ANCHOR_LABEL in row.get('labels', ()):
            for tag in row['labels']:
                anchors_by_label[tag].add(row['entity_id'])
    for item in items:
        item['physical_inventory'] = {'status': 'current', 'devices': [], 'entities': []}
        for area_id in sorted(set(item.get('covered_area_ids', ())) | ({item['area_id']} if item['area_id'] else set())):
            by_area[area_id].append(item['anchor_id'])
        for tag in item['area_labels']:
            label_id = tag['label_id']
            if (tag['status'] == 'confirmed' or (tag['status'] == 'ambiguous'
                    and area_label_owners[label_id] == 1 and item['native_anchor_valid']
                    and anchors_by_label[label_id] == {item['anchor_id']})):
                by_label[label_id].append(item['anchor_id'])
    inventories = {item['anchor_id']: item['physical_inventory'] for item in items}
    device_memberships = defaultdict(set)
    confirmed = {item['anchor_id']: {tag['label_id'] for tag in item['area_labels']
                                    if tag['status'] == 'confirmed'} for item in items}
    # Stock covers non-anchor areas too; retain a hard aggregate byte bound.
    remaining = STOCK_PHYSICAL_INVENTORY_BUDGET if states is not None else PHYSICAL_INVENTORY_BUDGET

    def attach(row, *, is_device):
        nonlocal remaining
        source = 'ha_device_registry' if is_device else 'ha_entity_registry'
        area_id = text_or_none(row.get('area_id'))
        device_id = None if is_device else text_or_none(row.get('device_id'))
        inherited_location = device_id and not text_or_none(row.get('direct_area_id'))
        direct_labels = row.get('labels') or ()
        inherited = () if is_device else row.get('device_labels') or ()
        ident = row['id' if is_device else 'entity_id']
        custom_name = text_or_none(row.get('name_by_user')) if is_device else None
        common = {'id': ident, 'name': custom_name or text_or_none(row.get('name')) or ident,
                  'device_id': device_id, 'area_id': area_id, 'relations': [],
                  'direct_labels': [],
                  'disabled': bool(row.get('disabled_by') if is_device else row.get('disabled'))}
        if is_device:
            model = {}
            for field in ('manufacturer', 'model', 'model_id'):
                value = row.get(field)
                if isinstance(value, str) and 0 < len(value) <= 128 and value.isprintable() and value.strip():
                    model[field] = value.strip()
            if model:
                common['model_basis'] = {**model, 'source': source}
        relations = defaultdict(list)
        base_size = None

        def add(anchor_id, edge):
            nonlocal remaining, base_size
            if anchor_id not in relations:
                if base_size is None:
                    base_size = _physical_json_size(common) + 2
                    if base_size > remaining:
                        raise _PhysicalInventoryLimit
                    for tag in sorted(set(direct_labels)):
                        label = {'id': tag, 'name': known_labels.get(tag, tag)}
                        base_size += _physical_json_size(label) + 2
                        if base_size > remaining:
                            raise _PhysicalInventoryLimit
                        common['direct_labels'].append(label)
                remaining -= base_size
            remaining -= _physical_json_size(edge) + 2
            if remaining < 0:
                raise _PhysicalInventoryLimit
            relations[anchor_id].append(edge)

        def direct_kind(anchor_id, label_id):
            key = None if is_device else _identity_key(row)
            if states is not None and label_id in confirmed[anchor_id]:
                if is_device or (key is not None and identities is not None and identities[key] == 1 and not common['disabled']):
                    return 'native_membership'
                return 'unresolved_label_context'
            return 'label_context'

        for anchor_id in by_area.get(area_id, ()):
            add(anchor_id, {'kind': 'area_location',
                            'source': 'ha_device_registry' if inherited_location else source})
        for kind, labels, registry in (
                ('label_context', direct_labels, source),
                ('inherited_label_context', inherited, 'ha_device_registry')):
            for label_id in sorted(set(labels)):
                for anchor_id in by_label.get(label_id, ()):
                    add(anchor_id, {'kind': direct_kind(anchor_id, label_id) if kind == 'label_context' else kind,
                                    'source': registry, 'label_id': label_id})
        if states is not None and device_id:
            for anchor_id in sorted(device_memberships[device_id]):
                add(anchor_id, {'kind': 'device_part', 'source': 'ha_entity_registry'})
        for anchor_id, edges in relations.items():
            projected: dict[str, object] = dict(common, relations=edges)
            member = any(e['kind'] == 'native_membership' for e in edges)
            if states is not None and is_device and member and not common['disabled']:
                device_memberships[ident].add(anchor_id)
            if states is not None and not is_device:
                key = _identity_key(row)
                part = (any(e['kind'] == 'device_part' for e in edges) and key is not None
                        and identities is not None and identities[key] == 1 and not common['disabled'])
                if member or part:
                    record = states.get(ident)
                    reading = _current_reading(record, temperature_unit)
                    field = 'reading' if member else 'device_part_reading'
                    status = 'reading_status' if member else 'device_part_reading_status'
                    extra = {field: reading, status: _reading_status(record, reading)}
                    projected.update(extra)
                    remaining -= _physical_json_size(extra) + 2
                if remaining < 0:
                    raise _PhysicalInventoryLimit
            inventories[anchor_id]['devices' if is_device else 'entities'].append(projected)

    for row in sorted(devices, key=lambda row: row['id']):
        attach(row, is_device=True)
    for row in sorted(catalog, key=lambda row: row['entity_id']):
        if row.get('in_registry') and _object_type(row['entity_id']) not in NATIVE_TYPES:
            attach(row, is_device=False)


def _reading_status(record, reading):
    if record is None:
        return 'missing'
    state = reading.get('state')
    if state in ('unknown', 'unavailable'):
        return state
    return 'reported' if reading else 'unsupported'


def _current_reading(record, temperature_unit):
    row = record or {}
    attrs = row.get('attributes', {})
    domain = row.get('entity_id', '').partition('.')[0]
    reading = {}
    state = row.get('state')
    absent = ('unknown', 'unavailable')
    if domain == 'sensor':
        kind, unit = attrs.get('device_class'), attrs.get('unit_of_measurement')
        contract = SENSOR_READINGS.get(kind) if isinstance(kind, str) else None
        if contract is None or unit not in contract[0]:
            return {'state': state} if state in absent else {}
        _, low, high = contract
        numeric = (isinstance(state, str) and NUMERIC_STATE.fullmatch(state)
                   and low <= float(state) <= high)
        return {'state': state, 'device_class': kind, 'unit': unit} if numeric or state in absent else {}
    if state in absent:
        return {'state': state}
    if domain in ('input_number', 'number'):
        if not isinstance(state, str) or not NUMERIC_STATE.fullmatch(state):
            return {}
        unit = attrs.get('unit_of_measurement')
        return ({'state': state, 'unit': unit} if isinstance(unit, str) and 0 < len(unit) <= 24 and unit.isprintable()
                else {'state': state})
    if state not in DOMAIN_STATES.get(domain, ()):
        return {}
    reading['state'] = state
    unit = attrs.get('temperature_unit', temperature_unit)
    if domain == 'climate' and unit in ('°C', '°F'):
        reading['temperature_unit'] = unit
        for key in ('temperature', 'current_temperature'):
            value = attrs.get(key)
            if type(value) in (float, int) and -300 <= value <= 1000 and isfinite(value):
                reading[key] = value
    return reading


def text_or_none(value):
    return value if isinstance(value, str) and value.strip() else None


def project_inventory(catalog, areas, saved, *, source_status, source_at, organization=None,
                      current_states=None, temperature_unit=None,
                      labels=(), devices=(), require_registered_saved_labels=False, periodic_max_age=None):
    """Project existing evidence; optional cadence (seconds) is keyed by stable registry identity.

    Stock has no admitted cadence policy. Never derive it from a sensor's name,
    device/state class or the time since its last event.
    """
    result = {'source': 'home_assistant_entity_registry:habitus_zone', 'source_status': source_status,
              'observed_at': source_at, 'total': None, 'counts': None, 'items': [], 'native_objects': []}
    if current_states is not None:
        result['attention'] = {'status': source_status, 'items': []}
    if source_status != 'current':
        return result
    anchor_ids = {r['entity_id'] for r in catalog if ANCHOR_LABEL in r.get('labels', ())}
    by_id = defaultdict(list)
    current_by_identity = {}
    identities = Counter()
    for row in catalog:
        by_id[row['entity_id']].append(row)
        # Count disabled and untagged rows too: ambiguity cannot be filtered away.
        if (key := _identity_key(row)) is not None:
            identities[key] += 1
            current_by_identity[key] = row

    def confirms(saved_identity, *, allow_rename=False):
        key = _stable_key(saved_identity)
        if key is None or identities[key] != 1:
            return None
        row = current_by_identity[key]
        eid = row['entity_id']
        if (len(by_id[eid]) == 1 and not row.get('disabled')
                and (allow_rename or eid == saved_identity['entity_id'])):
            return row
        return None

    def edge(kind, role, target):
        source = 'saved_organization+ha_registry' if kind == 'organization_role' else 'saved_structure+ha_registry'
        return {'kind': kind, 'role': role, 'target': target,
                'object_type': _object_type(target), 'source': source}

    areas = {area['area_id']: area for area in areas}
    profiles = defaultdict(list)
    exclusive_claims = Counter()
    registered_label_ids = {row['label_id'] for row in labels}
    for zone, profile in saved:
        label = profile.get('label_id')
        if (label and label != ANCHOR_LABEL
                and (not require_registered_saved_labels or label in registered_label_ids)):
            profiles[label].append((zone, profile))
        # An orphaned label does not release a saved exclusive link.
        for role in ('light_group', 'sound_player'):
            link = profile.get('ha_links', {}).get(role)
            if link and (key := _stable_key(link['identity'])) is not None:
                exclusive_claims[key] += 1
    claims = Counter(label for eid in anchor_ids for label in
                     {label for r in by_id[eid] for label in r.get('labels', ()) if label in profiles})
    counts = dict.fromkeys(('bound', 'open', 'ambiguous', 'unreadable'), 0)
    saved_labels_by_anchor = {}
    saved_members_by_anchor = {}
    mismatched_anchors = {}
    for eid in sorted(anchor_ids):
        row = by_id[eid][0]
        key = _identity_key(row)
        area = areas.get(row.get('area_id'), {})
        anchor_tags = set(row.get('labels', ())) - {ANCHOR_LABEL}
        candidates = [(z, p) for label in sorted(anchor_tags) for z, p in profiles[label]]
        item = {'anchor_id': eid, 'name': row.get('name') or eid, 'area_id': area.get('area_id'), 'area_name': area.get('name'),
                'floor_id': area.get('floor_id'), 'edges': []}
        if len(by_id[eid]) != 1 or (key is not None and identities[key] > 1):
            status, reason = 'ambiguous', 'duplicate_registry_identity'
        elif (key is None or row.get('disabled') or not eid.startswith('binary_sensor.') or
              row.get('device_class') not in ('occupancy', 'presence')):
            status, reason = 'unreadable', 'invalid_anchor_role_or_identity'
        elif len(candidates) > 1 or any(claims[label] > 1 for label in anchor_tags):
            status, reason = 'ambiguous', 'multiple_anchor_or_saved_claims'
        elif not candidates:
            status, reason = 'open', 'saved_zone_label_not_confirmed'
        else:
            zone, profile = candidates[0]
            anchor_members = [m for m in profile.get('members', {}).values() if ANCHOR_ROLE in m.get('roles', ())]
            if len(anchor_members) > 1:
                status, reason = 'ambiguous', 'multiple_saved_anchors'
            elif not anchor_members:
                status, reason = 'open', 'saved_anchor_role_missing'
            elif not same_identity(anchor_members[0]['identity'], row):
                status, reason = 'unreadable', 'saved_anchor_identity_mismatch'
                mismatched_anchors[eid] = anchor_members[0]['identity']
            else:
                status, reason = 'bound', 'saved_label_and_anchor_confirmed'
                saved_labels_by_anchor[eid] = profile['label_id']
                saved_members_by_anchor[eid] = profile.get('members', {})
                item.update(zone_id=zone['zone_id'], revision=zone['revision'], name=zone['name'])
                item['edges'].append(edge('confirmed_role', ANCHOR_ROLE, eid))
                gaps = 0
                missing_minutes = False
                # Use only explicit saved roles and links, never discover causality from names.
                for kind, rows in (('confirmed_member', profile.get('members', {})),
                                   ('configured_reference', profile.get('ha_links', {}))):
                    for role_or_id, saved_row in sorted(rows.items()):
                        if kind == 'confirmed_member' and ANCHOR_ROLE in saved_row.get('roles', ()):
                            continue
                        target = saved_row['identity']['entity_id']
                        # The shutdown reference is only displayed here, never invoked.
                        current = confirms(saved_row['identity'], allow_rename=(
                            kind == 'configured_reference' and role_or_id == 'shutdown_script'))
                        if current is None or (kind == 'configured_reference' and (
                                target != saved_row.get('entity_id') or
                                (role_or_id in ('light_group', 'sound_player')
                                 and exclusive_claims[_stable_key(saved_row['identity'])] > 1) or
                                target.split('.')[0] != HA_LINK_DOMAINS.get(role_or_id))):
                            gaps += 1
                            continue
                        if kind == 'confirmed_member' and profile['label_id'] not in (
                                set(current.get('labels', ())) | set(current.get('device_labels', ()))):
                            gaps += 1
                            continue
                        item['edges'].append(edge(kind, role_or_id if kind == 'configured_reference'
                                                  else ', '.join(saved_row['roles']), current['entity_id']))
                # A native functional role does not imply physical membership or a causal edge.
                for role, assignments in sorted((organization or {}).get(zone['zone_id'], {}).items()):
                    for saved_identity in assignments:
                        target = saved_identity['entity_id']
                        current = confirms(saved_identity, allow_rename=True)
                        if role not in ROLES or target.split('.')[0] not in ROLES[role][1] or current is None:
                            gaps += 1
                            missing_minutes |= role == 'presence_duration'
                            continue
                        item['edges'].append(edge('organization_role', ROLES[role][0], current['entity_id']))
                item['unconfirmed_saved_references'] = gaps
                if gaps == 1 and missing_minutes:
                    item['only_duration_unconfirmed'] = True
        item.update(status=status, reason=reason)
        item['native_anchor_valid'] = reason not in ('invalid_anchor_role_or_identity', 'duplicate_registry_identity')
        counts[status] += 1
        result['items'].append(item)
    result.update(total=len(anchor_ids), counts=counts)
    try:
        result['native_objects'] = _native_inventory(catalog, areas, result['items'], labels, identities,
                                                     states=current_states)
    except _AreaLabelLimit:
        if current_states is not None:
            result['attention']['status'] = 'limit_exceeded'
        return dict(result, source_status='limit_exceeded', total=None, counts=None, items=[])
    except _NativeObjectLimit:
        result['native_objects_status'] = 'limit_exceeded'
    if current_states is not None:
        result['native_readings'] = True
    try:
        _attach_physical_inventory(result['items'], catalog, devices,
                                   {row['label_id']: text_or_none(row.get('name')) or row['label_id'] for row in labels},
                                   states=current_states, identities=identities, temperature_unit=temperature_unit)
    except _PhysicalInventoryLimit:
        for item in result['items']:
            item['physical_inventory'] = {'status': 'limit_exceeded', 'devices': [], 'entities': []}
    if current_states is not None:
        # Count membership edges, not labels, registry context, or duplicate references.
        rule_counts = Counter((edge['anchor_id'], row['object_type'])
                              for row in result['native_objects']
                              for edge in {link['anchor_id']: link for link in row['zone_links']
                                           if link['kind'] == 'native_membership'}.values())
        objects_by_anchor = defaultdict(list)
        for obj in result['native_objects']:
            for anchor in {edge['anchor_id'] for edge in obj['zone_links']
                           if edge['kind'] in ('native_membership', 'unresolved_label_context')}:
                objects_by_anchor[anchor].append(obj)
        for item in result['items']:
            item['membership_reconciliation'] = reconcile_memberships(
                item, objects_by_anchor[item['anchor_id']], result.get('native_objects_status') != 'limit_exceeded')
            if item['native_anchor_valid'] and any(tag['status'] == 'confirmed' for tag in item['area_labels']):
                record = current_states.get(item['anchor_id'])
                reading = _current_reading(record, temperature_unit)
                item['anchor_reading'] = reading
                item['anchor_reading_status'] = _reading_status(record, reading)
            physical = item['physical_inventory']
            physical_ok = physical['status'] == 'current'
            rules_ok = result.get('native_objects_status') != 'limit_exceeded'
            coverage: dict[str, str | int | None] = {
                'status': 'current' if physical_ok and rules_ok else 'limit_exceeded'}
            for cls in ('devices', 'entities'):
                coverage[cls] = (sum(any(edge['kind'] == 'native_membership' for edge in row['relations'])
                                     for row in physical[cls]) if physical_ok else None)
            for domain, cls in (('automation', 'automations'), ('script', 'scripts')):
                coverage[cls] = rule_counts[item['anchor_id'], domain] if rules_ok else None
            item['member_coverage'] = coverage
        for item in result['items']:
            if not item.get('covered_area_ids') or item['physical_inventory']['status'] != 'current':
                continue
            native = {row['id']: row['reading'] for row in item['physical_inventory']['entities'] if 'reading' in row}
            saved_label = saved_labels_by_anchor.get(item['anchor_id'])
            confirmed_labels = {tag['label_id'] for tag in item['area_labels'] if tag['status'] == 'confirmed'}
            targets = [edge['target'] for edge in item['edges'] if edge['kind'] == 'configured_reference'
                       and edge['role'] == 'illuminance_source' and edge['target'] in native
                       and saved_label in confirmed_labels]
            if not targets and not any(eid.startswith('light.') for eid in native):
                continue
            zone = item['anchor_id']
            # The physical projection requires direct membership and a unique stable
            # identity; the configured edge proves the same entity's saved role.
            valid = [eid for eid in targets if native[eid].get('device_class') == 'illuminance']
            item['light_tile'] = project_light_tile(zone,
                bindings=[MetricBinding('illuminance', zone, eid) for eid in valid],
                readings=[MetricReading(zone, eid, 'sensor', native[eid].get('unit'), native[eid].get('state'))
                          for eid in valid])
        observed_at = report_time(source_at) if periodic_max_age else None

        def entity_issues(entries):
            for entry in entries:
                eid = entry['id']
                current = by_id[eid]
                key = _identity_key(current[0]) if len(current) == 1 else None
                kinds = {edge['kind'] for edge in entry['relations']}
                if 'native_membership' not in kinds and 'unresolved_label_context' not in kinds:
                    continue
                if len(current) > 1 or (key is not None and identities[key] > 1):
                    yield eid, ('binding_ambiguous', False)
                elif 'native_membership' not in kinds:
                    if not entry['disabled']:
                        yield eid, ('binding_missing', False)
                else:
                    reason = state_issue(current_states.get(eid), entry['reading'],
                                         periodic_max_age.get(key) if periodic_max_age else None, observed_at)
                    if reason is not None:
                        yield eid, (reason, True)

        def saved_gap(original, native_members):
            key = _stable_key(original)
            if identities[key] > 1:
                return 'binding_ambiguous'
            if key in current_by_identity:
                current = current_by_identity[key]
                eid = current['entity_id']
                if len(by_id[eid]) > 1:
                    return 'binding_ambiguous'
                if not current.get('disabled') and eid in native_members:
                    return None
            occupants = by_id.get(original['entity_id'], ())
            if len(occupants) > 1:
                return 'binding_ambiguous'
            occupant_key = _identity_key(occupants[0]) if occupants else None
            if occupant_key is not None and identities[occupant_key] > 1:
                return 'binding_ambiguous'
            if key is not None and not identities[key] and occupant_key is not None:
                return 'identity_replaced'
            return 'binding_missing'

        def saved_issues(zone):
            anchor = zone['anchor_id']
            label = saved_labels_by_anchor.get(anchor)
            if not any(tag['status'] == 'confirmed' and tag['label_id'] == label for tag in zone['area_labels']):
                return
            saved_members = saved_members_by_anchor.get(anchor, {})
            if not saved_members:
                return
            admitted = {edge['target'] for edge in zone['edges'] if edge['kind'] == 'confirmed_member'}
            admitted.update(entry['id'] for entry in zone['physical_inventory']['entities']
                            if any(edge['kind'] == 'native_membership' for edge in entry['relations']))
            for member in saved_members.values():
                if ANCHOR_ROLE in member.get('roles', ()):
                    continue
                original = member['identity']
                eid = original['entity_id']
                if _object_type(eid) in NATIVE_TYPES:
                    continue
                if (reason := saved_gap(original, admitted)) is not None:
                    yield eid, (reason, False)

        result['attention'] = project_attention(result['items'], entity_issues=entity_issues, saved_issues=saved_issues,
            anchor_issues={eid: saved_gap(original, ()) for eid, original in mismatched_anchors.items()})
    return result

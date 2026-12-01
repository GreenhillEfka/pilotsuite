"""Read-only reconciliation of HA's explicit zone anchors with saved PilotSuite roles."""
from collections import Counter, defaultdict

from .organization import ROLES, same_identity
from .zone_structure import HA_LINK_DOMAINS

ANCHOR_LABEL = 'habitus_zone'
ANCHOR_ROLE = 'Habitus Zone'
NATIVE_TYPES = frozenset(('automation', 'scene', 'script'))
PHYSICAL_INVENTORY_BUDGET = 2 * 1024 * 1024


class _PhysicalInventoryLimit(Exception):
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


def _native_inventory(catalog, areas, items, labels, identities):
    known = {row['label_id']: row for row in labels}
    area_tags = {aid: sorted(set(area.get('labels', ())) - {ANCHOR_LABEL}) for aid, area in areas.items()}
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

    def describe(tag):
        label = known.get(tag)
        owners = claims.get(tag, ())
        # A label shared with even an unanchored area is not an unambiguous zone label.
        status = ('missing' if label is None else 'other' if not owners else
                  'ambiguous' if area_claims[tag] != 1 or len(owners) != 1 or not owners[0]['native_anchor_valid']
                  else 'confirmed')
        return {'label_id': tag, 'name': (label or {}).get('name') or tag, 'status': status}

    for item in items:
        item['area_labels'] = [dict(describe(tag), source='ha_area_registry',
                                    description=known.get(tag, {}).get('description'))
                               for tag in area_tags.get(item['area_id'], ())]

    def tagged_links(tags, kind, source):
        return [{'anchor_id': claims[tag['label_id']][0]['anchor_id'], 'kind': kind,
                 'source': source, 'label_id': tag['label_id']}
                for tag in tags if tag['status'] == 'confirmed']

    result = []
    for row in sorted(catalog, key=lambda r: r['entity_id']):
        eid = row['entity_id']
        kind = _object_type(eid)
        if kind not in NATIVE_TYPES:
            continue
        explicit = [describe(tag) for tag in sorted(set(row.get('labels', ())))]
        inherited = [describe(tag) for tag in sorted(set(row.get('device_labels', ())))]
        key = _identity_key(row)
        identity_gap = ('registry_missing' if not row.get('in_registry') else
                        'identity_missing' if explicit and key is None else
                        'identity_ambiguous' if explicit and identities[key] > 1 else None)
        if identity_gap:
            for tag in explicit:
                if tag['status'] == 'confirmed':
                    tag['status'] = 'unresolved'
        links = tagged_links(explicit, 'native_membership', 'ha_entity_registry')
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
                        links.append({'anchor_id': owner['anchor_id'], 'kind': 'unresolved_label_context',
                                      'source': 'ha_entity_registry', 'label_id': label_id})
        links.extend(tagged_links(inherited, 'device_label_inheritance', 'ha_device_registry'))
        area_id = row.get('area_id')
        inherited_area = bool(area_id and row.get('device_id') and not row.get('direct_area_id'))
        links.extend({'anchor_id': item['anchor_id'], 'kind': 'area_location',
                      'source': 'ha_device_registry' if inherited_area else 'ha_entity_registry',
                      'area_id': area_id} for item in locations.get(area_id, ()))
        result.append({'entity_id': eid, 'name': row.get('name') or eid, 'object_type': kind,
                       'status': status, 'disabled': bool(row.get('disabled')), 'area_id': area_id,
                       'area_name': areas.get(area_id, {}).get('name'), 'area_inherited': inherited_area,
                       'entity_labels': explicit, 'device_labels': inherited, 'zone_links': links})
    return result


def _attach_physical_inventory(items, catalog, devices, known_labels):
    by_area, by_label = defaultdict(list), defaultdict(list)
    area_label_owners = Counter(tag['label_id'] for item in items for tag in item['area_labels'])
    anchors_by_label = defaultdict(set)
    for row in catalog:
        if ANCHOR_LABEL in row.get('labels', ()):
            for tag in row['labels']:
                anchors_by_label[tag].add(row['entity_id'])
    for item in items:
        item['physical_inventory'] = {'status': 'current', 'devices': [], 'entities': []}
        if item['area_id']:
            by_area[item['area_id']].append(item['anchor_id'])
        for tag in item['area_labels']:
            label_id = tag['label_id']
            if (tag['status'] == 'confirmed' or (tag['status'] == 'ambiguous'
                    and area_label_owners[label_id] == 1 and item['native_anchor_valid']
                    and anchors_by_label[label_id] == {item['anchor_id']})):
                by_label[label_id].append(item['anchor_id'])
    inventories = {item['anchor_id']: item['physical_inventory'] for item in items}
    remaining = PHYSICAL_INVENTORY_BUDGET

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

        for anchor_id in by_area.get(area_id, ()):
            add(anchor_id, {'kind': 'area_location',
                            'source': 'ha_device_registry' if inherited_location else source})
        for kind, labels, registry in (
                ('label_context', direct_labels, source),
                ('inherited_label_context', inherited, 'ha_device_registry')):
            for label_id in sorted(set(labels)):
                for anchor_id in by_label.get(label_id, ()):
                    add(anchor_id, {'kind': kind, 'source': registry, 'label_id': label_id})
        for anchor_id, edges in relations.items():
            inventories[anchor_id]['devices' if is_device else 'entities'].append(dict(common, relations=edges))

    for row in sorted(devices, key=lambda row: row['id']):
        attach(row, is_device=True)
    for row in sorted(catalog, key=lambda row: row['entity_id']):
        if row.get('in_registry') and _object_type(row['entity_id']) not in NATIVE_TYPES:
            attach(row, is_device=False)


def text_or_none(value):
    return value if isinstance(value, str) and value.strip() else None


def project_inventory(catalog, areas, saved, *, source_status, source_at, organization=None,
                      labels=(), devices=(), require_registered_saved_labels=False):
    result = {'source': 'home_assistant_entity_registry:habitus_zone', 'source_status': source_status,
              'observed_at': source_at, 'total': None, 'counts': None, 'items': [], 'native_objects': []}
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
            else:
                status, reason = 'bound', 'saved_label_and_anchor_confirmed'
                item.update(zone_id=zone['zone_id'], revision=zone['revision'], name=zone['name'])
                item['edges'].append(edge('confirmed_role', ANCHOR_ROLE, eid))
                gaps = 0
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
                            continue
                        item['edges'].append(edge('organization_role', ROLES[role][0], current['entity_id']))
                item['unconfirmed_saved_references'] = gaps
        item.update(status=status, reason=reason)
        item['native_anchor_valid'] = reason not in ('invalid_anchor_role_or_identity', 'duplicate_registry_identity')
        counts[status] += 1
        result['items'].append(item)
    result.update(total=len(anchor_ids), counts=counts,
                  native_objects=_native_inventory(catalog, areas, result['items'], labels, identities))
    try:
        _attach_physical_inventory(result['items'], catalog, devices,
                                   {row['label_id']: text_or_none(row.get('name')) or row['label_id'] for row in labels})
    except _PhysicalInventoryLimit:
        for item in result['items']:
            item['physical_inventory'] = {'status': 'limit_exceeded', 'devices': [], 'entities': []}
    return result

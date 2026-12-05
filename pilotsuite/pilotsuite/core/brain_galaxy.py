"""Minimized, internal Brain read from the admitted native Habitus projection."""
from collections import Counter
from datetime import datetime
from hashlib import sha256


def _key(kind, identity):
    return sha256(f'brain-{kind}-v1\0{identity}'.encode()).hexdigest()


def _reported(row, observed_at):
    value = row.get('last_reported')
    if isinstance(value, str) and len(value) <= 64:
        try:
            stamp = datetime.fromisoformat(value)
            if stamp.utcoffset() is not None and stamp <= observed_at:
                return value
        except ValueError:
            pass
    return None


def _direct(row):
    return any(edge['kind'] == 'native_membership' for edge in row['relations'])


def _groups(members, entities, states):
    budget = 2000
    for eid, group in members.items():
        # Core's group integration reports member selectors in entity_id. An arbitrary
        # entity/template with a same-named attribute is not a group source.
        if entities[eid].get('platform') != 'group':
            continue
        values = states.get(eid, {}).get('attributes', {}).get('entity_id')
        if not isinstance(values, (list, tuple)) or len(values) > 250:
            group['group_incomplete'] = True
            continue
        budget -= len(values)
        if budget < 0:
            return False
        seen = set()
        for value in values:
            if not isinstance(value, str) or value not in members or value == eid:
                group['group_incomplete'] = True
                continue
            if value not in seen:
                seen.add(value)
                member = members[value]
                group.setdefault('groups', []).append({'kind':'member', 'name':member['name']})
                member.setdefault('groups', []).append({'kind':'member_of', 'name':group['name']})
    return True


def project_galaxy(inventory, snapshot, observed_at):
    """Use Core entry ids (not names/slots/tuples) for bookmark continuity."""
    entities = {row['entity_id']: row for row in snapshot['entities']}
    states = {row['entity_id']: row for row in snapshot['states']}
    devices = {row['id']: row for row in snapshot['devices']}
    core_ids = {eid: identity for eid, row in entities.items()
                if isinstance(identity := row.get('id'), str) and 0 < len(identity) <= 128 and identity.isprintable()}
    counts = Counter(core_ids.values())
    keys = {eid: _key('entity', value) for eid, value in core_ids.items() if counts[value] == 1}
    read_at = datetime.fromisoformat(observed_at)
    zones = []
    omitted = 0
    for zone in inventory['items']:
        anchor = zone['anchor_id']
        if (anchor not in keys or not zone['native_anchor_valid']
                or not any(tag['status'] == 'confirmed' for tag in zone['area_labels'])):
            omitted += 1
            continue
        physical = zone['physical_inventory']
        if physical['status'] != 'current':
            return {'source_status':'limit_exceeded', 'zones':[]}
        grouped, members = {}, {}
        skipped = 0
        for row in physical['entities']:
            eid = row['id']
            if row['disabled'] or not _direct(row):
                continue
            if eid not in keys:
                skipped += 1
                continue
            native = entities[eid]
            device = devices.get(row['device_id']) if isinstance(row['device_id'], str) else None
            if not device or device.get('disabled_by') is not None or native.get('device_id') != device['id']:
                device = None
            device_key = _key('device', device['id']) if device else 'unassigned'
            if device_key not in grouped:
                name = (device.get('name_by_user') or device.get('name')) if device else None
                grouped[device_key] = {'key':device_key, 'name':name if isinstance(name, str) and name.strip() else
                                       ('Unbenanntes HA-Gerät' if device else 'Ohne bestätigtes HA-Gerät'),
                                       'entities': [], 'confirmed_device':device is not None}
            member = {'key':keys[eid], 'name':row['name'], 'entity_id':eid,
                      'reading':row['reading'], 'last_reported':_reported(states.get(eid, {}), read_at)}
            grouped[device_key]['entities'].append(member)
            members[eid] = member
        if not _groups(members, entities, states):
            for member in members.values():
                member.pop('groups', None)
                member.pop('group_incomplete', None)
                member['group_incomplete'] = True
        zones.append({'key':keys[anchor], 'anchor':anchor, 'name':zone['name'], 'devices':list(grouped.values()),
                      'rules':[row['entity_id'] for row in inventory.get('native_objects', [])
                               if row['object_type'] in ('automation', 'script') and not row['disabled']
                               and any(edge['anchor_id'] == anchor and edge['kind'] == 'native_membership'
                                       for edge in row['zone_links'])],
                      'unverified_entity_count':skipped})
    return {'source_status':'current', 'observed_at':observed_at, 'zones':zones, 'unverified_zone_count':omitted}


def galaxy_member(inventory, snapshot, anchor, zone_key, member_key):
    projection = project_galaxy(inventory, snapshot, inventory['observed_at'])
    for zone in projection['zones']:
        if zone['key'] == zone_key and zone['anchor'] == anchor:
            return next((member['entity_id'] for device in zone['devices'] for member in device['entities']
                         if member['key'] == member_key), None)
    return None

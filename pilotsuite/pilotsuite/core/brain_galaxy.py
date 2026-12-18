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
    objects_complete = inventory.get('native_objects_status') != 'limit_exceeded'
    native_by_anchor = {}
    for native_object in inventory.get('native_objects', ()):
        for edge in native_object['zone_links']:
            if edge['kind'] in ('native_membership', 'unresolved_label_context'):
                native_by_anchor.setdefault(edge['anchor_id'], {})[native_object['entity_id']] = native_object
    for zone in inventory['items']:
        anchor = zone['anchor_id']
        if anchor not in keys or not zone['native_anchor_valid']:
            omitted += 1
            continue
        if not any(tag['status'] == 'confirmed' for tag in zone['area_labels']):
            # The explicit native anchor is a fact even when its members are not.
            # Display the anchor without promoting ordinary labels or area location.
            record = states.get(anchor, {})
            reading = record.get('state')
            signal = {'key':keys[anchor], 'name':zone['name'], 'entity_id':anchor,
                      'domain':'binary_sensor', 'roles':[{'role':'Zonenanker', 'kind':'confirmed_role'}],
                      'membership_source':'ha_registry_anchor',
                      'reading':{'state':reading} if reading in ('on','off') else {},
                      'last_reported':_reported(record, read_at)}
            zones.append({'key':keys[anchor], 'anchor':anchor, 'name':zone['name'],
                          'devices':[{'key':'anchor', 'name':'Nativer Habitus-Zonenanker',
                                      'entities':[signal], 'confirmed_device':False}],
                          'rules':[], 'scenes':[], 'native_assignments':[], 'configured_references':[],
                          'coverage':{'status':'anchor_only', 'profile_status':zone['status'],
                                      'confirmed_entity_count':1, 'unresolved_member_count':None,
                                      'unresolved_reference_count':None, 'confirmed_native_object_count':None,
                                      'unresolved_native_object_count':None},
                          'unverified_entity_count':None})
            continue
        physical = zone['physical_inventory']
        if physical['status'] != 'current':
            return {'source_status':'limit_exceeded', 'zones':[]}
        grouped, members = {}, {}
        skipped = 0
        unresolved_members = set()
        roles_by_id = {}
        for edge in zone.get('edges', ()):
            if edge['kind'] in ('confirmed_role', 'confirmed_member', 'configured_reference', 'organization_role'):
                roles_by_id.setdefault(edge['target'], []).append({'role': edge['role'], 'kind': edge['kind']})
        for row in physical['entities']:
            eid = row['id']
            if row['disabled'] or not _direct(row):
                if any(edge['kind'] == 'unresolved_label_context' for edge in row['relations']):
                    unresolved_members.add(eid)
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
                      'domain':eid.split('.', 1)[0], 'roles':roles_by_id.get(eid, []),
                      'membership_source':'ha_entity_registry', 'reading':row['reading'], 'last_reported':_reported(states.get(eid, {}), read_at)}
            if row.get('native_review') is True and member['domain'] in ('light', 'switch', 'fan', 'media_player'):
                member['live_output'] = True
            grouped[device_key]['entities'].append(member)
            members[eid] = member
        if not _groups(members, entities, states):
            for member in members.values():
                member.pop('groups', None)
                member.pop('group_incomplete', None)
                member['group_incomplete'] = True
        native = native_by_anchor.get(anchor, {})
        confirmed = {eid: obj for eid, obj in native.items()
                     if any(edge['anchor_id'] == anchor and edge['kind'] == 'native_membership'
                            for edge in obj['zone_links'])}
        missing_roles = zone.get('unconfirmed_saved_references', 0)
        assignments = [{'entity_id':eid, 'object_type':obj['object_type'], 'disabled':obj['disabled'],
                        'source':'ha_entity_registry', 'status':'confirmed' if eid in confirmed else 'unresolved'}
                       for eid, obj in sorted(native.items())]
        coverage_status = ('limit_exceeded' if not objects_complete else
                           'unresolved' if skipped or unresolved_members or missing_roles or
                           len(native) != len(confirmed) or zone['status'] != 'bound' else 'current')
        zones.append({'key':keys[anchor], 'anchor':anchor, 'name':zone['name'], 'devices':list(grouped.values()),
                      'rules':[eid for eid, obj in confirmed.items()
                               if obj['object_type'] in ('automation', 'script') and not obj['disabled']],
                      'scenes':[eid for eid, obj in confirmed.items()
                                if obj['object_type'] == 'scene' and not obj['disabled']],
                      'native_assignments':assignments,
                      'configured_references':[{'entity_id':eid, 'roles':roles}
                                               for eid, roles in sorted(roles_by_id.items())],
                      'coverage':{'status':coverage_status, 'profile_status':zone['status'],
                                  'confirmed_entity_count':len(members),
                                  'unresolved_member_count':len(unresolved_members),
                                  'unresolved_reference_count':missing_roles,
                                  'confirmed_native_object_count':len(confirmed) if objects_complete else None,
                                  'unresolved_native_object_count':len(native)-len(confirmed) if objects_complete else None},
                      'unverified_entity_count':skipped})
    return {'source_status':'current', 'observed_at':observed_at, 'zones':zones, 'unverified_zone_count':omitted}



def galaxy_member(inventory, snapshot, anchor, zone_key, member_key):
    projection = project_galaxy(inventory, snapshot, inventory['observed_at'])
    for zone in projection['zones']:
        if zone['key'] == zone_key and zone['anchor'] == anchor and zone['coverage']['status'] != 'anchor_only':
            return next((member['entity_id'] for device in zone['devices'] for member in device['entities']
                         if member['key'] == member_key), None)
    return None


def cross_zone_references(projection, galaxy, source_key):
    """Fixed references only: zone links describe rule structure, never a run."""
    if galaxy.get('source_status') != 'current':
        return []
    owners, names = {}, {}
    for zone in galaxy['zones']:
        key = zone['key']
        names[key] = zone['name']
        if zone['coverage']['status'] == 'anchor_only':
            continue
        for device in zone['devices']:
            for member in device['entities']:
                owners.setdefault(member['entity_id'], set()).add(key)
    results = set()
    for step in projection['steps']:
        for ref in step['references']:
            if (ref['kind'] != 'entity' or ref['resolution'] != 'registered'
                    or ref.get('form') != 'fixed' or ref['role'] not in ('trigger', 'condition', 'target')):
                continue
            keys = owners.get(ref.get('id'), set())
            if len(keys) == 1:
                key, = keys
                if key != source_key:
                    results.add((key, ref['role']))
    return [{'zone':key, 'name':names[key], 'role':role} for key,role in sorted(results)[:64]]

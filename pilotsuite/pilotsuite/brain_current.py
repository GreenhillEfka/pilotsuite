"""One current, explicitly selected Habitus illuminance reading for Atlas SDK/1."""
from datetime import UTC, datetime, timedelta
from hashlib import sha256
import json
import re


PROVIDER = 'pilotsuite.current-habitus'
SCOPE = re.compile(r'(hz_[0-9a-f]{32}):([1-9][0-9]{0,15})')
SOURCE = 'home_assistant_entity_registry:habitus_zone'
MAX_READ_AGE = timedelta(seconds=60)


def _json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n').encode('utf-8')


def _direct_labels(row, source):
    return {edge['label_id'] for edge in row['relations'] if edge.get('kind') == 'native_membership'
            and edge.get('source') == source and edge.get('label_id')}


def confirmed_saved_label(zone, saved_profiles):
    pins = [profile.get('label_id') for stored, profile in saved_profiles
            if stored.get('zone_id') == zone['zone_id'] and stored.get('revision') == zone['revision']]
    if len(pins) == 1 and pins[0] and any(tag['status'] == 'confirmed' and tag['label_id'] == pins[0]
                                         for tag in zone['area_labels']):
        return pins[0]
    return None


def project_current_habitus(inventory, scope, *, now, saved_profiles):
    """Consume only the existing current inventory projection; no collection or writes."""
    def hold(reason):
        return {'status': 'hold', 'reason': reason}

    match = SCOPE.fullmatch(scope)
    if not match:
        return hold('invalid_zone_scope')
    zone_id, expected_revision = match.groups()
    if not inventory or (inventory.get('source') != SOURCE or
                         inventory.get('source_status') != 'current' or inventory.get('native_readings') is not True):
        return hold('inventory_unavailable')
    try:
        read_at = datetime.fromisoformat(inventory['observed_at'])
        if read_at.utcoffset() is None or not timedelta(0) <= now - read_at <= MAX_READ_AGE:
            return hold('inventory_read_not_current')
        read_at = read_at.astimezone(UTC)
    except (TypeError, ValueError, KeyError, OverflowError):
        return hold('inventory_read_not_current')
    zones = [row for row in inventory['items'] if row.get('zone_id') == zone_id and row.get('status') == 'bound']
    if len(zones) != 1:
        return hold('zone_binding_unconfirmed')
    zone = zones[0]
    revision = zone.get('revision')
    if type(revision) is not int or revision != int(expected_revision):
        return hold('zone_binding_unconfirmed')
    saved_label = confirmed_saved_label(zone, saved_profiles)
    if saved_label is None:
        return hold('zone_binding_unconfirmed')
    roles = [edge['target'] for edge in zone['edges'] if edge.get('kind') == 'configured_reference'
             and edge.get('role') == 'illuminance_source']
    physical = zone.get('physical_inventory', {})
    if len(roles) != 1 or physical.get('status') != 'current':
        return hold('sensor_binding_unconfirmed')
    members = [row for row in physical['entities'] if row['id'] == roles[0] and not row.get('disabled') and
               saved_label in _direct_labels(row, 'ha_entity_registry')]
    if len(members) != 1:
        return hold('sensor_binding_unconfirmed')
    member = members[0]
    device_id = member.get('device_id')
    if not device_id:
        return hold('entity_device_registry_link_missing')
    devices = [row for row in physical['devices'] if row['id'] == device_id]
    if len(devices) != 1 or devices[0].get('disabled'):
        return hold('device_registry_entry_unconfirmed')
    if saved_label not in _direct_labels(devices[0], 'ha_device_registry'):
        return hold('direct_zone_device_binding_missing')
    reading = member.get('reading', {})
    value = reading.get('state')
    if (reading.get('device_class') != 'illuminance' or reading.get('unit') != 'lx' or
            not isinstance(value, str) or not re.fullmatch(r'[+]?\d{1,8}(?:\.\d{1,6})?', value, re.ASCII) or
            not 0 <= float(value) <= 1_000_000):
        return hold('sensor_reading_unavailable')

    # Opaque graph identifiers change when the local scope or binding revision changes.
    tag = sha256(scope.encode()).hexdigest()[:32]
    source = f'{PROVIDER}.source.{tag}'
    group = f'{PROVIDER}.group.{tag}'
    zone_node, device, sensor = (f'{PROVIDER}.node.{tag}-{role}' for role in ('zone', 'device', 'sensor'))
    # This is read time, NOT the measurement time or proof that a sensor transmitted recently.
    observed = read_at.isoformat(timespec='seconds')
    quote = (f'{value} lx · Quelle: Home-Assistant-Zustand · Lesestand: {observed} · Messzeitpunkt nicht belegt. '
             'Zone→Gerät: direktes bestätigtes Zonenlabel im Geräte-Registry. '
             'Gerät→Entität: Geräteverweis im Entitäts-Registry, gegen Geräte-Registry und gespeicherte Sensorrolle geprüft.')
    raw = (quote + '\n').encode()
    pin = sha256(raw).hexdigest()
    snapshot = _json_bytes(dict(schema='atlas-connector-snapshot/1', provider=PROVIDER,
        observedDate=read_at.date().isoformat(), groups=[dict(id=group, title='Aktueller Habitus-Ausschnitt', sourceRefs=[source])],
        nodes=[dict(id=node, title=label, kind=kind, groupId=group, sourceRefs=[source], boundary=boundary)
               for node, label, kind, boundary in (
                   (zone_node, 'Bestätigte Habitus-Zone', 'Zone', 'Keine Namen oder nativen Kennungen.'),
                   (device, 'Zugeordnetes Gerät', 'Gerät', 'Direktes Zonenlabel im Geräte-Registry.'),
                   (sensor, 'Beleuchtungsstärke', 'Sensor', quote))],
        edges=[{'id': f'{PROVIDER}.edge.{tag}-{relation}', 'from': start, 'to': end, 'type': relation,
                'scope': 'current', 'claim': claim, 'sourceRefs': [source]} for relation, start, end, claim in (
                    ('contains_device', zone_node, device, 'Direktes bestätigtes Zonenlabel im HA-Geräte-Registry.'),
                    ('device_exposes_entity', device, sensor, 'Geräteverweis im HA-Entitäts-Registry mit eindeutigem Geräte-Registry-Eintrag.'))],
        sources=[dict(id=source, sha256=pin, locator='1', name='current-reading.txt', anchor='Aktueller Lesebeleg')]))
    snapshot_pin = sha256(snapshot).hexdigest()
    manifest = _json_bytes(dict(contract='atlas-connector-manifest/1', provider=PROVIDER, snapshot_sha256=snapshot_pin))
    return {'status': 'prepared', 'snapshot_sha256': snapshot_pin, 'snapshot': snapshot.decode(),
            'manifest': manifest.decode(), 'originals': {pin: raw.decode()}}

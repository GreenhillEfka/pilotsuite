"""Device grouping for an already authorized, read-only zone projection."""


def project_devices(entity_ids, registry_lookup, device_lookup):
    devices, standalone = {}, []
    for entity in sorted(set(entity_ids)):
        row = registry_lookup(entity)
        if not row or row.entity_id != entity or getattr(row, 'disabled', False) or getattr(row, 'hidden_by', None):
            continue
        device_id = getattr(row, 'device_id', None)
        device = device_lookup(device_id) if device_id else None
        if not device or device.id != device_id or getattr(device, 'disabled_by', None):
            standalone.append(entity)
            continue
        label = getattr(device, 'name_by_user', None) or getattr(device, 'name', None) or entity
        label = label if isinstance(label, str) else entity
        devices.setdefault(device_id, {'id':device_id,'name':label[:128],'entities':[]})['entities'].append(entity)
    return {'devices':sorted(devices.values(),key=lambda row:(row['name'].casefold(),row['id'])),
            'standalone':standalone}


def project_players(anchor, registry, area_lookup, device_lookup, valid_label, can_read, *, domain='media_player'):
    """Only direct entity and area labels with an unambiguous zone owner."""
    owners = {}
    for row in registry:
        if row.domain != 'binary_sensor' or 'habitus_zone' not in row.labels:
            continue
        area = area_lookup(row.area_id) if row.area_id else None
        for tag in ((row.labels & area.labels) - {'habitus_zone'}) if area else ():
            if valid_label(tag):
                owners.setdefault(tag, set()).add(row.entity_id)
    players = []
    for row in registry:
        if row.domain != domain or row.disabled or row.hidden_by or not can_read(row.entity_id):
            continue
        device = device_lookup(row.device_id) if row.device_id else None
        area_id = row.area_id or getattr(device, 'area_id', None)
        area = area_lookup(area_id) if area_id else None
        tags = (row.labels | area.labels) & owners.keys() if area else set()
        if len(tags) != 1:
            continue
        tag, = tags
        if tag in row.labels and tag in area.labels and owners[tag] == {anchor}:
            players.append(row.entity_id)
    return sorted(set(players))[:16]


MANUAL_LIGHTING_LABEL = 'pilotsuite_manual_lighting'


def project_manual_lighting(anchor, registry, area_lookup, valid_label, can_read, zone_members):
    """Project a manually labeled, unique helper and its exact native zone lights."""
    rows = list(registry)
    owner = next((row for row in rows if row.entity_id == anchor), None)
    if not owner or owner.domain != 'binary_sensor' or 'habitus_zone' not in owner.labels:
        return None
    area = area_lookup(owner.area_id) if owner.area_id else None
    if not area or not valid_label(MANUAL_LIGHTING_LABEL):
        return None
    tags = {tag for tag in owner.labels & area.labels
            if tag not in {'habitus_zone', MANUAL_LIGHTING_LABEL} and valid_label(tag)}
    if len(tags) != 1:
        return None
    tag = next(iter(tags))
    if any(row.entity_id != anchor and row.domain == 'binary_sensor' and
           {'habitus_zone', tag} <= row.labels for row in rows):
        return None

    def marked(row):
        return {MANUAL_LIGHTING_LABEL, tag} <= row.labels

    def available(row):
        return not row.disabled and not row.hidden_by and can_read(row.entity_id)

    helpers = [row for row in rows if row.domain == 'input_boolean' and marked(row)]
    if len(helpers) != 1 or not available(helpers[0]):
        return None
    targets = sorted({row.entity_id for row in rows if row.domain == 'light' and marked(row) and
                      row.entity_id in zone_members and available(row)})
    if not targets or len(targets) > 128:
        return None
    return {'helper':helpers[0].entity_id,'targets':targets}

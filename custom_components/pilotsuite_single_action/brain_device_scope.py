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


def project_player_domains(anchor, registry, area_lookup, device_lookup, valid_label, can_read, *, domains):
    """One request-local zone ownership scan for the distinct requested device domains."""
    owners = {}
    for row in registry:
        if row.domain != 'binary_sensor' or 'habitus_zone' not in row.labels:
            continue
        area = area_lookup(row.area_id) if row.area_id else None
        for tag in ((row.labels & area.labels) - {'habitus_zone'}) if area else ():
            if valid_label(tag):
                owners.setdefault(tag, set()).add(row.entity_id)
    players = {domain: [] for domain in domains}
    for row in registry:
        if row.domain not in players or row.disabled or row.hidden_by or not can_read(row.entity_id):
            continue
        device = device_lookup(row.device_id) if row.device_id else None
        area_id = row.area_id or getattr(device, 'area_id', None)
        area = area_lookup(area_id) if area_id else None
        tags = (row.labels | area.labels) & owners.keys() if area else set()
        if len(tags) != 1:
            continue
        tag, = tags
        if tag in row.labels and tag in area.labels and owners[tag] == {anchor}:
            players[row.domain].append(row.entity_id)
    return {domain: sorted(set(entities))[:16] for domain, entities in players.items()}


def project_players(anchor, registry, area_lookup, device_lookup, valid_label, can_read, *, domain='media_player'):
    """Independent single-domain scope read; no cached identity or authority."""
    return project_player_domains(anchor, registry, area_lookup, device_lookup, valid_label, can_read,
                                  domains=(domain,))[domain]

def camera_membership_keys(anchor, entity, registry_lookup, area_lookup, device_lookup, valid_label):
    """Exact dependencies of an already authorized camera projection; no grants."""
    owner, camera = registry_lookup(anchor), registry_lookup(entity)
    if not owner or not camera or owner.entity_id != anchor or camera.entity_id != entity:
        return None
    device = device_lookup(camera.device_id) if camera.device_id else None
    camera_area_id = camera.area_id or getattr(device, 'area_id', None)
    if not owner.area_id or not camera_area_id:
        return None
    owner_area, camera_area = area_lookup(owner.area_id), area_lookup(camera_area_id)
    if not owner_area or not camera_area or 'habitus_zone' not in owner.labels:
        return None
    tags = {tag for tag in owner.labels & owner_area.labels & camera.labels & camera_area.labels
            if tag != 'habitus_zone' and valid_label(tag)}
    if len(tags) != 1:
        return None
    zone_tag, = tags
    registry_ids = [getattr(owner, 'id', None), getattr(camera, 'id', None)]
    device_ids = [camera.device_id] if not camera.area_id and camera.device_id else []
    values = [*registry_ids, owner.area_id, camera_area_id, *device_ids, zone_tag]
    if any(not isinstance(value, str) or not value or len(value) > 128 for value in values):
        return None
    return {'schema': 'pilotsuite/camera-watch/1', 'entity_ids': sorted([anchor, entity]),
            'registry_ids': sorted(registry_ids), 'area_ids': sorted({owner.area_id, camera_area_id}),
            'device_ids': device_ids, 'label_ids': sorted({'habitus_zone', zone_tag})}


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


def project_manual_control(mapping, *, anchor, zone_members, can_read, can_control, resolve):
    """Optional current direct helper identity; explicitly not a grant."""
    if not mapping:return None
    helper=mapping['helper']
    result=dict(mapping)
    if helper not in zone_members or not can_read(helper) or not can_control(helper):return result
    found=resolve(anchor,helper)
    if not found:return result
    binding,state=found
    if (getattr(binding,'member_id',None)!=helper or getattr(binding,'zone_id',None)!=anchor
            or getattr(state,'entity_id',None)!=helper or state.state not in ('on','off')
            or state.attributes.get('restored') or state.attributes.get('assumed_state')):return result
    import re
    if not isinstance(binding.revision,str) or not re.fullmatch(r'[a-f0-9]{64}',binding.revision):return result
    result['control']={'revision':binding.revision,'value':state.state,'reported':state.last_updated.isoformat()}
    return result

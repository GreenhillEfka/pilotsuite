"""Device grouping for an already authorized, read-only zone projection."""

import re


def _registry_id(value):
    return isinstance(value, str) and re.fullmatch(r'[0-9a-f]{32}', value) is not None


def _attach_gateways(ordered, via, ambiguous):
    """Only a direct hop between two visible groups. Never look up a parent."""
    visible = {row['id'] for row in ordered[:128]
               if len(row['entities']) <= 128 and row['id'] not in ambiguous}
    for row in ordered[:128]:
        source = row['id']
        if source not in visible or via.get(source) not in visible:
            continue
        # Reject self, cycles and paths into cycles, without exporting the path.
        seen = set()
        hop = source
        while hop in via and hop not in seen:
            seen.add(hop)
            hop = via.get(hop)
        if hop not in seen:
            row['via_device_id'] = via[source]


def project_devices(entity_ids, registry_lookup, device_lookup):
    devices, standalone = {}, []
    via, owners, ambiguous = {}, {}, set()
    admitted = sorted(set(entity_ids))
    for entity in admitted:
        row = registry_lookup(entity)
        if not row or row.entity_id != entity or getattr(row, 'disabled', False) or getattr(row, 'hidden_by', None):
            continue
        device_id = getattr(row, 'device_id', None)
        device = device_lookup(device_id) if device_id else None
        if not device or device.id != device_id or getattr(device, 'disabled_by', None):
            standalone.append(entity)
            if device_id and len(admitted) <= 768:
                ambiguous.add(device_id)
            continue
        label = getattr(device, 'name_by_user', None) or getattr(device, 'name', None) or entity
        label = label if isinstance(label, str) else entity
        devices.setdefault(device_id, {'id':device_id,'name':label[:128],'entities':[]})['entities'].append(entity)

        # Reuse only this actor's already admitted rows and the same registry reads.
        if len(admitted) > 768:  # Same total ceiling as restrict_device_original_identities.
            continue
        identity = getattr(row, 'id', None)
        target = getattr(device, 'via_device_id', None)
        if (not _registry_id(device_id) or not _registry_id(identity)
                or getattr(row, 'disabled', None) is not False or getattr(device, 'entry_type', None) is not None
                or (target is not None and not _registry_id(target))):
            ambiguous.add(device_id)
            continue
        if identity in owners:
            ambiguous.update((owners[identity], device_id))
        owners[identity] = device_id
        if via.setdefault(device_id, target) != target:
            ambiguous.add(device_id)
    ordered = sorted(devices.values(), key=lambda row: (row['name'].casefold(), row['id']))
    if via:
        _attach_gateways(ordered, via, ambiguous)
    return {'devices': ordered, 'standalone': standalone}


def inherited_media_veto_tags(anchor, area_lookup, device_lookup, valid_label):
    """An inherited anchor area can contest exclusive media, never grant it.

    Include competing anchors even when unreadable. Only the anchor's own
    registered labels count, and only the veto stays in this request.
    """
    device = device_lookup(anchor.device_id)
    area_id = getattr(device, 'area_id', None)
    area = area_lookup(area_id) if area_id else None
    return {tag for tag in (anchor.labels & area.labels) - {'habitus_zone'}
            if valid_label(tag)} if area else set()


def project_player_domains(anchor, registry, area_lookup, device_lookup, valid_label, can_read, *, domains):
    """One request-local zone ownership scan for the distinct requested device domains."""
    owners = {}
    remote_owners = {}
    media_veto = set()
    for row in registry:
        if row.domain != 'binary_sensor' or 'habitus_zone' not in row.labels:
            continue
        if 'media_player' in domains and not row.area_id and row.device_id:
            media_veto.update(inherited_media_veto_tags(row, area_lookup, device_lookup, valid_label))
        if 'remote' in domains:
            for tag in row.labels-{'habitus_zone'}:
                if valid_label(tag):remote_owners.setdefault(tag,set()).add(row.entity_id)
        area = area_lookup(row.area_id) if row.area_id else None
        for tag in ((row.labels & area.labels) - {'habitus_zone'}) if area else ():
            if valid_label(tag):
                owners.setdefault(tag, set()).add(row.entity_id)
    players = {domain: [] for domain in domains}
    contested = set()
    for row in registry:
        if row.domain not in players or row.disabled or row.hidden_by or not can_read(row.entity_id):
            continue
        device = device_lookup(row.device_id) if row.device_id else None
        area_id = row.area_id or getattr(device, 'area_id', None)
        area = area_lookup(area_id) if area_id else None
        # A remote belongs to an explicitly tagged physical device or directly
        # tagged original entity. The device label is not inferred from the
        # player; both sources of explicit membership must agree. Keep the
        # existing media_player/camera admission unchanged.
        membership=row.labels
        if row.domain=='remote':
            if (not device or device.id!=row.device_id or device.disabled_by or
                    device.area_id not in (None,area_id) or 'habitus_zone' in (row.labels | device.labels)):
                continue
            membership=row.labels | device.labels
        tags = (membership | area.labels) & (remote_owners if row.domain=='remote' else owners).keys() if area else set()
        if len(tags) != 1:
            continue
        tag, = tags
        if (tag in membership and tag in area.labels and owners.get(tag)=={anchor} and
                (row.domain!='remote' or remote_owners.get(tag)=={anchor})):
            players[row.domain].append(row.entity_id)
            if row.domain == 'media_player' and media_veto and media_veto.intersection(row.labels | area.labels):
                contested.add(row.entity_id)
    # Veto after the existing bound so a seventeenth player cannot gain commands.
    result = {domain: sorted(set(entities))[:16] for domain, entities in players.items()}
    if contested:
        result['media_player'] = [entity for entity in result['media_player'] if entity not in contested]
    return result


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


def project_direct_helper_original_identities(anchor, owner_registry_id, members, membership, claims):
    """Only direct exclusive helper identities already admitted by Core.

    Claims are (entity, registry_id) captured from the *same* successful
    current inventory binding, not a second registry read or action grant.
    Missing/ambiguous membership or duplicate identities are withheld.
    """
    import re
    from collections import Counter
    result={'schema':'pilotsuite/helper-original-identities/1','anchor':anchor,'owner_registry_id':None,'items':[]}
    if (not isinstance(anchor,str) or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,128}',anchor)
            or not isinstance(owner_registry_id,str) or not re.fullmatch(r'[0-9a-f]{32}',owner_registry_id)
            or not isinstance(members,list) or len(members)>128 or not isinstance(membership,dict)
            or membership.get('truncated') is not False or not isinstance(membership.get('items'),list)
            or len(membership['items'])>512 or not isinstance(claims,list) or len(claims)>128):
        return result
    result['owner_registry_id']=owner_registry_id
    members_count=Counter(row.get('entity') for row in members if isinstance(row,dict) and isinstance(row.get('entity'),str))
    direct={}
    for row in membership['items']:
        if isinstance(row,dict) and isinstance(row.get('entity'),str):direct.setdefault(row['entity'],[]).append(row)
    valid=[]
    for claim in claims:
        if (not isinstance(claim,tuple) or len(claim)!=2 or not isinstance(claim[0],str)
                or not re.fullmatch(r'(?:input_boolean|input_number)\.[a-z0-9_]{1,128}',claim[0])
                or not isinstance(claim[1],str) or not re.fullmatch(r'[0-9a-f]{32}',claim[1])):
            continue
        valid.append(claim)
    entities=Counter(entity for entity,_ in valid);identities=Counter(identity for _,identity in valid)
    for entity,identity in sorted(valid):
        rows=direct.get(entity,[])
        if identity==owner_registry_id or members_count[entity]!=1 or entities[entity]!=1 or identities[identity]!=1 or len(rows)!=1:continue
        row=rows[0];tags=row.get('label_ids')
        if (row.get('relation')!='assignment' or not isinstance(tags,list) or len(tags)!=1
                or not isinstance(tags[0],str) or not re.fullmatch(r'[a-z0-9_]{1,128}',tags[0])):continue
        result['items'].append({'entity':entity,'registry_id':identity,'label_id':tags[0]})
    return result


def project_passive_timer_helpers(anchor, registry, areas, *, registry_lookup, valid_label,
                                  can_read, state_lookup, stock_timer_matches, identities_out=None):
    """Bounded current stock timer reports, not a control/member grant.

    Only explicit direct registry zone labels and the exact physical area
    participate. The future caller must provide a current authenticated
    read ACL and trusted loaded stock runtime identity check.
    """
    import re
    from collections import Counter
    from collections.abc import Mapping
    rows=list(registry); area_rows=list(areas)
    def registry_id(row):
        value=getattr(row,'id',None)
        return value if isinstance(value,str) and re.fullmatch(r'[a-f0-9]{32}',value) else None
    ids=Counter(getattr(row,'entity_id',None) for row in rows)
    registry_ids=Counter(registry_id(row) for row in rows)
    identities=Counter((getattr(row,'domain',None),getattr(row,'platform',None),getattr(row,'unique_id',None))
                       for row in rows)
    def admitted(row):
        return (registry_id(row) is not None and registry_ids[registry_id(row)]==1
                and ids[row.entity_id]==1 and registry_lookup(row.entity_id) is row
                and not row.disabled and not row.hidden_by
                and getattr(row,'entity_category',None) is None
                and isinstance(row.unique_id,str) and bool(row.unique_id)
                and identities[(row.domain,row.platform,row.unique_id)]==1)
    owners=[row for row in rows if row.entity_id==anchor]
    if (len(owners)!=1 or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,128}',anchor or '')
            or not valid_label('habitus_zone') or not can_read(anchor)):
        return None
    owner=owners[0]
    if not admitted(owner) or owner.domain!='binary_sensor' or 'habitus_zone' not in owner.labels:
        return None
    if not isinstance(owner.area_id,str) or not owner.area_id:return None
    owner_areas=[area for area in area_rows if area.id==owner.area_id]
    if len(owner_areas)!=1:return None
    owner_area=owner_areas[0]
    tags={tag for tag in owner.labels & owner_area.labels if tag!='habitus_zone' and valid_label(tag)}
    if len(tags)!=1:return None
    tag=next(iter(tags))
    # Count every registered area and every marked owner, even inaccessible
    # or unmarked foreign areas, before exposing a selected zone report.
    if [area.id for area in area_rows if tag in area.labels]!=[owner_area.id]:return None
    if any(row is not owner and 'habitus_zone' in row.labels and tag in row.labels for row in rows):return None
    foreign=set().union(*(area.labels for area in area_rows))-{'habitus_zone',tag}
    # If another marked owner has no exact physical area, its labels cannot
    # safely be treated as generic metadata or ignored.
    for other in rows:
        if other is owner or 'habitus_zone' not in other.labels:continue
        matches=[area for area in area_rows if area.id==other.area_id]
        direct=(other.labels & matches[0].labels)-{'habitus_zone'} if len(matches)==1 else set()
        if len(direct)!=1:foreign.update(other.labels-{'habitus_zone',tag})
    if owner.labels & foreign:return None
    if not all(valid_label(label) for label in owner.labels):return None
    items=[];identity_items=[]
    # Only existing admitted v1 rows can originate this optional identity.
    # An unrecognized identifier spelling does not change the v1 report.
    identity_scope=(identities_out is not None and isinstance(tag,str) and re.fullmatch(r'[a-z0-9_]{1,128}',tag)
                    and re.fullmatch(r'[a-zA-Z0-9_-]{1,128}',owner_area.id))
    for row in sorted(rows,key=lambda entry:entry.entity_id):
        if (row.domain!='timer' or row.platform!='timer' or not re.fullmatch(r'timer\.[a-z0-9_]{1,128}',row.entity_id)
                or row.area_id!=owner_area.id or tag not in row.labels or 'habitus_zone' in row.labels
                or row.labels & foreign or not all(valid_label(label) for label in row.labels)
                or not admitted(row) or not can_read(row.entity_id)):
            continue
        sample=state_lookup(row.entity_id)
        attrs=getattr(sample,'attributes',None)
        if (getattr(sample,'entity_id',None)!=row.entity_id or getattr(sample,'state',None) not in ('idle','active','paused')
                or not isinstance(attrs,Mapping) or any(key in attrs and attrs[key] is not False for key in ('restored','assumed_state'))
                or not stock_timer_matches(row,sample)):
            continue
        name=row.name or row.original_name or row.entity_id
        if not isinstance(name,str) or not name.strip():name=row.entity_id
        items.append({'entity':row.entity_id,'name':name[:128],'state':sample.state})
        if identity_scope:
            identity_items.append({'anchor':anchor,'entity':row.entity_id,'registry_id':registry_id(row),
                'owner_registry_id':registry_id(owner),'area_id':owner_area.id,'label_id':tag})
        if len(items)>32:break
    if identity_scope:
        identities_out.update(schema='pilotsuite/passive-timer-identities/1',anchor=anchor,
                              items=identity_items[:32],truncated=len(items)>32)
    return {'schema':'pilotsuite/passive-original-timers/1','anchor':anchor,'items':items[:32],'truncated':len(items)>32}


def project_device_original_identities(anchor, owner_visual_id, members, sensors, claims, *,
                                       registry_lookup, device_lookup, area_rows, valid_label,
                                       can_read, anchor_owners, entity_counts, registry_counts):
    """Direct ordinary device identities from the existing authorized listing.

    Claims are (entity, registry_id, device_id) captured at the already admitted
    state read. No new state read, action grant or physical-device discovery.
    Raw grouping is independently checked before this projection is returned.
    """
    import re
    from collections import Counter
    result={'schema':'pilotsuite/device-original-identities/1','anchor':anchor,'owner_registry_id':None,'items':[]}
    def exact(value,pattern):return isinstance(value,str) and re.fullmatch(pattern,value) is not None
    hex_id=r'[0-9a-f]{32}'
    entity_pattern=r'(?:light|switch|fan|sensor|binary_sensor)\.[a-z0-9_]{1,128}'
    tag_pattern=r'[a-z0-9_]{1,128}'
    if (not exact(anchor,r'binary_sensor\.[a-z0-9_]{1,128}') or not isinstance(members,list) or len(members)>128
            or not isinstance(sensors,dict) or sensors.get('truncated') is not False
            or not isinstance(sensors.get('items'),list) or len(sensors['items'])>512
            or not isinstance(claims,list) or len(claims)>640 or not can_read(anchor)):
        return result
    owner=registry_lookup(anchor)
    oid=getattr(owner,'id',None)
    def unique_row(row,entity,identity):
        return (row is not None and getattr(row,'entity_id',None)==entity and getattr(row,'id',None)==identity and exact(identity,hex_id)
                and entity_counts.get(entity)==1 and registry_counts.get(identity)==1
                and getattr(row,'disabled',None) is False and not getattr(row,'hidden_by',None))
    if (not unique_row(owner,anchor,oid) or owner_visual_id!='registry:'+oid
            or owner.domain!='binary_sensor' or not isinstance(owner.labels,(set,frozenset)) or 'habitus_zone' not in owner.labels
            or not valid_label('habitus_zone') or not isinstance(owner.area_id,str) or not owner.area_id):
        return result
    area_rows=list(area_rows)
    if len(area_rows)>512 or any(not isinstance(getattr(row,'id',None),str) or not isinstance(getattr(row,'labels',None),(set,frozenset)) for row in area_rows):return result
    areas=[row for row in area_rows if row.id==owner.area_id]
    if len(areas)!=1:return result
    area=areas[0]
    tags={tag for tag in owner.labels & area.labels if tag!='habitus_zone' and valid_label(tag)}
    if len(tags)!=1:return result
    tag=next(iter(tags))
    if (not exact(tag,tag_pattern) or anchor_owners.get(tag)!= {oid}
            or sum(tag in item.labels for item in area_rows)!=1):return result
    # Include every marked owner, even inaccessible/hidden/non-zone, and every
    # registered area which could carry a conflicting zone tag. An owner's
    # own non-area metadata does not by itself mark the owner as shared.
    area_tags=set().union(*(row.labels for row in area_rows))
    owner_foreign=({key for key,owners in anchor_owners.items() if owners-{oid}}|area_tags)-{'habitus_zone',tag}
    if owner_foreign & owner.labels:return result
    if owner.device_id:
        device=device_lookup(owner.device_id)
        if (not device or device.id!=owner.device_id or device.disabled_by or not isinstance(device.labels,(set,frozenset))
                or owner_foreign & device.labels or device.area_id not in (None,area.id)):return result
    foreign=(set(anchor_owners)|area_tags)-{'habitus_zone',tag}
    result['owner_registry_id']=oid
    def roster_counts(rows):
        return Counter(row.get('entity') for row in rows if isinstance(row,dict) and isinstance(row.get('entity'),str))
    members_count=roster_counts(members);sensor_count=roster_counts(sensors['items'])
    valid=[claim for claim in claims if isinstance(claim,tuple) and len(claim)==3 and
           exact(claim[0],entity_pattern) and exact(claim[1],hex_id) and exact(claim[2],hex_id)]
    claim_entities=Counter(entity for entity,_,_ in valid)
    claim_ids=Counter(identity for _,identity,_ in valid)
    for entity,identity,device_id in sorted(valid):
        domain=entity.partition('.')[0]
        if (identity==oid or claim_entities[entity]!=1 or claim_ids[identity]!=1
                or members_count[entity]+sensor_count[entity]!=1
                or (sensor_count if domain in ('sensor','binary_sensor') else members_count)[entity]!=1
                or not can_read(entity)):
            continue
        row=registry_lookup(entity)
        if (not unique_row(row,entity,identity) or row.domain!=domain or row.device_id!=device_id
                or getattr(row,'entity_category',None) is not None or not isinstance(row.labels,(set,frozenset))
                or tag not in row.labels or 'habitus_zone' in row.labels
                or not isinstance(getattr(row,'platform',None),str) or not row.platform
                or row.platform in ('group','template','switch_as_x','mqtt_template')):
            continue
        device=device_lookup(device_id)
        if (not device or device.id!=device_id or device.disabled_by or not isinstance(device.labels,(set,frozenset))
                or 'habitus_zone' in device.labels or foreign & (row.labels|device.labels)
                or (row.area_id or device.area_id)!=area.id
                or device.area_id not in (None,area.id)):
            continue
        result['items'].append({'entity':entity,'registry_id':identity,'device_id':device_id,'label_id':tag})
    return result


def restrict_device_original_identities(payload, grouping):
    """Require exact raw final device membership; never promote an indexed row.

    The current renderer exposes at most the first 128 groups and 128 entities
    per group. Overflows remain passive; repeated group/entity identities deny.
    """
    from collections import Counter
    result={**payload,'items':[]}
    devices=grouping.get('devices') if isinstance(grouping,dict) else None
    standalone=grouping.get('standalone') if isinstance(grouping,dict) else None
    if (not isinstance(devices,list) or len(devices)>768 or not isinstance(standalone,list) or len(standalone)>768
            or any(not isinstance(entity,str) for entity in standalone)):return result
    if any(not isinstance(row,dict) or not isinstance(row.get('id'),str) or not isinstance(row.get('entities'),list)
           or len(row['entities'])>768 or any(not isinstance(entity,str) for entity in row['entities']) for row in devices):
        return result
    if sum(len(row['entities']) for row in devices)+len(standalone)>768:return result
    groups=Counter(row['id'] for row in devices)
    occurrences=Counter(entity for row in devices for entity in row['entities']);occurrences.update(standalone)
    visible={row['id']:set(row['entities'][:128]) for row in devices[:128] if groups[row['id']]==1}
    result['items']=[row for row in payload['items'] if occurrences[row['entity']]==1 and
                     row['entity'] in visible.get(row['device_id'],())]
    return result

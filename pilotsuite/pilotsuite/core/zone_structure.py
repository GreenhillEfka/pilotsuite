"""HA labels describe membership; explicit selection authorizes analysis, not control."""
from .organization import PRESENCE_DEVICE_CLASSES, fingerprint, identity, same_identity
from .selections import InvalidSelection, SelectionConflict
from .zone_ontology import ROLES, display_role_suggestion

KEY = 'zone_structure'
SCHEMA = 'pilotsuite-zone-structure-v1'
MAX_MEMBERS = 500
PENDING_LABEL = '$new_zone_label'
HA_LINK_DOMAINS = {
    'light_group': 'light',
    'light_automation': 'input_boolean',
    'illuminance_source': 'sensor',
    'mood_scene': 'scene',
    'shutdown_script': 'script',
    'sound_player': 'media_player',
    'sound_presence': 'input_boolean',
    'sound_cloud_switch': 'switch',
    'sound_favorite': 'input_select',
    'sound_daytime_volume': 'input_boolean',
}


def _saved_ha_links(requested, catalog, previous, *, reviewed_links=None):
    """Record existing HA relationships with stable identities, without control rights."""
    if requested is None:
        return (previous or {}).get('ha_links', {})
    if not isinstance(requested, dict) or set(requested) - set(HA_LINK_DOMAINS):
        raise InvalidSelection('Unbekannte HA-Zonenverknüpfung')
    if requested.get('light_automation') and not requested.get('light_group'):
        raise InvalidSelection('Lichtfreigabe benötigt eine Lichtgruppe')
    if any(requested.get(kind) for kind in ('sound_presence', 'sound_cloud_switch',
                                            'sound_favorite', 'sound_daytime_volume')) and not requested.get('sound_player'):
        raise InvalidSelection('Sound-Cloud-Freigabe benötigt einen bestätigten Player')
    index = {row['entity_id']: row for row in catalog}
    previous_links = (previous or {}).get('ha_links', {})
    if reviewed_links is not None:
        changed = {kind for kind, eid in requested.items() if eid and previous_links.get(kind, {}).get('entity_id') != eid}
        if not isinstance(reviewed_links, dict) or set(reviewed_links) != changed:
            raise InvalidSelection('Vorschau und Modulzuordnungen stimmen nicht überein')
        for kind in changed:
            eid = requested[kind]
            row = index.get(eid) if isinstance(eid, str) else None
            if (not row or not row.get('in_registry') or row.get('disabled') or
                    not row.get('platform') or not row.get('unique_id') or
                    reviewed_links[kind] != fingerprint(identity(row)) or
                    sum(same_identity(row, other) for other in catalog) != 1):
                raise SelectionConflict('Modul-Identität seit der Vorschau nicht mehr eindeutig: ' + kind)
    saved = {}
    for kind, domain in HA_LINK_DOMAINS.items():
        eid = requested.get(kind)
        if eid in ('', None):
            continue
        if not isinstance(eid, str) or not eid.startswith(domain + '.'):
            raise InvalidSelection('Ungültige HA-Zonenverknüpfung: ' + kind)
        row = index.get(eid)
        old = previous_links.get(kind)
        if old and old['entity_id'] == eid and (not row or not row.get('in_registry') or row.get('disabled')):
            saved[kind] = old
            continue
        if not row or not row.get('in_registry') or row.get('disabled') or not row.get('unique_id') or not row.get('platform'):
            raise InvalidSelection('Verknüpfte HA-Entität fehlt oder ist nicht stabil: ' + eid)
        if old and old['entity_id'] == eid and not same_identity(old['identity'], row):
            raise SelectionConflict('Verknüpfte HA-Entität wurde ersetzt: ' + eid)
        if (kind == 'illuminance_source' and (not old or old['entity_id'] != eid)
                and (row.get('device_class'), row.get('unit')) != ('illuminance', 'lx')):
            raise InvalidSelection('Beleuchtungsstärke benötigt eine bestätigte Lux-Quelle (lx).')
        saved[kind] = {'entity_id': eid, 'identity': identity(row)}
    return saved


def verify_structure(profile, labels, registry, devices, areas, area_ids, *, measurement_states=None):
    """Fresh structural readback; never presence or control acceptance."""
    members = (profile or {}).get('members', {})
    label_id = (profile or {}).get('label_id')
    names = {row['label_id']: row['name'] for row in labels}
    catalog = [{**row, 'in_registry': True, 'disabled': row.get('disabled_by') is not None,
                'device_labels': devices.get(row.get('device_id'), [])} for row in registry]
    index = {row['entity_id']: row for row in catalog}
    role_ids = {key: name for key, name in names.items() if name in ROLES}
    issues = []
    if not profile:
        issues.append('structure_not_saved')
    elif label_id not in names:
        issues.append('label_not_bound' if not label_id else 'label_missing')
    if not members:
        issues.append('no_members')
    needed = {role for member in members.values() for role in member['roles']}
    if any(sum(name == role for name in names.values()) != 1 for role in needed):
        issues.append('role_labels_ambiguous')
    missing_areas = sorted(set(area_ids) - {row['area_id'] for row in areas})
    if missing_areas:
        issues.append('areas_missing')
    actual = {eid for eid,row in index.items() if label_id and
              label_id in set(row.get('labels') or []) | set(row['device_labels'])}
    rows = []
    for ident in member_identities(profile, catalog):
        eid = ident['saved_entity_id']
        row = index.get(ident.get('entity_id'), {})
        device_roles = sorted({role_ids[key] for key in row.get('device_labels', []) if key in role_ids})
        observed_roles = sorted({role_ids[key] for key in (row.get('labels') or []) if key in role_ids} | set(device_roles))
        gaps = []
        if ident['status'] != 'bound':
            gaps.append(ident['status'])
        if eid not in actual:
            gaps.append('membership_missing')
        if observed_roles != sorted(members[eid]['roles']):
            gaps.append('roles_differ')
        rows.append({**ident, 'entity_id': eid, 'resolved_entity_id': ident.get('entity_id'),
                     'roles': members[eid]['roles'], 'ha_roles': observed_roles, 'device_roles': device_roles, 'issues': gaps,
                     'membership_source': 'entity' if label_id in (row.get('labels') or []) else
                     'device' if label_id and label_id in row.get('device_labels', []) else None})
    extra = sorted(actual - set(members))
    if extra:
        issues.append('extra_ha_members')
    from .organization import resolve
    ha_links = {}
    for kind, link in (profile or {}).get('ha_links', {}).items():
        found = resolve(link['identity'], catalog)
        status = found['status']
        if found.get('entity_id') and not found.get('in_registry'):
            status = 'identity_unresolved'
        elif found.get('disabled'):
            status = 'disabled'
        if kind == 'illuminance_source' and status == 'bound':
            state = (measurement_states or {}).get(found.get('entity_id'), {})
            attrs = state.get('attributes') if isinstance(state, dict) else None
            if (not isinstance(attrs, dict) or state.get('state') in (None, 'unknown', 'unavailable')
                    or (attrs.get('device_class'), attrs.get('unit_of_measurement')) != ('illuminance', 'lx')):
                status = 'measurement_basis_unconfirmed'
        if status != 'bound':
            issues.append('ha_link_unresolved')
        ha_links[kind] = {'saved_entity_id': link['entity_id'],
                          'resolved_entity_id': found.get('entity_id'), 'status': status}
    state = 'synchronized' if not issues and not any(r['issues'] for r in rows) else 'different'
    if not profile:
        state = 'unconfigured'
    return {'state': state, 'scope': 'zone_structure_only', 'issues': issues, 'members': rows,
            'extra_members': extra, 'missing_areas': missing_areas,
            'ha_links': ha_links, 'ha_links_control_accepted': False,
            'label_id': label_id, 'label_name': names.get(label_id),
            'areas': [row for row in areas if row['area_id'] in area_ids],
            'control_accepted': False, 'presence_accepted': False}


def label_catalog(labels, catalog):
    counts = {}
    for row in catalog:
        for label in set(row.get('labels', [])) | set(row.get('device_labels', [])):
            counts[label] = counts.get(label, 0) + 1
    return [{'label_id': row['label_id'], 'name': row.get('name') or row['label_id'],
             'member_count': counts.get(row['label_id'], 0)} for row in labels]


def label_members(label_id, labels, catalog):
    label = next((row for row in labels if row['label_id'] == label_id), None)
    if label is None:
        raise InvalidSelection('Das gewählte HA-Label existiert nicht mehr')
    role_names = {row['label_id']: row['name'] for row in labels if row.get('name') in ROLES}
    members = []
    for row in catalog:
        direct = label_id in row.get('labels', [])
        inherited = label_id in row.get('device_labels', [])
        if not direct and not inherited:
            continue
        members.append({**row, **display_role_suggestion(row), 'membership_source': 'entity' if direct else 'device',
                        'habitus_roles': sorted({role_names[key] for key in set(row.get('labels', [])) | set(row.get('device_labels', [])) if key in role_names}),
                        'device_habitus_roles': sorted({role_names[key] for key in row.get('device_labels', []) if key in role_names})})
    if len(members) > MAX_MEMBERS:
        raise InvalidSelection('Mehr als 500 Labelmitglieder; Label vor dem Import eingrenzen')
    return {'label_id': label_id, 'name': label['name'], 'members': members,
            'control_enabled': False, 'learning_changed': False}


def candidate_rows(catalog, area_ids, entity_ids, label_id=None):
    """Use direct/inherited areas from the shared catalog and explicit IDs."""
    areas, extras = set(area_ids), set(entity_ids)
    return (row for row in catalog
            if (row['area_id'] in areas or row['entity_id'] in extras)
            and (label_id is None or label_id in set(row.get('labels') or []) | set(row.get('device_labels') or [])))


def entity_assignment(zone, profile, catalog):
    """Read the saved selection, not the current set of candidate members."""
    extras = set(zone['extra_entity_ids'])
    # Only definitions without a structural selection use the legacy area scope.
    # An explicitly empty member selection is not a request to expand the area.
    rows = {row['entity_id']: row for row in candidate_rows(
        catalog, zone['area_ids'] if profile is None else (), extras)
        if row['in_registry'] and (not row['disabled'] or row['entity_id'] in extras)}
    assignments = {item['saved_entity_id']: item for item in member_identities(profile, catalog)}
    by_id = {row['entity_id']: row for row in catalog}
    items = []
    for eid in sorted(extras | rows.keys() | assignments.keys()):
        member = assignments.get(eid)
        if member is not None:
            # Never fall back to the old entity ID when its stable identity is lost.
            entity_id, name, status = member['entity_id'], member['name'], member['status']
        else:
            row = rows.get(eid)
            entity_id, name = (eid, row['name']) if row else (None, eid)
            status = 'missing' if row is None else 'disabled' if row['disabled'] else 'bound'
        observed = by_id[entity_id] if status in ('bound', 'renamed') else {}
        items.append({'saved_entity_id': eid, 'entity_id': entity_id, 'name': name, 'status': status,
                      'state': observed.get('state'), 'unit': observed.get('unit')})
    return {'source': 'legacy_area_scope' if profile is None else 'saved_selection',
            'basis': 'cached_home_assistant_snapshot', 'items': items}


def member_identities(profile, catalog):
    """Explain saved identities using the existing resolver; never migrate members."""
    from .organization import resolve
    result = []
    for eid, member in (profile or {}).get('members', {}).items():
        row = resolve(member['identity'], catalog)
        status = row['status']
        if row.get('entity_id') and not row.get('in_registry'):
            status = 'identity_unresolved'
        elif row.get('disabled'):
            status = 'disabled'
        result.append({**display_role_suggestion(row if status == 'bound' else {}), 'saved_entity_id':eid,
                       'entity_id':row.get('entity_id') if status != 'identity_unresolved' else None,
                       'name':row.get('name') or eid, 'status':status})
    return result


def setup_profile(payload, labels, catalog, previous=None):
    required = {'label_id', 'entity_ids', 'relevant_entity_ids'}
    if not isinstance(payload, dict) or not required <= set(payload) or set(payload) - required - {'roles', 'label_name', 'ha_links'}:
        raise InvalidSelection('Zonenlabel, Mitglieder und relevante Quellen erforderlich')
    label_id = payload['label_id']
    pending = label_id is None
    if pending:
        name = payload.get('label_name')
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 80 or any(ord(c) < 32 for c in name):
            raise InvalidSelection('Neuen Labelnamen mit 1–80 Zeichen angeben')
        name = name.strip()
        if name in ROLES or any(row['name'].casefold() == name.casefold() for row in labels):
            raise InvalidSelection('Dieser Labelname existiert bereits oder ist eine Habitus-Rolle; vorhandenes Label wählen')
    elif 'label_name' in payload or not isinstance(label_id, str) or label_id not in {row['label_id'] for row in labels}:
        raise InvalidSelection('Vorhandenes Zonenlabel wählen')
    role_names = {row['label_id']: row['name'] for row in labels if row.get('name') in ROLES}
    if label_id in role_names:
        raise InvalidSelection('Ein Habitus-Rollenlabel ist kein Zonenlabel')
    for key in ('entity_ids', 'relevant_entity_ids'):
        values = payload[key]
        if (not isinstance(values, list) or len(values) > MAX_MEMBERS
                or any(not isinstance(value, str) for value in values) or len(set(values)) != len(values)):
            raise InvalidSelection('Höchstens 500 unterschiedliche Entitäten wählen')
    if not set(payload['relevant_entity_ids']) <= set(payload['entity_ids']):
        raise InvalidSelection('Relevante Quellen müssen zur gewählten Zone gehören')
    index = {row['entity_id']: row for row in catalog}
    requested_roles = payload.get('roles', {})
    if not isinstance(requested_roles, dict) or not set(requested_roles) <= set(payload['entity_ids']):
        raise InvalidSelection('Rollen müssen zu ausgewählten Mitgliedern gehören')
    for roles in requested_roles.values():
        if (not isinstance(roles, list) or len(roles) > len(ROLES)
                or any(not isinstance(role, str) or role not in ROLES for role in roles)
                or len(set(roles)) != len(roles)):
            raise InvalidSelection('Unbekannte oder doppelte Habitus-Rolle')
    members = {}
    for eid in sorted(payload['entity_ids']):
        row = index.get(eid)
        saved = (previous or {}).get('members', {}).get(eid)
        if saved and (not row or not row.get('in_registry') or row.get('disabled')):
            if row and row.get('in_registry') and not same_identity(saved['identity'], row):
                raise SelectionConflict('Gespeicherte Identität wurde ersetzt: ' + eid)
            if eid in requested_roles and sorted(requested_roles[eid]) != saved['roles']:
                raise InvalidSelection('Rollen eines fehlenden Mitglieds erst nach Klärung ändern')
            members[eid] = saved
            continue
        if not row or row.get('disabled') or not row.get('in_registry') or not row.get('unique_id') or not row.get('platform'):
            raise InvalidSelection('Mitglied fehlt, ist deaktiviert oder nicht stabil identifizierbar: ' + eid)
        roles = sorted({role_names[key] for key in set(row.get('labels', [])) | set(row.get('device_labels', [])) if key in role_names})
        if eid in requested_roles:
            roles = requested_roles[eid]
            if (not isinstance(roles, list) or len(roles) > len(ROLES)
                    or any(not isinstance(role, str) or role not in ROLES for role in roles)
                    or len(set(roles)) != len(roles)):
                raise InvalidSelection('Unbekannte oder doppelte Habitus-Rolle')
            roles = sorted(roles)
        if 'Habitus Zone' in roles and (not eid.startswith('binary_sensor.') or row.get('device_class') not in PRESENCE_DEVICE_CLASSES):
            raise InvalidSelection('Zonenanker muss ein Anwesenheits-Binärsensor sein')
        members[eid] = {'identity': identity(row), 'roles': roles}
    anchors = [eid for eid, member in members.items() if 'Habitus Zone' in member['roles']]
    if len(anchors) > 1:
        raise InvalidSelection('Mehrere Zonenanker gefunden; zuerst den öffentlichen Status klären')
    if set(anchors) & set(payload['relevant_entity_ids']):
        raise InvalidSelection('Der Zonenanker ist ein Ausgang, keine unabhängige Präsenzquelle')
    links = _saved_ha_links(payload.get('ha_links'), catalog, previous)
    return {'schema': SCHEMA, 'label_id': label_id, 'members': members, **({'label_name': name} if pending else {}),
            **({'ha_links': links} if links else {})}


def saved_structure_conflicts(setup, previous, other_structures):
    """Pure save constraints, with the owning zone and slot of each disagreement."""
    for other_id, other in other_structures:
        same_label = (other.get('label_id') == setup['label_id'] if setup['label_id'] else
                      bool(other.get('label_name')) and other['label_name'].casefold() == setup['label_name'].casefold())
        if same_label:
            yield other_id, ('label_id',), 'Dieses Zonenlabel ist bereits mit einer anderen Zone verbunden'
        for kind in ('light_group', 'sound_player'):
            linked = other.get('ha_links', {}).get(kind)
            chosen = setup.get('ha_links', {}).get(kind)
            if linked and chosen and same_identity(linked['identity'], chosen['identity']):
                yield other_id, ('ha_links', kind), 'Diese HA-Steuerung ist bereits einer anderen Zone zugeordnet: ' + chosen['entity_id']
    if previous and previous['label_id'] is not None and previous['label_id'] != setup['label_id']:
        yield None, ('label_id',), 'Die Zone ist bereits mit einem anderen Label verbunden; Umstellung gesondert prüfen'
    for eid, member in setup['members'].items():
        old_member = (previous or {}).get('members', {}).get(eid)
        if old_member and old_member['identity'] != member['identity']:
            yield None, ('members', eid), 'Mitglied wurde ersetzt; Identität vor erneuter Zuordnung klären: ' + eid


def connection_suggestions(config, catalog, relevant, *, fresh):
    """Propose known semantics, never infer helper purpose from similar names."""
    if not fresh:
        return {'assignments':{}, 'reason':'snapshot_unconfirmed', 'changed':False}
    structure = config.get(KEY) or {}
    saved = config.get('organization', {}).get('assignments', {})
    owned = set(((config.get('zone_presence_v2') or {}).get('package') or {}).get('entities', {}).values())
    items = {row['entity_id']:row for row in catalog}
    eligible = {}
    for eid, member in structure.get('members', {}).items():
        row = items.get(eid)
        if (row and eid not in owned and row.get('in_registry') and not row.get('disabled') and
                same_identity(member['identity'], row)):
            eligible[eid] = row
    anchors = [eid for eid,row in eligible.items() if 'Habitus Zone' in structure['members'][eid]['roles'] and
               eid.startswith('binary_sensor.') and row.get('device_class') in ('occupancy','presence')]
    input_ids = {row['entity_id'] for row in (config.get('zone_presence_v2') or {}).get('spec', {}).get('sources', [])}
    assignments = {}
    if len(anchors)==1 and anchors[0] not in input_ids and not saved.get('presence_output'):
        assignments['presence_output'] = anchors
    bound_outputs = {row['entity_id'] for role in ('presence_status','presence_output') for row in saved.get(role, [])}
    sources = sorted(eid for eid,row in eligible.items() if eid in relevant and eid not in anchors and eid not in bound_outputs and
                     eid.startswith('binary_sensor.') and not row.get('derived') and
                     row.get('device_class') in ('motion','occupancy','presence'))
    if sources and len(sources)<=20 and not saved.get('presence_sources'):
        assignments['presence_sources'] = sources
    return {'assignments':assignments, 'reason':'confirmed_zone_members', 'changed':False,
            'source_limit_exceeded':len(sources)>20,
            'preserved_roles':sorted(role for role in ('presence_output','presence_sources') if saved.get(role))}

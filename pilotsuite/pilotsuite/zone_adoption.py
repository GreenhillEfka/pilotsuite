"""PS-020: offline, read-only projection of the existing Habitus zone store."""
from __future__ import annotations

import argparse
from collections import defaultdict
from contextlib import closing
from hashlib import file_digest, sha256
import json
from pathlib import Path
import re
import sqlite3
from typing import Any

from .adoption_lighting import project_lighting, unique_object
from .core.organization import (ENTITY, PRESENCE_DEVICE_CLASSES, PRESENCE_OUTPUT_ROLES, ROLES,
                               SCHEMA as ORGANIZATION_SCHEMA, build_profile, identity, presence_evaluation_conflicts)
from .core.selections import InvalidSelection, SelectionConflict
from .core.zone_presence_store import KEY as PRESENCE_KEY
from .core.zone_scope import scope_membership
from .core.zone_structure import (HA_LINK_DOMAINS, KEY, SCHEMA as STRUCTURE_SCHEMA,
                                  saved_structure_conflicts, setup_profile)
from .core.zones import ZoneStore

SCHEMA = 'pilotsuite-zone-adoption-v1'
MANIFEST_SCHEMA = 'pilotsuite-adoption-manifest-v1'
ENTITY_FIELDS = ('entity_id', 'name', 'platform', 'unique_id', 'device_id', 'area_id', 'labels', 'device_labels')
INVENTORY_KEYS = ('habitus_zones', 'native_areas', 'devices', 'labels', 'entities',
                  'automations', 'helpers', 'scripts', 'scenes')
HELPER_DOMAINS = frozenset(('counter', 'input_boolean', 'input_button', 'input_datetime', 'input_number',
                            'input_select', 'input_text', 'schedule', 'timer'))
CONFLICT_REASONS = frozenset(('conflicting_explicit_bindings', 'identity_replaced', 'identity_ambiguous',
                              'registry_id_ambiguous', 'saved_reference_mismatch', 'saved_role_type_mismatch',
                              'member_destination_occupied', 'member_destination_contested',
                              'assignment_destination_collision', 'presence_source_output_collision',
                              'assignment_profile_rejected', 'assignment_profile_presence_collision',
                              'presence_evaluation_input_collision', 'presence_device_class_mismatch',
                              'member_anchor_relevance_collision', 'structure_profile_rejected',
                              'structure_profile_slot_changed', 'structure_profile_relevance_activated'))


def _identity_key(row):
    platform, uid = row.get('platform'), row.get('unique_id')
    if isinstance(platform, str) and platform and isinstance(uid, str) and uid:
        return row['entity_id'].partition('.')[0], platform, uid
    return None


def _entity_view(row):
    return {key: row[key] for key in ENTITY_FIELDS if key in row}


class RegistrySnapshot:
    def __init__(self, data, ha_instance):
        self.source = None
        self.reason = None
        self.by_id = defaultdict(list)
        self.by_key = defaultdict(list)
        self.objects = {}
        if data is None:
            self.reason = 'registry_unavailable'
            return
        if not isinstance(data, dict):
            raise ValueError('registry snapshot must be a JSON object')
        if data.get('ha_instance') != ha_instance:
            self.reason = 'registry_instance_mismatch'
        elif not isinstance(data.get('revision'), str) or not data['revision'].strip():
            self.reason = 'registry_revision_missing'
        else:
            self.source = {'kind': 'ha_registry_snapshot', 'instance': ha_instance, 'revision': data['revision']}
            if data.get('stale') is True:
                self.reason = 'registry_stale'
            elif data.get('complete') is not True:
                self.reason = 'registry_incomplete'
        if self.reason:
            return
        rows = data.get('entities')
        if not isinstance(rows, list) or any(not isinstance(r, dict) or not isinstance(r.get('entity_id'), str)
                                             or not ENTITY.fullmatch(r['entity_id']) for r in rows):
            raise ValueError('registry snapshot requires valid entity rows')
        for row in rows:
            if row.get('in_registry', True) is not True:
                continue
            self.by_id[row['entity_id']].append(row)
            if (key := _identity_key(row)) is not None:
                self.by_key[key].append(row)
        for collection, id_field in (('areas', 'area_id'), ('labels', 'label_id')):
            if collection not in data:
                continue
            index = defaultdict(list)
            values = data[collection]
            if not isinstance(values, list) or any(not isinstance(r, dict) or not isinstance(r.get(id_field), str)
                                                   or not r[id_field] for r in values):
                raise ValueError(f'invalid registry snapshot collection: {collection}')
            for row in values:
                index[row[id_field]].append({k: row[k] for k in (id_field, 'name') if k in row})
            self.objects[collection] = index

    def entity_binding(self, saved, identity, source, area_ids, conflicts=()):
        key = _identity_key(identity)
        eid = identity['entity_id']
        matches, old_id_rows = self.by_key.get(key, ()), self.by_id.get(eid, ())
        evidence = []
        found = None
        if conflicts:
            reason = 'conflicting_explicit_bindings'
        elif not key:
            reason = 'stable_identity_missing'
        elif self.reason:
            reason = self.reason
        elif len(matches) > 1:
            reason, evidence = 'identity_ambiguous', matches
        elif not matches:
            reason = ('registry_id_ambiguous' if len(old_id_rows) > 1 else
                      'identity_replaced' if old_id_rows and _identity_key(old_id_rows[0]) else
                      'registry_identity_missing' if old_id_rows else 'source_missing')
            evidence = old_id_rows
        else:
            row, = matches
            evidence = self.by_id[row['entity_id']]
            if len(evidence) != 1:
                reason = 'registry_id_ambiguous'
            elif row.get('disabled') or row.get('disabled_by') is not None:
                reason = 'disabled'
            elif row.get('state') in ('unknown', 'unavailable'):
                reason = 'unavailable'
            else:
                found, reason = row, None
        status = ('bound' if found['entity_id'] == eid else 'renamed') if found else 'open'
        result = _reference(saved, source, reason, _entity_view(found) if found else None, conflicts, status)
        result['registry_source'] = self.source
        if reason:
            result['observed'] = sorted((_entity_view(r) for r in evidence), key=lambda r: json.dumps(r, sort_keys=True))
            if key and not self.reason:
                result['candidates'] = self._candidates(eid, area_ids, matches)
        return result

    def _candidates(self, eid, area_ids, excluded):
        domain = eid.partition('.')[0]
        excluded_ids = {row['entity_id'] for row in excluded}
        candidates = []
        for candidate_id, rows in sorted(self.by_id.items()):
            if len(rows) != 1 or candidate_id in excluded_ids or candidate_id.partition('.')[0] != domain:
                continue
            row, = rows
            key = _identity_key(row)
            if (not key or len(self.by_key[key]) != 1 or row.get('disabled') or row.get('disabled_by') is not None
                    or row.get('state') in ('unknown', 'unavailable')):
                continue
            reasons = (['former_entity_id'] if candidate_id == eid else [])
            if row.get('area_id') in area_ids:
                reasons.append('zone_area')
            if reasons:
                candidates.append({**_entity_view(row), 'reasons': reasons})
            if len(candidates) == 10:
                break
        return candidates

    def native_binding(self, collection, saved, ref, source, conflicts=()):
        rows = self.objects.get(collection, {}).get(ref, ())
        reason = ('conflicting_explicit_bindings' if conflicts else
                  'label_not_bound' if ref is None else self.reason or
                  ('registry_collection_unavailable' if collection not in self.objects else
                   'registry_id_ambiguous' if len(rows) > 1 else 'source_missing' if not rows else None))
        result = _reference(saved, source, reason, rows[0] if not reason else None, conflicts)
        result['registry_source'] = self.source
        return result

    def label_observations(self, label_id):
        # Observation only: inheriting a label is not a structural role or assignment.
        observations = []
        for eid, rows in sorted(self.by_id.items()):
            if len(rows) != 1:
                continue
            row, = rows
            origins = [origin for field, origin in (('labels', 'entity'), ('device_labels', 'device'))
                       if label_id in (row.get(field) or ())]
            if origins:
                observations.append({'entity_id': eid, 'origins': origins})
        return observations


def _reference(saved, source, reason, resolved=None, conflicts=(), status='bound'):
    result = {'saved': saved, 'source': source, 'resolved': resolved if reason is None else None,
              'status': 'open' if reason else status, 'reason': reason, 'candidates': []}
    if conflicts:
        result['conflicts'] = list(conflicts)
    return result


def _locator(*parts):
    return '/' + '/'.join(str(part).replace('~', '~0').replace('/', '~1') for part in parts)


def _claims(records, structures):
    """Index only exclusivity rules backed by the zone structure contract."""
    claims = defaultdict(list)
    # Like the native save guard, include retained zone_context even if it
    # has no Habitus definition. Such rows do not become projected zones.
    for source, structure in structures.values():
        if label := structure.get('label_id'):
            claims['label', label].append({**source, 'locator': _locator('zone_context', KEY, 'label_id')})
        for role, link in structure.get('ha_links', {}).items():
            if role in ('light_group', 'sound_player') and (key := _identity_key(link['identity'])):
                claims['control', key].append({**source, 'locator': _locator('zone_context', KEY, 'ha_links', role)})
    for source, _, cfg, _ in records:
        for eid, member in cfg.get(KEY, {}).get('members', {}).items():
            if 'Habitus Zone' in member['roles']:
                locator = _locator('zone_context', KEY, 'members', eid)
                claims['anchor_slot', source['zone_id']].append({**source, 'locator': locator})
                if key := _identity_key(member['identity']):
                    claims['anchor_target', key].append({**source, 'locator': locator})
    return {key: refs for key, refs in claims.items() if len(refs) > 1}


def _zone_projection(record, registry, claims):
    source, definition, cfg, decisions = record
    zone_id = source['zone_id']
    structure = cfg.get(KEY)
    organization = cfg.get('organization')
    areas = definition['area_ids']

    def loc(*parts):
        return {**source, 'locator': _locator(*parts)}

    def entity(saved, identity, ref, conflicts=(), expected_id=None):
        if source['revision'] is None:
            return _reference(saved, ref, 'source_revision_missing', conflicts=conflicts)
        if expected_id is not None and expected_id != identity['entity_id']:
            return _reference(saved, ref, 'saved_reference_mismatch', conflicts=conflicts)
        return registry.entity_binding(saved, identity, ref, areas, conflicts)

    def native(collection, saved, identifier, ref, conflicts=()):
        if source['revision'] is None:
            return _reference(saved, ref, 'source_revision_missing', conflicts=conflicts)
        return registry.native_binding(collection, saved, identifier, ref, conflicts)

    def weak(saved, ref):
        return _reference(saved, ref, 'source_revision_missing' if source['revision'] is None else 'stable_identity_missing')

    label, members, links, functional = None, {}, {}, None
    label_observations = None
    if structure is not None:
        label_id = structure['label_id']
        label = native('labels', {k: structure[k] for k in ('label_id', 'label_name') if k in structure},
                       label_id, loc('zone_context', KEY, 'label_id'), claims.get(('label', label_id), ()))
        if label['status'] == 'bound':
            label_observations = registry.label_observations(label_id)
        for eid, member in structure['members'].items():
            conflicts = ()
            if 'Habitus Zone' in member['roles']:
                conflicts = claims.get(('anchor_slot', zone_id), ()) or claims.get(('anchor_target', _identity_key(member['identity'])), ())
            members[eid] = entity(member, member['identity'], loc('zone_context', KEY, 'members', eid), conflicts, eid)
        for role, link in structure.get('ha_links', {}).items():
            ref = loc('zone_context', KEY, 'ha_links', role)
            if HA_LINK_DOMAINS.get(role) != link['entity_id'].partition('.')[0]:
                links[role] = _reference(link, ref, 'saved_role_type_mismatch')
            else:
                conflicts = claims.get(('control', _identity_key(link['identity'])), ()) if role in ('light_group', 'sound_player') else ()
                links[role] = entity(link, link['identity'], ref, conflicts, link['entity_id'])
    if organization is not None:
        assignments = {}
        for role, rows in organization['assignments'].items():
            refs = [loc('zone_context', 'organization', 'assignments', role, i) for i in range(len(rows))]
            domains, limit = ROLES[role][1:]
            assignments[role] = [
                _reference(row, ref, 'conflicting_explicit_bindings', conflicts=refs) if len(rows) > limit else
                _reference(row, ref, 'saved_role_type_mismatch') if row['entity_id'].partition('.')[0] not in domains else
                entity(row, row, ref) for row, ref in zip(rows, refs)]
        functional = {'timing': organization['timing'], 'assignments': assignments}
    sensor_roles = {'main': {}, 'external': {}}
    for role, ids in cfg.get('roles', {}).items():
        group = 'external' if role == 'reference_temperature' else 'main'
        sensor_roles[group][role] = [weak(eid, loc('zone_context', 'roles', role, i)) for i, eid in enumerate(ids)]
    return {'key': [source['instance'], zone_id], 'definition': definition,
            'source': loc('habitus_zones', 'definition'),
            'structure_status': 'saved' if structure is not None else 'not_saved',
            'areas': [native('areas', area, area, loc('habitus_zones', 'definition', 'area_ids', i))
                      for i, area in enumerate(areas)],
            'extra_entities': [weak(eid, loc('habitus_zones', 'definition', 'extra_entity_ids', i))
                               for i, eid in enumerate(definition['extra_entity_ids'])],
            'label': label, 'label_observations': label_observations,
            'members': members, 'ha_links': links, 'organization': functional,
            'sensor_roles': sensor_roles,
            'relevance': {eid: weak(decision, loc('selections', eid)) for eid, decision in decisions.items()}}


def _manifest_issue(manifest, coverage, source_instance, ha_instance, registry):
    if not isinstance(manifest, dict) or manifest.get('schema') != MANIFEST_SCHEMA:
        return 'manifest_schema_unsupported'
    if manifest.get('read_scope') != 'full':
        return 'read_scope_restricted' if manifest.get('read_scope') == 'restricted' else 'read_scope_unverified'
    if manifest.get('source_instance') != source_instance:
        return 'source_instance_mismatch'
    if manifest.get('ha_instance') != ha_instance:
        return 'manifest_ha_instance_mismatch'
    counts = manifest.get('counts')
    if (not isinstance(counts, dict) or set(counts) != set(INVENTORY_KEYS)
            or any(type(n) is not int or n < 0 for n in counts.values())):
        return 'manifest_counts_incomplete'
    coverage['expected'] = counts
    if not isinstance(registry, dict):
        return 'registry_unavailable'
    if registry.get('ha_instance') != ha_instance:
        return 'registry_instance_mismatch'
    revision = manifest.get('registry_revision')
    if not isinstance(revision, str) or not revision.strip() or registry.get('revision') != revision:
        return 'registry_revision_mismatch'
    body = json.dumps(registry, sort_keys=True, separators=(',', ':')).encode()
    if manifest.get('registry_sha256') != sha256(body).hexdigest():
        return 'registry_digest_mismatch'
    if not isinstance(manifest.get('source_sha256'), str) or not re.fullmatch('[0-9a-f]{64}', manifest['source_sha256']):
        return 'source_digest_missing'
    return None


def _inventory(records, catalog, registry):
    if not {'areas', 'labels'}.issubset(catalog.objects) or 'devices' not in registry:
        return None, 'inventory_collection_missing'
    devices = registry['devices']
    if not isinstance(devices, list) or any(not isinstance(r, dict) or not isinstance(r.get('device_id'), str)
                                            or not r['device_id'] for r in devices):
        return None, 'inventory_collection_invalid'
    if len({r['device_id'] for r in devices}) != len(devices):
        return None, 'inventory_id_ambiguous'
    if any(len(rows) != 1 for index in (catalog.by_id, *catalog.objects.values()) for rows in index.values()):
        return None, 'inventory_id_ambiguous'
    entities = [_entity_view(rows[0]) for _, rows in sorted(catalog.by_id.items())]
    return {
        'habitus_zones': [{**source, 'name': definition['name']} for source, definition, _, _ in records],
        'native_areas': [rows[0] for _, rows in sorted(catalog.objects['areas'].items())],
        'devices': [{k: r[k] for k in ('device_id', 'name', 'area_id') if k in r}
                    for r in sorted(devices, key=lambda r: r['device_id'])],
        'labels': [rows[0] for _, rows in sorted(catalog.objects['labels'].items())],
        'entities': entities,
        **{kind: [r for r in entities if r['entity_id'].partition('.')[0] in domains]
           for kind, domains in (('automations', {'automation'}), ('helpers', HELPER_DOMAINS),
                                 ('scripts', {'script'}), ('scenes', {'scene'}))},
    }, None


def _blocked_refresh(ref, reason, peers=()):
    result = {**ref, 'status': 'open', 'reason': reason, 'resolved': None, 'observed': [ref['resolved']]}
    if peers:
        # The same locator can be both a stored occupant and a proposed destination.
        sources = peers if ref['source'] in peers else (ref['source'], *peers)
        result['conflicts'] = list({(s['instance'], s['zone_id'], s['revision'], s['locator']): s
                                    for s in sources}.values())
    return result


def _presence_class_issue(catalog, entity_id):
    row, = catalog.by_id[entity_id]  # The identity resolver already established a single active match.
    device_class = row.get('device_class')
    if device_class is None:
        return 'presence_device_class_unverified'
    if not entity_id.startswith('binary_sensor.') or device_class not in PRESENCE_DEVICE_CLASSES:
        return 'presence_device_class_mismatch'
    return None


def _assignment_refreshes(assignments, zone_source, cfg, catalog):
    # Index saved slots (even open ones) and all proposed targets. No refresh should depend on
    # another row moving out first, and no pair in the batch should require deduplication.
    destinations = defaultdict(list)
    for role, refs in assignments.items():
        for ref in refs:
            saved = ref['saved']['entity_id']
            destinations[role, saved].append(ref['source'])
            if ref['status'] == 'renamed':
                destinations[role, ref['resolved']['entity_id']].append(ref['source'])

    inputs = defaultdict(list)
    for i, row in enumerate((cfg.get(PRESENCE_KEY) or {}).get('spec', {}).get('sources', ())):
        inputs[row['entity_id']].append({**zone_source, 'locator':
                                        _locator('zone_context', PRESENCE_KEY, 'spec', 'sources', i, 'entity_id')})
    projected = {role: [] for role in assignments}
    for role, refs in assignments.items():
        for ref in refs:
            if ref['status'] != 'renamed':
                projected[role].append(ref)
                continue
            destination = ref['resolved']['entity_id']
            same_role = [source for source in destinations[role, destination] if source != ref['source']]
            opposite = (PRESENCE_OUTPUT_ROLES if role == 'presence_sources' else
                        ('presence_sources',) if role in PRESENCE_OUTPUT_ROLES else ())
            cross_role = [source for peer in opposite for source in destinations.get((peer, destination), ())]
            evaluation_inputs = inputs.get(destination, []) if role in PRESENCE_OUTPUT_ROLES else []
            if same_role or cross_role or evaluation_inputs:
                reason = ('assignment_destination_collision' if same_role else
                          'presence_source_output_collision' if cross_role else 'presence_evaluation_input_collision')
                ref = _blocked_refresh(ref, reason, same_role + cross_role + evaluation_inputs)
            elif role == 'presence_output' and (issue := _presence_class_issue(catalog, destination)):
                ref = _blocked_refresh(ref, issue)
            projected[role].append(ref)

    issue, peers = _assignment_profile_issue(projected, cfg, catalog, inputs)
    for refs in projected.values():
        for ref in refs:
            yield _blocked_refresh(ref, issue, peers) if issue and ref['status'] == 'renamed' else ref


def _native_rows(catalog):
    # RegistrySnapshot already removed unregistered rows and checked ID uniqueness for preview.
    return [row | {'in_registry': True, 'disabled': bool(row.get('disabled') or row.get('disabled_by') is not None),
                   'labels': row.get('labels') or [], 'device_labels': row.get('device_labels') or []}
            for row, in catalog.by_id.values()]


def _assignment_profile_issue(projected, cfg, catalog, inputs):
    # Replace only offered refreshes. Retained open and matching slots still go through the
    # same native profile builder and resolved-output guard as the organization service.
    if not any(ref['status'] == 'renamed' for refs in projected.values() for ref in refs):
        return None, ()
    requested, expected, locators = {}, {}, defaultdict(list)
    for role, refs in projected.items():
        requested[role] = []
        expected[role] = []
        for ref in refs:
            row = ref['saved']
            if ref['status'] == 'renamed':
                row = identity(row | {'entity_id': ref['resolved']['entity_id']})
            eid = row['entity_id']
            requested[role].append(eid)
            expected[role].append(row)
            locators[role, eid].append(ref['source'])
    rows = _native_rows(catalog)
    try:
        profile = build_profile(requested, cfg['organization']['timing'], rows, cfg)
    except InvalidSelection:
        return 'assignment_profile_rejected', [source for slots in locators.values() for source in slots]
    # Compare each entire role (normalizing native list order, but not losing multiplicity).
    changed = {role for role, slots in expected.items()
               if sorted(slots, key=lambda r: r['entity_id']) != profile['assignments'].get(role)}
    if changed:
        return 'assignment_profile_rejected', [src for (role, _), slots in locators.items() if role in changed for src in slots]
    conflicts = presence_evaluation_conflicts(profile, rows, inputs)
    if conflicts:
        peers = [source for role, eid, target in conflicts for source in (*locators[role, eid], *inputs[target])]
        return 'assignment_profile_presence_collision', peers
    return None, ()


def _member_refreshes(members, relevance_refs, catalog):
    destinations = defaultdict(list)
    for ref in members.values():
        if ref['status'] == 'renamed':
            destinations[ref['resolved']['entity_id']].append(ref['source'])
    for eid, ref in members.items():
        if ref['status'] == 'renamed':
            destination = ref['resolved']['entity_id']
            occupied = members.get(destination)
            contenders = destinations[destination]
            if occupied is not None or len(contenders) > 1:
                # Reserve the slots even if their current owners are unavailable or might move.
                reason = 'member_destination_occupied' if occupied is not None else 'member_destination_contested'
                peers = [ref['source'], occupied['source'], *contenders] if occupied is not None else contenders
                ref = _blocked_refresh(ref, reason, peers)
            elif 'Habitus Zone' in ref['saved']['roles']:
                relevance = relevance_refs.get(destination)
                if relevance and relevance['saved'] == 'relevant':
                    ref = _blocked_refresh(ref, 'member_anchor_relevance_collision', [relevance['source']])
                elif issue := _presence_class_issue(catalog, destination):
                    ref = _blocked_refresh(ref, issue)
        yield eid, ref


def _newly_scoped_relevant_ids(before, after, decisions, rows, devices):
    # Both projections see the same registry revision. The native structural edit
    # can only add extras and retains every existing decision. Checking the delta
    # therefore detects exactly the newly in-scope selections; it does not attest
    # who originally occupied an already effective or still dormant entity ID.
    areas = set(before['area_ids'])
    old_extras, new_extras = set(before['extra_entity_ids']), set(after['extra_entity_ids'])
    added = new_extras - old_extras
    for row in rows:
        eid = row['entity_id']
        if eid not in added or decisions.get(eid) != 'relevant' or row['disabled']:
            continue
        if (not scope_membership(eid, row, devices, areas, old_extras)[0]
                and scope_membership(eid, row, devices, areas, new_extras)[0]):
            yield eid


def _structure_profile_issue(members, links, label, record, catalog, structures, devices):
    """Validate the resulting native profile, not just the changed rows."""
    if not any(ref['status'] == 'renamed' for ref in (*members.values(), *links.values())):
        return None, ()
    source, definition, cfg, decisions = record
    prior = cfg[KEY]
    expected_members, expected_links = {}, {}
    slots: dict[tuple[str, ...], dict[str, Any]] = {('label_id',): label['source']}
    for eid, ref in members.items():
        saved = ref['saved']
        if ref['status'] == 'renamed':
            eid = ref['resolved']['entity_id']
            saved = {**saved, 'identity': identity(saved['identity'] | {'entity_id': eid})}
        expected_members[eid] = saved
        slots['members', eid] = ref['source']
    for role, ref in links.items():
        saved = ref['saved']
        if ref['status'] == 'renamed':
            eid = ref['resolved']['entity_id']
            saved = {**saved, 'entity_id': eid, 'identity': identity(saved['identity'] | {'entity_id': eid})}
        expected_links[role] = saved
        slots['ha_links', role] = ref['source']

    # A pending label would be a new object, not a refresh of a retained label.
    if prior['label_id'] is None:
        return 'structure_profile_rejected', [label['source']]
    payload = {'label_id': prior['label_id'], 'entity_ids': list(expected_members),
               'roles': {eid: row['roles'] for eid, row in expected_members.items()},
               'relevant_entity_ids': [eid for eid in expected_members if decisions.get(eid) == 'relevant'],
               'ha_links': {role: row['entity_id'] for role, row in expected_links.items()}}
    rows = _native_rows(catalog)
    try:
        profile = setup_profile(payload, [row for row, in catalog.objects['labels'].values()], rows, prior)
        projected = ZoneStore.validate({**definition, 'extra_entity_ids':
                                        sorted(set(definition['extra_entity_ids']) | set(profile['members']))})
    except (InvalidSelection, SelectionConflict):
        return 'structure_profile_rejected', [*slots.values(), *(
            {**source, 'locator': _locator('selections', eid)} for eid in payload['relevant_entity_ids'])]

    changed = []
    for field, expected in (('members', expected_members), ('ha_links', expected_links)):
        actual = profile.get(field, {})
        if actual.keys() - expected.keys():
            return 'structure_profile_slot_changed', list(slots.values())
        changed.extend(slots[field, key] for key, value in expected.items() if actual.get(key) != value)
    if (profile.get('label_id'), profile.get('label_name')) != (prior.get('label_id'), prior.get('label_name')):
        changed.append(label['source'])
    if changed:
        return 'structure_profile_slot_changed', changed

    # Even an unchanged selection can be activated by adding an extra. Require
    # scope equivalence for all relevant selections, including retained members.
    affected = [locator for eid in _newly_scoped_relevant_ids(definition, projected, decisions, rows, devices)
                for locator in (slots['members', eid], {**source, 'locator': _locator('selections', eid)})]
    if affected:
        return 'structure_profile_relevance_activated', affected

    # Each accepted refresh preserves the stable claim; the stored other profiles therefore
    # carry the same claims as their projections, without assuming another zone moves first.
    zid = source['zone_id']
    others = ((other_id, data) for other_id, (_, data) in structures.items() if other_id != zid)
    peers = []
    for other_id, slot, _ in saved_structure_conflicts(profile, prior, others):
        peers.append(slots[slot])
        if other_id is not None:
            peers.append({**structures[other_id][0], 'locator': _locator('zone_context', KEY, *slot)})
    return ('structure_profile_rejected', peers) if peers else (None, ())


def _reference_groups(zones, records, catalog, structures, devices):
    groups = {key: [] for key in ('unique', 'already_matching', 'conflict', 'missing_or_unresolved')}
    for zone, record in zip(zones, records, strict=True):
        source, _, cfg, _ = record
        assignments = (zone['organization'] or {}).get('assignments', {})
        roles = zone['sensor_roles']
        members = dict(_member_refreshes(zone['members'], zone['relevance'], catalog))
        links = zone['ha_links']
        issue, peers = _structure_profile_issue(members, links, zone['label'], record, catalog, structures, devices)
        bindings = [*zone['areas'], *zone['extra_entities']]
        bindings.extend(_blocked_refresh(ref, issue, peers) if issue and ref['status'] == 'renamed' else ref
                        for ref in (*members.values(), *links.values()))
        bindings.extend(zone['relevance'].values())
        if zone['label'] is not None:
            bindings.append(zone['label'])
        if assignments:
            bindings.extend(_assignment_refreshes(assignments, source, cfg, catalog))
        for group in (roles['main'], roles['external']):
            for refs in group.values():
                bindings.extend(refs)
        for ref in bindings:
            # A rename only proposes refreshing a reference to the SAME stable identity.
            # Neither heuristic candidates nor new zone memberships are eligible.
            bucket = ('unique' if ref['status'] == 'renamed' else
                      'already_matching' if ref['status'] == 'bound' else
                      'conflict' if ref['reason'] in CONFLICT_REASONS else 'missing_or_unresolved')
            groups[bucket].append(ref)
    return {key: {'count': len(items), 'items': items} for key, items in groups.items()}


def read_adoption(path, *, source_instance, ha_instance, registry=None, manifest=None, lighting=None):
    """Project a closed local SQLite snapshot; never construct or initialize a store."""
    if not all(isinstance(value, str) and value.strip() for value in (source_instance, ha_instance)):
        raise ValueError('both source and HA instance identifiers are required')
    if lighting is not None and manifest is None:
        raise ValueError('lighting requires a pinned inventory manifest')
    result = {'schema': SCHEMA, 'authority': 'mapping_only', 'ha_instance': ha_instance,
              'source_instance': source_instance, 'registry_source': None, 'registry_issue': None, 'zones': []}
    preview = None
    catalog = None
    if manifest is not None:
        coverage = {'status': 'incomplete', 'issue': None, 'expected': None, 'observed': None}
        preview = {'coverage': coverage, 'inventory': None, 'references': None,
                   'execution': {'allowed': False, 'actions': []}}
        result['preview'] = preview
        coverage['issue'] = _manifest_issue(manifest, coverage, source_instance, ha_instance, registry)
        if coverage['issue']:
            return result
        catalog = RegistrySnapshot(registry, ha_instance)
        result.update(registry_source=catalog.source, registry_issue=catalog.reason)
        if catalog.reason:
            coverage['issue'] = catalog.reason
            return result
    path = Path(path).resolve(strict=True)
    if not path.is_file() or any(Path(str(path) + suffix).exists() for suffix in ('-wal', '-shm', '-journal')):
        raise ValueError('a closed, standalone selection snapshot is required')
    if preview is not None and isinstance(manifest, dict):
        with path.open('rb') as handle:
            if file_digest(handle, 'sha256').hexdigest() != manifest['source_sha256']:
                preview['coverage']['issue'] = 'source_digest_mismatch'
                return result
    structures = {}
    with closing(sqlite3.connect(path.as_uri() + '?mode=ro&immutable=1', uri=True)) as db:
        db.execute('BEGIN')
        rows = db.execute('''SELECT h.zone_id, h.definition, z.revision, c.config
            FROM habitus_zones h LEFT JOIN zones z USING (zone_id)
            LEFT JOIN zone_context c USING (zone_id) ORDER BY h.zone_id''').fetchall()
        records = []
        for zone_id, definition, revision, config in rows:
            source = {'kind': 'pilotsuite_zone_store', 'instance': source_instance, 'zone_id': zone_id,
                      'revision': revision if type(revision) is int and revision > 0 else None}
            cfg = json.loads(config) if config is not None else {}
            for field, schema in ((KEY, STRUCTURE_SCHEMA), ('organization', ORGANIZATION_SCHEMA)):
                if field in cfg and cfg[field].get('schema') != schema:
                    raise ValueError(f'unsupported saved schema: {field}')
            decisions = dict(db.execute('SELECT entity_id, decision FROM selections WHERE zone_id=? ORDER BY entity_id',
                                        (zone_id,)))
            records.append((source, json.loads(definition), cfg, decisions))
            if KEY in cfg:
                structures[zone_id] = (source, cfg[KEY])
        for zid, revision, raw in db.execute('''SELECT c.zone_id, z.revision, c.config
            FROM zone_context c LEFT JOIN zones z USING (zone_id)
            WHERE NOT EXISTS (SELECT 1 FROM habitus_zones h WHERE h.zone_id=c.zone_id) ORDER BY c.zone_id'''):
            other = json.loads(raw).get(KEY)
            if other:
                if other.get('schema') != STRUCTURE_SCHEMA:
                    raise ValueError(f'unsupported saved schema: {KEY}')
                structures[zid] = ({'kind': 'pilotsuite_zone_store', 'instance': source_instance,
                                    'zone_id': zid,
                                    'revision': revision if type(revision) is int and revision > 0 else None}, other)
    if catalog is None:
        catalog = RegistrySnapshot(registry, ha_instance)
    if preview is not None:
        inventory, issue = _inventory(records, catalog, registry)
        coverage = preview['coverage']
        if inventory is None:
            coverage['issue'] = issue
            return result
        coverage['observed'] = {key: len(items) for key, items in inventory.items()}
        if coverage['observed'] != coverage['expected']:
            coverage['issue'] = 'inventory_count_mismatch'
            return result
        coverage['status'] = 'complete'
        preview['inventory'] = inventory
    claims = _claims(records, structures)
    zones = [_zone_projection(record, catalog, claims) for record in records]
    result.update(registry_source=catalog.source, registry_issue=catalog.reason, zones=zones)
    if preview is not None:
        devices = {row['device_id']: row for row in preview['inventory']['devices']}
        preview['references'] = _reference_groups(zones, records, catalog, structures, devices)
        if isinstance(manifest, dict) and (lighting is not None or 'lighting_sha256' in manifest):
            preview['lighting'] = project_lighting(lighting, manifest, preview['inventory'], catalog)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('snapshot', type=Path, help='closed local selections.sqlite3 snapshot')
    parser.add_argument('--source-instance', required=True)
    parser.add_argument('--ha-instance', required=True)
    parser.add_argument('--registry', type=Path, help='optional offline registry JSON')
    parser.add_argument('--manifest', type=Path, help='offline inventory manifest for the first-import preview')
    parser.add_argument('--lighting', type=Path, help='optional typed lighting JSON pinned by the inventory manifest')
    args = parser.parse_args()
    if args.lighting and not args.manifest:
        parser.error('--lighting requires --manifest')
    try:
        object_hook = unique_object if args.lighting else None
        registry = json.loads(args.registry.read_text(encoding='utf-8'),
                              object_pairs_hook=object_hook) if args.registry else None
        manifest = json.loads(args.manifest.read_text(encoding='utf-8'),
                              object_pairs_hook=object_hook) if args.manifest else None
        if args.manifest and manifest is None:
            raise ValueError('inventory manifest must not be null')
        result = read_adoption(args.snapshot, source_instance=args.source_instance,
                               ha_instance=args.ha_instance, registry=registry, manifest=manifest,
                               lighting=args.lighting.read_bytes() if args.lighting else None)
    except (OSError, ValueError, sqlite3.Error, KeyError, TypeError, AttributeError) as exc:
        parser.exit(2, f'PS-020: invalid or unreadable local snapshot ({exc})\n')
    print(json.dumps(result, ensure_ascii=False, sort_keys=True, indent=2))


if __name__ == '__main__':
    main()

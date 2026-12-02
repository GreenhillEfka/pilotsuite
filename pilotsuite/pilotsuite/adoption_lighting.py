"""Typed, review-only V3 data for a pinned offline zone adoption preview."""
from hashlib import sha256
import json
from math import isfinite

from .core.organization import ENTITY

SCHEMA = 'pilotsuite-adoption-lighting-v1'
QUANTITIES = {
    'illumination': ('%', 'observed'),
    'illumination_target': ('%', 'configured'),
    'raw_illuminance': ('lx', 'observed'),
    'dimmer': ('%', 'observed'),
}
GAPS = ('not_configured', 'unreadable')


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def unique_object(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError('duplicate key')
        obj[key] = value
    return obj


def _quantity(record, unit, expected, catalog):
    empty = {'value': None, 'unit': unit}
    if record is None:
        return {'status': 'not_attested', **empty}
    if not isinstance(record, dict):
        raise ValueError('invalid quantity')
    status = record.get('status')
    if status in GAPS and set(record) == {'status'}:
        return {'status': status, **empty}
    if (status != expected or set(record) != {'status', 'value', 'unit', 'entity', 'point'}
            or record['unit'] != unit or not _text(record['point'])):
        raise ValueError('quantity type, unit or provenance mismatch')
    value = record['value']
    if (type(value) not in (int, float) or not isfinite(value) or value < 0
            or (unit == '%' and value > 100)):
        raise ValueError('quantity out of range')
    entity = record['entity']
    if (not isinstance(entity, dict) or set(entity) != {'entity_id', 'platform', 'unique_id'}
            or not all(_text(v) for v in entity.values()) or not ENTITY.fullmatch(entity['entity_id'])):
        raise ValueError('invalid stable entity reference')
    binding = catalog.entity_binding(entity, entity, None, ())
    if binding['status'] == 'open':
        return {'status': 'source_unresolved', 'reason': binding['reason'], **empty}
    return {'status': status, 'value': value, 'unit': unit, 'point': record['point'],
            'entity_id': binding['resolved']['entity_id'], 'source_identity': entity}


def _calibration(record):
    result = {'status': 'not_attested', 'operational_evidence': False}
    if record is None:
        return result
    if not isinstance(record, dict):
        raise ValueError('invalid calibration')
    status = record.get('status')
    if status in (*GAPS, 'unverified') and set(record) == {'status'}:
        return {**result, 'status': status}
    if status == 'historical_full_light' and set(record) == {'status', 'reference'} and _text(record['reference']):
        return {**result, **record}
    raise ValueError('unsupported calibration claim')


def project_lighting(raw, manifest, inventory, catalog):
    def gap(issue):
        return {'status': 'unavailable', 'issue': issue, 'revision': None, 'zones': None}

    if raw is None:
        return gap('lighting_source_missing')
    pin = sha256(raw).hexdigest()
    if pin != manifest.get('lighting_sha256'):
        return gap('lighting_digest_mismatch')
    try:
        body = json.loads(raw, object_pairs_hook=unique_object)
    except (ValueError, RecursionError):
        return gap('lighting_json_invalid')
    if (not isinstance(body, dict) or set(body) != {'schema', 'ha_instance', 'source_instance', 'revision',
                                                    'registry_revision', 'zones'}
            or body['schema'] != SCHEMA or not _text(body['revision']) or not isinstance(body['zones'], dict)):
        return gap('lighting_schema_invalid')
    if any(body[key] != manifest[key] for key in ('ha_instance', 'source_instance', 'registry_revision')):
        return gap('lighting_scope_mismatch')

    zone_revisions = {zone['zone_id']: zone['revision'] for zone in inventory['habitus_zones']}
    if body['zones'].keys() - zone_revisions.keys():
        return gap('lighting_zone_unknown')
    projected = {}
    for zone_id, revision in zone_revisions.items():
        if zone_id not in body['zones']:
            projected[zone_id] = {'status': 'not_attested', 'zone_revision': revision}
            continue
        row = body['zones'][zone_id]
        if (not isinstance(row, dict) or row.keys() - {'zone_revision', 'calibration', *QUANTITIES}
                or any(v is None for v in row.values())):
            return gap('lighting_schema_invalid')
        if type(row.get('zone_revision')) is not int or row['zone_revision'] != revision:
            return gap('lighting_zone_revision_mismatch')
        try:
            projected[zone_id] = {'status': 'projected', 'zone_revision': revision, **{
                kind: _quantity(row.get(kind), *spec, catalog) for kind, spec in QUANTITIES.items()},
                'calibration': _calibration(row.get('calibration'))}
        except (ValueError, OverflowError):
            return gap('lighting_schema_invalid')
    return {'status': 'projected', 'issue': None, 'revision': body['revision'], 'sha256': pin, 'zones': projected}

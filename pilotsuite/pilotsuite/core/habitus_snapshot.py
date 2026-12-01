"""Strict, offline, pseudonymous registry input for a disposable HAOS walk-through."""
from datetime import datetime
from hashlib import sha256
import json
import os
import re
import stat

from .habitus_guidance import _unique_object
from .habitus_inventory import ANCHOR_LABEL, project_inventory

MAX_BYTES = 2 * 1024 * 1024
SNAPSHOT_SOURCE = 'pseudonymous_home_assistant_lab_snapshot'


def _id(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def _rows(rows, required, optional, id_field, pattern):
    if not isinstance(rows, list) or len(rows) > 10000:
        raise ValueError('Invalid snapshot registry')
    ids = set()
    for row in rows:
        if (not isinstance(row, dict) or not required <= row.keys() <= required | optional
                or not _id(row[id_field], pattern) or row[id_field] in ids):
            raise ValueError('Invalid snapshot row')
        ids.add(row[id_field])
    return ids


def _tags(value, allowed):
    if not isinstance(value, list) or any(not isinstance(tag, str) or tag not in allowed for tag in value):
        raise ValueError('Unknown snapshot label')
    if len(value) != len(set(value)):
        raise ValueError('Duplicate snapshot label')


def _document(raw):
    doc = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object)
    if (not isinstance(doc, dict) or set(doc) != {'schema', 'observed_at', 'anchors', 'catalog', 'areas', 'labels', 'devices'}
            or doc['schema'] != 'pilotsuite-ha-lab-inventory-v1'
            or type(doc['anchors']) is not int or not 1 <= doc['anchors'] <= 100
            or not _id(doc['observed_at'], r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\+00:00')):
        raise ValueError('Invalid snapshot envelope')
    datetime.fromisoformat(doc['observed_at'])
    areas, devices, catalog, labels = (doc[k] for k in ('areas', 'devices', 'catalog', 'labels'))
    area_ids = _rows(areas, {'area_id', 'labels'}, {'floor_id'}, 'area_id', r'a[0-9]{2,5}')
    device_ids = _rows(devices, {'id', 'labels'}, {'area_id', 'disabled_by'}, 'id', r'd[0-9]{2,5}')
    _rows(catalog, {'entity_id', 'labels', 'in_registry'},
          {'area_id', 'direct_area_id', 'device_id', 'platform', 'unique_id', 'device_class', 'disabled', 'name'},
          'entity_id', r'[a-z][a-z_]{0,39}\.e[0-9]{2,5}|binary_sensor\.z[0-9]{2,3}')
    if (not isinstance(labels, list) or any(label != ANCHOR_LABEL and not _id(label, r'l[0-9]{2,5}') for label in labels)
            or ANCHOR_LABEL not in labels or len(labels) != len(set(labels))):
        raise ValueError('Invalid snapshot label registry')
    known = set(labels)
    for row in areas:
        if 'floor_id' in row and not _id(row['floor_id'], r'f[0-9]{2,5}'):
            raise ValueError('Invalid snapshot floor')
    by_device = {row['id']: row for row in devices}
    for row in (*areas, *devices, *catalog):
        _tags(row['labels'], known)
        for field, allowed in (('area_id', area_ids), ('direct_area_id', area_ids), ('device_id', device_ids)):
            if field in row and (not isinstance(row[field], str) or row[field] not in allowed):
                raise ValueError('Unknown snapshot reference')
        for field in {'disabled_by', 'in_registry', 'disabled'} & row.keys():
            if type(row[field]) is not bool:
                raise ValueError('Invalid snapshot flag')
    anchor_count = 0
    for row in catalog:
        eid = row['entity_id']
        device = by_device.get(row.get('device_id'), {})
        if row.get('area_id') != (row.get('direct_area_id') or device.get('area_id')):
            raise ValueError('Conflicting snapshot location')
        is_anchor = ANCHOR_LABEL in row['labels']
        is_alias = eid.startswith('binary_sensor.z')
        if (is_anchor != is_alias or ('name' in row and (not is_anchor or row['name'] != eid.split('.')[1].upper()))
                or ('device_class' in row and (not is_anchor or row['device_class'] not in ('occupancy', 'presence')))
                or ('platform' in row and not _id(row['platform'], r'p[0-9]{2,5}'))
                or ('unique_id' in row and not _id(row['unique_id'], r'u[0-9]{2,5}'))
                or (not row['in_registry'] and (row['labels'] or
                    {'platform', 'unique_id', 'device_id', 'area_id', 'direct_area_id'} & row.keys()))):
            raise ValueError('Invalid pseudonymous entity')
        anchor_count += is_anchor
        row['device_labels'] = device.get('labels', [])
    if anchor_count != doc['anchors']:
        raise ValueError('Snapshot anchor total mismatch')
    return doc


def load_habitus_snapshot(data_dir, pin):
    if not _id(pin, r'[a-f0-9]{64}'):
        return None
    try:
        fd = os.open(data_dir / 'ha-lab-inventory.json', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                return None
            raw = source.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES or sha256(raw).hexdigest() != pin:
            return None
        doc = _document(raw)
    except (OSError, ValueError, RecursionError):
        return None
    result = project_inventory(doc['catalog'], doc['areas'], [], source_status='current',
                               source_at=doc['observed_at'], devices=doc['devices'],
                               labels=[{'label_id': label} for label in doc['labels']])
    result.update(source=SNAPSHOT_SOURCE, source_status='lab_snapshot')
    for item in result['items']:
        if item['status'] == 'open':
            item.update(status='unreadable', reason='snapshot_saved_bindings_not_read')
            result['counts']['open'] -= 1
            result['counts']['unreadable'] += 1
    return result

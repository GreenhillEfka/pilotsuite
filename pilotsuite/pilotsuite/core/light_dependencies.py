"""Project one reviewed native light threshold; never discover rules from names."""
from hashlib import sha256
import json
from math import isfinite
import os
import re
import stat

from .habitus_guidance import _unique_object

_SOURCE = 'light-dependency-evidence.json'
_MAX_BYTES = 128 * 1024
_FIELDS = {'schema', 'zone_label', 'zone_anchor', 'helper', 'registry_id', 'automation',
           'revision', 'trace_sha256', 'uses', 'guards'}


def _match(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def load_light_dependencies(data_dir, pin):
    """Use only explicitly pinned operator-local evidence, not an unreviewed disk fallback."""
    if not _match(pin, r'[a-f0-9]{64}'):
        return None
    try:
        fd = os.open(data_dir / _SOURCE, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                return None
            raw = source.read(_MAX_BYTES + 1)
        if len(raw) > _MAX_BYTES or sha256(raw).hexdigest() != pin:
            return None
        doc = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object)
    except (OSError, ValueError, RecursionError):
        return None
    if isinstance(doc, dict) and doc.get('schema') == 'pilotsuite-light-dependencies-v2':
        from .zone_light_configuration import reviewed_source
        return doc if reviewed_source(doc) is not None else None
    if not isinstance(doc, dict) or doc.keys() != _FIELDS:
        return None
    if (doc['schema'] != 'pilotsuite-light-dependencies-v1'
            or not _match(doc['zone_label'], r'[a-z0-9_]{1,128}')
            or not _match(doc['zone_anchor'], r'binary_sensor\.[a-z0-9_]{1,128}')
            or not _match(doc['helper'], r'input_number\.[a-z0-9_]{1,128}')
            or not _match(doc['automation'], r'automation\.[a-z0-9_]{1,128}')
            or not _match(doc['registry_id'], r'[a-f0-9]{32}')
            or not _match(doc['revision'], r'[a-f0-9]{16}')
            or not _match(doc['trace_sha256'], r'[a-f0-9]{64}')
            or doc['uses'] != ['below_trigger', 'start_gate']
            or doc['guards'] != ['automation_enabled', 'pause_off']):
        return None
    return doc


def project_light_dependencies(inventory, snapshot, evidence):
    """Attach only to the independently confirmed anchor; avoid claims across missing identities."""
    if inventory['source_status'] != 'current':
        return
    matches = [z for z in inventory['items'] if z['native_anchor_valid']
               and any(t['label_id'] == evidence['zone_label'] and t['status'] == 'confirmed'
                       for t in z['area_labels'])]
    if len(matches) != 1 or matches[0]['anchor_id'] != evidence['zone_anchor']:
        return
    zone = matches[0]
    registry = snapshot['entities']
    helper = next((row for row in registry if row['entity_id'] == evidence['helper']), None)
    same_id = [row for row in registry if row.get('id') == evidence['registry_id']]
    result: dict[str, str | float | None] = {'state': 'missing'}
    if len(same_id) > 1:
        result['state'] = 'ambiguous'
    elif helper is not None and (helper.get('id') != evidence['registry_id']
                                 or helper.get('platform') != 'input_number' or helper.get('disabled_by')):
        result['state'] = 'mismatch'
    elif helper is not None:
        unique = helper.get('unique_id')
        if unique and any(row is not helper and row['entity_id'].startswith('input_number.')
                          and row.get('platform') == 'input_number' and row.get('unique_id') == unique
                          for row in registry):
            result['state'] = 'ambiguous'
        elif any(row['entity_id'] == evidence['automation'] and row.get('platform') == 'automation'
                 and not row.get('disabled_by') for row in registry):
            value = next((r for r in snapshot['states'] if r['entity_id'] == evidence['helper']), {})
            literal = value.get('state')
            number = (float(literal) if isinstance(literal, str)
                      and re.fullmatch(r'[0-9]{1,12}(?:\.[0-9]{1,8})?', literal) else None)
            result.update(state='confirmed', automation=evidence['automation'],
                          threshold_lx=number if number is not None and isfinite(number)
                          and value.get('attributes', {}).get('unit_of_measurement') == 'lx' else None)
    zone['light_dependencies'] = result

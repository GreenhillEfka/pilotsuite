"""Bounded, read-only attention hints for one admitted native inventory snapshot."""
from datetime import datetime
import json
from math import isfinite

ATTENTION_BUDGET = 128 * 1024


def report_time(value):
    if not isinstance(value, str) or len(value) > 40:
        return None
    try:
        parsed = datetime.fromisoformat(value)
        return parsed if parsed.tzinfo is not None else None
    except ValueError:
        return None


def state_issue(record, reading, max_age, observed_at):
    if record is None:
        return 'state_missing'
    state = record.get('state')
    if state in ('unknown', 'unavailable'):
        return f'state_{state}'
    # Only a typed numeric measurement *and* independent cadence evidence
    # can establish stale data. last_updated is not the last identical report.
    if ('device_class' not in reading or type(max_age) not in (int, float) or max_age <= 0
            or (type(max_age) is float and not isfinite(max_age)) or observed_at is None):
        return None
    reported = report_time(record.get('last_reported'))
    if reported is not None and (observed_at - reported).total_seconds() > max_age:
        return 'measurement_stale'
    return None


def project_attention(zones, *, entity_issues, saved_issues, anchor_issues):
    """Use exact same-snapshot destinations, never build a URL from entity text."""
    items = []
    remaining = ATTENTION_BUDGET
    for zone in zones:
        if zone['physical_inventory']['status'] != 'current':
            return {'status': zone['physical_inventory']['status'], 'items': []}
        anchor = zone['anchor_id']
        saved_anchor_issue = anchor_issues.get(anchor)
        tags = zone['area_labels']
        if saved_anchor_issue is not None:
            zone_reason = saved_anchor_issue
        elif zone['reason'] == 'duplicate_registry_identity':
            zone_reason = 'binding_ambiguous'
        elif not zone['native_anchor_valid']:
            zone_reason = 'binding_missing'
        elif any(tag['status'] == 'confirmed' for tag in tags):
            zone_reason = None
        else:
            zone_reason = ('binding_ambiguous' if any(tag['status'] == 'ambiguous' for tag in tags)
                           else 'binding_missing')
        candidates = {} if zone_reason is None else {None: (zone_reason, False)}
        if zone_reason is None:
            candidates = dict(entity_issues(zone['physical_inventory']['entities']))
            # A saved identity finding supersedes a gap at the old slot in this zone.
            candidates.update(saved_issues(zone))
        for eid, (reason, entity_destination) in candidates.items():
            row = {'anchor_id': anchor, 'reason': reason}
            if eid is not None:
                row['entity_id'] = eid
            if zone['native_anchor_valid'] and saved_anchor_issue is None:
                row['destination'] = {'anchor_id': anchor}
                if entity_destination:
                    row['destination']['entity_id'] = eid
            remaining -= len(json.dumps(row)) + 2
            if remaining < 0:
                return {'status': 'limit_exceeded', 'items': []}
            items.append(row)
    return {'status': 'current', 'items': items}

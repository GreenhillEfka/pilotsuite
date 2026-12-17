"""Read-side native rule relationships: syntactic evidence, never runtime claims."""
from collections import Counter
import math
import re

from .habitus_inventory import _identity_key
from .organization import ENTITY, LITERAL
from ..domain.automation_inspection import inspect_automation
from ..ha.client import HomeAssistantError

SCHEMA = 'pilotsuite-native-rule-graph-v1'
RELATIONS = {'native_membership', 'area_location', 'device_label_inheritance'}
REF_ID = re.compile(r'[a-zA-Z0-9_-]{1,128}')
CLOCK_TIME = re.compile(r'(?:[01]?[0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?')
DURATION_UNITS = frozenset(('days', 'hours', 'minutes', 'seconds', 'milliseconds'))
DURATION_CLOCK = re.compile(r'[0-9]+:[0-5][0-9](?::[0-5][0-9])?')
SELECTORS = {'entity_id': 'entity', 'device_id': 'device', 'area_id': 'area',
             'label_id': 'label', 'floor_id': 'floor'}
HELPERS = {'timer', 'schedule', 'counter', 'number'}
SCRIPT_SERVICES = {'script.turn_on', 'script.turn_off', 'script.toggle', 'script.reload'}


def _index(catalog):
    ids = Counter(row['entity_id'] for row in catalog)
    return ({row['entity_id']: row for row in catalog},
            Counter(key for row in catalog if (key := _identity_key(row)) is not None),
            {eid for eid, count in ids.items() if count > 1})


def _identity(row, keys):
    key = _identity_key(row)
    return key if key is not None and keys[key] == 1 and not row.get('disabled') else None


def reference_identities(projection, catalog):
    by_id, keys, duplicates = _index(catalog)
    return {ref['id']: None if ref['id'] in duplicates else _identity(by_id.get(ref['id'], {}), keys)
            for step in projection['steps'] for ref in step['references']
            if ref['kind'] == 'entity' and ref['resolution'] == 'registered'}


def rule_scope(inventory, catalog, anchor, entity_id):
    """Admit only registry-backed objects already attributed by the stock inventory."""
    zone = next((z for z in inventory['items'] if z['anchor_id'] == anchor and z['native_anchor_valid']), None)
    if zone is None or not any(tag['status'] == 'confirmed' for tag in zone['area_labels']):
        return None
    if inventory.get('native_objects_status') == 'limit_exceeded':
        raise HomeAssistantError('Native rule inventory exceeds its limit')
    obj = next((r for r in inventory['native_objects'] if r['entity_id'] == entity_id), None)
    if obj is None:
        return None
    relations = sorted({e['kind'] for e in obj['zone_links'] if e['anchor_id'] == anchor} & RELATIONS)
    by_id, keys, duplicates = _index(catalog)
    if anchor in duplicates or entity_id in duplicates:
        return None
    anchor_key = _identity(by_id.get(anchor, {}), keys)
    rule_key = _identity(by_id.get(entity_id, {}), keys)
    if not (anchor_key and rule_key and relations):
        return None
    # Include the exact provenance of the scope, not only the relation class.
    links = sorted(tuple(sorted(e.items())) for e in obj['zone_links']
                   if e['anchor_id'] == anchor and e['kind'] in RELATIONS)
    labels = sorted(t['label_id'] for t in zone['area_labels'] if t['status'] == 'confirmed')
    scope_key = (anchor_key, rule_key, labels, links, zone.get('covered_area_ids', []))
    return scope_key, relations, zone


def project_rule(config, entity_id, zone, relations, inventory, catalog, snapshot, *, explain=False):
    by_id, keys, duplicates = _index(catalog)
    indexes = {key: {row[field] for row in snapshot[collection]} for key, collection, field in (
        ('device','devices','id'), ('area','areas','area_id'), ('label','labels','label_id'))}
    scopes = {}
    for key, field in (('device','devices'), ('entity','entities')):
        scopes[key] = {row['id']: sorted({e['kind'] for e in row['relations']})
                       for row in zone['physical_inventory'][field]}
    scopes['entity'].update({row['entity_id']: sorted({e['kind'] for e in row['zone_links']
                                                      if e['anchor_id'] == zone['anchor_id']})
                             for row in inventory['native_objects']})
    scopes['area'] = {area: ['area_location'] for area in zone.get('covered_area_ids', [])}
    scopes['label'] = {tag['label_id']: ['zone_label'] for tag in zone['area_labels'] if tag['status'] == 'confirmed'}
    steps = []
    limitations = set()
    count = 0

    def visit(step, section, common):
        nonlocal count
        refs = []
        role = 'trigger' if section == 'triggers' else 'condition' if section == 'conditions' or 'condition' in step else 'target'
        call = step.get('action', step.get('service')) if role == 'target' else None
        service = call if isinstance(call, str) and len(call) <= 160 and ENTITY.fullmatch(call) else None

        def append_reference(item):
            nonlocal count
            if item not in refs:
                count += 1
                if count > 500:
                    raise HomeAssistantError('Native rule relationship limit exceeded')
                refs.append(item)

        def ref(kind, ident, use, slot, form='fixed'):
            pattern = ENTITY if kind == 'entity' else REF_ID
            if not isinstance(ident, str) or len(ident) > 160 or not pattern.fullmatch(ident) or ident in ('all', 'none'):
                item = {'kind': kind, 'role': use, 'resolution': 'dynamic' if isinstance(ident, str)
                        and ('{{' in ident or '{%' in ident or ident in ('all', 'none')) else 'unresolved', 'slot': slot}
            else:
                row = by_id.get(ident)
                if kind == 'entity':
                    identity = _identity_key(row or {})
                    resolution = ('ambiguous' if ident in duplicates else 'missing' if row is None else
                                  'unregistered' if not row.get('in_registry') else
                                  'identity_missing' if identity is None else 'ambiguous' if keys[identity] != 1 else
                                  'disabled' if row.get('disabled') else 'registered')
                else:
                    resolution = 'unverified' if kind == 'floor' else ('registered' if ident in indexes[kind] else 'missing')
                item = {'kind': kind, 'role': use, 'resolution': resolution, 'slot': slot, 'id': ident, 'form': form,
                        'relations': scopes.get(kind, {}).get(ident, []) if resolution == 'registered' else []}
                domain = ident.partition('.')[0]
                if kind == 'entity' and (domain.startswith('input_') or domain in HELPERS):
                    item['helper'] = True
            append_reference(item)

        def selectors(obj, prefix):
            if not isinstance(obj, dict):
                if obj is not None:
                    ref('entity', obj, role, prefix)
                return
            for key, kind in SELECTORS.items():
                if key not in obj:
                    continue
                raw = obj[key]
                values = raw if isinstance(raw, list) else raw.split(',') if isinstance(raw, str) and kind == 'entity' and '{{' not in raw and '{%' not in raw else [raw]
                for value in values:
                    ref(kind, value.strip() if isinstance(value, str) else value, role, prefix + key)

        selectors(step, '')
        if 'target' in step:
            selectors(step['target'], 'target.')
        elif service and isinstance(step.get('data'), dict) and 'entity_id' in step['data']:
            selectors({'entity_id': step['data']['entity_id']}, 'data.')
        if role == 'trigger':
            selectors(step.get('event_data'), 'event_data.')
        if service and service.startswith('script.') and service not in SCRIPT_SERVICES:
            ref('entity', service, 'target', 'action')
        if call is not None and service is None:
            ref('entity', call, 'target', 'action')
        def parameter(raw, field):
            # Native numeric bounds and time triggers may name helper entities.
            if field in ('above','below','at') and isinstance(raw, str) and ENTITY.fullmatch(raw):
                ref('entity', raw, 'parameter', field)
            elif any(s in str(raw) for s in ('{{', '{%')):
                emit = append_reference if field.startswith('data.duration') else refs.append
                emit({'kind': 'parameter', 'role': 'parameter', 'resolution': 'dynamic', 'slot': field})
                # Lexical tokens are useful for navigation, never resolved as template output.
                if isinstance(raw, str):
                    clean = re.sub(r'{#.*?#}', '', raw, flags=re.S)
                    for expr in re.findall(r'{{(.*?)}}', clean, flags=re.S):
                        for match in LITERAL.finditer(expr):
                            ref('entity', match.group(2), 'parameter', field, 'template_literal')
            else:
                refs.append({'kind': 'parameter', 'role': 'parameter', 'resolution': 'literal', 'slot': field})
        for field in ('above','below','at','for','delay','timeout','value_template','wait_template'):
            if field in step:
                raw = step[field]
                if field == 'at' and role == 'trigger' and common['kind'] == 'time' and isinstance(raw, list):
                    for index, value in enumerate(raw):
                        slot = f'at[{index}]'
                        if isinstance(value, str) and value.startswith('input_datetime.'):
                            ref('entity', value, 'parameter', slot)
                        else:
                            # Do not evaluate templates, interpret mappings or return raw values.
                            resolution = ('dynamic' if isinstance(value, str) and ('{{' in value or '{%' in value) else
                                          'literal' if isinstance(value, str) and CLOCK_TIME.fullmatch(value) else 'unresolved')
                            append_reference({'kind': 'parameter', 'role': 'parameter', 'resolution': resolution, 'slot': slot})
                else:
                    parameter(raw, field)
        data = step.get('data')
        if service == 'timer.start' and isinstance(data, dict) and 'duration' in data:
            # Only the action override is evidence here, never a timer's runtime remainder.
            duration = data['duration']
            parts = (duration.items() if isinstance(duration, dict) and duration
                     and DURATION_UNITS.issuperset(duration) else [(None, duration)])
            for unit, value in parts:
                slot = f'data.duration.{unit}' if unit else 'data.duration'
                if isinstance(value, str) and ('{{' in value or '{%' in value):
                    parameter(value, slot)
                    continue
                fixed = ((type(value) is int and value >= 0) or
                         (type(value) is float and math.isfinite(value) and value >= 0) or
                         (isinstance(value, str) and (re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', value)
                          or (not unit and DURATION_CLOCK.fullmatch(value)))))
                append_reference({'kind': 'parameter', 'role': 'parameter', 'slot': slot,
                                  'resolution': 'literal' if fixed else 'unresolved'})
        if any(r['resolution'] not in ('literal','registered') for r in refs):
            limitations.add('references_unresolved')
        steps.append({'path': common['path'], 'section': role if role != 'target' else 'action',
                      'kind': common['kind'], 'availability': common['availability'], 'service': common['service'],
                      'references': refs})
        # Project only a closed vocabulary of on/off conditions; never export
        # arbitrary strings, aliases, trigger IDs, templates or payloads.
        if not explain:
            return
        if common['kind']=='trigger' and role=='condition':
            triggers=config.get('triggers',config.get('trigger'))
            which=step.get('id')
            if isinstance(triggers,list) and isinstance(which,str) and which:
                matches=[n+1 for n,t in enumerate(triggers) if isinstance(t,dict) and t.get('id',str(n))==which]
                if len(matches)==1:
                    steps[-1]['trigger_number']=matches[0]
        if common['kind']=='event' and step.get('event_type')=='timer.finished':
            steps[-1]['state_hint']='Timer abgelaufen oder beendet'
        if common['kind']=='state' and 'attribute' not in step:
            key = 'to' if role=='trigger' else 'state' if role=='condition' else None
            if key and step.get(key) in ('on','off'):
                steps[-1]['state_hint'] = ('Wechsel auf ' if key=='to' else 'Zustand: ') + ('Ein' if step[key]=='on' else 'Aus')

    if entity_id.startswith('script.') and 'sequence' in config:
        config = {**config, 'actions': config['sequence']}
    report = inspect_automation(config, {'current_pattern': {'sources': []}, 'fields': {'target_ids': []}},
                                entity_id, visit_step=visit)
    limitations.update(report['limitations'])
    return {'schema': SCHEMA, 'status': 'current', 'source': 'ha_native_rule_config', 'zone': zone['anchor_id'],
            'rule': entity_id, 'relations': relations, 'coverage': 'one_rule_structural',
            'definition_fingerprint': report['config_fingerprint'], 'execution_proven': False,
            'steps': steps, 'limitations': sorted(limitations)}

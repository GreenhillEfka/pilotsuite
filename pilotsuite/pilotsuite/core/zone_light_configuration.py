"""Bounded read-only projection of native light rule → parameter edges."""
import asyncio
from collections import Counter, defaultdict
from fractions import Fraction
from hashlib import sha256
import json
from math import isfinite
import re

from aiohttp import ClientError
from ..ha.client import HomeAssistantError
from .zone_afterrun import project_afterrun
from .blueprint_effect import read_effects, valid_pin

MAX_RULES = 64
MAX_REFERENCES = 24
HELPER = re.compile(r'input_number\.[a-z0-9_]{1,128}')
RULE = re.compile(r'automation\.[a-z0-9_]{1,128}')
BRANCH = re.compile(r'/(?:use_blueprint/input/[a-z0-9_]{1,128}|(?:triggers?|conditions?|actions?)/[0-9]{1,3}/(?:above|below|data/brightness_pct))')
PERCENT_STATE = re.compile(r"\{\{\s*states\(\s*['\"](input_number\.[a-z0-9_]{1,128})['\"]\s*\)\s*\}\}")


def revision(config):
    return sha256(json.dumps(config, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def bound_sources(inventory):
    """Use the same direct native membership edges as the inventory, never labels by name."""
    sources = defaultdict(set)
    objects = inventory.get('native_objects') or []
    for row in objects:
        eid = row.get('entity_id', '')
        if RULE.fullmatch(eid):
            for edge in row.get('zone_links', []):
                if edge.get('kind') == 'native_membership':
                    sources[edge['anchor_id']].add(eid)
    return sources


def _get(root, path):
    for key in path.split('/')[1:]:
        if isinstance(root, dict) and key in root:
            root = root[key]
        elif isinstance(root, list) and key.isdecimal() and int(key) < len(root):
            root = root[int(key)]
        else:
            return None
    return root


def reviewed_source(doc):
    if set(doc) != {'schema', 'branches'} or doc['schema'] != 'pilotsuite-light-dependencies-v2':
        return None
    rows = doc['branches']
    if not isinstance(rows, list) or not 1 <= len(rows) <= 256:
        return None
    seen = set()
    for row in rows:
        if not isinstance(row, dict) or set(row) - {'effect'} != {
                'anchor', 'label', 'automation', 'revision', 'branch', 'unit', 'helper_registry_id'}:
            return None
        if 'effect' in row and (not valid_pin(row['effect']) or row['unit'] != 'lx'
                or not isinstance(row['branch'], str) or not row['branch'].startswith('/use_blueprint/input/')):
            return None
        for field, regex in (('anchor', r'binary_sensor\.[a-z0-9_]{1,128}'), ('label', r'[a-z0-9_]{1,128}'),
                             ('automation', RULE), ('revision', r'[a-f0-9]{64}'), ('branch', BRANCH)):
            if not isinstance(row[field], str) or not re.fullmatch(regex, row[field]):
                return None
        stable = row['helper_registry_id']
        if row['unit'] not in ('lx', '%') or (stable is not None and
                (not isinstance(stable, str) or not re.fullmatch(r'[a-f0-9]{32}', stable))):
            return None
        key = (row['anchor'], row['automation'], row['branch'])
        if key in seen:
            return None
        seen.add(key)
    return rows


def _direct(config, states):
    """A deliberately narrow proof: typed Lux sensor and explicit numeric comparison,
    or brightness_pct in an explicit light.turn_on action. Do not execute templates.
    """
    result = []
    for root in ('trigger', 'triggers', 'condition', 'conditions', 'action', 'actions'):
        rows = config.get(root)
        if not isinstance(rows, list):
            continue
        for i, row in enumerate(rows[:100]):
            if not isinstance(row, dict):
                continue
            if root.startswith(('trigger','condition')):
                if not any(row.get(k) == 'numeric_state' for k in ('trigger', 'platform', 'condition')) or 'value_template' in row or 'attribute' in row:
                    continue
                sensor = row.get('entity_id')
                attrs = states.get(sensor, {}).get('attributes', {}) if isinstance(sensor, str) else {}
                if attrs.get('device_class') != 'illuminance' or attrs.get('unit_of_measurement') != 'lx':
                    continue
                result.extend((f'/{root}/{i}/{key}', 'lx') for key in ('above','below') if key in row)
            elif (row.get('action') or row.get('service')) == 'light.turn_on' and isinstance(row.get('data'), dict) and 'brightness_pct' in row['data']:
                result.append((f'/{root}/{i}/data/brightness_pct', '%'))
    return result


def _literal(value, *, percent):
    if type(value) in (int, float):
        if abs(value) <= 10**12 and isfinite(value) and (not percent or 0 <= value <= 100):
            return str(value)
    elif isinstance(value, str) and len(value) <= 32 and re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]+)?)(?:[eE][+-]?[0-9]{1,3})?', value):
        number = float(value)
        if isfinite(number) and abs(number) <= 10**12 and (not percent or 0 <= number <= 100):
            return value
    return None


def _lux_range(attributes, value, anchor, rule, branch, helper, stable, digest):
    keys = ('min', 'max', 'step')
    limits = [attributes.get(key) for key in keys]
    if any(type(number) not in (int, float) or not abs(number) <= 10**12 for number in limits):
        return None
    minimum, maximum, step = (Fraction(str(number)) for number in limits)
    current = Fraction(value)
    if not (minimum < maximum and Fraction('0.000000001') <= step <= maximum - minimum
            and minimum <= current <= maximum and (current - minimum) % step == 0):
        return None
    binding = revision([anchor, rule, branch, helper, stable, digest, 'lx', *limits])
    return dict(zip(keys, limits), unit='lx', revision=digest, binding=binding)


async def project_zone_light_configuration(inventory, snapshot, read_config, reviewed=(), *, blueprint_reader=None):
    """Join current HA values without persisting or exporting raw automation documents.

    reviewed contains exact owner-attested branch pointers, pinned to the current
    automation-config digest; it can also join an unlabelled rule to a confirmed
    native anchor (e.g. a Blueprint's explicit zone input).
    """
    zones = {z['anchor_id']: z for z in inventory['items']}
    labels = {anchor: {tag['label_id'] for tag in z['area_labels'] if tag['status'] == 'confirmed'}
              for anchor, z in zones.items() if z['native_anchor_valid']}
    sources = bound_sources(inventory)
    owner = defaultdict(list)
    for r in reviewed:
        if r['label'] in labels.get(r['anchor'], ()):
            owner[r['anchor'],r['automation']].append(r)
            sources[r['anchor']].add(r['automation'])
    states = {r['entity_id']: r for r in snapshot['states']}
    registry = {r['entity_id']: r for r in snapshot['entities']}
    identity = Counter(r.get('id') for r in snapshot['entities'])
    unique = Counter((r.get('platform'), r.get('unique_id')) for r in snapshot['entities'] if r['entity_id'].startswith('input_number.'))
    rules = {eid for ids in sources.values() for eid in ids
             if eid in registry and not registry[eid].get('disabled_by')}
    semaphore = asyncio.Semaphore(6)

    async def read(eid):
        try:
            async with semaphore:
                result = await read_config(eid)
                return (eid, result if isinstance(result, dict) else None)
        except (HomeAssistantError, ClientError, TimeoutError, ValueError, RecursionError):
            return (eid, None)

    configs = {}
    budget_exceeded = len(rules) > MAX_RULES
    if not budget_exceeded:
        try:
            async with asyncio.timeout(6):
                configs = dict(await asyncio.gather(*(read(eid) for eid in sorted(rules))))
        except TimeoutError:
            pass  # entire read set incomplete; do not imply shared scope is complete
    reused = defaultdict(set)
    for anchor, zone in zones.items():
        payload = {'state': 'unproven', 'entries': [], 'rules': []}
        zone['light_configuration'] = payload
        if not labels.get(anchor):
            payload['state'] = 'ambiguous_zone'
            continue
        if budget_exceeded and sources[anchor]:
            payload['state'] = 'limit'
            continue
        for eid in sorted(sources[anchor]):
            if len(payload['rules']) >= MAX_REFERENCES:
                payload['state'] = 'limit'; break
            cfg = configs.get(eid)
            rule_state = states.get(eid, {}).get('state')
            info = {'automation': eid, 'state': 'unavailable' if cfg is None else 'unproven',
                    'activation': rule_state if rule_state in ('on','off') else 'unknown'}
            payload['rules'].append(info)
            if cfg is None:
                continue
            try:
                digest = revision(cfg)
            except (TypeError, ValueError, RecursionError):
                continue
            info['revision'] = digest
            branches = {} if 'use_blueprint' in cfg else dict(_direct(cfg, states))
            for r in owner[anchor,eid]:
                if r['revision'] == digest:
                    branches[r['branch']] = r['unit'] if branches.get(r['branch'], r['unit']) == r['unit'] else None
                else:
                    info['state'] = 'revision_changed'
            for branch, unit in sorted(branches.items()):
                if len(payload['entries']) >= MAX_REFERENCES:
                    payload['state'] = 'limit'; break
                value = _get(cfg, branch)
                helper = value if isinstance(value, str) and HELPER.fullmatch(value) else None
                if helper is None and unit == '%' and isinstance(value, str):
                    match = PERCENT_STATE.fullmatch(value)
                    helper = match[1] if match else None
                entry = {'automation': eid, 'branch': branch, 'unit': unit, 'state': 'unproven',
                         'source': 'reviewed_blueprint_input' if branch.startswith('/use_blueprint/')
                         else 'native_automation_branch'}
                payload['entries'].append(entry)
                if unit is None:
                    continue
                if not helper:
                    literal = _literal(value, percent=unit=='%')
                    if literal is not None and all(r['helper_registry_id'] is None for r in owner[anchor,eid]
                                                   if r['revision']==digest and r['branch']==branch):
                        entry.update(state='fixed', value=literal)
                    continue
                row = registry.get(helper, {})
                stable = row.get('id')
                record = states.get(helper, {})
                entry.update(helper=helper, state='missing_identity')
                if row.get('platform') != 'input_number' or row.get('disabled_by') or not isinstance(stable,str) or not re.fullmatch(r'[a-f0-9]{32}',stable):
                    continue
                if identity[stable] != 1 or unique['input_number',row.get('unique_id')] > 1:
                    entry['state'] = 'ambiguous_helper'; continue
                attested = [r for r in owner[anchor,eid] if r['revision']==digest and r['branch']==branch]
                if any(r.get('helper_registry_id') != stable for r in attested):
                    entry['state'] = 'identity_changed'; continue
                reused[stable].add(anchor)
                entry['_identity'] = stable  # Internal only; stripped below.
                literal = _literal(record.get('state'), percent=unit=='%')
                actual_unit = record.get('attributes', {}).get('unit_of_measurement')
                if literal is None:
                    entry['state'] = 'unavailable' if record.get('state') == 'unavailable' else 'unknown_value'
                elif actual_unit != unit:
                    entry['state'] = 'unit_unconfirmed'
                else:
                    entry.update(state='current', value=literal)
                    if unit == 'lx':
                        limits = _lux_range(record['attributes'], literal, anchor, eid, branch, helper, stable, digest)
                        if limits is not None:
                            entry['range'] = limits
            if branches and info['state'] == 'unproven':
                info['state'] = 'branches_found'
        if payload['state'] != 'limit':
            if len(rules) > MAX_RULES:
                payload['state'] = 'limit'
            elif payload['entries']:
                payload['state'] = 'branches_found'
            elif any(r['state'] == 'unavailable' for r in payload['rules']):
                payload['state'] = 'unavailable'
    effects = await read_effects(reviewed, configs, blueprint_reader, revision)
    project_afterrun(inventory, configs, states, revision, registry, effects, snapshot=snapshot)
    for (anchor, eid), effect in effects.items():
        if anchor not in zones:
            continue
        panel = zones[anchor]['light_configuration']
        after = panel.get('afterrun', {})
        verified = panel.pop('_verified_lux', None) or after.get('separation', {}).get('automation')
        if isinstance(effect, str) or verified != eid:
            panel['blueprint_blocked'] = effect if isinstance(effect, str) else after.get('blocked', 'effect_unknown')
            for entry in panel['entries']:
                if entry['automation'] == eid:
                    entry.pop('range', None)
                    entry['blueprint_blocked'] = panel['blueprint_blocked']
        else:
            # Bind a draft to the reviewed source as well as the saved instance.
            for entry in panel['entries']:
                if entry['automation'] == eid and 'range' in entry:
                    limits = entry['range']
                    limits['binding'] = revision([limits['binding'], effect[1]])
    for zone in zones.values():
        for entry in zone['light_configuration']['entries']:
            scope = reused.get(entry.pop('_identity', None), ())
            if scope:
                entry['scope'] = 'shared' if len(scope) > 1 else 'others_unproven'
                if len(scope) > 1:
                    entry['affected_zones'] = [zones[anchor]['name'] for anchor in sorted(scope)]

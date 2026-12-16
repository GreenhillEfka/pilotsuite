"""Fresh server-side Blueprint evidence. No YAML loader, file lookup or evaluation here.

Only an application-owned reader may supply Core substitutions. Its output is
checked against independently pinned local evidence, never accepted as a flag.
"""
import asyncio
import hashlib
import json
import re
from collections import Counter


PIN_KEYS = {'source', 'inputs', 'expanded', 'registry', 'timer_rule'}


def valid_pin(pin):
    return (isinstance(pin, dict) and set(pin) == PIN_KEYS and all(
        isinstance(v, str) and re.fullmatch('[a-f0-9]{64}', v) for v in pin.values()))


def _sample(record, row, cfg, digest):
    if not isinstance(record, dict) or set(record) != {'automation','instance','path','source','inputs','expanded'}:
        return 'reader_missing'
    if (record['automation'] != row['automation'] or digest(record['instance']) != row['revision']
            or digest(cfg) != row['revision'] or set(cfg) - {'id','alias','description','use_blueprint'}):
        return 'instance_changed'
    spec = cfg.get('use_blueprint')
    if (not isinstance(spec, dict) or set(spec) != {'path','input'} or not isinstance(spec['path'], str)
            or not spec['path'] or spec['path'] != record['path'] or not isinstance(spec['input'], dict)):
        return 'instance_changed'
    source = record['source']
    pin = row['effect']
    if (not isinstance(source, bytes) or not 0 < len(source) <= 128 * 1024
            or hashlib.sha256(source).hexdigest() != pin['source']):
        return 'source_changed'
    inputs = record['inputs']
    if (not isinstance(inputs, dict) or digest(inputs) != pin['inputs'] or
            any(k not in inputs or digest(inputs[k]) != digest(v) for k,v in spec['input'].items())):
        return 'inputs_changed'
    expanded = record['expanded']
    if not isinstance(expanded, dict) or digest(expanded) != pin['expanded']:
        return 'expansion_changed'
    # Freeze this observation even if a reader recycles mutable objects.
    raw = json.dumps(expanded, allow_nan=False)
    if len(raw) > 120 * 1024:
        return 'effect_unknown'
    result = json.loads(raw)
    for key in ('id', 'alias', 'description'):
        if key in cfg and result.get(key) == cfg[key] and isinstance(cfg[key], str):
            result.pop(key)
    return result


async def read_effects(reviewed, configs, reader, digest):
    rows = [r for r in reviewed if 'effect' in r]
    result = {}
    if not rows:
        return result
    counts = Counter(r['automation'] for r in reviewed)
    async def verify(row):
        eid = row['automation']
        cfg = configs.get(eid)
        if counts[eid] != 1 or not isinstance(cfg, dict) or not valid_pin(row['effect']):
            return 'instance_changed'
        if not callable(reader):
            return 'reader_missing'
        try:
            for _ in range(2):
                sample = _sample(await reader(eid), row, cfg, digest)
                if isinstance(sample, str):
                    return sample
            return sample, row['effect']
        except Exception:
            # Reader failure must not hide the rest of the zone inventory.
            return 'reader_missing'
    try:
        async with asyncio.timeout(2):
            for row in rows:
                result[row['anchor'],row['automation']] = await verify(row)
    except TimeoutError:
        return {(row['anchor'],row['automation']): 'reader_missing' for row in rows}
    return result


def registry_matches(pin, ids, registry, digest):
    """Role order: anchor, automation, helper, timer, timer rule, light, lux sensor."""
    if len(set(ids)) != len(ids):
        return False
    rows = []
    for eid in ids:
        item = registry.get(eid, {})
        values = [item.get(k) for k in ('id','platform','unique_id')]
        if (item.get('disabled_by') or not all(isinstance(v, str) and v for v in values)
                or not re.fullmatch('[a-f0-9]{32}', values[0])):
            return False
        rows.append([eid, *values])
    wanted = {r[1] for r in rows}
    if len(wanted) != len(rows) or sum(isinstance(r.get('id'), str) and r['id'] in wanted
                                      for r in registry.values()) != len(rows):
        return False
    return digest(rows) == pin['registry']

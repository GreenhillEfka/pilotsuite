"""Match a finite set of exclusive configuration branches. Never evaluate Jinja."""
from collections import Counter
import re


REFERENCE = re.compile(r"""\{\{\s*states\(\s*(['"])(input_number\.[a-z0-9_]{1,128})\1\s*\)\s*\|\s*int\s*\}\}""")


def _whole(value):
    if type(value) not in (str, int, float) or not re.fullmatch(r'(?:0|[1-9][0-9]{0,9})(?:\.0+)?', str(value)):
        return None
    n = int(str(value).partition('.')[0])
    return n if n <= 2147483647 else None


def _only(items):
    return items[0] if isinstance(items, list) and len(items) == 1 and isinstance(items[0], dict) else {}


def _choices(config, anchor, timer):
    if (set(config) - {'id','alias','description','mode','triggers','actions'}
            or config.get('mode', 'single') not in ('single','restart')
            or config.get('triggers') != [{'trigger':'state','entity_id':anchor,'to':'off'}]):
        return None
    choose = _only(config.get('actions'))
    branches = choose.get('choose')
    if set(choose) != {'choose'} or not isinstance(branches, list) or not 2 <= len(branches) <= 16:
        return None
    selector, stages = None, {}
    for i, branch in enumerate(branches):
        if not isinstance(branch, dict) or set(branch) != {'conditions','sequence'}:
            return None
        condition = _only(branch['conditions'])
        key, stage = condition.get('entity_id'), condition.get('state')
        if (not isinstance(key, str) or not re.fullmatch(r'input_select\.[a-z0-9_]{1,128}', key)
                or selector not in (None,key) or not isinstance(stage,str)
                or not re.fullmatch(r'[\w][\w .-]{0,47}', stage) or stage in ('unknown','unavailable')
                or stage in stages or condition != {'condition':'state','entity_id':key,'state':stage}):
            return None
        selector = key
        call = _only(branch['sequence'])
        data = call.get('data')
        duration = data.get('duration') if isinstance(data,dict) else None
        expr = duration.get('minutes') if isinstance(duration,dict) else None
        match = REFERENCE.fullmatch(expr) if isinstance(expr,str) and len(expr) <= 220 else None
        if (not match or call != {'action':'timer.start','target':{'entity_id':timer},
                                  'data':{'duration':{'minutes':expr}}}):
            return None
        stages[stage] = (i, match[2])
    return selector, stages


def project_stage(zone, timer, rule, config, snapshot, digest, assigned):
    anchor = zone['anchor_id']
    parsed = _choices(config, anchor, timer)
    if not parsed:
        return None
    selector, stages = parsed
    labels = [r['label_id'] for r in zone['area_labels'] if r['status'] == 'confirmed']
    helpers = [v[1] for v in stages.values()]
    if len(labels) != 1 or len(set(helpers)) != len(helpers):
        return None
    ids = [anchor, timer, rule, selector, *helpers]
    states = [r for r in snapshot['states'] if r['entity_id'] in ids]
    rows = [r for r in snapshot['entities'] if r['entity_id'] in ids]
    if any(Counter(r['entity_id'] for r in records) != Counter(ids) for records in (states, rows)):
        return None
    registry_ids = Counter(r.get('id') for r in snapshot['entities'])
    keys = Counter((r['entity_id'].split('.')[0],r.get('platform'),r.get('unique_id')) for r in snapshot['entities'])
    binding = {}
    for r in rows:
        eid, rid, platform, uid = r['entity_id'], r.get('id'), r.get('platform'), r.get('unique_id')
        domain = eid.split('.')[0]
        if (not isinstance(rid,str) or not re.fullmatch('[a-f0-9]{32}',rid) or registry_ids[rid] != 1
                or not isinstance(uid,str) or not uid or not platform or keys[domain,platform,uid] != 1
                or r.get('disabled_by') or (eid != anchor and platform != domain)
                or (eid in [selector,*helpers] and r.get('labels') != labels)):
            return None
        binding[eid] = [rid,platform,uid]
    if 'id' in config and config['id'] != binding[rule][-1]:
        return None
    by_id = {r['entity_id']:r for r in states}
    selection = by_id[selector]
    attrs = selection.get('attributes')
    options = attrs.get('options') if isinstance(attrs, dict) else None
    current = selection.get('state')
    if (not isinstance(current,str) or current not in stages or not isinstance(options,list)
            or not all(isinstance(s,str) for s in options) or Counter(options) != Counter(stages.keys())):
        return None
    index, helper = stages[current]
    if assigned and assigned != [helper]:
        return None
    row = by_id[helper]
    attrs = row.get('attributes')
    if not isinstance(attrs,dict) or attrs.get('unit_of_measurement') != 'min':
        return None
    value = _whole(row.get('state'))
    low, high, step = (_whole(attrs.get(k)) for k in ('min','max','step'))
    if (None in (value,low,high,step) or not low <= value <= high or not 0 < step <= high-low
            or (value-low) % step):
        return None
    result = dict(automation=rule, branch=f'actions[0].choose[{index}].sequence[0]',
                  revision=digest(config), stage=current, selector=selector, helper=helper,
                  value=value, min=low, max=high, step=step, unit='min')
    result['binding'] = digest([labels, binding, options, result])
    return result

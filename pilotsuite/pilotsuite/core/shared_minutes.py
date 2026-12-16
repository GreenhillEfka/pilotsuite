"""Direct, bounded syntax only. Project a parameter, not a duration or run."""
from collections import Counter
import re
from .stage_minutes import REFERENCE, _only, _whole


# The imported function remains opaque. Require both argument references and
# exactly the same output variable at every start. Never load a macro or template.
_CALL = re.compile(
    r"\{%\s*from\s+'[a-zA-Z0-9_-]+\.jinja'\s+import\s+([a-zA-Z_]\w*)\s*%\}\s*"
    r"\{\{\s*\1\(\s*([a-zA-Z_]\w*)\s*,\s*states\('((?:binary_sensor|sensor)\.[a-z0-9_]+)'\)\s*\)\s*\}\}")


def _variables(items):
    if not isinstance(items, dict) or len(items) != 2:
        return None
    direct = derived = None
    for name, expr in items.items():
        if (not isinstance(name, str) or not re.fullmatch('[a-zA-Z_][a-zA-Z_0-9]{0,62}', name)
                or name in ('trigger', 'this', 'states') or not isinstance(expr, str) or len(expr) > 320):
            return None
        ref, call = REFERENCE.fullmatch(expr), _CALL.fullmatch(expr)
        if ref:
            direct = name, ref[2]
        if call:
            derived = name, call
    if not direct or not derived or derived[1][2] != direct[0] or derived[1][1] in items:
        return None
    return direct[1], derived[1][3], derived[0]


def _triggers(rows, anchor, pulse, timer):
    if not isinstance(rows, list) or len(rows) != 3:
        return None
    expected = [dict(trigger='state', entity_id=anchor, to='off'),
                dict(trigger='state', entity_id=pulse, to='on'),
                dict(trigger='event', event_type='timer.finished', event_data={'entity_id':timer})]
    result = {}
    for row in rows:
        if not isinstance(row, dict):
            return None
        key = row.get('id')
        if not isinstance(key, str) or not re.fullmatch('[a-zA-Z0-9_-]{1,64}', key):
            return None
        for index, pattern in enumerate(expected):
            if row == dict(pattern, id=key):
                result[key] = index
    return result if set(result.values()) == {0, 1, 2} else None


def _paths(actions, triggers, timer, output):
    if not triggers or not isinstance(actions, list) or len(actions) != 2:
        return None
    uses, skipped, seen = [], [], set()
    for i, action in enumerate(actions):
        if not isinstance(action, dict):
            return None
        if set(action) == {'choose'} and isinstance(action['choose'], list) and len(action['choose']) == 2:
            branches = action['choose']
        elif set(action) == {'if','then'}:
            branches = [{'conditions':action['if'], 'sequence':action['then']}]
        else:
            return None
        for j, branch in enumerate(branches):
            if not isinstance(branch, dict) or set(branch) != {'conditions','sequence'}:
                return None
            condition = _only(branch['conditions'])
            key = condition.get('id')
            if (not isinstance(key,str) or key not in triggers or key in seen
                    or condition != {'condition':'trigger','id':key}):
                return None
            seen.add(key)
            item = _only(branch['sequence'])
            path = f'actions[{i}]'
            if triggers[key] == 2:
                if 'choose' not in action or set(item) != {'stop'} or not isinstance(item['stop'], str):
                    return None
                skipped.append(f'{path}.choose[{j}]')
                continue
            if item != {'action':'timer.start','target':{'entity_id':timer},
                        'data':{'duration':{'seconds':'{{ '+output+' }}'}}}:
                return None
            uses.append(path + (f'.choose[{j}].sequence[0]' if 'choose' in action else '.then[0]'))
    if len(uses) == 2 and len(skipped) == 1 and seen == set(triggers):
        return uses, skipped[0]
    return None


def project_common(zone, timer, rule, config, snapshot, digest, assigned):
    if (set(config) - {'id','alias','description','mode','variables','triggers','actions'}
            or config.get('mode','single') not in ('single','restart')):
        return None
    variables = _variables(config.get('variables'))
    if not variables:
        return None
    helper, pulse, output = variables
    anchor = zone['anchor_id']
    if assigned != [helper] or pulse == anchor:
        return None
    triggers = _triggers(config.get('triggers'), anchor, pulse, timer)
    paths = _paths(config.get('actions'), triggers, timer, output)
    if not paths:
        return None
    labels = [r['label_id'] for r in zone['area_labels'] if r['status'] == 'confirmed']
    if len(labels) != 1:
        return None
    ids = {anchor, rule, helper, timer, pulse}
    entities = snapshot['entities']
    rows = [r for r in entities if r['entity_id'] in ids]
    states = [r for r in snapshot['states'] if r['entity_id'] in ids]
    if any(Counter(r['entity_id'] for r in records) != Counter(ids) for records in (rows, states)):
        return None
    identities = Counter(r.get('id') for r in entities)
    def key(r):
        return r['entity_id'].split('.')[0], r.get('platform'), r.get('unique_id')
    keys = Counter(map(key, entities))
    binding = {}
    for row in rows:
        eid, rid = row['entity_id'], row.get('id')
        domain, platform, uid = key(row)
        if (not isinstance(rid,str) or not re.fullmatch('[a-f0-9]{32}',rid) or identities[rid] != 1
                or not isinstance(uid,str) or not uid or not platform or keys[key(row)] != 1
                or row.get('disabled_by') or (eid in (rule, helper, timer) and platform != domain)
                or (eid in (pulse, helper) and row.get('labels') != labels)):
            return None
        binding[eid] = [rid, platform, uid]
    if 'id' in config and config['id'] != binding[rule][-1]:
        return None
    state = next(r for r in states if r['entity_id'] == helper)
    attrs = state.get('attributes')
    if not isinstance(attrs, dict) or attrs.get('unit_of_measurement') != 'min':
        return None
    value = _whole(state.get('state'))
    lo, hi, step = (_whole(attrs.get(k)) for k in ('min','max','step'))
    if (None in (value,lo,hi,step) or not lo <= value <= hi or not 0 < step <= hi-lo or (value-lo)%step):
        return None
    result = dict(automation=rule, revision=digest(config), helper=helper, unit='min',
                  min=lo, max=hi, step=step, value=value, uses=paths[0], without_start=paths[1])
    result['binding'] = digest([labels,binding,result])
    return result

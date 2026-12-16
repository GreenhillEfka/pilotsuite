"""Read-only evidence for a single explicit vacancy → timer override. Never execute HA code."""
from math import ceil
from .organization import ENTITY, ROLES
from .presence_kernel import timestamp
from .stage_minutes import project_stage
from .shared_minutes import project_common
from .blueprint_effect import registry_matches


def _single(value):
    return value[0] if isinstance(value, list) and len(value) == 1 and isinstance(value[0], dict) else {}


def _fixed(config, anchor, timer, rule):
    # Deliberately narrow grammar. No alternate branch, implicit selector, alias
    # collision, disabled step, blueprint or template can supply the number.
    if not isinstance(config, dict) or set(config) - {'id', 'alias', 'description', 'mode', 'triggers', 'actions'}:
        return None
    if config.get('triggers') != [{'trigger': 'state', 'entity_id': anchor, 'to': 'off'}]:
        return None
    choose = _single(config.get('actions'))
    branch = _single(choose.get('choose'))
    if set(choose) != {'choose'} or set(branch) != {'conditions', 'sequence'}:
        return None
    if branch['conditions'] != [{'condition': 'state', 'entity_id': anchor, 'state': 'off'}]:
        return None
    call = _single(branch['sequence'])
    if (set(call) != {'action', 'target', 'data'} or call['action'] != 'timer.start'
            or call['target'] != {'entity_id': timer}):
        return None
    data = call['data']
    if not isinstance(data, dict) or set(data) != {'duration'}:
        return None
    duration = data['duration']
    if not isinstance(duration, dict) or len(duration) != 1:
        return None
    (key, value), = duration.items()
    unit = {'minutes': 'min', 'seconds': 's', 'hours': 'h'}.get(key)
    if unit is None or type(value) is not int or not 0 <= value <= 2**31 - 1:
        return None
    return {'value': value, 'unit': unit, 'automation': rule, 'branch': 'actions[0].choose[0].sequence[0]'}


def _separate_light(panel, anchor, owners, configs, states, rule, revision, registry, timer, effects):
    """Prove only the direct action of this complete definition, not downstream effects."""
    by_id = {r['automation']: r for r in panel['rules']}
    if len(by_id) != 2 or rule not in by_id or len(panel['entries']) != 1:
        return None
    light, = by_id.keys() - {rule}
    entry, = panel['entries']
    if (owners.get(light) != [anchor] or states.get(light, {}).get('state') != 'on'
            or by_id[light]['state'] != 'branches_found' or entry.get('automation') != light
            or entry.get('state') != 'current' or entry.get('unit') != 'lx'):
        return None
    original = configs.get(light)
    blueprint = entry.get('source') == 'reviewed_blueprint_input'
    if blueprint:
        effect = effects.get((anchor, light))
        if not isinstance(effect, tuple):
            return None
        cfg, pin = effect
    elif (entry.get('source') == 'native_automation_branch' and entry.get('branch') == '/triggers/0/below'
          and (anchor, light) not in effects):
        cfg = original
    else:
        return None
    if not isinstance(cfg, dict) or set(cfg) != {'triggers', 'conditions', 'actions', 'mode'}:
        return None
    trigger = _single(cfg['triggers'])
    sensor = trigger.get('entity_id')
    if (not isinstance(sensor, str) or not sensor.startswith('sensor.') or not ENTITY.fullmatch(sensor)
            or trigger != {'trigger': 'numeric_state', 'entity_id': sensor, 'below': entry.get('helper')}
            or cfg['mode'] != 'single' or cfg['conditions'] != [
                {'condition': 'state', 'entity_id': anchor, 'state': 'on'}]):
        return None
    action = _single(cfg['actions'])
    target = action.get('target')
    eid = target.get('entity_id') if isinstance(target, dict) else None
    # Exclude forwarding helpers and groups. No inference about unobserved
    # integrations: only a native single light record qualifies here.
    if (not isinstance(eid, str) or not ENTITY.fullmatch(eid) or not eid.startswith('light.')
            or registry.get(eid, {}).get('platform') != 'light'
            or 'entity_id' in states.get(eid, {}).get('attributes', {})
            or owners.get(eid) != [anchor] or states.get(eid, {}).get('state') not in ('on', 'off')
            or action != {'action': 'light.turn_on', 'target': {'entity_id': eid}}):
        return None
    try:
        digest, timer_digest = revision(original), revision(configs.get(rule))
    except (TypeError, ValueError, RecursionError):
        return None
    if (by_id[light].get('revision') != digest or by_id[rule].get('revision') != timer_digest
            or entry.get('range', {}).get('revision') != digest):
        return None
    if blueprint:
        attrs = states.get(sensor, {}).get('attributes', {})
        if (attrs.get('device_class') != 'illuminance' or attrs.get('unit_of_measurement') != 'lx'
                or timer_digest != pin['timer_rule'] or not registry_matches(pin,
                    [anchor, light, entry['helper'], timer, rule, eid, sensor], registry, revision)):
            return None
    return {'automation': light, 'revision': digest, 'timer_revision': timer_digest}


def project_afterrun(inventory, configs, states, revision, registry, effects=None, *, snapshot=None):
    """Use confirmed role edges and the same inventory/config reads as the zone panel."""
    owners = {}
    # Timers belong to the physical inventory, not the native rule collection.
    for zone in inventory['items']:
        physical = zone.get('physical_inventory', {})
        if physical.get('status') != 'current':
            continue
        for item in physical['entities']:
            if item['id'].startswith(('timer.', 'light.')) and not item.get('disabled'):
                for edge in item['relations']:
                    if edge['kind'] == 'native_membership':
                        owners.setdefault(item['id'], []).append(zone['anchor_id'])
    for row in inventory.get('native_objects', ()):
        if row.get('status') == 'member' and not row.get('disabled') and row['entity_id'].startswith('automation.'):
            owners[row['entity_id']] = [edge['anchor_id'] for edge in row['zone_links']
                                        if edge['kind'] == 'native_membership']
    observed = timestamp(inventory.get('observed_at'))
    for zone in inventory['items']:
        if (zone.get('status') != 'bound' or not zone.get('native_anchor_valid')
                or (zone.get('unconfirmed_saved_references') != 0 and not (
                    zone.get('unconfirmed_saved_references') == 1 and zone.get('only_duration_unconfirmed') is True))):
            continue
        anchor = zone['anchor_id']
        roles = {}
        for edge in zone['edges']:
            if edge['kind'] == 'organization_role':
                roles.setdefault(edge['role'], []).append(edge['target'])
        timers = roles.get(ROLES['presence_timer'][0], [])
        if len(timers) != 1 or owners.get(timers[0]) != [anchor]:
            continue
        timer, = timers
        record = states.get(timer, {})
        state = record.get('state')
        if state not in ('active', 'idle', 'paused'):
            continue
        result = {'timer': timer, 'state': state}
        zone['light_configuration']['afterrun'] = result
        if state == 'active' and observed is not None:
            end = timestamp(record.get('attributes', {}).get('finishes_at'))
            if end is not None:
                result['remaining_seconds'] = max(0, ceil(end - observed))
        # A lost helper invalidates the parameter, not an independently
        # registry-confirmed, uniquely owned timer observation.
        if zone.get('unconfirmed_saved_references') != 0:
            continue
        rules = roles.get(ROLES['presence_automations'][0], [])
        assigned = roles.get(ROLES['presence_duration'][0], [])
        if (roles.get(ROLES['presence_output'][0]) != [anchor]
                or len(rules) != 1 or owners.get(rules[0]) != [anchor]):
            continue
        rule, = rules
        panel = zone['light_configuration']
        if (panel['state'] in ('limit', 'unavailable', 'ambiguous_zone')
                or states.get(rule, {}).get('state') != 'on'):
            continue
        separation = None
        if len(panel['rules']) == 2:
            separation = _separate_light(panel, anchor, owners, configs, states, rule, revision, registry,
                                         timer, effects or {})
            if separation is None:
                if any('use_blueprint' in (configs.get(r['automation']) or {}) for r in panel['rules']):
                    result['blocked'] = 'effect_unknown'
                elif assigned and 'variables' in (configs.get(rule) or {}):
                    # No inference about a script or a dynamic target. The lux
                    # threshold may still be independently bound to its branch.
                    result['blocked'] = 'light_effect_unknown'
                    for entry in panel['entries']:
                        if entry.get('unit') == 'lx' and entry.get('automation') != rule:
                            entry['effect_unconfirmed'] = True
                continue
        elif (len(panel['rules']) != 1 or panel['rules'][0]['automation'] != rule
              or not panel['rules'][0].get('revision')):
            result['blocked'] = 'competing_rules'
            # A competing timer must block the setting, not a separately
            # verified lux input. Do not publish a separation or select a timer.
            if effects and len(panel['rules']) > 2 and len(panel['entries']) == 1:
                light = panel['entries'][0]['automation']
                if (anchor, light) in effects:
                    pair = dict(panel, rules=[r for r in panel['rules'] if r['automation'] in (rule, light)])
                    if len(pair['rules']) == 2 and _separate_light(
                            pair, anchor, owners, configs, states, rule, revision, registry, timer, effects):
                        panel['_verified_lux'] = light
            continue
        config = configs.get(rule)
        if snapshot and isinstance(config, dict) and 'variables' in config and assigned:
            shared = project_common(zone, timer, rule, config, snapshot, revision, assigned)
            matches = [r for r in panel['rules'] if r['automation'] == rule]
            if shared and len(matches) == 1 and matches[0].get('revision') == shared['revision']:
                result['shared_minutes'] = shared
                if separation:
                    result['separation'] = separation
            else:
                result['blocked'] = 'common_unknown'
            continue
        setting = None if assigned else _fixed(config, anchor, timer, rule)
        if setting is None and snapshot and isinstance(config, dict):
            choice = _single(config.get('actions')).get('choose')
            if isinstance(choice, list) and len(choice) > 1:
                setting = project_stage(zone, timer, rule, config, snapshot, revision, assigned)
                matches = [r for r in panel['rules'] if r['automation'] == rule]
                if not setting or len(matches) != 1 or matches[0].get('revision') != setting['revision']:
                    result['blocked'] = 'stage_unknown'
                    continue
        if setting is not None:
            result['setting'] = setting
            if separation:
                result['separation'] = separation

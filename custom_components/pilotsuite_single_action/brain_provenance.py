"""Small, read-only projection of an exact Core automation run.

Callers must resolve current native membership, never build it from browser input.
No history, config, context IDs, entity state values, or action targets are returned.
"""
from collections.abc import Mapping
from dataclasses import dataclass
import re


@dataclass(frozen=True)
class BrainBinding:
    anchor: str
    rule: str
    native_rule_id: str
    inputs: frozenset[str]


def field(obj, key):
    return obj.get(key) if isinstance(obj, Mapping) else getattr(obj, key, None)


def resolved_step_targets(entries, can_read):
    """Report only the explicit rendered destination, not a resulting device state."""
    if len(entries)!=1 or field(entries[0],'error'):
        return ()
    result=field(entries[0],'result')
    params=field(result,'params')
    if not isinstance(params,Mapping) or field(result,'running_script') is not False:
        return ()
    domain=params.get('domain')
    if domain not in ('light','switch','climate','fan','cover','media_player','vacuum','scene'):
        return ()
    target=params.get('target')
    data=params.get('service_data')
    if (not isinstance(target,Mapping) or set(target)!={'entity_id'} or not isinstance(data,Mapping)
            or {'entity_id','area_id','device_id','floor_id','label_id','exclude'} & set(data)):
        return ()
    ids=target['entity_id']
    if isinstance(ids,str):ids=[ids]
    if not isinstance(ids,(list,tuple)) or not 1<=len(ids)<=8:
        return ()
    pattern=re.compile(re.escape(domain)+r'\.[a-z0-9_]{1,128}')
    if any(not isinstance(entity,str) or not pattern.fullmatch(entity) or not can_read(entity) for entity in ids):
        return ()
    return tuple(sorted(set(ids)))


def project_trace(raw, binding, run_id, can_read=lambda _entity:False):
    if (not isinstance(raw, Mapping) or raw.get('domain') != 'automation'
            or raw.get('item_id') != binding.native_rule_id or raw.get('run_id') != run_id
            or raw.get('state') != 'stopped' or raw.get('not_triggered')
            or raw.get('error') or raw.get('script_execution') != 'finished'):
        return None
    steps = raw.get('trace')
    if not isinstance(steps, Mapping) or len(steps) > 160:
        return None
    triggers = [(key, rows) for key, rows in steps.items()
                if isinstance(key, str) and re.fullmatch(r'trigger/\d+', key)]
    if len(triggers) != 1:
        return None
    _, rows = triggers[0]
    if not isinstance(rows, (list, tuple)) or len(rows) != 1:
        return None
    trigger = field(field(rows[0], 'changed_variables'), 'trigger')
    if field(trigger, 'platform') not in ('state','numeric_state'):
        return None
    sensor = field(trigger, 'entity_id')
    if not isinstance(sensor, str) or sensor not in binding.inputs:
        return None
    after = field(trigger, 'to_state')
    cause = field(field(after, 'context'), 'id')
    context = raw.get('context')
    # HA's automation run assigns its own context with the triggering event as parent.
    if (field(after, 'entity_id') != sensor or not isinstance(cause, str) or not cause
            or not field(context, 'id') or field(context, 'parent_id') != cause):
        return None
    # A native action-step path proves a run reached a step, not a service dispatch.
    path=raw.get('last_step')
    if not isinstance(path,str) or not re.fullmatch(r'action/\d+(?:/[a-z_0-9]+)*',path):
        return None
    entries=steps.get(path)
    if not isinstance(entries,(list,tuple)) or not any(field(row,'path')==path for row in entries):
        return None
    targets=resolved_step_targets(entries,can_read)
    return {**({'resolved_targets':list(targets)} if targets else {}),'status':'confirmed_run','input':sensor,'rule':binding.rule,'action_path':path,
            'action_dispatch':'unconfirmed','effect':'unconfirmed'}


async def read_brain_run(*, resolve_scope, read_trace, run_id, can_read=lambda _entity:False):
    """resolve_scope rechecks actor identity, admin parity, and read permission.

    Each call returns a current BrainBinding or None. read_trace is Core's async
    trace getter bound to hass. Browser supplies only an exact selected run id.
    """
    if not isinstance(run_id, str) or not re.fullmatch(r'[0-9a-f]{32}', run_id):
        return None
    before = await resolve_scope()
    if not isinstance(before, BrainBinding) or not before.inputs:
        return None
    try:
        raw = await read_trace('automation.' + before.native_rule_id, run_id)
    except (KeyError, TimeoutError):
        return None
    after = await resolve_scope()
    if before != after:
        return None
    return project_trace(raw, before, run_id, can_read)


def bind_native_scope(user, anchor, rule, native_rule_id, sensors, permitted_rules, *, read_policy='read'):
    """Build only from a freshly validated zone anchor and its explicit registry memberships.

    Core trace/get is admin-only. Keep that boundary even though the receipt is
    reduced. Check per-entity read permission again, including for admins.
    """
    identities = (anchor, rule)
    if (not user or not user.is_admin or not all(isinstance(value,str) for value in (anchor,rule,native_rule_id))
            or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,160}', anchor)
            or not re.fullmatch(r'automation\.[a-z0-9_]{1,160}', rule)
            or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', native_rule_id)
            or rule not in permitted_rules
            or not all(user.permissions.check_entity(entity, read_policy) for entity in identities)):
        return None
    inputs = frozenset(sensor for sensor in sensors
                       if isinstance(sensor,str)
                       and re.fullmatch(r'(?:binary_sensor|sensor)\.[a-z0-9_]{1,160}', sensor)
                       and user.permissions.check_entity(sensor, read_policy))
    return BrainBinding(anchor, rule, native_rule_id, inputs)

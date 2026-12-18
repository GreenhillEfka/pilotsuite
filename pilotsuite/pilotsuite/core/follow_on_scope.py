"""Resolve a deliberately narrow current native configuration for review only."""
import re
from hashlib import sha256
import json

from aiohttp import ClientError
from ..ha.client import HomeAssistantError
from .follow_on_advisory import Scope
from .habitus_rule_graph import rule_scope
from .zone_light_configuration import revision

ANCHOR = re.compile(r'binary_sensor\.[a-z0-9_]{1,128}')
AUTOMATION = re.compile(r'automation\.[a-z0-9_]{1,128}')
LIGHT = re.compile(r'light\.[a-z0-9_]{1,128}')
SECONDS = {'hours': 3600, 'minutes': 60, 'seconds': 1}


def exact_override_free_delay(config, anchor):
    """Only direct state-for → off, no dynamic conditions or service targets."""
    if not isinstance(config, dict) or set(config) - {'id', 'alias', 'description', 'mode', 'triggers', 'actions'}:
        return None
    if config.get('mode', 'single') not in ('single', 'restart'):
        return None
    triggers, actions = config.get('triggers'), config.get('actions')
    if not isinstance(triggers, list) or len(triggers) != 1 or not isinstance(triggers[0], dict):
        return None
    if not isinstance(actions, list) or len(actions) != 1 or not isinstance(actions[0], dict):
        return None
    trigger, action = triggers[0], actions[0]
    duration = trigger.get('for')
    if {k:v for k,v in trigger.items() if k != 'for'} != {'trigger':'state','entity_id':anchor,'to':'off'}:
        return None
    if set(action) != {'action','target'} or action['action'] != 'light.turn_off':
        return None
    target = action['target']
    if not isinstance(target, dict) or set(target) != {'entity_id'}:
        return None
    output = target['entity_id']
    if not isinstance(output, str) or not LIGHT.fullmatch(output):
        return None
    if (not isinstance(duration, dict) or not duration or not set(duration) <= SECONDS.keys()
            or any(type(value) is not int or not 0 <= value <= 86400 for value in duration.values())):
        return None
    seconds = sum(SECONDS[key]*value for key,value in duration.items())
    return (seconds, output) if 0 < seconds <= 86400 else None


async def resolve_follow_on_scope(service, inventory_reader, anchor, rule):
    if not ANCHOR.fullmatch(anchor) or not AUTOMATION.fullmatch(rule):
        return None
    try:
        status, inventory, basis = await inventory_reader(service, include_snapshot=True)
        if status != 'current' or not inventory or not basis:
            return None
        snapshot, catalog = basis
        binding = rule_scope(inventory, catalog, anchor, rule)
        if not binding:
            return None
        key, relations, zone = binding
        physical = zone['physical_inventory']
        zid, zrev = zone.get('zone_id'), zone.get('revision')
        if (zone.get('status') != 'bound' or physical['status'] != 'current' or 'native_membership' not in relations
                or not isinstance(zid,str) or type(zrev) is not int or zrev < 0):
            return None
        if not any(row.get('entity_id') == rule and row.get('state') == 'on' for row in snapshot['states']):
            return None
        config = await service.client.automation_config(rule)
        plan = exact_override_free_delay(config, anchor)
        if plan is None:
            return None
        seconds, output = plan
        if not any(row['id'] == output and not row.get('disabled') and
                   any(edge['kind'] == 'native_membership' for edge in row['relations'])
                   for row in physical['entities']):
            return None
        identity = sha256(json.dumps(key, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()
        states = {row.get('entity_id'): row for row in snapshot['states']}
        witnesses = frozenset(row['id'] for row in physical['entities']
            if row['id'] != anchor and ANCHOR.fullmatch(row['id']) and not row.get('disabled')
            and any(edge['kind'] == 'native_membership' for edge in row['relations'])
            and states.get(row['id'], {}).get('attributes', {}).get('device_class') in ('occupancy', 'presence'))
        return Scope(zid, zrev, identity, revision(config)), seconds, (anchor, output, witnesses)
    except (HomeAssistantError, ClientError, TimeoutError, ValueError, TypeError, RecursionError):
        return None

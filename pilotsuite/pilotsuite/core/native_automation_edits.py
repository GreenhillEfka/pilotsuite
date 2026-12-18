"""Structured native automation draft. No persistence or execution."""
import hmac
import json
import re

from .native_authoring import Definition, DIGEST, NativeDraftBlocked, _checked, _mac, basis

SECTIONS = {'triggers': 'trigger', 'conditions': 'condition', 'actions': 'action'}
ENTITY = re.compile(r'[a-z_]+\.[a-z0-9_]+')
STATE = re.compile(r'[A-Za-z0-9_.-]{1,64}')


def _literal_targets(ids, domain=None):
    if type(ids) is str:
        ids = [ids]
    if (type(ids) is not list or not 1 <= len(ids) <= 64
            or any(type(i) is not str or not ENTITY.fullmatch(i)
                   or (domain and not i.startswith(domain + '.')) for i in ids)):
        raise NativeDraftBlocked('dynamic_or_unsupported_target')
    return set(ids)


def _candidate(step, section, field, value):
    if section == 'triggers' and field == 'for_seconds':
        kind = step.get('trigger', step.get('platform'))
        if (kind != 'state' or {'trigger', 'platform'} <= step.keys()
                or type(value) is not int or not 1 <= value <= 86400
                or set(step) - {'trigger', 'platform', 'entity_id', 'to', 'from', 'for', 'id', 'alias', 'enabled'}):
            raise NativeDraftBlocked('unsupported_trigger')
        previous = step.get('for')
        if ('for' in step and (type(previous) is not dict or set(previous) != {'seconds'}
                              or type(previous['seconds']) is not int)):
            raise NativeDraftBlocked('existing_duration_not_supported')
        return step, 'for', {'seconds': value}, _literal_targets(step.get('entity_id'))
    if section == 'conditions' and field == 'state':
        if (step.get('condition') != 'state' or type(value) is not str or not STATE.fullmatch(value)
                or type(step.get('state')) is not str or not STATE.fullmatch(step['state'])
                or set(step) - {'condition', 'entity_id', 'state', 'for', 'alias', 'enabled'}):
            raise NativeDraftBlocked('unsupported_condition')
        return step, 'state', value, _literal_targets(step.get('entity_id'))
    if section == 'actions' and field == 'brightness_pct':
        target, data = step.get('target'), step.get('data')
        if (step.get('action', step.get('service')) != 'light.turn_on'
                or {'action','service'} <= step.keys()
                or set(step) - {'action', 'service', 'target', 'data', 'alias', 'enabled'}
                or type(target) is not dict or target.keys() != {'entity_id'}
                or type(data) is not dict or set(data) - {'brightness_pct', 'transition'}
                or ('brightness_pct' in data and type(data['brightness_pct']) is not int)
                or type(value) is not int or not 1 <= value <= 100):
            raise NativeDraftBlocked('unsupported_action')
        return data, 'brightness_pct', value, _literal_targets(target['entity_id'], 'light')
    raise NativeDraftBlocked('unsupported_field')


def _prepare(source, secret, expected, zone_entities, edits):
    """Keep the resulting document server-side; this is not authority to write."""
    if type(source) is not Definition or source.domain != 'automation':
        raise NativeDraftBlocked('unsupported_domain')
    revision = basis(source, secret)
    if type(expected) is not str or not DIGEST.fullmatch(expected) or not hmac.compare_digest(revision, expected):
        raise NativeDraftBlocked('revision_conflict')
    if (type(zone_entities) not in (set, frozenset) or len(zone_entities) > 4000
            or source.entity_id not in zone_entities):
        raise NativeDraftBlocked('out_of_zone')
    if type(edits) is not list or not 1 <= len(edits) <= 12:
        raise NativeDraftBlocked('unsupported_edits')
    seen = set()
    diff = []
    private_diff = []
    doc = _checked(source)
    for item in edits:
        if type(item) is not dict or item.keys() != {'section','index','field','value'}:
            raise NativeDraftBlocked('unsupported_edit')
        section, index, field = item['section'], item['index'], item['field']
        if (type(section) is not str or section not in SECTIONS or type(index) is not int or index < 0
                or type(field) is not str or (section,index) in seen):
            raise NativeDraftBlocked('unsupported_path')
        seen.add((section,index))
        keys = set(doc) & {section, SECTIONS[section]}
        if len(keys) != 1:
            raise NativeDraftBlocked('ambiguous_section')
        key = next(iter(keys))
        rows = doc[key]
        if type(rows) is not list or index >= len(rows) or type(rows[index]) is not dict:
            raise NativeDraftBlocked('unsupported_path')
        container, key, value, targets = _candidate(rows[index], section, field, item['value'])
        if targets - zone_entities:
            raise NativeDraftBlocked('out_of_zone')
        if container.get(key) == value:
            continue
        op = 'replace' if key in container else 'add'
        diff.append({'section':section,'index':index,'field':field,'operation':op,'proposed':item['value']})
        private_diff.append([section,index,field,value])
        container[key] = value
    ticket = json.dumps(sorted(private_diff), ensure_ascii=True, separators=(',',':')).encode()
    return {'revision':revision, 'operations':diff,
            'draft':_mac(secret,b'native-structured-v1\x00' + revision.encode() + b'\x00' + ticket),
            'apply_supported':False}, doc


def structured_preview(source, secret, expected, zone_entities, edits):
    """Return only checked operations, never the source or reconstructed document."""
    public, _ = _prepare(source, secret, expected, zone_entities, edits)
    return public

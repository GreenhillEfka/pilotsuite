"""Private, read-only inventory of trusted Home Assistant rule definitions."""
import json
import re
from .rule_thresholds import threshold_sources
from .light_rule_evidence import switch_evidence
from .native_authoring import Definition, MAX_BYTES, NativeDraftBlocked, _constant, _mapping, basis
from ..domain.automation_inspection import inspect_automation
from ..ha.client import HomeAssistantError

DOMAINS = frozenset({'automation', 'script', 'scene'})
ENT = re.compile(r'[a-z_]+\.[a-z0-9_]+')
SOURCE_TYPES = frozenset({'native_editor', 'file', 'blueprint', 'synthetic', 'unknown'})


def inventory(source, secret, zone_entities):
    """Call only with server-owned definition evidence and admitted zone IDs."""
    if (type(source) is not Definition or source.domain not in DOMAINS or not isinstance(source.entity_id, str)
            or not ENT.fullmatch(source.entity_id) or source.entity_id.split('.', 1)[0] != source.domain):
        raise NativeDraftBlocked('unverified_source')
    if type(zone_entities) not in (set, frozenset) or len(zone_entities) > 4000 or any(
        not isinstance(entity, str) or not ENT.fullmatch(entity) for entity in zone_entities
    ) or source.entity_id not in zone_entities:
        raise NativeDraftBlocked('out_of_zone')
    source_class = source.source_class if isinstance(source.source_class, str) and source.source_class in SOURCE_TYPES else 'unknown'
    def redact(reason=None, *, revision=None, scope=None):
        return {'entity_id':source.entity_id,'source_class':source_class,'scope':scope,'reason':reason,
                'preview_revision':revision,'execution_allowed':False,'apply_supported':False}
    if source_class in ('synthetic','unknown'):
        return redact('no_native_source')
    if source.complete is not True or type(source.raw) is not bytes or not 1 <= len(source.raw) <= MAX_BYTES:
        return redact('incomplete_config')
    try:
        doc = json.loads(source.raw.decode('utf-8'),object_pairs_hook=_mapping,parse_constant=_constant)
    except (UnicodeError, RecursionError, ValueError):
        return redact('invalid_config')
    if not isinstance(doc, dict):
        return redact('invalid_config')
    if source_class == 'blueprint' or 'use_blueprint' in doc:
        source_class = 'blueprint'
        return redact('blueprint_not_expanded')
    revision = None
    if source_class == 'native_editor' and source.domain != 'scene':
        try:
            revision = basis(source, secret)
        except NativeDraftBlocked:
            return redact('native_preview_not_verified')
    if source.domain == 'scene':
        states = doc.get('entities')
        if not isinstance(states,dict) or len(states)>500 or any(not ENT.fullmatch(key) for key in states):
            return redact('unsupported_scene_definition')
        scope = {'sections':{'scene_members':len(states)}, 'known_zone_references':sorted(zone_entities.intersection(states)),
                 'outside_or_unassigned_references':len(set(states)-zone_entities),
                 'limitations':['stored_scene_states_not_exposed']}
    else:
        if source.domain == 'script':
            if not isinstance(doc.get('sequence'),list):
                return redact('unsupported_script_definition')
            doc = {'actions':doc['sequence']}
        try:
            ids = sorted(zone_entities)
            result = inspect_automation(doc,{'current_pattern':{'sources':ids},'fields':{'target_ids':ids}},source.entity_id)
        except (HomeAssistantError, RecursionError, TypeError, ValueError):
            return redact('unsupported_structure')
        refs = {ref for section in result['sections'].values() for step in section for ref in step['source_references']}
        scope = {'sections':{key:len(rows) for key,rows in result['sections'].items()},
                 'known_zone_references':sorted(refs),
                 'outside_or_unassigned_references':sum(step['other_reference_count']
                    for rows in result['sections'].values() for step in rows),
                 'limitations':sorted(set(result['limitations']) | {'structural_occurrences_only'})}
    if source.domain=='automation':
        scope['numeric_thresholds']=threshold_sources(doc,zone_entities)
        scope['switch_references']=switch_evidence(doc,zone_entities)
    return redact(revision=revision,scope=scope)

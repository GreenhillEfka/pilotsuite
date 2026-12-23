"""Read-only inventory of exact loaded stock AI Task entities; no dispatch.

This discovery is not approval for task execution and does not consult the
Home Assistant default-model settings or any provider credentials.
"""
from dataclasses import dataclass, field
from hashlib import sha256
import re

from .native_ai_task_contract import ProviderIdentity

VERIFIED_CORE = frozenset({'2026.12.2','2026.12.3'})
PROVIDER = 'openai_conversation'
IMPLEMENTATIONS = {
    'ai_task_data': ('OpenAITaskEntity', 1 | 2 | 4),
    'ai_task_evaluate': ('OpenAIEvaluationEntity', 2 | 8),
}
CAPABILITIES = ((1,'generate_data'),(4,'generate_image'),(8,'evaluate'))
_ENTITY = re.compile(r'ai_task\.[a-z0-9_]{1,128}')
_ID = re.compile(r'[A-Za-z0-9._-]{1,160}')


@dataclass(frozen=True, slots=True)
class CatalogueCandidate:
    identity: ProviderIdentity = field(repr=False)
    title: str
    capabilities: tuple[str, ...]
    subentry_id: str = field(repr=False)

    def public(self):
        return {'entity':self.identity.entity_id,'provider':'OpenAI',
                'title':self.title,'capabilities':list(self.capabilities)}


def stock_candidate(*, row, entry, subentry, entity, state, actor, can_read, ai_task_type, loaded_state):
    if (actor is None or actor.is_admin is not True or actor.is_active is not True or actor.system_generated is not False
            or row is None or row.platform!=PROVIDER or row.disabled_by is not None or row.hidden_by is not None
            or not isinstance(row.entity_id,str) or not _ENTITY.fullmatch(row.entity_id)
            or not can_read(actor,row.entity_id) or entry is None or entry.state is not loaded_state
            or entry.disabled_by is not None or entry.domain!=PROVIDER or subentry is None
            or row.config_entry_id!=entry.entry_id or row.config_subentry_id!=subentry.subentry_id):
        return None
    implementation=IMPLEMENTATIONS.get(subentry.subentry_type)
    if (not implementation or not isinstance(entity,ai_task_type) or entity.available is not True
            or (type(entity).__module__,type(entity).__name__)!=('homeassistant.components.openai_conversation.ai_task',implementation[0])
            or entity.entity_id!=row.entity_id or entity.entry is not entry or entity.subentry is not subentry
            or entity.unique_id!=row.unique_id or row.unique_id!=subentry.subentry_id
            or state is None or state.entity_id!=row.entity_id or state.state=='unavailable'):
        return None
    bits=entity.supported_features
    if (not isinstance(bits,int) or isinstance(bits,bool) or bits<=0 or bits&~implementation[1]
            or state.attributes.get('supported_features')!=int(bits)):
        return None
    capabilities=tuple(name for mask,name in CAPABILITIES if bits&mask)
    if not capabilities or not all(isinstance(value,str) and _ID.fullmatch(value) for value in (row.id,entry.entry_id,subentry.subentry_id)):
        return None
    # Discovery identity only: hash nonsecret IDs and capability declaration;
    # this explicitly does NOT attest a provider's configuration or tool policy.
    modified=getattr(entry,'modified_at',None)
    if modified is None or modified.utcoffset() is None:return None
    revision=sha256(('pilotsuite.ai-catalog.v2\0'+row.id+'\0'+entry.entry_id+'\0'+subentry.subentry_id+'\0'+modified.isoformat()+'\0'+str(int(bits))).encode()).hexdigest()
    identity=ProviderIdentity(row.entity_id,row.id,entry.entry_id,PROVIDER,revision,reviewed_data_only=False)
    title=row.name or row.original_name or row.entity_id
    return CatalogueCandidate(identity,str(title)[:100],capabilities,subentry.subentry_id)


def visible_stock_tasks(hass,actor):
    """Existing loaded components/registry only; never initialize providers."""
    from homeassistant.const import __version__ as core
    if (core not in VERIFIED_CORE or actor is None or actor.is_admin is not True or actor.is_active is not True
            or actor.system_generated is not False):return None
    if 'ai_task' not in hass.config.components:return ()
    from homeassistant.auth.permissions.const import POLICY_READ
    from homeassistant.components.ai_task.const import DATA_COMPONENT
    from homeassistant.components.ai_task.entity import AITaskEntity
    from homeassistant.config_entries import ConfigEntryState
    from homeassistant.helpers import entity_registry as er
    component=hass.data.get(DATA_COMPONENT)
    if component is None:return ()
    registry=er.async_get(hass)
    entries=hass.config_entries.async_entries(PROVIDER)
    if len(entries)>32:return None
    results=[];seen=set();count=0
    for entry in entries:
        for row in er.async_entries_for_config_entry(registry,entry.entry_id):
            count+=1
            if count>128:return None
            if row.domain!='ai_task' or row.entity_id in seen:continue
            seen.add(row.entity_id)
            subentry=entry.subentries.get(row.config_subentry_id)
            candidate=stock_candidate(row=row,entry=entry,subentry=subentry,
                entity=component.get_entity(row.entity_id),state=hass.states.get(row.entity_id),actor=actor,
                can_read=lambda principal,e:principal.permissions.check_entity(e,POLICY_READ),
                ai_task_type=AITaskEntity,loaded_state=ConfigEntryState.LOADED)
            if candidate:
                results.append(candidate)
                if len(results)>32:return None
    return tuple(sorted(results,key=lambda candidate:(candidate.title.casefold(),candidate.identity.entity_id)))


def checked_draft(candidates, choices):
    """Validate an explicit display-only draft, not a saved task binding."""
    allowed={name for _,name in CAPABILITIES}
    if type(choices) is not dict or set(choices)!=allowed:return None
    if any(v is not None and (not isinstance(v,str) or not _ENTITY.fullmatch(v)) for v in choices.values()):return None
    for name,value in choices.items():
        if value is not None and len([c for c in candidates if c.identity.entity_id==value and name in c.capabilities])!=1:
            return None
    return {'status':'draft','selected':dict(choices),'execution_available':False}

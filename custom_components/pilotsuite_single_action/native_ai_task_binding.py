"""Metadata-only choices in a dedicated subentry of the existing workspace.

No entity/platform registration, execution grant, provider request or secret.
"""
from collections.abc import Mapping
from hashlib import sha256
import json
import re
from types import MappingProxyType

from . import native_workspace_entry as workspace
from .native_ai_task_catalog import CAPABILITIES, VERIFIED_CORE, checked_draft

KIND='ai_task_provider_binding'
_NAMES=frozenset(name for _,name in CAPABILITIES)
_ID=re.compile(r'[A-Za-z0-9._-]{1,160}')
_HEX=re.compile(r'[0-9a-f]{64}')
_ENTITY=re.compile(r'ai_task\.[a-z0-9_]{1,128}')


def digest(value):
    return sha256(json.dumps(value,sort_keys=True,separators=(',',':')).encode()).hexdigest()


def owner_key(actor):
    value=getattr(actor,'id',None)
    if (getattr(actor,'is_active',None) is not True or getattr(actor,'is_admin',None) is not True
            or getattr(actor,'system_generated',None) is not False or not isinstance(value,str) or not _ID.fullmatch(value)):
        return None
    return 'pilotsuite_ai_catalogue_'+digest(['pilotsuite.ai-owner.v1',value])


def current_workspace(hass,source):
    from homeassistant.const import __version__ as core
    from homeassistant.config_entries import ConfigEntryState
    entry_id=getattr(source,'workspace_entry_id',None)
    if (core not in VERIFIED_CORE or not entry_id or not source._active() or hass.data.get(workspace.YAML_OWNER) is not False):return None
    entry=hass.config_entries.async_get_entry(entry_id)
    if (not workspace.is_workspace_entry(entry) or entry.state is not ConfigEntryState.LOADED
            or entry.update_listeners):return None
    return entry


def empty_choices():return {name:None for name in sorted(_NAMES)}


def valid_choices(value):
    if not isinstance(value,Mapping) or set(value)!=_NAMES:return False
    for row in value.values():
        if row is None:continue
        if (not isinstance(row,Mapping) or set(row)!={'entity','registry','config','subentry','integration','revision'}
                or row['integration']!='openai_conversation' or not isinstance(row['entity'],str) or not _ENTITY.fullmatch(row['entity'])
                or not all(isinstance(row[k],str) and _ID.fullmatch(row[k]) for k in ('registry','config','subentry'))
                or not isinstance(row['revision'],str) or not _HEX.fullmatch(row['revision'])):return False
    return True


def selection_records(candidates,choices):
    if checked_draft(candidates,choices) is None:return None
    result=empty_choices()
    for key,entity in choices.items():
        if entity is None:continue
        c=next(c for c in candidates if c.identity.entity_id==entity and key in c.capabilities)
        i=c.identity
        result[key]={'entity':i.entity_id,'registry':i.registry_id,'config':i.config_entry_id,
                     'subentry':c.subentry_id,'integration':i.integration,'revision':i.revision}
    return result if valid_choices(result) else None


def binding_state(entry,actor):
    key=owner_key(actor)
    if entry is None or key is None or not isinstance(entry.subentries,Mapping) or len(entry.subentries)>64:return None
    rows=[row for row in entry.subentries.values() if row.unique_id==key]
    if len(rows)>1:return None
    row=rows[0] if rows else None
    if row is None:choices=empty_choices()
    else:
        if (row.subentry_type!=KIND or not isinstance(row.data,Mapping) or set(row.data)!={'schema','choices'}
                or row.data['schema']!=1 or not valid_choices(row.data['choices'])):return None
        choices={k:dict(v) if v else None for k,v in row.data['choices'].items()}
    return row,choices,digest(['pilotsuite.ai-binding.v1',entry.entry_id,key,choices])


def public_binding(entry,actor,candidates):
    state=binding_state(entry,actor)
    if state is None:return {'persistence_available':False}
    _,stored,revision=state
    selected=empty_choices();stale=[]
    for capability,row in stored.items():
        if row is None:continue
        proposal=empty_choices();proposal[capability]=row['entity']
        current=selection_records(candidates,proposal)
        if current and current[capability]==row:selected[capability]=row['entity']
        else:stale.append(capability)
    return {'persistence_available':True,'saved':selected,'stale':stale,'binding_revision':revision}


def preview_binding(entry,actor,candidates,choices):
    state=binding_state(entry,actor);records=selection_records(candidates,choices)
    if state is None or records is None:return None
    return {'binding_revision':state[2],'selection_revision':digest(records),'persistence_available':True}


def save_binding(hass,entry,actor,candidates,choices,expected):
    from homeassistant.config_entries import ConfigSubentry
    if type(expected) is not dict or set(expected)!={'binding_revision','selection_revision','confirmed'} or expected['confirmed'] is not True:
        return None
    state=binding_state(entry,actor);records=selection_records(candidates,choices)
    if state is None or records is None or expected['binding_revision']!=state[2] or expected['selection_revision']!=digest(records):return None
    row,old,_=state
    if old!=records:
        data={'schema':1,'choices':records}
        if row is None:
            if len(entry.subentries)>=64:return None
            subentry=ConfigSubentry(data=MappingProxyType(data),subentry_type=KIND,title='PilotSuite AI Task – Auswahl',unique_id=owner_key(actor))
            if not hass.config_entries.async_add_subentry(entry,subentry):return None
        elif not hass.config_entries.async_update_subentry(entry,row,data=data):return None
    latest=binding_state(entry,actor)
    if not latest or latest[1]!=records:return None
    return {'status':'configuration_updated','execution_available':False,'saved':dict(choices),
            'binding_revision':latest[2]}

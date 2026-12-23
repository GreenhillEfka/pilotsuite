"""One read-only projection of the canonical Supervisor update entity.

Copied byte-for-byte into the native integration (separate Python runtimes).
It attests the HA entity's report, never the identity of the running App or
an installation/activation instruction.
"""
import math
import re

APP_SLUG='0d79c5e8_pilotsuite'
VERSION_RE=re.compile(r'[0-9A-Za-z.+_-]{1,80}')
_ENTITY_RE=re.compile(r'update\.[a-z0-9_]{1,128}')


def observe_store_version(registry,states,*,fresh):
    unknown={'source':'ha_update_entity','state':'unknown','installed_version':None,'latest_version':None}
    if fresh is not True:return unknown
    matches=[row for row in registry if isinstance(row,dict) and row.get('platform')=='hassio'
             and row.get('unique_id')==APP_SLUG+'_version_latest']
    if len(matches)!=1:return unknown
    row=matches[0];entity=row.get('entity_id')
    if (row.get('disabled_by') or not isinstance(entity,str) or not _ENTITY_RE.fullmatch(entity)):
        return unknown
    state=states.get(entity)
    if not isinstance(state,dict) or state.get('state') not in ('on','off'):return unknown
    attrs=state.get('attributes')
    if not isinstance(attrs,dict) or attrs.get('restored') or attrs.get('assumed_state'):return unknown
    installed,latest=attrs.get('installed_version'),attrs.get('latest_version')
    if any(not isinstance(value,str) or not VERSION_RE.fullmatch(value) for value in (installed,latest)):
        return unknown
    result=dict(unknown,entity_id=entity,installed_version=installed,latest_version=latest)
    progress=attrs.get('in_progress')
    if type(progress) not in (bool,int,float):return result
    if type(progress) in (int,float) and not 0<=progress<=100:return result
    if type(progress) is float and not math.isfinite(progress):return result
    if progress is True or (type(progress) in (int,float) and 0<progress<=100):return dict(result,state='installing')
    if state['state']=='on' and installed!=latest:return dict(result,state='available')
    if state['state']=='off' and installed==latest:return dict(result,state='current')
    if state['state']=='off' and attrs.get('skipped_version')==latest:return dict(result,state='skipped')
    return result

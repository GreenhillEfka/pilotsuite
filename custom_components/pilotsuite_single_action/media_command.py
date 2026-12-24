"""Allow only scoped, capability-backed simple media command payloads."""
from datetime import datetime
from enum import IntFlag
from math import isfinite
import re

COMMANDS={'play':'media_play','pause':'media_pause','volume':'volume_set',
          'volume_up':'volume_up','volume_down':'volume_down','source':'select_source','turn_on':'turn_on','turn_off':'turn_off'}

def media_sources(attrs):
    sources=attrs.get('source_list')
    if (not isinstance(sources,list) or not 1<=len(sources)<=64 or
            any(type(value) is not str or not value.strip() or len(value)>120 or any(ord(char)<32 for char in value) for value in sources)
            or len(set(sources))!=len(sources)):
        return ()
    return tuple(sources)


def allowed_media(attrs,kind,features,*,trusted_feature_type=None):
    mask=attrs.get('supported_features')
    # Native HA State retains its stock MediaPlayerEntityFeature IntFlag.
    # Only the trusted native adapter may select that exact enum class;
    # arbitrary IntFlag/int subclasses, bools and wire coercions stay denied.
    if type(mask) is trusted_feature_type and isinstance(mask,IntFlag):
        mask=int(mask)
    return (kind in COMMANDS and type(mask) is int and mask>=0 and not attrs.get('restored')
            and not attrs.get('assumed_state') and bool(mask & features.get(kind,0))
            and (kind!='source' or bool(media_sources(attrs))))


def sonos_singleton_group(entity,state,other_states):
    """Only exact reported self-group; reject a contradictory peer claim.

    Group-wide Sonos commands delegate to the coordinator. Current exclusive
    zone authority never grants an entire dynamic group. Local volume does
    not use this proof. No guessed group, joining, or coordinator redirection.
    """
    if (not state or state.entity_id!=entity or state.state in ('unknown','unavailable')
        or state.attributes.get('assumed_state') or state.attributes.get('restored')):
        return False
    group=state.attributes.get('group_members')
    if not isinstance(group,(list,tuple)) or tuple(group)!=(entity,):
        return False
    for other in other_states:
        if other is None or other.entity_id==entity:
            continue
        members=other.attributes.get('group_members')
        if isinstance(members,(list,tuple)) and entity in members:
            return False
    return True


def direct_volume_step(entity, entry, state, other_states):
    """Directional step is limited to known direct Android TV integrations.
    Aggregate ownership cannot be inferred merely from a media feature mask.
    """
    if (not entry or entry.entity_id!=entity or entry.platform not in ('androidtv','androidtv_remote')
            or not state or state.entity_id!=entity):
        return False
    group=state.attributes.get('group_members')
    if group is not None and (not isinstance(group,(list,tuple)) or tuple(group)!=(entity,)):
        return False
    return not any(other is not None and other.entity_id!=entity and
        isinstance(other.attributes.get('group_members'),(list,tuple)) and
        entity in other.attributes['group_members'] for other in other_states)

def media_command(kind,value,state,reported,features,*,trusted_feature_type=None):
    if not state or state.state in ('unavailable','unknown') or not allowed_media(
            state.attributes,kind,features,trusted_feature_type=trusted_feature_type):
        return None
    try:
        if not isinstance(reported,str) or len(reported)>50:
            return None
        stamp=datetime.fromisoformat(reported)
        if stamp.tzinfo is None or stamp!=state.last_updated:
            return None
    except (ValueError,TypeError):
        return None
    if kind=='volume':
        if type(value) not in (int,float) or not 0<=value<=1 or not isfinite(value):
            return None
        return COMMANDS[kind],{'volume_level':value}
    if kind in ('volume_up','volume_down') and state.state in ('off','standby'):
        return None
    if kind=='source':
        return (COMMANDS[kind],{'source':value}) if type(value) is str and value in media_sources(state.attributes) else None
    if kind=='turn_on' and state.state not in ('off','standby') or kind=='turn_off' and state.state in ('off','standby'):
        return None
    return (COMMANDS[kind],{}) if value is None else None


ANDROIDTV_KEYS={'up':'UP','down':'DOWN','left':'LEFT','right':'RIGHT',
                'select':'CENTER','back':'BACK','home':'HOME','menu':'MENU'}


def matching_androidtv_remote(player, rows, permitted, available, *, scoped, device):
    """One exact current ADB player/remote pair, never a name-based fallback.

    Count peers before ACL filtering: hidden/denied/foreign peers cannot make
    an otherwise ambiguous device appear uniquely authorized. Return only
    the expected opaque registry identity of the independently scoped remote.
    """
    if (not player or player.platform!='androidtv' or not player.device_id or
            not player.config_entry_id or player.disabled or player.hidden_by or
            not device or device.id!=player.device_id or device.disabled_by or
            player.config_entry_id not in device.config_entries):
        return None
    peers=[row for row in rows if row.platform==player.platform and row.device_id==player.device_id
           and row.domain in ('media_player','remote')]
    players=[row for row in peers if row.domain=='media_player']
    matches=[row for row in peers if row.domain=='remote']
    if len(players)!=1 or players[0] is not player or len(matches)!=1:
        return None
    remote=matches[0]
    if remote.config_entry_id!=player.config_entry_id:return None
    registry_id=getattr(remote,'id',None)
    if (not isinstance(registry_id,str) or not re.fullmatch(r'[a-f0-9]{32}',registry_id) or
            sum(getattr(row,'id',None)==registry_id for row in rows)!=1 or
            sum(row.entity_id==remote.entity_id for row in rows)!=1 or
            not re.fullmatch(r'remote\.[a-z0-9_]{1,128}',remote.entity_id) or
            (remote.area_id or device.area_id)!=(player.area_id or device.area_id) or
            remote.entity_id not in scoped or remote.disabled or remote.hidden_by or
            not permitted(remote.entity_id) or not available(remote.entity_id)):
        return None
    return {'entity':remote.entity_id,'registry_id':registry_id}


def expected_androidtv_remote(binding, entity, registry_id):
    """No rematching an old rendered control to a new registry identity."""
    return bool(binding and binding['entity']==entity and binding['registry_id']==registry_id)


def androidtv_remote_command(binding, request, player_state):
    """Use exactly the rendered remote and existing fresh player state."""
    if (not expected_androidtv_remote(binding,request.get('remote_entity'),request.get('remote_registry_id')) or
            not player_state or player_state.entity_id!=request.get('entity') or
            player_state.state in ('unknown','unavailable') or player_state.attributes.get('restored') or
            player_state.attributes.get('assumed_state') or 'value' in request or 'source' in request):
        return None
    reported=request.get('revision');key=ANDROIDTV_KEYS.get(request.get('key'))
    try:
        if not key or not isinstance(reported,str) or len(reported)>50 or datetime.fromisoformat(reported)!=player_state.last_updated:
            return None
    except (ValueError,TypeError):return None
    return {'entity_id':binding['entity'],'command':[key]}

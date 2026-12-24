"""Allow only scoped, capability-backed simple media command payloads."""
from datetime import datetime
from math import isfinite

COMMANDS={'play':'media_play','pause':'media_pause','volume':'volume_set',
          'volume_up':'volume_up','volume_down':'volume_down','source':'select_source','turn_on':'turn_on','turn_off':'turn_off'}

def media_sources(attrs):
    sources=attrs.get('source_list')
    if (not isinstance(sources,list) or not 1<=len(sources)<=64 or
            any(type(value) is not str or not value.strip() or len(value)>120 or any(ord(char)<32 for char in value) for value in sources)
            or len(set(sources))!=len(sources)):
        return ()
    return tuple(sources)


def allowed_media(attrs,kind,features):
    mask=attrs.get('supported_features')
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

def media_command(kind,value,state,reported,features):
    if not state or state.state in ('unavailable','unknown') or not allowed_media(state.attributes,kind,features):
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


def matching_androidtv_remote(player, rows, permitted, available):
    """Match one exact existing HA Android TV remote, never by display name."""
    if (not player or player.platform!='androidtv' or not player.device_id or
            not player.config_entry_id):
        return None
    matches=[row for row in rows if row.domain=='remote' and row.platform==player.platform
             and row.device_id==player.device_id and row.config_entry_id==player.config_entry_id
             and (not row.area_id or row.area_id==player.area_id)]
    if len(matches)!=1:
        return None
    remote=matches[0]
    return (remote.entity_id if not remote.disabled and not remote.hidden_by and
            permitted(remote.entity_id) and available(remote.entity_id) else None)

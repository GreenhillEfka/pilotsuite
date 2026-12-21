"""Allow only scoped, capability-backed simple media command payloads."""
from datetime import datetime
from math import isfinite

COMMANDS={'play':'media_play','pause':'media_pause','volume':'volume_set'}


def allowed_media(attrs,kind,features):
    mask=attrs.get('supported_features')
    return (kind in COMMANDS and type(mask) is int and mask>=0 and not attrs.get('restored')
            and not attrs.get('assumed_state') and bool(mask & features[kind]))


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

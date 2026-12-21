"""Canonical private managed-scene device-action configuration, no execution."""
import re
from collections.abc import Mapping

DOMAIN="pilotsuite_single_action"
KIND="managed_scene_dedicated_device_action"
ACTION_TYPE="activate_enrolled_managed_scene"
DEVICE_IDENTIFIER=(DOMAIN,"managed-scene-actions-v1")


def device_action_config(config):
    if (not isinstance(config,dict) or set(config)!={"domain","type","device_id","scene_uid"}
        or config["domain"]!=DOMAIN or config["type"]!=ACTION_TYPE
        or not isinstance(config["device_id"],str) or not re.fullmatch(r"[a-f0-9]{32}",config["device_id"])
        or not isinstance(config["scene_uid"],str) or not re.fullmatch(r"pilotsuite_[a-f0-9]{32}",config["scene_uid"])):
        return None
    return dict(config)


def exact_device_scene_step(rule,step,scene_uid,device):
    if (type(step) is not int or not 0<=step<128 or not isinstance(rule,Mapping)
        or "use_blueprint" in rule):
        return None
    keys=set(rule)&{"action","actions"}
    if len(keys)!=1:return None
    rows=rule[next(iter(keys))]
    if not isinstance(rows,list) or len(rows)>128 or step>=len(rows):return None
    config=device_action_config(rows[step])
    if not config or config["scene_uid"]!=scene_uid or config["device_id"]!=device:return None
    return config


def exact_companion_device(row,entry_id):
    """No alias, ordinary device, or a device linked to multiple integrations."""
    return bool(row and entry_id and not row.disabled_by
                and row.identifiers=={DEVICE_IDENTIFIER} and row.config_entry_id==entry_id
                and not row.via_device_id and not row.connections)

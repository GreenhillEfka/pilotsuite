"""Private correlation of a verified direct light action with a separate HA report."""
from dataclasses import dataclass
from datetime import datetime, timedelta
import re

from .brain_mcp import _instant


@dataclass(frozen=True, repr=False)
class DirectLightAction:
    entity: str
    context: str
    state: str
    occurred: datetime


def direct_light_action(raw, path, approved):
    try:
        if not isinstance(approved,str) or not re.fullmatch(r'light\.[a-z0-9_]{1,128}',approved):
            return None
        if raw.get('error') is not None or raw.get('state') != 'stopped' or raw.get('script_execution') != 'finished':
            return None
        steps = raw['trace'][path]
        if not isinstance(steps,list) or len(steps)!=1 or steps[0].get('error') is not None:
            return None
        result = steps[0]['result']
        params = result['params']
        if result.get('running_script') is not False or params['domain']!='light' or params['service'] not in ('turn_on','turn_off'):
            return None
        target,data = params.get('target',{}),params.get('service_data')
        if not isinstance(target,dict) or not isinstance(data,dict):
            return None
        if set(target)-{'entity_id'} or set(data)-{'entity_id','brightness','brightness_pct','transition'}:
            return None
        ids = [part['entity_id'] for part in (target,data) if 'entity_id' in part]
        if not ids or any(item not in (approved,[approved]) for item in ids):
            return None
        ctx = raw['context']['id']
        if not isinstance(ctx,str) or re.fullmatch(r'[A-Za-z0-9_-]{16,64}',ctx) is None:
            return None
        return DirectLightAction(approved,ctx,'on' if params['service']=='turn_on' else 'off',
                                 _instant(steps[0]['timestamp']))
    except (AttributeError,KeyError,TypeError,ValueError,OverflowError):
        return None


def observed_light_receipt(action,event):
    if not isinstance(action,DirectLightAction):
        return None
    try:
        old,new = event['old_state'],event['new_state']
        if (event['entity_id']!=action.entity or old['entity_id']!=action.entity or new['entity_id']!=action.entity
                or old['state'] not in ('on','off') or old['state']==action.state or new['state']!=action.state
                or new['context']['id']!=action.context):
            return None
        stamp = _instant(new['last_changed'])
        if not timedelta(0)<=stamp-action.occurred<=timedelta(seconds=15):
            return None
        return dict(kind='device',source='ha-native:device',timestamp=stamp.isoformat(timespec='seconds').replace('+00:00','Z'),
                    text='Passende separate Zustandsmeldung in Home Assistant. Physische Wirkung nicht bestätigt.')
    except (AttributeError,KeyError,TypeError,ValueError,OverflowError):
        return None

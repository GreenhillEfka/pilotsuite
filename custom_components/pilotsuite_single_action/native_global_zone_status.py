"""Staged Core-wide read-only presence response with explicit global enrollment."""
from hashlib import sha256

import probatio as vol
from homeassistant.auth import EVENT_USER_UPDATED,EVENT_USER_REMOVED
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api as ws
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import SupportsResponse,callback
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.storage import Store
from . import DOMAIN
from .global_zone_status_policy import GlobalZoneStatusPolicy,valid_anchor
from .services import _active_workspace,_error

GLOBAL_ZONE_STATUS_READY=False
SERVICE='get_enrolled_zone_status'
_OPERATIONS={'status':set(),'enroll':{'revision','confirmed'},'revoke':{'revision','confirmed'}}


def valid_admin(user):
    return bool(user and isinstance(user.id,str) and user.id and user.is_active is True and
                user.system_generated is False and user.is_admin is True)


def anchor_scope(hass,user,anchor):
    """Exact direct zone identity; no inherited area, device or name guesses."""
    if not valid_admin(user) or not valid_anchor(anchor) or not user.permissions.check_entity(anchor,POLICY_READ):return None
    return anchor_identity(hass,anchor)


def anchor_identity(hass,anchor):
    registry=er.async_get(hass)
    if len(registry.entities)>20000:return None
    row=registry.async_get(anchor)
    if (not row or row.entity_id!=anchor or row.domain!='binary_sensor' or row.disabled or row.hidden_by
            or row.platform in ('group','template','switch_as_x') or not isinstance(row.id,str) or not row.id
            or not isinstance(row.unique_id,str) or not row.unique_id or not row.area_id or 'habitus_zone' not in row.labels):return None
    area=ar.async_get(hass).async_get_area(row.area_id)
    labels=lr.async_get(hass)
    if not area or not labels.async_get_label('habitus_zone'):return None
    tags={tag for tag in row.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    if len(tags)!=1:return None
    tag=next(iter(tags))
    if any(entry.entity_id!=anchor and 'habitus_zone' in entry.labels and tag in entry.labels
           for entry in registry.entities.values()):return None
    state=hass.states.get(anchor)
    kind=state.attributes.get('device_class') if state else None
    if kind not in ('presence','occupancy') or 'entity_id' in state.attributes:return None
    if any(value is not None and value!=kind for value in (getattr(row,'device_class',None),getattr(row,'original_device_class',None))):return None
    return sha256(repr((anchor,row.id,row.unique_id,row.platform,row.area_id,kind,tag,
                         sorted(row.labels),sorted(area.labels))).encode()).hexdigest()


def anchor_presence(hass,anchor):
    state=hass.states.get(anchor)
    return state.state if state and state.state in ('on','off') and not (
        state.attributes.get('restored') or state.attributes.get('assumed_state')) else 'unknown'


def register_global_zone_status(hass,source):
    if GLOBAL_ZONE_STATUS_READY is not True:return None
    serving=lambda:_active_workspace(hass) is source
    policy=GlobalZoneStatusPolicy(Store(hass,1,DOMAIN+'.global_zone_status',private=True,atomic_writes=True),
        principal=source._principal,owner=hass.auth.async_get_user,scope=lambda user,anchor:anchor_scope(hass,user,anchor),
        serving=serving,valid_user=valid_admin,presence=lambda anchor:anchor_presence(hass,anchor))

    @callback
    def stopped(_):policy.stop()
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,stopped)

    @callback
    def user_changed(event):policy.invalidate_owner(event.data.get('user_id'))
    hass.bus.async_listen(EVENT_USER_UPDATED,user_changed)
    hass.bus.async_listen(EVENT_USER_REMOVED,user_changed)

    @callback
    def registry_changed(event):
        entity=event.data.get('entity_id')
        previous=event.data.get('old_entity_id')
        changed=None
        if event.event_type==er.EVENT_ENTITY_REGISTRY_UPDATED:
            row=er.async_get(hass).async_get(entity) if isinstance(entity,str) else None
            changes=event.data.get('changes') or {}
            old_labels=changes.get('labels') or ()
            if (entity not in policy.active and previous not in policy.active and
                    (not row or 'habitus_zone' not in row.labels) and 'habitus_zone' not in old_labels):return
            structural={'entity_id','unique_id','platform','area_id','labels','hidden_by','disabled_by','device_class','original_device_class'}
            if event.data.get('action')=='update' and not previous and not structural & changes.keys():return
            changed=previous if previous in policy.active else entity if entity in policy.active else None
        # A renamed/relabelled active anchor must be explicitly confirmed
        # again, even if a subsequent edit restores the old fingerprint.
        policy.invalidate_scope(lambda anchor:anchor_identity(hass,anchor),changed)
    for event_type in (er.EVENT_ENTITY_REGISTRY_UPDATED,ar.EVENT_AREA_REGISTRY_UPDATED,lr.EVENT_LABEL_REGISTRY_UPDATED):
        hass.bus.async_listen(event_type,registry_changed)


    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/global_zone_status',vol.Required('anchor'):str,
        vol.Required('operation'):vol.In(tuple(_OPERATIONS)),vol.Optional('revision'):str,vol.Optional('confirmed'):bool})
    @ws.async_response
    async def command(_hass,connection,msg):
        operation=msg['operation']
        if set(msg)-{'id','type','anchor','operation'}!=_OPERATIONS[operation]:
            connection.send_error(msg['id'],'unavailable','Global zone scope unavailable');return
        subscriptions=connection.subscriptions
        key=('pilotsuite','global-zone-status',id(policy))
        if key in subscriptions:
            connection.send_error(msg['id'],'unavailable','Global zone scope unavailable');return
        live=True
        def disconnected():
            nonlocal live
            live=False
        subscriptions[key]=disconnected
        try:
            result=await policy.command(connection,msg['anchor'],operation,msg.get('revision'),msg.get('confirmed',False),
                live=lambda:live and subscriptions.get(key) is disconnected)
        except (ValueError,TypeError,AttributeError,RuntimeError,KeyError):result=None
        finally:
            if subscriptions.get(key) is disconnected:subscriptions.pop(key,None)
        if result is None:connection.send_error(msg['id'],'unavailable','Global zone scope unavailable')
        else:connection.send_result(msg['id'],result)

    async def response(call):
        try:result=await policy.read(call.data['anchor'],call.context)
        except (ValueError,TypeError,AttributeError,RuntimeError,KeyError):result=None
        if result is None:raise _error('zone_context_unavailable')
        return result

    def exact_anchor(value):
        if not valid_anchor(value):raise vol.Invalid('exact anchor required')
        return value

    ws.async_register_command(hass,command)
    hass.services.async_register(DOMAIN,SERVICE,response,
        schema=vol.Schema({vol.Required('anchor'):exact_anchor}),
        supports_response=SupportsResponse.ONLY)
    return policy

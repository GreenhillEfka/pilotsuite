"""Core-owned direct memberships only. No app RPCs, credentials or grants inferred from labels."""
from contextlib import asynccontextmanager
from hashlib import sha256
import json
from pathlib import Path
import probatio as vol
from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
from homeassistant.components import websocket_api as ws, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr, device_registry as dr
from . import Binding, DOMAIN
from .executor import Executor

PANEL = 'pilotsuite-zone'
DOMAINS = ('light','switch','media_player','fan')


def current(hass, anchor, entity):
    registry = er.async_get(hass)
    a, e = registry.async_get(anchor), registry.async_get(entity)
    if (not a or not e or a.entity_id != anchor or e.entity_id != entity or a.disabled or e.disabled
            or a.domain != 'binary_sensor' or 'habitus_zone' not in a.labels or not a.unique_id
            or not e.unique_id or e.domain not in DOMAINS or e.entity_category is not None
            or e.platform in ('group','template','switch_as_x') or e.hidden_by):
        return None
    astate, state = hass.states.get(anchor), hass.states.get(entity)
    if (not astate or astate.state not in ('on','off') or
            astate.attributes.get('device_class') not in ('presence','occupancy') or not state
            or state.state not in ('on','off','playing','paused','idle') or 'entity_id' in state.attributes
            or state.attributes.get('assumed_state') or state.attributes.get('restored')):
        return None
    if astate.attributes.get('restored') or astate.attributes.get('assumed_state') or a.hidden_by:
        return None
    if e.domain=='media_player' and state.attributes.get('group_members') not in (None,[],[entity]):
        return None
    if e.domain!='media_player' and state.state not in ('on','off'):
        return None
    if e.domain=='switch' and state.attributes.get('device_class')!='outlet':
        return None
    devices = dr.async_get(hass)
    def device(row):return devices.async_get(row.device_id) if row.device_id else None
    for row in (a,e):
        if row.device_id and (not device(row) or device(row).disabled_by):return None
    area = ar.async_get(hass).async_get_area(a.area_id or getattr(device(a),'area_id',None))
    if not area or not lr.async_get(hass).async_get_label('habitus_zone'):return None
    labels = lr.async_get(hass)
    tags = {t for t in a.labels & area.labels if t!='habitus_zone' and labels.async_get_label(t)}
    if len(tags)!=1:return None
    tag, = tags
    anchors = [x for x in registry.entities.values() if 'habitus_zone' in x.labels]
    target_labels = e.labels | set(getattr(device(e),'labels',()))
    if ('habitus_zone' in target_labels or tag not in target_labels or any(x.id!=a.id and tag in x.labels for x in anchors)
            or any((x.labels & target_labels)-{'habitus_zone',tag} for x in anchors)):
        return None
    features = state.attributes.get('supported_features',0)
    if type(features) is not int or features<0:return None
    data = [tag,area.id,sorted(area.labels),features,state.attributes.get('device_class'),state.name,astate.name]
    for row in (a,e):
        data.append([row.id,row.entity_id,row.platform,row.unique_id,row.device_id,row.area_id,sorted(row.labels),
                     getattr(device(row),'area_id',None), sorted(getattr(device(row),'labels',()))])
    revision = sha256(json.dumps(data,separators=(',',':')).encode()).hexdigest()
    return Binding(anchor,e.id,revision,entity),state


def capable(hass, state, action):
    domain = state.entity_id.split('.')[0]
    feature = {'media_player':(128,256),'fan':(32,16)}.get(domain)
    return (action in ('turn_on','turn_off') and hass.services.has_service(domain,action)
            and (not feature or bool(state.attributes.get('supported_features',0) & feature[action=='turn_off'])))


class NativeBindings:
    domains = DOMAINS
    def __init__(self,hass):self.hass=hass
    def valid(self,binding):
        if not binding.member_id:return False
        result=current(self.hass,binding.zone_id,binding.member_id)
        return bool(result and result[0]==binding)
    async def matches(self,binding):return self.valid(binding)
    @asynccontextmanager
    async def fence(self,binding):
        # Registry, state and dispatch share Core's event loop. Recheck synchronously
        # in Executor after the last await; no remote lock or recoverable ticket.
        yield lambda: self.valid(binding)


async def register(hass,source):
    peer=NativeBindings(hass)
    source.peer=peer
    executor=Executor(source,peer.fence)
    schema={vol.Required('anchor'):str,vol.Required('entity'):str}
    async def load(connection,msg):
        user=await source._principal(connection)
        if not user or not source._active() or not all(user.permissions.check_entity(msg[k],POLICY_READ) for k in ('anchor','entity')):return None
        result=current(hass,msg['anchor'],msg['entity'])
        if not result:return None
        binding,state=result
        return user,binding,state

    @ws.websocket_command({'type':DOMAIN+'/inspect',**schema})
    @ws.async_response
    async def inspect(_hass,connection,msg):
        found=await load(connection,msg)
        if not found:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        user,binding,state=found
        action='turn_on' if state.state=='off' else 'turn_off'
        allowed=capable(hass,state,action) and bool(await source.prepare(connection,binding,action))
        latest=await load(connection,msg)
        if not latest or latest[1]!=binding or latest[2].last_updated!=state.last_updated:
            connection.send_error(msg['id'],'changed','Refresh required');return
        reply={'revision':binding.revision,'entity':state.entity_id,'value':state.state,'context':state.context.id,
               'reported':state.last_updated.isoformat(),'action':action if allowed else None,
               'name':state.name,'zone':hass.states.get(binding.zone_id).name}
        if user.is_admin:reply['registry_id']=binding.registry_id
        connection.send_result(msg['id'],reply)

    @ws.websocket_command({'type':DOMAIN+'/preview',**schema,vol.Required('revision'):str,vol.Required('reported'):str,vol.Required('action'):str})
    @ws.async_response
    async def preview(_hass,connection,msg):
        found=await load(connection,msg)
        if found:
            _,binding,state=found
            action='turn_on' if state.state=='off' else 'turn_off'
            if (binding.revision==msg['revision'] and state.last_updated.isoformat()==msg['reported']
                    and action==msg['action'] and capable(hass,state,action)):
                proof=await executor.prepare(connection,binding,action,observed=state.last_updated)
                if proof:
                    connection.send_result(msg['id'],{'proof':proof});return
        connection.send_error(msg['id'],'unavailable','Refresh required')

    @ws.websocket_command({'type':DOMAIN+'/confirm',vol.Required('proof'):str})
    @ws.async_response
    async def confirm(_hass,connection,msg):
        receipt=await executor.confirm(connection,msg['proof'],msg)
        if receipt is None:connection.send_error(msg['id'],'refused','Refresh required')
        else:connection.send_result(msg['id'],receipt)

    for command in (inspect,preview,confirm):ws.async_register_command(hass,command)
    url='/pilotsuite-single-action/zone-v1.js'
    await hass.http.async_register_static_paths([StaticPathConfig(url,str(Path(__file__).with_name('zone.js')),False)])
    await panel_custom.async_register_panel(hass,PANEL,'ps-zone-action',module_url=url,require_admin=False)

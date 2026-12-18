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
DOMAINS = ('light','switch','media_player','fan','input_number','input_boolean')
CONTROL_LABEL = 'pilotsuite_control'
from .parameters import DIM, MINUTES, brightness, limits, minutes_source, whole, command


def current(hass, anchor, entity):
    registry = er.async_get(hass)
    a, e = registry.async_get(anchor), registry.async_get(entity)
    if (not a or not e or a.entity_id != anchor or e.entity_id != entity or a.disabled or e.disabled
            or a.domain != 'binary_sensor' or 'habitus_zone' not in a.labels or not a.unique_id
            or not e.unique_id or e.domain not in DOMAINS or e.entity_category is not None
            or e.platform in ('template','switch_as_x') or e.hidden_by):
        return None
    astate, state = hass.states.get(anchor), hass.states.get(entity)
    if (not astate or astate.state not in ('on','off') or
            astate.attributes.get('device_class') not in ('presence','occupancy') or not state
            or (e.domain!='input_number' and state.state not in ('on','off','playing','paused','idle'))
            or state.attributes.get('assumed_state') or state.attributes.get('restored')):
        return None
    if astate.attributes.get('restored') or astate.attributes.get('assumed_state') or a.hidden_by:
        return None
    if e.domain=='media_player' and state.attributes.get('group_members') not in (None,[],[entity]):
        return None
    if e.domain not in ('input_number','media_player') and state.state not in ('on','off'):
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
    if e.domain == 'input_boolean' and (e.platform != 'input_boolean' or tag not in e.labels
            or CONTROL_LABEL not in e.labels or not labels.async_get_label(CONTROL_LABEL)):
        return None
    if e.platform == 'group':
        if e.domain != 'light' or tag not in e.labels:
            return None
        members = state.attributes.get('entity_id')
        if (not isinstance(members,(list,tuple)) or not 1 <= len(members) <= 32
                or any(not isinstance(member,str) or not member.startswith('light.') for member in members)
                or len(set(members)) != len(members)):
            return None
        proofs = []
        for member in members:
            leaf = registry.async_get(member)
            if not leaf or leaf.platform == 'group' or tag not in leaf.labels:
                return None
            proof = current(hass, anchor, member)
            if not proof:
                return None
            proofs.append([member,proof[0].revision])
    elif 'entity_id' in state.attributes:
        return None
    else:
        proofs = []
    features = state.attributes.get('supported_features',0)
    if not isinstance(features,int) or isinstance(features,bool) or features<0:return None
    features=int(features)
    data = [tag,area.id,sorted(area.labels),features,state.attributes.get('device_class'),state.name,astate.name]
    if e.domain=='input_number':
        if e.platform!='input_number' or not limits(state):return None
        proof=minutes_source(hass,tag,anchor,entity)
        if not proof:return None
        data.extend([proof,limits(state)])
    for row in (a,e):
        data.append([row.id,row.entity_id,row.platform,row.unique_id,row.device_id,row.area_id,sorted(row.labels),
                     getattr(device(row),'area_id',None), sorted(getattr(device(row),'labels',()))])
    data.append(proofs)
    revision = sha256(json.dumps(data,separators=(',',':')).encode()).hexdigest()
    return Binding(anchor,e.id,revision,entity),state


def capable(hass, state, action):
    domain = state.entity_id.split('.')[0]
    feature = {'media_player':(128,256),'fan':(32,16)}.get(domain)
    return (domain!='input_number' and action in ('turn_on','turn_off') and hass.services.has_service(domain,action)
            and (not feature or bool(state.attributes.get('supported_features',0) & feature[action=='turn_off'])))


def workspace_listing(hass, registry, user, anchor):
    def readable(entity):
        return user.permissions.check_entity(entity,POLICY_READ)
    anchors={row.entity_id:state for row in registry.entities.values()
             if row.domain=='binary_sensor' and 'habitus_zone' in row.labels and not row.disabled
             and not row.hidden_by and readable(row.entity_id)
             and (state:=hass.states.get(row.entity_id))
             and state.state in ('on','off') and state.attributes.get('device_class') in ('occupancy','presence')}
    if len(anchors)>128 or (anchor is not None and anchor not in anchors):
        return None
    if anchor is None:
        zones=[{'anchor':key,'name':state.name,'state':state.state} for key,state in anchors.items()]
        return {'zones':sorted(zones,key=lambda row:(row['name'].casefold(),row['anchor']))}
    members=[]
    for row in registry.entities.values():
        if row.domain in DOMAINS and readable(row.entity_id) and (result:=current(hass,anchor,row.entity_id)):
            members.append({'entity':row.entity_id,'name':result[1].name})
            if len(members)>128:
                return None
    return {'zone':anchors[anchor].name,'members':sorted(members,key=lambda row:(row['name'].casefold(),row['entity']))}


class NativeBindings:
    domains = DOMAINS
    def __init__(self,hass):self.hass=hass
    def valid(self,binding):
        if not binding.member_id:return False
        result=current(self.hass,binding.zone_id,binding.member_id)
        return bool(result and result[0]==binding)
    async def matches(self,binding):return self.valid(binding)
    def allows(self,user,binding):
        state = self.hass.states.get(binding.member_id)
        entry = er.async_get(self.hass).async_get(binding.member_id)
        if not state or not entry:
            return False
        if entry.platform != 'group':
            return True
        members = state.attributes.get('entity_id')
        return (isinstance(members,(list,tuple)) and bool(members)
                and all(user.permissions.check_entity(member,POLICY_READ)
                        and user.permissions.check_entity(member,POLICY_CONTROL) for member in members))

    @asynccontextmanager
    async def fence(self,binding):
        # Registry, state and dispatch share Core's event loop. Recheck synchronously
        # in Executor after the last await; no remote lock or recoverable ticket.
        yield lambda: self.valid(binding)


async def register(hass,source):
    peer=NativeBindings(hass)
    source.peer=peer
    executor=Executor(source,peer.fence)
    reversals={}
    schema={vol.Required('anchor'):str,vol.Required('entity'):str}
    async def load(connection,msg):
        user=await source._principal(connection)
        if not user or not source._active() or not all(user.permissions.check_entity(msg[k],POLICY_READ) for k in ('anchor','entity')):return None
        result=current(hass,msg['anchor'],msg['entity'])
        if not result:return None
        binding,state=result
        return user,binding,state

    @ws.websocket_command({'type':DOMAIN+'/workspace',vol.Optional('anchor'):str})
    @ws.async_response
    async def workspace(_hass,connection,msg):
        # Discovery is read-only. Each actual action still requires inspect,
        # current grants, a short-lived preview, and an explicit confirmation.
        user=await source._principal(connection)
        if not user or not source._active():
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        listing=workspace_listing(hass,er.async_get(hass),user,msg.get('anchor'))
        if listing is None:
            connection.send_error(msg['id'],'unavailable','Not confirmed');return
        connection.send_result(msg['id'],listing)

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
        if state.domain == 'light' and state.state == 'on':
            from homeassistant.components.light import brightness_supported
            modes = state.attributes.get('supported_color_modes')
            level = state.attributes.get('brightness')
            if (isinstance(modes, (list, tuple, set, frozenset)) and modes
                    and all(isinstance(m, str) for m in modes) and brightness_supported(set(modes))
                    and type(level) is int and 0 <= level <= 255):
                reply['brightness'] = level
        kind=MINUTES if limits(state) else DIM if 'entity_id' not in state.attributes and brightness(state) is not None else None
        if kind and hass.services.has_service(state.domain,'turn_on' if kind==DIM else 'set_value') and await source.prepare(connection,binding,kind):
            if not peer.valid(binding) or hass.states.get(state.entity_id) is not state:
                connection.send_error(msg['id'],'changed','Refresh required');return
            reply.update(parameter=kind,bounds=limits(state) or [1,100,1])
            if kind==MINUTES:
                record=reversals.get((user.id,binding))
                if record and record[0] is state:reply['undo']=record[1]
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

    @ws.websocket_command({'type':DOMAIN+'/parameter',**schema,vol.Required('revision'):str,
                           vol.Required('reported'):str,vol.Required('action'):str,
                           vol.Required('amount'):int,vol.Required('undo'):bool})
    @ws.async_response
    async def parameter(_hass,connection,msg):
        found=await load(connection,msg)
        if found:
            user,binding,state=found
            op=msg['action'];amount=msg['amount'];record=reversals.get((user.id,binding))
            if (binding.revision==msg['revision'] and state.last_updated.isoformat()==msg['reported']
                    and command(hass,state,op,amount) and (not msg['undo'] or
                        (op==MINUTES and record and record[0] is state and record[1]==amount))):
                proof=await executor.prepare(connection,binding,op,observed=state,amount=amount,undo=msg['undo'])
                if proof:
                    connection.send_result(msg['id'],{'proof':proof});return
        connection.send_error(msg['id'],'unavailable','Refresh required')

    @ws.websocket_command({'type':DOMAIN+'/confirm',vol.Required('proof'):str})
    @ws.async_response
    async def confirm(_hass,connection,msg):
        receipt=await executor.confirm(connection,msg['proof'],msg)
        if receipt and 'minutes' in receipt:
            binding,original,undo=receipt.pop('minutes')
            state=hass.states.get(binding.member_id)
            key=connection.user.id,binding
            reversals.pop(key,None)
            if not undo and state and state.context.id==receipt['context'] and whole(state.state)==receipt['amount']:
                if len(reversals)>=256:reversals.pop(next(iter(reversals)))
                reversals[key]=(state,original)
        if receipt is None:connection.send_error(msg['id'],'refused','Refresh required')
        else:connection.send_result(msg['id'],receipt)

    @ws.websocket_command({'type':DOMAIN+'/dialog',vol.Required('question'):str,vol.Optional('selection'):str})
    @ws.async_response
    async def dialog(_hass,connection,msg):
        from .dialog import answer
        user=await source._principal(connection)
        selection=msg.get('selection')
        if (not user or not source._active() or not 1<=len(msg['question'])<=2500
                or (selection is not None and len(selection)!=64)):
            connection.send_error(msg['id'],'unavailable','No verified user scope');return
        connection.send_result(msg['id'],answer(hass,user,msg['question'],selection))

    for handler in (workspace,inspect,preview,parameter,confirm,dialog):ws.async_register_command(hass,handler)
    url='/pilotsuite-single-action/zone-v5.js'
    await hass.http.async_register_static_paths([StaticPathConfig(url,str(Path(__file__).with_name('zone.js')),False)])
    await panel_custom.async_register_panel(hass,PANEL,'ps-zone-action',module_url=url,config={'pilotsuite_control_protocol': 2},require_admin=False)

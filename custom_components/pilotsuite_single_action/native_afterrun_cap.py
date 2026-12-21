"""Admin-bound, read-only progressive Nachlauf comparison command."""
from collections.abc import Mapping
import re

from .afterrun_cap_scope import project_cap_scope, read_cap_comparison

_KEYS=("anchor","rule","helper","path")
_PATH="action/0/choose/6/sequence/0"
_DOMAINS=("binary_sensor","automation","input_number")


async def native_cap_comparison(connection,request,*,principal,capability_source,policy_read):
    if not isinstance(request,Mapping) or set(request)!=set(_KEYS) or capability_source is None:
        return None
    scope=tuple(request[key] for key in _KEYS)
    if scope[3]!=_PATH or any(not isinstance(entity,str) or not re.fullmatch(domain+r"\.[a-z0-9_]{1,128}",entity)
                             for entity,domain in zip(scope[:3],_DOMAINS,strict=True)):
        return None
    token=getattr(connection,"refresh_token_id",None)
    owner=await principal(connection)
    owner_id=getattr(owner,"id",None)
    if not token or not owner_id or not getattr(owner,"is_admin",False):
        return None

    async def current_actor():
        actor=await principal(connection)
        if (getattr(connection,"refresh_token_id",None)!=token
                or getattr(actor,"id",None)!=owner_id or not getattr(actor,"is_admin",False)):
            return None
        return actor

    async def resolve(binding):
        actor=await current_actor()
        if binding!=scope or actor is None:
            return None
        data=await capability_source.read_scope(actor,scope)
        actor=await current_actor()
        if actor is None or type(data) is not tuple or len(data)!=2:
            return None
        review,current=data
        return project_cap_scope(scope,review,current,
                                 readable=lambda entity:actor.permissions.check_entity(entity,policy_read))

    async def read_eligible(proof):
        reader=getattr(capability_source,"read_eligible",None)
        actor=await current_actor()
        if not callable(reader) or actor is None:
            return None
        return await reader(actor,proof)

    async def read_recorder_inputs(proof):
        reader=getattr(capability_source,"read_recorder_inputs",None)
        actor=await current_actor()
        if not callable(reader) or actor is None:
            return None
        return await reader(actor,proof)

    try:
        return await read_cap_comparison(scope,resolve=resolve,read_eligible=read_eligible,
                                         read_recorder_inputs=read_recorder_inputs)
    except (TimeoutError,KeyError,OSError,ValueError):
        return None


def register_afterrun_cap_comparison(hass,*,principal,capability_source,policy_read):
    import probatio as vol
    from homeassistant.components import websocket_api as ws
    from . import DOMAIN

    @ws.require_admin
    @ws.websocket_command({"type":DOMAIN+"/afterrun_cap_comparison",**{vol.Required(key):str for key in _KEYS}})
    @ws.async_response
    async def command(_hass,connection,msg):
        request={key:msg[key] for key in _KEYS if key in msg}
        reply=None
        if set(msg)=={"id","type",*_KEYS}:
            reply=await native_cap_comparison(connection,request,principal=principal,
                                              capability_source=capability_source,policy_read=policy_read)
        if reply is None:
            connection.send_error(msg["id"],"unavailable","Not confirmed")
        else:
            connection.send_result(msg["id"],reply)

    ws.async_register_command(hass,command)

    @ws.require_admin
    @ws.websocket_command({"type":DOMAIN+"/afterrun_cap_locations",vol.Required("anchor"):str})
    @ws.async_response
    async def locations(_hass,connection,msg):
        anchor=msg["anchor"]
        token=getattr(connection,"refresh_token_id",None)
        actor=await principal(connection)
        owner=getattr(actor,"id",None)
        list_scopes=getattr(capability_source,"list_scopes",None)
        if (not token or not owner or not getattr(actor,"is_admin",False) or not callable(list_scopes)
                or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}",anchor)
                or not actor.permissions.check_entity(anchor,policy_read)):
            connection.send_result(msg["id"],{"anchor":anchor,"locations":[]})
            return

        async def current_actor():
            latest=await principal(connection)
            if (getattr(connection,"refresh_token_id",None)!=token or getattr(latest,"id",None)!=owner
                    or not getattr(latest,"is_admin",False)):
                return None
            return latest

        projected=[]
        try:
            candidates=await list_scopes(actor,anchor)
            if type(candidates) not in (tuple,list) or len(candidates)>12:
                candidates=()
            seen=set()
            for scope in candidates:
                if (type(scope) is not tuple or len(scope)!=4 or not all(isinstance(item,str) for item in scope)
                        or scope[0]!=anchor or scope[3]!=_PATH or scope in seen):
                    continue
                seen.add(scope)
                latest=await current_actor()
                if latest is None:
                    projected=[]
                    break
                data=await capability_source.read_scope(latest,scope)
                latest=await current_actor()
                if latest is None:
                    projected=[]
                    break
                if type(data) is not tuple or len(data)!=2:
                    continue
                proof=project_cap_scope(scope,*data,readable=lambda entity:latest.permissions.check_entity(entity,policy_read))
                if proof:
                    # Only declare the cap control; case data are never loaded during discovery.
                    projected.append(dict(zip(_KEYS,scope,strict=True),maximum=proof["values"]["maximum"]))
        except (TimeoutError,KeyError,OSError,ValueError):
            projected=[]
        connection.send_result(msg["id"],{"anchor":anchor,"locations":projected})

    ws.async_register_command(hass,locations)

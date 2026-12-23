"""Private native↔App challenge lifecycle for one explicitly approved prompt.

Pinned Core/Supervisor does not yet attest a unique App transport identity.
Never substitute the shared Supervisor admin for either endpoint. This module
is unregistered in production; the machine identity callback is mandatory.
No tokens/credentials or prompt leave native HA; receipts are opaque and
revocable, anchored to the actual live authenticated human WS.
"""
import asyncio
from dataclasses import dataclass,field
import re
from secrets import token_hex
from time import monotonic
from math import isfinite

ATTESTATION_READY=False
APP_SLUG='0d79c5e8_pilotsuite'
SCOPE='hermes_manual_single_prompt'
HEX32=re.compile(r'[a-f0-9]{32}\Z')
HEX64=re.compile(r'[a-f0-9]{64}\Z')
TTL=60
LIMIT=16

@dataclass(frozen=True)
class AppIdentity:
    slug:str
    generation:str=field(repr=False)

@dataclass(slots=True)
class Challenge:
    machine:object=field(repr=False)
    identity:AppIdentity=field(repr=False)
    actor:str=field(repr=False)
    revision:str=field(repr=False)
    expires:float
    human:object|None=field(default=None,repr=False)
    refresh_id:str|None=field(default=None,repr=False)
    receipt:str|None=field(default=None,repr=False)
    claimed:bool=False
    remove_timer:object|None=field(default=None,repr=False)


class Attestations:
    def __init__(self,*,human,app,schedule,clock=monotonic):
        self.human,self.app,self.schedule,self.clock=human,app,schedule,clock
        self.rows={};self.lock=asyncio.Lock()
        self.key=('pilotsuite-hermes-manual',id(self))

    def _drop(self,key,disconnecting=None):
        row=self.rows.pop(key,None)
        if row is None:return
        for connection in (row.machine,row.human):
            if connection is not None and connection is not disconnecting:
                connection.subscriptions.pop(self.key+(key,),None)
        if callable(row.remove_timer):row.remove_timer()
        row.receipt=None;row.refresh_id=None;row.human=None

    def close(self):
        for key in list(self.rows):self._drop(key)

    def _prune(self):
        for key,row in list(self.rows.items()):
            if row.expires<=self.clock():self._drop(key)

    def _watch(self,connection,key):
        slots=getattr(connection,'subscriptions',None)
        if not isinstance(slots,dict) or self.key+(key,) in slots:return False
        slots[self.key+(key,)]=lambda:self._drop(key,disconnecting=connection)
        return True

    def _live(self,key,row):
        marker=self.key+(key,)
        return (self.rows.get(key) is row and self.clock()<row.expires and
            marker in getattr(row.machine,'subscriptions',{}) and
            (row.human is None or marker in getattr(row.human,'subscriptions',{})))

    async def _app(self,connection):
        try:
            async with asyncio.timeout(3):identity=await self.app(connection)
            if (type(identity) is AppIdentity and identity.slug==APP_SLUG and
                isinstance(identity.generation,str) and HEX64.fullmatch(identity.generation)):
                return identity
        except Exception:pass
        return None

    async def _human(self,connection,actor,refresh):
        try:
            if (not isinstance(refresh,str) or not refresh or
                connection.refresh_token_id!=refresh or connection.user.id!=actor):return False
            async with asyncio.timeout(3):current=await self.human(connection)
            return (current is not None and current.id==actor and current.is_admin is True and
                    current.is_active is True and current.system_generated is False and
                    connection.refresh_token_id==refresh and connection.user.id==actor)
        except Exception:return False

    async def open(self,machine,*,actor,revision):
        async with self.lock:
            self._prune()
            if (not isinstance(actor,str) or not HEX32.fullmatch(actor) or
                not isinstance(revision,str) or not HEX64.fullmatch(revision) or len(self.rows)>=LIMIT or
                any(row.machine is machine for row in self.rows.values())):return None
            identity=await self._app(machine)
            if identity is None:return None
            key=token_hex(32)
            if not self._watch(machine,key):return None
            now=self.clock()
            if not isfinite(now):
                machine.subscriptions.pop(self.key+(key,),None);return None
            row=Challenge(machine,identity,actor,revision,now+TTL)
            self.rows[key]=row
            try:row.remove_timer=self.schedule(TTL,lambda:self._drop(key))
            except Exception:self._drop(key);return None
            if not self._live(key,row):return None
            return {'challenge':key,'scope':SCOPE,'expires_in':TTL}

    async def confirm(self,human,*,challenge,revision,confirmed):
        async with self.lock:
            self._prune()
            if confirmed is not True or not isinstance(challenge,str) or not HEX64.fullmatch(challenge):return None
            row=self.rows.get(challenge)
            if (row is None or row.human is not None or row.machine is human or row.revision!=revision):return None
            refresh=getattr(human,'refresh_token_id',None)
            if not self._watch(human,challenge):return None
            row.human=human;row.refresh_id=refresh
            if (not await self._human(human,row.actor,refresh) or await self._app(row.machine)!=row.identity or
                not self._live(challenge,row) or not await self._human(human,row.actor,refresh) or
                not self._live(challenge,row)):
                self._drop(challenge);return None
            row.receipt=token_hex(32)
            # Never return the actor's refresh ID, access token or role as a
            # transferable credential. Receipt alone cannot use other actions.
            return {'token':row.receipt,'scope':SCOPE}

    async def _verified(self,machine,challenge,token,revision,*,claim):
        self._prune()
        if not isinstance(challenge,str) or not HEX64.fullmatch(challenge) or not isinstance(token,str) or not HEX64.fullmatch(token):
            return None
        row=self.rows.get(challenge)
        if (row is None or row.machine is not machine or row.receipt!=token or row.revision!=revision or
            row.human is None or row.claimed==claim):return None
        if (await self._app(machine)!=row.identity or not self._live(challenge,row) or
            not await self._human(row.human,row.actor,row.refresh_id) or not self._live(challenge,row) or
            await self._app(machine)!=row.identity or not self._live(challenge,row) or
            not await self._human(row.human,row.actor,row.refresh_id) or not self._live(challenge,row)):
            self._drop(challenge);return None
        if claim:row.claimed=True
        return {'status':'bound','actor':row.actor,'scope':SCOPE,'revision':row.revision,
            'expires_in':max(0,int(row.expires-self.clock()))}

    async def claim(self,machine,**values):
        async with self.lock:return await self._verified(machine,claim=True,**values)

    async def check(self,machine,**values):
        async with self.lock:return await self._verified(machine,claim=False,**values)

    def revoke(self,connection,challenge):
        row=self.rows.get(challenge) if isinstance(challenge,str) else None
        if row and (row.human is connection or row.machine is connection):
            self._drop(challenge);return True
        return False


def register_attestation_routes(hass,source,*,verify_app=None):
    """No registration without independently proven unique App identity."""
    if ATTESTATION_READY is not True or verify_app is None:return None
    import probatio as vol
    from homeassistant.components import websocket_api as ws
    from homeassistant.const import EVENT_HOMEASSISTANT_STOP,__version__
    from homeassistant.core import callback
    from homeassistant.helpers.event import async_call_later
    if __version__ not in ('2026.12.2','2026.12.3'):return None

    async def human(connection):
        if not source._active():return None
        return await source._principal(connection)

    def schedule(delay,close):
        @callback
        def expire(_):close()
        return async_call_later(hass,delay,expire)

    async def app(connection):
        return await verify_app(connection) if source._active() else None

    manager=Attestations(human=human,app=app,schedule=schedule)

    @callback
    def stopped(_):manager.close()
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,stopped)

    def result(connection,msg,value):
        if value is None:connection.send_error(msg['id'],'unavailable','Manual chat attestation unavailable')
        else:connection.send_result(msg['id'],value)

    @ws.websocket_command({'type':'pilotsuite_single_action/hermes_attest_open',vol.Required('actor'):str,
        vol.Required('revision'):str})
    @ws.async_response
    async def opened(_hass,connection,msg):
        result(connection,msg,await manager.open(connection,actor=msg['actor'],revision=msg['revision']))

    @ws.require_admin
    @ws.websocket_command({'type':'pilotsuite_single_action/hermes_attest_confirm',vol.Required('challenge'):str,
        vol.Required('revision'):str,vol.Required('confirmed'):bool})
    @ws.async_response
    async def confirmed(_hass,connection,msg):
        result(connection,msg,await manager.confirm(connection,challenge=msg['challenge'],revision=msg['revision'],confirmed=msg['confirmed']))

    @ws.websocket_command({'type':'pilotsuite_single_action/hermes_attest_verify',vol.Required('challenge'):str,
        vol.Required('revision'):str,vol.Required('token'):str,vol.Required('operation'):vol.In(('claim','check'))})
    @ws.async_response
    async def verified(_hass,connection,msg):
        operation=manager.claim if msg['operation']=='claim' else manager.check
        result(connection,msg,await operation(connection,challenge=msg['challenge'],token=msg['token'],revision=msg['revision']))

    @ws.websocket_command({'type':'pilotsuite_single_action/hermes_attest_revoke',vol.Required('challenge'):str})
    @ws.async_response
    async def revoked(_hass,connection,msg):
        result(connection,msg,{'status':'revoked'} if manager.revoke(connection,msg['challenge']) else None)

    for handler in (opened,confirmed,verified,revoked):ws.async_register_command(hass,handler)
    return manager

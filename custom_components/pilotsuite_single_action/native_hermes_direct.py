"""One deliberate human-owned, action-capable local Hermes prompt. Staged off."""
import asyncio
from dataclasses import dataclass,field
import re
from secrets import token_hex
from time import monotonic

from . import native_hermes_entry as entry,native_hermes_options as app_options
from .hermes_transport import hermes_native_contract as gate
from .hermes_transport.hermes_manual_chat import request_revision,fixed_manual_transport,run_manual_chat
from .hermes_transport.hermes_models_contract import (DEFAULT_HERMES_BASE,probe_setup_models,
    text_contains_other_password)
from .hermes_transport.hermes_catalog_tls import fixed_local_catalogue_transport

PREFIX='pilotsuite_single_action/hermes_native_'
CONFIGURATION='app-options/1'
DENIED='authority_unavailable'
TOKEN=re.compile(r'[a-f0-9]{64}\Z')
LIMIT=16
TTL=60
REPLAY_TTL=600
REPLAY_LIMIT=128


@dataclass
class Receipt:
    connection:object=field(repr=False)
    actor:str=field(repr=False)
    refresh:str=field(repr=False)
    revision:str=field(repr=False)
    payload_revision:str=field(repr=False)
    deadline:float
    used:bool=False
    timer:object|None=field(default=None,repr=False)


class NativeHermes:
    """Bounded live human-session receipts; no App-machine or provider proxy."""
    def __init__(self,hass,source):
        self.hass,self.source=hass,source
        self.rows={}
        self.consumed={}
        self.busy=False
        self.options_busy=False
        self.closed=False
        self.marker=('pilotsuite-hermes-native',id(self))

    async def principal(self,connection):
        try:
            if self.closed or not entry.available(self.hass,self.source) or 'auth' not in connection.subscriptions:return None
            async with asyncio.timeout(3):user=await self.source._principal(connection)
            if (user is not None and user.is_admin is True and user.is_active is True and
                    user.system_generated is False and not self.closed and entry.available(self.hass,self.source) and
                    'auth' in connection.subscriptions):
                return user
        except Exception:pass
        return None

    def drop(self,token,disconnecting=None):
        row=self.rows.pop(token,None)
        if row is None:return
        if row.connection is not disconnecting:row.connection.subscriptions.pop(self.marker+(token,),None)
        if row.timer is not None:row.timer.cancel()

    def close(self):
        self.closed=True
        for token in list(self.rows):self.drop(token)
        self.consumed.clear()

    def prune(self):
        now=monotonic()
        for token,row in list(self.rows.items()):
            if row.deadline<=now:self.drop(token)
        for key,expires in list(self.consumed.items()):
            if expires<=now:self.consumed.pop(key,None)

    def alive(self,connection,token,row):
        return (self.rows.get(token) is row and row.connection is connection and
            connection.refresh_token_id==row.refresh and connection.user.id==row.actor and
            'auth' in connection.subscriptions and self.marker+(token,) in connection.subscriptions and
            monotonic()<row.deadline)

    def basis(self,connection):
        try:
            if (self.closed or not entry.available(self.hass,self.source) or
                    'auth' not in connection.subscriptions or not connection.refresh_token_id or
                    connection.user.is_admin is not True or connection.user.is_active is not True or
                    connection.user.system_generated is not False):return None
            return connection.user.id,connection.refresh_token_id
        except AttributeError:return None

    def basis_current(self,connection,basis):
        return basis is not None and self.basis(connection)==basis

    async def current_actor(self,connection,basis):
        if not self.basis_current(connection,basis):return False
        user=await self.principal(connection)
        return user is not None and user.id==basis[0] and self.basis_current(connection,basis)

    def payload_revision(self,msg):
        try:
            if msg['confirmed_agent'] is not True:return None
            return request_revision('0'*64,msg['model'],msg['request_id'],msg['text'])
        except (ValueError,TypeError,KeyError,AttributeError,UnicodeError):return None

    def revision(self,profile,msg):
        try:
            if (profile is None or profile.status!='configured' or not self.payload_revision(msg) or
                    msg['model']!=profile.model or profile.password in msg['text']):return None
            return request_revision(profile.revision,msg['model'],msg['request_id'],msg['text'])
        except (ValueError,TypeError,KeyError,AttributeError,UnicodeError):return None

    async def snapshot(self,connection,basis,guard=lambda:True,*,status=False):
        # Bound passive Supervisor GET concurrency; never queue or retry. This
        # lock is acquired synchronously before the first authority/options await.
        if self.options_busy or not guard() or not self.basis_current(connection,basis):return None
        self.options_busy=True
        async def current():
            return guard() and await self.current_actor(connection,basis) and guard()
        try:
            if not await current():return None
            if entry.matching_entries(self.hass):return 'legacy_conflict' if status else None
            value=await app_options.read_app_profile(self.hass,self.source,current)
            if not guard() or not self.basis_current(connection,basis) or entry.matching_entries(self.hass):return None
            return value
        except Exception:return None
        finally:self.options_busy=False

    async def status(self,connection):
        if self.busy or self.options_busy:return {'status':DENIED}
        snapshot=await self.snapshot(connection,self.basis(connection),status=True)
        if snapshot=='legacy_conflict':return {'status':'legacy_conflict'}
        if snapshot is None:return {'status':DENIED}
        return {'status':'configured','model':snapshot.model} if snapshot.status=='configured' else {'status':snapshot.status}

    async def prepare(self,connection,msg):
        basis=self.basis(connection)
        payload_revision=self.payload_revision(msg)
        self.prune()
        if (basis is None or not payload_revision or self.busy or self.options_busy or
                len(self.rows)>=LIMIT or len(self.consumed)>=REPLAY_LIMIT):return {'status':DENIED}
        key=(basis[0],msg['request_id'])
        if key in self.consumed or any(row.connection is connection for row in self.rows.values()):return {'status':DENIED}
        snapshot=await self.snapshot(connection,basis)
        revision=self.revision(snapshot,msg)
        self.prune()
        # The profile read awaits; re-check the exact human, source, duplicate
        # and lease bounds afterwards before synchronous receipt publication.
        if (not revision or not self.basis_current(connection,basis) or self.busy or entry.matching_entries(self.hass) or
                len(self.rows)>=LIMIT or len(self.consumed)>=REPLAY_LIMIT or key in self.consumed or
                any(row.connection is connection for row in self.rows.values())):return {'status':DENIED}
        token=token_hex(32)
        row=Receipt(connection,basis[0],basis[1],revision,payload_revision,monotonic()+TTL)
        self.rows[token]=row
        connection.subscriptions[self.marker+(token,)]=lambda:self.drop(token,connection)
        row.timer=self.hass.loop.call_later(TTL,self.drop,token)
        self.consumed[key]=monotonic()+REPLAY_TTL
        return {'status':'prepared','receipt':token}

    async def send(self,connection,msg):
        self.prune()
        token=msg.get('receipt')
        if type(token) is not str or not TOKEN.fullmatch(token):return {'status':DENIED}
        row=self.rows.get(token)
        if (row is None or row.used or not self.alive(connection,token,row) or
                self.payload_revision(msg)!=row.payload_revision):return {'status':DENIED}
        # Exact one-use ownership and physical send flight acquired BEFORE any
        # Supervisor/profile/authority await, including denied/busy attempts.
        row.used=True
        if self.busy or self.options_busy:
            self.drop(token)
            return {'status':DENIED}
        self.busy=True
        basis=(row.actor,row.refresh)
        guard=lambda:self.alive(connection,token,row) and self.basis_current(connection,basis)

        try:
            async with asyncio.timeout(45):
                profile=await self.snapshot(connection,basis,guard)
                if not guard() or self.revision(profile,msg)!=row.revision:return {'status':DENIED}
                async def current():
                    if not guard():return False
                    fresh=await self.snapshot(connection,basis,guard)
                    return guard() and fresh==profile and self.revision(fresh,msg)==row.revision
                try:transport=await self.hass.async_add_executor_job(fixed_manual_transport,profile.ca)
                except ValueError:return {'status':'invalid_ca'}
                result=await run_manual_chat(origin=DEFAULT_HERMES_BASE,model=profile.model,key=profile.password,
                    text=msg['text'],transport=transport,current=current)
                # The shared flow has just revalidated the exact profile and
                # validated the plain answer. Never deliver another known App
                # password; the already dispatched agent may have acted.
                if (result.get('status')=='answered' and
                        text_contains_other_password(result.get('text'),profile.other_password_fingerprints)):
                    return {'status':'outcome_unconfirmed'}
                return result
        except TimeoutError:return {'status':'outcome_unconfirmed'}
        finally:
            self.drop(token)
            self.busy=False

    async def catalogue(self,connection):
        """One deliberate fixed GET using the existing App key, never chat."""
        basis=self.basis(connection)
        if basis is None:return {'status':DENIED}
        if self.busy or self.options_busy:return {'status':DENIED}
        self.busy=True
        guard=lambda:self.basis_current(connection,basis)
        try:
            async with asyncio.timeout(25):
                profile=await self.snapshot(connection,basis,guard)
                if profile is None or not guard():return {'status':DENIED}
                if not profile.password:return {'status':'not_configured'}
                async def current():
                    if not guard():return False
                    fresh=await self.snapshot(connection,basis,guard)
                    return guard() and fresh==profile
                try:transport=await self.hass.async_add_executor_job(fixed_local_catalogue_transport,profile.ca)
                except ValueError:return {'status':'invalid_ca'}
                return await probe_setup_models(key=profile.password,read_models=transport.read,current=current,
                    other_password_fingerprints=profile.other_password_fingerprints)
        except TimeoutError:return {'status':'unavailable'}
        finally:self.busy=False

    def withdraw(self,connection,token):
        row=self.rows.get(token) if type(token) is str and TOKEN.fullmatch(token) else None
        if row is None or row.connection is not connection:return {'status':DENIED}
        self.drop(token)
        # This revokes PilotSuite delivery/dispatch authority only. Hermes may
        # already have acted; withdrawal is not an external cancellation receipt.
        return {'status':'withdrawn'}


def register_native_hermes(hass,source):
    from homeassistant.const import __version__,EVENT_HOMEASSISTANT_STOP
    if gate.NATIVE_HERMES_READY is not True or __version__ not in entry.VERIFIED_CORE:return None
    import probatio as vol
    from homeassistant.components import websocket_api as ws
    from homeassistant.core import callback
    manager=NativeHermes(hass,source)

    @callback
    def stopped(_):manager.close()
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,stopped)
    contract={vol.Required('configuration'):CONFIGURATION}
    fields={**contract,vol.Required('model'):str,vol.Required('text'):str,vol.Required('request_id'):str,vol.Required('confirmed_agent'):bool}

    def result(payload):return {'configuration':CONFIGURATION,**payload}

    @ws.websocket_command({'type':PREFIX+'status',**contract})
    @ws.async_response
    async def status(_hass,connection,msg):
        connection.send_result(msg['id'],result(await manager.status(connection)))

    @ws.websocket_command({'type':PREFIX+'catalogue',**contract})
    @ws.async_response
    async def catalogue(_hass,connection,msg):
        value=await manager.catalogue(connection)
        if 'auth' in connection.subscriptions:connection.send_result(msg['id'],result(value))

    @ws.websocket_command({'type':PREFIX+'prepare',**fields})
    @ws.async_response
    async def prepare(_hass,connection,msg):
        connection.send_result(msg['id'],result(await manager.prepare(connection,msg)))

    @ws.websocket_command({'type':PREFIX+'send',**fields,vol.Required('receipt'):str})
    @ws.async_response
    async def send(_hass,connection,msg):
        value=await manager.send(connection,msg)
        if 'auth' in connection.subscriptions:connection.send_result(msg['id'],result(value))

    @ws.websocket_command({'type':PREFIX+'withdraw',**contract,vol.Required('receipt'):str})
    @ws.async_response
    async def withdraw(_hass,connection,msg):
        connection.send_result(msg['id'],result(manager.withdraw(connection,msg['receipt'])))

    for handler in (status,catalogue,prepare,send,withdraw):ws.async_register_command(hass,handler)
    return manager

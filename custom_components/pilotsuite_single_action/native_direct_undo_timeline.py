"""Dormant direct-only current native Undo list, no Recorder or batch execution."""
from dataclasses import dataclass
import re
from secrets import token_urlsafe
from time import monotonic

from homeassistant.auth import EVENT_USER_UPDATED,EVENT_USER_REMOVED
from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import callback

from .native_undo_range import PlannedLeaf
from .native_undo_range_runtime import NativeRangeItem
from .scene_leaf_identity import single_leaf

DIRECT_WITNESSED_UNDO_READY=False
_SCAN=32
_MAX_SESSIONS=32
_TOKEN=re.compile(r'[A-Za-z0-9_-]{32}')
_ANCHOR=re.compile(r'binary_sensor\.[a-z0-9_]{1,128}')
_LIGHT=re.compile(r'light\.[a-z0-9_]{1,128}')


@dataclass(frozen=True,slots=True)
class _Row:
    id: str
    key: str
    witness: object
    state: object
    epoch: int
    deadline: float

    def display(self):
        return {'id':self.id,'entity':self.state.entity_id,'at':self.state.last_changed.isoformat(),'from':'on','to':'off'}


@dataclass(slots=True)
class _View:
    actor: str
    session: str
    anchor: str
    rows: tuple[_Row,...]
    partial: bool
    disconnect: object
    timer: object = None
    selected: str | None = None
    generation: int = 0


class DirectUndoTimeline:
    def __init__(self,hass,source,executor,witnesses,*,registry,resolve,capable,scope_for,clock=monotonic):
        self.hass,self.source,self.witnesses=hass,source,witnesses
        self.registry,self.resolve,self.capable,self.clock=registry,resolve,capable,clock
        self.scope_for=scope_for
        self.runner=NativeRangeItem(source,executor,witnesses,resolve=resolve,capable=capable,direct_only=True,clock=clock)
        self.views={};self.operations={};self.invalidators=[];self.key=('pilotsuite-direct-undo-view',id(self));self.operation_key=('pilotsuite-direct-undo-operation',id(self))
        # Gate-enabled runtime watches only invalidation events, not state
        # history, including between a direct submission and first list read.
        self._watch()
        hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,self._stop)

    @callback
    def _stop(self,_event):
        self._changed_scope(_event)
        for unsubscribe in self.invalidators:unsubscribe()
        self.invalidators.clear()

    @callback
    def _changed_actor(self,event):
        actor=event.data.get('user_id')
        if not isinstance(actor,str) or not actor:return
        self.witnesses.invalidate_timeline(actor)
        for connection,view in tuple(self.views.items()):
            if view.actor==actor:self._drop(connection)
        for owner,stop in tuple(self.operations.values()):
            if owner==actor:stop()

    @callback
    def _changed_scope(self,_event):
        self.witnesses.invalidate_timeline()
        for connection in tuple(self.views):self._drop(connection)
        for _,stop in tuple(self.operations.values()):stop()

    def _watch(self):
        if self.invalidators:return
        self.invalidators=[self.hass.bus.async_listen(event,self._changed_scope) for event in (
            er.EVENT_ENTITY_REGISTRY_UPDATED,ar.EVENT_AREA_REGISTRY_UPDATED,lr.EVENT_LABEL_REGISTRY_UPDATED,dr.EVENT_DEVICE_REGISTRY_UPDATED)]
        self.invalidators.extend(self.hass.bus.async_listen(event,self._changed_actor) for event in (EVENT_USER_UPDATED,EVENT_USER_REMOVED))

    def _drop(self,connection,*,closing=False):
        row=self.views.pop(connection,None)
        if not row:return
        if row.timer:row.timer.cancel()
        if not closing and connection.subscriptions.get(self.key) is row.disconnect:connection.subscriptions.pop(self.key,None)

    def _expire(self,connection,view):
        if self.views.get(connection) is view:self._drop(connection)

    async def _principal(self,connection,actor,session,anchor):
        if not isinstance(connection,ActiveConnection) or not _ANCHOR.fullmatch(anchor) or not self.source._active():return None
        try:user=await self.source._principal(connection)
        except Exception:return None
        return user if (user and user.is_admin and user.id==actor and connection.refresh_token_id==session
                        and user.permissions.check_entity(anchor,POLICY_READ) and self.source._active()) else None

    def _current(self,user,connection,anchor,key,witness):
        binding=witness.binding;entity=binding.member_id
        if (witness.origin!='direct' or witness.inverse_epoch is None or binding.zone_id!=anchor or not isinstance(entity,str) or not _LIGHT.fullmatch(entity)
                or not all(user.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))):return None
        entry=self.registry.async_get(entity)
        if (not entry or entry.id!=binding.registry_id or entry.entity_id!=entity or entry.domain!='light'
                or entry.disabled or entry.hidden_by or entry.entity_category is not None or entry.platform in ('group','template','switch_as_x')):return None
        found=self.resolve(self.hass,anchor,entity)
        if not found or found[0]!=binding:return None
        state=found[1]
        if (not state or state.entity_id!=entity or state.state!='on' or state.last_changed<=witness.before.last_changed
                or not single_leaf(self.hass,entry,state) or not self.source.peer.allows(user,binding)
                or not self.capable(self.hass,state,'turn_off') or not self.witnesses.matches(key,connection,binding,state)):return None
        return state

    async def _eligible(self,connection,anchor,actor,session,candidates,*,active):
        """One read-only inverse grant snapshot, then stop after five actual eligible leaves."""
        async with self.source._guard:
            if not active():return None
            owner=await self._principal(connection,actor,session,anchor)
            if not owner or not active():return None
            keys=tuple(dict.fromkeys(self.source._key(actor,witness.binding,'turn_off') for _,witness in candidates))
            if not keys:
                scope=self.scope_for(owner,anchor)
                return [] if scope is not None and anchor in scope else None
            try:epoch,present=await self.hass.async_add_executor_job(self.source._ledger.grant_snapshot,keys)
            except Exception:return None
            user=await self._principal(connection,actor,session,anchor)
            if not user or not active() or type(epoch) is not int:return None
            scope=self.scope_for(user,anchor)
            if scope is None or anchor not in scope:return None
            result=[];entities=set()
            for key,witness in candidates:
                if witness.binding.member_id not in scope or witness.inverse_epoch!=epoch or self.source._key(actor,witness.binding,'turn_off') not in present:continue
                state=self._current(user,connection,anchor,key,witness)
                if state is None or state.entity_id in entities:continue
                entities.add(state.entity_id);result.append((key,witness,state,epoch))
                if len(result)==5:break
            return result

    async def timeline(self,connection,anchor,selected=None):
        denied={'status':'unavailable','anchor':anchor,'actions':[]}
        actor=getattr(getattr(connection,'user',None),'id',None);session=getattr(connection,'refresh_token_id',None)
        if not actor or not session or not isinstance(anchor,str) or not _ANCHOR.fullmatch(anchor) or self.operation_key in connection.subscriptions:return denied
        if selected is None:
            self._drop(connection)
            if len(self.views)+len(self.operations)>=_MAX_SESSIONS:return denied
            # Existing witness capture remains capped at 128; examine at most
            # 32 direct newest first, not the newest five before validation.
            cohort=tuple((key,row) for key,row in reversed(self.witnesses.server_candidates(connection,anchor)) if row.origin=='direct' and row.inverse_epoch is not None)
            # Bind closure before await; disconnected requests never publish IDs.
            if self.key in connection.subscriptions:return denied
            view=_View(actor,session,anchor,(),False,None)
            def disconnected():self._drop(connection,closing=True)
            view.disconnect=disconnected;connection.subscriptions[self.key]=disconnected;self.views[connection]=view;self._watch()
            current=lambda:self.views.get(connection) is view and connection.subscriptions.get(self.key) is disconnected
            view.timer=self.hass.loop.call_later(5.0,lambda:self._expire(connection,view))
            try:eligible=await self._eligible(connection,anchor,actor,session,cohort[:_SCAN],active=current)
            except Exception:eligible=None
            if not current():return denied
            if eligible is None:self._drop(connection);return denied
            now=self.clock();view.timer.cancel()
            view.rows=tuple(_Row(token_urlsafe(24),key,witness,state,epoch,min(witness.expiry,now+60)) for key,witness,state,epoch in eligible)
            view.partial=len(cohort)>_SCAN and len(view.rows)<5
            view.timer=self.hass.loop.call_later(max(0,min((row.deadline for row in view.rows),default=now+60)-now),lambda:self._expire(connection,view))
            return {'status':'observed','anchor':anchor,'actions':[row.display() for row in view.rows],
                    'partial':view.partial,'batch_execution_available':False}
        view=self.views.get(connection)
        if (not view or view.actor!=actor or view.session!=session or view.anchor!=anchor
                or connection.subscriptions.get(self.key) is not view.disconnect):return denied
        view.selected=None;view.generation+=1;generation=view.generation
        if (type(selected) is not list or not 1<=len(selected)<=5 or any(not isinstance(key,str) or not _TOKEN.fullmatch(key) for key in selected)
                or len(set(selected))!=len(selected)):return denied
        current=lambda:self.views.get(connection) is view and view.generation==generation and connection.subscriptions.get(self.key) is view.disconnect
        rows=tuple(row for row in view.rows if row.id in selected and row.deadline>self.clock())
        if len(rows)!=len(selected):return denied
        try:eligible=await self._eligible(connection,anchor,actor,session,tuple((row.key,row.witness) for row in rows),active=current)
        except Exception:return denied
        if not current() or eligible is None or len(eligible)!=len(rows):return denied
        if any(key!=row.key or state is not row.state or epoch!=row.epoch for row,(key,_,state,epoch) in zip(rows,eligible)):return denied
        if len(rows)==1:view.selected=rows[0].id
        return {'status':'preview_only','anchor':anchor,'actions':[row.display() for row in rows],
                'partial':view.partial,'batch_execution_available':False}

    async def confirm(self,connection,message):
        view=self.views.get(connection);anchor=message['anchor'];token=message['receipt']
        if (not view or view.anchor!=anchor or view.selected!=token or message['confirmed'] is not True
                or connection.refresh_token_id!=view.session or connection.user.id!=view.actor or connection.subscriptions.get(self.key) is not view.disconnect):return {'status':'unavailable'}
        row=next((row for row in view.rows if row.id==token and row.deadline>self.clock()),None)
        # Consume this exact one-use selection before any await. The existing
        # NativeRangeItem rechecks the original direct witness/epoch/leaf and
        # executes one native Executor confirmation, never a range manifest.
        if self.operation_key in connection.subscriptions:return {'status':'unavailable'}
        live=True
        def disconnected():
            nonlocal live
            live=False
        connection.subscriptions[self.operation_key]=disconnected
        self.operations[connection]=(view.actor,disconnected);self._watch()
        current=lambda:live and connection.subscriptions.get(self.operation_key) is disconnected and self.source._active() and row is not None and row.deadline>self.clock()
        self._drop(connection)
        try:
            if not row or not current():return {'status':'unavailable'}
            eligible=await self._eligible(connection,anchor,view.actor,view.session,((row.key,row.witness),),active=current)
            if not current() or not eligible or eligible[0][2] is not row.state or eligible[0][3]!=row.epoch:return {'status':'unavailable'}
            leaf=PlannedLeaf(row.id,row.state.entity_id,row.state.last_changed,row.witness.binding,row.state.last_updated,row.epoch,row.witness.context)
            outcome=await self.runner.perform(connection,message,leaf,is_current=current)
            return {'status':'restored' if current() and outcome.submission_context and outcome.submission_context==outcome.observed_context and outcome.observed_power=='off' else 'unavailable'}
        except Exception:return {'status':'unavailable'}
        finally:
            if connection.subscriptions.get(self.operation_key) is disconnected:connection.subscriptions.pop(self.operation_key,None)
            self.operations.pop(connection,None)


def register_direct_undo_timeline(hass,source,executor,witnesses,*,registry,resolve,capable,scope_for):
    if DIRECT_WITNESSED_UNDO_READY is not True:return None
    from homeassistant.components import websocket_api as ws
    import probatio as vol
    from . import DOMAIN
    runtime=DirectUndoTimeline(hass,source,executor,witnesses,registry=registry,resolve=resolve,capable=capable,scope_for=scope_for)
    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/zone_witnessed_undo',vol.Required('anchor'):str,
                           vol.Optional('selected'):vol.All([str],vol.Length(min=1,max=5))})
    @ws.async_response
    async def timeline(_hass,connection,msg):
        connection.send_result(msg['id'],await runtime.timeline(connection,msg['anchor'],msg.get('selected')))
    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/zone_witnessed_undo_confirm',vol.Required('anchor'):str,
                           vol.Required('receipt'):vol.Match(r'[A-Za-z0-9_-]{32}$'),vol.Required('confirmed'):vol.In((True,))})
    @ws.async_response
    async def confirm(_hass,connection,msg):
        connection.send_result(msg['id'],await runtime.confirm(connection,msg))
    ws.async_register_command(hass,timeline);ws.async_register_command(hass,confirm)
    return runtime

"""One-leaf native scene trial with inseparable, pre-authorized inverse.

No enrollment or persistence. Only inert fixture composition can activate this
until the exact genuine Core dispatch boundary has been verified.
"""
from asyncio import sleep
from dataclasses import dataclass
from contextlib import contextmanager
from secrets import token_urlsafe
import re
from time import monotonic

from .managed_scene_edited_draft import DraftCapability
from .managed_scene_save import Preview,ScopeBinding
from .scene_leaf_identity import single_leaf
from .scene_live_test_contract import TestLeaf,SceneTestReceipts,plan_scene_test,observe_scene_test,_reliable

DOMAIN='pilotsuite_single_action'
SCENE_LIVE_TEST_READY=False
ZONE_UNDO_TIMELINE_READY=False
DIRECT_UNDO_TIMELINE_READY=False
SCHEMA='pilotsuite/scene-live-test/1'
_ANCHOR=re.compile(r'binary_sensor\.[a-z0-9_]{1,128}')
_LIGHT=re.compile(r'light\.[a-z0-9_]{1,128}')
_TOKEN=re.compile(r'[A-Za-z0-9_-]{32}')

@dataclass(frozen=True,slots=True)
class _Undo:
    connection: object
    plan: object
    binding: object
    state: object
    witness: str
    deadline: float

class SceneLiveTest:
    def __init__(self,source,executor,*,registry,resolve,capable,enabled,policy_read,policy_control,clock=monotonic):
        if executor._source is not source or executor._turn_on_undo is None:
            raise ValueError('native executor required')
        self.source=source;self.executor=executor;self.hass=source._hass
        self.registry=registry;self.resolve=resolve;self.capable=capable;self.enabled=enabled;self.clock=clock
        self.read=policy_read;self.control=policy_control
        self.receipts=SceneTestReceipts(teststand=True,clock=clock)
        self.undo={};self.operations={}
        self.subscription_key=(DOMAIN,'scene-live-operation',id(self))

    @contextmanager
    def operation(self,connection):
        subscriptions=getattr(connection,'subscriptions',None)
        key=self.subscription_key;identity=id(connection)
        if (not isinstance(subscriptions,dict) or key in subscriptions or identity in self.operations
                or len(self.operations)>=64):
            yield False;return
        current=[True]
        def disconnected():current[0]=False
        self.operations[identity]=(connection,current,disconnected)
        subscriptions[key]=disconnected
        try:yield True
        finally:
            self.operations.pop(identity,None)
            if subscriptions.get(key) is disconnected:subscriptions.pop(key,None)

    def connected(self,connection):
        active=self.operations.get(id(connection))
        return bool(active and active[0] is connection and active[1][0] and
            connection.subscriptions.get(self.subscription_key) is active[2])

    def capability(self,user,anchor):
        if self.enabled() is True and self.source._active() and user and user.is_admin:
            return {'schema':SCHEMA,'authorized':True,'actor':user.id,'anchor':anchor}
        return None

    async def principal(self,connection,actor,session):
        if self.enabled() is not True or not self.source._active() or not self.connected(connection):return None
        try:user=await self.source._principal(connection)
        except Exception:return None
        if (not user or not user.is_admin or user.id!=actor or connection.refresh_token_id!=session
                or self.enabled() is not True or not self.source._active() or not self.connected(connection)):return None
        return user

    def leaf(self,user,anchor,entity,epoch):
        if not user or not user.is_admin or not isinstance(entity,str) or not _LIGHT.fullmatch(entity) or not isinstance(anchor,str) or not _ANCHOR.fullmatch(anchor):
            return None
        found=self.resolve(self.hass,anchor,entity)
        entry=self.registry.async_get(entity)
        if not found or not entry:return None
        binding,state=found
        if (binding.zone_id!=anchor or binding.member_id!=entity or entry.id!=binding.registry_id
            or entry.entity_id!=entity or entry.domain!='light' or not self.source.peer.allows(user,binding)
            or not user.permissions.check_entity(anchor,self.read) or not single_leaf(self.hass,entry,state)):
            return None
        leaf=TestLeaf(entity,ScopeBinding(binding.registry_id,binding.revision),entry.platform,state,
            not entry.disabled,not entry.hidden_by,entry.entity_category is None,
            user.permissions.check_entity(entity,self.read),user.permissions.check_entity(entity,self.control),
            self.capable(self.hass,state,'turn_on'),self.capable(self.hass,state,'turn_off'),epoch,epoch)
        return binding,leaf

    async def pair(self,connection,anchor,entity,actor,session,power):
        """Caller holds the decisions guard from grant snapshot through dispatch.

        The single SQL read binds both grants to the same epoch. State, identity,
        capabilities and ACLs are resolved again after that await, never guessed
        from browser data. No suspended read remains between final checks and
        native dispatch.
        """
        if not self.source._guard.locked():return None
        user=await self.principal(connection,actor,session)
        first=self.leaf(user,anchor,entity,0)
        if not first or not _reliable(first[1],power):return None
        binding,previous=first
        keys=tuple(self.source._key(actor,binding,op) for op in ('turn_on','turn_off'))
        try:epoch,present=await self.hass.async_add_executor_job(self.source._ledger.grant_snapshot,keys)
        except Exception:return None
        if type(epoch) is not int or epoch<0 or present!=frozenset(keys):return None
        user=await self.principal(connection,actor,session)
        current=self.leaf(user,anchor,entity,epoch)
        if (not current or current[0]!=binding or current[1].state is not previous.state
                or not _reliable(current[1],power)):
            return None
        return current

    async def plan(self,connection,anchor,desired):
        if (type(desired) is not list or len(desired)!=1 or type(desired[0]) is not dict
                or set(desired[0])!={'entity','state'} or desired[0]['state']!='on'):
            return None
        actor=getattr(getattr(connection,'user',None),'id',None);session=getattr(connection,'refresh_token_id',None)
        if not actor or not session:return None
        found=await self.pair(connection,anchor,desired[0]['entity'],actor,session,'off')
        if not found:return None
        binding,leaf=found
        current=Preview(actor,session,anchor,binding.revision,{leaf.entity:leaf.binding},{leaf.entity:{'state':'off'}})
        approved=plan_scene_test(current,{leaf.entity:DraftCapability(('onoff',),True,True)},desired,leaf)
        return (binding,approved) if approved else None

    async def prepare(self,connection,anchor,desired):
        with self.operation(connection) as active:
            return await self._prepare(connection,anchor,desired) if active else {'status':'unavailable'}

    async def _prepare(self,connection,anchor,desired):
        async with self.source._guard:
            found=await self.plan(connection,anchor,desired)
            ticket=self.receipts.issue(connection,found[1]) if found else None
            if not ticket:return {'status':'unavailable'}
            plan=found[1]
            return {'status':'ready','anchor':anchor,'entity':plan.leaf.entity,'from':'off','to':'on',
                'receipt':ticket.token,'fingerprint':ticket.fingerprint,'seconds':ticket.seconds}

    async def confirm(self,connection,message):
        with self.operation(connection) as active:
            return await self._confirm(connection,message) if active else {'status':'unavailable'}

    async def _confirm(self,connection,message):
        anchor,desired=message['anchor'],message['desired']
        binding=None;approved=None
        # Receipts are spent before readback; the guard excludes policy writes
        # across the paired read and entry into Core native dispatch.
        async with self.source._guard:
            async def replan():
                nonlocal binding
                found=await self.plan(connection,anchor,desired)
                if found:binding=found[0];return found[1]
                return None
            async def submit(plan,deadline):
                nonlocal approved
                approved=plan
                return await self.executor._submit_scene_leaf(connection,message,binding,plan.leaf,deadline,
                    clock=self.clock,enabled=lambda:self.enabled() is True and self.connected(connection))
            answer=await self.receipts.consume(connection,zone=anchor,token=message['receipt'],
                fingerprint=message['fingerprint'],confirmed=message['confirmed'],replan=replan,submit=submit)
        if not isinstance(answer,dict) or not approved:return {'status':'unavailable'}
        if answer.get('status')!='submitted':return {'status':'submitted_unconfirmed'}
        return await self._observe_and_store(connection,approved,binding,answer)

    async def _observe_and_store(self,connection,approved,binding,answer):
        """One shared independent readback and existing per-zone receipt store."""
        anchor=approved.zone
        deadline=self.clock()+0.75
        for _ in range(31):
            if self.hass.states.get(approved.leaf.entity) is not approved.leaf.state:break
            if self.clock()>=deadline:break
            await sleep(.025)
        async with self.source._guard:
            fresh=await self.pair(connection,anchor,approved.leaf.entity,approved.actor,approved.session,'on')
            if not fresh:return {'status':'submitted_unconfirmed'}
            b,live=fresh
            observed=observe_scene_test(approved,submission=answer,live=live,
                witness_matches=lambda key,scope,state:b==binding and scope==approved.leaf.binding and
                    self.executor._turn_on_undo.matches(key,connection,b,state) and
                    any(candidate==key and row.before is approved.leaf.state for candidate,row in
                        self.executor._turn_on_undo.server_candidates(connection,anchor)))
            if not observed.undo_witness_confirmed:return {'status':observed.status}
            now=self.clock()
            for key,row in tuple(self.undo.items()):
                if row.deadline<=now or (row.plan.actor==approved.actor and row.plan.zone==approved.zone and row.binding==b):self.undo.pop(key)
            # Keep at most five private receipts per exact connection/zone.
            cohort=[key for key,row in self.undo.items() if row.connection is connection and row.plan.zone==approved.zone]
            for key in cohort[:-4]:self.undo.pop(key)
            if len(self.undo)>=128:return {'status':'observed_no_undo'}
            token=token_urlsafe(24)
            self.undo[token]=_Undo(connection,approved,b,live.state,answer['undo_candidate'],now+60)
            return {'status':'observed','undo':token,'seconds':60,'entity':approved.leaf.entity}

    async def direct_confirm(self,connection,proof,message):
        """Observe the original explicitly confirmed command; never submit a
        second action. To enroll it, both grants must already share the
        command's preparation epoch and the executor must witness the identical
        original State object. The existing executor remains the only submitter.
        """
        actor=getattr(getattr(connection,'user',None),'id',None)
        request=self.executor._pending.get(actor)
        eligible=(request is not None and request.connection is connection and
            request.proof==proof and request.action=='turn_on' and not request.undo and
            request.amount is None and (request.binding.member_id or '').startswith('light.') and
            self.clock()<request.deadline)
        def ordinary(answer):
            if isinstance(answer,dict):
                # The gated combined path uses only paired, witnessed receipts;
                # no legacy candidate becomes reversible via a later grant.
                answer.pop('undo_candidate',None)
            return answer
        if not eligible:return ordinary(await self.executor.confirm(connection,proof,message))
        with self.operation(connection) as active:
            approved=None;binding=request.binding
            if active:
                try:
                    async with self.source._guard:
                        found=await self.plan(connection,binding.zone_id,[{'entity':binding.member_id,'state':'on'}])
                        if (found and found[0]==binding and found[1].leaf.forward_epoch==request.stamp.epoch
                                and found[1].leaf.state.last_updated==request.observed
                                and self.executor._pending.get(actor) is request and self.clock()<request.deadline):
                            approved=found[1]
                except Exception:
                    # An optional paired-read failure must not grant an Undo
                    # candidate or substitute for original command admission.
                    approved=None
            answer=await self.executor.confirm(connection,proof,message)
            if (approved and isinstance(answer,dict) and answer.get('status')=='submitted'):
                try:
                    result=await self._observe_and_store(connection,approved,binding,answer)
                    if result.get('status')=='observed':
                        answer['witnessed_undo_available']=True
                except Exception:
                    # An optional observation failure cannot replay or turn a
                    # submitted explicit command into an implicit second call.
                    pass
            return ordinary(answer)

    async def timeline(self,connection,anchor,selected=None):
        """List only independently witnessed, currently reversible scene trials and direct light commands.
        The same one-use Undo receipt is consumed by the existing restore route.
        Multiple selections are a dry preview, never a dispatch manifest.
        """
        denied={'status':'unavailable','anchor':anchor,'actions':[]}
        actor=getattr(getattr(connection,'user',None),'id',None)
        session=getattr(connection,'refresh_token_id',None)
        if not actor or not session:return denied
        with self.operation(connection) as active:
            if not active:return denied
            async with self.source._guard:
                if not await self.principal(connection,actor,session):return denied
                eligible=[]
                cohort=[(token,row) for token,row in self.undo.items()
                        if row.connection is connection and row.plan.zone==anchor
                        and row.plan.actor==actor and row.plan.session==session
                        and row.deadline>self.clock()]
                for token,row in reversed(cohort[-32:]):
                    fresh=await self.pair(connection,anchor,row.binding.member_id,actor,session,'on')
                    if (fresh and fresh[0]==row.binding and fresh[1].state is row.state
                            and fresh[1].inverse_epoch==row.plan.leaf.inverse_epoch
                            and self.executor._turn_on_undo.matches(row.witness,connection,row.binding,row.state)):
                        eligible.append((token,row))
                user=await self.principal(connection,actor,session)
                if not user:return denied
                result=[]
                for token,row in eligible:
                    latest=self.leaf(user,anchor,row.binding.member_id,row.plan.leaf.inverse_epoch)
                    if (not latest or latest[0]!=row.binding or not _reliable(latest[1],'on')
                            or self.undo.get(token) is not row or self.clock()>=row.deadline
                            or latest[1].state is not row.state
                            or self.hass.states.get(row.binding.member_id) is not row.state
                            or not self.executor._turn_on_undo.matches(row.witness,connection,row.binding,row.state)):
                        continue
                    result.append({'id':token,'entity':row.binding.member_id,'at':row.state.last_updated.isoformat(),
                                   'from':'on','to':'off'})
                    if len(result)==5:break
                if selected is not None:
                    if (type(selected) is not list or not 1<=len(selected)<=5
                            or any(not isinstance(key,str) or not _TOKEN.fullmatch(key) for key in selected)
                            or len(set(selected))!=len(selected)
                            or not set(selected)<={row['id'] for row in result}):return denied
                    result=[row for row in result if row['id'] in selected]
                return {'status':'preview_only' if selected is not None else 'observed',
                        'anchor':anchor,'actions':result,'batch_execution_available':False}

    async def restore(self,connection,message):
        with self.operation(connection) as active:
            return await self._restore(connection,message) if active else {'status':'unavailable'}

    async def _restore(self,connection,message):
        token=message['receipt']
        if not isinstance(token,str) or not _TOKEN.fullmatch(token):return {'status':'unavailable'}
        record=self.undo.get(token)
        if not record or record.connection is not connection:return {'status':'unavailable'}
        self.undo.pop(token)
        plan=record.plan
        if (message['confirmed'] is not True or message['anchor']!=plan.zone
                or self.clock()>=record.deadline):return {'status':'unavailable'}
        async with self.source._guard:
            fresh=await self.pair(connection,plan.zone,plan.leaf.entity,plan.actor,plan.session,'on')
            if (not fresh or fresh[0]!=record.binding or fresh[1].state is not record.state
                or fresh[1].inverse_epoch!=plan.leaf.inverse_epoch or self.clock()>=record.deadline
                or not self.executor._turn_on_undo.consume(record.witness,connection,record.binding,record.state)):
                return {'status':'unavailable'}
            result=await self.executor._submit_scene_leaf(connection,message,record.binding,fresh[1],record.deadline,
                clock=self.clock,enabled=lambda:self.enabled() is True and self.connected(connection),restore=True)
        if not result:return {'status':'unavailable'}
        if result.get('status')!='submitted':return {'status':'submitted_unconfirmed'}
        deadline=self.clock()+.75
        for _ in range(31):
            if self.hass.states.get(plan.leaf.entity) is not record.state:break
            if self.clock()>=deadline:break
            await sleep(.025)
        async with self.source._guard:
            fresh=await self.pair(connection,plan.zone,plan.leaf.entity,plan.actor,plan.session,'off')
            if fresh and fresh[0]==record.binding:
                state=fresh[1].state
                if (state.context.id==result.get('context') and state.last_updated>record.state.last_updated
                        and state.last_changed>record.state.last_changed):return {'status':'restored'}
        return {'status':'submitted_unconfirmed'}


def register_scene_live_test(hass,source,executor,*,registry,resolve,capable):
    if SCENE_LIVE_TEST_READY is not True:return None
    from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
    from homeassistant.components import websocket_api as ws
    import probatio as vol
    runtime=SceneLiveTest(source,executor,registry=registry,resolve=resolve,capable=capable,
        policy_read=POLICY_READ,policy_control=POLICY_CONTROL,enabled=lambda:SCENE_LIVE_TEST_READY is True)
    desired=[{vol.Required('entity'):str,vol.Required('state'):str}]
    @ws.websocket_command({'type':DOMAIN+'/scene_live_prepare',vol.Required('anchor'):str,vol.Required('desired'):desired})
    @ws.require_admin
    @ws.async_response
    async def prepare(_hass,connection,msg):
        connection.send_result(msg['id'],await runtime.prepare(connection,msg['anchor'],msg['desired']))
    @ws.websocket_command({'type':DOMAIN+'/scene_live_confirm',vol.Required('anchor'):str,vol.Required('desired'):desired,
        vol.Required('receipt'):str,vol.Required('fingerprint'):str,vol.Required('confirmed'):bool})
    @ws.require_admin
    @ws.async_response
    async def confirm(_hass,connection,msg):
        connection.send_result(msg['id'],await runtime.confirm(connection,msg))
    @ws.websocket_command({'type':DOMAIN+'/scene_live_undo',vol.Required('anchor'):str,
        vol.Required('receipt'):str,vol.Required('confirmed'):bool})
    @ws.require_admin
    @ws.async_response
    async def undo(_hass,connection,msg):
        connection.send_result(msg['id'],await runtime.restore(connection,msg))
    for callback in (prepare,confirm,undo):ws.async_register_command(hass,callback)
    if ZONE_UNDO_TIMELINE_READY is True:
        @ws.websocket_command({'type':DOMAIN+'/zone_witnessed_undo',vol.Required('anchor'):str,
                               vol.Optional('selected'):vol.All([str],vol.Length(min=1,max=5))})
        @ws.require_admin
        @ws.async_response
        async def timeline(_hass,connection,msg):
            connection.send_result(msg['id'],await runtime.timeline(connection,msg['anchor'],msg.get('selected')))
        ws.async_register_command(hass,timeline)
    return runtime

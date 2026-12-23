"""Core-local single-target submission; only mounted with an opted-in binding peer.

The caller must supply the authoritative binding fence. A point-read or an RPC
reply is not a fence. The acquired guard must prevent changes to the exact
binding through entry into native Core dispatch. The final validator is local,
synchronous and fail closed. No client can register or supply this guard.
"""
from dataclasses import dataclass
from datetime import UTC, datetime
from secrets import compare_digest, token_urlsafe
from time import monotonic

from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.const import STATE_OFF, STATE_ON

from . import Binding, Decisions

TTL = 10.0
MAX_PENDING = 256


@dataclass(frozen=True, slots=True)
class _Pending:
    connection: ActiveConnection
    binding: Binding
    action: str
    stamp: object
    proof: str
    deadline: float
    observed: object = None
    amount: int | None = None
    undo: bool = False
    strict_leaf: bool = False
    direct_undo: bool = False
    direct_guard: object = None
    inverse_epoch: int | None = None


class Executor:
    def __init__(self, source: Decisions, fence, *, manual_light_witnesses=None, turn_on_undo=None):
        self._source = source
        self._hass = source._hass
        self._fence = fence
        self._manual_light_witnesses = manual_light_witnesses
        self._turn_on_undo = turn_on_undo
        self._pending: dict[str, _Pending] = {}
        self.scene_aftercheck = None  # optional dormant native observation only
        self.direct_undo_timeline = False

    async def prepare(self, connection, binding, action, *, observed=None, amount=None, undo=False, expected_undo_epoch=None,direct_undo=False,direct_guard=None):
        if ((amount is None and action not in ('turn_on','turn_off','end_zone'))
                or (amount is not None and action not in ('set_brightness','set_minutes','set_lux','set_percent'))):return None
        strict_leaf = expected_undo_epoch is not None
        if direct_undo is True and (not strict_leaf or not callable(direct_guard) or direct_guard() is not True):return None
        if strict_leaf and (type(expected_undo_epoch) is not int or expected_undo_epoch<0
                or not undo or action!='turn_off' or observed is None or amount is not None
                or type(binding) is not Binding or not (binding.member_id or '').startswith('light.')):
            return None
        stamp = await self._source.prepare(connection, binding, action)
        if stamp is None or (strict_leaf and stamp.epoch!=expected_undo_epoch):
            return None
        inverse_epoch=None
        if (self.direct_undo_timeline is True and not undo and action=='turn_on' and amount is None
                and (binding.member_id or '').startswith('light.')):
            # Original direct preview independently observes the inverse grant.
            # Confirm revalidates the same policy epoch. A later grant cannot
            # retroactively create Undo; evidence failure does not deny turn-on.
            key=self._source._key(stamp.key[0],binding,'turn_off')
            try:
                epoch,present=await self._hass.async_add_executor_job(self._source._ledger.grant_snapshot,(key,))
                if epoch==stamp.epoch and key in present:inverse_epoch=epoch
            except Exception:pass
        now = monotonic()
        for actor, request in tuple(self._pending.items()):
            if now >= request.deadline:
                del self._pending[actor]
        actor = stamp.key[0]
        if actor not in self._pending and len(self._pending) >= MAX_PENDING:
            return None
        proof = token_urlsafe(24)
        self._pending[actor] = _Pending(connection, binding, action, stamp, proof, now + TTL, observed, amount, undo, strict_leaf,direct_undo is True,direct_guard,inverse_epoch)
        return proof

    async def confirm(self, connection, proof, message):
        if (not isinstance(connection, ActiveConnection) or connection.hass is not self._hass
                or connection.user is None or type(proof) is not str or len(proof) != 32
                or not proof.isascii()):
            return None
        actor = connection.user.id
        request = self._pending.get(actor)
        if (request is None or connection is not request.connection
                or not compare_digest(proof, request.proof)):
            return None
        # No await before spend. Denials, cancellations and ambiguous sends cannot replay.
        del self._pending[actor]
        if monotonic() >= request.deadline:
            return None
        ctx = None
        try:
            async with self._fence(request.binding) as validate:
                async def submit(entry):
                    nonlocal ctx
                    state = self._hass.states.get(entry.entity_id)
                    if request.strict_leaf and (
                            entry.domain!='light' or entry.entity_id!=request.binding.member_id
                            or entry.platform in ('group','template','switch_as_x')
                            or entry.disabled or entry.hidden_by or entry.entity_category is not None
                            or state is None or state.state!=STATE_ON or 'entity_id' in state.attributes
                            or state.attributes.get('assumed_state') or state.attributes.get('restored')):
                        return None
                    if request.direct_undo:
                        from .scene_leaf_identity import single_leaf
                        if not connection.user.is_admin or request.direct_guard() is not True or not single_leaf(self._hass,entry,state):return None
                    if entry.domain=='scene':
                        from .scene_scope import native_scene
                        found=native_scene(self._hass,request.binding.zone_id,entry.entity_id,connection.user)
                        if (request.action!='turn_on' or not found or found[0]!=request.binding or state is not request.observed
                                or validate() is not True or monotonic()>=request.deadline):
                            return None
                        ctx=connection.context(message)
                        observation=None
                        if self.scene_aftercheck is not None:
                            try:observation=self.scene_aftercheck.begin(connection,request.binding,request.proof,ctx)
                            except Exception:pass  # evidence must not alter ordinary submission
                        try:
                            await self._hass.services.async_call('scene','turn_on',{'entity_id':entry.entity_id},
                                                                blocking=False,context=ctx)
                        except Exception:
                            if observation is not None:
                                try:self.scene_aftercheck.submitted(connection,observation,False)
                                except Exception:pass
                            raise
                        if observation is not None:
                            try:self.scene_aftercheck.submitted(connection,observation,True)
                            except Exception:pass
                        return {'status':'submitted','context':ctx.id}
                    if request.action=='end_zone':
                        if (entry.domain!='script' or not state or state is not request.observed
                                or entry.entity_id!=request.binding.member_id
                                or validate() is not True or monotonic()>=request.deadline):
                            return None
                        ctx=connection.context(message)
                        await self._hass.services.async_call(
                            'script',entry.entity_id.partition('.')[2],{},blocking=False,context=ctx)
                        return {'status':'submitted','context':ctx.id}
                    if request.amount is not None:
                        from .parameters import command, MINUTES, whole
                        if state is not request.observed or entry.entity_id!=request.binding.member_id:return None
                        payload=command(self._hass,state,request.action,request.amount)
                        if not payload or validate() is not True or monotonic()>=request.deadline:return None
                        service,fields=payload
                        ctx=connection.context(message)
                        await self._hass.services.async_call(entry.domain,service,dict(fields,entity_id=entry.entity_id),blocking=True,context=ctx)
                        result={'status':'submitted','context':ctx.id,'amount':request.amount}
                        if request.action==MINUTES:
                            result['minutes']=(request.binding,whole(state.state),request.undo)
                        return result
                    if request.observed is not None:
                        from .native import capable
                        if (not state or (state is not request.observed if request.undo else state.last_updated != request.observed)
                                or entry.entity_id != request.binding.member_id
                                or not capable(self._hass,state,request.action)):
                            return None
                    elif (state is None or state.state not in (STATE_ON, STATE_OFF)
                            or entry.platform == 'group'):
                        return None
                    # Core registry, actual HA user and policy were just checked under
                    # the policy lock. Do not yield after this last fence check.
                    if validate() is not True or monotonic() >= request.deadline:
                        return None
                    desired = STATE_ON if request.action == 'turn_on' else STATE_OFF
                    targets = entry.entity_id
                    if entry.platform == 'group':
                        from .native import group_targets
                        closure=group_targets(self._hass,request.binding.zone_id,entry.entity_id,connection.user)
                        if not closure or monotonic() >= request.deadline:
                            return None
                        targets=list(closure.leaves)
                    elif state.state == desired:
                        return {'status': 'already_at_target'}
                    ctx = connection.context(message)
                    witness_at = datetime.now(UTC) if (
                        self._manual_light_witnesses is not None and request.action=='turn_on'
                        and not request.undo and entry.domain=='light'
                        and entry.platform not in ('group','switch_as_x') and isinstance(targets,str)
                        and targets==request.binding.member_id and state.state==STATE_OFF
                    ) else None
                    # At the pinned Core, blocking=False enters native dispatch and
                    # emits the contextual service event before yielding. Completion
                    # is not an effect receipt: the caller must read the exact target.
                    await self._hass.services.async_call(
                        entry.domain, request.action, {'entity_id': targets},
                        blocking=False, context=ctx,
                    )
                    if witness_at is not None:
                        # Evidence failure cannot change a submitted receipt or cause a retry.
                        try:
                            self._manual_light_witnesses.record_submitted(
                                actor=actor,zone=request.binding.zone_id,entity=targets,
                                context=ctx,started=witness_at,connection=connection,
                            )
                        except Exception:
                            pass
                    response={'status':'submitted','context':ctx.id}
                    if (self._turn_on_undo is not None and not request.undo and request.action=='turn_on'
                        and entry.domain=='light' and entry.platform not in ('group','switch_as_x','template')
                        and isinstance(targets,str) and state.state==STATE_OFF):
                        try:
                            if undo_id:=self._turn_on_undo.record(connection,request.binding,state,ctx.id,origin="direct",inverse_epoch=request.inverse_epoch):
                                response['undo_candidate']=undo_id
                        except Exception:
                            pass
                    return response

                result = await self._source._confirm(connection, request.stamp, consume=submit)
            return result
        except Exception:
            if ctx is not None:
                return {'status': 'unknown', 'context': ctx.id}
            return None

    async def _submit_scene_leaf(self,connection,message,binding,leaf,deadline,*,clock,enabled,restore=False):
        """Private paired-grant scene caller only; same native fence and source lock.

        The scene runtime holds the lock continuously from one grant_snapshot
        of both directions. An exact leaf, current user and current state must
        still match at the synchronous dispatch boundary. No generic command,
        no batch and no save/restore automatically on any failure.
        """
        from .scene_live_test_contract import _reliable
        from .scene_leaf_identity import single_leaf
        from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
        if (not self._source._guard.locked() or not isinstance(connection,ActiveConnection)
            or connection.hass is not self._hass or connection.user is None or enabled() is not True
            or type(binding) is not Binding or binding.member_id!=leaf.entity
            or binding.registry_id!=leaf.binding.registry_id or binding.revision!=leaf.binding.revision
            or not _reliable(leaf,'on' if restore else 'off')):return None
        actor=connection.user.id;session=connection.refresh_token_id;ctx=None
        if not session:return None
        try:
            async with self._fence(binding) as validate:
                user=await self._source._principal(connection)
                entry=self._source._registry_entry(binding.registry_id)
                state=self._hass.states.get(leaf.entity)
                if (not user or not user.is_admin or user.id!=actor or connection.refresh_token_id!=session
                    or not self._source._active() or enabled() is not True or not entry
                    or entry.entity_id!=leaf.entity or entry.domain!='light' or entry.platform!=leaf.platform
                    or entry.disabled or entry.hidden_by or entry.entity_category is not None
                    or state is not leaf.state or not _reliable(leaf,'on' if restore else 'off')
                    or not single_leaf(self._hass,entry,state)
                    or not self._source.peer.allows(user,binding)
                    or not user.permissions.check_entity(binding.zone_id,POLICY_READ)
                    or not all(user.permissions.check_entity(leaf.entity,p) for p in (POLICY_READ,POLICY_CONTROL))
                    or not all(self._hass.services.has_service('light',op) for op in ('turn_on','turn_off'))
                    or validate() is not True or clock()>=deadline):return None
                ctx=connection.context(message)
                response={'status':'submitted','context':ctx.id}
                if not restore:
                    # Reserve witness capacity before the forward action. The
                    # witness is not an effect claim; only matching subsequent
                    # state/context enables the independently confirmed inverse.
                    key=self._turn_on_undo.record(connection,binding,state,ctx.id,origin="scene_trial")
                    if not key:return None
                    response['undo_candidate']=key
                await self._hass.services.async_call('light','turn_off' if restore else 'turn_on',
                    {'entity_id':leaf.entity},blocking=False,context=ctx)
                return response
        except Exception:
            return {'status':'unknown','context':ctx.id} if ctx is not None else None

"""Private one-leaf scene test contract; deliberately no runtime registration.

A save receipt cannot be used for a test. This module never executes or enrolls
anything. The separately gated native adapter binds both grant epochs atomically
through the existing native executor fence and independently reads back
before presenting an Undo option. Never infer a reversible color, dim or batch action.
"""
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
import json
import re
from secrets import compare_digest,token_urlsafe
from time import monotonic

from .managed_scene_edited_draft import DraftCapability,build_edited_draft
from .managed_scene_save import Preview,ScopeBinding

_TOKEN=re.compile(r'[A-Za-z0-9_-]{32}')
_LIGHT=re.compile(r'light\.[a-z0-9_]{1,128}')
_MAX_PENDING=64
_TTL=10


@dataclass(frozen=True,slots=True)
class TestLeaf:
    """Trusted exact registry/ACL/capability observations, never browser data."""
    entity: str
    binding: ScopeBinding
    platform: str
    state: object
    enabled: bool
    visible: bool
    ordinary: bool
    readable: bool
    controllable: bool
    can_turn_on: bool
    can_turn_off: bool
    forward_epoch: int
    inverse_epoch: int


@dataclass(frozen=True,slots=True)
class SceneTestPlan:
    actor: str
    session: str
    zone: str
    draft_digest: str
    leaf: TestLeaf
    reported: datetime
    changed: datetime
    context: str
    fingerprint: str

    def display(self):
        return {'status':'preview_only','execution_available':False,'undo_available':False,
                'confirmation_required':True,'atomic':False,'entity':self.leaf.entity,
                'from':'off','to':'on','seconds':_TTL}


def _reliable(leaf, power):
    if (type(leaf) is not TestLeaf or type(leaf.binding) is not ScopeBinding or
        not isinstance(leaf.entity,str) or not _LIGHT.fullmatch(leaf.entity) or
        not isinstance(leaf.platform,str) or not leaf.platform or leaf.platform in ('group','template','switch_as_x') or
        any(value is not True for value in (leaf.enabled,leaf.visible,leaf.ordinary,leaf.readable,leaf.controllable,leaf.can_turn_on,leaf.can_turn_off)) or
        any(type(epoch) is not int or epoch<0 for epoch in (leaf.forward_epoch,leaf.inverse_epoch))):
        return False
    state=leaf.state
    try:
        attrs=state.attributes
        modes=attrs.get('supported_color_modes')
        return (state.entity_id==leaf.entity and state.state==power and
                isinstance(modes,(list,tuple,set,frozenset)) and set(modes)=={'onoff'} and
                'entity_id' not in attrs and 'group' not in attrs and 'brightness' not in attrs and
                attrs.get('is_hue_group') in (None,False) and attrs.get('hue_type') not in ('room','zone') and
                attrs.get('color_mode') in ((None,'onoff') if power=='off' else ('onoff',)) and
                not attrs.get('assumed_state') and not attrs.get('restored') and
                attrs.get('effect') in (None,'off') and
                isinstance(state.last_updated,datetime) and state.last_updated.utcoffset() is not None and
                isinstance(state.last_changed,datetime) and state.last_changed.utcoffset() is not None and
                state.last_changed<=state.last_updated and isinstance(state.context.id,str) and bool(state.context.id))
    except (AttributeError,TypeError,ValueError):return False


def plan_scene_test(current:Preview, capabilities, desired, leaf:TestLeaf):
    """Only a single exact Off→On on/off leaf, with both already-proved grants."""
    try:
        if (not _reliable(leaf,'off') or not isinstance(desired,(tuple,list)) or len(desired)!=1 or
            desired[0]!={'entity':leaf.entity,'state':'on'} or current.bindings.get(leaf.entity)!=leaf.binding or
            current.targets.get(leaf.entity)!={'state':'off'}):return None
        cap=capabilities.get(leaf.entity)
        if type(cap) is not DraftCapability or cap.modes!=('onoff',) or cap.turn_on is not True or cap.turn_off is not True:return None
        edited=build_edited_draft(current,capabilities,desired)
        state=leaf.state
        manifest=['pilot-scene-test-v1','turn_on','turn_off',current.owner,current.session,current.zone,
                  edited.digest,leaf.entity,leaf.binding.registry_id,leaf.binding.revision,leaf.platform,
                  leaf.forward_epoch,leaf.inverse_epoch,state.last_updated.isoformat(),state.last_changed.isoformat(),state.context.id]
        fingerprint=sha256(json.dumps(manifest,separators=(',',':'),ensure_ascii=True).encode()).hexdigest()
        return SceneTestPlan(current.owner,current.session,current.zone,edited.digest,leaf,
                             state.last_updated,state.last_changed,state.context.id,fingerprint)
    except (AttributeError,TypeError,ValueError):return None


@dataclass(frozen=True,slots=True)
class SceneTestReceipt:
    token: str
    fingerprint: str
    seconds: int


@dataclass(frozen=True,slots=True)
class _PrivateReceipt:
    connection: object
    plan: SceneTestPlan
    deadline: float


def _identity(connection):
    actor=getattr(getattr(connection,'user',None),'id',None)
    session=getattr(connection,'refresh_token_id',None)
    return (actor,session) if isinstance(actor,str) and actor and isinstance(session,str) and session else None


class SceneTestReceipts:
    """Internal confirmation boundary. No registered command or service.

    Disabled by default. A confirmed receipt returns a private revalidated
    plan, or invokes the trusted internal callback within the same expiry.
    Neither is a reusable wire execution token.
    """
    def __init__(self,*,teststand=False,clock=monotonic):
        self._enabled=teststand is True
        self._clock=clock
        self._pending={}
        self._inflight=set()

    def issue(self,connection,plan):
        if (not self._enabled or type(plan) is not SceneTestPlan or
            _identity(connection)!=(plan.actor,plan.session) or plan.actor in self._inflight or
            not _reliable(plan.leaf,'off') or not isinstance(plan.fingerprint,str) or not re.fullmatch(r'[a-f0-9]{64}',plan.fingerprint)):return None
        now=self._clock()
        for token,row in tuple(self._pending.items()):
            if row.deadline<=now or row.plan.actor==plan.actor:self._pending.pop(token)
        if len(self._pending)>=_MAX_PENDING:return None
        token=token_urlsafe(24)
        self._pending[token]=_PrivateReceipt(connection,plan,now+_TTL)
        return SceneTestReceipt(token,plan.fingerprint,_TTL)

    async def consume(self,connection,*,zone,token,fingerprint,confirmed,replan,submit=None):
        if not self._enabled or not isinstance(token,str) or not _TOKEN.fullmatch(token):return None
        item=self._pending.get(token)
        if not item or item.connection is not connection or _identity(connection)!=(item.plan.actor,item.plan.session):return None
        # One exact caller's intent is consumed even if rejected or cancelled.
        self._pending.pop(token)
        plan=item.plan
        if (confirmed is not True or zone!=plan.zone or not isinstance(fingerprint,str) or
            not fingerprint.isascii() or not compare_digest(fingerprint,plan.fingerprint) or
            self._clock()>=item.deadline or plan.actor in self._inflight):return None
        self._inflight.add(plan.actor)
        try:
            fresh=await replan()
            if (self._clock()>=item.deadline or _identity(connection)!=(plan.actor,plan.session) or
                type(fresh) is not SceneTestPlan or fresh!=plan or fresh.leaf.state is not plan.leaf.state or
                not _reliable(fresh.leaf,'off')):return None
            return await submit(fresh,item.deadline) if submit is not None else fresh
        except Exception:return None
        finally:self._inflight.discard(plan.actor)


@dataclass(frozen=True,slots=True)
class TestEffect:
    status: str
    undo_witness_confirmed: bool=False


def observe_scene_test(plan, *, submission, live, witness_matches):
    """Report independently observed effect, never infer Undo from submission.

    Caller must resolve fresh native ACLs/grants and the exact ledger binding;
    witness_matches must be the original in-session NativeTurnOnUndo matcher.
    It is intentionally not exposed on any API/UI. It never restores a light.
    """
    if type(plan) is not SceneTestPlan or not isinstance(submission,dict):return TestEffect('not_confirmed')
    context=submission.get('context')
    if submission.get('status')!='submitted' or not isinstance(context,str) or not context:return TestEffect('not_confirmed')
    if (not _reliable(live,'on') or live.entity!=plan.leaf.entity or live.binding!=plan.leaf.binding or
        live.platform!=plan.leaf.platform):return TestEffect('submitted_unconfirmed')
    state=live.state
    if (state is plan.leaf.state or state.context.id!=context or context==plan.context or
        state.last_updated<=plan.reported or state.last_changed<=plan.changed):return TestEffect('submitted_unconfirmed')
    token=submission.get('undo_candidate')
    if (live.inverse_epoch!=plan.leaf.inverse_epoch or live.forward_epoch!=plan.leaf.forward_epoch or
        not isinstance(token,str) or not _TOKEN.fullmatch(token)):return TestEffect('observed_no_undo')
    try: matched=witness_matches(token,live.binding,state) is True
    except Exception:matched=False
    return TestEffect('observed',True) if matched else TestEffect('observed_no_undo')

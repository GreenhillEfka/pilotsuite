"""Dormant coordinator: exact user-confirmed bounded native Undo, never atomic.

Caller must derive actor/session from the active native WS connection. No route,
service call, permission bypass, retained HA state or automatic compensation.
The single-item callback must use existing native admission/executor, including
an exact expected grant epoch, original action witness, native fence and current
revision, then independently witness the resulting Core state.
"""
from dataclasses import dataclass
from hashlib import sha256
import json
import re
from secrets import token_urlsafe
from time import monotonic

from .native_undo_range import PlannedLeaf,UndoRangePreview

_TOKEN=re.compile(r"[A-Za-z0-9_-]{32}")
_ZONE=re.compile(r"binary_sensor\.[a-z0-9_]{1,128}")
_MAX=64


@dataclass(frozen=True,slots=True)
class RangeReceipt:
    token: str
    fingerprint: str
    zone: str
    count: int


@dataclass(frozen=True,slots=True)
class _PrivateReceipt:
    connection: object
    session: str
    actor: str
    deadline: float
    zone: str
    plan: UndoRangePreview
    fingerprint: str


@dataclass(frozen=True,slots=True)
class NativeItemOutcome:
    """Internal callback value, never a generic success flag.

    applied requires independent actual Core off state in the dispatch context.
    No unconfirmed or changed command can advance the remaining selection.
    """
    submission_context: str | None = None
    observed_context: str | None = None
    observed_power: str | None = None
    rejected: bool = False


def _identity(connection):
    actor=getattr(getattr(connection,"user",None),"id",None)
    session=getattr(connection,"refresh_token_id",None)
    return (actor,session) if isinstance(actor,str) and actor and isinstance(session,str) and session else None


def _manifest(zone,plan):
    if (not isinstance(zone,str) or not _ZONE.fullmatch(zone) or type(plan) is not UndoRangePreview
        or type(plan.rows) is not tuple or not 2<=len(plan.rows)<=5):
        return None
    rows=[]
    for row in plan.rows:
        if (type(row) is not PlannedLeaf or not row.binding.valid() or row.binding.zone_id!=zone
            or row.binding.member_id!=row.entity or not re.fullmatch(r"light\.[a-z0-9_]{1,128}",row.entity)
            or not isinstance(row.switch_id,str) or not 1<=len(row.switch_id)<=256
            or type(row.grant_epoch) is not int or row.grant_epoch<0
            or not isinstance(row.context,str) or not 1<=len(row.context)<=128
            or row.at!=row.reported or row.at.utcoffset() is None):
            return None
        rows.append((row.switch_id,row.entity,row.at.isoformat(),row.binding.registry_id,
                     row.binding.revision,row.reported.isoformat(),row.grant_epoch,row.context))
    if (any(new.at<=old.at for new,old in zip(plan.rows,plan.rows[1:]))
        or any(len({row[column] for row in rows})!=len(rows) for column in (0,1,3,7))):
        return None
    return json.dumps(["range-v1","turn_off",zone,rows],separators=(",",":"),ensure_ascii=True).encode("ascii")


class UndoRangeReceipts:
    """Default disabled. Both prepare and confirm call sites are internal."""
    def __init__(self,*,enabled=False,clock=monotonic):
        self._enabled=enabled is True
        self._clock=clock
        self._pending={}
        self._inflight=set()

    def issue(self,connection,zone,plan):
        actor=_identity(connection)
        if not self._enabled or actor is None or actor[0] in self._inflight:
            return None
        try:
            manifest=_manifest(zone,plan)
        except (AttributeError,TypeError,ValueError):
            return None
        if not manifest:
            return None
        now=self._clock()
        for key,row in tuple(self._pending.items()):
            if row.deadline<=now or row.actor==actor[0]:
                del self._pending[key]
        if len(self._pending)>=_MAX:
            return None
        token=token_urlsafe(24)
        fingerprint=sha256(manifest).hexdigest()
        self._pending[token]=_PrivateReceipt(connection,actor[1],actor[0],now+10,zone,plan,fingerprint)
        return RangeReceipt(token,fingerprint,zone,len(plan.rows))

    async def confirm(self,connection,*,zone,token,fingerprint,confirmed,replan,recheck,execute_one):
        """One spend; abort on first ambiguous effect or state drift.

        No decision lock is held during callbacks; each native executor
        acquires its own source/fence locks, never recursively.
        """
        refused={"status":"refused","atomic":False,"items":[]}
        if (not self._enabled or confirmed is not True or not isinstance(token,str) or not _TOKEN.fullmatch(token)):
            return refused
        request=self._pending.get(token)
        if (request is None or request.connection is not connection or
            _identity(connection)!=(request.actor,request.session) or zone!=request.zone or
            fingerprint!=request.fingerprint or request.actor in self._inflight):
            return refused
        # Spend synchronously before every await, including cancellation.
        del self._pending[token]
        self._inflight.add(request.actor)
        def eligible():
            return (self._clock()<request.deadline and
                    _identity(connection)==(request.actor,request.session))
        try:
            if not eligible():
                return refused
            try:
                fresh=await replan(tuple(row.switch_id for row in request.plan.rows))
                manifest=_manifest(zone,fresh)
            except Exception:
                return refused
            if (not eligible() or not manifest or sha256(manifest).hexdigest()!=request.fingerprint
                or fresh!=request.plan):
                return refused
            items=[]
            stopped=False
            for row in request.plan.rows:
                if stopped:
                    applied="not_attempted"
                else:
                    try:
                        ready=eligible() and await recheck(row)==row and eligible()
                    except Exception:
                        ready=False
                    if not ready:
                        applied="changed"
                    else:
                        try:
                            result=await execute_one(row)
                        except Exception:
                            result=None
                        if type(result) is not NativeItemOutcome:
                            applied="unconfirmed"
                        elif result.rejected is True and not result.submission_context:
                            applied="changed"
                        elif (result.rejected is False and isinstance(result.submission_context,str)
                            and result.submission_context and result.submission_context!=row.context
                            and result.observed_context==result.submission_context
                            and result.observed_power=="off"):
                            applied="restored"
                        else:
                            applied="unconfirmed"
                    stopped=applied!="restored"
                items.append({"id":row.switch_id,"entity":row.entity,"status":applied})
            return {"status":"stopped" if stopped else "restored","atomic":False,"items":items}
        finally:
            self._inflight.discard(request.actor)

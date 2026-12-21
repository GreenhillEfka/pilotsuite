"""Persist an exact owner-reviewed relationship, never a dispatch authority."""
import asyncio
from collections.abc import Mapping
from dataclasses import asdict, dataclass
import re
from secrets import token_urlsafe
from time import monotonic


def exact_scene_step(rule, step, entity):
    """Only one literal top-level Core action; no selectors, templates or aliases."""
    if type(step) is not int or not 0<=step<128 or not isinstance(rule,Mapping):
        return False
    keys=set(rule)&{"action","actions"}
    if len(keys)!=1 or "use_blueprint" in rule:
        return False
    rows=rule[next(iter(keys))]
    if not isinstance(rows,list) or step>=len(rows) or len(rows)>128:
        return False
    row=rows[step]
    if not isinstance(row,Mapping) or set(row)-{"action","service","target","alias","enabled"}:
        return False
    if row.get("enabled",True) is not True:
        return False
    if len(set(row)&{"action","service"})!=1 or row.get("action",row.get("service"))!="scene.turn_on":
        return False
    return row.get("target") in ({"entity_id":entity},{"entity_id":[entity]})


@dataclass(frozen=True)
class Relation:
    owner: str
    zone: str
    rule: str
    scene_uid: str
    step: int
    original_fingerprint: str


@dataclass(frozen=True)
class DedicatedRevision:
    rule_revision: str
    fingerprint: str


@dataclass(frozen=True)
class DedicatedGrant(Relation):
    original_rule_revision: str
    action_kind: str


class SceneAutomationEnrollment:
    """Preview is session-bound; records are owner-bound, replace nothing and are revocable.

    The store callback is HA's private atomic Store. The resolver is invoked on
    every read/confirmation, not only when the relation is first saved.
    """

    def __init__(self,store,authority,resolve,*,clock=monotonic,read_persisted=None,action_kind=None):
        self.store=store
        self.read_persisted=read_persisted or store.async_load
        self.authority=authority
        self.resolve=resolve
        self.clock=clock
        self.action_kind=action_kind
        self.pending={}
        self.lock=asyncio.Lock()

    @staticmethod
    def _public(relation,status):
        return {"status":status,"anchor":relation.zone,"automation":relation.rule,
                "scene_uid":relation.scene_uid,"step":relation.step,"execution_supported":False,
                **({"action_kind":relation.action_kind,"rule_revision":relation.original_rule_revision}
                   if isinstance(relation,DedicatedGrant) else {})}

    async def _save_verified(self,records):
        try:
            await self.store.async_save(records)
            # HA Store can log and swallow a write error. Do not equate
            # completion of the call with a durable record.
            return await self.read_persisted()==records
        except (ValueError,OSError):
            return False

    async def command(self,connection,msg):
        async with self.lock:
            return await self._command(connection,msg)

    async def _command(self,connection,msg):
        op,anchor,rule,uid,step=(msg.get(x) for x in ("operation","anchor","automation","scene_uid","step"))
        if (not isinstance(anchor,str) or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,220}",anchor)
            or not isinstance(rule,str) or not re.fullmatch(r"automation\.[a-z0-9_]{1,220}",rule)
            or not isinstance(uid,str) or not re.fullmatch(r"pilotsuite_[a-f0-9]{32}",uid)
            or type(step) is not int or not 0<=step<128):
            return {"status":"unavailable"}
        actor=await self.authority(connection)
        session=getattr(connection,"refresh_token_id",None)
        if not actor or not isinstance(session,str) or not session:
            return {"status":"unavailable"}
        try:
            records=await self.read_persisted()
        except (ValueError,OSError):
            return {"status":"unavailable"}
        if records is None:
            records=[]
        if not isinstance(records,list) or len(records)>256 or any(type(row) is not dict for row in records):
            return {"status":"unavailable"}
        current_key={"owner":actor.id,"zone":anchor,"rule":rule,"scene_uid":uid,"step":step}
        match=[row for row in records if row.get("action_kind")==self.action_kind
               and all(row.get(key)==value for key,value in current_key.items())]
        if len(match)>1:
            return {"status":"unavailable"}
        actor_now=await self.authority(connection)
        if not actor_now or actor_now.id!=actor.id or connection.refresh_token_id!=session:
            return {"status":"unavailable"}
        if op=="revoke":
            # Removing the caller's own authority can still work after an
            # original rule or the scene disappears; never remove others'.
            if msg.get("confirmed") is not True or not match:
                return {"status":"unavailable"}
            for proof,row in tuple(self.pending.items()):
                if all(asdict(row[3]).get(key)==value for key,value in current_key.items()):
                    self.pending.pop(proof)
            if not await self._save_verified([row for row in records if row is not match[0]]):
                return {"status":"storage_unconfirmed","execution_supported":False}
            return {"status":"revoked","execution_supported":False}
        if op not in ("preview","confirm","status"):
            return {"status":"unavailable"}
        now=self.clock()
        for key,row in tuple(self.pending.items()):
            if row[-1]<=now:
                self.pending.pop(key)
        plan=self.pending.get(msg.get("proof")) if op=="confirm" and isinstance(msg.get("proof"),str) else None
        if op=="confirm":
            if not plan or plan[:3]!=(connection,actor.id,session):
                return {"status":"unavailable"}
            self.pending.pop(msg["proof"],None)
            if msg.get("confirmed") is not True:
                return {"status":"unavailable"}
        fingerprint=await self.resolve(connection,anchor,rule,uid,step)
        actor_now=await self.authority(connection)
        if not actor_now or actor_now.id!=actor.id or connection.refresh_token_id!=session:
            return {"status":"unavailable"}
        valid=lambda val:isinstance(val,str) and re.fullmatch(r"[a-f0-9]{64}",val)
        if self.action_kind is None and valid(fingerprint):
            relation=Relation(**current_key,original_fingerprint=fingerprint)
        elif (self.action_kind is not None and type(fingerprint) is DedicatedRevision
              and valid(fingerprint.rule_revision) and valid(fingerprint.fingerprint)):
            relation=DedicatedGrant(**current_key,original_fingerprint=fingerprint.fingerprint,
                                    original_rule_revision=fingerprint.rule_revision,action_kind=self.action_kind)
            fingerprint=fingerprint.fingerprint
        else:
            return {"status":"stale" if op=="status" and match else "unavailable","execution_supported":False}
        if op=="status":
            return self._public(relation,"enrolled" if match==[asdict(relation)] else "stale" if match else "not_enrolled")
        if op=="preview":
            if len(self.pending)>=64:
                self.pending.pop(next(iter(self.pending)))
            proof=token_urlsafe(24)
            self.pending[proof]=(connection,actor.id,session,relation,self.clock()+30)
            return self._public(relation,"preview")|{"proof":proof,"seconds":30,"revision":fingerprint}
        if relation!=plan[3] or self.clock()>=plan[4]:
            return self._public(relation,"stale")
        if match:
            return self._public(relation,"enrolled" if match==[asdict(relation)] else "revoke_previous_first")
        if len(records)>=256:
            return {"status":"unavailable"}
        if not await self._save_verified([*records,asdict(relation)]):
            return {"status":"storage_unconfirmed","execution_supported":False}
        return self._public(relation,"enrolled")

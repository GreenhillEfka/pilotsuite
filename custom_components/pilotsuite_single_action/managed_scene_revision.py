"""Staged server-held owned-scene revision seam; never registered as a route.

Storage CAS does not synchronize a loaded native scene or revoke existing
execution grants. Keep activation unavailable until that lifecycle is proven.
"""
import asyncio
from hashlib import sha256
import json
from uuid import uuid4
from copy import deepcopy
from dataclasses import dataclass
from secrets import token_urlsafe
from time import monotonic

from .managed_scene_store import ManagedScene
from .managed_scene_edited_draft import build_edited_draft
from .managed_scene_save import SaveRefused
from .managed_scene_receipts import Principal, _same

REVISION_EDIT_READY = False


@dataclass(frozen=True)
class RevisionPlan:
    actor: Principal
    expected: ManagedScene
    name: str
    draft: object
    deadline: float


def prepare_revision(principal, preview, capabilities, *, record, name, desired, now):
    if (not isinstance(principal,Principal) or not isinstance(record,ManagedScene)
        or principal.connection is None or preview.owner!=principal.actor
        or preview.session!=principal.refresh or record.zone!=preview.zone
        or not isinstance(name,str) or not 1<=len(name.strip())<=120
        or any(ord(char)<32 or ord(char)==127 for char in name)):
        raise SaveRefused("invalid_scope")
    draft=build_edited_draft(preview,capabilities,desired)
    if {preview.bindings[e].registry_id for e in draft.targets}!=set(record.targets):
        raise SaveRefused("target_set_changed")
    return RevisionPlan(principal,deepcopy(record),name.strip(),deepcopy(draft),now+30)


def commit_revision(store,plan,*,principal,preview,capabilities,now,confirmed,currently_authorized,
                    unloaded_proved):
    """No route. Caller must consume plan once and independently attest unload."""
    if unloaded_proved is not True:
        raise SaveRefused("refresh_required")
    return _commit_fenced_or_unloaded(store,plan,principal=principal,preview=preview,capabilities=capabilities,
        now=now,confirmed=confirmed,currently_authorized=currently_authorized)


def _commit_fenced_or_unloaded(store,plan,*,principal,preview,capabilities,now,confirmed,currently_authorized,operation=None):
    if (not isinstance(plan,RevisionPlan) or confirmed is not True or currently_authorized is not True
        or not _same(plan.actor,principal) or now>=plan.deadline):
        raise SaveRefused("refresh_required")
    fresh=prepare_revision(principal,preview,capabilities,record=plan.expected,name=plan.name,
        desired=plan.draft.desired,now=now)
    if fresh.draft!=plan.draft:
        raise SaveRefused("draft_or_scope_changed")
    return store.replace_owned_revision(plan.expected,plan.name,fresh.draft.targets,
        {e:preview.bindings[e].registry_id for e in fresh.draft.targets},operation=operation)


def _scope_digest(preview,capabilities,draft):
    # No refresh token, raw live states or bearer receipt persists. Recovery
    # requires the same stable registry scope and current supported actions.
    return sha256(json.dumps([preview.zone,preview.config_revision,
        sorted((e,b.registry_id,b.revision) for e,b in preview.bindings.items()),
        sorted((e,capabilities[e].modes,capabilities[e].turn_on,capabilities[e].turn_off)
               for e in draft.targets)],sort_keys=True,separators=(",",":")).encode()).hexdigest()


class RevisionCoordinator:
    """Private staged lifecycle. No command registration or automatic reload."""
    def __init__(self,hass,adapter,*,clock=monotonic):
        self.hass,self.adapter,self.clock=hass,adapter,clock
        self.pending={}
        self.recovery={}

    def _runtime(self,record,user):
        from . import managed_scene_entry as entry
        runtime=self.hass.data.get(entry.RUNTIME_KEY)
        if runtime is None or not runtime.revision_available(record):
            return None
        entity=runtime.entities[record.uid]
        row=self.adapter.registry.async_get(entity.entity_id)
        state=self.hass.states.get(entity.entity_id)
        if (row is None or row.platform!="pilotsuite_single_action" or row.unique_id!=record.uid
            or row.config_entry_id!=runtime.entry_id or row.disabled or row.hidden_by
            or not state or state.state=="unavailable" or state.attributes.get("restored")
            or not all(user.permissions.check_entity(entity.entity_id,p)
                       for p in (self.adapter._read,self.adapter._control))):
            return None
        return runtime

    async def prepare(self,connection,*,anchor,uid,name,desired):
        result=await self.adapter._authorize(connection,anchor)
        if not result:return None
        user,principal,preview=result
        rows=await self.hass.async_add_executor_job(self.adapter.store.list)
        record=next((x for x in rows if x.uid==uid and x.zone==anchor),None)
        latest=await self.adapter._authorize(connection,anchor)
        if not record or not latest or not _same(principal,latest[1]) or latest[2]!=preview:return None
        runtime=self._runtime(record,latest[0])
        if not runtime:return None
        try:
            plan=prepare_revision(principal,preview,self.adapter._draft_capabilities(preview),
                                  record=record,name=name,desired=desired,now=self.clock())
        except SaveRefused:return None
        for key,value in tuple(self.recovery.items()):
            if value[-1]<=self.clock():self.recovery.pop(key)
        if len(self.recovery)>=32:return None
        for key,(old,_) in tuple(self.pending.items()):
            if old.deadline<=self.clock() or old.actor.connection is connection:self.pending.pop(key)
        if len(self.pending)>=32:return None
        token=token_urlsafe(24)
        self.pending[token]=(plan,runtime)
        return token,deepcopy(plan.draft.targets)

    async def confirm(self,connection,token,*,confirmed):
        from . import managed_scene_entry as entry
        pair=self.pending.get(token) if isinstance(token,str) else None
        if pair is None or pair[0].actor.connection is not connection:return "unavailable"
        plan,runtime=self.pending.pop(token)
        lock=self.hass.data.get(entry.LOCK_KEY)
        if lock is None or confirmed is not True:return "unavailable"
        async with self.adapter.source._guard,lock:
            latest=await self.adapter._authorize(connection,plan.expected.zone)
            if (not latest or not _same(plan.actor,latest[1]) or self.clock()>=plan.deadline
                or self._runtime(plan.expected,latest[0]) is not runtime):return "refresh_required"
            _,principal,preview=latest
            capabilities=self.adapter._draft_capabilities(preview)
            try:
                fresh=prepare_revision(principal,preview,capabilities,record=plan.expected,
                    name=plan.name,desired=plan.draft.desired,now=self.clock())
            except SaveRefused:return "refresh_required"
            if fresh.draft!=plan.draft or not runtime.fence_edit(plan.expected):return "refresh_required"
            entity=runtime.entities[plan.expected.uid]
            row=self.adapter.registry.async_get(entity.entity_id)
            expected=ManagedScene(plan.expected.uid,plan.expected.zone,plan.name,
                {preview.bindings[e].registry_id:{"last_entity":e,"state":deepcopy(target)}
                 for e,target in fresh.draft.targets.items()},plan.expected.revision+1)
            key=(runtime.entry_id,plan.expected.uid)
            fences=self.hass.data.setdefault(entry.REVISION_FENCE_KEY,{})
            fences[key]=token
            # This exact entry/UID fence survives a config-entry reload.
            # No stale executable scene is exposed during reconciliation.
            operation=uuid4().hex
            try:
                await self.hass.async_add_executor_job(lambda:self.adapter.store.begin_recovery(
                    old=plan.expected,new=expected,entry=key[0],operation=operation,actor=principal.actor,
                    scope=_scope_digest(preview,capabilities,fresh.draft),registry=row.id,
                    entity=row.entity_id,labels=row.labels))
            except Exception:
                pass
            journal=await self._journal(key[1],operation)
            if (not journal or journal["old"]!=plan.expected or journal["new"]!=expected):
                return "recovery_required"
            self.recovery[token]=(plan,expected,key,row.id,row.entity_id,frozenset(row.labels),operation,self.clock()+120)
            if not await self._fresh_recovery(connection,plan,row.entity_id):
                return "recovery_required"
            # From this point old runtime remains fenced on every outcome,
            # including failed/ambiguous storage. Never claim active save.
            try:
                await self.adapter._run_storage(lambda:_commit_fenced_or_unloaded(
                    self.adapter.store,plan,principal=principal,preview=preview,capabilities=capabilities,
                    now=self.clock(),confirmed=True,currently_authorized=True,operation=operation))
            except Exception:
                pass  # Return status ONLY from independent durable readback.
            actual=await self._readback(plan,expected)
            if not await self._fresh_recovery(connection,plan,row.entity_id):return "recovery_required"
            if actual==expected:return "stored_reload_required"
            if actual==plan.expected:return "not_stored_reload_required"
            return "storage_unconfirmed_reload_required"

    async def _journal(self,uid,operation=None):
        try:rows=await self.hass.async_add_executor_job(self.adapter.store.recovery_records)
        except Exception:return None
        found=[row for row in rows if row["old"].uid==uid and (operation is None or row["operation"]==operation)]
        return found[0] if len(found)==1 else None

    async def quarantined_metadata(self,connection,anchor):
        """Read exact owner journal while global authority remains fenced.

        No recovery receipt, grant, runtime reload, journal mutation or action.
        The normal workspace and every edit/recovery route remain unavailable.
        """
        from . import managed_scene_entry as entry
        source=self.adapter.source
        def fenced():
            return (source._reset_allowed is True and not source._active()
                    and source._serving() and self.adapter._enabled() is True)
        async def authenticate():
            if not fenced():return None
            user=await source._principal(connection)
            if not user or not user.is_admin or not fenced():return None
            scope=self.adapter._scope_snapshot(user,anchor)
            if not scope:return None
            epoch,bindings,targets=scope
            from .managed_scene_save import Preview
            principal=Principal(connection,user.id,connection.refresh_token_id)
            return user,principal,Preview(user.id,principal.refresh,anchor,epoch,bindings,targets)
        try:
            first=await authenticate()
            if not first:return None
            runtime=self.hass.data.get(entry.RUNTIME_KEY)
            if runtime is None or not runtime._active():return None
            snapshot=await self.hass.async_add_executor_job(self.adapter.store.read_recovery_snapshot)
            second=await authenticate()
            if not second or second[1:]!=first[1:] or self.hass.data.get(entry.RUNTIME_KEY) is not runtime:return None
            # Independent readback, not a held transaction across asynchronous auth.
            if await self.hass.async_add_executor_job(self.adapter.store.read_recovery_snapshot)!=snapshot:return None
            latest=await authenticate()
            if not latest or latest[1:]!=first[1:] or self.hass.data.get(entry.RUNTIME_KEY) is not runtime or not runtime._active():return None
            user,principal,preview=latest;rows=[]
            capabilities=self.adapter._draft_capabilities(preview)
            for journal,actual in snapshot:
                old,new=journal["old"],journal["new"]
                if journal["actor"]!=principal.actor or old.zone!=anchor:continue
                key=(journal["entry"],old.uid);entity=runtime.entities.get(old.uid)
                if (runtime.entry_id!=key[0] or entity is None or entity._record!=actual
                    or not runtime._revision_fenced(old.uid)
                    or not self._owned_registry(journal["entity"],journal["registry"],key,frozenset(journal["labels"]))
                    or entity.entity_id!=journal["entity"]
                    or not all(user.permissions.check_entity(journal["entity"],p) for p in (self.adapter._read,self.adapter._control))):continue
                desired=[]
                for target in new.targets.values():
                    value=target["state"];item={"entity":target["last_entity"],"state":value["state"]}
                    if "brightness" in value:item["brightness"]=value["brightness"]
                    desired.append(item)
                try:
                    plan=prepare_revision(principal,preview,capabilities,record=old,name=new.name,desired=desired,now=self.clock())
                except SaveRefused:continue
                if _scope_digest(preview,capabilities,plan.draft)!=journal["scope"]:continue
                rows.append({"zone":anchor,"uid":old.uid,"entity":journal["entity"],"name":actual.name,
                    "previousRevision":old.revision,"pendingRevision":new.revision,"storedRevision":actual.revision})
            if not rows or not fenced():return None
            return {"schema":"pilotsuite/managed-scene-catalog/1","authorized":True,"actor":principal.actor,
                "anchor":anchor,"status":"recovery_required","recovery":rows}
        except Exception:
            return None

    async def prepare_durable_recovery(self,connection,*,anchor,uid):
        """Fresh same-owner admin session after process restart; no old token."""
        from . import managed_scene_entry as entry
        auth=await self.adapter._authorize(connection,anchor)
        journal=await self._journal(uid)
        if not auth or not journal:return None
        user,principal,preview=auth
        if journal["actor"]!=principal.actor or journal["old"].zone!=anchor:return None
        key=(journal["entry"],uid)
        runtime=self.hass.data.get(entry.RUNTIME_KEY)
        labels=frozenset(journal["labels"])
        if (runtime is None or runtime.entry_id!=key[0] or uid not in runtime.entities
            or not runtime._revision_fenced(uid)
            or not self._owned_registry(journal["entity"],journal["registry"],key,labels)
            or not all(user.permissions.check_entity(journal["entity"],p) for p in (self.adapter._read,self.adapter._control))):
            return None
        desired=[]
        for row in journal["new"].targets.values():
            value=row["state"];item={"entity":row["last_entity"],"state":value["state"]}
            if "brightness" in value:item["brightness"]=value["brightness"]
            desired.append(item)
        try:
            capabilities=self.adapter._draft_capabilities(preview)
            plan=prepare_revision(principal,preview,capabilities,record=journal["old"],name=journal["new"].name,
                                  desired=desired,now=self.clock())
            if _scope_digest(preview,capabilities,plan.draft)!=journal["scope"]:return None
        except (SaveRefused,KeyError,TypeError,ValueError):return None
        actual=await self._readback(plan,journal["new"])
        if (actual is None or runtime.entities[uid]._record not in (journal["old"],journal["new"])
            or not await self._fresh_recovery(connection,plan,journal["entity"])
            or await self._journal(uid,journal["operation"])!=journal
            or self.hass.data.get(entry.RUNTIME_KEY) is not runtime):return None
        for token,value in tuple(self.recovery.items()):
            if value[-1]<=self.clock() or value[2]==key:self.recovery.pop(token)
        if len(self.recovery)>=32:return None
        token=token_urlsafe(24)
        self.hass.data.setdefault(entry.REVISION_FENCE_KEY,{})[key]=token
        self.recovery[token]=(plan,journal["new"],key,journal["registry"],journal["entity"],labels,
                              journal["operation"],self.clock()+120)
        return token,"stored_reload_required" if actual==journal["new"] else "not_stored_reload_required"

    async def _readback(self,plan,expected):
        try:rows=await self.hass.async_add_executor_job(self.adapter.store.list)
        except Exception:return None
        found=[row for row in rows if row.uid==expected.uid]
        return found[0] if len(found)==1 and found[0] in (plan.expected,expected) else None

    async def _fresh_recovery(self,connection,plan,entity_id):
        latest=await self.adapter._authorize(connection,plan.expected.zone)
        if not latest or not _same(plan.actor,latest[1]):return False
        user,principal,preview=latest
        if not all(user.permissions.check_entity(entity_id,p) for p in (self.adapter._read,self.adapter._control)):
            return False
        try:
            fresh=prepare_revision(principal,preview,self.adapter._draft_capabilities(preview),
                record=plan.expected,name=plan.name,desired=plan.draft.desired,now=self.clock())
        except SaveRefused:return False
        return fresh.draft==plan.draft

    def _owned_registry(self,entity_id,registry_id,key,labels):
        row=self.adapter.registry.async_get(entity_id)
        return bool(row and row.id==registry_id and row.platform=="pilotsuite_single_action"
                    and row.config_entry_id==key[0] and row.unique_id==key[1]
                    and not row.disabled and not row.hidden_by and frozenset(row.labels)==labels)

    async def recover(self,connection,token,*,confirmed):
        """One explicit, exact Core config-entry reload request. Still private."""
        from . import managed_scene_entry as entry
        from homeassistant.components.scene.const import DATA_COMPONENT
        pair=self.recovery.get(token) if isinstance(token,str) else None
        if pair is None or pair[0].actor.connection is not connection:return "unavailable"
        plan,expected,key,registry_id,entity_id,labels,operation,deadline=self.recovery.pop(token)
        lock=self.hass.data.get(entry.LOCK_KEY)
        fences=self.hass.data.get(entry.REVISION_FENCE_KEY,{})
        if lock is None or confirmed is not True or self.clock()>=deadline or fences.get(key)!=token:
            return "unavailable"
        # Core reload itself acquires the entry lock in async_unload/setup.
        # Hold our source guard, but release the entry lock before invoking it.
        async with self.adapter.source._guard:
            async with lock:
                runtime=self.hass.data.get(entry.RUNTIME_KEY)
                if (runtime is None or runtime.entry_id!=key[0] or runtime.busy or runtime.closing
                    or not self._owned_registry(entity_id,registry_id,key,labels)
                    or not await self._fresh_recovery(connection,plan,entity_id)):
                    return "recovery_required"
                actual=await self._readback(plan,expected)
                journal=await self._journal(key[1],operation)
                if (not journal or journal["old"]!=plan.expected or journal["new"]!=expected or actual is None or runtime.busy or self.hass.data.get(entry.RUNTIME_KEY) is not runtime
                    or not await self._fresh_recovery(connection,plan,entity_id) or runtime.busy):
                    return "recovery_required"
                runtime.closing=True  # no new scene dispatch between gate and Core unload
            try:
                reloaded=await self.hass.config_entries.async_reload(key[0])
            except Exception:
                reloaded=False
            if reloaded is not True:
                if self.hass.data.get(entry.RUNTIME_KEY) is runtime:runtime.closing=False
                return "recovery_required"
            # Actual platform registration is asynchronous. Bounded exact
            # readback, not a second reload or synthetic registration.
            for _ in range(60):
                loaded=self.hass.data.get(entry.RUNTIME_KEY)
                component=self.hass.data.get(DATA_COMPONENT)
                entity=component.get_entity(entity_id) if component else None
                if (loaded is not None and loaded is not runtime and loaded.entry_id==key[0]
                    and loaded.entities.get(key[1]) is entity and entity is not None and entity._record==actual):
                    break
                await asyncio.sleep(.05)
            else:return "recovery_required"
            if (not self._owned_registry(entity_id,registry_id,key,labels)
                or await self._readback(plan,expected)!=actual or not await self._fresh_recovery(connection,plan,entity_id)
                or not self._owned_registry(entity_id,registry_id,key,labels)
                or self.hass.data.get(entry.RUNTIME_KEY) is not loaded or fences.get(key)!=token
                or not loaded._active() or not self.hass.states.get(entity_id)
                or self.hass.states.get(entity_id).state=="unavailable"
                or self.hass.states.get(entity_id).attributes.get("restored")):
                return "recovery_required"
            try:
                await self.hass.async_add_executor_job(self.adapter.store.clear_recovery,journal,actual)
            except Exception:
                return "recovery_required"
            try:
                remaining=await self.hass.async_add_executor_job(self.adapter.store.recovery_records)
            except Exception:
                return "recovery_required"
            if (any(j["old"].uid==key[1] for j in remaining)
                or not await self._fresh_recovery(connection,plan,entity_id)
                or self.hass.data.get(entry.RUNTIME_KEY) is not loaded):
                return "recovery_required"
            loaded.fenced.discard(key[1]);fences.pop(key)
            return "saved_available" if actual==expected else "not_saved_original_available"

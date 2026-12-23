"""Native Scene platform for explicitly enrolled Companion scene storage."""
from contextlib import asynccontextmanager
from pathlib import Path
import re

from . import managed_scene_entry as scene_entry
from .managed_scene_platform import CompanionManagedScene,SceneIntent,_error
from .managed_scene_store import DATABASE,ManagedSceneStore

_UID=re.compile(r"pilotsuite_[a-f0-9]{32}")


async def _deny_dispatch(_context,_intent):
    raise RuntimeError("Managed Scene dispatch is not enabled")


class _SceneRuntime:
    """One current config-entry platform registration, never a dispatch path."""

    def __init__(self,hass,entry_id,add_entities):
        self.hass=hass
        self.entry_id=entry_id
        self.add_entities=add_entities
        self.queued=set()
        self.entities={}
        self.busy=set()
        self.fenced=set()
        self.closing=False
        self.folder=Path(hass.config.path(".storage"))

    def _load(self):
        path=self.folder/DATABASE
        if not path.exists() and not path.is_symlink():
            return ()
        return ManagedSceneStore(self.folder).list()

    def _active_invocation(self):
        if (scene_entry.STAGING_READY is not True or self.hass.data.get(scene_entry.RUNTIME_KEY) is not self
            or self.hass.data.get(scene_entry.DATA_KEY)!=self.entry_id):
            return None
        return self.hass.data.get(scene_entry.INVOCATION_KEY)

    async def _resolve(self,user,zone,ids):
        invocation=self._active_invocation()
        return await invocation.resolve_bindings(user,zone,ids) if invocation else {}

    async def _dispatch(self,context,intent):
        invocation=self._active_invocation()
        if invocation is None:
            return await _deny_dispatch(context,intent)
        async with self.activation_permit(intent):
            return await invocation.dispatch_verified(context,intent)

    def _active(self):
        return (scene_entry.STAGING_READY is True and not self.closing
                and self.hass.data.get(scene_entry.RUNTIME_KEY) is self
                and self.hass.data.get(scene_entry.DATA_KEY)==self.entry_id)

    def _matches(self,intent):
        entity=self.entities.get(intent.uid)
        record=entity._record if entity else None
        if not record or (record.zone,record.revision)!=(intent.zone,intent.revision):
            return False
        return (len(intent.bindings)==len(record.targets)
                and {b.registry_id for b in intent.bindings}==set(record.targets)
                and {b.entity_id:record.targets[b.registry_id]["state"] for b in intent.bindings}==intent.targets)

    def _revision_fenced(self,uid):
        return (uid in self.fenced or (self.entry_id,uid) in
                self.hass.data.get(scene_entry.REVISION_FENCE_KEY,{}))

    def revision_available(self,record):
        entity=self.entities.get(record.uid)
        return bool(self._active() and entity and entity._record==record and not self._revision_fenced(record.uid))

    @asynccontextmanager
    async def activation_permit(self,intent):
        """One per-UID lease covers the entire native dispatch await."""
        if (not self._active() or not isinstance(intent,SceneIntent) or intent.uid in self.busy
            or self._revision_fenced(intent.uid) or not self._matches(intent)):
            raise _error()
        self.busy.add(intent.uid)
        try:
            yield
        finally:
            self.busy.discard(intent.uid)

    def fence_edit(self,record):
        """Atomically deny new activation/enrollment before a staged CAS.

        Until actual unload/reload, never clear this fence even on failure.
        """
        if not self.revision_available(record) or record.uid in self.busy:
            return False
        self.fenced.add(record.uid)
        return True

    def queue(self,records):
        entities=[]
        for record in records:
            if record.uid in self.queued:
                continue
            entities.append(CompanionManagedScene(record,resolve_bindings=self._resolve,
                                                  dispatch_verified=self._dispatch))
        if entities:
            self.add_entities(entities)
            self.queued.update(entity._attr_unique_id for entity in entities)
            self.entities.update((entity._attr_unique_id,entity) for entity in entities)

    async def publish(self,uid,zone):
        rows=await self.hass.async_add_executor_job(self._load)
        record=next((x for x in rows if x.uid==uid and x.zone==zone),None)
        if record is None:
            return False
        self.queue([record])
        # Queueing is not proof of registry presence or loaded state.
        return True


async def async_setup_entry(hass,entry,async_add_entities):
    if (scene_entry.STAGING_READY is not True or hass.data.get(scene_entry.DATA_KEY)!=entry.entry_id
        or hass.data.get(scene_entry.RUNTIME_KEY) is not None):
        raise RuntimeError("Managed Scene platform is not enrolled")
    runtime=_SceneRuntime(hass,entry.entry_id,async_add_entities)
    existing=await hass.async_add_executor_job(runtime._load)
    if existing:
        journals=await hass.async_add_executor_job(ManagedSceneStore(runtime.folder).recovery_records)
        runtime.fenced.update(journal["old"].uid for journal in journals)
    runtime.queue(existing)
    hass.data[scene_entry.RUNTIME_KEY]=runtime


async def publish_stored_scene(hass, uid, zone):
    """Queue an already-verified successful store receipt's exact UID/zone.

    Caller is the native server adapter after a confirmed private store write,
    never a client route. Never accept browser-supplied registry identity or
    mutable record data. Return only whether the record was queued, or already
    queued, on the enrolled platform. Readback is separate and authoritative.
    """
    if (scene_entry.STAGING_READY is not True or not isinstance(uid,str) or not _UID.fullmatch(uid)
        or not isinstance(zone,str) or not zone):
        return False
    lock=hass.data.get(scene_entry.LOCK_KEY)
    if lock is None:
        return False
    async with lock:
        runtime=hass.data.get(scene_entry.RUNTIME_KEY)
        if runtime is None or hass.data.get(scene_entry.DATA_KEY)!=runtime.entry_id:
            return False
        return await runtime.publish(uid,zone)

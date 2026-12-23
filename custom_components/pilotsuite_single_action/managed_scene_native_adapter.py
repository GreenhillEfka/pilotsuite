"""Native Companion scene save/readback, gated by an active loaded entry.

The adapter saves metadata only. It never requests reload, activation or HA
device commands.
"""
from collections.abc import Mapping
from hashlib import sha256
import json
import re
from time import monotonic

from .managed_scene_receipts import Principal,SceneSaveReceipts
from .managed_scene_save import Preview,ScopeBinding
from .zone_scene_snapshot import capture_scene
from .managed_scene_edited_draft import DraftCapability

_DOMAIN="pilotsuite_single_action"
_ROUTE=_DOMAIN+"/managed_scene_save"
_DRAFT_ROUTE=_DOMAIN+"/managed_scene_edited_save"
_TOKEN=re.compile(r"[A-Za-z0-9_-]{32}")
_SCENE=re.compile(r"scene\.[a-z0-9_]{1,248}")
_MAX_STATUS=64
_STATUS_TTL=15*60


class ManagedSceneNativeAdapter:
    """Require live enrollment in production; permit explicitly isolated fixtures."""

    def __init__(self,hass,source,store,*,registry,workspace_listing,current,
                 policy_read,policy_control,teststand=False,enabled_check=None,clock=monotonic,
                 test_registration_current=None):
        if teststand is not True and not callable(enabled_check):
            raise ValueError("native_loaded_entry_check_required")
        if test_registration_current is not None and (teststand is not True or not callable(test_registration_current)):
            raise ValueError("test_registration_check_requires_teststand")
        self._registration_current=test_registration_current or self._native_registration_current
        self._enabled=enabled_check if callable(enabled_check) else lambda:True
        self.hass=hass
        self.source=source
        self.store=store
        self.registry=registry
        self._workspace=workspace_listing
        self._current=current
        self._read=policy_read
        self._control=policy_control
        self._clock=clock
        self._receipts=SceneSaveReceipts(store,clock=clock)
        self._status={}

    async def _authorize(self,connection,anchor):
        if (self._enabled() is not True or not self.source._active() or
            not isinstance(anchor,str) or not anchor.startswith("binary_sensor.")):
            return None
        user=await self.source._principal(connection)
        if not user or not user.is_admin or not self.source._active() or self._enabled() is not True:
            return None
        session=connection.refresh_token_id
        if not isinstance(session,str) or not session:
            return None
        scope=self.current_scope(user,anchor)
        if not scope:
            return None
        epoch,bindings,targets=scope
        principal=Principal(connection,user.id,session)
        return user,principal,Preview(user.id,session,anchor,epoch,bindings,targets)

    def current_scope(self,user,anchor):
        """Check the existing native scope for an already freshly resolved HA user."""
        if not self.source._active():return None
        return self._scope_snapshot(user,anchor)

    def _scope_snapshot(self,user,anchor):
        """Pure existing scope projection; callers enforce their own lifecycle gate."""
        if (self._enabled() is not True
            or not user or not user.is_admin or getattr(user,"is_active",True) is False
            or getattr(user,"system_generated",False)
            or not isinstance(anchor,str) or not anchor.startswith("binary_sensor.")):
            return None
        allowed=lambda entity:user.permissions.check_entity(entity,self._read)
        listing=self._workspace(self.hass,self.registry,user,anchor)
        zone=self.registry.async_get(anchor)
        if (not isinstance(listing,Mapping) or not zone or zone.entity_id!=anchor or
            not isinstance(zone.id,str) or not zone.id or not allowed(anchor)):
            return None
        bindings,states={},{}
        members=listing.get("members",())
        if not isinstance(members,(list,tuple)) or len(members)>512:
            return None
        for row in members:
            entity=row.get("entity") if isinstance(row,Mapping) else None
            if (not isinstance(entity,str) or not entity.startswith("light.") or not allowed(entity)
                or not user.permissions.check_entity(entity,self._control)):
                continue
            entry=self.registry.async_get(entity)
            if (not entry or entry.platform in ("group","switch_as_x","template") or
                entry.disabled or entry.hidden_by or entry.entity_id!=entity):
                continue
            exact=self._current(self.hass,anchor,entity)
            if not exact or not exact[0]:
                # A normally eligible but currently unknowable leaf cannot
                # yield an authoritative full-scope revision.
                return None
            binding,state=exact
            if binding.registry_id!=entry.id or binding.zone_id!=anchor or binding.member_id!=entity:
                return None
            if entity in bindings or len(bindings)>=128:
                return None
            bindings[entity]=ScopeBinding(entry.id,binding.revision)
            states[entity]={"entity_id":entity,"state":state.state,"attributes":dict(state.attributes)}
        if not bindings:
            return None
        capture=capture_scene(states,set(bindings),{"light"})
        epoch=sha256(json.dumps([zone.id,anchor,sorted(bindings)],
                               separators=(",",":")).encode()).hexdigest()
        return epoch,bindings,capture.entities

    async def prepare(self,connection,*,anchor,name,selected):
        # This is the selection-bound review; only after this should the UI
        # display exact selected rows for explicit save confirmation.
        result=await self._authorize(connection,anchor)
        if not result:
            return {"status":"unavailable"}
        _,principal,preview=result
        try:
            issue=self._receipts.issue(principal,preview,name=name,selected=selected)
        except (ValueError,TypeError):
            return {"status":"refresh_required"}
        return {"status":"ready","anchor":anchor,"receipt":issue.receipt,"seconds":issue.expires_in,
                "name":name.strip(),"selected":list(selected),
                "rows":[{"entity":entity,"state":dict(preview.targets[entity])} for entity in selected]}

    def _draft_capabilities(self,preview):
        result={}
        for entity in preview.targets:
            state=self.hass.states.get(entity)
            if not state or getattr(state,'entity_id',None)!=entity:
                continue
            attrs=state.attributes
            sample=capture_scene({entity:{'entity_id':entity,'state':state.state,'attributes':dict(attrs)}},{entity},{'light'})
            modes=attrs.get('supported_color_modes')
            if (sample.entities.get(entity)!=preview.targets[entity] or attrs.get('entity_id') or
                attrs.get('effect') not in (None,'off') or not isinstance(modes,(list,tuple,set,frozenset)) or
                not all(isinstance(mode,str) for mode in modes)):
                continue
            result[entity]=DraftCapability(tuple(sorted(set(modes))),
                self.hass.services.has_service('light','turn_on'),self.hass.services.has_service('light','turn_off'))
        return result

    async def prepare_edited(self,connection,*,anchor,name,desired):
        result=await self._authorize(connection,anchor)
        if not result:return {'status':'unavailable'}
        _,principal,preview=result
        try:
            issue,edited=self._receipts.issue_edited(principal,preview,name=name,desired=desired,
                capabilities=self._draft_capabilities(preview))
        except (ValueError,TypeError):return {'status':'refresh_required'}
        return {'status':'ready','anchor':anchor,'receipt':issue.receipt,'seconds':issue.expires_in,
                'digest':edited.digest,'name':name.strip(),'rows':[{'entity':row['entity'],
                'desired':row,'state':edited.targets[row['entity']],'current':preview.targets[row['entity']]} for row in edited.desired]}

    async def confirm(self,connection,*,anchor,receipt,confirmed,edited=False):
        async with self.source._guard:
            result=await self._authorize(connection,anchor)
            if not result or not connection.refresh_token_id:
                return {"status":"unavailable"}
            _,principal,_=result
            async def reauthorize(_,zone):
                latest=await self._authorize(connection,zone)
                if not latest:return (None,None,None) if edited else (None,None)
                return (latest[1],latest[2],self._draft_capabilities(latest[2])) if edited else (latest[1],latest[2])
            outcome=await self._receipts.confirm(principal,receipt,route=_DRAFT_ROUTE if edited else _ROUTE,zone=anchor,
                confirmed=confirmed,resolve_current=reauthorize,
                run_storage=self._run_storage)
            if outcome.scene_uid:
                now=self._clock()
                for key,row in tuple(self._status.items()):
                    if now>=row[4]:self._status.pop(key)
                if len(self._status)>=_MAX_STATUS:
                    self._status.pop(next(iter(self._status)))
                self._status[receipt]=(principal.actor,principal.refresh,anchor,outcome.scene_uid,now+_STATUS_TTL)
            return {"status":outcome.status,"sceneUid":outcome.scene_uid}

    async def _run_storage(self,write):
        if self._enabled() is not True:
            from .managed_scene_save import SaveRefused
            raise SaveRefused("managed_scene_entry_unloaded")
        return await self.hass.async_add_executor_job(write)

    def _native_registration_current(self,record,entity,entry):
        # A registry row and available HA state can outlive an old loaded
        # revision while CAS recovery quarantines it. Require the exact live
        # runtime and native platform entity, not just registration metadata.
        from homeassistant.components.scene.const import DATA_COMPONENT
        from .managed_scene_entry import RUNTIME_KEY
        runtime=self.hass.data.get(RUNTIME_KEY)
        component=self.hass.data.get(DATA_COMPONENT)
        if runtime is not None and (entry.hidden_by or entry.config_entry_id!=runtime.entry_id):
            return None  # Known foreign/hidden registration, not a pending own entity.
        live=runtime.entities.get(record.uid) if runtime is not None else None
        return bool(runtime and component and live is not None and
            runtime.revision_available(record) and live.entity_id==entity and
            component.get_entity(entity) is live)

    async def read_status(self,connection,*,anchor,receipt):
        if not isinstance(receipt,str) or not _TOKEN.fullmatch(receipt):
            return {"status":"unavailable"}
        authority=await self._authorize(connection,anchor)
        status=self._status.get(receipt)
        if not authority or not status:
            return {"status":"unavailable"}
        user,principal,preview=authority
        if status[:3]!=(principal.actor,principal.refresh,anchor) or status[4]<=self._clock():
            return {"status":"unavailable"}
        _,_,_,uid,_=status
        try:
            records=await self.hass.async_add_executor_job(self.store.list)
        except Exception:
            return {"status":"unavailable"}
        latest=await self._authorize(connection,anchor)
        if not latest or latest[1]!=principal or latest[2].bindings!=preview.bindings:
            return {"status":"unavailable"}
        record=next((x for x in records if x.uid==uid and x.zone==anchor),None)
        if record is None:
            return {"status":"storage_unconfirmed","anchor":anchor,"receipt":receipt,"sceneUid":uid}
        # This receipt was created only for a new revision-1 scene. It must
        # never attest an edited revision of the same stable native UID.
        if record.revision!=1:
            return {"status":"unavailable"}
        if not set(record.targets)<= {x.registry_id for x in latest[2].bindings.values()}:
            return {"status":"unavailable"}
        current_user=latest[0]
        entity=self.registry.async_get_entity_id("scene",_DOMAIN,uid)
        entry=self.registry.async_get(entity) if isinstance(entity,str) and _SCENE.fullmatch(entity) else None
        live=self.hass.states.get(entity) if entry else None
        if (entry and not entry.disabled and entry.unique_id==uid and entry.platform==_DOMAIN and live
            and live.state!="unavailable" and not live.attributes.get("restored")
            and current_user.permissions.check_entity(entity,self._read)):
            registration=self._registration_current(record,entity,entry)
            if registration is None:
                return {"status":"unavailable"}
            if registration is True:
                return {"status":"available","anchor":anchor,"receipt":receipt,"sceneUid":uid,"entity":entity}
        return {"status":"stored_registration_pending","anchor":anchor,"receipt":receipt,"sceneUid":uid}

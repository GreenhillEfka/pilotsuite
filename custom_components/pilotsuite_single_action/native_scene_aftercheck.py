"""Dormant, short-lived original on/off scene observation; never dispatches.

Only an explicitly armed, scoped native scene confirmation may start this
observer inside the existing Executor fence. No Recorder, raw event archive,
scene configuration write, automatic reapplication or UI capability claim.
"""
from dataclasses import dataclass, field
from time import monotonic,time
from secrets import token_hex
from math import isfinite
import re

from homeassistant.auth import EVENT_USER_UPDATED, EVENT_USER_REMOVED
from homeassistant.auth.models import TOKEN_TYPE_NORMAL
from homeassistant.components.homeassistant.scene import EVENT_SCENE_RELOADED
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr
from homeassistant.const import EVENT_HOMEASSISTANT_STOP, EVENT_STATE_CHANGED
from homeassistant.core import callback

from .scene_leaf_identity import single_leaf
from .zone_scene_snapshot import compare_loaded_light_scene

SCENE_AFTERCHECK_READY = True
_ARM_SECONDS = 10.0
_CAPTURE_SECONDS = 2.0
_KEEP_SECONDS = 60.0
_MAX_OPEN = 16


def _reliable(state, entity):
    if state is None or state.entity_id != entity or state.state not in ('on','off'):
        return False
    attrs = state.attributes
    modes = attrs.get('supported_color_modes')
    return (isinstance(modes,(list,tuple,set,frozenset)) and set(modes)=={'onoff'}
            and attrs.get('color_mode') in ((None,'onoff') if state.state=='off' else ('onoff',))
            and not attrs.get('assumed_state') and not attrs.get('restored')
            and 'entity_id' not in attrs and 'group' not in attrs
            and 'brightness' not in attrs and attrs.get('effect') in (None,'off')
            and isinstance(state.context.id,str) and bool(state.context.id)
            and state.last_changed.utcoffset() is not None and state.last_changed<=state.last_updated)


@dataclass(frozen=True,slots=True)
class _Leaf:
    binding: object
    target: str
    state: object = field(compare=False)


@dataclass(frozen=True,slots=True)
class _Scope:
    actor: str
    session: str
    binding: object
    digest: str
    loaded: object = field(compare=False)
    leaves: tuple[_Leaf,...]


def _same_scope(before,after):
    return type(after) is _Scope and before==after and before.loaded is after.loaded


@dataclass(slots=True)
class _Record:
    scope: _Scope
    proof: str
    observation_id: str
    subscription: object
    disconnect: object = None
    timer: object = None
    listen: object = None
    context: str | None = None
    arm_until: float = 0
    open_until: float = 0
    review_until: float = 0
    submitted: bool = False
    complete: bool = False
    reached: dict = field(default_factory=dict)
    authority: object = None
    watch_id: int | None = None
    watch_close: object = None
    review_spent: bool = False


class NativeSceneAftercheck:
    def __init__(self,hass,source,*,registry,resolve,scene_snapshot,clock=monotonic,watch_workspace=None):
        self.hass,self.source,self.registry,self.resolve=hass,source,registry,resolve
        self.scene_snapshot,self.clock=scene_snapshot,clock
        self.records={};self.invalidators=[];self.watch_workspace=watch_workspace
        hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP,self._stop)

    @callback
    def _stop(self,_event):
        for connection in tuple(self.records):self._drop(connection)

    @callback
    def _changed_actor(self,event):
        for connection,record in tuple(self.records.items()):
            if event.data.get('user_id')==record.scope.actor:self._drop(connection)

    @callback
    def _changed_scope(self,_event):
        # A reverted registry/scene change between samples does not preserve
        # continuous identity. Conservative invalidation, no payload retained.
        for connection in tuple(self.records):self._drop(connection)

    def _watch_scope(self):
        if self.invalidators:return
        for event in (EVENT_SCENE_RELOADED,er.EVENT_ENTITY_REGISTRY_UPDATED,ar.EVENT_AREA_REGISTRY_UPDATED,
                      lr.EVENT_LABEL_REGISTRY_UPDATED,dr.EVENT_DEVICE_REGISTRY_UPDATED):
            self.invalidators.append(self.hass.bus.async_listen(event,self._changed_scope))
        for event in (EVENT_USER_UPDATED,EVENT_USER_REMOVED):
            self.invalidators.append(self.hass.bus.async_listen(event,self._changed_actor))
        if self.watch_workspace is not None:self.invalidators.append(self.watch_workspace(self._changed_scope))

    def _authority(self,connection,principal=None):
        """One exact normal stock human session, no broad ACL inference."""
        from homeassistant.auth.const import GROUP_ID_ADMIN
        from homeassistant.auth.models import User
        from homeassistant.auth.permissions.const import CAT_ENTITIES
        from .native_workspace_entry import is_workspace_entry,YAML_OWNER
        try:
            user=connection.user
            session=connection.refresh_token_id
            auth_close=connection.subscriptions.get('auth')
            token=self.hass.auth.async_get_refresh_token(session)
            initial_expiry=getattr(token,'expire_at',None)
            workspace_id=self.source.workspace_entry_id
            yaml_owned=self.hass.data.get(YAML_OWNER)
            workspace=self.hass.config_entries.async_get_entry(workspace_id) if workspace_id else None
            if (not callable(auth_close) or type(initial_expiry) not in (int,float) or not isfinite(initial_expiry)
                    or initial_expiry<=time()+_ARM_SECONDS+_CAPTURE_SECONDS+_KEEP_SECONDS
                    or principal is not None and principal is not user):return None
            def valid():
                try:
                    if (SCENE_AFTERCHECK_READY is not True or not self.source._active()
                            or type(user) is not User or connection.user is not user
                            or user.is_active is not True or user.system_generated or user.is_admin is not True
                            or not (user.is_owner is True or len(user.groups)==1 and user.groups[0].id==GROUP_ID_ADMIN
                                    and user.groups[0].system_generated is True and type(user.groups[0].policy) is dict
                                    and set(user.groups[0].policy)=={CAT_ENTITIES} and user.groups[0].policy[CAT_ENTITIES] is True)
                            or connection.subscriptions.get('auth') is not auth_close or connection.refresh_token_id!=session
                            or not token or token.user is not user or token.token_type!=TOKEN_TYPE_NORMAL
                            or self.hass.auth.async_get_refresh_token(session) is not token
                            or type(token.expire_at) not in (int,float) or not isfinite(token.expire_at)
                            or token.expire_at<initial_expiry or token.expire_at<=time()
                            or self.source.workspace_entry_id!=workspace_id or self.hass.data.get(YAML_OWNER) is not yaml_owned
                            or not (yaml_owned is True and workspace_id is None or yaml_owned is False and workspace_id
                                    and self.hass.config_entries.async_get_entry(workspace_id) is workspace and is_workspace_entry(workspace))):
                        return False
                    self.hass.auth.async_validate_refresh_token(token,connection.remote)
                    return True
                except Exception:return False
            return valid if valid() else None
        except Exception:return None

    @staticmethod
    def _watch_key(anchor,entity,revision,observation_id):
        return all(type(value) is str and re.fullmatch(pattern,value) is not None for value,pattern in (
            (anchor,r'binary_sensor\.[a-z0-9_]{1,128}'),(entity,r'scene\.[a-z0-9_]{1,128}'),
            (revision,r'[a-f0-9]{64}'),(observation_id,r'[a-f0-9]{32}')))

    def watch_candidate(self,connection,anchor,entity,revision,observation_id):
        if not self._watch_key(anchor,entity,revision,observation_id):return None
        record=self.records.get(connection)
        if not record or record.observation_id!=observation_id or record.watch_id is not None or not record.submitted or not record.complete:
            return None
        binding=record.scope.binding
        if (binding.zone_id,binding.member_id,binding.revision)!=(anchor,entity,revision):return None
        return record

    def _watch_current(self,connection,record):
        return (self.records.get(connection) is record and self.clock()<record.review_until
                and record.authority is not None and record.authority() is True)

    def attach_watch(self,connection,subscription,record,principal):
        # The handler captured record before async authentication. Never bind a
        # stale result to a replacement on the same connection.
        if (record is None or type(subscription) is not int or subscription<=0 or subscription in connection.subscriptions
                or self.records.get(connection) is not record or record.watch_id is not None
                or not record.submitted or not record.complete or connection.user is not principal
                or not self._watch_current(connection,record)
                or not _same_scope(record.scope,self._scope(connection,record.scope.binding))
                or not self._watch_current(connection,record)):
            return False
        def closed():
            if self.records.get(connection) is record:self._drop(connection,watch_closing=True,notify=False)
        record.watch_id=subscription;record.watch_close=closed
        connection.subscriptions[subscription]=closed
        return True

    def review_watched(self,connection,binding,observation_id):
        record=self.records.get(connection)
        if (not record or record.observation_id!=observation_id or record.scope.binding!=binding
                or record.review_spent or record.watch_id is None or connection.subscriptions.get(record.watch_id) is not record.watch_close):
            return {'status':'unknown'}
        if not self._watch_current(connection,record):
            self._drop(connection);return {'status':'unknown'}
        record.review_spent=True
        result=self.review(connection,binding,observation_id)
        if not self._watch_current(connection,record):
            if self.records.get(connection) is record:self._drop(connection)
            return {'status':'unknown'}
        return result


    def preview_supported(self,connection,principal,session,anchor,claim):
        """Contract hint from a *fresh, already admitted* native scene row.

        This does not arm, capture, or evaluate eligible live targets. The
        preview still requires the ordinary executor and its independent fresh
        scope. The workspace caller has already reauthenticated the same
        normal human session; no additional State or auth read here.
        """
        from collections.abc import Mapping
        from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
        from homeassistant.components.homeassistant.scene import DATA_PLATFORM, HomeAssistantScene
        if SCENE_AFTERCHECK_READY is not True or not self.source._active() or self._authority(connection,principal) is None:
            return False
        try:
            attached=connection.user
            if (not isinstance(session,str) or not session or connection.refresh_token_id!=session or not attached or not principal
                    or attached.id!=principal.id or not all(
                        user.is_active is True and user.system_generated is False and user.is_admin is True
                        for user in (attached,principal))):
                return False
            row,binding,state,leaves=claim
            entity=row.entity_id
            if (row.domain!='scene' or row.platform!='homeassistant' or row.disabled or row.hidden_by
                    or binding.zone_id!=anchor or binding.member_id!=entity or binding.registry_id!=row.id
                    or not row.unique_id or state.entity_id!=entity or state.state=='unavailable'
                    or not isinstance(state.attributes,Mapping) or state.attributes.get('id')!=row.unique_id
                    or any(key in state.attributes and state.attributes[key] is not False for key in ('restored','assumed_state'))
                    or not isinstance(leaves,tuple) or not 1<=len(leaves)<=32
                    or not all(isinstance(leaf,str) and leaf.startswith('light.') for leaf in leaves)
                    or len(set(leaves))!=len(leaves)):
                return False
            if (not principal.permissions.check_entity(anchor,POLICY_READ)
                    or not all(principal.permissions.check_entity(member,policy)
                        for member in (entity,*leaves) for policy in (POLICY_READ,POLICY_CONTROL))):
                return False
            platform=self.hass.data.get(DATA_PLATFORM)
            loaded=platform.entities.get(entity) if platform else None
            return (type(loaded) is HomeAssistantScene and loaded.from_service is False
                    and loaded.hass is self.hass and loaded.entity_id==entity and loaded.available is True
                    and loaded.registry_entry is row and loaded.unique_id==row.unique_id
                    and isinstance(loaded.scene_config.states,Mapping)
                    and set(loaded.scene_config.states)==set(leaves))
        except (ValueError,TypeError,KeyError,AttributeError,RuntimeError):
            return False

    def _scope(self,connection,binding):
        try:return self._read_scope(connection,binding)
        except (ValueError,TypeError,KeyError,AttributeError,RuntimeError):return None

    def _read_scope(self,connection,binding):
        user=connection.user;session=connection.refresh_token_id
        token=self.hass.auth.async_get_refresh_token(session) if session else None
        if (not self.source._active() or not user or not user.is_active or user.system_generated or not user.is_admin
                or not token or token.user.id!=user.id or token.token_type!=TOKEN_TYPE_NORMAL
                or token.expire_at is None or token.expire_at<=time() or not session):return None
        found=self.scene_snapshot(user,session,binding.zone_id,binding.member_id,binding.revision)
        if not found:return None
        digest,obj=found
        leaves=[]
        for entity in sorted(obj.scene_config.states):
            entry=self.registry.async_get(entity);resolved=self.resolve(self.hass,binding.zone_id,entity)
            if not entry or not resolved:return None
            current,state=resolved
            if (not current or current.registry_id!=entry.id or current.member_id!=entity
                    or entry.platform in ('group','template','switch_as_x') or not single_leaf(self.hass,entry,state)
                    or not _reliable(state,entity)):return None
            leaves.append(_Leaf(current,'',state))
        changes=compare_loaded_light_scene(obj.scene_config.states,
            {leaf.binding.member_id:leaf.state for leaf in leaves},[leaf.binding.member_id for leaf in leaves])
        if not changes or len(leaves)!=len(changes) or not 1<=len(leaves)<=32:return None
        targets={row.entity:row.target for row in changes}
        if any(value not in ({'state':'off'},{'state':'on','color_mode':'onoff'}) for value in targets.values()):return None
        return _Scope(user.id,session,binding,digest,obj,tuple(_Leaf(leaf.binding,targets[leaf.binding.member_id]['state'],leaf.state) for leaf in leaves))

    def _drop(self,connection,*,closing=False,watch_closing=False,notify=True):
        record=self.records.pop(connection,None)
        if not record:return
        # Pop/latch before a single fixed notification. HA owns deletion on
        # physical close or explicit unsubscribe of the public watch slot.
        if record.watch_id is not None and not closing and not watch_closing:
            if connection.subscriptions.get(record.watch_id) is record.watch_close:
                connection.subscriptions.pop(record.watch_id,None)
                if notify:
                    try:connection.send_event(record.watch_id,{'invalidated':True})
                    except Exception:pass
        if record.timer:record.timer.cancel()
        if record.listen:record.listen()
        if not closing and connection.subscriptions.get(record.subscription) is record.disconnect:
            connection.subscriptions.pop(record.subscription,None)
        if not self.records:
            for unsubscribe in self.invalidators:unsubscribe()
            self.invalidators.clear()

    def discard_review(self,connection,observation_id):
        # A stale review cannot discard another, newer run on this socket.
        # Existing actor/scope invalidators continue to clear their records.
        record=self.records.get(connection)
        if record and isinstance(observation_id,str) and record.observation_id==observation_id:
            self._drop(connection)

    def arm(self,connection,binding,proof,principal=None):
        self._drop(connection)
        if len(self.records)>=_MAX_OPEN:return None
        authority=self._authority(connection,principal)
        scope=self._scope(connection,binding)
        if authority is None or scope is None or authority() is not True:return None
        key=('pilotsuite-scene-aftercheck',id(self))
        if key in connection.subscriptions:return None
        record=_Record(scope,proof,token_hex(16),key,arm_until=self.clock()+_ARM_SECONDS,authority=authority)
        def disconnected():
            if self.records.get(connection) is record:self._drop(connection,closing=True)
        record.disconnect=disconnected
        connection.subscriptions[key]=disconnected
        self.records[connection]=record
        try:
            self._watch_scope()
            record.timer=self.hass.loop.call_later(_ARM_SECONDS,lambda:self._expire(connection,record))
        except Exception:
            self._drop(connection);return None
        return record.observation_id

    def _expire(self,connection,record):
        if self.records.get(connection) is record:self._drop(connection)

    def begin(self,connection,binding,proof,context):
        record=self.records.get(connection)
        if not record:return None
        if self.clock()>=record.arm_until or record.authority() is not True:self._drop(connection);return None
        fresh=self._scope(connection,binding)
        now=self.clock()
        if (now>=record.arm_until or record.proof!=proof or not _same_scope(record.scope,fresh) or record.context is not None
                or context.user_id!=fresh.actor or context.parent_id is not None):
            self._drop(connection);return None
        record.scope=fresh;record.context=context.id;record.open_until=now+_CAPTURE_SECONDS
        # Retention is bounded from the capture deadline, not eventual timer
        # delivery. A stalled event loop can never extend either authority.
        record.review_until=record.open_until+_KEEP_SECONDS
        record.timer.cancel()
        eligible={leaf.binding.member_id:leaf for leaf in fresh.leaves if leaf.state.state!=leaf.target}
        @callback
        def observe(event):
            entity=event.data.get('entity_id');leaf=eligible.get(entity)
            if not leaf or entity in record.reached or self.records.get(connection) is not record:return
            if self.clock()>=record.open_until:return
            if record.authority() is not True:self._drop(connection);return
            old,new=event.data.get('old_state'),event.data.get('new_state')
            if not (old is leaf.state and _reliable(new,entity) and new.state==leaf.target
                    and new.context.id==record.context==event.context.id and new.last_changed>old.last_changed):return
            # Snapshot exact current owner, revision, original leaves and ACL
            # again only for a candidate, not an unrelated or wrong-context event.
            if not _same_scope(fresh,self._scope(connection,binding)):
                self._drop(connection);return
            record.reached[entity]=new.last_changed
        if eligible:record.listen=self.hass.bus.async_listen(EVENT_STATE_CHANGED,observe)
        record.timer=self.hass.loop.call_later(_CAPTURE_SECONDS,lambda:self._finish(connection,record))
        return record

    def submitted(self,connection,record,ok):
        if self.records.get(connection) is not record:return
        if not ok:self._drop(connection);return
        record.submitted=True

    def _finish(self,connection,record):
        if self.records.get(connection) is not record:return
        if record.listen:record.listen();record.listen=None
        if (not record.submitted or record.authority() is not True or self.clock()>=record.review_until
                or not _same_scope(record.scope,self._scope(connection,record.scope.binding))):
            self._drop(connection);return
        now=self.clock()
        if now>=record.review_until:self._drop(connection);return
        record.complete=True
        # Keep only minimal exact leaf identity, target and reached timestamp;
        # release initial HA State references once the finite observer closes.
        scope=record.scope
        record.scope=_Scope(scope.actor,scope.session,scope.binding,scope.digest,scope.loaded,
                            tuple(_Leaf(leaf.binding,leaf.target,None) for leaf in scope.leaves))
        record.timer=self.hass.loop.call_later(record.review_until-now,lambda:self._expire(connection,record))

    def review(self,connection,binding,observation_id):
        record=self.records.get(connection)
        # Exact observation handle is separate from the action proof/context;
        # it never grants authority or clears a newer observation on mismatch.
        if (not record or not isinstance(observation_id,str)
                or observation_id!=record.observation_id):return {'status':'unknown'}
        deadline=record.review_until if record.context is not None else record.arm_until
        if self.clock()>=deadline or record.authority() is not True:self._drop(connection);return {'status':'unknown'}
        if record.scope.binding!=binding or not record.submitted:return {'status':'unknown'}
        fresh=self._scope(connection,binding)
        if self.clock()>=deadline or not _same_scope(record.scope,fresh):self._drop(connection);return {'status':'unknown'}
        if not record.complete:return {'status':'collecting','aftercheck_id':record.observation_id}
        rows=[]
        for leaf in fresh.leaves:
            entity=leaf.binding.member_id;reached=record.reached.get(entity);state=leaf.state
            status='unknown'
            if reached is not None and state.last_changed>=reached:
                if state.state==leaf.target:status='reached_currently_target'
                elif state.last_changed>reached and state.context.id!=record.context:status='reached_then_changed'
            rows.append({'entity':entity,'status':status})
        return {'status':'observed' if all(row['status']!='unknown' for row in rows) else 'unknown',
                'coverage':'original_onoff_leaves_only','rows':rows,'aftercheck_id':record.observation_id}

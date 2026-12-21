"""Authenticated manual invocation callbacks for Companion native scenes.

Requires explicit enrollment. No fallback to a system principal, no
automation support, and no inferred device-effect acknowledgement.
"""
from collections.abc import Mapping

from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.core import Context,State
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.state import async_reproduce_state

from .managed_scene_platform import Binding,SceneIntent
from .zone_scene_snapshot import capture_scene


def _blocked():
    return HomeAssistantError("PilotSuite scene activation not authorized or no longer compatible")


class ManualSceneInvocation:
    def __init__(self,hass,*,registry,workspace_listing,current,enabled):
        self.hass=hass
        self.registry=registry
        self.workspace_listing=workspace_listing
        self.current=current
        self.enabled=enabled

    def _active(self):
        return callable(self.enabled) and self.enabled() is True

    def _permissions(self,user,entity):
        return all(user.permissions.check_entity(entity,key) for key in (POLICY_READ,POLICY_CONTROL))

    async def resolve_bindings(self,user,zone,registry_ids):
        """Callback consumed by CompanionManagedScene; pure HA reads."""
        return self._resolve(user,zone,registry_ids)[0]

    def _resolve(self,user,zone,registry_ids):
        if (not self._active() or not user or not user.is_active or user.system_generated or
            not isinstance(zone,str) or not zone.startswith("binary_sensor.") or
            not user.permissions.check_entity(zone,POLICY_READ) or not isinstance(registry_ids,(list,tuple)) or
            not 1<=len(registry_ids)<=128 or len(registry_ids)!=len(set(registry_ids))):
            return {},{}
        workspace=self.workspace_listing(self.hass,self.registry,user,zone)
        rows=workspace.get("members",()) if isinstance(workspace,Mapping) else ()
        if not isinstance(rows,(list,tuple)) or len(rows)>512:
            return {},{}
        members={row["entity"] for row in rows if isinstance(row,Mapping) and isinstance(row.get("entity"),str)}
        bindings,live={},{}
        for key in registry_ids:
            if not isinstance(key,str) or not key or len(key)>160:
                return {},{}
            entry=self.registry.async_get(key)
            if (not entry or entry.id!=key or entry.domain!="light" or entry.disabled or entry.hidden_by or
                entry.platform in ("group","template","switch_as_x") or entry.entity_id not in members or
                not self._permissions(user,entry.entity_id)):
                return {},{}
            found=self.current(self.hass,zone,entry.entity_id)
            if not found or not found[0]:
                return {},{}
            source,state=found
            if (source.registry_id!=key or source.zone_id!=zone or source.member_id!=entry.entity_id or
                not isinstance(source.revision,str) or not source.revision or state.entity_id!=entry.entity_id or
                state.state not in ("on","off") or state.attributes.get("assumed_state") or
                state.attributes.get("restored") or "entity_id" in state.attributes):
                return {},{}
            bindings[key]=Binding(key,entry.entity_id,zone,source.revision)
            live[entry.entity_id]=state
        return bindings,live

    async def dispatch_verified(self,context,intent):
        """Recheck actor, full registry scope and reproducible states before HA call."""
        if (not self._active() or not isinstance(context,Context) or not context.user_id or context.parent_id is not None or
            not isinstance(intent,SceneIntent) or not 1<=len(intent.bindings)<=128):
            raise _blocked()
        actor=await self.hass.auth.async_get_user(context.user_id)
        if not actor or actor.id!=context.user_id:
            raise _blocked()
        target_states=self.prepare_verified_targets(actor,intent)
        # The pinned stock helper forwards this Context into native light
        # service calls. No retry, guessed target, report-success, apply/reload,
        # or synthetic changes. HA can partially execute multi-light requests.
        await async_reproduce_state(self.hass,target_states,context=context)

    def prepare_verified_targets(self,actor,intent):
        if not isinstance(intent,SceneIntent) or not 1<=len(intent.bindings)<=128:
            raise _blocked()
        current,live=self._resolve(actor,intent.zone,tuple(b.registry_id for b in intent.bindings))
        if (len(current)!=len(intent.bindings) or any(current.get(b.registry_id)!=b for b in intent.bindings)
            or set(live)!=set(intent.targets)):
            raise _blocked()
        states={}
        for entity,row in intent.targets.items():
            if not isinstance(row,dict) or not 1<=len(row)<=4:
                raise _blocked()
            states[entity]={"entity_id":entity,"state":row.get("state"),
                             "attributes":{key:value for key,value in row.items() if key!="state"}}
        accepted=capture_scene(states,set(live),{"light"})
        if accepted.skipped or accepted.entities!=intent.targets:
            raise _blocked()
        target_states=[]
        for entity,target in accepted.entities.items():
            state=live[entity]
            mode=target.get("color_mode")
            available=state.attributes.get("supported_color_modes")
            if target["state"]=="on":
                if (not isinstance(available,(list,tuple,set,frozenset)) or mode not in available or
                    state.attributes.get("effect") not in (None,"off")):
                    raise _blocked()
                kelvin=target.get("color_temp_kelvin")
                if kelvin is not None:
                    low,high=state.attributes.get("min_color_temp_kelvin"),state.attributes.get("max_color_temp_kelvin")
                    if type(low) is not int or type(high) is not int or not low<=kelvin<=high:
                        raise _blocked()
            verb="turn_on" if target["state"]=="on" else "turn_off"
            if not self.hass.services.has_service("light",verb):
                raise _blocked()
            target_states.append(State(entity,target["state"],
                {key:value for key,value in target.items() if key!="state"}))
        if not self._active():
            raise _blocked()
        return target_states

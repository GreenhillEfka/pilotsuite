"""Non-registered native Companion scene platform candidate for HA 2026.12.2.

The future config-entry scene module must forward the standard Platform.SCENE
setup/unload only after explicit admin enrollment. This file intentionally
does not register anything, save config, or implement a HA device dispatcher.
"""
from collections.abc import Mapping
from copy import deepcopy
from dataclasses import dataclass
import re

from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
from homeassistant.components.scene import Scene
from homeassistant.exceptions import HomeAssistantError

from .managed_scene_store import ManagedScene
from .zone_scene_snapshot import capture_scene

_UID=re.compile(r"pilotsuite_[a-f0-9]{32}")
_LIGHT=re.compile(r"light\.[a-z0-9_]{1,128}")
_KEY=re.compile(r"[a-zA-Z0-9._:-]{1,160}")


@dataclass(frozen=True)
class Binding:
    """Fresh trusted output of a scoped native registry/grant resolver."""
    registry_id: str
    entity_id: str
    zone: str
    revision: str


@dataclass(frozen=True)
class SceneIntent:
    """Dispatcher must recheck all bindings, permissions and exact actions."""
    uid: str
    zone: str
    bindings: tuple[Binding,...]
    targets: dict
    revision: int = 1


def _error():
    return HomeAssistantError("PilotSuite scene activation not authorized")


def _record_sane(record):
    return (
        isinstance(record,ManagedScene) and isinstance(record.uid,str) and _UID.fullmatch(record.uid)
        and isinstance(record.zone,str) and _KEY.fullmatch(record.zone)
        and isinstance(record.name,str) and 1<=len(record.name)<=120
        and not any(ord(char)<32 or ord(char)==127 for char in record.name)
        and isinstance(record.targets,dict) and 1<=len(record.targets)<=128
        and all(isinstance(key,str) and _KEY.fullmatch(key) and isinstance(row,dict)
                and isinstance(row.get("state"),dict) for key,row in record.targets.items())
    )


def list_managed_scenes(records, *, allowed_zones, registry_entities):
    """Read-only scoped list; registry_entities is prefiltered by HA read ACL."""
    result=[]
    for record in records:
        if not _record_sane(record) or record.zone not in allowed_zones:
            continue
        entity=registry_entities.get(record.native_unique_id)
        if isinstance(entity,str) and re.fullmatch(r"scene\.[a-z0-9_]{1,248}",entity):
            result.append({"uid":record.native_unique_id,"zone":record.zone,
                           "entity":entity,"name":record.name})
    return tuple(result)


class CompanionManagedScene(Scene):
    """Real HA scene, loaded only by an explicitly enrolled config entry."""

    _attr_has_entity_name=False

    def __init__(self, record: ManagedScene, *, resolve_bindings, dispatch_verified):
        if not _record_sane(record):
            raise ValueError("invalid_managed_scene_record")
        self._record=deepcopy(record)
        self._attr_unique_id=record.native_unique_id
        self._attr_name=record.name
        self._resolve_bindings=resolve_bindings
        self._dispatch_verified=dispatch_verified

    async def async_activate(self, **kwargs):
        # Native Scene._async_activate records its timestamp before delegating
        # here. That timestamp is not an authorization or device-effect receipt.
        context=getattr(self,"_context",None)
        actor=getattr(context,"user_id",None)
        if not isinstance(actor,str) or not actor or getattr(context,"parent_id",None) is not None or kwargs:
            # First version deliberately denies unproved internal/automation
            # contexts and unsupported arguments rather than inventing identity.
            raise _error()
        user=await self.hass.auth.async_get_user(actor)
        if (user is None or user.id!=actor or not user.is_active or user.system_generated):
            raise _error()
        record=self._record
        bindings=await self._resolve_bindings(user,record.zone,tuple(record.targets))
        if not isinstance(bindings,Mapping) or set(bindings)!=set(record.targets):
            raise _error()
        exact={}
        desired={}
        for registry_id,row in record.targets.items():
            binding=bindings[registry_id]
            if (not isinstance(binding,Binding) or binding.registry_id!=registry_id or
                binding.zone!=record.zone or not isinstance(binding.revision,str) or
                not _KEY.fullmatch(binding.revision) or not isinstance(binding.entity_id,str) or
                not _LIGHT.fullmatch(binding.entity_id) or binding.entity_id in exact or
                not all(user.permissions.check_entity(binding.entity_id,p)
                        for p in (POLICY_READ,POLICY_CONTROL))):
                raise _error()
            exact[binding.entity_id]=binding
            desired[binding.entity_id]=row["state"]
        states={entity:{"entity_id":entity,"state":row.get("state"),
                 "attributes":{key:value for key,value in row.items() if key!="state"}}
                for entity,row in desired.items()}
        capture=capture_scene(states,set(exact),{"light"})
        if capture.skipped or capture.entities!=desired:
            raise _error()
        # The injected guarded dispatcher must recheck resolved bindings and
        # permissions immediately before acting with this exact Context. There
        # is deliberately no built-in service-call fallback or automatic retry.
        await self._dispatch_verified(context,SceneIntent(
            record.uid,record.zone,tuple(exact.values()),deepcopy(capture.entities),record.revision))

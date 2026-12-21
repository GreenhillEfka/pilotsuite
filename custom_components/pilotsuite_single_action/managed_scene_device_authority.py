"""Shared concrete authority for dedicated scene enrollment and invocation."""
from dataclasses import dataclass

from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.components.automation.const import DATA_COMPONENT
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.scene.const import DATA_COMPONENT as SCENE_COMPONENT
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr

from . import managed_scene_entry
from .automation_yaml import native_edit_view,one_existing,revision
from .managed_scene_automation import DedicatedRevision
from .managed_scene_device_config import (
    DEVICE_IDENTIFIER,DOMAIN,KIND,exact_companion_device,exact_device_scene_step,
)
from .managed_scene_device_dispatch import VerifiedGrant
from .managed_scene_platform import Binding,CompanionManagedScene,SceneIntent
from .managed_scene_ws import entry_enabled


def native_automation_identity(hass,actor,anchor,entity):
    from .automation_yaml import RULE_ID
    reg=er.async_get(hass)
    a,entry=reg.async_get(anchor),reg.async_get(entity)
    presence,state=hass.states.get(anchor),hass.states.get(entity)
    area=ar.async_get(hass).async_get_area(a.area_id) if a and a.area_id else None
    if (not actor or not a or not entry or not area or not presence or not state
            or a.domain!='binary_sensor' or 'habitus_zone' not in a.labels or a.disabled or a.hidden_by
            or presence.attributes.get('device_class') not in ('presence','occupancy')
            or entry.domain!='automation' or entry.platform!='automation' or entry.disabled or entry.hidden_by
            or not isinstance(entry.unique_id,str) or not RULE_ID.fullmatch(entry.unique_id)
            or state.attributes.get('id')!=entry.unique_id or state.attributes.get('restored')
            or not actor.permissions.check_entity(anchor,POLICY_READ)
            or not all(actor.permissions.check_entity(entity,p) for p in (POLICY_READ,POLICY_CONTROL))):
        return None
    labels=lr.async_get(hass)
    tags={tag for tag in a.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)}
    foreign=set().union(*(row.labels for row in reg.entities.values()
        if row.entity_id!=anchor and 'habitus_zone' in row.labels))-{'habitus_zone'}
    if len(tags)!=1 or tags & foreign or not tags<=entry.labels or foreign & entry.labels:return None
    return (actor.id,a.id,area.id,entry.id,entry.unique_id)


@dataclass(frozen=True)
class CurrentSceneAction:
    draft: DedicatedRevision
    intent: SceneIntent
    config: dict


class DedicatedSceneAuthority:
    def __init__(self,hass,*,source,scene_adapter,view_for=native_edit_view):
        self.hass=hass
        self.source=source
        self.scene_adapter=scene_adapter
        self.view_for=view_for

    def _active_owner(self,user):
        return bool(user and user.is_active and user.is_admin and not user.system_generated
                    and self.source._active() and entry_enabled(self.hass))

    async def current(self,owner_id,anchor,entity,scene_uid,step):
        hass=self.hass
        view=self.view_for(hass)
        user=await hass.auth.async_get_user(owner_id)
        if not view or not self._active_owner(user):return None
        async with view.mutation_lock:
            identity=native_automation_identity(hass,user,anchor,entity)
            if not identity:return None
            try:
                rule=one_existing(await view.read_config(hass),identity[-1])
                runtime=hass.data.get(managed_scene_entry.RUNTIME_KEY)
                if not rule or not runtime:return None
                records=await hass.async_add_executor_job(runtime._load)
                matching=[record for record in records if record.uid==scene_uid and record.zone==anchor]
                user=await hass.auth.async_get_user(owner_id)
                if (not self._active_owner(user) or native_automation_identity(hass,user,anchor,entity)!=identity
                    or hass.data.get(managed_scene_entry.RUNTIME_KEY) is not runtime or len(matching)!=1):
                    return None
                record=matching[0]
                if len(record.targets)!=1:return None  # Current bounded dispatcher; report no enrollment otherwise.
                reg=er.async_get(hass)
                scene_id=reg.async_get_entity_id("scene",DOMAIN,record.uid)
                scene=reg.async_get(scene_id) if scene_id else None
                state=hass.states.get(scene_id) if scene_id else None
                component=hass.data.get(SCENE_COMPONENT)
                live_scene=component.get_entity(scene_id) if scene_id and component else None
                if (type(live_scene) is not CompanionManagedScene or live_scene.hass is not hass
                    or live_scene._record!=record or not scene or scene.config_entry_id!=runtime.entry_id or scene.disabled or scene.hidden_by
                    or not state or state.state=="unavailable" or state.attributes.get("restored")
                    or not all(user.permissions.check_entity(scene_id,p) for p in (POLICY_READ,POLICY_CONTROL))):
                    return None
                component=hass.data.get(DATA_COMPONENT)
                active=component.get_entity(entity) if component else None
                rule_revision=revision(rule)
                if (type(active) is not AutomationEntity or active.unique_id!=identity[-1]
                    or revision(active.raw_config)!=rule_revision):
                    return None
                device=dr.async_get(hass).async_get_device_by_identifier(DEVICE_IDENTIFIER,runtime.entry_id)
                if not exact_companion_device(device,runtime.entry_id):return None
                config=exact_device_scene_step(rule,step,scene_uid,device.id)
                scope=self.scene_adapter.current_scope(user,anchor)
                if config is None or not scope:return None
                _,bindings,_=scope
                bound=tuple(Binding(scope_binding.registry_id,target,anchor,scope_binding.revision)
                            for target,scope_binding in bindings.items() if scope_binding.registry_id in record.targets)
                if len(bound)!=len(record.targets):return None
                selected=sorted((binding.registry_id,binding.revision) for binding in bound)
                basis=(identity,rule_revision,scene.id,scene_id,runtime.entry_id,step,selected,record.targets)
                desired={bind.entity_id:dict(record.targets[bind.registry_id]["state"]) for bind in bound}
                return CurrentSceneAction(DedicatedRevision(rule_revision,revision((KIND,basis,config))),
                                          SceneIntent(scene_uid,anchor,bound,desired),config)
            except (KeyError,TypeError,ValueError,OSError):
                return None

    async def resolve_current(self,row,origin,config):
        fresh=await self.current(row["owner"],row["zone"],row["rule"],row["scene_uid"],row["step"])
        if (not fresh or fresh.config!=config or fresh.draft.rule_revision!=origin.config_revision
            or fresh.draft.rule_revision!=row["original_rule_revision"]
            or fresh.draft.fingerprint!=row["original_fingerprint"]):
            return None
        return VerifiedGrant(row["owner"],fresh.draft.fingerprint,fresh.intent)

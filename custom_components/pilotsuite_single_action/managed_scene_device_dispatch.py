"""Private one-shot connector for a positively enrolled native device action.

Production must install a resolver owning the native grant and scene storage.
Absence of that resolver never falls back to HA's broad scene service.
"""
from contextlib import nullcontext
from dataclasses import dataclass
import re
from weakref import WeakKeyDictionary

from homeassistant.exceptions import HomeAssistantError

from .managed_scene_invocation import ManualSceneInvocation
from .managed_scene_action_origin import capture_action_origin
from .managed_scene_device_config import KIND,device_action_config
from .managed_scene_platform import SceneIntent

RUNTIME_KEY="pilotsuite_single_action.managed_scene_device_dispatch"
_KEYS={"owner","zone","rule","scene_uid","step","original_fingerprint","original_rule_revision","action_kind"}


def refused():
    return HomeAssistantError("PilotSuite has no current exact authorization for this scene action")


@dataclass(frozen=True)
class VerifiedGrant:
    owner: str
    fingerprint: str
    intent: SceneIntent


class DedicatedSceneDispatcher:
    """No client input can supply a person, a grant, or a target light.

    All reads run through the authority owner (including its enrollment/revoke
    lock). Before claiming the run, re-attest the exact executing native step
    and check the owner and selected leaf scope through the manual validator.
    """
    def __init__(self,hass,*,grant_lock,read_persisted,resolve_current,validator,activation_permit=None):
        if type(validator) is not ManualSceneInvocation or validator.hass is not hass:
            raise ValueError("the exact local scene scope validator is required")
        self.hass=hass
        self.lock=grant_lock
        self.read_persisted=read_persisted
        self.resolve_current=resolve_current
        self.validator=validator
        self.activation_permit=activation_permit
        self.claimed=WeakKeyDictionary()

    def _candidates(self,rows,config,context):
        if type(rows) is not list or len(rows)>256 or any(type(row) is not dict for row in rows):
            raise refused()
        candidates=[]
        for row in rows:
            if row.get("action_kind")!=KIND or row.get("scene_uid")!=config["scene_uid"]:
                continue
            if (set(row)!=_KEYS or type(row["step"]) is not int
                or not isinstance(row["owner"],str) or not row["owner"]
                or not isinstance(row["original_fingerprint"],str)
                or not re.fullmatch(r"[a-f0-9]{64}",row["original_fingerprint"])):
                raise refused()
            origin=capture_action_origin(self.hass,row["rule"],config,context)
            if origin and origin.step==row["step"] and origin.config_revision==row["original_rule_revision"]:
                candidates.append((row,origin))
        if len(candidates)!=1:
            raise refused()
        return candidates[0]

    async def execute(self,config,context):
        # For provenance, do NOT replace the exact runtime action object with
        # the sanitized copy returned by the schema validator.
        accepted=device_action_config(config)
        if not accepted:
            raise refused()
        async with self.lock:
            if self.hass.data.get(RUNTIME_KEY) is not self:
                raise refused()
            row,origin=self._candidates(await self.read_persisted(),config,context)
            if origin.step in self.claimed.get(origin.trace,()):
                raise refused()
            fresh=await self.resolve_current(dict(row),origin,accepted)
            if (type(fresh) is not VerifiedGrant or fresh.owner!=row["owner"]
                or fresh.fingerprint!=row["original_fingerprint"] or type(fresh.intent) is not SceneIntent
                or fresh.intent.uid!=accepted["scene_uid"] or fresh.intent.zone!=row["zone"]):
                raise refused()
            owner=await self.hass.auth.async_get_user(fresh.owner)
            if not owner or owner.id!=fresh.owner or not owner.is_active or not owner.is_admin or owner.system_generated:
                raise refused()
            if (self.hass.data.get(RUNTIME_KEY) is not self or
                capture_action_origin(self.hass,row["rule"],config,context)!=origin):
                raise refused()
            targets=self.validator.prepare_verified_targets(owner,fresh.intent)
            if len(targets)!=1 or targets[0].domain!="light":
                raise refused()
            from homeassistant.components.light.reproduce_state import async_reproduce_states
            # Do not retry after passing this point, even when a native service
            # fails or the result is uncertain. Trace eviction also invalidates
            # origin, so the weak key never re-opens a currently attestable run.
            permit=self.activation_permit(fresh.intent) if self.activation_permit else nullcontext()
            async with permit:
                self.claimed.setdefault(origin.trace,set()).add(origin.step)
                await async_reproduce_states(self.hass,targets,context=context)

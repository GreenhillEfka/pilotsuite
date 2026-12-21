"""Dormant exact native-light confirmation; not a registered HTTP endpoint.

Matches Native Executor's local fence → policy lock → verified Core submission.
No generic service routing, HTTP registration, or dispatcher fallback.
"""
from dataclasses import dataclass

from homeassistant.core import Context

from .decision_revalidation import revalidate_decision
from .http_light_admission import current_http_principal
from .http_light_preview import NativeHttpLightPreview


@dataclass(frozen=True)
class _GrantSnapshot:
    key: tuple
    epoch: int


class NativeHttpLightConfirm(NativeHttpLightPreview):
    async def confirm(self,request,*,zone,entity,receipt,confirmed):
        initial=await current_http_principal(self.hass,request)
        if not initial:
            return {"status":"refused"}
        # Spend only after exact HTTP actor/credential identity. No stale or
        # uncertain request can submit again using this proof.
        pending=self.previews.claim(initial,receipt,zone=zone,entity=entity,confirmed=confirmed)
        if not pending or not self._active():
            return {"status":"refused"}
        intent=pending.intent
        if type(intent.grant_epoch) is not int or intent.grant_epoch<0:
            return {"status":"refused"}
        submitted_context=None

        async def principal_again():
            if await current_http_principal(self.hass,request)!=initial or not self._active():
                return None
            user=await self.hass.auth.async_get_user(initial.owner)
            return user if user and user.id==initial.owner and self._active() else None

        def exact(found):
            if not found:
                return False
            binding,state=found
            return (binding.registry_id==intent.registry and binding.revision==intent.binding_revision and
                    state.state==intent.observed and state.last_updated.isoformat()==intent.reported and
                    self.capable(self.hass,state,intent.action))

        try:
            user=await principal_again()
            found=self._target(user,zone,entity)
            if not exact(found):
                return {"status":"refused"}
            binding,state=found
            key=(initial.owner,zone,binding.registry_id,intent.action,binding.revision)
            async with self.peer.fence(binding) as validate:
                async with self.source._guard:
                    verified=await revalidate_decision(self.source,key=key,binding=binding,action=intent.action,
                        read_principal=principal_again,allow_parameter_source=lambda *_:False,
                        policy_read=self.policy_read,policy_control=self.policy_control,
                        stamp=_GrantSnapshot(key,intent.grant_epoch))
                    if not verified:
                        return {"status":"refused"}
                    _epoch,entry=verified
                    latest=await principal_again()
                    fresh=self._target(latest,zone,entity)
                    if (not exact(fresh) or fresh[0]!=binding or fresh[1] is not state or
                        entry.id!=binding.registry_id or entry.entity_id!=entity or entry.domain!="light" or
                        not self._active() or not self.previews.fresh(pending) or validate() is not True):
                        return {"status":"refused"}
                    # Mirrors native blocking=False submission. All actor and
                    # state checks, the grant/fence, and dispatch admission use
                    # one lock/fence; no further yield before entering Core.
                    ctx=Context(user_id=initial.owner)
                    submitted_context=ctx.id
                    await self.hass.services.async_call("light",intent.action,{"entity_id":entity},
                                                        blocking=False,context=ctx)
                    return {"status":"submitted","context":ctx.id}
        except Exception:
            if submitted_context is not None:
                return {"status":"unconfirmed","context":submitted_context}
            return {"status":"refused"}

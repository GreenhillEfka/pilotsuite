"""Dormant native ordinary-light HTTP read/preview adapter. No router or execute.

Dependency injection is exclusively for the in-process native registration
site / isolated fixture. It does not expose a generic transport or service.
"""
from collections.abc import Mapping
from datetime import datetime
import re

from . import Binding
from .decision_revalidation import revalidate_decision
from .http_light_admission import HttpLightPreviews,LightIntent,current_http_principal

_ZONE=re.compile(r"binary_sensor\.[a-z0-9_]{1,128}")
_LIGHT=re.compile(r"light\.[a-z0-9_]{1,128}")


class NativeHttpLightPreview:
    def __init__(self,hass,source,peer,*,registry,workspace_listing,current,capable,
                 policy_read,policy_control,previews=None):
        self.hass=hass
        self.source=source
        self.peer=peer
        self.registry=registry
        self.workspace_listing=workspace_listing
        self.current=current
        self.capable=capable
        self.policy_read=policy_read
        self.policy_control=policy_control
        self.previews=previews if previews is not None else HttpLightPreviews()

    def _active(self):
        return self.source._hass is self.hass and self.source.peer is self.peer and self.source._active()

    def _target(self,user,zone,entity):
        if (not self._active() or not user or not user.is_active or user.system_generated or
            not user.permissions.check_entity(zone,self.policy_read) or
            not all(user.permissions.check_entity(entity,p) for p in (self.policy_read,self.policy_control))):
            return None
        row=self.registry.async_get(entity)
        if (not row or row.entity_id!=entity or row.domain!="light" or row.disabled or row.hidden_by or
            row.platform in ("group","template","switch_as_x") or row.entity_category is not None):
            return None
        listing=self.workspace_listing(self.hass,self.registry,user,zone)
        rows=listing.get("members",()) if isinstance(listing,Mapping) else ()
        if (not isinstance(rows,(list,tuple)) or len(rows)>512 or
            sum(isinstance(member,Mapping) and member.get("entity")==entity for member in rows)!=1):
            return None
        found=self.current(self.hass,zone,entity)
        if not found or type(found[0]) is not Binding or not found[0].valid():
            return None
        binding,state=found
        if (binding.zone_id!=zone or binding.registry_id!=row.id or binding.member_id!=entity or
            state.entity_id!=entity or state.state not in ("on","off") or
            state.attributes.get("restored") or state.attributes.get("assumed_state") or
            "entity_id" in state.attributes or not isinstance(state.last_updated,datetime) or
            state.last_updated.utcoffset() is None):
            return None
        return binding,state

    async def _read(self,request,zone,entity,*,expected=None):
        if (not isinstance(zone,str) or not _ZONE.fullmatch(zone) or
            not isinstance(entity,str) or not _LIGHT.fullmatch(entity) or not self._active()):
            return {"status":"unavailable"}
        initial=await current_http_principal(self.hass,request)
        if not initial:
            return {"status":"unavailable"}
        async def principal_again():
            if await current_http_principal(self.hass,request)!=initial or not self._active():
                return None
            user=await self.hass.auth.async_get_user(initial.owner)
            return user if user and user.id==initial.owner and self._active() else None
        try:
            async with self.source._guard:
                user=await principal_again()
                found=self._target(user,zone,entity)
                if not found:
                    return {"status":"unavailable"}
                binding,state=found
                action="turn_on" if state.state=="off" else "turn_off"
                stamp=state.last_updated.isoformat()
                if expected is not None and expected!=(action,binding.revision,stamp):
                    return {"status":"refresh_required"}
                if not self.capable(self.hass,state,action):
                    return {"status":"unavailable"}
                key=(initial.owner,zone,binding.registry_id,action,binding.revision)
                verified=await revalidate_decision(self.source,key=key,binding=binding,action=action,
                    read_principal=principal_again,allow_parameter_source=lambda *_:False,
                    policy_read=self.policy_read,policy_control=self.policy_control)
                if not verified:
                    return {"status":"unavailable"}
                latest=await principal_again()
                fresh=self._target(latest,zone,entity)
                if (not fresh or fresh[0]!=binding or fresh[1] is not state or not self._active()
                    or not self.peer.valid(binding) or not self.capable(self.hass,state,action)):
                    return {"status":"refresh_required"}
                report={"status":"read","zone":zone,"entity":entity,"value":state.state,
                        "action":action,"revision":binding.revision,"reported":stamp}
                if expected is not None:
                    epoch,_=verified
                    receipt=self.previews.issue(initial,LightIntent(zone,entity,binding.registry_id,
                                                                    binding.revision,action,state.state,stamp,epoch))
                    if not receipt:
                        return {"status":"unavailable"}
                    report.update(status="preview",receipt=receipt)
                return report
        except Exception:
            return {"status":"unavailable"}

    async def inspect(self,request,*,zone,entity):
        return await self._read(request,zone,entity)

    async def preview(self,request,*,zone,entity,action,revision,reported):
        if (action not in ("turn_on","turn_off") or not isinstance(revision,str) or
            not isinstance(reported,str) or len(revision)>160 or len(reported)>64):
            return {"status":"unavailable"}
        return await self._read(request,zone,entity,expected=(action,revision,reported))

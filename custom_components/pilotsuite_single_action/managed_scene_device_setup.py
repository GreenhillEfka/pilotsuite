"""Explicit admin-only setup of metadata for the dedicated scene action.

No implicit provisioning, entity operations, scene activation, or grants.
"""
from secrets import token_urlsafe
from time import monotonic

from homeassistant.helpers import device_registry as dr

from . import managed_scene_entry
from .managed_scene_device_config import DEVICE_IDENTIFIER,exact_companion_device
from .managed_scene_ws import entry_enabled


class ManagedSceneDeviceSetup:
    def __init__(self,hass,authority,gate,*,clock=monotonic):
        self.hass=hass
        self.authority=authority
        self.gate=gate
        self.clock=clock
        self.pending={}

    @staticmethod
    def _inventory(registry,entry_id):
        rows=registry.async_get_devices(identifiers={DEVICE_IDENTIFIER})
        if not rows:return {"status":"not_provisioned"}
        if len(rows)==1 and exact_companion_device(rows[0],entry_id) and rows[0].entry_type is dr.DeviceEntryType.SERVICE:
            return {"status":"provisioned","device_id":rows[0].id}
        return {"status":"conflict"}

    async def command(self,connection,msg):
        async with self.gate:
            actor=await self.authority(connection)
            session=getattr(connection,"refresh_token_id",None)
            if (not actor or not actor.is_admin or not actor.is_active or actor.system_generated
                or not isinstance(session,str) or not session or not entry_enabled(self.hass)):
                return {"status":"unavailable"}
            runtime=self.hass.data[managed_scene_entry.RUNTIME_KEY]
            registry=dr.async_get(self.hass)
            now=self.clock()
            for proof,row in tuple(self.pending.items()):
                if row[-1]<=now:self.pending.pop(proof)
            op=msg.get("operation")
            if op=="confirm":
                token=msg.get("proof")
                plan=self.pending.get(token) if isinstance(token,str) else None
                if (not plan or plan[0] is not connection or plan[1:3]!=(actor.id,session)
                    or plan[3] is not runtime):
                    return {"status":"unavailable"}
                self.pending.pop(token)
                if msg.get("confirmed") is not True:
                    return {"status":"unavailable"}
            state=self._inventory(registry,runtime.entry_id)
            if op=="status":return state
            if op not in ("preview","confirm"):return {"status":"unavailable"}
            if state["status"]!="not_provisioned":return state
            if op=="preview":
                if len(self.pending)>=64:self.pending.pop(next(iter(self.pending)))
                proof=token_urlsafe(24)
                self.pending[proof]=(connection,actor.id,session,runtime,now+30)
                return {"status":"preview","proof":proof,"seconds":30,"metadata_only":True}
            # No await between the final state/authority check and the synchronous
            # identity-scoped registry mutation; never update or claim a conflict.
            try:
                added=registry.async_get_or_create(config_entry_id=runtime.entry_id,
                    identifiers={DEVICE_IDENTIFIER},entry_type=dr.DeviceEntryType.SERVICE,name="PilotSuite Szenenaktionen",
                    manufacturer="PilotSuite",model="Verwaltete Szenen")
            except (ValueError,OSError):
                return {"status":"unconfirmed"}
            state=self._inventory(registry,runtime.entry_id)
            if state.get("device_id")!=added.id:
                return {"status":"unconfirmed"}
            return state

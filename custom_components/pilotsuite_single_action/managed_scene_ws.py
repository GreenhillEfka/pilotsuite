"""Narrow authenticated routes for an explicitly loaded Companion entry."""
from pathlib import Path

import probatio as vol
from homeassistant.components import websocket_api as ws
from homeassistant.config_entries import ConfigEntryState
from homeassistant.helpers import entity_registry as er

from . import managed_scene_entry as scene_entry
from .managed_scene_native_adapter import ManagedSceneNativeAdapter
from .managed_scene_invocation import ManualSceneInvocation
from .managed_scene_store import ManagedSceneStore
from .managed_scene_revision import RevisionCoordinator
from .scene import publish_stored_scene

DOMAIN="pilotsuite_single_action"
# Enable only after the pinned genuine Core edited-route fixture has run.
EDITED_SCENE_SAVE_READY=False


def entry_enabled(hass):
    if scene_entry.STAGING_READY is not True:
        return False
    entry_id=hass.data.get(scene_entry.DATA_KEY)
    runtime=hass.data.get(scene_entry.RUNTIME_KEY)
    if not isinstance(entry_id,str) or not entry_id or getattr(runtime,"entry_id",None)!=entry_id:
        return False
    entry=hass.config_entries.async_get_entry(entry_id)
    return bool(entry and entry.state is ConfigEntryState.LOADED and
        entry.domain==DOMAIN and entry.unique_id==scene_entry.UNIQUE_ID and
        entry.data=={"kind":scene_entry.KIND} and entry.version==1)


class ManagedSceneRoutes:
    def __init__(self,hass,source,*,workspace_listing,current,policy_read,policy_control):
        self.hass=hass
        self.adapter=ManagedSceneNativeAdapter(hass,source,ManagedSceneStore(Path(hass.config.path(".storage"))),
            registry=er.async_get(hass),workspace_listing=workspace_listing,current=current,
            policy_read=policy_read,policy_control=policy_control,enabled_check=lambda:entry_enabled(hass))

    def writable(self,user):
        return bool(user and user.is_admin and entry_enabled(self.hass))

    def edited_writable(self,user):
        return EDITED_SCENE_SAVE_READY is True and self.writable(user)

    async def catalog(self,connection,anchor):
        authorized=await self.adapter._authorize(connection,anchor)
        if not authorized:
            # Never reactivate global Decisions or prepare a recovery receipt.
            metadata=await RevisionCoordinator(self.hass,self.adapter).quarantined_metadata(connection,anchor)
            return metadata or {"status":"unavailable"}
        user,principal,scope=authorized
        payload={"schema":"pilotsuite/managed-scene-catalog/1","authorized":True,
                 "actor":user.id,"anchor":anchor,"status":"unavailable"}
        runtime=self.hass.data.get(scene_entry.RUNTIME_KEY)
        try:
            records=await self.hass.async_add_executor_job(runtime._load)
        except Exception:
            return payload
        latest=await self.adapter._authorize(connection,anchor)
        if not latest or latest[1]!=principal or self.hass.data.get(scene_entry.RUNTIME_KEY) is not runtime:
            return {"status":"unavailable"}
        visible_ids={binding.registry_id for binding in latest[2].bindings.values()}
        rows=[]
        registry=self.adapter.registry
        for record in records:
            if record.zone!=anchor or not set(record.targets)<=visible_ids or not runtime.revision_available(record):continue
            entity=registry.async_get_entity_id("scene",DOMAIN,record.uid)
            row=registry.async_get(entity) if entity else None
            state=self.hass.states.get(entity) if entity else None
            if (not row or row.config_entry_id!=runtime.entry_id or row.disabled or row.hidden_by
                or not latest[0].permissions.check_entity(entity,self.adapter._read)
                or not state or state.state=="unavailable" or state.attributes.get("restored")):
                continue
            rows.append({"zone":anchor,"uid":record.uid,"entity":entity,"name":record.name})
            if len(rows)>128:return payload
        return {**payload,"status":"available","rows":rows}

    async def prepare(self,connection,msg):
        if not entry_enabled(self.hass):
            return {"status":"unavailable"}
        return await self.adapter.prepare(connection,anchor=msg["anchor"],
                                          name=msg["name"],selected=msg["selected"])

    async def prepare_edited(self,connection,msg):
        if EDITED_SCENE_SAVE_READY is not True or not entry_enabled(self.hass):return {'status':'unavailable'}
        return await self.adapter.prepare_edited(connection,anchor=msg['anchor'],name=msg['name'],desired=msg['desired'])

    async def confirm(self,connection,msg,*,edited=False):
        if edited and EDITED_SCENE_SAVE_READY is not True:return {'status':'unavailable'}
        if not entry_enabled(self.hass):
            return {"status":"unavailable"}
        result=await self.adapter.confirm(connection,anchor=msg["anchor"],
                                         receipt=msg["receipt"],confirmed=msg["confirmed"],edited=edited)
        # Queue only after an exact successful, consumed commit. A receipt
        # marked unconfirmed only supplies a readback UID, never publication.
        if result["status"]=="stored_registration_pending" and result.get("sceneUid"):
            try:
                await publish_stored_scene(self.hass,result["sceneUid"],msg["anchor"])
            except Exception:
                # The durable save already succeeded. Registry readiness must
                # only be claimed by the independent exact status route.
                pass
        return result

    async def status(self,connection,msg):
        if not entry_enabled(self.hass):
            return {"status":"unavailable"}
        result=await self.adapter.read_status(connection,anchor=msg["anchor"],receipt=msg["receipt"])
        if result.get("status")=="available":
            row=self.adapter.registry.async_get(result["entity"])
            if (not entry_enabled(self.hass) or not row or row.hidden_by
                or row.config_entry_id!=self.hass.data.get(scene_entry.DATA_KEY)):
                return {"status":"unavailable"}
        return result


def register_managed_scene_routes(hass,source,*,workspace_listing,current,policy_read,policy_control):
    """Call from native registration; existing YAML workspace remains owner."""
    routes=ManagedSceneRoutes(hass,source,workspace_listing=workspace_listing,current=current,
                             policy_read=policy_read,policy_control=policy_control)

    @ws.websocket_command({"type":DOMAIN+"/managed_scene_prepare",vol.Required("anchor"):str,
                          vol.Required("name"):str,vol.Required("selected"):[str]})
    @ws.require_admin
    @ws.async_response
    async def prepare(_hass,connection,msg):
        connection.send_result(msg["id"],await routes.prepare(connection,msg))

    @ws.websocket_command({"type":DOMAIN+"/managed_scene_edited_prepare",vol.Required("anchor"):str,
                          vol.Required("name"):str,vol.Required("desired"):[{vol.Required("entity"):str,
                              vol.Required("state"):str,vol.Optional("brightness"):int}]})
    @ws.require_admin
    @ws.async_response
    async def prepare_edited(_hass,connection,msg):
        connection.send_result(msg["id"],await routes.prepare_edited(connection,msg))

    @ws.websocket_command({"type":DOMAIN+"/managed_scene_edited_confirm",vol.Required("anchor"):str,
                          vol.Required("receipt"):str,vol.Required("confirmed"):bool})
    @ws.require_admin
    @ws.async_response
    async def confirm_edited(_hass,connection,msg):
        connection.send_result(msg["id"],await routes.confirm(connection,msg,edited=True))

    @ws.websocket_command({"type":DOMAIN+"/managed_scene_confirm",vol.Required("anchor"):str,
                          vol.Required("receipt"):str,vol.Required("confirmed"):bool})
    @ws.require_admin
    @ws.async_response
    async def confirm(_hass,connection,msg):
        connection.send_result(msg["id"],await routes.confirm(connection,msg))

    @ws.websocket_command({"type":DOMAIN+"/managed_scene_status",vol.Required("anchor"):str,
                          vol.Required("receipt"):str})
    @ws.require_admin
    @ws.async_response
    async def status(_hass,connection,msg):
        connection.send_result(msg["id"],await routes.status(connection,msg))

    @ws.websocket_command({"type":DOMAIN+"/managed_scene_catalog",vol.Required("anchor"):str})
    @ws.require_admin
    @ws.async_response
    async def catalog(_hass,connection,msg):
        connection.send_result(msg["id"],await routes.catalog(connection,msg["anchor"]))

    hass.data[scene_entry.INVOCATION_KEY]=ManualSceneInvocation(
        hass,registry=er.async_get(hass),workspace_listing=workspace_listing,current=current,
        enabled=lambda:source._active() and entry_enabled(hass))
    for callback in (prepare,confirm,prepare_edited,confirm_edited,status,catalog):
        ws.async_register_command(hass,callback)
    return routes

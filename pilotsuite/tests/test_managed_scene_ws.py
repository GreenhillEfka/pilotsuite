"""Dormant wrapper test with actual adapter/SQLite and minimal HA stubs."""
import importlib
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

import test_managed_scene_native_adapter as base

Data=types.SimpleNamespace
components=types.ModuleType("homeassistant.components")
ha_scene=types.ModuleType("homeassistant.components.scene")
ha_scene.Scene=type("Scene",(),{})
errors=types.ModuleType("homeassistant.exceptions")
errors.HomeAssistantError=type("HomeAssistantError",(Exception,),{})
policy=types.ModuleType("homeassistant.auth.permissions.const")
policy.POLICY_CONTROL="control"
policy.POLICY_READ="read"
config_entries=types.ModuleType("homeassistant.config_entries")
LOADED=object()
config_entries.ConfigEntryState=Data(LOADED=LOADED)
const=types.ModuleType("homeassistant.const")
const.Platform=Data(SCENE="scene")
core=types.ModuleType("homeassistant.core")
core.Context=types.SimpleNamespace
core.State=types.SimpleNamespace
state_helper=types.ModuleType("homeassistant.helpers.state")
async def _never_reproduce(*args,**kwargs):
    raise AssertionError("scene save must not reproduce lights")
state_helper.async_reproduce_state=_never_reproduce
helpers=types.ModuleType("homeassistant.helpers")
helpers.entity_registry=Data(async_get=lambda hass:hass.registry)
vol=types.ModuleType("probatio")
vol.Required=vol.Optional=lambda key:key


def command(schema):
    def decorate(fn):
        fn.ws_type=schema["type"]
        return fn
    return decorate


components.websocket_api=Data(websocket_command=command,require_admin=lambda fn:fn,
    async_response=lambda fn:fn,async_register_command=lambda hass,fn:hass.commands.update({fn.ws_type:fn}))
with patch.dict(sys.modules,{mod.__name__:mod for mod in (components,ha_scene,errors,policy,
                                                          config_entries,const,helpers,vol,core,state_helper)}):
    native=importlib.import_module(base.package.__name__+".managed_scene_ws")


class ManagedRoutesTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        fixture=base.AdapterTest()
        fixture.addCleanup=self.addCleanup
        fixture.setUp()
        self.fixture=fixture
        self.options=fixture.options
        self.hass=self.options["hass"]
        self.entry=Data(state=LOADED,domain=native.DOMAIN,unique_id=native.scene_entry.UNIQUE_ID,
                        version=1,data={"kind":native.scene_entry.KIND})
        self.hass.data={}
        self.hass.config=Data(path=lambda *_:str(fixture.store.path.parent))
        self.hass.config_entries=Data(async_get_entry=lambda key:self.entry if key=="exact" else None)
        self.hass.registry=self.options["registry"]
        self.hass.commands={}
        self.replies=[]
        self.published=[]
        fixture.conn.send_result=lambda _,response:self.replies.append(response)
        self.routes=native.register_managed_scene_routes(self.hass,self.options["source"],
            **{key:self.options[key] for key in ("workspace_listing","current","policy_read","policy_control")})

    def enroll(self):
        self.hass.data[native.scene_entry.DATA_KEY]="exact"
        self.hass.data[native.scene_entry.RUNTIME_KEY]=Data(entry_id="exact")

    async def send(self,suffix,**payload):
        command=self.hass.commands[native.DOMAIN+"/managed_scene_"+suffix]
        await command(self.hass,self.fixture.conn,{"id":1,"anchor":self.fixture.anchor,**payload})
        return self.replies[-1]

    async def test_real_loaded_entry_required_even_if_mount_claims_ready(self):
        denied=await self.send("prepare",name="Scene",selected=[self.fixture.entity])
        self.assertEqual(denied,{"status":"unavailable"})
        self.enroll()
        with patch.object(native.scene_entry,"STAGING_READY",True):
            self.entry.state=None
            self.assertFalse(self.routes.writable(self.fixture.actor))
            self.assertEqual((await self.send("prepare",name="Scene",selected=[self.fixture.entity]))["status"],
                             "unavailable")
            self.entry.state=LOADED
            self.hass.data[native.scene_entry.RUNTIME_KEY]=Data(entry_id="different")
            self.assertEqual((await self.send("prepare",name="Scene",selected=[self.fixture.entity]))["status"],
                             "unavailable")
        self.assertEqual(self.fixture.store.list(),())

    async def test_confirmed_store_queues_once_then_independent_status(self):
        self.enroll()
        async def publish(hass,uid,zone):
            record,=self.fixture.store.list()
            self.assertEqual((record.uid,record.zone),(uid,zone))
            self.published.append(uid)
            return True
        with patch.object(native.scene_entry,"STAGING_READY",True),patch.object(native,"publish_stored_scene",publish):
            invocation=self.hass.data[native.scene_entry.INVOCATION_KEY]
            self.assertTrue(self.routes.writable(self.fixture.actor))
            self.assertTrue(invocation._active())
            review=await self.send("prepare",name="Evening",selected=[self.fixture.entity])
            token=review["receipt"]
            result=await self.send("confirm",receipt=token,confirmed=True)
            self.assertEqual(result["status"],"stored_registration_pending")
            uid=result["sceneUid"]
            self.assertEqual(self.published,[uid])
            self.assertEqual((await self.send("confirm",receipt=token,confirmed=True))["status"],"unavailable")
            self.assertEqual((await self.send("status",receipt=token))["status"],"stored_registration_pending")
            native_id="scene.fixture"
            self.fixture.registry[native_id]=Data(disabled=False,hidden_by=None,unique_id=uid,platform=native.DOMAIN,config_entry_id="exact")
            self.fixture.registry_uid[("scene",native.DOMAIN,uid)]=native_id
            self.fixture.live[native_id]=Data(state="unknown",attributes={})
            # Explicitly model the native runtime, distinct from registry/state.
            scene_const=types.ModuleType("homeassistant.components.scene.const")
            scene_const.DATA_COMPONENT="scene_component"
            record,=self.fixture.store.list()
            live=Data(entity_id=native_id)
            runtime=self.hass.data[native.scene_entry.RUNTIME_KEY]
            runtime.entities={uid:live}
            runtime.revision_available=lambda row:False
            self.hass.data[scene_const.DATA_COMPONENT]=Data(get_entity=lambda entity:live if entity==native_id else None)
            with patch.dict(sys.modules,{scene_const.__name__:scene_const,native.scene_entry.__name__:native.scene_entry}):
                self.assertEqual((await self.send("status",receipt=token))["status"],"stored_registration_pending")
                runtime.revision_available=lambda row:row==record
                self.assertEqual((await self.send("status",receipt=token))["entity"],native_id)
                self.assertEqual(self.published,[uid])
                self.fixture.registry[native_id].config_entry_id="foreign"
                self.assertEqual((await self.send("status",receipt=token))["status"],"unavailable")
            self.assertEqual(self.fixture.live[self.fixture.entity].state,"off")
            self.entry.state=None
            self.assertFalse(invocation._active())
            self.assertEqual((await self.send("status",receipt=token))["status"],"unavailable")

    async def test_uncertain_or_revoked_save_never_queues(self):
        self.enroll()
        async def publish(*args):
            self.fail("uncertain or revoked result must never queue")
        with patch.object(native.scene_entry,"STAGING_READY",True),patch.object(native,"publish_stored_scene",publish):
            review=await self.send("prepare",name="Evening",selected=[self.fixture.entity])
            self.fixture.actor.is_admin=False
            self.assertEqual((await self.send("confirm",receipt=review["receipt"],confirmed=True))["status"],
                             "unavailable")
            self.fixture.actor.is_admin=True
            async def uncertain(*_,**__):return {"status":"storage_unconfirmed","sceneUid":"pilotsuite_"+"a"*32}
            with patch.object(self.routes.adapter,"confirm",uncertain):
                self.assertEqual((await self.send("confirm",receipt=review["receipt"],confirmed=True))["status"],
                                 "storage_unconfirmed")
        self.assertEqual(self.fixture.store.list(),())

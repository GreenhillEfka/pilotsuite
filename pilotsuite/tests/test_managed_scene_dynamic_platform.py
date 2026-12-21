"""Real SQLite platform/controller tests with Home Assistant API stubs."""
import importlib
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

package=types.ModuleType("ps_dynamic_scene_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components"/"pilotsuite_single_action")]
sys.modules[package.__name__]=package
scene=types.ModuleType("homeassistant.components.scene")
scene.Scene=type("Scene",(),{})
errors=types.ModuleType("homeassistant.exceptions")
errors.HomeAssistantError=type("HomeAssistantError",(Exception,),{})
policy=types.ModuleType("homeassistant.auth.permissions.const")
policy.POLICY_CONTROL="control"
policy.POLICY_READ="read"
const=types.ModuleType("homeassistant.const")
const.Platform=types.SimpleNamespace(SCENE="scene")
with patch.dict(sys.modules,{mod.__name__:mod for mod in (scene,errors,policy,const)}):
    native=importlib.import_module(package.__name__+".scene")
    managed_platform=importlib.import_module(package.__name__+".managed_scene_platform")
    entry=importlib.import_module(package.__name__+".managed_scene_entry")


class DynamicSceneTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory=Path(tmp.name)
        self.scene_owner=types.SimpleNamespace(entry_id="scene-entry",version=1,unique_id=entry.UNIQUE_ID,
                                               data={"kind":entry.KIND})
        self.entities=[]
        self.store=native.ManagedSceneStore(self.directory)
        async def run(fn):return fn()
        async def forward(record,platforms):
            self.assertEqual(platforms,("scene",))
            await native.async_setup_entry(self.hass,record,self.entities.extend)
        async def unload(record,platforms):
            self.entities.clear()
            return True
        self.hass=types.SimpleNamespace(data={},config=types.SimpleNamespace(path=lambda _:self.directory),
            async_add_executor_job=run,config_entries=types.SimpleNamespace(
                async_forward_entry_setups=forward,async_unload_platforms=unload))

    def add(self):
        return self.store.add("work","Scene",{"light.test":{"state":"off"}},{"light.test":"registry_a"})

    async def test_publish_exact_new_record_then_unload_and_reload_stable_identity(self):
        initial=self.add()
        with patch.object(entry,"STAGING_READY",True):
            self.assertTrue(await entry.setup_managed_entry(self.hass,self.scene_owner))
            self.assertEqual([x._attr_unique_id for x in self.entities],[initial.uid])
            late=self.add()
            self.assertFalse(await native.publish_stored_scene(self.hass,late.uid,"foreign"))
            self.assertTrue(await native.publish_stored_scene(self.hass,late.uid,"work"))
            self.assertTrue(await native.publish_stored_scene(self.hass,late.uid,"work"))
            self.assertEqual([x._attr_unique_id for x in self.entities],[initial.uid,late.uid])
            self.assertTrue(await entry.unload_managed_entry(self.hass,self.scene_owner))
            self.assertEqual(self.entities,[])
            self.assertFalse(await native.publish_stored_scene(self.hass,late.uid,"work"))
            self.assertTrue(await entry.setup_managed_entry(self.hass,self.scene_owner))
            self.assertEqual({x._attr_unique_id for x in self.entities},{initial.uid,late.uid})

    async def test_loaded_entity_invokes_exact_callbacks_and_old_runtime_cannot_dispatch(self):
        initial=self.add()
        actor=types.SimpleNamespace(id="actor",is_active=True,system_generated=False,
                    permissions=types.SimpleNamespace(check_entity=lambda *_:True))
        async def auth(key):
            return actor if key=="actor" else None
        self.hass.auth=types.SimpleNamespace(async_get_user=auth)
        context=types.SimpleNamespace(user_id="actor")
        captured=[]
        async def resolve(user,zone,ids):
            self.assertIs(user,actor)
            self.assertEqual((zone,ids),("work",("registry_a",)))
            return {"registry_a":managed_platform.Binding(
                    "registry_a","light.renamed","work","rev")}
        async def dispatch(origin,intent):
            captured.append((origin,intent))
        self.hass.data[entry.INVOCATION_KEY]=types.SimpleNamespace(resolve_bindings=resolve,
                                                                  dispatch_verified=dispatch)
        with patch.object(entry,"STAGING_READY",True):
            self.assertTrue(await entry.setup_managed_entry(self.hass,self.scene_owner))
            entity,=self.entities
            self.assertEqual(entity._attr_unique_id,initial.uid)
            entity.hass=self.hass
            entity._context=context
            await entity.async_activate()
            self.assertIs(captured[0][0],context)
            self.assertEqual(captured[0][1].targets,{"light.renamed":{"state":"off"}})
            self.assertTrue(await entry.unload_managed_entry(self.hass,self.scene_owner))
            with self.assertRaises(errors.HomeAssistantError):
                await entity.async_activate()
            self.assertEqual(len(captured),1)
            self.assertTrue(await entry.setup_managed_entry(self.hass,self.scene_owner))
            with self.assertRaises(errors.HomeAssistantError):
                await entity.async_activate()
            self.assertEqual(len(captured),1)

    async def test_unenrolled_production_cannot_queue_or_load_platform(self):
        row=self.add()
        self.assertFalse(await native.publish_stored_scene(self.hass,row.uid,"work"))
        with self.assertRaisesRegex(RuntimeError,"not enrolled"):
            await native.async_setup_entry(self.hass,self.scene_owner,self.entities.extend)
        self.assertEqual(self.entities,[])

    async def test_enrollment_without_records_does_not_create_store(self):
        with patch.object(entry,"STAGING_READY",True):
            self.assertTrue(await entry.setup_managed_entry(self.hass,self.scene_owner))
            self.assertEqual(self.entities,[])
            self.assertFalse((self.directory/native.DATABASE).exists())

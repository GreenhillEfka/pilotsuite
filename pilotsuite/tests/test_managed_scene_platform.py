import importlib
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

package=types.ModuleType("ps_managed_platform_fixture")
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
with patch.dict(sys.modules,{mod.__name__:mod for mod in (scene,errors,policy)}):
    native=importlib.import_module(package.__name__+".managed_scene_platform")
UID="pilotsuite_"+"a"*32


class PlatformTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.record=native.ManagedScene(UID,"work","Test",
            {"registry_1":{"last_entity":"light.old","state":{"state":"off"}}})
        self.entities=[]
        self.scope=native.Binding("registry_1","light.current","work","rev_1")
        self.user=types.SimpleNamespace(id="actor",is_active=True,system_generated=False,
                    permissions=types.SimpleNamespace(check_entity=lambda *_:True))
        async def auth(actor):
            return self.user if actor=="actor" else None
        async def bindings(user,zone,ids):
            self.assertIs(user,self.user)
            self.assertEqual((zone,ids),("work",("registry_1",)))
            return {"registry_1":self.scope}
        async def dispatch(context,intent):
            self.entities.append((context,intent))
        self.entity=native.CompanionManagedScene(self.record,resolve_bindings=bindings,
                                                 dispatch_verified=dispatch)
        self.entity.hass=types.SimpleNamespace(auth=types.SimpleNamespace(async_get_user=auth))
        self.entity._context=types.SimpleNamespace(user_id="actor")

    async def test_native_stable_id_and_scoped_registered_list(self):
        self.assertEqual(self.entity._attr_unique_id,UID)
        args={"allowed_zones":{"work"},"registry_entities":{UID:"scene.test"}}
        self.assertEqual(native.list_managed_scenes([self.record],**args)[0]["entity"],"scene.test")
        self.assertEqual(native.list_managed_scenes([self.record],**(args|{"allowed_zones":set()})),())
        self.assertEqual(native.list_managed_scenes([self.record],**(args|{"registry_entities":{}})),())
        self.assertEqual(self.entities,[])

    async def test_explicit_actor_target_resolved_by_registry_not_old_id(self):
        await self.entity.async_activate()
        context,intent=self.entities[0]
        self.assertIs(context,self.entity._context)
        self.assertEqual(intent.targets,{"light.current":{"state":"off"}})
        self.assertEqual(intent.bindings,(self.scope,))

    async def test_missing_inactive_actor_or_permission_do_not_dispatch(self):
        for actor,active,permission in [(None,True,True),("unknown",True,True),("actor",False,True),
                                         ("actor",True,False)]:
            self.entity._context.user_id=actor
            self.user.is_active=active
            self.user.permissions.check_entity=lambda entity,kind:kind=="read" or permission
            with self.assertRaises(native.HomeAssistantError):
                await self.entity.async_activate()
        self.assertEqual(self.entities,[])

    async def test_foreign_binding_and_unsupported_options_do_not_dispatch(self):
        self.scope=native.Binding("registry_1","light.foreign","hall","rev")
        with self.assertRaises(native.HomeAssistantError):
            await self.entity.async_activate()
        with self.assertRaises(native.HomeAssistantError):
            await self.entity.async_activate(transition=1)
        self.assertEqual(self.entities,[])

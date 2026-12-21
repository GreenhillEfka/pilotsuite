import importlib
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

package=types.ModuleType("ps_manual_scene_fixture")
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
core=types.ModuleType("homeassistant.core")
Data=types.SimpleNamespace


class Context:
    def __init__(self,user_id,parent_id=None):
        self.user_id=user_id
        self.parent_id=parent_id


core.Context=Context
core.State=lambda entity_id,state,attributes:Data(entity_id=entity_id,state=state,attributes=attributes)
helper=types.ModuleType("homeassistant.helpers.state")


async def reproduce(hass,states,*,context):
    hass.calls.append((states,context))
    if hass.fail:
        raise RuntimeError("native failure")


helper.async_reproduce_state=reproduce
with patch.dict(sys.modules,{mod.__name__:mod for mod in (scene,errors,policy,core,helper)}):
    native=importlib.import_module(package.__name__+".managed_scene_invocation")


class InvocationTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.zone="binary_sensor.work"
        self.entity="light.current"
        self.binding=native.Binding("registry",self.entity,self.zone,"revision")
        self.allowed=True
        self.permission=True
        self.authorized=True
        self.user=Data(id="case",is_active=True,system_generated=False,
                       permissions=Data(check_entity=lambda *_:self.permission))
        async def auth(key):
            return self.user if self.authorized and key=="case" else None
        self.entry=Data(id="registry",domain="light",entity_id=self.entity,disabled=False,hidden_by=False,
                        platform="disposable")
        self.hass=Data(auth=Data(async_get_user=auth),services=Data(has_service=lambda *_:True),calls=[],fail=False)
        self.live=Data(entity_id=self.entity,state="off",attributes={"supported_color_modes":["color_temp"],
                       "min_color_temp_kelvin":2000,"max_color_temp_kelvin":5500})
        self.readback=Data(registry_id="registry",zone_id=self.zone,member_id=self.entity,revision="revision")
        self.resolver=native.ManualSceneInvocation(self.hass,
            registry=Data(async_get=lambda key:self.entry if key=="registry" else None),
            workspace_listing=lambda *_:{"members":[{"entity":self.entity}]},
            current=lambda *_:(self.readback,self.live),enabled=lambda:self.allowed)
        self.intent=native.SceneIntent("scene",self.zone,(self.binding,),{
            self.entity:{"state":"on","color_mode":"color_temp","color_temp_kelvin":2700,"brightness":120}
        })

    async def test_dispatch_preserves_original_context_and_exact_light_state(self):
        context=Context("case")
        await self.resolver.dispatch_verified(context,self.intent)
        (states,origin),=self.hass.calls
        self.assertIs(origin,context)
        self.assertEqual(states[0],Data(entity_id=self.entity,state="on",attributes={
            "color_mode":"color_temp","color_temp_kelvin":2700,"brightness":120}))
        self.assertEqual(self.live.state,"off")

    async def test_actorless_revoked_and_changed_binding_never_dispatch(self):
        for who,permission,revision in [(None,True,"revision"),("unknown",True,"revision"),
                                        ("case",False,"revision"),("case",True,"changed")]:
            self.permission=permission
            self.readback.revision=revision
            with self.assertRaises(native.HomeAssistantError):
                await self.resolver.dispatch_verified(Context(who),self.intent)
        self.permission=True
        self.readback.revision="revision"
        with self.assertRaises(native.HomeAssistantError):
            await self.resolver.dispatch_verified(Context("case","automation-parent"),self.intent)
        self.assertEqual(self.hass.calls,[])

    async def test_unavailable_mode_or_foreign_platform_never_dispatch(self):
        self.live.attributes["supported_color_modes"]=["brightness"]
        with self.assertRaises(native.HomeAssistantError):
            await self.resolver.dispatch_verified(Context("case"),self.intent)
        self.live.attributes["supported_color_modes"]=["color_temp"]
        self.entry.platform="group"
        with self.assertRaises(native.HomeAssistantError):
            await self.resolver.dispatch_verified(Context("case"),self.intent)
        self.assertEqual(self.hass.calls,[])

    async def test_explicit_off_and_no_retry_on_native_error(self):
        off=native.SceneIntent("scene",self.zone,(self.binding,),{self.entity:{"state":"off"}})
        self.hass.fail=True
        with self.assertRaises(RuntimeError):
            await self.resolver.dispatch_verified(Context("case"),off)
        self.assertEqual(len(self.hass.calls),1)
        self.assertEqual(self.hass.calls[0][0][0].attributes,{})

import asyncio
import importlib
from pathlib import Path
import tempfile
import sys
import types
import unittest

package=types.ModuleType("ps_managed_native_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components"/"pilotsuite_single_action")]
sys.modules[package.__name__]=package
adapter=importlib.import_module(package.__name__+".managed_scene_native_adapter")
store_module=importlib.import_module(package.__name__+".managed_scene_store")
Data=types.SimpleNamespace


class AdapterTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store=store_module.ManagedSceneStore(Path(tmp.name))
        self.anchor="binary_sensor.work"
        self.entity="light.desk"
        self.actor=Data(id="operator",is_admin=True,permissions=Data(check_entity=lambda *_:True))
        self.conn=Data(refresh_token_id="refresh")
        self.live={self.entity:Data(state="off",attributes={})}
        self.registry={self.anchor:Data(entity_id=self.anchor,id="zone_reg"),
                       self.entity:Data(entity_id=self.entity,id="desk_reg",platform="fixture",
                                        disabled=False,hidden_by=False)}
        self.scope_rev="binding_1"
        self.registry_uid={}
        async def principal(conn):return self.actor if conn is self.conn else None
        source=Data(_active=lambda:True,_principal=principal,_guard=asyncio.Lock())
        async def executor(fn):return fn()
        fixture=Data(states=self.live,async_add_executor_job=executor)
        def workspace(hass,registry,user,anchor):
            return {"members":[{"entity":self.entity}]} if anchor==self.anchor else None
        def current(hass,anchor,entity):
            return Data(registry_id="desk_reg",zone_id=anchor,member_id=entity,
                        revision=self.scope_rev),self.live[entity]
        registry=Data(async_get=self.registry.get,
                      async_get_entity_id=lambda domain,platform,uid:self.registry_uid.get((domain,platform,uid)))
        self.options=dict(hass=fixture,source=source,store=self.store,registry=registry,
                          workspace_listing=workspace,current=current,policy_read="read",policy_control="control")
        self.loaded_record=None
        self.adapter=adapter.ManagedSceneNativeAdapter(**self.options,teststand=True,
            test_registration_current=lambda record,entity,entry:self.loaded_record==record)

    async def prepare(self):
        return await self.adapter.prepare(self.conn,anchor=self.anchor,name="Fixture",selected=[self.entity])

    async def test_native_authority_selection_commit_and_separate_available_readback(self):
        stage=await self.prepare()
        self.assertEqual(stage["rows"],[{"entity":self.entity,"state":{"state":"off"}}])
        token=stage["receipt"]
        result=await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=token,confirmed=True)
        self.assertEqual(result["status"],"stored_registration_pending")
        uid=result["sceneUid"]
        self.assertEqual(self.store.list()[0].targets["desk_reg"]["state"],{"state":"off"})
        status=await self.adapter.read_status(self.conn,anchor=self.anchor,receipt=token)
        self.assertEqual(status["status"],"stored_registration_pending")
        native="scene.fixture"
        self.registry[native]=Data(disabled=False,unique_id=uid,platform="pilotsuite_single_action")
        self.registry_uid[("scene","pilotsuite_single_action",uid)]=native
        self.live[native]=Data(state="unknown",attributes={})
        self.assertEqual((await self.adapter.read_status(self.conn,anchor=self.anchor,receipt=token))["status"],"stored_registration_pending")
        self.loaded_record=self.store.list()[0]
        self.assertEqual((await self.adapter.read_status(self.conn,anchor=self.anchor,receipt=token))["entity"],native)
        self.assertEqual(self.live[self.entity].state,"off")
        self.assertEqual((await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=token,confirmed=True))["status"],"unavailable")
        self.assertEqual(len(self.store.list()),1)
        original=self.loaded_record
        self.loaded_record=self.store.replace_owned_revision(original,"Edited",
            {self.entity:{"state":"off"}},{self.entity:"desk_reg"})
        self.assertEqual(self.loaded_record.revision,2)
        self.assertEqual(await self.adapter.read_status(self.conn,anchor=self.anchor,receipt=token),{"status":"unavailable"})

    async def test_binding_drift_and_permission_no_store(self):
        token=(await self.prepare())["receipt"]
        self.scope_rev="changed"
        self.assertEqual((await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=token,confirmed=True))["status"],
                         "refresh_required")
        self.actor.is_admin=False
        self.assertEqual((await self.prepare())["status"],"unavailable")
        self.assertEqual(self.store.list(),())

    async def test_teststand_opt_in_and_foreign_route(self):
        with self.assertRaises(ValueError):
            adapter.ManagedSceneNativeAdapter(**self.options)
        with self.assertRaises(ValueError):
            adapter.ManagedSceneNativeAdapter(**self.options,enabled_check=lambda:True,
                test_registration_current=lambda *args:True)
        token=(await self.prepare())["receipt"]
        self.assertEqual((await self.adapter.confirm(self.conn,anchor="binary_sensor.other",receipt=token,
                                                       confirmed=True))["status"],"unavailable")
        self.assertEqual(self.store.list(),())

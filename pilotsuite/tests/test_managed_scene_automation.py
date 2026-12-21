"""Exact owner registration only; the resolver and store cannot invoke devices."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

spec=importlib.util.spec_from_file_location("scene_automation_fixture",Path(__file__).resolve().parents[2]/
    "custom_components/pilotsuite_single_action/managed_scene_automation.py")
mod=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=mod
spec.loader.exec_module(mod)


class Store:
    def __init__(self):
        self.data=None
        self.fail=False

    async def async_load(self):
        return deepcopy(self.data)

    async def async_save(self,data):
        if not self.fail:self.data=deepcopy(data)


class SceneRelation(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.store=Store()
        self.now=5
        self.fingerprint="a"*64
        self.owner=SimpleNamespace(id="owner",authorized=True,refresh_token_id="session1")
        self.foreign=SimpleNamespace(id="foreign",authorized=True,refresh_token_id="session2")
        self.fields={"anchor":"binary_sensor.test_zone","automation":"automation.fixture",
                     "scene_uid":"pilotsuite_"+"a"*32,"step":0}

    def fresh(self):
        async def auth(conn):return conn if conn.authorized else None
        async def resolve(conn,anchor,rule,uid,step):return self.fingerprint
        return mod.SceneAutomationEnrollment(self.store,auth,resolve,clock=lambda:self.now)

    async def test_persist_revalidate_and_revoke_owner_only(self):
        service=self.fresh()
        async def call(op,who=None,**extra):
            return await service.command(who or self.owner,self.fields|extra|{"operation":op})
        preview=await call("preview")
        proof=preview["proof"]
        self.assertEqual(preview["status"],"preview")
        self.assertIsNone(self.store.data)
        self.assertEqual((await call("confirm",self.foreign,proof=proof,confirmed=True))["status"],"unavailable")
        result=await call("confirm",proof=proof,confirmed=True)
        self.assertEqual(result["status"],"enrolled")
        self.assertFalse(result["execution_supported"])
        self.assertEqual((await call("confirm",proof=proof,confirmed=True))["status"],"unavailable")
        service=self.fresh()
        self.assertEqual((await call("status"))["status"],"enrolled")
        self.assertEqual((await call("status",self.foreign))["status"],"not_enrolled")
        self.fingerprint="b"*64
        self.assertEqual((await call("status"))["status"],"stale")
        proof=(await call("preview"))["proof"]
        self.assertEqual((await call("confirm",proof=proof,confirmed=True))["status"],"revoke_previous_first")
        proof=(await call("preview"))["proof"]
        self.assertEqual((await call("revoke",self.foreign,confirmed=True))["status"],"unavailable")
        self.fingerprint=None
        self.assertEqual((await call("revoke",confirmed=True))["status"],"revoked")
        self.fingerprint="b"*64
        self.assertEqual((await call("confirm",proof=proof,confirmed=True))["status"],"unavailable")
        self.assertEqual(self.store.data,[])

    async def test_stale_expired_permission_and_unacknowledged_storage(self):
        service=self.fresh()
        async def call(op,**extra):
            return await service.command(self.owner,self.fields|extra|{"operation":op})
        proof=(await call("preview"))["proof"]
        self.fingerprint="b"*64
        self.assertEqual((await call("confirm",proof=proof,confirmed=True))["status"],"stale")
        proof=(await call("preview"))["proof"]
        self.now+=31
        self.assertEqual((await call("confirm",proof=proof,confirmed=True))["status"],"unavailable")
        proof=(await call("preview"))["proof"]
        self.owner.authorized=False
        self.assertEqual((await call("confirm",proof=proof,confirmed=True))["status"],"unavailable")
        self.owner.authorized=True
        proof=(await call("preview"))["proof"]
        self.store.fail=True
        self.assertEqual((await call("confirm",proof=proof,confirmed=True))["status"],"storage_unconfirmed")
        self.assertIsNone(self.store.data)

    async def test_unwritten_buffer_never_acknowledges_enrollment(self):
        async def auth(conn):return conn
        async def resolve(*_):return self.fingerprint
        async def from_disk():return None
        service=mod.SceneAutomationEnrollment(self.store,auth,resolve,clock=lambda:self.now,read_persisted=from_disk)
        async def call(op,**extra):return await service.command(self.owner,self.fields|extra|{"operation":op})
        proof=(await call("preview"))["proof"]
        self.assertEqual((await call("confirm",proof=proof,confirmed=True))["status"],"storage_unconfirmed")
        self.assertIsNotNone(self.store.data)
        self.assertEqual((await call("status"))["status"],"not_enrolled")

    def test_exact_native_single_literal_action_only(self):
        target="scene.fixture"
        row={"action":"scene.turn_on","target":{"entity_id":target}}
        self.assertTrue(mod.exact_scene_step({"actions":[row]},0,target))
        for candidate in (row|{"enabled":False},row|{"data":{"entity_id":target}},row|{"service":"scene.turn_on"},
                          {"action":"{{ resolver }}","target":row["target"]},
                          row|{"target":{"entity_id":[target,"scene.second"]}},
                          {"sequence":[row]},row|{"target":{"area_id":"fixture"}}):
            self.assertFalse(mod.exact_scene_step({"actions":[candidate]},0,target))
        self.assertFalse(mod.exact_scene_step({"actions":[row],"use_blueprint":{}},0,target))
        self.assertFalse(mod.exact_scene_step({"actions":[row],"action":[row]},0,target))

    async def test_dedicated_grant_never_uses_legacy_relation_or_fingerprint(self):
        async def auth(conn):return conn
        async def resolve(conn,anchor,rule,uid,step):return mod.DedicatedRevision("b"*64,"a"*64)
        legacy=self.fresh()
        service=mod.SceneAutomationEnrollment(self.store,auth,resolve,action_kind="device",clock=lambda:self.now)
        async def call(adapter,operation,**extra):
            return await adapter.command(self.owner,self.fields|extra|{"operation":operation})
        original=(await call(legacy,"preview"))["proof"]
        self.assertEqual((await call(legacy,"confirm",proof=original,confirmed=True))["status"],"enrolled")
        self.assertEqual((await call(service,"status"))["status"],"not_enrolled")
        preview=await call(service,"preview")
        self.assertEqual(preview["rule_revision"],"b"*64)
        self.assertEqual(preview["action_kind"],"device")
        self.assertEqual((await call(legacy,"confirm",proof=preview["proof"],confirmed=True))["status"],"unavailable")
        result=await call(service,"confirm",proof=preview["proof"],confirmed=True)
        self.assertEqual(result["status"],"enrolled")
        self.assertFalse(result["execution_supported"])
        self.assertEqual(self.store.data[1]["original_rule_revision"],"b"*64)
        self.assertEqual((await call(service,"revoke",confirmed=True))["status"],"revoked")
        self.assertEqual((await call(legacy,"status"))["status"],"enrolled")

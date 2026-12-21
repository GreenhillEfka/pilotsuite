"""Guard/fence parity against synthetic Core services and real aiohttp requests."""
from contextlib import asynccontextmanager
import importlib
import sys
import types
import unittest
from unittest.mock import patch

import test_http_light_preview as preview
import test_http_light_admission as admission

core=types.ModuleType("homeassistant.core")
core.Context=lambda *,user_id:types.SimpleNamespace(user_id=user_id,id="fixture_context")
with patch.dict(sys.modules,{core.__name__:core,admission.native.__name__:admission.native,
                             preview.native.__name__:preview.native}):
    confirm=importlib.import_module(admission.package.__name__+".http_light_confirm")


class ExactConfirmTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        fixture=preview.NativeHttpPreviewTest()
        fixture.setUp()
        self.fixture=fixture
        parent=fixture.adapter
        self.fenced=False
        self.fence_valid=True
        self.calls=[]
        self.fail=False

        @asynccontextmanager
        async def fence(_binding):
            self.assertFalse(parent.source._guard.locked())
            self.fenced=True
            try:
                yield lambda:self.fence_valid
            finally:
                self.fenced=False

        async def dispatch(domain,action,fields,*,blocking,context):
            self.assertTrue(self.fenced and parent.source._guard.locked())
            self.calls.append((domain,action,fields,blocking,context.user_id))
            if self.fail:
                raise RuntimeError("no response from fixture")

        parent.hass.services=types.SimpleNamespace(async_call=dispatch)
        parent.peer.fence=fence
        self.adapter=confirm.NativeHttpLightConfirm(parent.hass,parent.source,parent.peer,
            registry=parent.registry,workspace_listing=parent.workspace_listing,current=parent.current,
            capable=parent.capable,policy_read=parent.policy_read,policy_control=parent.policy_control)
        fixture.adapter=self.adapter

    async def run_confirm(self,proof,**changes):
        f=self.fixture
        return await self.adapter.confirm(f.request,**({"zone":f.zone,"entity":f.entity,
            "receipt":proof,"confirmed":True}|changes))

    async def test_exact_native_single_submission_guarded_by_lock_and_fence(self):
        result=await self.fixture.prepare()
        answer=await self.run_confirm(result["receipt"])
        self.assertEqual(answer,{"status":"submitted","context":"fixture_context"})
        self.assertEqual(self.calls,[("light","turn_on",{"entity_id":self.fixture.entity},False,"actor")])
        self.assertEqual((await self.run_confirm(result["receipt"]))["status"],"refused")

    async def test_state_drift_epoch_and_failed_fence_refuse(self):
        proof=(await self.fixture.prepare())["receipt"]
        self.fixture.state.state="on"
        self.assertEqual((await self.run_confirm(proof))["status"],"refused")
        self.fixture.state.state="off"
        proof=(await self.fixture.prepare())["receipt"]
        self.fixture.epoch+=1
        self.assertEqual((await self.run_confirm(proof))["status"],"refused")
        proof=(await self.fixture.prepare())["receipt"]
        self.fence_valid=False
        self.assertEqual((await self.run_confirm(proof))["status"],"refused")
        self.assertEqual(self.calls,[])

    async def test_ambiguous_dispatch_not_retried_and_wrong_scope_not_called(self):
        proof=(await self.fixture.prepare())["receipt"]
        self.assertEqual((await self.run_confirm(proof,entity="light.other"))["status"],"refused")
        self.assertEqual(self.calls,[])
        proof=(await self.fixture.prepare())["receipt"]
        self.fail=True
        result=await self.run_confirm(proof)
        self.assertEqual(result,{"status":"unconfirmed","context":"fixture_context"})
        self.assertEqual((await self.run_confirm(proof))["status"],"refused")
        self.assertEqual(len(self.calls),1)

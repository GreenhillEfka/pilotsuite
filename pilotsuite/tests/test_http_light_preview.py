"""Native-shaped preview adapter using actual aiohttp requests and fake Core."""
from dataclasses import dataclass
from datetime import datetime,timezone
import importlib
import types
import unittest
from unittest.mock import patch

import test_http_light_admission as admission

D=types.SimpleNamespace


@dataclass(frozen=True)
class Binding:
    zone_id: str
    registry_id: str
    revision: str
    member_id: str

    def valid(self):return True


admission.package.Binding=Binding
with patch.dict(__import__("sys").modules,{admission.native.__name__:admission.native}):
    native=importlib.import_module(admission.package.__name__+".http_light_preview")


class NativeHttpPreviewTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.auth=admission.AdmissionTest()
        self.auth.setUp()
        self.request=self.auth.request()
        self.user=self.auth.user
        self.policy=True
        self.user.permissions=D(check_entity=lambda *_:self.policy)
        self.zone="binary_sensor.work"
        self.entity="light.desk"
        self.binding=Binding(self.zone,"reg","rev",self.entity)
        self.state=D(entity_id=self.entity,state="off",attributes={},
                     last_updated=datetime(2026,12,21,9,tzinfo=timezone.utc))
        self.base=self.state
        self.scope=True
        self.entry=D(entity_id=self.entity,domain="light",id="reg",disabled=False,hidden_by=False,
                     platform="fixture",entity_category=None)
        self.active=True
        self.epoch=8
        self.peer=D(valid=lambda x:x==self.binding,allows=lambda *_:True,domains={"light"})
        hass=self.auth.hass
        async def executor(fn,key):return fn(key)
        async def matches(binding):return binding==self.binding
        hass.async_add_executor_job=executor
        import asyncio
        self.source=D(_hass=hass,peer=self.peer,_active=lambda:self.active,_guard=asyncio.Lock(),
                      _ledger=D(decision=lambda key:self.epoch),_binding_matches=matches,
                      _registry_entry=lambda key:self.entry if key=="reg" else None)
        self.adapter=native.NativeHttpLightPreview(hass,self.source,self.peer,
            registry=D(async_get=lambda entity:self.entry if entity==self.entity else None),
            workspace_listing=lambda *_:{"members":[{"entity":self.entity}]} if self.scope else None,
            current=lambda *_:(self.binding,self.state),capable=lambda *args:True,
            policy_read="read",policy_control="control")

    async def prepare(self,**changes):
        kwargs=dict(zone=self.zone,entity=self.entity,action="turn_on",revision="rev",
                    reported=self.base.last_updated.isoformat())
        return await self.adapter.preview(self.request,**(kwargs|changes))

    async def test_authorized_read_then_preview_no_services_present(self):
        inspected=await self.adapter.inspect(self.request,zone=self.zone,entity=self.entity)
        self.assertEqual(inspected["value"],"off")
        result=await self.prepare(action=inspected["action"],revision=inspected["revision"],reported=inspected["reported"])
        self.assertEqual(result["status"],"preview")
        self.assertNotIn("registry",result)
        self.assertNotIn("receipt",inspected)
        self.assertEqual(self.state.state,"off")
        self.assertFalse(hasattr(self.auth.hass,"services"))

    async def test_inactive_missing_grant_wrong_zone_and_group_denied(self):
        self.active=False
        self.assertEqual((await self.prepare())["status"],"unavailable")
        self.active=True
        self.epoch=None
        self.assertEqual((await self.prepare())["status"],"unavailable")
        self.epoch=8
        self.scope=False
        self.assertEqual((await self.prepare())["status"],"unavailable")
        self.scope=True
        self.entry.platform="group"
        self.assertEqual((await self.prepare())["status"],"unavailable")

    async def test_wrong_direction_stale_observation_or_changed_after_await_denied(self):
        self.assertEqual((await self.prepare(action="turn_off"))["status"],"refresh_required")
        self.assertEqual((await self.prepare(reported="2026-12-21T08:59:00+00:00"))["status"],"refresh_required")
        async def changed(binding):
            self.state=D(entity_id=self.entity,state="on",attributes={},last_updated=self.base.last_updated)
            return True
        self.source._binding_matches=changed
        self.assertEqual((await self.prepare())["status"],"refresh_required")

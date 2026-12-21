"""Isolated aiohttp router tests, native-shaped auth and inert device service."""
from datetime import timedelta
import importlib
import sys
import types
from unittest.mock import patch
import unittest

from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer

import test_http_light_confirm as confirmation
import test_http_light_admission as admission

http_component=types.ModuleType("homeassistant.components.http")
http_component.HomeAssistantView=type("HomeAssistantView",(),{})
with patch.dict(sys.modules,{http_component.__name__:http_component}):
    views=importlib.import_module(admission.package.__name__+".http_light_views")


class ViewsTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        fixture=confirmation.ExactConfirmTest()
        fixture.setUp()
        self.fixture=fixture
        f=fixture.fixture
        self.adapter=fixture.adapter
        self.features={}
        self.origin="https://disposable-ha.invalid"
        self.auth_ok=True
        hass=self.adapter.hass

        @web.middleware
        async def middleware(request,handler):
            request[admission.http.KEY_AUTHENTICATED]=self.auth_ok
            request[admission.http_const.KEY_HASS_USER]=f.auth.user
            request[admission.http_const.KEY_HASS_REFRESH_TOKEN_ID]=f.auth.token.id
            if (not self.auth_ok and
                self.features.get(request.path) and self.features[request.path].requires_auth):
                return web.Response(status=401)
            return await handler(request)

        app=web.Application(middlewares=[middleware])
        app[admission.http.KEY_HASS]=hass
        def register(view):
            self.features[view.url]=view
            app.router.add_post(view.url,view.post)
        hass.http=types.SimpleNamespace(register_view=register)
        self.assertFalse(views.register_http_light_fixture_views(hass,self.adapter,origin=self.origin))
        self.assertEqual(self.features,{})
        self.assertFalse(views.register_http_light_fixture_views(hass,self.adapter,
                           origin=self.origin+"/path",fixture_only=True))
        self.assertTrue(views.register_http_light_fixture_views(hass,self.adapter,origin=self.origin,fixture_only=True))
        self.client=TestClient(TestServer(app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.entity=f.entity
        self.zone=f.zone

    async def post(self,operation,data,**extra):
        headers={"Authorization":"Bearer credential","Origin":self.origin,"Sec-Fetch-Site":"same-origin"}
        headers.update(extra)
        return await self.client.post(views.BASE+"/"+operation,json=data,headers=headers)

    async def proof(self):
        response=await self.post("inspect",{"zone":self.zone,"entity":self.entity})
        self.assertEqual(response.status,200)
        info=await response.json()
        self.assertEqual(info["value"],"off")
        self.assertEqual(response.headers["Cache-Control"],"no-store")
        response=await self.post("preview",{k:info[k] for k in ("zone","entity","action","revision","reported")})
        self.assertEqual(response.status,200)
        return (await response.json())["receipt"]

    async def test_exact_native_turn_once_compartmentalized(self):
        token=await self.proof()
        action={"zone":self.zone,"entity":self.entity,"receipt":token,"confirmed":True}
        response=await self.post("confirm",action)
        self.assertEqual(response.status,202)
        self.assertEqual((await response.json())["status"],"submitted")
        response=await self.post("confirm",action)
        self.assertEqual(response.status,403)
        self.assertEqual(self.fixture.calls,[("light","turn_on",{"entity_id":self.entity},False,"actor")])

    async def test_off_then_on_separates_submission_from_native_readback(self):
        fixture=self.fixture.fixture
        fixture.state.state="on"
        scope={"zone":self.zone,"entity":self.entity}
        for before,direction,after in [("on","turn_off","off"),("off","turn_on","on")]:
            inspection=await self.post("inspect",scope)
            self.assertEqual(inspection.status,200)
            info=await inspection.json()
            self.assertEqual((info["value"],info["action"]),(before,direction))
            preview=await self.post("preview",{k:info[k] for k in ("zone","entity","action","revision","reported")})
            self.assertEqual(preview.status,200)
            token=(await preview.json())["receipt"]
            command={**scope,"receipt":token,"confirmed":True}
            submitted=await self.post("confirm",command)
            self.assertEqual(submitted.status,202)
            self.assertEqual((await submitted.json())["status"],"submitted")
            self.assertEqual((await (await self.post("inspect",scope)).json())["value"],before)
            # Simulated independent registry observation; confirm never pretends to observe it.
            fixture.state=types.SimpleNamespace(entity_id=self.entity,state=after,attributes={},
                last_updated=fixture.state.last_updated+timedelta(seconds=1))
            self.assertEqual((await (await self.post("inspect",scope)).json())["value"],after)
            self.assertEqual((await self.post("confirm",command)).status,403)
        self.assertEqual(self.fixture.calls,[
            ("light","turn_off",{"entity_id":self.entity},False,"actor"),
            ("light","turn_on",{"entity_id":self.entity},False,"actor")])

    async def test_auth_origin_wrong_scope_and_unknown_json_key_never_execute(self):
        self.auth_ok=False
        response=await self.post("inspect",{"zone":self.zone,"entity":self.entity})
        self.assertEqual(response.status,401)
        self.auth_ok=True
        response=await self.post("inspect",{"zone":self.zone,"entity":self.entity},Origin="https://foreign.invalid")
        self.assertEqual(response.status,403)
        response=await self.post("inspect",{"zone":self.zone,"entity":self.entity},Authorization="Bearer invalid")
        self.assertEqual(response.status,403)
        response=await self.post("inspect",{"zone":self.zone,"entity":"switch.elsewhere"})
        self.assertEqual(response.status,403)
        response=await self.post("inspect",{"zone":self.zone,"entity":self.entity,"service":"turn_on"})
        self.assertEqual(response.status,400)
        token=await self.proof()
        self.fixture.fixture.epoch+=1
        response=await self.post("confirm",{"zone":self.zone,"entity":self.entity,"receipt":token,"confirmed":True})
        self.assertEqual(response.status,403)
        self.assertEqual(self.fixture.calls,[])

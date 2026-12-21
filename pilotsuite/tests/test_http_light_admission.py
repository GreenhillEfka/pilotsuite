"""Actual aiohttp.Request shape with injected Core authentication (no server)."""
from dataclasses import replace
import importlib
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import make_mocked_request

package=types.ModuleType("ps_http_light_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components"/"pilotsuite_single_action")]
sys.modules[package.__name__]=package
models=types.ModuleType("homeassistant.auth.models")
models.TOKEN_TYPE_NORMAL="normal"
http_const=types.ModuleType("homeassistant.components.http.const")
http_const.KEY_HASS_REFRESH_TOKEN_ID="fixture_refresh"
http_const.KEY_HASS_USER="fixture_user"
http=types.ModuleType("homeassistant.helpers.http")
http.KEY_AUTHENTICATED="fixture_auth"
http.KEY_HASS=web.AppKey("fixture_hass",object)
with patch.dict(sys.modules,{mod.__name__:mod for mod in (models,http_const,http)}):
    native=importlib.import_module(package.__name__+".http_light_admission")


class AdmissionTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        D=types.SimpleNamespace
        self.user=D(id="actor",is_active=True,system_generated=False)
        self.token=D(id="refresh",user=self.user,token_type="normal",expire_at=1e12)
        self.calls=[]
        self.valid=True
        def validate(raw):
            self.calls.append("validate")
            return self.token if self.valid and raw=="credential" else None
        async def lookup(actor):
            self.calls.append("user")
            return self.user if actor==self.user.id else None
        self.hass=D(auth=D(async_validate_access_token=validate,async_get_user=lookup,
                           async_validate_refresh_token=lambda *a:self.calls.append("refresh")))

    def request(self,*,url="/fixture",header="Bearer credential",authenticated=True):
        app=web.Application()
        app[http.KEY_HASS]=self.hass
        request=make_mocked_request("POST",url,{"Authorization":header},app=app).clone(remote="127.0.0.1")
        request[http.KEY_AUTHENTICATED]=authenticated
        request[http_const.KEY_HASS_USER]=self.user
        request[http_const.KEY_HASS_REFRESH_TOKEN_ID]=self.token.id
        return request

    async def test_native_middleware_and_token_are_independently_rechecked(self):
        actor=await native.current_http_principal(self.hass,self.request())
        self.assertEqual((actor.owner,actor.refresh,actor.remote),("actor","refresh","127.0.0.1"))
        self.assertEqual(self.calls,["validate","refresh","user","validate","refresh"])
        self.assertIsNone(await native.current_http_principal(self.hass,{"actor":"actor"}))
        self.assertIsNone(await native.current_http_principal(self.hass,self.request(authenticated=False)))
        self.assertIsNone(await native.current_http_principal(self.hass,self.request(url="/fixture?authSig=marked")))
        self.assertIsNone(await native.current_http_principal(self.hass,self.request(header="Bearer different")))

    async def test_unmatched_context_or_system_identity_are_refused(self):
        request=self.request()
        request[http_const.KEY_HASS_REFRESH_TOKEN_ID]="not_native"
        self.assertIsNone(await native.current_http_principal(self.hass,request))
        self.user.system_generated=True
        self.assertIsNone(await native.current_http_principal(self.hass,self.request()))
        self.user.system_generated=False
        self.token.token_type="long_lived_access_token"
        self.assertIsNone(await native.current_http_principal(self.hass,self.request()))

    async def test_mid_request_revocation_refused(self):
        async def lookup(_):
            self.valid=False
            return self.user
        self.hass.auth.async_get_user=lookup
        self.assertIsNone(await native.current_http_principal(self.hass,self.request()))

    async def test_preview_exact_scope_and_one_use_after_drift(self):
        actor=await native.current_http_principal(self.hass,self.request())
        binding=native.LightIntent("binary_sensor.zone","light.desk","reg","rev","turn_on","off",
                                   "2026-12-21T09:00:00+00:00")
        now=0
        book=native.HttpLightPreviews(clock=lambda:now)
        receipt=book.issue(actor,binding)
        wrong=replace(actor,credential_mark=b"x"*32)
        self.assertIsNone(book.consume(wrong,receipt,current=binding,confirmed=True))
        self.assertIsNone(book.consume(actor,receipt,current=replace(binding,binding_revision="stale"),confirmed=True))
        self.assertIsNone(book.consume(actor,receipt,current=binding,confirmed=True))
        receipt=book.issue(actor,binding)
        self.assertEqual(book.consume(actor,receipt,current=binding,confirmed=True),binding)
        self.assertIsNone(book.consume(actor,receipt,current=binding,confirmed=True))
        receipt=book.issue(actor,binding)
        now=10
        self.assertIsNone(book.consume(actor,receipt,current=binding,confirmed=True))
        self.assertIsNone(book.issue(actor,replace(binding,entity="switch.shall_not")))

"""Swagger sits behind the normal Ingress guard, including its static assets."""
import tempfile
import unittest
from pathlib import Path

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings


class SwaggerTests(unittest.IsolatedAsyncioTestCase):
    async def test_native_app_serves_verified_read_schema_without_new_authority(self):
        for allowed in (False,True):
            with tempfile.TemporaryDirectory() as location:
                root=Path(location)
                app=create_app(Settings(data_dir=root,options_path=root/"options.json",supervisor_token="",
                    refresh_interval_seconds=3600,ingress_allowed_peers=("127.0.0.1",) if allowed else ()))
                async with TestClient(TestServer(app)) as client:
                    for url in ("/swagger","/openapi.json","/swagger-init.js","/swagger-assets/swagger-ui-bundle.js"):
                        response=await client.get(url)
                        self.assertEqual(response.status,200 if allowed else 403)
                        if allowed:
                            self.assertIn("script-src 'self'",response.headers["Content-Security-Policy"])
                            self.assertNotIn("unsafe-inline",response.headers["Content-Security-Policy"])
                    if not allowed:
                        continue
                    schema=await (await client.get("/openapi.json")).json()
                    registry={(r.resource.canonical,r.method.lower()) for r in app.router.routes()
                              if r.resource.canonical.startswith("/api/") and r.method in
                              {"GET","POST","PUT","PATCH","DELETE"}}
                    actual={(path,method) for path,ops in schema["paths"].items() for method in ops
                            if path.startswith("/api/")}
                    self.assertEqual(actual,registry)
                    recipes={path for path,ops in schema["paths"].items()
                             if ops.get("get",{}).get("x-pilotsuite-try") is True}
                    self.assertEqual(recipes,{"/health","/health/ready","/version","/api/v1/status",
                                              "/api/v1/architecture","/api/v1/moods","/api/v1/suggestions"})
                    self.assertFalse(any(op["x-pilotsuite-try"] for ops in schema["paths"].values()
                                         for method,op in ops.items() if method!="get"))
                    guarded=schema["paths"]["/api/v1/transactions/{plan_id}/apply"]["post"]
                    self.assertIn("409",guarded["description"])
                    self.assertEqual(guarded["parameters"][0]["name"],"plan_id")
                    self.assertNotIn("requestBody",guarded)
                    self.assertEqual(schema["servers"],[{"url":"."}])
                    self.assertEqual((await client.post("/swagger")).status,405)
                    self.assertEqual((await client.get("/swagger-assets/oauth2-redirect.html")).status,404)

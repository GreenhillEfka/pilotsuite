import asyncio, json, types, unittest
from unittest.mock import patch,AsyncMock
from multidict import CIMultiDict
from pilotsuite import hermes_catalog_api as authority
from pilotsuite import app_host_session_api as M
A='a'*32;B='b'*32
class Proof(unittest.IsolatedAsyncioTestCase):
 def setUp(self):
  self.routes={};self.settings=types.SimpleNamespace(canonical_build=True,supervisor_token='fixture')
  self.app=types.SimpleNamespace(router=types.SimpleNamespace(add_post=lambda path,fn:self.routes.setdefault(path,fn)))
  M.register_app_host_session(self.app,self.settings);self.probe=self.routes[M.PATH]
 def req(self,headers=None,**change):
  return types.SimpleNamespace(**(dict(method='POST',path=M.PATH,query={},can_read_body=False,headers=CIMultiDict(headers if headers is not None else [(M.EXPECTED_ACTOR,A),('Sec-Fetch-Site','same-origin')]),transport=types.SimpleNamespace(is_closing=lambda:False))|change))
 async def check(self,req,status,word='unavailable'):
  result=await self.probe(req);self.assertEqual(result.status,status);self.assertEqual(json.loads(result.body),{'status':word});self.assertEqual(result.headers['Cache-Control'],'no-store')
 async def test_exact(self):
  with patch.object(authority,'ingress_actor',return_value=A),patch.object(authority,'verify_admin',new_callable=AsyncMock,return_value=True) as verify:
   await self.check(self.req(),200,'available');verify.assert_awaited_once_with('fixture',A,native_panel=False)
 async def test_reject(self):
  with patch.object(authority,'ingress_actor',return_value=A),patch.object(authority,'verify_admin',new_callable=AsyncMock) as verify:
   for req in [self.req([]),self.req([(M.EXPECTED_ACTOR,A),(M.EXPECTED_ACTOR,A)]),self.req([(M.EXPECTED_ACTOR,B)]),self.req([(M.EXPECTED_ACTOR,'bad')]),self.req(query={'x':'y'}),self.req(can_read_body=True),self.req(method='GET'),self.req(path='/wrong'),self.req([(M.EXPECTED_ACTOR,A),('Sec-Fetch-Site','cross-site')]),self.req([(M.EXPECTED_ACTOR,A),('Sec-Fetch-Site','same-origin'),('Sec-Fetch-Site','same-origin')]),self.req([(M.EXPECTED_ACTOR,A),('X-PilotSuite-Open-Native','1')]),self.req(transport=None)]:
    await self.check(req,403)
   verify.assert_not_awaited()
 async def test_revoke(self):
  with patch.object(authority,'ingress_actor',return_value=A),patch.object(authority,'verify_admin',new_callable=AsyncMock,return_value=False):
   await self.check(self.req(),403)
  with patch.object(authority,'ingress_actor',side_effect=[A,A,B]),patch.object(authority,'verify_admin',new_callable=AsyncMock,return_value=True):
   await self.check(self.req(),403)
 async def test_lock(self):
  entered=asyncio.Event();release=asyncio.Event()
  async def verify(*a,**kw):entered.set();await release.wait();return True
  with patch.object(authority,'ingress_actor',return_value=A),patch.object(authority,'verify_admin',side_effect=verify) as V:
   first=asyncio.create_task(self.check(self.req(),200,'available'));await entered.wait()
   await self.check(self.req(),429);release.set();await first;self.assertEqual(V.await_count,1)
 async def test_noncanonical(self):
  routes={};app=types.SimpleNamespace(router=types.SimpleNamespace(add_post=lambda path,fn:routes.setdefault(path,fn)))
  M.register_app_host_session(app,types.SimpleNamespace(canonical_build=False));self.assertEqual(routes,{})

class SupportedDirectHostContract(unittest.TestCase):
 def test_manifest_documentation_and_direct_session_use_same_admitted_pair(self):
  from pathlib import Path
  import re
  root=Path(__file__).resolve().parents[2]
  source=(root/'pilotsuite/pilotsuite/web/workspace.js').read_text(encoding='utf-8')
  manifest=(root/'pilotsuite/config.yaml').read_text(encoding='utf-8')
  docs=(root/'pilotsuite/DOCS.md').read_text(encoding='utf-8')
  self.assertEqual(re.findall(r"directStockCoreVersion='([^']+)'",source),[authority.CORE_VERSION])
  self.assertEqual(re.findall(r"directStockSupervisorVersion='([^']+)'",source),[authority.SUPERVISOR_VERSION])
  self.assertEqual(re.findall(r'^homeassistant: ([^\s]+)$',manifest,re.M),[authority.CORE_VERSION])
  self.assertIn('Core '+authority.CORE_VERSION,docs);self.assertIn('Supervisor '+authority.SUPERVISOR_VERSION,docs)
  self.assertIn('** zugelassen. Die tatsächliche durchgängige HAOS-/Ingress-Abnahme ist noch offen',docs)

class Registration(unittest.IsolatedAsyncioTestCase):
 async def test_exact_product_route_registration(self):
  import tempfile
  from pathlib import Path
  from pilotsuite.app import create_app
  from pilotsuite.core.settings import Settings
  with tempfile.TemporaryDirectory() as directory:
   root=Path(directory)
   settings=Settings(data_dir=root,options_path=root/'options.json',supervisor_token='',canonical_build=True)
   app=create_app(settings)
   route=[r for r in app.router.routes() if r.resource.canonical==M.PATH]
   self.assertEqual([(r.method,r.resource.canonical) for r in route],[('POST',M.PATH)])
   from dataclasses import replace
   ordinary=create_app(replace(settings,canonical_build=False))
   self.assertFalse(any(r.resource.canonical==M.PATH for r in ordinary.router.routes()))

 async def test_actual_aiohttp_bodyless_route(self):
  from aiohttp import web
  from aiohttp.test_utils import TestClient,TestServer
  app=web.Application()
  M.register_app_host_session(app,types.SimpleNamespace(canonical_build=True,supervisor_token='fixture'))
  client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
  headers={M.EXPECTED_ACTOR:A,'Sec-Fetch-Site':'same-origin'}
  with patch.object(authority,'ingress_actor',return_value=A),patch.object(authority,'verify_admin',new_callable=AsyncMock,return_value=True) as verify:
   for path,extra in [(M.PATH,{'json':{'actor':A}}),(M.PATH+'?a=1',{}),(M.PATH,{'headers':{**headers,'X-PilotSuite-Session-Handoff':'1'}}),(M.PATH,{'headers':{**headers,'X-PilotSuite-Host-Actor':A}})]:
    response=await client.post(path,**({'headers':headers}|extra));self.assertEqual(response.status,403);self.assertEqual(await response.json(),{'status':'unavailable'})
   verify.assert_not_awaited()
   response=await client.post(M.PATH,headers=headers)
   self.assertEqual(response.status,200);self.assertEqual(await response.json(),{'status':'available'});self.assertEqual(response.headers['Cache-Control'],'no-store')
   verify.assert_awaited_once_with('fixture',A,native_panel=False)

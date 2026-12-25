import ast,asyncio,unittest
from pathlib import Path
from types import SimpleNamespace as N
from unittest.mock import patch,AsyncMock
from aiohttp import web
from multidict import CIMultiDict
import pilotsuite.app as app
from pilotsuite import hermes_catalog_api as authority

class Transport:
    def __init__(self,peer):self.peer=peer;self.closed=False
    def get_extra_info(self,k):return (self.peer,4321)
    def is_closing(self):return self.closed

class IngressOwnerRead(unittest.IsolatedAsyncioTestCase):
    async def test_exact_owner_gate_before_after_one_existing_read(self):
        expected={'good':(200,2,1),'missing':(403,0,0),'foreign-peer':(403,0,0),'duplicate':(403,0,0),'reader':(403,0,0),'cross-site':(403,0,0),'denied-first':(403,1,0),'denied-late':(403,2,1),'changed-actor':(403,1,1),'disconnect':(403,1,1),'changed-settings':(403,1,1),'missing-token':(403,0,0),'duplicate-fetch-site':(403,0,0),'lab':(200,0,1)}
        for mode,wanted in expected.items():
            with self.subTest(mode=mode):
                peer=authority.PEER;actor='a'*32;settings=N(canonical_build=True,supervisor_token='fixture',ingress_allowed_peers=(peer,),ha_ws_url='ws://supervisor/core/websocket')
                req=N(app={app.SERVICE_KEY:N(settings=settings)},remote=peer,transport=Transport(peer),headers=CIMultiDict({'X-Remote-User-Id':actor,'X-Remote-User-Groups':'system-admin','Sec-Fetch-Site':'same-origin'}));auth=[];reads=[]
                if mode=='missing':req.headers.pop('X-Remote-User-Id')
                if mode=='foreign-peer':req.remote='127.0.0.1';req.transport.peer='127.0.0.1'
                if mode=='duplicate':req.headers.add('X-Remote-User-Id',actor)
                if mode=='reader':req.headers['X-Remote-User-Groups']='system-users'
                if mode=='cross-site':req.headers['Sec-Fetch-Site']='cross-site'
                if mode=='missing-token':settings.supervisor_token=''
                if mode=='duplicate-fetch-site':req.headers.add('Sec-Fetch-Site','same-origin')
                if mode=='lab':settings.supervisor_token='';settings.canonical_build=False
                async def verify(token,actor):
                    auth.append(actor);return not (mode=='denied-first' or mode=='denied-late' and len(auth)==2)
                async def reader(req):
                    reads.append(1)
                    if mode=='changed-actor':req.headers['X-Remote-User-Id']='b'*32
                    if mode=='disconnect':req.transport.closed=True
                    if mode=='changed-settings':req.app[app.SERVICE_KEY].settings=N(**vars(settings))
                    return web.json_response({'source_status':'current','total':1})
                with patch.object(authority,'verify_admin',side_effect=verify):
                    result=await getattr(app,'_ingress_owner_direct_read',lambda req,reader:reader(req))(req,reader)
                self.assertEqual((result.status,len(auth),len(reads)),wanted)
                if result.status!=200:self.assertNotIn('current',result.text)
    def test_existing_routes_use_exact_owner_wrappers(self):
        tree=ast.parse(Path(app.__file__).read_text());found={}
        for n in ast.walk(tree):
            if isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and n.func.attr in ('add_get','add_post') and len(n.args)>=2 and isinstance(n.args[0],ast.Constant) and isinstance(n.args[1],ast.Name):found[n.args[0].value]=n.args[1].id
        self.assertEqual(found['/api/v1/habitus-inventory'],'_owner_habitus_inventory')
        self.assertEqual(found['/api/v1/zones/{zone_id}/history'],'_owner_history_view')

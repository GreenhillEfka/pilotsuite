"""Actual local TLS fake provider and staged route. Never real Hermes or HA."""
import json
from pathlib import Path
import ssl
import subprocess
from uuid import uuid4
from tempfile import TemporaryDirectory
from time import monotonic
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock,patch
from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer

from pilotsuite import hermes_manual_api as api
from pilotsuite import hermes_catalog_api as catalog
from pilotsuite.core.hermes_manual_chat import BoundManualTransport,run_manual_chat
from pilotsuite.core.hermes_catalog_tls import catalogue_tls_context

ACTOR='a'*32
KEY='local-fixture-hermes-key-1234'
MODEL='fixture-agent'
BODY={'model':MODEL,'text':'Explain a synthetic pattern','confirmed_agent':True}
HEADERS={'X-PilotSuite-Chat':'1','Sec-Fetch-Site':'same-origin'}

class ManualTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        temp=TemporaryDirectory();self.addCleanup(temp.cleanup);p=Path(temp.name)
        ca,ca_key,cert,key,csr,ext=[p/n for n in ('ca.pem','ca-key.pem','cert.pem','key.pem','leaf.csr','ext')]
        def openssl(*args):subprocess.run(['openssl',*args],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Manual Fixture CA',
            '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout',str(ca_key),'-out',str(ca))
        openssl('req','-new','-newkey','rsa:2048','-nodes','-subj','/CN=localhost','-keyout',str(key),'-out',str(csr))
        ext.write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost\n')
        openssl('x509','-req','-in',str(csr),'-CA',str(ca),'-CAkey',str(ca_key),'-CAcreateserial','-days','1','-extfile',str(ext),'-out',str(cert))
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(cert,key)
        self.ca=ca.read_text();self.requests=[];self.mode='normal';self.allowed=True
        self.options=p/'options.json';self.settings=SimpleNamespace(canonical_build=True,options_path=self.options,
            ingress_allowed_peers=(catalog.PEER,),supervisor_token='fixture-supervisor',ha_ws_url='ws://supervisor/core/websocket')
        self.original={'styx_hermes_catalog_key':KEY,'styx_hermes_catalog_ca':self.ca,
            'styx_hermes_manual_enabled':True,'styx_hermes_manual_profile':MODEL}
        self.options.write_text(json.dumps(self.original));self.expiry=monotonic()+55
        async def handler(request):
            self.requests.append((request.method,request.path,request.headers.get('Authorization'),
                await request.json() if request.method=='POST' else None))
            if request.path=='/v1/models':
                if self.mode=='change-config':self.options.write_text(json.dumps(self.original|{'styx_hermes_manual_enabled':False}))
                return web.json_response({'object':'list','data':[{'id':MODEL}]})
            if self.mode=='revoke':self.allowed=False
            if self.mode=='redirect':raise web.HTTPFound('/other')
            if self.mode=='oversize':return web.Response(body=b'x'*70000,content_type='application/json')
            message={'role':'assistant','content':'Synthetic answer'}
            if self.mode=='tool':message['tool_calls']=[{'type':'function','function':{'name':'bad'}}]
            return web.json_response({'object':'chat.completion','model':'other' if self.mode=='wrong-model' else MODEL,
                'choices':[{'index':0,'finish_reason':'stop','message':message}]})
        fake=web.Application();fake.router.add_get('/v1/models',handler);fake.router.add_post('/v1/chat/completions',handler);fake.router.add_get('/other',handler)
        runner=web.AppRunner(fake);await runner.setup();self.addAsyncCleanup(runner.cleanup)
        site=web.TCPSite(runner,'127.0.0.1',0,ssl_context=tls);await site.start()
        self.origin=f'https://localhost:{site._server.sockets[0].getsockname()[1]}'
        self.transport=BoundManualTransport(approved_origin=self.origin,tls_context=catalogue_tls_context(self.ca))
        async def authority(_request,actor,revision):
            return api.ManualAuthority(actor,'exact-fixture-session','human_admin',api.SCOPE,revision,self.expiry) if self.allowed else None
        self.authority=authority
        app=web.Application();api.register_hermes_manual_chat(app,self.settings,session_authority=authority)
        self.client=TestClient(TestServer(app));await self.client.start_server();self.addAsyncCleanup(self.client.close)

    async def post(self,body=BODY,headers=HEADERS):
        return await self.client.post(api.PATH,json={'request_id':uuid4().hex,**body},headers=headers)
    def patches(self):
        return patch.multiple(api,MANUAL_CHAT_READY=True,DEFAULT_HERMES_BASE=self.origin,fixed_manual_transport=lambda _:self.transport)

    async def test_default_gate_no_provider(self):
        with patch.object(catalog,'ingress_actor',return_value=ACTOR):
            result=await self.post()
            self.assertEqual(await result.json(),{'status':'session_unverified'})
            self.assertEqual(self.requests,[])

    async def test_exact_prompt_and_no_fallback(self):
        with self.patches(),patch.object(catalog,'ingress_actor',return_value=ACTOR),patch.object(catalog,'verify_admin',new=AsyncMock(return_value=True)):
            for bad in (BODY|{'confirmed_agent':False},BODY|{'model':'other'},BODY|{'tools':[]},BODY|{'text':KEY},BODY|{'text':'x'*4001}):
                answer=await self.post(bad)
                self.assertNotEqual((await answer.json()).get('status'),'answered')
            self.assertEqual(self.requests,[])
            receipt='a'*32
            answer=await self.post(BODY|{'request_id':receipt})
            self.assertEqual(await answer.json(),{'status':'answered','provider':'hermes_agent','model':MODEL,
                'text':'Synthetic answer','agent_side_effects_unknown':True})
            self.assertEqual(self.requests,[('GET','/v1/models','Bearer '+KEY,None),
                ('POST','/v1/chat/completions','Bearer '+KEY,{'model':MODEL,'messages':[{'role':'user','content':BODY['text']}],
                    'stream':False,'max_tokens':512})])
            self.assertNotIn(KEY,await answer.text())
            replay=await self.post(BODY|{'request_id':receipt})
            self.assertEqual((await replay.json())['status'],'request_already_used')
            self.assertEqual(len(self.requests),2)

    async def test_config_revocation_and_response_rejection(self):
        with self.patches(),patch.object(catalog,'ingress_actor',return_value=ACTOR),patch.object(catalog,'verify_admin',new=AsyncMock(return_value=True)):
            for mode,wanted,count in [('change-config','authority_unavailable',1),('revoke','authority_unavailable',2),
                    ('tool','outcome_unconfirmed',2),('wrong-model','outcome_unconfirmed',2),('redirect','outcome_unconfirmed',2),
                    ('oversize','outcome_unconfirmed',2)]:
                self.mode=mode;self.allowed=True;self.requests.clear();self.options.write_text(json.dumps(self.original))
                answer=await self.post()
                self.assertEqual((await answer.json())['status'],wanted,mode)
                self.assertEqual(len(self.requests),count,mode)
                self.assertNotIn('Synthetic answer',await answer.text())
            self.allowed=False;self.requests.clear()
            answer=await self.post();self.assertEqual((await answer.json())['status'],'authority_unavailable')
            self.assertEqual(self.requests,[])

    async def test_certificate_and_hostname_before_any_provider(self):
        async def allowed():return True
        for origin,context in [(self.origin,ssl.create_default_context()),(self.origin.replace('localhost','127.0.0.1'),catalogue_tls_context(self.ca))]:
            adapter=BoundManualTransport(approved_origin=origin,tls_context=context)
            answer=await run_manual_chat(origin=origin,model=MODEL,key=KEY,text=BODY['text'],transport=adapter,current=allowed)
            self.assertEqual(answer,{'status':'tls_untrusted'})
        self.assertEqual(self.requests,[])

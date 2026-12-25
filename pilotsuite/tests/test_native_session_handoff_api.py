"""Bound the fixed native panel discovery and deliberate ingress route."""
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch
from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer
from pilotsuite import hermes_catalog_api as authority
from pilotsuite import native_session_handoff_api as api

ACTOR='a'*32
TOKEN='synthetic-ingress-token'
ROW={'id':ACTOR,'is_active':True,'system_generated':False,'is_owner':False,'group_ids':['system-admin']}
PANEL={'url_path':'pilotsuite-zone','component_name':'custom','title':'PilotSuite',
       'require_admin':True,'default_visible':True,'show_in_sidebar':True,'config':{'pilotsuite_control_protocol':3,
       '_panel_custom':{'name':'ps-zone-action','module_url':'/pilotsuite-single-action/zone-v27.js',
                        'embed_iframe':False,'trust_external':False}}}

class Handoff(IsolatedAsyncioTestCase):
    async def test_fixed_core_protocol_and_revocation(self):
        calls=[]; panels={'pilotsuite-zone':PANEL}; revoked=False
        async def info(request):
            calls.append('info');return web.json_response({'result':'ok','data':{'supervisor':'2026.12.4','homeassistant':'2026.12.3'}})
        async def core(request):
            socket=web.WebSocketResponse();await socket.prepare(request)
            await socket.send_json({'type':'auth_required','ha_version':'2026.12.3'})
            calls.append(await socket.receive_json());await socket.send_json({'type':'auth_ok','ha_version':'2026.12.3'})
            async for message in socket:
                req=message.json();calls.append(req)
                result=panels if req['id']==2 else [ROW|{'is_active':not revoked or req['id']==1}]
                await socket.send_json({'id':req['id'],'type':'result','success':True,'result':result})
            return socket
        app=web.Application();app.router.add_get('/info',info);app.router.add_get('/core/websocket',core)
        server=TestServer(app);await server.start_server();self.addAsyncCleanup(server.close)
        with patch.object(authority,'INFO',str(server.make_url('/info'))),patch.object(authority,'CORE',str(server.make_url('/core/websocket')).replace('http:','ws:')):
            self.assertTrue(await authority.verify_admin(TOKEN,ACTOR,native_panel=True))
            self.assertEqual(calls,['info',{'type':'auth','access_token':TOKEN},{'id':1,'type':'config/auth/list'},
                                    {'id':2,'type':'get_panels'},{'id':3,'type':'config/auth/list'}])
            revoked=True;self.assertFalse(await authority.verify_admin(TOKEN,ACTOR,native_panel=True))
            revoked=False;panels={'pilotsuite-zone':PANEL|{'title':None,'require_admin':False,'default_visible':False,'show_in_sidebar':False}}
            self.assertFalse(await authority.verify_admin(TOKEN,ACTOR,native_panel=True))
            panels={};calls.clear();self.assertFalse(await authority.verify_admin(TOKEN,ACTOR,native_panel=True))
            self.assertEqual(calls[-1],{'id':2,'type':'get_panels'})
    def test_exact_native_descriptor_only(self):
        self.assertTrue(authority.confirmed_native_panel({'pilotsuite-zone':PANEL}))
        for changed in [PANEL|{'title':None,'require_admin':False,'default_visible':False,'show_in_sidebar':False},
                        PANEL|{'show_in_sidebar':False},PANEL|{'default_visible':False},PANEL|{'require_admin':False},
                        PANEL|{'title':'Companion'},PANEL|{'url_path':'/wrong'},PANEL|{'component_name':'iframe'},PANEL|{'config':{'pilotsuite_control_protocol':2}},
                        PANEL|{'config':PANEL['config']|{'_panel_custom':PANEL['config']['_panel_custom']|{'trust_external':True}}}]:
            self.assertFalse(authority.confirmed_native_panel({'pilotsuite-zone':changed}))
    async def test_actual_handler_returns_only_availability(self):
        settings=SimpleNamespace(canonical_build=True,supervisor_token=TOKEN)
        app=web.Application();api.register_native_session_handoff(app,settings)
        client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
        headers={'X-PilotSuite-Session-Handoff':'1','Sec-Fetch-Site':'same-origin'}
        with patch.object(authority,'ingress_actor',return_value=None),patch.object(authority,'verify_admin',new_callable=AsyncMock) as verify:
            self.assertEqual((await client.post(api.PATH,headers=headers)).status,403);verify.assert_not_awaited()
        with patch.object(authority,'ingress_actor',return_value=ACTOR),patch.object(authority,'verify_admin',new_callable=AsyncMock) as verify:
            for kwargs in ({},{'headers':headers,'json':{'path':'/other'}},{'headers':headers|{'Sec-Fetch-Site':'cross-site'}}):
                self.assertEqual((await client.post(api.PATH,**kwargs)).status,403)
            verify.assert_not_awaited()
            self.assertEqual((await client.post(api.PATH+'?a=1',headers=headers)).status,403)
            verify.return_value=False
            response=await client.post(api.PATH,headers=headers);self.assertEqual(response.status,403);self.assertEqual(await response.json(),{'status':'unavailable'})
            verify.return_value=True
            response=await client.post(api.PATH,headers=headers);self.assertEqual(await response.json(),{'status':'available'})
            verify.assert_awaited_with(TOKEN,ACTOR,native_panel=True)
            self.assertEqual(response.headers['Cache-Control'],'no-store')
    async def test_stale_native_open_headers_never_authorize_parent_redirect(self):
        settings=SimpleNamespace(canonical_build=True,supervisor_token=TOKEN)
        app=web.Application();api.register_native_session_handoff(app,settings)
        client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
        base={'X-PilotSuite-Session-Handoff':'1','Sec-Fetch-Site':'same-origin'}
        opening={'X-PilotSuite-Open-Native':'1','X-PilotSuite-Host-Actor':ACTOR}
        with patch.object(authority,'ingress_actor',return_value=ACTOR),patch.object(authority,'verify_admin',new_callable=AsyncMock) as verify:
            verify.return_value=True
            for extra in ({'X-PilotSuite-Open-Native':'1'},{'X-PilotSuite-Host-Actor':ACTOR},
                          opening|{'X-PilotSuite-Host-Actor':'b'*32},opening|{'X-PilotSuite-Host-Actor':'invalid'},
                          opening|{'X-PilotSuite-Open-Native':'false'},
                          [*opening.items(),('X-PilotSuite-Host-Actor',ACTOR)],
                          [*opening.items(),('X-PilotSuite-Open-Native','1')],
                          {'X-PilotSuite-Open-Native':''},{'X-PilotSuite-Host-Actor':''},
                          opening):
                # Exact Alpha141 paired headers previously returned available.
                # A stale frontend must receive no positive opening receipt,
                # even if the underlying actor is still an authorized admin.
                response=await client.post(api.PATH,headers=[*base.items(),*(extra.items() if isinstance(extra,dict) else extra)])
                self.assertEqual(response.status,403);self.assertEqual(await response.json(),{'status':'unavailable'})
                self.assertEqual(response.headers['Cache-Control'],'no-store')
            verify.assert_not_awaited()
            # New Alpha142 diagnostic-only request still works; it reports
            # availability, not login or permission to navigate the host.
            response=await client.post(api.PATH,headers=base)
            self.assertEqual(response.status,200);self.assertEqual(await response.json(),{'status':'available'})
            verify.assert_awaited_once_with(TOKEN,ACTOR,native_panel=True)
            verify.return_value=False
            self.assertEqual((await client.post(api.PATH,headers=base)).status,403)
        with patch.object(authority,'ingress_actor',side_effect=[ACTOR,'b'*32]),patch.object(authority,'verify_admin',new_callable=AsyncMock,return_value=True):
            self.assertEqual((await client.post(api.PATH,headers=base)).status,403)

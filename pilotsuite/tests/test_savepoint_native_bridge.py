"""Dormant contract uses actual peer/forwarded-user and fixed Core proof."""
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

from aiohttp import web
from aiohttp.test_utils import TestServer
from multidict import CIMultiDict

from pilotsuite import hermes_catalog_api as authority
from pilotsuite.savepoint_native_bridge import actor_bound_summary, EXPECTED_ACTOR

ACTOR='a'*32
OTHER='b'*32
TOKEN='synthetic-supervisor-token'
ROW={'id':ACTOR,'is_active':True,'system_generated':False,'is_owner':False,'group_ids':['system-admin']}
POINT={'valid':True,'scope':'pilotsuite_zone_configuration','created_at':'2026-12-21T18:00:00+00:00','label':'private','id':'private'}


class Bridge(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.calls=[];self.row=ROW.copy()
        async def info(_):
            self.calls.append('info');return web.json_response({'result':'ok','data':{'supervisor':'2026.12.4','homeassistant':'2026.12.3'}})
        async def core(request):
            socket=web.WebSocketResponse();await socket.prepare(request)
            await socket.send_json({'type':'auth_required','ha_version':'2026.12.3'})
            self.assertEqual(await socket.receive_json(),{'type':'auth','access_token':TOKEN})
            await socket.send_json({'type':'auth_ok','ha_version':'2026.12.3'})
            async for message in socket:
                req=message.json();self.calls.append(req)
                self.assertEqual(req,{'id':1,'type':'config/auth/list'})
                await socket.send_json({'id':1,'type':'result','success':True,'result':[self.row]})
            return socket
        app=web.Application();app.router.add_get('/info',info);app.router.add_get('/core/websocket',core)
        server=TestServer(app);await server.start_server();self.addAsyncCleanup(server.close)
        for name,value in [('INFO',str(server.make_url('/info'))),('CORE',str(server.make_url('/core/websocket')).replace('http:','ws:'))]:
            edit=patch.object(authority,name,value);edit.start();self.addCleanup(edit.stop)
        self.settings=SimpleNamespace(canonical_build=True,ingress_allowed_peers=(authority.PEER,),supervisor_token=TOKEN,ha_ws_url='ws://supervisor/core/websocket')
        self.peer=authority.PEER;self.closing=False
        self.read=AsyncMock(return_value=[POINT])

    def request(self,expected=ACTOR,forwarded=ACTOR,**kwargs):
        headers=CIMultiDict({EXPECTED_ACTOR:expected,'X-Remote-User-Id':forwarded,'X-Remote-User-Groups':'system-admin','Sec-Fetch-Site':'same-origin'})
        transport=SimpleNamespace(get_extra_info=lambda key:(self.peer,43210) if key=='peername' else None,is_closing=lambda:self.closing)
        return SimpleNamespace(headers=headers,transport=transport,remote=authority.PEER,method='GET',path='/api/v1/maintenance/savepoint-summary',query={},can_read_body=False,**kwargs)

    async def test_bound_actual_authority_protocol_and_only_aggregate(self):
        value=await actor_bound_summary(self.request(),self.settings,self.read)
        self.assertEqual(value,{'status':'available','count':1,'unreadable_count':0,'latest_at':'2026-12-21T18:00:00+00:00','actor_bound':True})
        self.read.assert_awaited_once()
        self.assertEqual(self.calls,['info',{'id':1,'type':'config/auth/list'},'info',{'id':1,'type':'config/auth/list'}])

    async def test_foreign_cookie_missing_actor_header_duplicate_peer_revoked_denied(self):
        bad=[self.request(expected=OTHER),self.request(forwarded=OTHER),self.request(expected='wrong'),self.request()]
        bad[-1].headers.popall('X-Remote-User-Id')
        req=self.request();req.headers.add(EXPECTED_ACTOR,ACTOR);bad.append(req)
        req=self.request();req.headers.add('X-Remote-User-Id',ACTOR);bad.append(req)
        req=self.request();req.headers['Sec-Fetch-Site']='cross-site';bad.append(req)
        req=self.request();req.method='POST';bad.append(req)
        req=self.request();req.path='/api/v1/maintenance';bad.append(req)
        req=self.request();req.query={'other':'1'};bad.append(req)
        req=self.request();req.can_read_body=True;bad.append(req)
        for req in bad:
            self.assertEqual(await actor_bound_summary(req,self.settings,self.read),{'status':'unavailable'})
        self.peer='127.0.0.1'
        self.assertEqual(await actor_bound_summary(self.request(),self.settings,self.read),{'status':'unavailable'})
        self.assertEqual(self.calls,[]);self.read.assert_not_awaited()
        self.peer=authority.PEER;self.row={**ROW,'is_active':False}
        self.assertEqual(await actor_bound_summary(self.request(),self.settings,self.read),{'status':'unavailable'})
        self.read.assert_not_awaited()
        self.row={**ROW,'group_ids':['system-users']}
        self.assertEqual(await actor_bound_summary(self.request(),self.settings,self.read),{'status':'unavailable'})
        self.read.assert_not_awaited()

    async def test_lost_session_revocation_after_read_and_malformed_aggregate(self):
        async def revoked():self.row={**ROW,'is_active':False};return [POINT]
        self.assertEqual(await actor_bound_summary(self.request(),self.settings,revoked),{'status':'unavailable'})
        self.row=ROW.copy()
        async def disconnected():self.closing=True;return [POINT]
        self.assertEqual(await actor_bound_summary(self.request(),self.settings,disconnected),{'status':'unavailable'})
        self.closing=False
        self.assertEqual(await actor_bound_summary(self.request(),self.settings,AsyncMock(return_value=[POINT]*65)),{'status':'unavailable'})

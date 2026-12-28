"""Authenticated route contract: disposable app, mocked HA and catalogue peers."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from multidict import CIMultiDict
from pilotsuite import hermes_catalog_api as api
from pilotsuite.core.hermes_models_contract import DEFAULT_HERMES_BASE

ACTOR='a'*32
KEY='local-fixture-hermes-key-1234'
TOKEN='local-fixture-supervisor-token'


class Authority(IsolatedAsyncioTestCase):
    def setUp(self):
        folder=TemporaryDirectory();self.addCleanup(folder.cleanup)
        options=Path(folder.name)/'options.json';options.write_text(json.dumps({'styx_hermes_catalog_key':KEY}))
        self.settings=SimpleNamespace(canonical_build=True,ingress_allowed_peers=(api.PEER,),
                                      supervisor_token=TOKEN,ha_ws_url='ws://supervisor/core/websocket',options_path=options)
        self.headers=CIMultiDict({'X-Remote-User-Id':ACTOR,'X-Remote-User-Groups':'system-admin'})
        self.request=SimpleNamespace(remote=api.PEER,headers=self.headers,
                     transport=SimpleNamespace(get_extra_info=lambda key:(api.PEER,12345)))

    def test_pinned_peer_and_exact_identity(self):
        self.assertEqual(api.ingress_actor(self.request,self.settings),ACTOR)
        self.request.remote='127.0.0.1';self.assertIsNone(api.ingress_actor(self.request,self.settings))
        self.request.remote=api.PEER
        self.headers.add('x-remote-user-id',ACTOR);self.assertIsNone(api.ingress_actor(self.request,self.settings))
        self.headers.popall('x-remote-user-id');self.headers.add('X-Remote-User-Id','human-name')
        self.assertIsNone(api.ingress_actor(self.request,self.settings))

    def test_fresh_core_authority_and_exact_version(self):
        row={'id':ACTOR,'is_active':True,'system_generated':False,'is_owner':False,'group_ids':['system-admin']}
        self.assertTrue(api.current_human_admin([row],ACTOR))
        for rows in ([row,row],[row|{'is_active':False}],[row|{'system_generated':True}],
                     [row|{'group_ids':['system-users']}],[],[row|{'id':'b'*32}]):
            self.assertFalse(api.current_human_admin(rows,ACTOR))
        self.assertTrue(api.versions_match({'result':'ok','data':{'supervisor':'2026.12.4','homeassistant':'2026.12.3'}}))
        self.assertFalse(api.versions_match({'result':'ok','data':{'supervisor':'2026.12.5','homeassistant':'2026.12.3'}}))

    async def test_real_route_deliberate_probe_and_revocation(self):
        app=web.Application();api.register_hermes_catalogue(app,self.settings)
        client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
        url='/api/v1/chat/hermes-models';headers={'X-PilotSuite-Chat':'1','Sec-Fetch-Site':'same-origin'}
        cert_mock=SimpleNamespace(read=AsyncMock(return_value=(200,{'object':'list','data':[{'id':'synthetic'}]})))
        # Only the ingress trust check is injected; actual handler, contract and response unchanged.
        with patch.object(api,'fixed_local_catalogue_transport',return_value=cert_mock), patch.object(api,'verify_admin',new_callable=AsyncMock) as verify:
            self.assertEqual((await client.post(url,headers=headers)).status,403)
            verify.assert_not_awaited();cert_mock.read.assert_not_awaited()
            with patch.object(api,'ingress_actor',return_value=ACTOR):
                self.assertEqual((await client.post(url)).status,403)
                self.assertEqual((await client.post(url,headers=headers,json={'url':'https://other.invalid'})).status,403)
                verify.assert_not_awaited()
                verify.return_value=False
                self.assertEqual((await client.post(url,headers=headers)).status,403)
                cert_mock.read.assert_not_awaited()
                verify.side_effect=[True,True]
                answer=await client.post(url,headers=headers)
                self.assertEqual(await answer.json(),{'status':'connected','model_count':1})
                self.assertNotIn(KEY,await answer.text())
                req=cert_mock.read.await_args.args[0]
                self.assertEqual((req.origin,req.path,req.method,req.authorization),
                                 (DEFAULT_HERMES_BASE,'/v1/models','GET','Bearer '+KEY))
                cert_mock.read.assert_awaited_once()
                verify.side_effect=[True,False]
                answer=await client.post(url,headers=headers)
                self.assertEqual(answer.status,403)
                self.assertEqual(await answer.json(),{'status':'authority_unavailable'})

    async def test_invalid_or_changed_ca_never_leaks_option_or_key(self):
        app=web.Application();api.register_hermes_catalogue(app,self.settings)
        client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
        endpoint='/api/v1/chat/hermes-models';headers={'X-PilotSuite-Chat':'1'}
        self.settings.options_path.write_text(json.dumps({'styx_hermes_catalog_key':KEY,
                                                        'styx_hermes_catalog_ca':'bad-private-key-marker'}))
        with patch.object(api,'ingress_actor',return_value=ACTOR),patch.object(api,'verify_admin',new=AsyncMock(return_value=True)),patch.object(api,'probe_models',new_callable=AsyncMock) as probe:
            answer=await client.post(endpoint,headers=headers)
            self.assertEqual(await answer.json(),{'status':'invalid_ca'})
            self.assertNotIn(KEY,await answer.text());self.assertNotIn('bad-private-key-marker',await answer.text())
            probe.assert_not_awaited()
        self.settings.options_path.write_text(json.dumps({'styx_hermes_catalog_key':KEY,'styx_hermes_catalog_ca':''}))
        async def change_config(**_):
            self.settings.options_path.write_text(json.dumps({'styx_hermes_catalog_key':KEY,'styx_hermes_catalog_ca':'changed'}))
            return {'status':'connected','model_count':1}
        with patch.object(api,'ingress_actor',return_value=ACTOR),patch.object(api,'verify_admin',new=AsyncMock(return_value=True)),patch.object(api,'probe_models',side_effect=change_config):
            answer=await client.post(endpoint,headers=headers)
            self.assertEqual(answer.status,403)
            self.assertEqual(await answer.json(),{'status':'authority_unavailable'})

    async def test_configured_model_diagnostic_is_single_get_and_never_echoes_model_or_key(self):
        app=web.Application();api.register_hermes_catalogue(app,self.settings)
        client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
        endpoint='/api/v1/chat/hermes-models';headers={'X-PilotSuite-Chat':'1','Sec-Fetch-Site':'same-origin'}
        selected='fixture-selected-agent';other='other-private-model'
        provider=SimpleNamespace(read=AsyncMock(return_value=(200,{'object':'list','data':[{'id':selected},{'id':other}]})))
        config={'styx_hermes_catalog_key':KEY,'styx_hermes_manual_enabled':False,'styx_hermes_manual_profile':selected}
        with patch.object(api,'fixed_local_catalogue_transport',return_value=provider),patch.object(api,'ingress_actor',return_value=ACTOR),patch.object(api,'verify_admin',new=AsyncMock(return_value=True)) as verify:
            for choice,wanted in ((selected,'matched'),('missing-model','missing'),(KEY,'invalid'),('https://else.invalid','invalid'),(True,'invalid')):
                before=json.dumps(config|{'styx_hermes_manual_profile':choice});self.settings.options_path.write_text(before)
                provider.read.reset_mock();verify.reset_mock()
                reply=await client.post(endpoint,headers=headers)
                self.assertEqual(await reply.json(),{'status':'connected','model_count':2,'configured_model':wanted})
                self.assertEqual(reply.status,200)
                self.assertNotIn(KEY,await reply.text());self.assertNotIn(selected,await reply.text());self.assertNotIn(other,await reply.text())
                self.assertEqual(self.settings.options_path.read_text(),before)
                provider.read.assert_awaited_once();self.assertEqual(verify.await_count,2)
                request=provider.read.await_args.args[0]
                self.assertEqual((request.origin,request.path,request.method,request.authorization),(DEFAULT_HERMES_BASE,'/v1/models','GET','Bearer '+KEY))
            provider.read.return_value=(200,{'object':'list','data':[]})
            self.settings.options_path.write_text(json.dumps(config))
            response=await client.post(endpoint,headers=headers)
            self.assertEqual(await response.json(),{'status':'connected','model_count':0,'configured_model':'missing'})

    async def test_model_choice_or_other_config_change_during_probe_withdraws_result(self):
        app=web.Application();api.register_hermes_catalogue(app,self.settings)
        client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
        endpoint='/api/v1/chat/hermes-models';headers={'X-PilotSuite-Chat':'1'}
        config={'styx_hermes_catalog_key':KEY,'styx_hermes_manual_profile':'fixture-agent'}
        for change in ({'styx_hermes_manual_profile':'other-model'},{'styx_hermes_manual_enabled':True},{'styx_assist_key':'new-key-not-echoed'}):
            self.settings.options_path.write_text(json.dumps(config))
            async def changed(_):
                self.settings.options_path.write_text(json.dumps(config|change))
                return 200,{'object':'list','data':[{'id':'fixture-agent'}]}
            provider=SimpleNamespace(read=AsyncMock(side_effect=changed))
            with patch.object(api,'fixed_local_catalogue_transport',return_value=provider),patch.object(api,'ingress_actor',return_value=ACTOR),patch.object(api,'verify_admin',new=AsyncMock(return_value=True)):
                answer=await client.post(endpoint,headers=headers)
                self.assertEqual((answer.status,await answer.json()),(403,{'status':'authority_unavailable'}))
                provider.read.assert_awaited_once()

    async def test_duplicate_configuration_fields_never_admit_catalogue_request(self):
        app=web.Application();api.register_hermes_catalogue(app,self.settings)
        client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
        # Even duplicate equal options must not produce an exact configuration receipt.
        self.settings.options_path.write_text('{"styx_hermes_catalog_key":'+json.dumps(KEY)+',"styx_hermes_manual_profile":"first","styx_hermes_manual_profile":"second"}')
        with patch.object(api,'ingress_actor',return_value=ACTOR),patch.object(api,'verify_admin',new=AsyncMock(return_value=True)),patch.object(api,'fixed_local_catalogue_transport') as provider:
            reply=await client.post('/api/v1/chat/hermes-models',headers={'X-PilotSuite-Chat':'1'})
            self.assertEqual(await reply.json(),{'status':'not_configured'})
            provider.assert_not_called()

    async def test_manual_send_remains_default_denied_even_with_matched_configured_model(self):
        from pilotsuite import hermes_manual_api as manual
        self.assertIs(manual.MANUAL_CHAT_READY,False)
        self.settings.options_path.write_text(json.dumps({'styx_hermes_catalog_key':KEY,
            'styx_hermes_manual_enabled':True,'styx_hermes_manual_profile':'fixture-agent'}))
        app=web.Application();manual.register_hermes_manual_chat(app,self.settings)
        client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
        with patch.object(api,'ingress_actor',return_value=ACTOR),patch.object(manual,'fixed_manual_transport') as provider:
            reply=await client.post(manual.PATH,headers={'X-PilotSuite-Chat':'1'},json={
                'model':'fixture-agent','text':'fixture only','request_id':'b'*32,'confirmed_agent':True})
            self.assertEqual((reply.status,await reply.json()),(403,{'status':'session_unverified'}))
            provider.assert_not_called()

    async def test_real_bounded_supervisor_http_and_core_websocket_protocol(self):
        requests=[];version={'supervisor':'2026.12.4','homeassistant':'2026.12.3'}
        rows=[{'id':ACTOR,'is_active':True,'system_generated':False,'is_owner':False,'group_ids':['system-admin']},
              {'id':'b'*32,'name':'Other user never exported'}]
        async def info(request):
            requests.append(('info',request.headers.get('Authorization')))
            return web.json_response({'result':'ok','data':version})
        async def core(request):
            sock=web.WebSocketResponse();await sock.prepare(request)
            await sock.send_json({'type':'auth_required','ha_version':'2026.12.3'})
            requests.append(await sock.receive_json())
            await sock.send_json({'type':'auth_ok','ha_version':'2026.12.3'})
            requests.append(await sock.receive_json())
            await sock.send_json({'type':'result','id':1,'success':True,'result':rows})
            await sock.close();return sock
        app=web.Application();app.router.add_get('/info',info);app.router.add_get('/core/websocket',core)
        server=TestServer(app);await server.start_server();self.addAsyncCleanup(server.close)
        with patch.object(api,'INFO',str(server.make_url('/info'))),patch.object(api,'CORE',str(server.make_url('/core/websocket')).replace('http:','ws:')):
            self.assertTrue(await api.verify_admin(TOKEN,ACTOR))
            self.assertEqual(requests,[('info','Bearer '+TOKEN),{'type':'auth','access_token':TOKEN},{'id':1,'type':'config/auth/list'}])
            for core_version,supervisor_version in [('2026.12.2','2026.12.4'),('2026.12.4','2026.12.4'),('2026.12.3','2026.12.5')]:
                requests.clear();version.update(homeassistant=core_version,supervisor=supervisor_version)
                self.assertFalse(await api.verify_admin(TOKEN,ACTOR))
                self.assertEqual(requests,[('info','Bearer '+TOKEN)])

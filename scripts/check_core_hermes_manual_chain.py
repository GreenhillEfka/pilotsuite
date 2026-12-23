"""Disposed Core-human proof → exact App HTTP request → local HTTPS stub.

Imported by check_core_hermes_attestation on both pinned Core versions. Only
machine admission and Supervisor ingress identity are synthetic. No real
Supervisor credentials/provider, household data, or default flag changes.
"""
from contextlib import asynccontextmanager
import json
from pathlib import Path
import ssl
import subprocess
from time import monotonic
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4
from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer
from pilotsuite import hermes_manual_api as api,hermes_catalog_api as catalog
from pilotsuite.hermes_attestation_client import HermesAuthorityClient
from pilotsuite.core.hermes_catalog_tls import catalogue_tls_context
from pilotsuite.core.hermes_manual_chat import BoundManualTransport

MODEL='local-fixture-model';KEY='not-a-real-fixture-key-1234567';TEXT='Describe a synthetic example'


def certs(path):
    p=Path(path);p.mkdir()
    ca,ca_key,cert,key,csr,ext=[p/n for n in ('ca.pem','ca-key.pem','cert.pem','key.pem','leaf.csr','ext')]
    def openssl(*args):subprocess.run(['openssl',*args],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Disposable Manual Chain CA',
        '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout',str(ca_key),'-out',str(ca))
    openssl('req','-new','-newkey','rsa:2048','-nodes','-subj','/CN=localhost','-keyout',str(key),'-out',str(csr))
    ext.write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost\n')
    openssl('x509','-req','-in',str(csr),'-CA',str(ca),'-CAkey',str(ca_key),'-CAcreateserial','-days','1','-extfile',str(ext),'-out',str(cert))
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(cert,key)
    return ca.read_text(),tls


async def prove_manual_chain(*,hass,domain,manager,client,connect,machine_send,human,other,ordinary,origin,directory):
    ca,tls=certs(Path(directory)/'chain-tls');options=Path(directory)/'chain-options.json'
    settings=SimpleNamespace(canonical_build=True,options_path=options,supervisor_token='not-a-real-supervisor',
                             ingress_allowed_peers=(catalog.PEER,),ha_ws_url='ws://supervisor/core/websocket')
    config={'styx_hermes_catalog_key':KEY,'styx_hermes_catalog_ca':ca,'styx_hermes_manual_enabled':True,'styx_hermes_manual_profile':MODEL}
    options.write_text(json.dumps(config))
    mode='normal';calls=[];refresh=None
    async def provider(request):
        calls.append((request.method,request.path,request.headers.get('Authorization'),await request.json() if request.method=='POST' else None))
        if request.path=='/v1/models':
            if mode=='catalog_redirect':raise web.HTTPFound('/other')
            if mode=='revoke':hass.auth.async_remove_refresh_token(refresh)
            if mode=='role':await hass.auth.async_update_user(human,group_ids=[ordinary.groups[0].id])
            if mode=='config':options.write_text(json.dumps(config|{'styx_hermes_manual_enabled':False}))
            return web.json_response({'object':'list','data':[{'id':'other' if mode=='model' else MODEL}]})
        if request.path=='/other':raise AssertionError('redirect followed')
        if mode=='post_redirect':raise web.HTTPFound('/other')
        if mode=='post_revoke':hass.auth.async_remove_refresh_token(refresh)
        return web.json_response({'object':'chat.completion','model':MODEL,'choices':[{'index':0,'finish_reason':'stop',
            'message':{'role':'assistant','content':'Synthetic answer'}}]})
    fake=web.Application();fake.router.add_get('/v1/models',provider);fake.router.add_post('/v1/chat/completions',provider);fake.router.add_get('/other',provider)
    runner=web.AppRunner(fake);await runner.setup();site=web.TCPSite(runner,'127.0.0.1',0,ssl_context=tls);await site.start()
    provider_origin=f'https://localhost:{site._server.sockets[0].getsockname()[1]}'
    admin_groups=[g.id for g in human.groups]
    async def current_admin(_token,actor):
        found=await hass.auth.async_get_user(actor);return bool(found and found.is_active and found.is_admin and not found.system_generated)
    def actor_header(request,_settings):return request.headers.get('X-Fixture-Actor')
    try:
        assert api.MANUAL_CHAT_READY is False
        for fault,wanted,count in [('normal','answered',2),('actor','authority_unavailable',0),('revision','authority_unavailable',0),
                ('expired','authority_unavailable',0),('ca','tls_untrusted',0),('hostname','tls_untrusted',0),('model','model_unavailable',1),
                ('catalog_redirect','model_unavailable',1),('post_redirect','outcome_unconfirmed',2),('config','authority_unavailable',1),
                ('revoke','authority_unavailable',1),('role','authority_unavailable',1),('post_revoke','authority_unavailable',2)]:
            mode=fault;calls.clear();options.write_text(json.dumps(config));await hass.auth.async_update_user(human,group_ids=admin_groups)
            profile=api.configured_profile(settings);assert profile and profile[0]==MODEL
            body={'model':MODEL,'text':TEXT,'confirmed_agent':True,'request_id':uuid4().hex}
            revision=api.request_revision(profile[2],MODEL,body['request_id'],TEXT);assert revision
            bridge=HermesAuthorityClient(send=machine_send)
            async with connect(client,hass,human,origin) as (send,refresh):
                opened=await bridge.open(actor=human.id,revision=revision);assert opened
                confirm={'challenge':opened['challenge'],'revision':revision,'confirmed':True}
                receipt=await send(domain+'/hermes_attest_confirm',confirm);assert receipt
                assert await bridge.claim(receipt['token']);assert await bridge.claim(receipt['token']) is None
                authority=bridge.request_authority();assert authority and bridge.request_authority() is None
                if fault=='expired':manager.rows[opened['challenge']].expires=monotonic()-1
                actual_origin=provider_origin.replace('localhost','127.0.0.1') if fault=='hostname' else provider_origin
                trust=ssl.create_default_context() if fault=='ca' else catalogue_tls_context(ca)
                transport=BoundManualTransport(approved_origin=actual_origin,tls_context=trust)
                app=web.Application();api.register_hermes_manual_chat(app,settings,session_authority=authority)
                async with TestClient(TestServer(app)) as http:
                    headers={'X-PilotSuite-Chat':'1','Sec-Fetch-Site':'same-origin','X-Fixture-Actor':other.id if fault=='actor' else human.id}
                    with patch.object(catalog,'ingress_actor',side_effect=actor_header),patch.object(catalog,'verify_admin',side_effect=current_admin),patch.multiple(api,MANUAL_CHAT_READY=True,DEFAULT_HERMES_BASE=actual_origin,fixed_manual_transport=lambda _:transport):
                        payload=body|{'text':TEXT+' changed'} if fault=='revision' else body
                        answer=await http.post(api.PATH,json=payload,headers=headers)
                        result=await answer.json();assert result['status']==wanted,(fault,result)
                        assert len(calls)==count,(fault,calls)
                        assert KEY not in str(result) and refresh.id not in str(result)
                        if fault=='normal':
                            assert result=={'status':'answered','provider':'hermes_agent','model':MODEL,'text':'Synthetic answer','agent_side_effects_unknown':True}
                            assert calls==[('GET','/v1/models','Bearer '+KEY,None),('POST','/v1/chat/completions','Bearer '+KEY,{'model':MODEL,'messages':[{'role':'user','content':TEXT}],'stream':False,'max_tokens':512})]
                            replay=await http.post(api.PATH,json=body,headers=headers)
                            assert (await replay.json())['status']=='authority_unavailable' and len(calls)==2
                await bridge.close()
            assert not manager.rows,(fault,manager.rows)
        assert not api.MANUAL_CHAT_READY
    finally:
        await hass.auth.async_update_user(human,group_ids=admin_groups)
        await runner.cleanup()
    print('PASS genuine Core actor/session proof → exact one App manual HTTP request → local verified HTTPS stub; replay/foreign/revision/expiry/CA/hostname/redirect/model/revocation all rejected; no room context or fallback')

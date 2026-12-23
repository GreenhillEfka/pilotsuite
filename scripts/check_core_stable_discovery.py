"""Genuine Core config flow/admin REST/WS + local HTTPS App publisher.

Only Supervisor discovery and internal DNS are simulated. No actual App
installation/machine identity, household, external network or credential.
"""
import asyncio
from datetime import datetime,timedelta,timezone
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
import shutil
import socket
import ssl
import tempfile
from types import SimpleNamespace as N
from unittest.mock import patch
from uuid import UUID,uuid4
from aiohttp import ClientSession,ClientTimeout,DummyCookieJar,TCPConnector,web
from aiohttp.abc import AbstractResolver
from aiohasupervisor.models import Discovery
from cryptography import x509
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.components.hassio import handler
from homeassistant.components.network import network
from homeassistant.components import websocket_api as ws
from homeassistant.config_entries import SOURCE_HASSIO
from homeassistant.helpers.service_info.hassio import HassioServiceInfo
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters


def certs(path,host,label,issuer=None):
    now=datetime.now(timezone.utc)
    if issuer is None:
        ca_key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,label)])
        ca=(x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(ca_key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now-timedelta(minutes=2)).not_valid_after(now+timedelta(days=1)).add_extension(x509.BasicConstraints(ca=True,path_length=0),True)
            .add_extension(x509.KeyUsage(digital_signature=False,content_commitment=False,key_encipherment=False,data_encipherment=False,key_agreement=False,key_cert_sign=True,crl_sign=True,encipher_only=False,decipher_only=False),True).sign(ca_key,hashes.SHA256()))
    else:ca,ca_key=issuer
    leaf_key=rsa.generate_private_key(public_exponent=65537,key_size=2048);leaf_name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,host)])
    leaf=(x509.CertificateBuilder().subject_name(leaf_name).issuer_name(ca.subject).public_key(leaf_key.public_key()).serial_number(x509.random_serial_number())
          .not_valid_before(now-timedelta(minutes=2)).not_valid_after(now+timedelta(days=1)).add_extension(x509.BasicConstraints(ca=False,path_length=None),True)
          .add_extension(x509.SubjectAlternativeName([x509.DNSName(host)]),False).sign(ca_key,hashes.SHA256()))
    cert=path/(label+'.pem');key=path/(label+'.key');cert.write_bytes(leaf.public_bytes(serialization.Encoding.PEM));key.write_bytes(leaf_key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
    server=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);server.load_cert_chain(cert,key)
    return ca.public_bytes(serialization.Encoding.PEM).decode(),ca.fingerprint(hashes.SHA256()).hex(),server,(ca,ca_key)


class LocalOnlyResolver(AbstractResolver):
    async def resolve(self,host,port=0,family=socket.AF_INET):
        assert host=='0d79c5e8-pilotsuite'
        return [{'hostname':host,'host':'127.0.0.1','port':port,'family':socket.AF_INET,'proto':0,'flags':0}]
    async def close(self):pass


async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3');network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-stable-discovery-') as directory:
        d=Path(directory);shutil.copytree(ROOT/'custom_components'/DOMAIN,d/'custom_components'/DOMAIN,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}';hass=await boot(directory,yaml_owned=True,port=port)
        runner=None
        try:
            from custom_components.pilotsuite_single_action import stable_presentation_binding as bind
            source=hass.data[DOMAIN];assert not bind.DISCOVERY_READY and source.native_workspace_active
            await hass.auth.async_create_user('Fixture owner',group_ids=[GROUP_ID_ADMIN])
            actor=await hass.auth.async_create_user('Fixture local admin',group_ids=[GROUP_ID_ADMIN]);readonly=await hass.auth.async_create_user('Fixture read only',group_ids=[GROUP_ID_READ_ONLY]);assert not actor.is_owner
            refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/');reader_refresh=await hass.auth.async_create_refresh_token(readonly,client_id=origin+'/')
            token=hass.auth.async_create_access_token(refresh);reader_token=hass.auth.async_create_access_token(reader_refresh)
            ca,fingerprint,server,issuer=certs(d,bind.HOST,'FixtureCA');_,_,foreign_server,_=certs(d,bind.HOST,'ForeignCA');_,_,wrong_host_server,_=certs(d,'other.invalid','WrongHost',issuer)
            uuid=uuid4();instance=uuid4().hex;app_version='0.1.0-alpha.138';mode='normal';calls=[];record=None;entry_id=None
            config={'protocol':bind.PROTOCOL,'host':bind.HOST,'port':1,'instance':instance,'ca':ca,'ca_sha256':fingerprint}
            def snapshot():return json.dumps({'schema':bind.PROTOCOL,'version':app_version,'cards':[{'key':'start','title':app_version,'body':'Synthetic only'}]}).encode()
            async def provider(request):
                assert not request.headers.get('Authorization') and not request.cookies and not request.query
                calls.append(request.path)
                if mode=='redirect':raise web.HTTPFound('/elsewhere')
                if mode=='revoke':await hass.auth.async_update_user(actor,group_ids=[GROUP_ID_READ_ONLY])
                body=snapshot()
                if request.path.endswith('/manifest.json'):
                    return web.json_response({'protocol':bind.PROTOCOL,'version':app_version,'sha256':'a'*64 if mode=='digest' else sha256(body).hexdigest(),'instance':instance})
                assert request.path.endswith('/cards.json');return web.Response(body=body,content_type='application/json')
            fake=web.Application();fake.router.add_get('/presentation/v1/{release}/{filename}',provider)
            runner=web.AppRunner(fake);await runner.setup();site=web.TCPSite(runner,'127.0.0.1',0,ssl_context=server);await site.start();local_port=site._server.sockets[0].getsockname()[1];config['port']=local_port
            record=Discovery(addon=bind.SLUG,service=DOMAIN,uuid=uuid,config=config)
            async def discovery_get(which):
                if which!=uuid or record is None:raise ValueError('removed')
                return record
            async def addon_info(slug):
                assert slug==bind.SLUG
                return N(slug=bind.SLUG,hostname=bind.HOST,state='started',detached=False,version=app_version)
            supervisor=N(discovery=N(get=discovery_get),addons=N(addon_info=addon_info))
            def session():return ClientSession(connector=TCPConnector(resolver=LocalOnlyResolver()),timeout=ClientTimeout(total=6),trust_env=False,cookie_jar=DummyCookieJar(),auto_decompress=False)
            def info(**changes):return HassioServiceInfo(**({'config':config|{'addon':'PilotSuite'},'name':'PilotSuite','slug':bind.SLUG,'uuid':uuid.hex}|changes))
            # Genuine config flow registration; flag is false by default.
            off=await hass.config_entries.flow.async_init(DOMAIN,context={'source':SOURCE_HASSIO},data=info());assert off['type']=='abort'
            with patch.object(bind,'DISCOVERY_READY',True),patch.object(bind,'PORT',local_port),patch.object(handler,'get_supervisor_client',return_value=supervisor),patch.object(bind,'_open_session',side_effect=session):
                for invalid in (info(slug='foreign'),info(uuid=uuid4().hex),info(config=config|{'addon':'PilotSuite','host':'evil.invalid'})):
                    result=await hass.config_entries.flow.async_init(DOMAIN,context={'source':SOURCE_HASSIO},data=invalid);assert result['type']=='abort' and not calls
                # Correct identity but no explicit confirmation -> no network or entry.
                first=await hass.config_entries.flow.async_init(DOMAIN,context={'source':SOURCE_HASSIO},data=info());assert first['type']=='form' and first['step_id']=='hassio_confirm' and not calls
                flow_url=origin+'/api/config/config_entries/flow/'+first['flow_id']
                async with ClientSession() as client:
                    def auth(value):return {'Authorization':'Bearer '+value}
                    async def confirm(value,body):
                        async with client.post(flow_url,json=body,headers=auth(value)) as reply:return reply.status,await reply.json() if reply.content_type=='application/json' else await reply.text()
                    denied,_=await confirm(reader_token,{'confirm':True,'fingerprint':fingerprint});assert denied in (401,403) and not calls
                    status,wrong=await confirm(token,{'confirm':True,'fingerprint':'a'*64});assert status==200 and wrong['type']=='form' and not calls
                    status,enrolled=await confirm(token,{'confirm':True,'fingerprint':fingerprint});assert status==200 and enrolled['type']=='create_entry',enrolled
                    await hass.async_block_till_done();entry_id=next(e.entry_id for e in hass.config_entries.async_entries(DOMAIN) if e.unique_id==bind.UNIQUE_ID)
                    entry=hass.config_entries.async_get_entry(entry_id);assert bind.entry_binding(entry) and len(calls)==2
                    repeated=await hass.config_entries.flow.async_init(DOMAIN,context={'source':SOURCE_HASSIO},data=info());assert repeated['type']=='abort' and len(calls)==2
                    # Independent actual native human auth on the existing WS.
                    @ws.websocket_command({'type':DOMAIN+'/fixture_presentation_read'})
                    @ws.require_admin
                    @ws.async_response
                    async def read_route(_hass,conn,msg):
                        value=await bind.read_for_actor(hass,source,conn,entry_id)
                        if value is None:conn.send_error(msg['id'],'unavailable','Fixture binding unavailable')
                        else:conn.send_result(msg['id'],value)
                    ws.async_register_command(hass,read_route)
                    async with client.ws_connect(origin+'/api/websocket') as connection:
                        assert (await connection.receive_json())['type']=='auth_required';await connection.send_json({'type':'auth','access_token':token});assert (await connection.receive_json())['type']=='auth_ok'
                        seq=0
                        async def read():
                            nonlocal seq
                            seq+=1;await connection.send_json({'id':seq,'type':DOMAIN+'/fixture_presentation_read'});answer=await connection.receive_json(timeout=10);assert answer['id']==seq;return answer.get('result') if answer['success'] is True else None
                        a=await read();assert a['version']==app_version
                        app_version='0.1.0-alpha.139';b=await read();assert b['version']==app_version and b!=a
                        prior=record;record=Discovery(addon='foreign',service=DOMAIN,uuid=uuid,config=config);count=len(calls);assert await read() is None and len(calls)==count
                        record=Discovery(addon=bind.SLUG,service=DOMAIN,uuid=uuid,config=config|{'instance':'e'*32});assert await read() is None and len(calls)==count;record=prior
                        for mode in ('redirect','digest'):
                            assert await read() is None
                        mode='normal';assert await read()==b
                        # Same App DNS/port, different certificate chain or
                        # wrong SAN from enrolled CA. Neither reaches HTTP.
                        for wrong_tls in (foreign_server,wrong_host_server):
                            await site.stop();site=web.TCPSite(runner,'127.0.0.1',local_port,ssl_context=wrong_tls);await site.start()
                            count=len(calls);assert await read() is None and len(calls)==count
                        await site.stop();site=web.TCPSite(runner,'127.0.0.1',local_port,ssl_context=server);await site.start()
                        assert await read()==b
                        # Role revocation while the provider responds means
                        # no presentation reaches the previous actor.
                        mode='revoke';count=len(calls);assert await read() is None and len(calls)==count+1
                        await hass.auth.async_update_user(actor,group_ids=[GROUP_ID_ADMIN]);mode='normal';assert await read()==b
                        assert await hass.config_entries.async_unload(entry_id);count=len(calls);assert await read() is None and len(calls)==count
                        assert await hass.config_entries.async_setup(entry_id);await hass.async_block_till_done();assert await read()==b
                        await hass.config_entries.async_remove(entry_id);assert await read() is None
            assert not bind.DISCOVERY_READY
        finally:
            if runner:await runner.cleanup()
            await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} discovery/explicit admin REST enrollment, pinned HTTPS version A→B same native WS, changed discovery/replay/role removal denied; simulated Supervisor only')

if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),90))

"""Actual disposable Core actor + App mTLS; simulated machine enrollment only.

No production registration, Supervisor session, household, external network,
key transfer or real App install. All private material is fixture-local 0700.
"""
import asyncio
from datetime import datetime,timedelta,timezone
from hashlib import sha256
from importlib.metadata import version
import json
import os
from pathlib import Path
import shutil
import socket
import ssl
import tempfile
from types import SimpleNamespace as N
from unittest.mock import patch
from uuid import uuid4
from aiohttp import ClientSession,web
from cryptography import x509
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID,ExtendedKeyUsageOID
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.components.network import network
from homeassistant.components import websocket_api as ws
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters
from pilotsuite import stable_presentation_publisher as public,stable_private_maintenance as private


def cert(directory,label,issuer=None):
    now=datetime.now(timezone.utc)
    if issuer is None:
        ca_key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        subject=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,label+' fixture CA')])
        ca=(x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(ca_key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now-timedelta(minutes=2)).not_valid_after(now+timedelta(days=1)).add_extension(x509.BasicConstraints(ca=True,path_length=0),True)
            .add_extension(x509.KeyUsage(digital_signature=False,content_commitment=False,key_encipherment=False,data_encipherment=False,key_agreement=False,key_cert_sign=True,crl_sign=True,encipher_only=False,decipher_only=False),True).sign(ca_key,hashes.SHA256()))
    else:ca,ca_key=issuer
    key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    leaf=(x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,label)]))
          .issuer_name(ca.subject).public_key(key.public_key()).serial_number(x509.random_serial_number())
          .not_valid_before(now-timedelta(minutes=2)).not_valid_after(now+timedelta(days=1)).add_extension(x509.BasicConstraints(ca=False,path_length=None),True)
          .add_extension(x509.KeyUsage(digital_signature=True,content_commitment=False,key_encipherment=False,data_encipherment=False,key_agreement=False,key_cert_sign=False,crl_sign=False,encipher_only=False,decipher_only=False),True)
          .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.CLIENT_AUTH]),False).sign(ca_key,hashes.SHA256()))
    certfile=directory/(label+'.pem');keyfile=directory/(label+'.key')
    for path,raw in ((certfile,leaf.public_bytes(serialization.Encoding.PEM)),(keyfile,key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))):
        fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'wb') as file:file.write(raw)
    return N(certfile=certfile,keyfile=keyfile,ca=ca.public_bytes(serialization.Encoding.PEM).decode(),ca_sha=ca.fingerprint(hashes.SHA256()).hex(),sha=leaf.fingerprint(hashes.SHA256()).hex(),issuer=(ca,ca_key))


async def run():
    runtime=version('homeassistant');assert runtime in ('2026.12.2','2026.12.3');network.async_load_adapters=no_adapters
    assert public.PUBLISHER_READY is False
    with tempfile.TemporaryDirectory(prefix='ps-private-mtls-') as temp:
        d=Path(temp);core=d/'core';core.mkdir();app=d/'app-private';app.mkdir(mode=0o700);client_dir=d/'client-private';client_dir.mkdir(mode=0o700)
        shutil.copytree(ROOT/'custom_components'/DOMAIN,core/'custom_components'/DOMAIN,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));core_port=sock.getsockname()[1]
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));app_port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{core_port}';hass=await boot(str(core),yaml_owned=True,port=core_port);runner=None
        try:
            from custom_components.pilotsuite_single_action import stable_presentation_binding as bind,stable_private_maintenance as native
            source=hass.data[DOMAIN];assert bind.DISCOVERY_READY is False
            await hass.auth.async_create_user('Fixture instance owner',group_ids=[GROUP_ID_ADMIN])
            actor=await hass.auth.async_create_user('Fixture admin',group_ids=[GROUP_ID_ADMIN]);reader=await hass.auth.async_create_user('Fixture reader',group_ids=[GROUP_ID_READ_ONLY]);assert not actor.is_owner
            async def token(user):
                refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/');return hass.auth.async_create_access_token(refresh)
            settings=N(canonical_build=True,data_dir=app);release='0.1.0-alpha.138';install=uuid4().hex;uuid=uuid4().hex
            first=cert(client_dir,'approved');foreign=cert(client_dir,'foreign-same-ca',first.issuer);untrusted=cert(client_dir,'untrusted')
            gate=None;binding=None;enrollment=None;native_enrollment=None;context=None;calls=0;hold=False;entered=asyncio.Event();resume=asyncio.Event()
            async def read_rows():
                nonlocal calls
                calls+=1
                if hold:entered.set();await resume.wait()
                return [{'valid':True,'scope':'pilotsuite_zone_configuration','created_at':'2026-12-21T18:00:00+00:00','id':'PRIVATE-ID','label':'PRIVATE-LABEL'}]
            original_resolver=socket.getaddrinfo
            def local_resolver(host,*args,**kwargs):
                if host==bind.HOST:host='127.0.0.1'
                return original_resolver(host,*args,**kwargs)
            async def binding_now():return binding
            @ws.websocket_command({'type':DOMAIN+'/fixture_private_maintenance'})
            @ws.require_admin
            @ws.async_response
            async def route(_hass,conn,msg):
                result=await native.read_for_actor(source,conn,binding=binding,enrollment=native_enrollment,context=context,current_binding=binding_now,current_enrollment=lambda: native_enrollment if gate is not None else None)
                if result is None:conn.send_error(msg['id'],'unavailable','fixture private maintenance unavailable')
                else:conn.send_result(msg['id'],result)
            ws.async_register_command(hass,route)
            with patch.object(public,'PUBLISHER_READY',True),patch.object(public,'PORT',app_port),patch.object(bind,'PORT',app_port),patch.object(socket,'getaddrinfo',side_effect=local_resolver):
                identity=public.provision_identity(app,confirmed=True);assert identity
                server_leaf=sha256(ssl.PEM_cert_to_DER_cert((identity.directory/'server.pem').read_text('ascii'))).hexdigest()
                binding=bind.binding_from_discovery(slug=bind.SLUG,uuid=uuid,config={'protocol':bind.PROTOCOL,'host':bind.HOST,'port':app_port,'instance':identity.instance,'ca':identity.ca,'ca_sha256':identity.fingerprint});assert binding
                def configure(client):
                    nonlocal enrollment,native_enrollment,context,gate
                    rev=private.revision(install,identity.instance,server_leaf,client.ca_sha,client.sha)
                    enrollment=private.Enrollment(install,identity.instance,server_leaf,client.ca,client.ca_sha,client.sha,rev);gate=enrollment
                    native_enrollment=native.Enrollment(install,identity.instance,server_leaf,client.ca_sha,client.sha,rev)
                    context=native.client_context(binding,native_enrollment,certfile=client.certfile,keyfile=client.keyfile);assert context
                async def start():
                    result=private.create_private_maintenance_application(settings,version=release,enrollment=enrollment,current_enrollment=lambda:gate,read_rows=read_rows);assert result
                    webapp,server_context=result;new=web.AppRunner(webapp);await new.setup();await web.TCPSite(new,'127.0.0.1',app_port,ssl_context=server_context).start();return new
                def raw_context(client=None):
                    ctx=bind._ca(binding.ca,binding.fingerprint)
                    if client:ctx.load_cert_chain(client.certfile,client.keyfile)
                    return ctx
                configure(first);runner=await start()
                # Explicit identity only; no arbitrary foreign App instance or
                # insecure local client-key paths accepted by candidate factory.
                wrong_instance=uuid4().hex;wrong_rev=private.revision(install,wrong_instance,server_leaf,first.ca_sha,first.sha)
                wrong_app=private.Enrollment(install,wrong_instance,server_leaf,first.ca,first.ca_sha,first.sha,wrong_rev)
                assert private.create_private_maintenance_application(settings,version=release,enrollment=wrong_app,current_enrollment=lambda:wrong_app,read_rows=read_rows) is None
                wrong_native=native.Enrollment(install,wrong_instance,server_leaf,first.ca_sha,first.sha,wrong_rev)
                assert not native.valid(binding,wrong_native)
                first.keyfile.chmod(0o644)
                assert native.client_context(binding,native_enrollment,certfile=first.certfile,keyfile=first.keyfile) is None
                first.keyfile.chmod(0o600)
                alias=client_dir/'symlink.key';alias.symlink_to(first.keyfile)
                assert native.client_context(binding,native_enrollment,certfile=first.certfile,keyfile=alias) is None
                alias.unlink()

                # Public descriptors unchanged without client cert; private path denied
                # by actual App TLS handler, including a different leaf of same CA.
                import http.client
                def public_get():
                    conn=http.client.HTTPSConnection(bind.HOST,bind.PORT,context=raw_context(),timeout=4)
                    try:
                        conn.request('GET',f'/presentation/v1/{release}/manifest.json');resp=conn.getresponse();body=json.loads(resp.read());return resp.status,body
                    finally:conn.close()
                status,body=await asyncio.to_thread(public_get);assert status==200 and body['instance']==identity.instance and set(body)=={'protocol','version','sha256','instance'}
                for client in (None,foreign,untrusted):assert await asyncio.to_thread(native._get,raw_context(client),native_enrollment) is None
                assert calls==0
                wrong=native.Enrollment(install,identity.instance,'f'*64,first.ca_sha,first.sha,private.revision(install,identity.instance,'f'*64,first.ca_sha,first.sha))
                assert await asyncio.to_thread(native._get,context,wrong) is None and calls==0
                assert native.client_context(binding,native_enrollment,certfile=foreign.certfile,keyfile=foreign.keyfile) is None
                async with ClientSession() as session:
                    async def authenticate(user):
                        connection=await session.ws_connect(origin+'/api/websocket');assert (await connection.receive_json())['type']=='auth_required';await connection.send_json({'type':'auth','access_token':await token(user)});assert (await connection.receive_json())['type']=='auth_ok';return connection
                    async with await authenticate(reader) as connection:
                        await connection.send_json({'id':1,'type':DOMAIN+'/fixture_private_maintenance'});assert (await connection.receive_json())['success'] is False
                    assert calls==0
                    async with await authenticate(actor) as connection:
                        seq=0
                        async def send():
                            nonlocal seq
                            seq+=1;await connection.send_json({'id':seq,'type':DOMAIN+'/fixture_private_maintenance'})
                        async def result():
                            report=await connection.receive_json(timeout=12);assert report['id']==seq;return report.get('result') if report['success'] else None
                        await send();receipt=await result();assert receipt=={'status':'available','count':1,'unreadable_count':0,'latest_at':'2026-12-21T18:00:00+00:00'} and calls==1
                        # Role revoked while an actual App TLS request is pending;
                        # the native WS cannot return the protected aggregate.
                        hold=True;await send();await asyncio.wait_for(entered.wait(),8)
                        await hass.auth.async_update_user(actor,group_ids=[GROUP_ID_READ_ONLY]);resume.set();assert await result() is None;hold=False
                        await hass.auth.async_update_user(actor,group_ids=[GROUP_ID_ADMIN]);await send();assert await result()==receipt
                        # Explicit rotation invalidates old server enrollment and old cert;
                        # no auto enrollment, same existing Core connection.
                        old_context,old_native=context,native_enrollment
                        configure(foreign);await send();assert await result() is None
                        await runner.cleanup();runner=await start()
                        assert await asyncio.to_thread(native._get,old_context,old_native) is None
                        await send();assert await result()==receipt
                        gate=None;await send();assert await result() is None
                        assert await asyncio.to_thread(native._get,context,native_enrollment) is None
                assert public.PUBLISHER_READY is True and bind.DISCOVERY_READY is False
        finally:
            if runner:await runner.cleanup()
            await hass.async_stop()
    assert public.PUBLISHER_READY is False
    print(f'PASS genuine Core {runtime} actual App mTLS private read; no-cert public unchanged; missing/foreign/untrusted client, wrong server pin, revoked actor during read, explicit rotation and revoked enrollment deny; no user credential or actor transfer; dormant')

if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),100))

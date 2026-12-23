"""Genuine Core admin Store + delivered App options + real mTLS candidate.

The fixture simulates only authorized public option-file delivery, machine
binding and internal DNS. No Supervisor write, production pairing or UI gate.
"""
import asyncio
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
import shutil,socket,ssl,tempfile,http.client
from types import SimpleNamespace as N
from unittest.mock import patch
from uuid import uuid4
from aiohttp import ClientSession,web
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.components.network import network
from homeassistant.components import websocket_api as ws
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters
from check_core_private_maintenance_mtls import cert
from pilotsuite import stable_presentation_publisher as public,stable_private_maintenance as private,stable_private_enrollment as options,stable_private_retirement as retirement

async def run():
    runtime=version('homeassistant');assert runtime in ('2026.12.2','2026.12.3');network.async_load_adapters=no_adapters
    assert not public.PUBLISHER_READY
    with tempfile.TemporaryDirectory(prefix='ps-private-enrollment-') as temp:
        d=Path(temp);core=d/'core';core.mkdir();app=d/'app-private';app.mkdir(mode=0o700);client_dir=d/'client-private';client_dir.mkdir(mode=0o700)
        shutil.copytree(ROOT/'custom_components'/DOMAIN,core/'custom_components'/DOMAIN,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));core_port=sock.getsockname()[1]
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));app_port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{core_port}';hass=await boot(str(core),yaml_owned=True,port=core_port);runner=None
        try:
            from custom_components.pilotsuite_single_action import stable_presentation_binding as bind,stable_private_maintenance as native,stable_private_enrollment as enrollment
            source=hass.data[DOMAIN];store=enrollment.EnrollmentStore(hass);assert not bind.DISCOVERY_READY
            await hass.auth.async_create_user('Fixture instance owner',group_ids=[GROUP_ID_ADMIN]);actor=await hass.auth.async_create_user('Fixture admin',group_ids=[GROUP_ID_ADMIN]);reader=await hass.auth.async_create_user('Fixture read only',group_ids=[GROUP_ID_READ_ONLY]);assert not actor.is_owner
            async def token(user):
                rt=await hass.auth.async_create_refresh_token(user,client_id=origin+'/');return hass.auth.async_create_access_token(rt)
            settings=N(canonical_build=True,data_dir=app,options_path=app/'options.json');release='0.1.0-alpha.138';install=uuid4().hex;uuid=uuid4().hex
            first=cert(client_dir,'approved');rotated=cert(client_dir,'rotated',first.issuer);calls=0;binding=None;candidate=None;context=None;offer=None
            async def rows():
                nonlocal calls
                calls+=1;return [{'valid':True,'scope':'pilotsuite_zone_configuration','created_at':'2026-12-21T18:00:00+00:00','label':'PRIVATE','id':'PRIVATE'}]
            original_resolver=socket.getaddrinfo
            def local_resolver(host,*args,**kwargs):return original_resolver('127.0.0.1' if host==bind.HOST else host,*args,**kwargs)
            async def binding_now():return binding
            @ws.websocket_command({'type':DOMAIN+'/fixture_public_pair','operation':str,'expected':object,'confirm_revision':str})
            @ws.require_admin
            @ws.async_response
            async def pair(_hass,conn,msg):
                result=await store.apply(source,conn,binding=binding,operation=msg['operation'],expected=msg['expected'],confirmed_revision=msg['confirm_revision'],candidate=candidate,current_binding=binding_now)
                if result is None:conn.send_error(msg['id'],'unavailable','Fixture enrollment rejected')
                else:conn.send_result(msg['id'],result)
            @ws.websocket_command({'type':DOMAIN+'/fixture_private_read'})
            @ws.require_admin
            @ws.async_response
            async def read(_hass,conn,msg):
                current=await store.current(binding)
                async def binding_for_read():return binding if await store.current(binding)==current else None
                result=await native.read_for_actor(source,conn,binding=binding,enrollment=current,context=context,current_binding=binding_for_read,current_enrollment=lambda:current)
                if result is None:conn.send_error(msg['id'],'unavailable','Fixture read rejected')
                else:conn.send_result(msg['id'],result)
            ws.async_register_command(hass,pair);ws.async_register_command(hass,read)
            with patch.object(public,'PUBLISHER_READY',True),patch.object(public,'PORT',app_port),patch.object(bind,'PORT',app_port),patch.object(socket,'getaddrinfo',side_effect=local_resolver):
                identity=public.provision_identity(app,confirmed=True);assert identity
                leaf_sha=sha256(ssl.PEM_cert_to_DER_cert((identity.directory/'server.pem').read_text('ascii'))).hexdigest()
                binding=bind.binding_from_discovery(slug=bind.SLUG,uuid=uuid,config={'protocol':bind.PROTOCOL,'host':bind.HOST,'port':app_port,'instance':identity.instance,'ca':identity.ca,'ca_sha256':identity.fingerprint});assert binding
                def prepare(client):
                    nonlocal candidate,offer,context
                    prepared=enrollment.prepare_offer(binding,installation=install,server_sha=leaf_sha,ca_pem=client.ca,certfile=client.certfile,keyfile=client.keyfile);assert prepared
                    candidate,offer=prepared;context=native.client_context(binding,candidate,certfile=client.certfile,keyfile=client.keyfile);assert context
                    assert 'PRIVATE KEY' not in offer and str(client.keyfile) not in offer
                def deliver(confirmed):
                    # Simulate the standard Supervisor's options.json delivery
                    # on App start; never mutate actual Supervisor or household.
                    settings.options_path.write_text(json.dumps({'log_level':'info',options.OPTION:offer,options.CONFIRM:confirmed}))
                async def start():
                    enrolled=retirement.current(settings);assert enrolled
                    result=private.create_private_maintenance_application(settings,version=release,enrollment=enrolled,current_enrollment=lambda:retirement.current(settings),read_rows=rows);assert result
                    webapp,server_context=result;new=web.AppRunner(webapp);await new.setup();await web.TCPSite(new,'127.0.0.1',app_port,ssl_context=server_context).start();return new
                def public_get():
                    conn=http.client.HTTPSConnection(bind.HOST,bind.PORT,context=bind._ca(binding.ca,binding.fingerprint),timeout=4)
                    try:
                        conn.request('GET',f'/presentation/v1/{release}/manifest.json');resp=conn.getresponse();return resp.status,json.loads(resp.read())
                    finally:conn.close()
                prepare(first);deliver('f'*64);assert options.enrollment_from_options(settings) is None
                deliver(candidate.revision);assert options.enrollment_from_options(settings).revision==candidate.revision
                settings.options_path.write_text(json.dumps({options.OPTION:json.dumps(json.loads(offer)|{'key':'unexpected'}),options.CONFIRM:candidate.revision}));assert options.enrollment_from_options(settings) is None
                deliver(candidate.revision);assert retirement.current(settings) is None
                assert retirement.initialize(settings,confirmed_revision='f'*64) is None
                assert retirement.initialize(settings,confirmed_revision=candidate.revision)=={'generation':1,'revision':candidate.revision}
                assert retirement.initialize(settings,confirmed_revision=candidate.revision) is None
                old_options=settings.options_path.read_bytes();runner=await start()
                status,body=await asyncio.to_thread(public_get);assert status==200 and set(body)=={'protocol','version','sha256','instance'}
                async with ClientSession() as session:
                    async def authenticate(user):
                        connection=await session.ws_connect(origin+'/api/websocket');assert (await connection.receive_json())['type']=='auth_required';await connection.send_json({'type':'auth','access_token':await token(user)});assert (await connection.receive_json())['type']=='auth_ok';return connection
                    async with await authenticate(reader) as connection:
                        await connection.send_json({'id':1,'type':DOMAIN+'/fixture_public_pair','operation':'enroll','expected':None,'confirm_revision':candidate.revision});assert not (await connection.receive_json())['success']
                    assert await store.current(binding) is None
                    async with await authenticate(actor) as connection:
                        seq=0
                        async def call(kind,**fields):
                            nonlocal seq
                            seq+=1;await connection.send_json({'id':seq,'type':DOMAIN+'/'+kind,**fields});result=await connection.receive_json(timeout=15);assert result['id']==seq;return result.get('result') if result['success'] else None
                        async def enroll(expected,confirm):return await call('fixture_public_pair',operation='enroll',expected=expected,confirm_revision=confirm)
                        assert await call('fixture_private_read') is None and calls==0
                        assert await enroll(None,'f'*64) is None
                        initial=candidate.revision;assert await enroll(None,initial)=={'status':'enrolled','revision':initial}
                        # Reopen actual HA Store from disk, no key material present.
                        saved=await enrollment.EnrollmentStore(hass).current(binding);assert saved==candidate
                        raw=(core/'.storage'/enrollment.STORE).read_text();assert 'PRIVATE KEY' not in raw and str(first.keyfile) not in raw
                        receipt=await call('fixture_private_read');assert receipt=={'status':'available','count':1,'unreadable_count':0,'latest_at':'2026-12-21T18:00:00+00:00'}
                        assert await enroll(None,initial) is None
                        prepare(rotated);next_rev=candidate.revision;assert await enroll('f'*64,next_rev) is None
                        assert await enroll(initial,next_rev)=={'status':'enrolled','revision':next_rev}
                        # Native binding changed, old App listener and old delivered
                        # options cannot be used; start App with delivered new public offer.
                        assert await call('fixture_private_read') is None
                        deliver(next_rev);new_options=settings.options_path.read_bytes()
                        assert retirement.current(settings) is None and await call('fixture_private_read') is None, 'delivered opts do not auto-admit'
                        assert retirement.apply(settings,operation='admit',expected_generation=0,expected_revision=initial,confirmed_revision=next_rev) is None
                        assert retirement.apply(settings,operation='admit',expected_generation=1,expected_revision=initial,confirmed_revision=next_rev)=={'generation':2,'revision':next_rev}
                        assert retirement.current(settings).revision==next_rev
                        await runner.cleanup();runner=await start()
                        assert await call('fixture_private_read')==receipt
                        # Replayed old options (e.g. old App config) never open
                        # the retired client again, even with a matching confirmation.
                        settings.options_path.write_bytes(old_options)
                        assert retirement.current(settings) is None and await call('fixture_private_read') is None
                        old_enrollment=options.enrollment_from_options(settings);assert old_enrollment.revision==initial
                        assert private.create_private_maintenance_application(settings,version=release,enrollment=old_enrollment,current_enrollment=lambda:retirement.current(settings),read_rows=rows) is None
                        assert retirement.apply(settings,operation='admit',expected_generation=2,expected_revision=next_rev,confirmed_revision=initial) is None
                        assert retirement.status(settings)=={'generation':2,'revision':next_rev}
                        settings.options_path.write_bytes(new_options)
                        assert await call('fixture_private_read')==receipt
                        # App-side revoke denies independently while native Store
                        # still has a valid current enrollment.
                        assert retirement.apply(settings,operation='revoke',expected_generation=2,expected_revision=next_rev,confirmed_revision=next_rev)=={'generation':3,'revision':None}
                        assert await store.current(binding)==candidate and await call('fixture_private_read') is None
                        assert await asyncio.to_thread(native._get,context,candidate) is None
                        assert retirement.apply(settings,operation='admit',expected_generation=3,expected_revision=None,confirmed_revision=next_rev) is None
                        settings.options_path.write_bytes(old_options)
                        assert retirement.apply(settings,operation='admit',expected_generation=3,expected_revision=None,confirmed_revision=initial) is None
                        assert retirement.current(settings) is None
                        settings.options_path.write_bytes(new_options)
                        prepare(first);assert await enroll(next_rev,initial) is None,'retired client cannot be re-enrolled'
                        prepare(rotated);revoked=await call('fixture_public_pair',operation='revoke',expected=next_rev,confirm_revision=next_rev);assert revoked and revoked['status']=='revoked'
                        assert await store.current(binding) is None and await call('fixture_private_read') is None
                        assert await enroll(revoked['revision'],next_rev) is None
                        # App cannot revoke on Supervisor option save alone; once
                        # blank options are actually delivered, old listener denies.
                        settings.options_path.write_text(json.dumps({'log_level':'info'}));assert options.enrollment_from_options(settings) is None
                        assert await asyncio.to_thread(native._get,context,candidate) is None
                        assert (await asyncio.to_thread(public_get))[0]==200
                        # Lost/corrupt record within the existing private directory
                        # is fail-closed and cannot be silently reinitialized.
                        ledger_dir=app/retirement.DIRECTORY;ledger=ledger_dir/retirement.RECORD
                        assert (ledger.stat().st_mode&0o777)==0o600 and (ledger_dir.stat().st_mode&0o777)==0o700
                        persisted=ledger.read_bytes();assert b'PRIVATE KEY' not in persisted and b'client_ca' not in persisted
                        ledger.rename(ledger_dir/'lost.json')
                        settings.options_path.write_bytes(new_options)
                        assert retirement.current(settings) is None and retirement.initialize(settings,confirmed_revision=next_rev) is None
                        (ledger_dir/'lost.json').rename(ledger)
                        assert retirement.status(settings)=={'generation':3,'revision':None}
                        with retirement._locked(settings):assert retirement.current(settings) is None
                        ledger.write_bytes(b'{"malformed":true}')
                        assert retirement.current(settings) is None and retirement.initialize(settings,confirmed_revision=next_rev) is None
                assert bind.DISCOVERY_READY is False
        finally:
            if runner:await runner.cleanup()
            await hass.async_stop()
    assert public.PUBLISHER_READY is False
    print(f'PASS genuine Core {runtime} native and App durable CAS, actual mTLS, old option rollback/retired denied and App revoke independent, missing/corrupt ledger fail closed, no-cert public unchanged; simulated Supervisor delivery, no production pairing')

if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),100))

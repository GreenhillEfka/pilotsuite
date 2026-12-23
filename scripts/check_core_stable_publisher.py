"""Genuine pinned native enrollment/read against actual App TLS publisher.

Supervisor discovery and canonical internal DNS are simulated. App listener
A is replaced by listener B on the same local port/private identity while
Core and the native user's WebSocket stay open. No real App update, HA token
transfer, household or outside network. Product gates remain false.
"""
import asyncio
import json
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile
from types import SimpleNamespace as N
from unittest.mock import patch
from uuid import uuid4
from aiohttp import ClientSession,ClientTimeout,DummyCookieJar,TCPConnector,web
from aiohasupervisor.models import Discovery
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.components.hassio import handler
from homeassistant.components.network import network
from homeassistant.components import websocket_api as ws
from homeassistant.config_entries import SOURCE_HASSIO
from homeassistant.helpers.service_info.hassio import HassioServiceInfo
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters
from check_core_stable_discovery import LocalOnlyResolver
from pilotsuite import stable_presentation_publisher as publisher

async def run():
    runtime=version('homeassistant');assert runtime in ('2026.12.2','2026.12.3');network.async_load_adapters=no_adapters
    assert not publisher.PUBLISHER_READY
    with tempfile.TemporaryDirectory(prefix='ps-stable-publisher-') as directory:
        d=Path(directory);core_dir=d/'core';core_dir.mkdir();app_dir=d/'app-private';app_dir.mkdir(mode=0o700)
        shutil.copytree(ROOT/'custom_components'/DOMAIN,core_dir/'custom_components'/DOMAIN,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));app_port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}';hass=await boot(str(core_dir),yaml_owned=True,port=port);runner=None
        try:
            from custom_components.pilotsuite_single_action import stable_presentation_binding as bind,stable_presentation as contract,native_presentation_layout as layout_route
            source=hass.data[DOMAIN];assert not bind.DISCOVERY_READY
            await hass.auth.async_create_user('Fixture instance owner',group_ids=[GROUP_ID_ADMIN]);actor=await hass.auth.async_create_user('Fixture native admin',group_ids=[GROUP_ID_ADMIN]);assert not actor.is_owner
            refresh=await hass.auth.async_create_refresh_token(actor,client_id=origin+'/');token=hass.auth.async_create_access_token(refresh)
            settings=N(canonical_build=True,data_dir=app_dir);app_version='0.1.0-alpha.138';uuid=uuid4();record=None
            layout_file=d/'packaged-layout.json'
            layout_a={'schema':contract.LAYOUT_SCHEMA,'order':['temperature','humidity','illuminance','coverage'],'density':'standard'}
            layout_b={'schema':contract.LAYOUT_SCHEMA,'order':['illuminance','temperature','coverage','humidity'],'density':'compact'}
            layout_file.write_text(json.dumps(layout_a))
            async def get(which):
                assert which==uuid;return record
            def observed():return {'slug':publisher.SLUG,'hostname':publisher.HOST,'version':app_version,'state':'started','discovery':[DOMAIN]}
            async def addon_info(slug):
                assert slug==bind.SLUG;return N(slug=publisher.SLUG,hostname=publisher.HOST,state='started',version=app_version,detached=False)
            supervisor=N(discovery=N(get=get),addons=N(addon_info=addon_info))
            def local_session():return ClientSession(connector=TCPConnector(resolver=LocalOnlyResolver()),timeout=ClientTimeout(total=6),trust_env=False,cookie_jar=DummyCookieJar(),auto_decompress=False)
            async def serve(release):
                result=publisher.create_presentation_application(settings,version=release);assert result
                app,ssl_context=result;new=web.AppRunner(app);await new.setup();site=web.TCPSite(new,'127.0.0.1',app_port,ssl_context=ssl_context);await site.start();return new
            with patch.object(publisher,'PUBLISHER_READY',True),patch.object(publisher,'PORT',app_port),patch.object(publisher,'LAYOUT_PATH',layout_file),patch.object(contract,'PRESENTATION_CHANNEL_READY',True),patch.object(bind,'DISCOVERY_READY',True),patch.object(bind,'PORT',app_port),patch.object(handler,'get_supervisor_client',return_value=supervisor),patch.object(bind,'_open_session',side_effect=local_session):
                assert publisher.provision_identity(app_dir,confirmed=False) is None
                identity=publisher.provision_identity(app_dir,confirmed=True);assert identity
                sealed={name:(app_dir/publisher.IDENTITY_DIR/name).read_bytes() for name in publisher.FILES}
                announce=publisher.discovery_announcement(identity,self_info=observed(),version=app_version);assert announce and announce['service']==DOMAIN
                record=Discovery(addon=bind.SLUG,service=DOMAIN,uuid=uuid,config=announce['config'])
                runner=await serve(app_version)
                form=await hass.config_entries.flow.async_init(DOMAIN,context={'source':SOURCE_HASSIO},data=HassioServiceInfo(config=announce['config']|{'addon':'PilotSuite'},name='PilotSuite',slug=bind.SLUG,uuid=uuid.hex));assert form['type']=='form'
                async with ClientSession() as client:
                    async with client.post(origin+'/api/config/config_entries/flow/'+form['flow_id'],headers={'Authorization':'Bearer '+token},json={'confirm':True,'fingerprint':identity.fingerprint}) as response:
                        result=await response.json();assert result['type']=='create_entry',result
                    await hass.async_block_till_done();entry_id=next(e.entry_id for e in hass.config_entries.async_entries(DOMAIN) if e.unique_id==bind.UNIQUE_ID)
                    @ws.websocket_command({'type':DOMAIN+'/fixture_publisher_snapshot'})
                    @ws.require_admin
                    @ws.async_response
                    async def read_route(_hass,conn,msg):
                        result=await bind.read_for_actor(hass,source,conn,entry_id)
                        if result is None:conn.send_error(msg['id'],'unavailable','Fixture presentation unavailable')
                        else:conn.send_result(msg['id'],result)
                    ws.async_register_command(hass,read_route)
                    assert layout_route.register_layout(hass,source)
                    async with client.ws_connect(origin+'/api/websocket') as connection:
                        assert (await connection.receive_json())['type']=='auth_required';await connection.send_json({'type':'auth','access_token':token});assert (await connection.receive_json())['type']=='auth_ok'
                        seq=0
                        async def read(kind='fixture_publisher_snapshot'):
                            nonlocal seq
                            seq+=1;await connection.send_json({'id':seq,'type':DOMAIN+'/'+kind});reply=await connection.receive_json(timeout=15);assert reply['id']==seq;return reply.get('result') if reply['success'] is True else None
                        a=await read();assert a['version']=='0.1.0-alpha.138' and len(a['cards'])==5 and a['layout']==layout_a
                        assert await read('presentation_zone_layout')=={'version':app_version,'layout':layout_a}
                        # App listener stops; same Core/native connection remains.
                        await runner.cleanup();runner=None;assert await read() is None
                        app_version='0.1.0-alpha.139';layout_file.write_text(json.dumps(layout_b));assert publisher.discovery_announcement(publisher.load_identity(app_dir),self_info=observed(),version=app_version)==announce
                        runner=await serve(app_version);b=await read();assert b['version']==app_version and b['cards']==a['cards'] and b['layout']==layout_b
                        assert await read('presentation_zone_layout')=={'version':app_version,'layout':layout_b}
                        assert sealed=={name:(app_dir/publisher.IDENTITY_DIR/name).read_bytes() for name in publisher.FILES}
                        # Runtime native channel does not substitute App's own
                        # version for independent Supervisor observation.
                        app_version='0.1.0-alpha.138';assert await read() is None;app_version='0.1.0-alpha.139';assert await read()==b
                        await hass.config_entries.async_remove(entry_id);assert await read() is None and await read('presentation_zone_layout') is None
            assert not publisher.PUBLISHER_READY and not bind.DISCOVERY_READY
        finally:
            if runner:await runner.cleanup()
            await hass.async_stop()
    print(f'PASS genuine Core {runtime} actual App publisher HTTPS A→B same native admin WS and unchanged private identity; simulated Supervisor discovery only, no product activation')

if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),90))

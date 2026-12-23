"""Disposable proof: one pinned Core native human session, versioned data A→B.

App transport/installed metadata are deliberately injected local authorities;
this is not the genuine Supervisor discovery/enrollment proof and registers
nothing in the product. No dynamic executable App asset, HA token or remote.
"""
import asyncio
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
import socket
import tempfile
from aiohttp import ClientSession,web
from homeassistant import loader,config_entries
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components import websocket_api as ws
from homeassistant.components.http.server import HomeAssistantHTTP
from homeassistant.components.http.cors import setup_cors
from homeassistant.core import HomeAssistant
from homeassistant.helpers.http import KEY_HASS
from homeassistant.util.ssl import SSLProfile
from custom_components.pilotsuite_single_action import DOMAIN,Decisions
from custom_components.pilotsuite_single_action.stable_presentation import validate_snapshot,SCHEMA,PRESENTATION_CHANNEL_READY


def encoded(version,title):
    return json.dumps({'schema':SCHEMA,'version':version,'cards':[{'key':'start','title':title,'body':'Disposable presentation only'}]}).encode()

async def run():
    assert version('homeassistant') in ('2026.12.2','2026.12.3') and not PRESENTATION_CHANNEL_READY
    with tempfile.TemporaryDirectory(prefix='ps-stable-native-proof-') as directory,socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1];origin=f'http://127.0.0.1:{port}'
        hass=HomeAssistant(directory);loader.async_setup(hass);hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        await hass.auth.async_create_user('Fixture instance owner',group_ids=[GROUP_ID_ADMIN])
        human=await hass.auth.async_create_user('Fixture manual admin',group_ids=[GROUP_ID_ADMIN]);reader=await hass.auth.async_create_user('Fixture reader',group_ids=[GROUP_ID_READ_ONLY]);assert not human.is_owner
        user_token=await hass.auth.async_create_refresh_token(human,client_id=origin+'/');reader_token=await hass.auth.async_create_refresh_token(reader,client_id=origin+'/')
        source=await Decisions.open(hass);hass.data[DOMAIN]=source
        http=HomeAssistantHTTP(hass,None,None,None,['127.0.0.1'],port,[],SSLProfile.MODERN_V4)
        hass.http=http;http.app[KEY_HASS]=hass;setup_cors(http.app,[]);assert await ws.async_setup(hass,{})
        # Synthetic independent enrolled transport/version publisher, never Core
        # token forwarding. Actual app identity/TLS/discovery still unproved.
        independent_version='0.1.0-alpha.138';payload=encoded(independent_version,'App release A');digest=sha256(payload).hexdigest();trusted=True
        reads=[]
        @ws.websocket_command({'type':DOMAIN+'/fixture_stable_presentation'})
        @ws.require_admin
        @ws.async_response
        async def projection(_hass,connection,msg):
            actor=await source._principal(connection)
            if not actor or not source._active() or not actor.is_admin:
                connection.send_error(msg['id'],'unavailable','Fixture native session unavailable');return
            before=(independent_version,digest,trusted);reads.append(before[0])
            raw=bytes(payload)
            result=validate_snapshot(raw,installed_version=before[0],expected_digest=before[1],channel_confirmed=before[2])
            after=await source._principal(connection)
            if (not result or not after or not after.is_admin or after.id!=actor.id or not source._active()
                    or before!=(independent_version,digest,trusted)):
                connection.send_error(msg['id'],'unavailable','Fixture presentation unconfirmed');return
            connection.send_result(msg['id'],result)
        ws.async_register_command(hass,projection)
        runner=web.AppRunner(http.app);await runner.setup();await web.SockSite(runner,sock).start()
        try:
            async with ClientSession() as client:
                async def login(refresh):
                    conn=await client.ws_connect(origin+'/api/websocket');assert (await conn.receive_json(timeout=4))['type']=='auth_required'
                    await conn.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)});assert (await conn.receive_json(timeout=4))['type']=='auth_ok';return conn
                native=await login(user_token);ordinary=await login(reader_token)
                seq=0
                async def read(connection=native):
                    nonlocal seq
                    seq+=1;await connection.send_json({'id':seq,'type':DOMAIN+'/fixture_stable_presentation'})
                    result=await connection.receive_json(timeout=4);assert result['id']==seq;return result['result'] if result['success'] is True else None
                initial=await read();assert initial['cards'][0]['title']=='App release A'
                # Same real Core process, WS and authenticated actor; only the
                # independently supplied App version/static data is replaced.
                independent_version='0.1.0-alpha.139';payload=encoded(independent_version,'App release B');digest=sha256(payload).hexdigest()
                upgraded=await read();assert upgraded['version']==independent_version and upgraded['cards'][0]['title']=='App release B'
                assert await read(ordinary) is None
                payload=encoded('0.1.0-alpha.138','Stale');digest=sha256(payload).hexdigest();assert await read() is None
                payload=encoded(independent_version,'Tampered');digest='a'*64;assert await read() is None
                digest=sha256(payload).hexdigest();trusted=False;assert await read() is None
                trusted=True;payload=encoded(independent_version,'App release B');digest=sha256(payload).hexdigest();assert await read()==upgraded
                await hass.auth.async_update_user(human,group_ids=[GROUP_ID_READ_ONLY]);assert await read() is None
                assert reads==['0.1.0-alpha.138']+['0.1.0-alpha.139']*5,reads
                await native.close();await ordinary.close()
        finally:
            await runner.cleanup();await source._finish(None);await hass.async_block_till_done();await hass.async_stop()
    print(f'PASS genuine Core {version("homeassistant")} same authenticated WS across synthetic App version A→B, strict bytes/version/role/channel refusal; no executable code, no real App upgrade or discovery proof')

if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),60))

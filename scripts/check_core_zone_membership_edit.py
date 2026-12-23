"""Real disposable Core native zone editor: synthetic registry only, no device command."""
import argparse
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import socket
import tempfile

from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.components.network import network
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from test_native_workspace_install_core import DOMAIN, ROOT, boot, enroll, no_adapters


async def run(expected_core):
    assert version('homeassistant') == expected_core
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix='pilotsuite-core-zone-editor-') as temp:
        shutil.copytree(ROOT/'custom_components'/DOMAIN, Path(temp)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
        hass = await boot(temp, port=port)
        try:
            await enroll(hass, 'native_workspace')
            admin = await hass.auth.async_create_user('Synthetic admin', group_ids=[GROUP_ID_ADMIN])
            reader = await hass.auth.async_create_user('Synthetic reader', group_ids=[GROUP_ID_USER])
            labels = lr.async_get(hass)
            general = labels.async_create('Habitus Zone').label_id
            tag = labels.async_create('Fixture Editor').label_id
            preserved = labels.async_create('Existing independent mark').label_id
            area = ar.async_get(hass).async_create('Fixture Editor', labels={tag})
            registry = er.async_get(hass)
            anchor = registry.async_get_or_create('binary_sensor', 'fixture', 'editor_anchor', suggested_object_id='fixture_editor_anchor').entity_id
            candidate = registry.async_get_or_create('light', 'fixture', 'editor_candidate', suggested_object_id='fixture_editor_candidate').entity_id
            registry.async_update_entity(anchor, area_id=area.id, labels={tag,general})
            registry.async_update_entity(candidate, labels={preserved})
            hass.states.async_set(anchor, 'on', {'device_class':'occupancy'})
            hass.states.async_set(candidate, 'off', {'friendly_name':'Fixture New Light'})
            origin = f'http://127.0.0.1:{port}'
            async with ClientSession() as session:
                async def login(actor):
                    refresh = await hass.auth.async_create_refresh_token(actor, client_id=origin+'/')
                    sock = await session.ws_connect(origin+'/api/websocket')
                    assert (await sock.receive_json())['type'] == 'auth_required'
                    await sock.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                    assert (await sock.receive_json())['type'] == 'auth_ok'
                    return sock
                async def rpc(sock, ident, route, **fields):
                    await sock.send_json({'id':ident,'type':DOMAIN+'/'+route,**fields})
                    result = await sock.receive_json()
                    assert result['id'] == ident, result
                    return result
                async def ok(sock, ident, route, **fields):
                    result=await rpc(sock,ident,route,**fields)
                    assert result['success'], result
                    return result['result']
                ws=await login(admin)
                try:
                    diag=await ok(ws,1,'workspace_diagnostics')
                    assert diag['native_entry'] is True
                    initial=await ok(ws,2,'workspace',anchor=anchor,include_zone_membership_review=True)
                    assert candidate in {row['entity'] for row in initial['zone_membership_review']['candidates']}
                    assert candidate not in {row['entity'] for row in initial['label_membership']['items']}
                    base={'anchor':anchor,'entity':candidate}
                    inspect=await ok(ws,3,'zone_label_membership',action='inspect',**base)
                    assert inspect['present'] is False and inspect['label']==tag
                    plan=await ok(ws,4,'zone_label_membership',action='preview',present=True,revision=inspect['revision'],**base)
                    assert registry.async_get(candidate).labels=={preserved}
                    saved=await ok(ws,5,'zone_label_membership',action='save',present=True,revision=inspect['revision'],preview=plan['preview'],**base)
                    assert saved['present'] is True and registry.async_get(candidate).labels=={preserved,tag}
                    current=await ok(ws,6,'workspace',anchor=anchor,include_zone_membership_review=True)
                    direct=next(row for row in current['label_membership']['items'] if row['entity']==candidate)
                    assert direct['label_ids']==[tag]
                    assert registry.async_get(candidate).area_id is None and hass.states.get(candidate).state=='off'
                    replay=await rpc(ws,7,'zone_label_membership',action='save',present=True,revision=inspect['revision'],preview=plan['preview'],**base)
                    assert replay['success'] is False
                    other=await login(reader)
                    try:
                        denied=await rpc(other,1,'zone_label_membership',action='inspect',**base)
                        assert denied['success'] is False
                    finally:
                        await other.close()
                    assert registry.async_get(candidate).labels=={preserved,tag}
                finally:
                    await ws.close()
        finally:
            await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: enrolled native workspace, new entity discovered, scoped add + exact membership readback, preserved label and physical area, no device action, replay/nonadmin denied')


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expected-core',required=True)
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),60))

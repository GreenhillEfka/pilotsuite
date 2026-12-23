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
                    from custom_components.pilotsuite_single_action.native import NATIVE_BACKEND_BUILD
                    assert diag['native_backend_build']==NATIVE_BACKEND_BUILD and len(NATIVE_BACKEND_BUILD)==64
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
                        denied=await rpc(other,2,'workspace_diagnostics')
                        assert denied['success'] is False and 'native_backend_build' not in str(denied)
                    finally:
                        await other.close()
                    assert registry.async_get(candidate).labels=={preserved,tag}
                    # Actual scoped workspace projection keeps intentional
                    # service labels separate from the exclusive control paths.
                    other_tag=labels.async_create('Fixture Shared Terrace').label_id
                    other_area=ar.async_get(hass).async_create('Fixture Shared Terrace',labels={other_tag})
                    other_anchor=registry.async_get_or_create('binary_sensor','fixture','shared_anchor',suggested_object_id='shared_anchor').entity_id
                    registry.async_update_entity(other_anchor,area_id=other_area.id,labels={other_tag,general})
                    hass.states.async_set(other_anchor,'off',{'device_class':'occupancy'})
                    third_tag=labels.async_create('Fixture Foreign Room').label_id
                    third_area=ar.async_get(hass).async_create('Fixture Foreign Room',labels={third_tag})
                    third_anchor=registry.async_get_or_create('binary_sensor','fixture','foreign_anchor',suggested_object_id='foreign_anchor').entity_id
                    registry.async_update_entity(third_anchor,area_id=third_area.id,labels={third_tag,general})
                    hass.states.async_set(third_anchor,'off',{'device_class':'occupancy'})
                    shared=[]
                    for domain,key in (('media_player','shared_player'),('media_player','same_name'),('vacuum','shared_vacuum')):
                        entity=registry.async_get_or_create(domain,'fixture',key,suggested_object_id=key).entity_id
                        registry.async_update_entity(entity,area_id=area.id,labels={tag,other_tag})
                        hass.states.async_set(entity,'docked' if domain=='vacuum' else 'idle',{'friendly_name':'Same Name','supported_features':0})
                        shared.append(entity)
                    hidden=registry.async_get_or_create('media_player','fixture','hidden_player',suggested_object_id='hidden_player').entity_id
                    from homeassistant.helpers.entity_registry import RegistryEntryHider
                    registry.async_update_entity(hidden,area_id=area.id,labels={tag,other_tag},hidden_by=RegistryEntryHider.USER)
                    hass.states.async_set(hidden,'idle',{'friendly_name':'Hidden'})
                    foreign=registry.async_get_or_create('media_player','fixture','foreign_player',suggested_object_id='foreign_player').entity_id
                    registry.async_update_entity(foreign,area_id=third_area.id,labels={third_tag})
                    hass.states.async_set(foreign,'idle',{'friendly_name':'Same Name'})
                    # A genuine ordinary workspace scope with both projection domains.
                    from custom_components.pilotsuite_single_action import native
                    from unittest.mock import patch
                    media=registry.async_get_or_create('media_player','fixture','local_media',suggested_object_id='local_media').entity_id
                    camera=registry.async_get_or_create('camera','fixture','local_camera',suggested_object_id='local_camera').entity_id
                    for e in (media,camera):
                        registry.async_update_entity(e,area_id=area.id,labels={tag})
                        hass.states.async_set(e,'idle',{'friendly_name':'Local fixture','supported_features':0})
                    data={'passes':0,'visits':0,'calls':0,'area':0,'label':0,'acl':0}
                    class Counted(list):
                        def __iter__(self):
                            data['passes']+=1
                            for item in super().__iter__():
                                data['visits']+=1;yield item
                    baseline=native.project_player_domains
                    def counted(anchor,rows,area_lookup,device_lookup,valid_label,can_read,**kwargs):
                        data['calls']+=1
                        def wrap(name,fn):
                            def call(*args):data[name]+=1;return fn(*args)
                            return call
                        return baseline(anchor,Counted(rows),wrap('area',area_lookup),device_lookup,wrap('label',valid_label),wrap('acl',can_read),**kwargs)
                    with patch.object(native,'project_player_domains',counted):
                        projection=await ok(ws,9,'workspace',anchor=anchor,include_device_scope=True)
                    assert projection['device_scope']['players']==[media] and projection['device_scope']['cameras']==[camera],projection['device_scope']
                    assert data['calls']==1 and data['passes']==2,data
                    print('Combined genuine workspace projection:',data,flush=True)
                    # No cache across requests: withdraw the camera label and
                    # confirm the very next full workspace snapshot omits it.
                    registry.async_update_entity(camera,labels=set())
                    withdrawn=await ok(ws,13,'workspace',anchor=anchor,include_device_scope=True)
                    assert withdrawn['device_scope']['players']==[media] and withdrawn['device_scope']['cameras']==[]
                    registry.async_update_entity(camera,labels={tag})
                    IDs={entity:registry.async_get(entity).id for entity in shared}
                    for ident,(selected,expected_tag) in enumerate(((anchor,tag),(other_anchor,other_tag)),14):
                        scoped=await ok(ws,ident,'workspace',anchor=selected,include_device_scope=True)
                        rows=[row for row in scoped['label_membership']['items'] if row['relation']=='shared_service']
                        assert {row['entity'] for row in rows}==set(shared),(selected,rows)
                        assert all(row['label_ids']==[expected_tag] for row in rows)
                        assert not set(shared)&{row['entity'] for row in scoped['members']+scoped['vacuums']}
                        assert not set(shared)&set(scoped['device_scope']['players'])
                        assert hidden not in {row['entity'] for row in scoped['label_membership']['items']}
                        assert foreign not in {row['entity'] for row in scoped['label_membership']['items']}
                    third=await ok(ws,16,'workspace',anchor=third_anchor,include_device_scope=True)
                    assert not set(shared)&{row['entity'] for row in third['label_membership']['items']}
                    assert all(registry.async_get(entity).area_id==area.id and registry.async_get(entity).id==IDs[entity]
                               and registry.async_get(entity).labels=={tag,other_tag} for entity in shared)
                finally:
                    await ws.close()
        finally:
            await hass.async_stop()
    print(f'PASS genuine Core {expected_core}: enrolled native workspace, new entity discovered, scoped add + exact membership readback, preserved label and physical area, no device action, replay/nonadmin denied')


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expected-core',required=True)
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),60))

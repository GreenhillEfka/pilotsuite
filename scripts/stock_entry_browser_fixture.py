"""Stock product app with an empty local store and a synthetic read-only HA registry."""

import asyncio
import json
from copy import deepcopy
from contextlib import ExitStack
from dataclasses import replace
from pathlib import Path
import sys

from unittest.mock import AsyncMock, patch

from aiohttp import ClientSession, web

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from product_evidence_shell_fixture import start_site

PREFIX = '/api/hassio_ingress/stock-entry-fixture'
SNAPSHOT = {
    'areas': [{'area_id': 'office', 'name': 'Laborbüro', 'labels': ['office_zone']},
              {'area_id': 'store', 'name': 'Laborlager', 'labels': ['store_zone']},
              {'area_id': 'conflict', 'name': 'Laborkonflikt', 'labels': ['store_zone_shared']},
              {'area_id': 'conflict_other', 'name': 'Zweiter Konflikt', 'labels': ['store_zone_shared']},
              {'area_id': 'office_annex', 'name': 'Labornebenraum', 'labels': ['office_zone']}],
    'labels': [{'label_id': 'habitus_zone', 'name': 'Habitus Zone'},
               {'label_id': 'office_zone', 'name': 'Bürozuordnung'},
               {'label_id': 'store_zone', 'name': 'Lagerzuordnung'},
               {'label_id': 'store_zone_shared', 'name': 'Geteilt'}],
    'devices': [],
    'entities': [
        {'entity_id': 'binary_sensor.office_anchor', 'name': 'Laborbüro', 'area_id': 'office',
         'platform': 'template', 'unique_id': 'office-anchor', 'labels': ['habitus_zone', 'office_zone']},
        {'entity_id': 'automation.office_light', 'name': 'Laborlicht', 'platform': 'automation',
         'unique_id': 'office-light', 'labels': ['office_zone']},
        {'entity_id': 'light.tagged', 'name': 'Direkt markierte Leuchte', 'area_id': 'office',
         'platform': 'demo', 'unique_id': 'tagged', 'labels': ['office_zone']},
        {'entity_id': 'light.location_only', 'name': 'Nur im Bereich', 'area_id': 'office',
         'platform': 'demo', 'unique_id': 'location-only', 'labels': []},
        {'entity_id': 'binary_sensor.store_anchor', 'name': 'Laborlager', 'area_id': 'store',
         'platform': 'template', 'unique_id': 'store-anchor', 'labels': ['habitus_zone', 'store_zone']},
        {'entity_id': 'binary_sensor.conflict_anchor', 'name': 'Laborkonflikt', 'area_id': 'conflict',
         'platform': 'template', 'unique_id': 'conflict-anchor', 'labels': ['habitus_zone', 'store_zone_shared']},
        {'entity_id': 'binary_sensor.other_anchor', 'name': 'Zweiter Konflikt', 'area_id': 'conflict_other',
         'platform': 'template', 'unique_id': 'other-anchor', 'labels': ['habitus_zone', 'store_zone_shared']},
        {'entity_id': 'light.annex', 'name': 'Leuchte im Nebenraum', 'area_id': 'office_annex',
         'platform': 'demo', 'unique_id': 'annex-only', 'labels': []},
        {'entity_id': 'light.ambiguous', 'name': 'Mehrdeutige Leuchte', 'area_id': 'office',
         'platform': 'demo', 'unique_id': 'duplicate-detail', 'labels': ['office_zone']},
        {'entity_id': 'light.ambiguous_other', 'area_id': 'office', 'platform': 'demo',
         'unique_id': 'duplicate-detail', 'labels': ['office_zone']},
        {'entity_id': 'light.disabled', 'name': 'Deaktivierte Leuchte', 'area_id': 'office',
         'platform': 'demo', 'unique_id': 'disabled-detail', 'labels': ['office_zone'], 'disabled_by': 'user'},
    ],
    'states': [{'entity_id': 'binary_sensor.office_anchor', 'state': 'off',
                'attributes': {'device_class': 'occupancy'}},
               {'entity_id': 'automation.office_light', 'state': 'on', 'attributes': {}},
               {'entity_id': 'light.tagged', 'state': 'off', 'attributes': {}},
               {'entity_id': 'light.location_only', 'state': 'off', 'attributes': {}},
               {'entity_id': 'binary_sensor.store_anchor', 'state': 'off', 'attributes': {'device_class': 'occupancy'}},
               {'entity_id': 'binary_sensor.conflict_anchor', 'state': 'off', 'attributes': {'device_class': 'occupancy'}},
               {'entity_id': 'binary_sensor.other_anchor', 'state': 'off', 'attributes': {'device_class': 'occupancy'}},
               {'entity_id': 'light.annex', 'state': 'on', 'attributes': {}}],
}
# Two anchors claim the conflict label; the office label legitimately covers a second area.
for entity, name, value, attrs in (
    ('sensor.temperature', 'Labortemperatur', '21.5', {'device_class':'temperature','unit_of_measurement':'°C'}),
    ('sensor.humidity', 'Laborfeuchte', 'unavailable', {'device_class':'humidity','unit_of_measurement':'%'}),
    ('sensor.power', 'Laborleistung', '0', {'device_class':'power','unit_of_measurement':'W'}),
    ('sensor.lux', 'Laborhelligkeit', '0', {'device_class':'illuminance','unit_of_measurement':'lx'}),
    ('sensor.energy', 'Laborenergie', '112', {'device_class':'energy','unit_of_measurement':'kWh'}),
    ('input_number.read_only_limit', 'Laborgrenzwert', '0', {'unit_of_measurement':'lx'}),
    ('climate.office', 'Laborheizung', 'heat', {'temperature':20,'current_temperature':19,'temperature_unit':'°C'}),
    ('media_player.office', 'Laborplayer', 'paused', {}),
):
    SNAPSHOT['entities'].append({'entity_id':entity, 'name':name, 'platform':'demo', 'unique_id':entity, 'labels':['office_zone']})
    SNAPSHOT['states'].append({'entity_id':entity, 'state':value, 'attributes':attrs})


def camera_media_arrival(counts, path):
    # Exact same isolated paths as the browser fixture; no request payload,
    # credentials, remote URL or media bytes are retained. The gateway's
    # existing forward/404 behavior is unchanged by the audit.
    if path == '/api/hls/'+'b'*64+'/master_playlist.m3u8':
        counts['fifth'] = min(2, counts['fifth'] + 1)
    elif path == '/api/hls/'+'a'*64+'/master_playlist.m3u8':
        counts['other'] = min(2, counts['other'] + 1)
    elif path == '/api/camera_proxy/camera.fixture_camera':
        counts['snapshot'] = min(2, counts['snapshot'] + 1)
    elif 'camera_proxy' in path or '/api/hls/' in path:
        counts['foreign'] = min(2, counts['foreign'] + 1)


async def serve(directory, phase):
    import os
    audit_camera = phase == 'empty' and os.environ.get('PILOTSUITE_TEST_CAMERA_SEMANTIC') in ('mini','full')
    camera_media = dict(fifth=0, other=0, snapshot=0, foreign=0)

    data = Path(directory)
    os.environ.update(PILOTSUITE_CANONICAL_BUILD='1', PILOTSUITE_DATA_DIR=directory,
                      PILOTSUITE_OPTIONS=str(data / 'options.json'),
                      PILOTSUITE_HA_WS_URL='ws://127.0.0.1:1/core/websocket')
    settings = replace(Settings.load(), ingress_allowed_peers=('127.0.0.1',))
    assert settings.canonical_build and not settings.supervisor_token
    assert not settings.golden_zone_area_ids and not settings.product_run_catalog_sha256
    app = create_app(settings)
    service = app[SERVICE_KEY]
    snapshot = deepcopy(SNAPSHOT)
    version_fixture=os.environ.get('PILOTSUITE_TEST_VERSION_ATTESTATION')
    if version_fixture:
        snapshot['entities'].append({'entity_id':'update.fixture_renamed','platform':'hassio',
            'unique_id':'0d79c5e8_pilotsuite_version_latest','labels':[]})
        snapshot['states'].append({'entity_id':'update.fixture_renamed',
            'state':'unavailable' if version_fixture=='unknown' else 'on',
            'attributes':{'installed_version':'0.1.0-alpha.135','latest_version':'0.1.0-alpha.999','in_progress':False}})

    if phase == 'control-read-only':
        snapshot['entities'].append({'entity_id':'switch.lab_socket', 'name':'Laborsteckdose',
                                     'platform':'demo', 'unique_id':'socket-fixture', 'labels':['office_zone']})
        snapshot['states'].append({'entity_id':'switch.lab_socket', 'state':'unavailable', 'attributes':{}})
    if os.environ.get('PILOTSUITE_TEST_NATIVE_ZONE_ENTRY') == '1':
        next(row for row in snapshot['entities'] if row['entity_id']=='light.tagged')['device_id']='office_native_device'
        snapshot['devices'].append({'id':'office_native_device', 'name':'Laborgerät', 'area_id':'office', 'labels':['office_zone']})
        snapshot['entities'].append({'entity_id':'sensor.inherited_native', 'platform':'demo', 'unique_id':'inherited-native',
                                     'device_id':'office_native_device', 'labels':[]})
    if phase == 'galaxy':
        snapshot['entities'].append({'entity_id':'sensor.group_lux', 'name':'Labor-Sammelsensor',
                                     'platform':'group', 'unique_id':'group-lux', 'labels':['office_zone']})
        snapshot['states'].append({'entity_id':'sensor.group_lux', 'state':'0', 'attributes':{
            'device_class':'illuminance', 'unit_of_measurement':'lx',
            'entity_id':['sensor.lux', 'sensor.foreign_private', 'sensor.lux']}})
        for row in snapshot['entities']:
            row['id'] = 'core-' + row['entity_id']
        snapshot['devices'].append({'id':'bench', 'name':'Laborgerät', 'area_id':'store', 'labels':[]})
        for row in snapshot['entities']:
            if row['entity_id'] in {'sensor.lux', 'light.tagged', 'sensor.humidity', 'light.location_only', 'binary_sensor.office_anchor', 'sensor.group_lux'}:
                row['device_id'] = 'bench'
        for row in snapshot['states']:
            if row['entity_id'] == 'sensor.lux':
                row['last_reported'] = '2026-01-02T03:04:05+00:00'
            if row['entity_id'] == 'light.tagged':
                row['state'] = 'unknown'
    if phase == 'fraction':
        next(row for row in snapshot['states'] if row['entity_id'] == 'sensor.lux')['state'] = '0.0001'
    label = 'office_zone'
    if phase == 'mismatch':
        label = 'alternate_profile'
        snapshot['labels'].append({'label_id': label, 'name': 'Anderes Profil'})
        next(row for row in snapshot['entities'] if row['entity_id'] == 'binary_sensor.office_anchor')['labels'].append(label)
    service.client.snapshot = AsyncMock(side_effect=lambda **_: deepcopy(snapshot))
    if phase == 'galaxy':
        service.client.automation_config = AsyncMock(return_value={
            'triggers':[{'trigger':'numeric_state','entity_id':'sensor.lux','below':10}],
            'actions':[{'action':'light.turn_on','target':{'entity_id':['light.tagged','light.location_only']}}],
        })
    if phase == 'routine-review':
        service.client.automation_config = AsyncMock(return_value={
            'triggers':[{'trigger':'state','entity_id':'binary_sensor.office_anchor','to':'off'}],
            'actions':[{'action':'light.turn_off','target':{'entity_id':'light.tagged'}}],
        })
    if phase == 'status-list':
        snapshot['devices'].append({'id':'office_device', 'name':'Laborgerät', 'area_id':'office', 'labels':['office_zone']})
        snapshot['entities'].extend([
            {'entity_id':'sensor.device_part', 'name':'Geräteteil', 'device_id':'office_device', 'platform':'demo', 'unique_id':'part', 'labels':[]},
            {'entity_id':'sensor.missing', 'name':'Fehlende Meldung', 'platform':'demo', 'unique_id':'missing', 'labels':['office_zone']},
            {'entity_id':'sensor.unknown', 'name':'Unbekannter Messwert', 'platform':'demo', 'unique_id':'unknown', 'labels':['office_zone']},
            {'entity_id':'script.office_demo', 'name':'Laborskript', 'platform':'script', 'unique_id':'script', 'labels':['office_zone']},
            {'entity_id':'timer.existing', 'name':'Vorhandener Timer', 'platform':'timer', 'unique_id':'timer', 'labels':['office_zone']},
        ])
        snapshot['states'].extend([
            {'entity_id':'sensor.device_part', 'state':'0', 'attributes':{'device_class':'power','unit_of_measurement':'W'}},
            {'entity_id':'sensor.unknown', 'state':'unknown', 'attributes':{}},
            {'entity_id':'script.office_demo', 'state':'off', 'attributes':{}},
            {'entity_id':'timer.existing', 'state':'active', 'attributes':{'duration':'00:07:00'}},
        ])
        service.client.automation_config = AsyncMock(return_value={
            'triggers':[{'trigger':'numeric_state','entity_id':'sensor.lux','below':'input_number.missing'}],
            'actions':[{'action':'light.turn_on','target':{'entity_id':['light.tagged','{{ states.target }}']}}],
        })
        service.client.script_config = AsyncMock(return_value={'sequence':[{'action':'light.turn_off','target':{'entity_id':'light.tagged'}}]})
    app_runner, proxy = web.AppRunner(app), None
    owner_fixture = ExitStack()
    await app_runner.setup()
    if version_fixture:await service.refresh(reason='disposable-version-fixture',stream_resync=True)
    try:
        if os.environ.get('PILOTSUITE_TEST_SYNTHETIC_INVENTORY_OWNER') == '1':
            # Only the existing synthetic stock-inventory browser cases opt in.
            # The actual HA client stays tokenless; this is a fixture-owned
            # current actor for the existing GET projection, not a Supervisor.
            from pilotsuite import hermes_catalog_api as authority
            assert not service.client._token
            actor = 'a' * 32
            fixture_token = 'fixture-only-stock-owner'
            fixture_scope = replace(settings, supervisor_token=fixture_token)
            service.settings = fixture_scope
            def synthetic_ingress_actor(request, current):
                transport = request.transport
                peer = transport.get_extra_info('peername') if transport is not None else None
                if (current is fixture_scope and request.method == 'GET'
                        and request.path == '/api/v1/habitus-inventory'
                        and request.remote == '127.0.0.1' and isinstance(peer, tuple)
                        and peer[0] == '127.0.0.1'):
                    return actor
                return None
            async def synthetic_verify_admin(token, current, *, native_panel=False):
                return (not native_panel and token == fixture_token and current == actor
                        and authority.current_human_admin([{'id':actor,'is_active':True,
                            'system_generated':False,'is_owner':True,'group_ids':['system-admin']}], current))
            owner_fixture.enter_context(patch.object(authority, 'ingress_actor', side_effect=synthetic_ingress_actor))
            owner_fixture.enter_context(patch.object(authority, 'verify_admin', side_effect=synthetic_verify_admin))
        assert await service.zones.list() == []
        seeded_id = None
        if phase in ('seeded', 'fraction', 'mismatch'):
            anchor = 'binary_sensor.office_anchor'
            lux = 'sensor.lux'
            setup = {'schema':'pilotsuite-zone-structure-v1', 'label_id':label,
                     'members':{anchor:{'identity':{'entity_id':anchor,'platform':'template','unique_id':'office-anchor'},
                                        'roles':['Habitus Zone']}},
                     'ha_links':{'illuminance_source':{'entity_id':lux,
                                 'identity':{'entity_id':lux,'platform':'demo','unique_id':lux}}}}
            seeded = await service.zones.save({'name':'Manuelles Laborprofil', 'area_ids':['office'],
                'extra_entity_ids':['light.location_only'], 'enabled':False, 'profile':'observe'}, setup=setup)
            seeded_id = seeded['zone_id']
            await service.context.configure(seeded_id, seeded['revision'], {'temperature':['sensor.temperature']}, False)
        expected = await service.zones.list()
        expected_context = await service.context.get(seeded_id) if seeded_id else None
        backend = await start_site(app_runner, '127.0.0.1')
        async with ClientSession(auto_decompress=False, trust_env=False) as session:
            async def forward(request):
                if not request.raw_path.startswith(PREFIX + '/'):
                    raise web.HTTPNotFound()
                if request.method != 'GET':
                    raise web.HTTPMethodNotAllowed(request.method, ['GET'])
                async with session.get(f'http://127.0.0.1:{backend}' + request.raw_path[len(PREFIX):],
                                       headers={'X-Ingress-Path': PREFIX}, allow_redirects=False) as response:
                    headers = {k: v for k, v in response.headers.items()
                               if k.lower() not in ('connection', 'transfer-encoding')}
                    return web.Response(status=response.status, headers=headers, body=await response.read())

            if audit_camera:
                @web.middleware
                async def camera_origin_audit(request, handler):
                    camera_media_arrival(camera_media, request.path)
                    return await handler(request)
                gateway = web.Application(middlewares=[camera_origin_audit])
            else:
                gateway = web.Application()
            gateway.router.add_get('/{tail:.*}', forward, allow_head=False)
            proxy = web.AppRunner(gateway)
            await proxy.setup()
            port = await start_site(proxy, '127.0.0.1')
            print(json.dumps({'workspace': f'http://127.0.0.1:{port}{PREFIX}/',
                              'root': f'http://127.0.0.1:{backend}/'}), flush=True)
            if phase in ('attention','status-list','galaxy'):
                from pilotsuite.ha.client import HomeAssistantError
                before = {p.name:p.read_bytes() for p in data.glob('*.sqlite*')}
                while line := await asyncio.to_thread(sys.stdin.readline):
                    command = line.strip()
                    if command == 'offline':
                        service.client.snapshot.side_effect = HomeAssistantError('synthetic source loss')
                    elif command == 'online':
                        service.client.snapshot.side_effect = lambda **_: deepcopy(snapshot)
                    elif command == 'rule-counts' and phase == 'status-list':
                        print(json.dumps({'automation': service.client.automation_config.await_count,
                                          'script': service.client.script_config.await_count}), flush=True)
                        continue
                    elif phase == 'galaxy' and command in ('rename', 'replace'):
                        copy = deepcopy(snapshot)
                        for row in copy['entities']:
                            if row['entity_id'] == 'sensor.lux':
                                if command == 'rename':
                                    row['entity_id'] = 'sensor.lux_renamed'
                                    next(state for state in copy['states'] if state['entity_id'] == 'sensor.group_lux')['attributes']['entity_id'] = ['sensor.lux_renamed']
                                else:
                                    row['id'] = 'core-replacement'
                        if command == 'rename':
                            next(row for row in copy['states'] if row['entity_id'] == 'sensor.lux')['entity_id'] = 'sensor.lux_renamed'
                        service.client.snapshot.side_effect = lambda **_: deepcopy(copy)
                    else:
                        raise ValueError(command)
                    print(json.dumps({'applied': command}), flush=True)
                assert {p.name:p.read_bytes() for p in data.glob('*.sqlite*')} == before
            else:
                await asyncio.to_thread(sys.stdin.buffer.read)
            assert await service.zones.list() == expected, 'Native reads must not create or alter local profiles'
            if seeded_id:
                assert await service.context.get(seeded_id) == expected_context, 'Native reads must preserve custom roles'
    finally:
        try:
            if proxy is not None:
                await proxy.cleanup()
            await app_runner.cleanup()
        finally:
            owner_fixture.close()
            service.settings = settings
            assert not service.client._token
    if audit_camera:
        print(json.dumps({'camera_media_audit': camera_media}), flush=True)


if __name__ == '__main__':
    asyncio.run(serve(sys.argv[1], sys.argv[2]))

"""Canonical app, disposable SQLite, synthetic HA registry and a counted local write boundary."""
import asyncio
import json
import os
from copy import deepcopy
from pathlib import Path
import sys
from typing import Any
from unittest.mock import AsyncMock

from aiohttp import web
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.ha.client import HomeAssistantError
from stock_entry_browser_fixture import SNAPSHOT
from product_evidence_shell_fixture import start_site


async def serve(directory, resume, replacement):
    data = Path(directory)
    snapshot: dict[str, Any] = deepcopy(SNAPSHOT)
    snapshot['entities'].append({'entity_id': 'scene.store_quiet', 'name': 'Lagerszene',
        'area_id': 'store', 'platform': 'scene', 'unique_id': 'store-quiet', 'labels': ['store_zone']})
    snapshot['states'].append({'entity_id': 'scene.store_quiet', 'state': 'unknown', 'attributes': {}})
    snapshot['devices'].append({'id': 'office-device', 'name': 'Laborgerät', 'area_id': 'office', 'labels': ['office_zone']})
    next(row for row in snapshot['entities'] if row['entity_id'] == 'sensor.temperature')['device_id'] = 'office-device'
    snapshot['entities'].append({'entity_id': 'light.old', 'name': 'Alte Leuchte', 'area_id': 'office',
        'platform': 'demo', 'unique_id': 'replacement' if replacement else 'original', 'labels': []})
    app = create_app(Settings(data, data / 'options.json', canonical_build=True, supervisor_token='',
                              ingress_allowed_peers=('127.0.0.1',)))
    service = app[SERVICE_KEY]
    service.client.snapshot = AsyncMock(side_effect=lambda **_: deepcopy(snapshot))
    service.client.zone_labels = AsyncMock(side_effect=lambda: deepcopy(snapshot['labels']))
    writes, ha_writes = [], []

    def deny(method):
        async def rejected(*args, **kwargs):
            ha_writes.append(method)
            raise AssertionError(f'Unexpected HA action: {method}')
        return rejected

    for name in ('zone_set_metadata', 'zone_create_label', 'zone_output_service', 'zone_create_storage_helper',
                 'zone_create_binary_sensor', 'call_bounded_service', 'helper_create_timer', 'helper_delete_timer'):
        setattr(service.client, name, deny(name))

    @web.middleware
    async def ledger(request, handler):
        if request.method == 'GET':
            return await handler(request)
        writes.append({'method': request.method, 'path': request.path})
        if (os.environ.get('PILOTSUITE_TEST_HERMES_DENIED_ROUTE') == '1'
                and request.method == 'POST' and request.path == '/api/v1/chat/hermes-models'):
            response = await handler(request)
            writes[-1]['status'] = response.status
            return response
        if request.method != 'PATCH' or request.path not in {f'/api/v1/zones/{z}' for z in ids.values()}:
            raise web.HTTPMethodNotAllowed(request.method, ['GET'])
        response = await handler(request)
        writes[-1]['status'] = response.status
        return response

    app.middlewares.insert(0, ledger)
    runner = web.AppRunner(app)
    await runner.setup()
    ids = {}
    try:
        for task in service._tasks:
            task.cancel()
        await asyncio.gather(*service._tasks, return_exceptions=True)
        service._tasks = []
        await service.world.replace(deepcopy(snapshot))
        existing = await service.zones.list()
        if not resume:
            assert not existing
            for key, name, areas, member in [('office', 'Laborprofil Büro', ['office', 'office_annex'], 'sensor.temperature'),
                                             ('store', 'Laborprofil Lager', ['store'], 'scene.store_quiet')]:
                anchor = f'binary_sensor.{key}_anchor'
                members = {}
                for eid, role in [(anchor, 'Habitus Zone'), (member, 'Habitus Status')]:
                    row = next(r for r in snapshot['entities'] if r['entity_id'] == eid)
                    members[eid] = {'identity': {k: row[k] for k in ('entity_id', 'platform', 'unique_id')}, 'roles': [role]}
                if key == 'office':
                    members['light.old'] = {'identity': {'entity_id': 'light.old', 'platform': 'demo', 'unique_id': 'original'},
                                            'roles': ['Habitus Bedienung']}
                links = {'illuminance_source': {'entity_id': 'sensor.lux', 'identity': {
                    'entity_id': 'sensor.lux', 'platform': 'demo', 'unique_id': 'sensor.lux'}}} if key == 'office' else {}
                saved = await service.zones.save({'name': name, 'area_ids': areas,
                    'extra_entity_ids': sorted(members), 'enabled': False, 'profile': 'observe'},
                    setup={'schema': 'pilotsuite-zone-structure-v1', 'label_id': f'{key}_zone',
                           'members': members, 'ha_links': links})
                ids[key] = saved['zone_id']
        else:
            assert len(existing) == 2, 'restart must read exactly the two previously saved zones'
            for zone in existing:
                ids[zone['area_ids'][0]] = zone['zone_id']
        port = await start_site(runner, '127.0.0.1')
        print(json.dumps({'url': f'http://127.0.0.1:{port}/', 'ids': ids}), flush=True)
        while line := await asyncio.to_thread(sys.stdin.readline):
            command = line.strip()
            if command in ('remove-zone-label', 'remove-anchor-marker', 'replace-anchor', 'change-anchor-class',
                           'duplicate-anchor-identity', 'unavailable-inventory', 'detach-during-module-read'):
                # Only change the authoritative upstream fixture, not the editor's runtime catalog.
                entity_id = 'binary_sensor.office_anchor'
                anchor = next(row for row in snapshot['entities'] if row['entity_id'] == entity_id)
                if command == 'replace-anchor':
                    anchor['unique_id'] += '-replacement'
                elif command == 'change-anchor-class':
                    next(row for row in snapshot['states'] if row['entity_id'] == entity_id)['attributes']['device_class'] = 'door'
                elif command == 'duplicate-anchor-identity':
                    snapshot['entities'].append({**anchor, 'entity_id': 'binary_sensor.duplicate',
                                                 'disabled_by': 'user', 'labels': []})
                elif command == 'unavailable-inventory':
                    service.client.snapshot.side_effect = HomeAssistantError('synthetic unavailable registry')
                elif command == 'detach-during-module-read':
                    def registry_after_detach():
                        anchor['labels'].remove('office_zone')
                        return deepcopy(snapshot['entities'])
                    service.client.zone_output_registry = AsyncMock(side_effect=registry_after_detach)
                else:
                    anchor['labels'].remove('office_zone' if command == 'remove-zone-label' else 'habitus_zone')
                print(json.dumps({'changed': command}), flush=True)
                continue
            assert command == 'snapshot'
            print(json.dumps({'writes': writes, 'ha_writes': ha_writes, 'zones': await service.zones.list(),
                'contexts': {key: await service.context.get(zid) for key, zid in ids.items()}}), flush=True)
    finally:
        await runner.cleanup()


if __name__ == '__main__':
    asyncio.run(serve(sys.argv[1], '--resume' in sys.argv, '--replacement' in sys.argv))

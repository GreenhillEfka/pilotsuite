"""Stock inventory GET with native HA read doubles, never incident or live HA."""
from copy import deepcopy
from dataclasses import replace
from datetime import datetime, timedelta, UTC
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.ha.client import HomeAssistantClient, HomeAssistantError


class ZoneFavoriteTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.app = create_app(Settings(root, root/'options.json', canonical_build=True,
                                       ingress_allowed_peers=('127.0.0.1',)))
        self.client = await self.enterAsyncContext(TestClient(TestServer(self.app)))

    async def test_native_favorites_reach_existing_inventory(self):
        now = datetime.now(UTC)
        anchor, label = 'binary_sensor.fixture', 'east'
        automation, controller, executor = 'automation.media', 'script.entry', 'script.plan'
        room, central, saved = 'input_select.room', 'input_select.central', 'input_text.saved'
        player, catalog = 'media_player.fixture', 'sensor.fixture'
        ids = [anchor, automation, controller, executor, room, central, saved, player, catalog]
        registry = {eid: dict(entity_id=eid, id=f'{i + 1:032x}', unique_id=f'native-{i}',
                              platform=eid.split('.')[0], labels=[]) for i, eid in enumerate(ids)}
        registry[anchor].update(platform='template', labels=['habitus_zone', label], area_id=label)
        registry[player].update(platform='sonos', config_entry_id='sonos-entry')
        registry[catalog].update(platform='sonos', config_entry_id='sonos-entry')
        definitions = {
            automation: {'actions': [{'action': controller, 'data': {'room': 'fixture'}}]},
            controller: {'sequence': [{'action': executor}]},
            executor: {'sequence': [{'variables': {'plan': '{{ native_plan() }}'}}]},
        }
        ref = lambda eid: dict(entity_id=eid, registry_id=registry[eid]['id'])
        revision = lambda config: sha256(json.dumps(config, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()
        binding = dict(schema='pilotsuite-zone-sonos-favorite-v1', zone=ref(anchor), label=label,
                       valid_until=(now + timedelta(hours=1)).isoformat(),
                       rules=[ref(eid) | {'revision': revision(definitions[eid])} for eid in (automation, controller, executor)],
                       sources={name: ref(eid) for name, eid in (('room_choice', room), ('central_choice', central),
                                ('saved', saved), ('player', player), ('catalog', catalog))},
                       saved_keys={'room': 'r', 'central': 'c'}, catalog_max_age_seconds=300)
        foreign = dict(entity_id='binary_sensor.foreign', id='f'*32, unique_id='foreign',
                       platform='template', labels=['habitus_zone', 'west'], area_id='west')
        snapshot = dict(config={}, devices=[], entities=[*registry.values(), foreign],
                        areas=[dict(area_id=label, labels=[label]), dict(area_id='west', labels=['west'])],
                        labels=[dict(label_id=x) for x in ('habitus_zone', label, 'west')], states=[])

        states = {}
        for eid, value, attrs in [(anchor, 'off', {'device_class': 'occupancy'}),
                ('binary_sensor.foreign', 'off', {'device_class': 'occupancy'}),
                (room, 'FV:room', {'options': ['FV:room', 'FV:obsolete']}),
                (central, 'FV:central', {'options': ['FV:central']}),
                (saved, '{"r":"FV:saved-room","c":"FV:saved-central"}', {}),
                (player, 'idle', {}), (catalog, '4', {'items': {'FV:room': 'Raum <Titel>', 'FV:central': 'Zentral',
                    'FV:saved-room': 'Raum gespeichert', 'FV:saved-central': 'Zentral gespeichert'}})]:
            states[eid] = dict(entity_id=eid, state=value, attributes=attrs, last_reported=now.isoformat())
        snapshot['states'] = list(states.values())
        service = self.app[SERVICE_KEY]
        path = '/api/v1/habitus-inventory'

        def configure(document):
            raw = json.dumps(document).encode()
            (service.settings.data_dir / 'zone-sonos-favorite-evidence.json').write_bytes(raw)
            service.settings = replace(service.settings, canonical_build=True, supervisor_token='fixture', zone_sonos_favorite_sha256=sha256(raw).hexdigest())

        async def verified_inventory():
            # This canonical projection fixture has no real Supervisor.
            # Only the existing local snapshot/stock replay is read.
            from pilotsuite import hermes_catalog_api as authority
            with patch.object(authority,'ingress_actor',return_value='a'*32), patch.object(authority,'verify_admin',AsyncMock(return_value=True)) as verify:
                response=await self.client.get(path)
                self.assertEqual(verify.await_count,2)
                return response

        async def read(fetch, definition=None):
            definition = definition or definitions.__getitem__
            with (patch.object(service.client, 'snapshot', AsyncMock(side_effect=fetch)) as state_read,
                  patch.object(service.client, 'automation_config', AsyncMock(side_effect=definition)) as automation_read,
                  patch.object(service.client, 'script_config', AsyncMock(side_effect=definition)) as script_read):
                response = await verified_inventory()
                data = await response.json()
                return response, data, (state_read.await_count, automation_read.await_count, script_read.await_count)

        async def views(fetch=None, definition=None, calls=None):
            response, data, count = await read(fetch or (lambda **_: deepcopy(snapshot)), definition)
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            if calls is not None:
                self.assertEqual(count, calls)
            by_zone = {item['anchor_id']: item for item in data['items']}
            self.assertIn('binary_sensor.foreign', by_zone)
            self.assertNotIn('sonos_favorite', by_zone['binary_sensor.foreign'])
            return by_zone[anchor].get('sonos_favorite')

        configure(binding)
        good = dict(room_choice='Raum <Titel>', saved_room='Raum gespeichert', central_choice='Zentral',
                    saved_central='Zentral gespeichert', effective='Unbekannt · Favoritenzweig nicht belegt.')
        self.assertEqual(await views(calls=(2, 2, 4)), good)

        # Also take the stock transport through a real local WebSocket. A new
        # command would break this strict ledger, including a refresh or write.
        snapshot_commands = dict(zip(('get_config', 'config/area_registry/list', 'config/device_registry/list',
                                      'config/entity_registry/list', 'get_states', 'config/label_registry/list'),
                                     ('config', 'areas', 'devices', 'entities', 'states', 'labels')))
        ledger = []

        async def upstream(request):
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            await ws.send_json({'type': 'auth_required'})
            self.assertEqual((await ws.receive_json())['type'], 'auth')
            await ws.send_json({'type': 'auth_ok'})
            async for message in ws:
                command = message.json()
                kind = command['type']
                eid = command.get('entity_id')
                ledger.append((kind, eid))
                if kind in ('automation/config', 'script/config'):
                    result = {'config': definitions[eid]}
                else:
                    result = snapshot[snapshot_commands[kind]]
                await ws.send_json({'id': command['id'], 'type': 'result', 'success': True, 'result': result})
            return ws

        replay = web.Application()
        replay.router.add_get('/ws', upstream)
        async with TestServer(replay) as endpoint:
            client = HomeAssistantClient(str(endpoint.make_url('/ws').with_scheme('ws')), 'replay', read_only=True)
            try:
                with patch.object(service, 'client', client):
                    response = await verified_inventory()
                    self.assertEqual(response.status, 200)
                    parsed = await response.json()
                    self.assertEqual(next(row['sonos_favorite'] for row in parsed['items'] if row['anchor_id'] == anchor), good)
                    self.assertEqual((await self.client.post(path)).status, 405)
            finally:
                await client.close()
        self.assertEqual(ledger, ([(kind, None) for kind in snapshot_commands] +
                         [('automation/config', automation), ('script/config', controller), ('script/config', executor)]) * 2)

        with self.subTest('fresh and independently bound fields survive a missing room helper'):
            old_id = registry[room]['id']
            registry[room]['id'] = 'e'*32
            self.assertEqual(await views(), good | {'room_choice': 'Unbekannt'})
            registry[room]['id'] = old_id

        with self.subTest('stale favorite is not a fallback'):
            states[room]['state'] = 'FV:obsolete'
            self.assertEqual(await views(), good | {'room_choice': 'Veralteter Favorit'})
            states[room]['state'] = 'FV:room'

        with self.subTest('stale and foreign catalog cannot supply any titles'):
            for updated, entry in [(now - timedelta(seconds=301), 'sonos-entry'), (now, 'foreign-entry')]:
                states[catalog]['last_reported'] = updated.isoformat()
                registry[catalog]['config_entry_id'] = entry
                self.assertEqual(await views(), good | dict.fromkeys(
                    ('room_choice', 'saved_room', 'central_choice', 'saved_central'), 'Unbekannt · Katalog nicht belegt'))
            states[catalog]['last_reported'] = now.isoformat()
            registry[catalog]['config_entry_id'] = 'sonos-entry'

        with self.subTest('duplicate saved keys cannot become values'):
            previous = states[saved]['state']
            states[saved]['state'] = '{"r":"FV:room","\\u0072":"FV:central","c":"FV:saved-central"}'
            self.assertEqual(await views(), good | {'saved_room': 'Unbekannt', 'saved_central': 'Unbekannt'})
            states[saved]['state'] = previous

        with self.subTest('expired or foreign binding does not read configs or switch zones'):
            for rejected in [binding | {'valid_until': (now - timedelta(seconds=1)).isoformat()},
                             binding | {'label': 'west'}]:
                configure(rejected)
                self.assertIsNone(await views(calls=(1, 0, 0)))
            configure(binding)

        with self.subTest('a pin mismatch cannot use the binding'):
            exact = service.settings
            service.settings = replace(exact, zone_sonos_favorite_sha256='0'*64)
            self.assertIsNone(await views(calls=(1, 0, 0)))
            service.settings = exact

        with self.subTest('stale revision refuses the entire binding'):
            result = await views(definition=lambda eid: definitions[eid] | {'mode': 'changed'}, calls=(1, 1, 0))
            self.assertEqual(result, good | dict.fromkeys(
                ('room_choice', 'saved_room', 'central_choice', 'saved_central'),
                'Unbekannt · Native Regelrevision stimmt nicht überein.'))

        with self.subTest('controller changes between the two native reads'):
            first = iter([True, False])
            def drifting(eid):
                return definitions[eid] | {'mode': 'changed'} if eid == controller and not next(first) else definitions[eid]
            result = await views(definition=drifting, calls=(2, 2, 3))
            self.assertEqual(result['room_choice'], 'Unbekannt · Aktuelle native Regelbindung nicht bestätigt.')

        with self.subTest('same-name anchor is replaced during the native read'):
            second = deepcopy(snapshot)
            second['entities'][0]['id'] = 'e'*32
            responses = iter([deepcopy(snapshot), second])
            result = await views(fetch=lambda **_: next(responses), calls=(2, 1, 2))
            self.assertEqual(result['room_choice'], 'Unbekannt · Native Zonen- oder Quellbindung hat sich geändert.')

        with self.subTest('inventory source lost while reading, then recovered'):
            response, data, count = await read([snapshot, HomeAssistantError('source down')])
            self.assertEqual((response.status, data['source_status'], data['items'], count),
                             (503, 'unavailable', [], (2, 1, 2)))
            self.assertEqual(await views(), good)

        self.assertEqual((await self.client.post(path)).status, 405)
        service.settings = replace(service.settings, ingress_allowed_peers=('172.30.32.2',))
        with patch.object(service.client, 'snapshot', AsyncMock()) as denied:
            self.assertEqual((await self.client.get(path)).status, 403)
            denied.assert_not_awaited()

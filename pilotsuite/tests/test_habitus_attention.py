"""Synthetic replay of the stock native inventory's attention projection."""
import asyncio
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.habitus_inventory import project_inventory
from pilotsuite.core.settings import Settings

NOW = '2026-01-02T03:04:05+00:00'
OLD = '2026-01-01T03:04:05+00:00'


def entity(eid, *, zone=None, area=None, uid=None, **extra):
    return dict(entity_id=eid, name=eid, area_id=area, labels=[zone] if zone else [],
                platform='test', unique_id=uid or eid, in_registry=True, **extra)


def reading(eid, state, *, reported=NOW, updated=OLD):
    attrs = {'device_class': 'illuminance', 'unit_of_measurement': 'lx'} if eid.startswith('sensor.') else {}
    return dict(entity_id=eid, state=state, last_reported=reported, last_updated=updated, attributes=attrs)


class HabitusAttentionTest(unittest.TestCase):
    def setUp(self):
        self.areas = [dict(area_id=z, labels=[z]) for z in ('east', 'west')]
        self.labels = [dict(label_id=z) for z in ('habitus_zone', 'east', 'west')]
        self.catalog = []
        self.states = {}
        for zone in ('east', 'west'):
            anchor = entity(f'binary_sensor.{zone}', zone=zone, area=zone, device_class='occupancy') | {
                'labels': [zone, 'habitus_zone']}
            self.add(anchor, reading(anchor['entity_id'], 'off', reported=OLD))
        self.saved = []

    def add(self, row, state=None):
        self.catalog.append(row)
        if state is not None:
            self.states[row['entity_id']] = state

    def project(self, *, status='current', cadence=None, **kwargs):
        return project_inventory(self.catalog, self.areas, self.saved, labels=self.labels,
                                 source_status=status, source_at=NOW if status == 'current' else None,
                                 current_states=self.states, **kwargs,
                                 **({'periodic_max_age': cadence} if cadence is not None else {}))

    def hints(self, **kwargs):
        return self.project(**kwargs).get('attention', {}).get('items')

    def test_explicit_member_failures_are_distinct_and_never_come_from_context(self):
        for name, state in [('upstream_loss', 'unavailable'), ('unset', 'unknown'), ('zero', '0')]:
            eid = f'sensor.{name}'
            self.add(entity(eid, zone='east', area='east'), reading(eid, state))
        self.add(entity('sensor.no_state', zone='east'))
        self.add(entity('sensor.context_only', area='east', device_labels=['east']),
                 reading('sensor.context_only', 'unavailable'))
        self.add(entity('sensor.unbound', area='west'))
        result = self.project()
        found = {row['entity_id']: row for row in result.get('attention', {}).get('items', [])}
        self.assertEqual({eid: row['reason'] for eid, row in found.items()}, {
            'sensor.no_state': 'state_missing', 'sensor.unset': 'state_unknown',
            'sensor.upstream_loss': 'state_unavailable'})
        for eid, row in found.items():
            self.assertEqual(row['destination'], {'anchor_id': 'binary_sensor.east', 'entity_id': eid})
            self.assertNotIn('reading', row)
        east = next(item for item in result['items'] if item['anchor_id'] == 'binary_sensor.east')
        zero = next(row for row in east['physical_inventory']['entities'] if row['id'] == 'sensor.zero')
        self.assertEqual(zero['reading']['state'], '0')

    def test_staleness_requires_proven_periodicity_and_the_report_timestamp(self):
        for name, stamp in [('stale', OLD), ('fresh_unchanged', NOW), ('no_report', None),
                            ('future', '2027-01-01T00:00:00+00:00'), ('event_style', OLD)]:
            eid = f'sensor.{name}'
            self.add(entity(eid, zone='east'), reading(eid, '0', reported=stamp))
        cadence = {('sensor', 'test', f'sensor.{name}'): 60 for name in
                   ('stale', 'fresh_unchanged', 'no_report', 'future')}
        cadence[('binary_sensor', 'test', 'binary_sensor.east')] = 60
        self.assertEqual(self.hints(cadence=cadence), [dict(reason='measurement_stale',
            anchor_id='binary_sensor.east', entity_id='sensor.stale',
            destination=dict(anchor_id='binary_sensor.east', entity_id='sensor.stale'))])

    def test_native_binding_gaps_do_not_navigate_to_unverified_targets(self):
        self.add(entity('sensor.ambiguous', zone='east', uid='collision'))
        self.add(entity('sensor.other', uid='collision', disabled=True))
        self.add(entity('sensor.no_key', zone='east') | {'unique_id': None})
        self.add(entity('binary_sensor.untagged', area='loose', device_class='presence') |
                 {'labels': ['habitus_zone']})
        self.areas.append(dict(area_id='loose', labels=[]))
        hints = self.hints()
        self.assertIsNotNone(hints)
        self.assertEqual({(row['anchor_id'], row.get('entity_id'), row['reason']) for row in hints}, {
            ('binary_sensor.east', 'sensor.ambiguous', 'binding_ambiguous'),
            ('binary_sensor.east', 'sensor.no_key', 'binding_missing'),
            ('binary_sensor.untagged', None, 'binding_missing')})
        self.assertTrue(all('entity_id' not in row['destination'] for row in hints))

    def test_replacement_is_proven_against_a_saved_identity_never_linked(self):
        self.save_east()
        self.add(entity('sensor.expected', zone='west', uid='replacement'), reading('sensor.expected', '0'))
        self.assertEqual(self.hints(), [dict(reason='identity_replaced', anchor_id='binary_sensor.east',
            entity_id='sensor.expected', destination=dict(anchor_id='binary_sensor.east'))])
        self.add(entity('sensor.renamed', zone='east', uid='original'), reading('sensor.renamed', '0'))
        self.assertEqual(self.hints(), [])

    def save_east(self):
        anchor = dict(entity_id='binary_sensor.east', platform='test', unique_id='binary_sensor.east')
        old = dict(entity_id='sensor.expected', platform='test', unique_id='original')
        self.saved = [({'zone_id': 'local-east', 'name': 'East', 'revision': 1}, {
            'label_id': 'east', 'members': {
                anchor['entity_id']: {'identity': anchor, 'roles': ['Habitus Zone']},
                old['entity_id']: {'identity': old, 'roles': []}}, 'ha_links': {}})]

    def test_renamed_saved_target_outside_zone_never_redirects_to_old_slot(self):
        self.save_east()
        self.add(entity('sensor.expected', zone='east', uid='replacement'), reading('sensor.expected', 'unavailable'))
        self.add(entity('sensor.renamed', zone='west', uid='original'), reading('sensor.renamed', '0'))
        self.assertEqual(self.hints(), [dict(reason='binding_missing', anchor_id='binary_sensor.east',
            entity_id='sensor.expected', destination=dict(anchor_id='binary_sensor.east'))])

    def test_saved_target_at_ambiguous_slot_is_not_reported_missing(self):
        self.save_east()
        self.add(entity('sensor.expected', zone='east', uid='collision'))
        self.add(entity('sensor.duplicate', uid='collision', disabled=True))
        self.assertEqual(self.hints(), [dict(reason='binding_ambiguous', anchor_id='binary_sensor.east',
            entity_id='sensor.expected', destination=dict(anchor_id='binary_sensor.east'))])

    def test_confirmed_saved_member_is_not_missing_merely_because_its_label_is_inherited(self):
        self.save_east()
        self.add(entity('sensor.expected', uid='original', device_labels=['east']), reading('sensor.expected', '0'))
        self.assertEqual(self.hints(), [])

    def test_saved_anchor_replacement_has_no_navigation_to_replacement_zone(self):
        self.save_east()
        self.catalog[0]['unique_id'] = 'replacement-anchor'
        self.add(entity('sensor.expected', zone='east'), reading('sensor.expected', 'unavailable'))
        data = self.project()
        self.assertTrue(data['items'][0]['native_anchor_valid'])
        self.assertEqual(data['attention']['items'], [dict(reason='identity_replaced', anchor_id='binary_sensor.east')])

    def test_healthy_source_loss_and_recovery_with_no_input_mutation(self):
        before = deepcopy((self.catalog, self.states, self.areas, self.saved))
        self.assertEqual(self.project().get('attention'), {'status': 'current', 'items': []})
        lost = self.project(status='unavailable')
        self.assertEqual(lost.get('attention'), {'status': 'unavailable', 'items': []})
        self.assertEqual(lost['items'], [])
        self.assertEqual(self.hints(), [])
        self.assertEqual((self.catalog, self.states, self.areas, self.saved), before)

    def test_deduplicates_distinct_paths_to_the_same_issue(self):
        self.add(entity('sensor.multiple_paths', zone='east', area='east', device_labels=['east']),
                 reading('sensor.multiple_paths', 'unknown'))
        self.assertEqual([row['reason'] for row in self.hints()], ['state_unknown'])

    def test_limit_withholds_all_hints_without_erasing_native_inventory(self):
        self.add(entity('sensor.missing', zone='east'))
        with patch('pilotsuite.core.habitus_attention.ATTENTION_BUDGET', 1):
            result = self.project()
        self.assertEqual(result['total'], 2)
        self.assertEqual(result['attention'], {'status': 'limit_exceeded', 'items': []})


class HabitusAttentionHttpTest(unittest.IsolatedAsyncioTestCase):
    async def test_stock_inventory_over_loopback_withdraws_and_recovers_without_extra_reads(self):
        anchor, sensor, rule = 'binary_sensor.east', 'sensor.lux', 'automation.fixture'
        snapshot = {
            'get_config': {}, 'config/area_registry/list': [{'area_id': 'east', 'labels': ['east']}],
            'config/device_registry/list': [],
            'config/entity_registry/list': [entity(anchor, zone='east', area='east') |
                                            {'labels': ['east', 'habitus_zone']}, entity(sensor, zone='east'),
                                            entity(rule, zone='east')],
            'get_states': [reading(anchor, 'off', reported=OLD) | {'attributes': {'device_class': 'occupancy'}},
                           reading(sensor, 'unavailable'), reading(rule, 'off')],
            'config/label_registry/list': [{'label_id': key} for key in ('east', 'habitus_zone')],
        }
        commands = []
        source_online = True

        async def upstream(request):
            if not source_online:
                raise web.HTTPServiceUnavailable()
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            await ws.send_json({'type': 'auth_required'})
            self.assertEqual((await ws.receive_json())['type'], 'auth')
            await ws.send_json({'type': 'auth_ok'})
            async for msg in ws:
                command = msg.json()
                kind = command['type']
                commands.append(kind)
                await ws.send_json({'id': command['id'], 'type': 'result', 'success': kind in snapshot,
                                    'result': snapshot.get(kind)})
            return ws

        fake_ha = web.Application()
        fake_ha.router.add_get('/ws', upstream)
        async with TestServer(fake_ha) as ha:
            with TemporaryDirectory() as tmp:
                root = Path(tmp)
                settings = Settings(root, root / 'options.json', canonical_build=True,
                                    supervisor_token='fixture', ha_ws_url=str(ha.make_url('/ws').with_scheme('ws')),
                                    ingress_allowed_peers=('127.0.0.1',))
                app = create_app(settings)
                async with TestClient(TestServer(app)) as client:
                    service = app[SERVICE_KEY]
                    for task in service._tasks:
                        task.cancel()
                    await asyncio.gather(*service._tasks, return_exceptions=True)
                    service._tasks.clear()
                    commands.clear()
                    before = {p.name: p.read_bytes() for p in root.glob('*.sqlite*')}
                    self.assertTrue(before)
                    path = '/api/v1/habitus-inventory'
                    # Loopback stock projection fixture has no Supervisor ingress authority.
                    # Mock only the explicit actor lookup for these existing inventory reads.
                    async def verified_inventory():
                        from pilotsuite import hermes_catalog_api as authority
                        from unittest.mock import AsyncMock
                        with patch.object(authority,'ingress_actor',return_value='a'*32), patch.object(authority,'verify_admin',AsyncMock(return_value=True)) as verify:
                            response=await client.get(path)
                            self.assertEqual(verify.await_count,2)
                            return response
                    first = await verified_inventory()
                    self.assertEqual((first.status, first.headers['Cache-Control']), (200, 'no-store'))
                    data = await first.json()
                    self.assertEqual(data['items'][0]['member_coverage'], {
                        'status': 'current', 'entities': 2, 'devices': 0, 'automations': 1, 'scripts': 0})
                    self.assertEqual(data['native_objects'][0]['reading'],
                                     {'kind': 'automation_enabled', 'state': 'off'})
                    self.assertEqual(data.get('attention'), {'status': 'current', 'items': [dict(
                        anchor_id=anchor, entity_id=sensor, reason='state_unavailable',
                        destination=dict(anchor_id=anchor, entity_id=sensor))]})
                    source_online = False
                    failure = await verified_inventory()
                    self.assertEqual(failure.status, 503)
                    lost = await failure.json()
                    self.assertEqual(lost.get('attention'), {'status': 'unavailable', 'items': []})
                    self.assertEqual(lost['items'], [])
                    self.assertEqual(lost['native_objects'], [])
                    source_online = True
                    snapshot['get_states'][1] = reading(sensor, '0', reported=OLD)
                    recovered = await verified_inventory()
                    self.assertEqual(recovered.status, 200)
                    readback = await recovered.json()
                    self.assertEqual(readback.get('attention'), {'status': 'current', 'items': []})
                    self.assertEqual(readback['native_objects'], data['native_objects'])
                    fresh_sensor = next(row for row in readback['items'][0]['physical_inventory']['entities']
                                        if row['id'] == sensor)
                    self.assertEqual((fresh_sensor['reading_status'], fresh_sensor['reading']['state']), ('reported', '0'))
                    # The locked/graph paths do not opt in. Each healthy public
                    # inventory read attempts just the one bounded light-rule read.
                    self.assertEqual(commands, (list(snapshot) + ['automation/config']) * 2)
                    # Preserve a valid legacy inventory even if there is not
                    # enough capacity for the new attention envelope itself.
                    legacy = {key: value for key, value in data.items() if key != 'attention'}
                    legacy['items'] = [{k: v for k, v in zone.items() if k != 'light_configuration'}
                                       for zone in data['items']]
                    ceiling = len(json.dumps(legacy).encode())
                    for spare in (0, 60):
                        snapshot['get_states'][1] = reading(sensor, 'unavailable')
                        with patch('pilotsuite.core.habitus_inventory.LIVE_INVENTORY_RESPONSE_BUDGET', ceiling + spare):
                            limited = await verified_inventory()
                            self.assertEqual(limited.status, 200)
                            self.assertLessEqual(len(await limited.read()), ceiling + spare)
                            limited_data = await limited.json()
                            self.assertEqual(limited_data['items'], legacy['items'])
                            self.assertEqual(limited_data.get('attention'),
                                             {'status': 'limit_exceeded', 'items': []} if spare else None)
                    self.assertEqual(commands, (list(snapshot) + ['automation/config']) * 4)
                    self.assertEqual({p.name: p.read_bytes() for p in root.glob('*.sqlite*')}, before)

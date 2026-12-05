"""Local product/SDK contract checks only; these are not live Atlas acceptance."""
from datetime import UTC, datetime, timedelta
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.brain_current import PROVIDER, project_current_habitus
from pilotsuite.core.habitus_inventory import project_inventory
from pilotsuite.core.settings import Settings
from test_habitus_inventory import anchor, saved


ZONE = 'hz_' + 'a' * 32
SCOPE = ZONE + ':3'
SENSOR = 'sensor.private_lux'
DEVICE = 'private-device'
AT = datetime(2026, 1, 1, tzinfo=UTC)
ROUTE = '/api/v1/product-atlas/current'


def inputs(*, unique='lux-id', direct=True, value='0', device_id=DEVICE, device_label=True, device_present=True):
    zone, profile = saved(0, zone_id=ZONE)
    profile['ha_links']['illuminance_source'] = dict(entity_id=SENSOR,
        identity=dict(entity_id=SENSOR, platform='template', unique_id='lux-id'))
    row = dict(entity_id=SENSOR, platform='template', unique_id=unique, device_class='illuminance',
               in_registry=True, area_id='a0', device_id=device_id, labels=['zone_0'] if direct else [])
    states = [dict(entity_id=SENSOR, state=value, attributes=dict(device_class='illuminance', unit_of_measurement='lx', private='omit'))]
    devices = [dict(id=DEVICE, area_id='a0', labels=['zone_0'] if device_label else [])] if device_present else []
    snapshot = dict(config={}, areas=[dict(area_id='a0', labels=['zone_0'])], devices=devices, states=states,
                    labels=[dict(label_id='habitus_zone'), dict(label_id='zone_0')],
                    entities=[anchor(0, 'a0'), row])
    return snapshot, [(zone, profile)]


def inventory(**kwargs):
    h, zones = inputs(**kwargs)
    return project_inventory(h['entities'], h['areas'], zones, source_status='current', source_at=AT.isoformat(),
                             current_states={r['entity_id']:r for r in h['states']}, labels=h['labels'],
                             require_registered_saved_labels=True, devices=h['devices'])


class CurrentProjection(TestCase):
    def test_exact_input_and_minimized_bytes(self):
        data = inventory()
        result = project_current_habitus(data, SCOPE, now=AT, saved_profiles=inputs()[1])
        self.assertEqual(result['status'], 'prepared', result)
        snapshot = json.loads(result['snapshot'])
        pin = sha256(result['snapshot'].encode()).hexdigest()
        self.assertEqual(json.loads(result['manifest'])['snapshot_sha256'], pin)
        self.assertEqual(result['snapshot_sha256'], pin)
        self.assertEqual(snapshot['provider'], PROVIDER)
        self.assertEqual([edge['type'] for edge in snapshot['edges']], ['contains_device', 'device_exposes_entity'])
        zone, device, sensor = [node['id'] for node in snapshot['nodes']]
        self.assertEqual([(edge['from'], edge['to']) for edge in snapshot['edges']], [(zone, device), (device, sensor)])
        source, = snapshot['sources']
        text = result['originals'][source['sha256']]
        self.assertEqual(sha256(text.encode()).hexdigest(), source['sha256'])
        self.assertEqual(source['locator'], '1')
        self.assertIn('0 lx', text)
        self.assertIn('Messzeitpunkt nicht belegt', text)
        for private in (ZONE, SENSOR, DEVICE, 'zone_0', 'lux-id', 'binary_sensor', 'omit', 'Gespeichert'):
            self.assertNotIn(private, str(result))

    def test_missing_replaced_and_stale_fail_closed(self):
        for data, scope, now, reason in (
            (None, SCOPE, AT, 'inventory_unavailable'),
            (inventory(), SCOPE, AT + timedelta(seconds=61), 'inventory_read_not_current'),
            (inventory(), ZONE + ':4', AT, 'zone_binding_unconfirmed'),
            (inventory(unique='replacement'), SCOPE, AT, 'sensor_binding_unconfirmed'),
            (inventory(direct=False), SCOPE, AT, 'sensor_binding_unconfirmed'),
            (inventory(device_id=None), SCOPE, AT, 'entity_device_registry_link_missing'),
            (inventory(device_present=False), SCOPE, AT, 'device_registry_entry_unconfirmed'),
            (inventory(device_label=False), SCOPE, AT, 'direct_zone_device_binding_missing'),
            (inventory(value='unavailable'), SCOPE, AT, 'sensor_reading_unavailable'),
        ):
            with self.subTest(reason=reason):
                self.assertEqual(project_current_habitus(data, scope, now=now, saved_profiles=inputs()[1]), {'status':'hold', 'reason':reason})


class CurrentProductRoute(IsolatedAsyncioTestCase):
    async def test_other_confirmed_anchor_label_cannot_publish(self):
        data, zones = inputs()
        data['entities'][0]['labels'].append('unrelated')
        data['entities'][1]['labels'] = ['unrelated']
        data['devices'][0]['labels'] = ['unrelated']
        data['areas'][0]['labels'] = ['unrelated']
        data['labels'].append(dict(label_id='unrelated'))
        with TemporaryDirectory() as temp:
            root = Path(temp)
            app = create_app(Settings(root, root / 'options.json', canonical_build=True,
                product_atlas_current_scope=SCOPE, ingress_allowed_peers=('127.0.0.1',)))
            async with TestClient(TestServer(app)) as client:
                with patch('pilotsuite.app._saved_habitus_profiles', new=AsyncMock(return_value=(zones, {}))), \
                        patch.object(app[SERVICE_KEY].client, 'snapshot', new=AsyncMock(return_value=data)):
                    response = await client.get(ROUTE)
                    self.assertEqual(response.status, 503)
                    self.assertEqual(await response.json(), {'status': 'hold', 'reason': 'zone_binding_unconfirmed'})

    async def test_real_route_reuses_reader_and_withholds_on_loss(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            with patch('pilotsuite.app._saved_habitus_profiles', new_callable=AsyncMock) as profiles:
                source, zones = inputs()
                profiles.return_value = zones, {}
                for scope, peers, expected in (('', ('127.0.0.1',), 404), (SCOPE, (), 403),
                                                (SCOPE, ('127.0.0.1',), 200)):
                    app = create_app(Settings(root, root / 'options.json', canonical_build=True,
                        product_atlas_current_scope=scope, ingress_allowed_peers=peers))
                    async with TestClient(TestServer(app)) as client:
                        query = AsyncMock(return_value=source)
                        with patch.object(app[SERVICE_KEY].client, 'snapshot', query):
                            result = await client.get(ROUTE)
                            self.assertEqual(result.status, expected)
                            if expected != 200:
                                query.assert_not_awaited()
                                continue
                            query.assert_awaited_once_with(include_labels=True)
                            self.assertEqual(result.headers['Cache-Control'], 'no-store')
                            self.assertEqual((await result.json())['status'], 'prepared')
                            self.assertEqual((await client.get(ROUTE + '?zone=other')).status, 400)
                            self.assertEqual((await client.post(ROUTE)).status, 405)
                            query.return_value = None
                            failed = await client.get(ROUTE)
                            self.assertEqual(failed.status, 503)
                            self.assertEqual(await failed.json(), {'status':'hold', 'reason':'inventory_unavailable'})
                            self.assertEqual(query.await_count, 2)

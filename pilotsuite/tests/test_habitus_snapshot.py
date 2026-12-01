"""Offline, pinned registry projection reaches the authenticated-in-HA inventory route only."""
import hashlib
import json
import os
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings


class HabitusSnapshotTest(unittest.IsolatedAsyncioTestCase):
    async def test_inventory_serves_pseudonymous_snapshot_without_claiming_live_roles(self):
        doc = {'schema': 'pilotsuite-ha-lab-inventory-v1', 'observed_at': '2026-11-29T11:00:00+00:00',
               'anchors': 1, 'areas': [{'area_id': 'a01', 'labels': ['l01']},
                                       {'area_id': 'a02', 'labels': ['l01']}],
               'labels': ['habitus_zone', 'l01'], 'devices': [{'id': 'd01', 'area_id': 'a01', 'labels': []}],
               'catalog': [{'entity_id': 'binary_sensor.z01', 'name': 'Z01', 'area_id': 'a01', 'direct_area_id':'a01',
                            'labels': ['habitus_zone', 'l01'], 'platform': 'p01', 'unique_id': 'u01',
                            'in_registry': True, 'device_class': 'occupancy'},
                           {'entity_id': 'automation.e01', 'labels': ['l01'], 'platform': 'p02',
                            'unique_id': 'u02', 'in_registry': True}]}
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            options = root / 'options.json'
            source = root / 'ha-lab-inventory.json'
            def publish(value):
                raw = json.dumps(value).encode()
                source.write_bytes(raw)
                options.write_text(json.dumps({'ha_lab_inventory_sha256': hashlib.sha256(raw).hexdigest()}))
            async def start(peers):
                with patch.dict(os.environ, {'PILOTSUITE_DATA_DIR': tmp, 'PILOTSUITE_OPTIONS': str(options),
                        'PILOTSUITE_LOCAL_KNOWLEDGE_MODE': 'off', 'SUPERVISOR_TOKEN': ''}):
                    settings = replace(Settings.load(), ingress_allowed_peers=peers)
                client = TestClient(TestServer(create_app(settings)))
                await client.start_server()
                return client
            route = '/api/v1/habitus-inventory'
            publish(doc)
            async with await start(('127.0.0.1',)) as client:
                reply = await client.get(route)
                self.assertEqual(reply.status, 200)
                self.assertEqual(reply.headers['Cache-Control'], 'no-store')
                data = await reply.json()
                self.assertEqual((data['source_status'], data['observed_at'], data['total']),
                                 ('lab_snapshot', doc['observed_at'], 1))
                zone, = data['items']
                self.assertEqual((zone['name'], zone['status'], zone['reason'], zone['edges']),
                                 ('Z01', 'unreadable', 'snapshot_saved_bindings_not_read', []))
                self.assertTrue(zone['native_anchor_valid'])
                self.assertEqual(zone['area_labels'][0]['status'], 'ambiguous')
                self.assertEqual(len(zone['physical_inventory']['devices']), 1)
                rule, = data['native_objects']
                edge, = rule['zone_links']
                self.assertEqual(edge['kind'], 'unresolved_label_context')
                self.assertEqual((await client.get('/api/v1/habitus-inventory?source=live')).status, 200)
                self.assertEqual((await client.post(route)).status, 405)
                source.write_bytes(b'{}')
                invalid = await client.get(route)
                self.assertEqual(invalid.status, 503)
                failed = await invalid.json()
                self.assertEqual(failed['source_status'], 'lab_snapshot_unavailable')
                self.assertEqual(failed['source'], data['source'])
                source.unlink()
                self.assertEqual((await client.get(route)).status, 503)
            publish(dict(doc, catalog=[dict(doc['catalog'][0], name='Private real name'), doc['catalog'][1]]))
            async with await start(('127.0.0.1',)) as client:
                self.assertEqual((await client.get(route)).status, 503)
            publish(doc)
            async with await start(()) as client:
                self.assertEqual((await client.get(route)).status, 403)

    def test_repinned_conflicting_direct_or_inherited_location_is_rejected(self):
        from pilotsuite.core.habitus_snapshot import load_habitus_snapshot
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for direct in (False, True):
                with self.subTest(direct=direct):
                    row = {'entity_id': 'binary_sensor.z01', 'area_id': 'a01', 'device_id': 'd01',
                           'labels': ['habitus_zone'], 'in_registry': True, 'platform':'p01',
                           'unique_id':'u01', 'device_class':'occupancy'}
                    if direct:
                        row['direct_area_id'] = 'a02'
                    doc = {'schema':'pilotsuite-ha-lab-inventory-v1', 'observed_at':'2026-11-29T11:00:00+00:00',
                           'anchors':1, 'catalog':[row], 'labels':['habitus_zone'],
                           'areas':[{'area_id':aid, 'labels':[]} for aid in ('a01','a02')],
                           'devices':[{'id':'d01', 'area_id':'a02', 'labels':[]}]}
                    raw = json.dumps(doc).encode()
                    (root/'ha-lab-inventory.json').write_bytes(raw)
                    self.assertIsNone(load_habitus_snapshot(root, hashlib.sha256(raw).hexdigest()))

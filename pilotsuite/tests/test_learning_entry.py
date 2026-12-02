"""Exercise the detachable route on Alpha.94 with real SQLite and Ingress middleware."""
import asyncio
import copy
import json
import os
from contextlib import closing
from dataclasses import replace
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import SERVICE_KEY, _habitus_inventory, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.learning_entry_api import register_learning_entry

_INTENT = {'X-PilotSuite-Intent': 'activity-learning-consent-v1'}
_GRANT = {'activity_learning': True, 'context_learning': False}


class LearningEntryTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name)
        app = create_app(Settings(path, path / 'options.json', supervisor_token='', canonical_build=False,
                                  golden_zone_area_ids=('test_zone',), ingress_allowed_peers=('127.0.0.1',)))
        self.app = app
        self.service = service = app[SERVICE_KEY]
        service.settings = replace(service.settings, canonical_build=True)
        anchor = 'binary_sensor.anchor'
        self.anchor = anchor
        self.snapshot = {
            'areas': [{'area_id': 'test_zone', 'name': 'Testzone'}], 'devices': [],
            'labels': [{'label_id': label, 'name': label} for label in ('habitus_zone', 'test_label')],
            'entities': [{'entity_id': anchor, 'platform': 'template', 'unique_id': 'stable-anchor',
                          'area_id': 'test_zone', 'labels': ['habitus_zone', 'test_label']}],
            'states': [{'entity_id': anchor, 'state': 'off', 'attributes': {'device_class': 'occupancy'}}],
        }
        service.start = AsyncMock()
        service.client.snapshot = AsyncMock(side_effect=lambda **_: copy.deepcopy(self.snapshot))
        await service.selections.initialize()
        await service.zones.bootstrap(('test_zone',))
        await service.world.replace(copy.deepcopy(self.snapshot))
        zone, = await service.zones.list()
        setup = {'schema': 'pilotsuite-zone-structure-v1', 'label_id': 'test_label',
                 'members': {anchor: {'identity': {'entity_id': anchor, 'platform': 'template',
                                                   'unique_id': 'stable-anchor'}, 'roles': ['Habitus Zone']}}}
        definition = {key: zone[key] for key in ('name', 'area_ids', 'extra_entity_ids', 'enabled', 'profile')}
        await service.zones.save(definition, 'test_zone', zone['revision'], setup=setup, relevant=[anchor])
        revision = (await service.selections.get('test_zone'))['revision']
        await service.context.configure('test_zone', revision, {'presence': [anchor]}, False)
        self.revision = (await service.selections.get('test_zone'))['revision']
        self.path = '/api/v1/zones/test_zone/learning-entry'
        self.pin = {'anchor_id': anchor, 'revision': str(self.revision)}

    async def start(self, read_inventory=_habitus_inventory, *, allow_consent=True):
        register_learning_entry(self.app, service_key=SERVICE_KEY, read_inventory=read_inventory,
                                allow_consent=allow_consent)
        client = TestClient(TestServer(self.app))
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    def dump(self):
        with closing(sqlite3.connect(self.service.context.path)) as db:
            return list(db.iterdump())

    async def test_pinned_get_is_read_only_even_without_bootstrap_or_maintenance(self):
        client = await self.start()
        before = self.dump()
        with patch.object(self.service.zones, 'bootstrap', side_effect=AssertionError('unexpected bootstrap')), \
             patch.object(self.service.context, 'maintain', side_effect=AssertionError('unexpected maintenance')):
            response = await client.get(self.path, params=self.pin)
        self.assertEqual(response.status, 200)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        data = await response.json()
        self.assertEqual((data['zone_id'], data['anchor_id'], data['revision']), ('test_zone', self.anchor, str(self.revision)))
        self.assertEqual((data['collection_state'], data['context_learning'], data['can_consent']), ('off', False, True))
        self.assertEqual(before, self.dump())

    async def test_consent_requires_purpose_and_cannot_enable_light_context(self):
        client = await self.start()
        intent = {'X-PilotSuite-Intent': 'activity-learning-consent-v1'}
        allowed = {'activity_learning': True, 'context_learning': False}
        before = self.dump()
        for headers, body, expected in (
            ({}, allowed, 403),
            ({**intent, 'Sec-Fetch-Site': 'cross-site'}, allowed, 403),
            (intent, dict(allowed, context_learning=True), 400),
            (intent, dict(allowed, roles={}), 400),
            (intent, {'activity_learning': True}, 400),
        ):
            with self.subTest(headers=headers, body=body):
                result = await client.post(self.path, params=self.pin, json=body, headers=headers)
                self.assertEqual(result.status, expected)
                self.assertEqual(self.dump(), before)
        result = await client.post(self.path, params=self.pin, json=allowed, headers=intent)
        self.assertEqual(result.status, 200)
        ack = await result.json()
        self.assertEqual((ack['learning'], ack['context_learning']), (True, False))
        after = self.dump()
        self.assertNotEqual(after, before)
        stale = await client.post(self.path, params=self.pin, json=allowed, headers=intent)
        self.assertEqual(stale.status, 409)
        current_pin = {**self.pin, 'revision': ack['revision']}
        readback = await client.get(self.path, params=current_pin)
        self.assertEqual(readback.status, 200)
        data = await readback.json()
        self.assertEqual((data['learning'], data['context_learning'], data['can_consent']), (True, False, False))
        duplicate = await client.post(self.path, params=current_pin, json=allowed, headers=intent)
        self.assertEqual(duplicate.status, 409)
        self.assertEqual(after, self.dump())

    async def test_fresh_binding_fails_closed_even_when_runtime_cache_still_has_anchor(self):
        client = await self.start()
        before = self.dump()
        original = copy.deepcopy(self.snapshot['entities'][0])
        for entities in ([], [dict(original, labels=['habitus_zone'])],
                         [original, dict(original, entity_id='binary_sensor.duplicate', disabled_by='user')]):
            self.snapshot['entities'] = entities
            self.assertEqual((await client.get(self.path, params=self.pin)).status, 409)
            response = await client.post(self.path, params=self.pin,
                                         json={'activity_learning': True, 'context_learning': False},
                                         headers={'X-PilotSuite-Intent': 'activity-learning-consent-v1'})
            self.assertEqual(response.status, 409)
            self.assertEqual(before, self.dump())

    async def test_invalid_revision_is_not_normalized(self):
        client = await self.start()
        before = self.dump()
        self.assertEqual((await client.get(self.path, params={**self.pin, 'revision': '0' + str(self.revision)})).status, 400)
        self.assertEqual((await client.get(self.path, params={**self.pin, 'revision': '99'})).status, 409)
        self.assertEqual(before, self.dump())

    async def test_release_can_expose_status_without_allowing_consent(self):
        client = await self.start(allow_consent=False)
        before = self.dump()
        response = await client.get(self.path, params=self.pin)
        self.assertEqual(response.status, 200)
        self.assertFalse((await response.json())['can_consent'])
        self.assertEqual((await client.post(self.path, params=self.pin, json=_GRANT, headers=_INTENT)).status, 403)
        self.assertEqual(before, self.dump())

    async def test_synthetic_projection_is_not_authority(self):
        async def substitute(request):
            view = await _habitus_inventory(request)
            return web.json_response({**json.loads(view.body), 'source': 'offline_example'})

        client = await self.start(substitute)
        before = self.dump()
        self.assertEqual((await client.get(self.path, params=self.pin)).status, 409)
        self.assertEqual((await client.post(self.path, params=self.pin, json=_GRANT, headers=_INTENT)).status, 409)
        self.assertEqual(before, self.dump())

    async def test_consent_rechecks_revision_under_writer_lock_after_registry_read(self):
        projection_ready, release_read = asyncio.Event(), asyncio.Event()

        async def hold_after_read(request):
            result = await _habitus_inventory(request)
            projection_ready.set()
            await release_read.wait()
            return result

        client = await self.start(hold_after_read)
        submit = asyncio.create_task(client.post(self.path, params=self.pin, json=_GRANT, headers=_INTENT))
        try:
            await asyncio.wait_for(projection_ready.wait(), timeout=3)
            async with self.service._projection_lock:
                # Another saved profile can introduce a competing claim without
                # changing the originally selected zone's revision.
                await self.service.zones.save({'name': 'Andere Zone', 'area_ids': [],
                                               'extra_entity_ids': [], 'enabled': False, 'profile': 'observe'})
                self.assertEqual((await self.service.selections.get('test_zone'))['revision'], self.revision)
                before = self.dump()
                release_read.set()
                await asyncio.sleep(0)
            self.assertEqual((await asyncio.wait_for(submit, timeout=3)).status, 409)
            self.assertEqual(before, self.dump())
        finally:
            release_read.set()
            if not submit.done():
                submit.cancel()
                await asyncio.gather(submit, return_exceptions=True)

    @unittest.skipUnless(os.getenv('PILOTSUITE_LEARNING_BROWSER') == '1', 'explicit Chromium check')
    async def test_browser_opens_then_grants_only_after_explicit_confirmation(self):
        client = await self.start()
        node = await asyncio.create_subprocess_exec(
            'node', str(Path(__file__).with_name('learning_entry_browser.cjs')),
            str(client.make_url('/')), str(self.revision),
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        try:
            output, _ = await asyncio.wait_for(node.communicate(), timeout=25)
        finally:
            if node.returncode is None:
                node.kill()
                await node.wait()
        self.assertEqual(node.returncode, 0, output.decode())
        config = await self.service.context.get('test_zone')
        self.assertTrue(config['learning'])
        self.assertFalse(config['context_learning'])
        self.assertEqual((await self.service.selections.get('test_zone'))['revision'], self.revision + 1)

"""Exercise the product routes against a disposable reviewed catalog and world."""

import asyncio
from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.core.organization import empty
from pilotsuite.core.reviewed_product_runs import CATALOG_FILE, CATALOG_SCHEMA, read_reviewed_runs
from pilotsuite.core.settings import Settings
from pilotsuite.product_run_api import register_product_runs
from pilotsuite.service import PilotSuiteService


ZONE = 'hz_' + '1' * 32
REVISION = 9
IDENTITY = {'entity_id': 'automation.presence', 'platform': 'automation', 'unique_id': 'auto-1'}
INSTANCE = 'disposable-local'
SELECTOR = {'run_id': 'run-1', 'source': 'reviewed-fixture', 'revision': '001'}
REQUEST = {'zone_revision': REVISION, 'automation_id': IDENTITY['entity_id'], 'selection': SELECTOR}
STAMP = '2026-11-20T08:00:00Z'


def run_record(instance, run_id=SELECTOR['run_id']):
    return {**SELECTOR, 'run_id': run_id, 'zone_id': ZONE, 'zone_revision': REVISION,
            'automation': IDENTITY, 'observed_at': STAMP, 'answer': 'Reviewed fixture evidence.',
            'evidence': [{'ref': 'fixture-ref', 'observed_at': STAMP, 'text': 'Reviewed trace.'}],
            'attestation': {'kind': 'exact_trace_review', 'review_id': 'fixture-review',
                            'instance_id': instance, 'trace_run_id': run_id,
                            'automation_revision': 'rev-9', 'trace_ref': 'fixture-ref'}}


class ProductRunAdmissionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name).resolve()
        self.reads = []
        self.after_read = None
        self.authority_instance = INSTANCE
        self.authority_registry = None

    async def client_for(self, *runs, instance=INSTANCE, pinned=True, no_authority=False):
        raw = json.dumps({'schema': CATALOG_SCHEMA, 'runs': runs}).encode()
        (self.root / CATALOG_FILE).write_bytes(raw)
        pin = sha256(raw).hexdigest() if pinned else ''
        self.service = PilotSuiteService(Settings(self.root, self.root / 'no-options.json'))
        settings = SimpleNamespace(data_dir=self.root, refresh_interval_seconds=60)
        if instance is not None:
            settings.product_run_instance_id = instance
        self.service.settings = settings
        organization = empty() | {'assignments': {'presence_automations': [IDENTITY]}}
        self.service.zones.list = AsyncMock(return_value=[{'zone_id': ZONE}])
        self.service.selections.get = AsyncMock(return_value={'revision': REVISION})
        self.service.context.get = AsyncMock(return_value={'organization': organization})
        await self.service.world.replace({'entities': [IDENTITY]})
        self.set_healthy()
        loop = asyncio.get_running_loop()

        def reader(data_dir, digest):
            self.reads.append(digest)
            result = read_reviewed_runs(data_dir, digest)
            if self.after_read is not None:
                asyncio.run_coroutine_threadsafe(self.after_read(), loop).result(timeout=2)
            return result

        app = web.Application()
        async def test_authority():
            registry = self.authority_registry
            if registry is None:
                registry = await self.service.world.organization_catalog()
            return self.authority_instance, registry

        register_product_runs(app, self.service, pin=pin, read_catalog=reader,
                              read_authority=None if no_authority else test_authority)
        self.client = TestClient(TestServer(app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    def set_healthy(self):
        self.service._connected = self.service._stream_connected = True
        self.service._last_refresh_at = datetime.now(UTC).isoformat()

    async def index(self):
        return await self.client.get(f'/api/v1/zones/{ZONE}/product-runs', params={'zone_revision': REVISION})

    async def resolve(self, selector=SELECTOR):
        return await self.client.post(f'/api/v1/zones/{ZONE}/product-runs/resolve',
                                      headers={'X-PilotSuite-Read': '1'}, json=REQUEST | {'selection': selector})

    async def test_only_exact_trusted_instance_can_select_or_resolve(self):
        foreign = SELECTOR | {'run_id': 'run-foreign'}
        await self.client_for(run_record(INSTANCE), run_record('Disposable-local', foreign['run_id']))
        index = await self.index()
        self.assertEqual(index.status, 200)
        self.assertEqual([row['run_id'] for row in (await index.json())['runs']], ['run-1'])
        matching = await self.resolve()
        self.assertEqual(matching.status, 200)
        self.assertEqual((await matching.json())['evidence_view']['status'], 'verified')
        rejected = await self.resolve(foreign)
        self.assertEqual(rejected.status, 404)
        view = (await rejected.json())['evidence_view']
        self.assertEqual(view['reason'], 'run_not_found')
        self.assertIsNone(view['run'])
        self.assertIsNone(view['provenance'])
        self.assertEqual(view['evidence'], [])

    async def test_manual_pin_and_fresh_cache_are_not_connected_core_authority(self):
        await self.client_for(run_record(INSTANCE), no_authority=True)
        listing = await self.index()
        self.assertEqual(listing.status, 503)
        self.assertEqual((await listing.json())['runs'], [])
        detail = await self.resolve()
        self.assertEqual(detail.status, 503)
        self.assertEqual((await detail.json())['evidence_view']['evidence'], [])
        self.assertEqual(self.reads, [])

    async def test_authority_rejects_another_instance_before_opening_catalog(self):
        await self.client_for(run_record(INSTANCE))
        self.authority_instance = 'other-core'
        self.assertEqual((await self.index()).status, 503)
        self.assertEqual((await self.resolve()).status, 503)
        self.assertEqual(self.reads, [])

    async def test_authoritative_replacement_is_not_hidden_by_unchanged_cache(self):
        await self.client_for(run_record(INSTANCE))
        self.assertEqual((await self.resolve()).status, 200)
        self.authority_registry = [{**IDENTITY, 'unique_id':'replacement', 'in_registry':True}]
        self.assertEqual((await (await self.index()).json())['runs'], [])
        self.assertEqual((await self.resolve()).status, 409)

    async def test_pinned_catalog_needs_explicit_instance_before_read(self):
        for instance in ('', None):
            with self.subTest(instance=instance):
                await self.client_for(run_record(INSTANCE), instance=instance)
                index = await self.index()
                self.assertEqual(index.status, 503)
                self.assertEqual((await index.json())['runs'], [])
                detail = await self.resolve()
                self.assertEqual(detail.status, 503)
                self.assertEqual((await detail.json())['evidence_view']['evidence'], [])
        self.assertEqual(self.reads, [])

    async def test_unpinned_catalog_stays_disabled_without_instance(self):
        await self.client_for(run_record(INSTANCE), instance=None, pinned=False)
        index = await self.index()
        self.assertEqual(index.status, 200)
        self.assertEqual((await index.json())['source_status'], 'disabled')
        detail = await self.resolve()
        self.assertEqual(detail.status, 503)
        self.assertEqual((await detail.json())['evidence_view']['reason'], 'source_disabled')
        self.assertEqual(self.reads, [])

    async def assert_unavailable(self, response):
        self.assertEqual(response.status, 503)
        body = await response.json()
        if response.method == 'GET':
            self.assertEqual(body['source_status'], 'unavailable')
            self.assertEqual(body['runs'], [])
        else:
            view = body['evidence_view']
            self.assertEqual(view['reason'], 'source_unavailable')
            self.assertIsNone(view['run'])
            self.assertIsNone(view['provenance'])
            self.assertEqual(view['evidence'], [])

    async def test_registry_must_be_ready_before_catalog_read(self):
        await self.client_for(run_record(INSTANCE))
        for field, value in (('_connected', False), ('_stream_connected', False), ('_last_refresh_at', STAMP)):
            with self.subTest(field=field):
                self.set_healthy()
                setattr(self.service, field, value)
                await self.assert_unavailable(await self.index())
                await self.assert_unavailable(await self.resolve())
        self.assertEqual(self.reads, [])

    async def test_registry_must_still_be_ready_after_catalog_read(self):
        await self.client_for(run_record(INSTANCE))
        for field, value in (('_connected', False), ('_stream_connected', False), ('_last_refresh_at', STAMP)):
            for request in (self.index, self.resolve):
                with self.subTest(field=field, request=request.__name__):
                    self.set_healthy()

                    async def lose_readiness():
                        setattr(self.service, field, value)

                    self.after_read = lose_readiness
                    await self.assert_unavailable(await request())
        self.assertEqual(len(self.reads), 6)
        self.after_read = None
        self.set_healthy()
        recovered = await self.resolve()
        self.assertEqual((await recovered.json())['evidence_view']['status'], 'verified')

    async def test_registry_identity_must_match_on_both_sides_of_catalog_read(self):
        await self.client_for(run_record(INSTANCE))
        replaced = IDENTITY | {'unique_id': 'auto-replacement'}
        for before, after in ((IDENTITY, replaced), (replaced, IDENTITY)):
            for request in (self.index, self.resolve):
                with self.subTest(before=before['unique_id'], request=request.__name__):
                    await self.service.world.replace({'entities': [before]})

                    async def replace_identity():
                        await self.service.world.replace({'entities': [after]})

                    self.after_read = replace_identity
                    response = await request()
                    if request == self.index:
                        self.assertEqual(response.status, 200)
                        self.assertEqual((await response.json())['runs'], [])
                    else:
                        self.assertEqual(response.status, 409)
                        self.assertEqual((await response.json())['evidence_view']['reason'], 'selection_stale')

    async def test_resolve_rejects_duplicate_members_before_source_read(self):
        await self.client_for(run_record(INSTANCE))
        valid = json.dumps(REQUEST)
        ambiguous = (
            valid.replace(f'"zone_revision": {REVISION}', f'"zone_revision": 0, "zone_revision": {REVISION}'),
            valid.replace('"run_id": "run-1"', '"run_id": "ignored", "run_id": "run-1"'),
            valid.replace('"revision": "001"', r'"revisi\u006fn": "001", "revision": "001"'),
        )
        for raw in ambiguous:
            with self.subTest(raw=raw):
                response = await self.client.post(f'/api/v1/zones/{ZONE}/product-runs/resolve',
                    headers={'X-PilotSuite-Read': '1', 'Content-Type': 'application/json'}, data=raw)
                self.assertEqual(response.status, 400)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
        self.assertEqual(self.reads, [])
        response = await self.resolve()
        self.assertEqual(response.status, 200)
        self.assertEqual((await response.json())['evidence_view']['status'], 'verified')

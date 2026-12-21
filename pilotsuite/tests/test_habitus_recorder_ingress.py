"""Exercise the actual canonical Ingress route; sources and authority are fixtures."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings
from pilotsuite.habitus_light_evidence_file import AuthorizedLightScope
from pilotsuite.habitus_light_review_api import PATH
from pilotsuite.habitus_recorder_review_source import BoundRecorderReport, ScopedRecorderWindow


class RecorderIngressTests(IsolatedAsyncioTestCase):
    def settings(self, peers=('127.0.0.1',)):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        data = Path(temp.name)
        return Settings(data, data/'options.json', canonical_build=True,
                        supervisor_token='', ingress_allowed_peers=peers)

    async def client(self, peers=('127.0.0.1',), **kwargs):
        server = TestServer(create_app(self.settings(peers), **kwargs))
        client = TestClient(server)
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    async def test_real_route_recorder_without_witness_is_ambiguous(self):
        scope = AuthorizedLightScope('binary_sensor.example','automation.presence','r1')
        start = datetime(2026,12,21,8,tzinfo=timezone.utc)
        lights = frozenset({'light.assigned','light.gap'})
        window = ScopedRecorderWindow(start,start+timedelta(minutes=10),lights, {
            'edges':[dict(entity='light.assigned',at=(start+timedelta(minutes=5)).isoformat(),
                          before='off',after='on',context_id='test-context')],
            'incomplete_entities':['light.gap'],
        })
        loader = AsyncMock(return_value=BoundRecorderReport(scope,lights,frozenset(),{},(window,)))
        authorize = AsyncMock(return_value=scope)
        client = await self.client(habitus_light_authorize=authorize,habitus_light_load_recorder_report=loader)
        response = await client.get(PATH)
        self.assertEqual(response.status, 200)
        report = await response.json()
        self.assertEqual(report['lights']['light.assigned']['ambiguous'],[start.isoformat()])
        self.assertFalse(report['lights']['light.assigned']['manual'])
        self.assertFalse(report['lights']['light.gap']['no_action'])
        loader.assert_awaited_once_with(scope)
        authorize.return_value = None
        self.assertEqual((await client.get(PATH, headers={'X-Remote-User':'claimed_owner'})).status,403)
        self.assertEqual(loader.await_count,1)

    async def test_fails_closed_before_authority_on_untrusted_peer_and_unwired(self):
        authorize = AsyncMock()
        loader = AsyncMock()
        client = await self.client(peers=(), habitus_light_authorize=authorize,habitus_light_load_recorder_report=loader)
        response = await client.get(PATH, headers={'X-Forwarded-For':'127.0.0.1'})
        self.assertEqual(response.status, 403)
        authorize.assert_not_awaited()
        loader.assert_not_awaited()
        default = await self.client()
        self.assertEqual((await default.get(PATH)).status, 503)

    async def test_constructor_rejects_competing_sources_or_no_authorizer(self):
        with self.assertRaises(ValueError):
            create_app(self.settings(),habitus_light_load_recorder_report=AsyncMock())
        with self.assertRaises(ValueError):
            create_app(self.settings(),habitus_light_authorize=AsyncMock(),
                       habitus_light_load_recorder_report=AsyncMock(),habitus_light_read_evidence=AsyncMock())

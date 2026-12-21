from datetime import datetime, timezone
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.habitus_light_review import LightOpportunity
from pilotsuite.habitus_light_review_api import PATH, ScopedLightEvidence, register_habitus_light_review


class LightReviewApiTests(IsolatedAsyncioTestCase):
    async def client(self, **args):
        app = web.Application()
        register_habitus_light_review(app, **args)
        client = TestClient(TestServer(app))
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    async def test_unwired_and_denied_do_not_disclose(self):
        client = await self.client()
        response = await client.get(PATH, headers={'X-Remote-User':'owner'})
        self.assertEqual(response.status, 503)
        self.assertEqual(await response.json(), {'status':'unavailable', 'lights':{}})
        read = AsyncMock()
        client = await self.client(authorize=AsyncMock(return_value=None), read_evidence=read)
        self.assertEqual((await client.get(PATH)).status, 403)
        read.assert_not_awaited()

    async def test_no_query_head_or_write_and_exact_lamp_evidence(self):
        scope = object()
        row = LightOpportunity(datetime(2026, 12, 21, tzinfo=timezone.utc),
            frozenset({'light.assigned'}), (('light.assigned', 'manual'),))
        evidence = ScopedLightEvidence(frozenset({'light.assigned'}), frozenset(), {}, (row,))
        read = AsyncMock(return_value=evidence)
        client = await self.client(authorize=AsyncMock(return_value=scope), read_evidence=read)
        self.assertEqual((await client.get(PATH+'?zone=other')).status, 400)
        self.assertEqual((await client.post(PATH)).status, 405)
        self.assertEqual((await client.head(PATH)).status, 405)
        read.assert_not_awaited()
        response = await client.get(PATH)
        self.assertEqual(response.status, 200)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        body = await response.json()
        self.assertEqual(body['status'], 'evaluated')
        self.assertEqual(list(body['lights']), ['light.assigned'])
        self.assertEqual(body['lights']['light.assigned']['manual'], [row.started.isoformat()])
        self.assertFalse(body['lights']['light.assigned']['recommend'])
        read.assert_awaited_once_with(scope)

    async def test_authorized_but_without_evidence(self):
        client = await self.client(authorize=AsyncMock(return_value=object()),read_evidence=AsyncMock(return_value=None))
        response = await client.get(PATH)
        self.assertEqual(response.status, 503)

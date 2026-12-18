"""Runtime contract for scoped, local-only advisory decisions."""
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import AioHTTPTestCase

from pilotsuite.core.follow_on_advisory import Scope
from pilotsuite.follow_on_review import register_follow_on_review

URL = '/api/v1/habitus-follow-on-review?zone=example_zone&rule=automation.example'
HEADERS = {'X-PilotSuite-Intent': 'follow-on-feedback', 'Sec-Fetch-Site': 'same-origin'}


class FollowOnDecisionTests(AioHTTPTestCase):
    async def get_application(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'context.sqlite3'
        sqlite3.connect(self.path).close()
        self.scope = Scope('example_zone', 1, 'test-rule', 'r1')

        async def resolve(zone, rule):
            return self.scope, 300

        fake = patch('pilotsuite.follow_on_review.read_review', return_value={
            'status': 'review_candidate', 'candidate_seconds': 180, 'executable': False})
        self.addCleanup(fake.stop)
        fake.start()
        app = web.Application()
        register_follow_on_review(app, data_dir=folder.name, pin='0'*64,
                                  resolve_scope=resolve, feedback_path=self.path)
        return app

    async def test_roundtrip_local_only_and_cas(self):
        async with self.client.get(URL) as response:
            initial = (await response.json())['feedback']
        self.assertEqual(initial['decision'], 'unset')
        payload = {**initial, 'decision': 'accepted'}
        async with self.client.post(URL, json=payload) as response:
            self.assertEqual(response.status, 403)
        forged = {**HEADERS, 'Sec-Fetch-Site': 'cross-site'}
        async with self.client.post(URL, json=payload, headers=forged) as response:
            self.assertEqual(response.status, 403)
        async with self.client.post(URL, json=payload, headers=HEADERS) as response:
            accepted = await response.json()
            self.assertEqual(response.status, 200)
            self.assertFalse(accepted['executable'])
            self.assertEqual(accepted['feedback']['revision'], 1)
        async with self.client.post(URL, json=payload, headers=HEADERS) as response:
            self.assertEqual(response.status, 409)
        async with self.client.get(URL) as response:
            self.assertEqual((await response.json())['feedback'], accepted['feedback'])
        unset = {**accepted['feedback'], 'decision': 'unset'}
        async with self.client.post(URL, json=unset, headers=HEADERS) as response:
            self.assertEqual((await response.json())['feedback']['revision'], 2)
        self.scope = Scope('example_zone', 1, 'test-rule', 'r2')
        async with self.client.post(URL, json=unset, headers=HEADERS) as response:
            self.assertEqual((await response.json())['status'], 'candidate_changed')
        async with self.client.get(URL) as response:
            self.assertEqual((await response.json())['feedback']['revision'], 0)

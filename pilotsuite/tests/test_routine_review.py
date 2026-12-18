import json
import sqlite3
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.routine_review import FILE, register_routine_review


class RoutineReviewTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        anchor, lamp = 'binary_sensor.entry', 'light.desk'
        self.authority = ('zone1', 4, 'a' * 64, frozenset((anchor, lamp)))
        row = dict(scope=dict(zone_id='zone1', zone_revision=4, native_revision='a' * 64,
                              input_id=anchor, output_id=lamp),
                   period='morning', split_day='2026-12-06', coverage='reviewed_uncovered',
                   opportunities=[dict(day=f'2026-12-{day:02d}',
                                       status='observed_no_action' if day == 5 else 'manual_on')
                                  for day in range(1, 8)])
        raw = json.dumps(dict(schema='pilotsuite-reviewed-routines-v1', reviews=[row])).encode()
        self.file = Path(self.temp.name) / FILE
        self.file.write_bytes(raw)
        sqlite3.connect(self.file.with_suffix(".sqlite")).close()
        self.reads = 0

        async def auth(anchor):
            self.reads += 1
            if anchor != 'binary_sensor.zone':
                return None
            if self.authority and self.reads == 2 and getattr(self, 'change', False):
                return (*self.authority[:2], 'b' * 64, self.authority[3])
            return self.authority

        app = web.Application()
        register_routine_review(app, data_dir=self.temp.name, pin=sha256(raw).hexdigest(),
                                read_authority=auth, feedback_path=self.file.with_suffix(".sqlite"))
        self.client = TestClient(TestServer(app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.path = '/api/v1/habitus-routine-review?zone=binary_sensor.zone'

    async def test_bound_route_is_private_and_never_actionable(self):
        response = await self.client.get(self.path)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        detail = await response.json()
        self.assertFalse(detail['execution_allowed'])
        self.assertEqual(detail['reviews'][0]['status'], 'reviewable')
        self.assertNotIn('opportunities', json.dumps(detail))
        self.assertEqual((await self.client.post(self.path)).status, 403)

    async def test_scope_revoked_during_read_rejects(self):
        self.change = True
        self.assertEqual((await self.client.get(self.path)).status, 409)

    async def test_pin_mismatch_rejects(self):
        self.file.write_bytes(b'{}')
        self.assertEqual((await (await self.client.get(self.path)).json())['status'], 'invalid')

    async def test_unadmitted_member_never_shown(self):
        self.authority = (*self.authority[:3], frozenset({'binary_sensor.entry'}))
        detail = await (await self.client.get(self.path)).json()
        self.assertEqual(detail['status'], 'scope_unreviewed')
        self.assertEqual(detail['reviews'], [])

    async def test_feedback_roundtrip_and_stale_tab(self):
        async def loaded():
            return (await (await self.client.get(self.path)).json())['reviews'][0]
        async def save(receipt, decision):
            return await self.client.post(self.path,
                headers={'X-PilotSuite-Intent':'routine-feedback','Sec-Fetch-Site':'same-origin'},
                json=dict(receipt, decision=decision))
        open_row = await loaded()
        self.assertTrue(open_row['proactive_eligible'])
        receipt = open_row['feedback']
        self.assertEqual((await save(receipt,'rejected')).status, 200)
        saved = await loaded()
        self.assertEqual(saved['feedback']['decision'],'rejected')
        self.assertFalse(saved['proactive_eligible'])
        self.assertEqual((await save(receipt,'accepted')).status,409)
        self.assertEqual((await save(saved['feedback'],'unset')).status,200)
        self.assertTrue((await loaded())['proactive_eligible'])
        self.authority = (*self.authority[:2],'b'*64,self.authority[3])
        self.assertEqual((await save(saved['feedback'],'accepted')).status,409)

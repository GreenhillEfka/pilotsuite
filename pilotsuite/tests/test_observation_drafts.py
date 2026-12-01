"""Exercise local observation drafts through the real application routes."""
from dataclasses import replace
from contextlib import closing
import asyncio
import sqlite3
import unittest
import test_bound_run
from test_passive_comparison import ComparisonSource
from pilotsuite.service import PilotSuiteService


class ObservationDraftTests(unittest.IsolatedAsyncioTestCase):
    service: PilotSuiteService
    start = test_bound_run.BoundRunTests.start
    headers = {'X-PilotSuite-Chat': '1'}

    async def asyncSetUp(self):
        self.source = ComparisonSource()
        self.client = await self.start(brain_evidence_source=self.source)
        await self.source.seed(self.service)
        self.source.reported = 'on'
        self.base = f'/api/v1/zones/{self.source.zone}'
        self.path = self.base + '/observation-draft'

    async def brief(self):
        response = await self.client.get(self.base + '/daily-brief')
        self.assertEqual(response.status, 200, await response.text())
        return await response.json()

    async def selection(self):
        brief = await self.brief()
        case = next(c for c in brief['passive']['cases'] if c['status'] == 'deviation')
        self.assertIn('draft_pin', case, 'only the exact attested comparison should be selectable')
        return dict(zone_revision=brief['revision'], draft_revision=0, case_pin=case['draft_pin'])

    async def test_saves_only_the_selected_comparison_and_withdraws_as_new_revision(self):
        selection = await self.selection()
        initial = await self.client.get(self.path)
        self.assertEqual(initial.status, 200)
        self.assertIsNone((await initial.json())['draft'])
        saved = await self.client.put(self.path, json=selection, headers=self.headers)
        self.assertEqual(saved.status, 200, await saved.text())
        document = await saved.json()
        self.assertEqual((document['revision'], document['draft']['expected'],
                          document['draft']['reported']), (1, 'off', 'on'))
        self.assertEqual(document['execution'], {'allowed': False, 'actions': []})
        self.assertEqual(document, await (await self.client.get(self.path)).json())
        withdrawn = await self.client.delete(self.path, json={'draft_revision': 1}, headers=self.headers)
        self.assertEqual(withdrawn.status, 200, await withdrawn.text())
        document = await withdrawn.json()
        self.assertEqual((document['revision'], document['draft']), (2, None))
        stale = await self.client.put(self.path, json=selection, headers=self.headers)
        self.assertEqual(stale.status, 409)

    async def test_source_revision_change_rejects_the_preview(self):
        selection = await self.selection()
        self.source.view = replace(self.source.view, revision='replacement-catalog')
        response = await self.client.put(self.path, json=selection, headers=self.headers)
        self.assertEqual(response.status, 409)
        self.assertIsNone((await (await self.client.get(self.path)).json())['draft'])

    async def test_missing_report_is_not_a_saveable_deviation(self):
        selection = await self.selection()
        self.source.edit = lambda rows: [row for row in rows if row.kind != 'device_report']
        brief = await self.brief()
        self.assertEqual(brief['passive']['coverage']['assessable'], 0)
        self.assertTrue(all('draft_pin' not in c for c in brief['passive']['cases']))
        response = await self.client.put(self.path, json=selection, headers=self.headers)
        self.assertEqual(response.status, 409)

    async def test_source_revision_changed_while_waiting_for_writer_guard(self):
        selection = await self.selection()

        class TrackedLock(asyncio.Lock):
            attempted = asyncio.Event()

            async def acquire(self):
                if self.locked():
                    self.attempted.set()
                return await super().acquire()

        lock = TrackedLock()
        self.service._projection_lock = lock
        async with lock:
            save = asyncio.ensure_future(self.client.put(self.path, json=selection, headers=self.headers))
            await asyncio.wait_for(lock.attempted.wait(), 2)
            self.source.view = replace(self.source.view, revision='catalog-changed-at-guard')
        response = await save
        self.assertEqual(response.status, 409, await response.text())
        self.assertIsNone((await (await self.client.get(self.path)).json())['draft'])

    async def test_zone_revision_change_during_source_read_rejects_the_preview(self):
        selection = await self.selection()

        async def change_zone():
            self.source.before_return = None
            await self.service.selections.patch(self.source.zone, selection['zone_revision'],
                                                {'sensor.fictional': 'ignored'})

        self.source.before_return = change_zone
        response = await self.client.put(self.path, json=selection, headers=self.headers)
        self.assertEqual(response.status, 409)
        self.assertIsNone((await (await self.client.get(self.path)).json())['draft'])

    async def test_cannot_submit_a_comparison_or_cross_origin_write(self):
        selection = await self.selection()
        invalid = await self.client.put(self.path, json={**selection, 'reported': 'off'}, headers=self.headers)
        self.assertEqual(invalid.status, 400)
        foreign = await self.client.put(self.path, json=selection,
                                        headers={**self.headers, 'Sec-Fetch-Site': 'cross-site'})
        self.assertEqual(foreign.status, 403)
        self.assertIsNone((await (await self.client.get(self.path)).json())['draft'])

    async def test_v8_migration_backs_up_before_creating_drafts(self):
        store = self.service.selections
        with closing(sqlite3.connect(store.path)) as db, db:
            existing = db.execute('SELECT * FROM habitus_zones ORDER BY zone_id').fetchall()
            db.execute('DROP TABLE observation_drafts')
            db.execute('PRAGMA user_version=8')
        await store.initialize()
        backup, = store.path.parent.glob('selections.v8.*.bak')
        with closing(sqlite3.connect(backup)) as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 8)
            self.assertEqual(db.execute('SELECT * FROM habitus_zones ORDER BY zone_id').fetchall(), existing)
            self.assertIsNone(db.execute("SELECT name FROM sqlite_master WHERE name='observation_drafts'").fetchone())
        with closing(sqlite3.connect(store.path)) as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 9)
            self.assertEqual(db.execute('SELECT * FROM habitus_zones ORDER BY zone_id').fetchall(), existing)
        self.assertEqual((await (await self.client.get(self.path)).json())['revision'], 0)

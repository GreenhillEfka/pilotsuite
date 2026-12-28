from __future__ import annotations

from contextlib import closing
import asyncio
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.core.selections import InvalidSelection, SelectionConflict, SelectionStore


class SelectionStoreTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = SelectionStore(Path(self.temp.name))
        await self.store.initialize()

    async def test_persistence_isolation_and_noop(self):
        self.assertEqual(0, (await self.store.get('example'))['revision'])
        await self.store.patch('example', 0, {'sensor.temperature': 'relevant'})
        other = SelectionStore(Path(self.temp.name))
        await other.initialize()
        saved = await other.get('example')
        self.assertEqual({'sensor.temperature': 'relevant'}, saved['decisions'])
        self.assertEqual({}, (await other.get('other'))['decisions'])
        self.assertEqual(saved, await other.patch('example', 1, saved['decisions']))

    async def test_invalid_batch_is_atomic(self):
        for revision, changes in [(True, {'sensor.a': 'relevant'}),
                                  (0, {'sensor.a': 'relevant', 'sensor.b': 'bad'}),
                                  (0, {}), (0, {'invalid': 'relevant'})]:
            with self.assertRaises(InvalidSelection):
                await self.store.patch('example', revision, changes)
        self.assertEqual({}, (await self.store.get('example'))['decisions'])

    async def test_concurrent_writes_and_journal(self):
        results = await asyncio.gather(
            self.store.patch('example', 0, {'sensor.a': 'relevant'}),
            self.store.patch('example', 0, {'sensor.a': 'ignored'}),
            return_exceptions=True)
        self.assertEqual(1, sum(isinstance(r, SelectionConflict) for r in results))
        saved = await self.store.get('example')
        with closing(sqlite3.connect(self.store.path)) as db, db:
            rows = db.execute('SELECT revision, changes FROM selection_journal').fetchall()
        self.assertEqual(1, len(rows))
        self.assertEqual(1, rows[0][0])
        self.assertEqual({'before': 'unreviewed', 'after': saved['decisions']['sensor.a']},
                         json.loads(rows[0][1])['sensor.a'])

    async def test_provenance_single_read_only_zone_snapshot(self):
        from pilotsuite.core.zones import ZoneStore

        eid = 'sensor.a'
        identity = dict(entity_id=eid, platform='demo', unique_id='one')
        setup = dict(schema='pilotsuite-zone-structure-v1', label_id='north',
                     members={eid: dict(identity=identity, roles=[])})
        zone = await ZoneStore(self.store).save(
            dict(name='North', area_ids=['north'], extra_entity_ids=[eid], enabled=True, profile='observe'),
            setup=setup, relevant=[eid])
        zid = zone['zone_id']
        await self.store.patch('other', 0, {eid: 'ignored'})
        saved = await self.store.patch(zid, 1, {eid: 'ignored'})
        with closing(sqlite3.connect(self.store.path)) as db:
            rows = db.execute('SELECT zone_id, revision, changes FROM selection_journal '
                              'WHERE zone_id=? ORDER BY id', (zid,)).fetchall()
        self.assertEqual([1, 2], [r[1] for r in rows])
        self.assertEqual({eid: 'relevant'}, json.loads(rows[0][2])['$relevance'])
        owner, checks, trace = object(), [], []
        connect = sqlite3.connect

        def current(store, zone_id, revision):
            checks.append((store, zone_id, revision))
            return owner

        def traced(*args, **kwargs):
            db = connect(*args, **kwargs)
            db.set_trace_callback(trace.append)
            return db

        before = self.store.path.read_bytes()
        with patch.object(sqlite3, 'connect', side_effect=traced) as calls:
            result = await self.store.provenance_snapshot(zid, 2, owner=owner, current=current)
            calls.assert_called_once_with(self.store.path.as_uri() + '?mode=ro', uri=True)
            self.assertEqual(('BEGIN', 'COMMIT'), (trace[0], trace[-1]))
            self.assertIn('PRAGMA user_version', trace)
            self.assertEqual(1, sum('selection_journal' in sql for sql in trace))
            self.assertTrue(all(s.startswith(('PRAGMA', 'SELECT')) for s in trace[1:-1]))
            trace.clear()
            self.assertEqual(saved, await self.store.get(zid))
            self.assertFalse(any('selection_journal' in sql for sql in trace))
        self.assertEqual([(self.store, zid, 2)] * 2, checks)
        self.assertEqual(dict(schema_version=9, zone_id=zid, revision=2, selection=saved, journal=rows), result)
        self.assertEqual(before, self.store.path.read_bytes())

    async def test_provenance_owner_and_revision_must_stay_current(self):
        await self.store.patch('z', 0, {'sensor.a': 'relevant'})
        owner = object()
        read = self.store.provenance_snapshot
        with patch.object(sqlite3, 'connect') as connect:
            for token, seen in ((None, None), (True, True), (owner, object())):
                self.assertIsNone(await read('z', 1, owner=token, current=lambda *_: seen))
            for rev in (True, 0, 5001):
                self.assertIsNone(await read('z', rev, owner=owner, current=lambda *_: owner))
            connect.assert_not_called()
        replies = iter([owner, object()])
        self.assertIsNone(await read('z', 1, owner=owner, current=lambda *_: next(replies)))
        self.assertIsNone(await read('z', 2, owner=owner, current=lambda *_: owner))
        self.assertIsNone(await read('other', 1, owner=owner, current=lambda *_: owner))
        await self.store.patch('z', 1, {'sensor.a': 'ignored'})
        self.assertIsNone(await read('z', 1, owner=owner, current=lambda *_: owner))

    async def test_provenance_global_pruning_and_invalid_append_order(self):
        owner = object()
        store = SelectionStore(Path(self.temp.name), journal_limit=3)
        scope = dict(owner=owner, current=lambda *_: owner)
        for i, choice in enumerate(('relevant', 'ignored', 'relevant')):
            await store.patch('z', i, {'sensor.a': choice})
        self.assertIsNotNone(await store.provenance_snapshot('z', 3, **scope))
        await store.patch('other', 0, {'sensor.a': 'ignored'})
        self.assertIsNone(await store.provenance_snapshot('z', 3, **scope))
        self.assertIsNotNone(await store.provenance_snapshot('other', 1, **scope))
        for revisions in ((1, 3), (1, 2, 2), (2, 1, 3), (1, 2, 3, 4)):
            with self.subTest(revisions=revisions):
                with closing(sqlite3.connect(store.path)) as db, db:
                    db.execute("DELETE FROM selection_journal WHERE zone_id='z'")
                    db.executemany("INSERT INTO selection_journal(zone_id, revision, changes) VALUES ('z', ?, '{}')",
                                   [(r,) for r in revisions])
                self.assertIsNone(await store.provenance_snapshot('z', 3, **scope))

    async def test_provenance_no_creation_or_migration(self):
        owner = object()
        scope = dict(owner=owner, current=lambda *_: owner)
        missing = SelectionStore(Path(self.temp.name) / 'absent')
        self.assertIsNone(await missing.provenance_snapshot('z', 1, **scope))
        self.assertFalse(missing.path.parent.exists())
        missing.path.parent.mkdir()
        self.assertIsNone(await missing.provenance_snapshot('z', 1, **scope))
        self.assertFalse(missing.path.exists())
        await self.store.patch('z', 0, {'sensor.a': 'ignored'})
        for version in (8, 10):
            with closing(sqlite3.connect(self.store.path)) as db, db:
                db.execute(f'PRAGMA user_version={version}')
            before = self.store.path.read_bytes()
            self.assertIsNone(await self.store.provenance_snapshot('z', 1, **scope))
            self.assertEqual(before, self.store.path.read_bytes())

    async def test_future_schema_refused_without_overwrite(self):
        with closing(sqlite3.connect(self.store.path)) as db, db:
            db.execute('PRAGMA user_version=99')
        with self.assertRaises(RuntimeError):
            await self.store.initialize()
        with closing(sqlite3.connect(self.store.path)) as db, db:
            self.assertEqual(99, db.execute('PRAGMA user_version').fetchone()[0])


class MotionProvenanceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        from contextlib import nullcontext

        self.owner = object()
        self.store = SelectionStore(Path('motion-fixture'))
        self.db = sqlite3.connect(':memory:', check_same_thread=False)
        self.addCleanup(self.db.close)
        # Use the actual schema and writers only to seed this in-memory connection.
        with patch.object(Path, 'mkdir'), patch('pilotsuite.core.selections.closing', nullcontext), \
                patch.object(sqlite3, 'connect', return_value=self.db):
            self.store._initialize()
            for zid, rev, choice in [('a', 0, 'ignored'), ('b', 0, 'relevant'),
                                     ('c', 0, 'relevant'), ('a', 1, 'relevant')]:
                self.store._patch(zid, rev, {'binary_sensor.' + zid: choice}, None)

    async def read(self, zones, current=None):
        self.db.execute('PRAGMA query_only=ON')
        trace = []
        self.db.set_trace_callback(trace.append)
        with patch.object(sqlite3, 'connect', return_value=self.db) as connect:
            result = await self.store.motion_provenance_snapshot(
                zones, owner=self.owner, current=current or (lambda *_: self.owner))
            connect.assert_called_once_with(self.store.path.absolute().as_uri() + '?mode=ro', uri=True)
        self.assertEqual(['BEGIN', 'COMMIT'], [s for s in trace if not s.startswith(('SELECT', 'PRAGMA'))])
        journal, = [s for s in trace if 'selection_journal' in s]
        self.trace_journal = journal
        return result

    async def test_one_transaction_exact_scope_and_interleaved_rows(self):
        # The journal for c still looks complete at 1, but the selection has moved on.
        with self.db:
            self.db.execute("UPDATE zones SET revision=2 WHERE zone_id='c'")
        zones = (('a', 2), ('b', 1), ('c', 1), ('missing', 1))
        checks = []

        def current(store, scope):
            checks.append((store is self.store, scope is zones))
            return self.owner

        rows = self.db.execute('SELECT zone_id, revision, changes FROM selection_journal ORDER BY id').fetchall()
        result = await self.read(zones, current)
        self.assertEqual([(True, True)] * 2, checks)
        self.assertNotIn("'c'", self.trace_journal)
        self.assertNotIn("'missing'", self.trace_journal)
        self.assertEqual({'a', 'b'}, set(result))
        for zid, expected in [('a', [rows[0], rows[3]]), ('b', [rows[1]])]:
            saved = dict(zone_id=zid, revision=len(expected), active=True, decisions={'binary_sensor.' + zid: 'relevant'})
            self.assertEqual(dict(schema_version=9, zone_id=zid, revision=len(expected),
                                  selection=saved, journal=expected), result[zid])

    async def test_pruned_zone_does_not_hide_two_complete_zones(self):
        self.store.journal_limit = 3
        with self.db:
            self.store.prune_journal(self.db)
        result = await self.read((('a', 2), ('b', 1), ('c', 1), ('new', 0), ('old', 5001)))
        self.assertEqual({'b', 'c'}, set(result))

    async def test_duplicate_revision_leaves_no_pair(self):
        with self.db:
            self.db.execute("UPDATE selection_journal SET revision=1 WHERE zone_id='a'")
        self.assertIsNone(await self.read((('a', 2), ('b', 1))))

    async def test_invalid_scope_or_owner_denied_before_open(self):
        pair = (('a', 2), ('b', 1))
        with patch.object(sqlite3, 'connect') as connect:
            for scope in (pair[:1], pair + (('a', 1),), list(pair), pair + (['c', 1],),
                          pair + (('c', True),), tuple((str(i), 1) for i in range(129))):
                self.assertIsNone(await self.store.motion_provenance_snapshot(
                    scope, owner=self.owner, current=lambda *_: self.owner))
            self.assertIsNone(await self.store.motion_provenance_snapshot(
                pair, owner=self.owner, current=lambda *_: object()))
            connect.assert_not_called()

    async def test_replaced_owner_discards_whole_result(self):
        tokens = iter((self.owner, object()))
        self.assertIsNone(await self.read((('a', 2), ('b', 1)), lambda *_: next(tokens)))

    def fill(self, last):
        self.store.journal_limit = 6000
        choices = ('relevant', 'ignored')
        with self.db:
            self.db.executemany("INSERT INTO selection_journal(zone_id, revision, changes) VALUES ('a', ?, ?)",
                ((i, json.dumps({'binary_sensor.a': dict(before=choices[1-i%2], after=choices[i%2])}))
                 for i in range(3, last + 1)))
            self.db.execute("UPDATE zones SET revision=? WHERE zone_id='a'", (last,))
            self.db.execute("UPDATE selections SET decision=? WHERE zone_id='a'", (choices[last%2],))
        return (('a', last), ('b', 1), ('c', 1))

    async def test_combined_limit_inclusive(self):
        result = await self.read(self.fill(4998))
        self.assertEqual(5000, sum(len(s['journal']) for s in result.values()))

    async def test_combined_overflow_never_returns_a_prefix(self):
        self.assertIsNone(await self.read(self.fill(4999)))


class SelectionAPITests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        settings = Settings(data_dir=Path(self.temp.name),
                            options_path=Path(self.temp.name) / 'options.json',
                            golden_zone_area_ids=('example',), supervisor_token='',
                            refresh_interval_seconds=3600, ingress_allowed_peers=('127.0.0.1',))
        self.app = create_app(settings)
        self.client = TestClient(TestServer(self.app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.entities = [
            {'entity_id': 'sensor.temperature', 'registry': {}, 'state': {'state': '20', 'attributes': {'device_class': 'temperature'}}},
            {'entity_id': 'button.identify', 'registry': {}, 'state': {}},
            {'entity_id': 'sensor.diagnostic', 'registry': {'entity_category': 'diagnostic'}, 'state': {}}]
        self.scope = AsyncMock(return_value={'entities': self.entities, 'resolved_area_ids': ['example']})
        for entity in self.entities:
            entity['area_id'] = 'example'
        self.app[SERVICE_KEY].world.scope = self.scope
        self.url = '/api/v1/selections/example'

    async def test_inventory_and_missing_reappearance(self):
        body = await (await self.client.get(self.url)).json()
        self.assertTrue(body['applied_to_inference'])
        self.assertEqual([True, False, False], [x['recommended'] for x in body['items']])
        self.assertTrue(all(x['decision'] == 'unreviewed' for x in body['items']))
        response = await self.client.patch(self.url, json={'revision': 0, 'changes': {'sensor.temperature': 'relevant'}})
        self.assertEqual(200, response.status)
        self.scope.return_value = {'entities': [], 'resolved_area_ids': ['example']}
        body = await (await self.client.get(self.url)).json()
        self.assertEqual([{'entity_id': 'sensor.temperature', 'decision': 'relevant'}], body['missing'])
        self.scope.return_value = {'entities': self.entities, 'resolved_area_ids': ['example']}
        body = await (await self.client.get(self.url)).json()
        self.assertEqual('relevant', body['items'][0]['decision'])

    async def test_validation_and_conflict(self):
        payload = {'revision': 0, 'changes': {'sensor.temperature': 'relevant'}}
        self.assertEqual(200, (await self.client.patch(self.url, json=payload)).status)
        self.assertEqual(409, (await self.client.patch(self.url, json=payload)).status)
        self.assertEqual(400, (await self.client.patch(self.url, json={'revision': 1, 'changes': {'sensor.foreign': 'relevant'}})).status)
        self.assertEqual(400, (await self.client.patch(self.url, data='{')).status)
        self.assertEqual(400, (await self.client.get('/api/v1/selections/other')).status)

    async def test_only_confirmed_entities_are_evaluated_without_bypass(self):
        service = self.app[SERVICE_KEY]
        from datetime import datetime, UTC
        service._connected = service._stream_connected = True
        service._last_refresh_at = datetime.now(UTC).isoformat()
        await service._derive()
        self.assertEqual(0, len(service._neurons))
        response = await self.client.patch(self.url, json={'revision': 0, 'changes': {'sensor.temperature': 'relevant'}, 'active': True})
        self.assertEqual(200, response.status)
        self.assertTrue((await response.json())['applied_to_inference'])
        self.assertEqual(['sensor.temperature'], [n.entity_id for n in service._neurons])
        self.assertEqual(3, len(service._scope['entities']))
        response = await self.client.patch(self.url, json={'revision': 1, 'changes': {'sensor.temperature': 'ignored'}})
        self.assertEqual(200, response.status)
        self.assertEqual([], service._neurons)
        self.assertTrue((await service.status())['ready'])
        self.assertEqual(0, (await service.status())['selection']['evaluated_count'])
        response = await self.client.patch(self.url, json={'revision': 2, 'changes': {}, 'active': False})
        self.assertEqual(400, response.status)
        self.assertEqual(0, len(service._neurons))
        self.assertEqual(400, (await self.client.patch(self.url, json={'revision': 3, 'changes': {}, 'active': None})).status)

    async def test_activation_persists_with_revision_conflict(self):
        store = self.app[SERVICE_KEY].selections
        await store.patch('example', 0, {'sensor.temperature': 'relevant'}, True)
        restored = SelectionStore(Path(self.temp.name))
        await restored.initialize()
        self.assertTrue((await restored.get('example'))['active'])
        with self.assertRaises(SelectionConflict):
            await restored.patch('example', 0, {'sensor.temperature': 'ignored'}, True)

    async def test_zone_isolation_new_entities_and_state_events(self):
        from dataclasses import replace
        service = self.app[SERVICE_KEY]
        service.settings = replace(service.settings, golden_zone_area_ids=('example', 'other'))
        # Use the real world model for this integration test, not inventory mocks.
        from pilotsuite.ha.world import WorldModel
        service.world = WorldModel()
        snapshot = {'areas': [{'area_id': 'example'}, {'area_id': 'other'}],
                    'entities': [{'entity_id': 'sensor.a', 'area_id': 'example'},
                                 {'entity_id': 'sensor.b', 'area_id': 'other'},
                                 {'entity_id': 'sensor.new', 'area_id': 'example'}],
                    'states': [{'entity_id': 'sensor.a', 'state': '20', 'attributes': {'device_class': 'temperature', 'unit_of_measurement': '°C'}}]}
        await service.world.replace(snapshot)
        other = await service.zones.save({'name': 'Other', 'area_ids': ['other'], 'extra_entity_ids': [], 'enabled': True, 'profile': 'observe'})
        await service.selections.patch(other['zone_id'], 1, {'sensor.b': 'relevant'})
        await service.selections.patch('example', 0, {'sensor.a': 'relevant'}, True)
        await service._derive()
        self.assertEqual({'sensor.a', 'sensor.b'}, {n.entity_id for n in service._neurons})
        await service._on_state_change({'entity_id': 'sensor.a', 'new_state': {'entity_id': 'sensor.a', 'state': '22', 'attributes': {'device_class': 'temperature', 'unit_of_measurement': '°C'}}})
        self.assertEqual(22, next(n.value for n in service._neurons if n.entity_id == 'sensor.a'))
        self.assertEqual({'example', other['zone_id']}, set((await service.status())['selection']['active_area_ids']))

    async def test_schema_migration_keeps_backup_and_decisions(self):
        store = self.app[SERVICE_KEY].selections
        await store.patch('example', 0, {'sensor.temperature': 'relevant'})
        with closing(sqlite3.connect(store.path)) as db, db:
            db.execute('DROP TABLE selection_modes')
            db.execute('DROP TABLE habitus_zones')
            db.execute('DROP TABLE zone_meta')
            db.execute('DROP TABLE zone_context')
            db.execute('DROP TABLE activity_evidence')
            db.execute('DROP TABLE pattern_feedback')
            db.execute('PRAGMA user_version=1')
        await store.initialize()
        saved = await store.get('example')
        self.assertTrue(saved['active'])
        self.assertEqual(1, saved['revision'])
        self.assertEqual('relevant', saved['decisions']['sensor.temperature'])
        backups = list(Path(self.temp.name).glob('selections.v1.*.bak'))
        self.assertEqual(1, len(backups))
        with closing(sqlite3.connect(backups[0])) as db, db:
            self.assertEqual(1, db.execute('PRAGMA user_version').fetchone()[0])

    async def test_ingress_guard_covers_selection_writes(self):
        from dataclasses import replace
        service = self.app[SERVICE_KEY]
        service.settings = replace(service.settings, ingress_allowed_peers=('172.30.32.2',))
        response = await self.client.patch(self.url, json={'revision': 0, 'changes': {'sensor.temperature': 'relevant'}})
        self.assertEqual(403, response.status)
        self.assertEqual(0, (await service.selections.get('example'))['revision'])


class MotionProvenanceLabelTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        from contextlib import nullcontext
        from pilotsuite.core.zones import ZoneStore
        from pilotsuite.core.zone_structure import setup_profile

        self.owner = object()
        self.store = SelectionStore(Path('motion-label-fixture'))
        self.db = sqlite3.connect(':memory:', check_same_thread=False)
        self.addCleanup(self.db.close)
        self.zone_store = ZoneStore(self.store)
        self.zones, self.profiles = {}, {}
        # Real schema, actual validated structure and actual atomic ZoneStore writer.
        labels = [{'label_id': 'label_' + key, 'name': 'Room ' + key} for key in ('a', 'b', 'c')]
        with patch.object(Path, 'mkdir'), patch('pilotsuite.core.selections.closing', nullcontext), \
                patch('pilotsuite.core.zones.closing', nullcontext), patch.object(sqlite3, 'connect', return_value=self.db):
            self.store._initialize()
            for key in ('a', 'b', 'c'):
                eid = 'binary_sensor.' + key
                catalog = [dict(entity_id=eid, platform='zwave_js', unique_id='uid_' + key,
                                in_registry=True, disabled=False, device_class='motion', labels=[], device_labels=[])]
                profile = setup_profile(dict(label_id='label_' + key, entity_ids=[eid],
                                             relevant_entity_ids=[eid]), labels, catalog)
                definition = ZoneStore.validate(dict(name='Same name', area_ids=['area_' + key],
                                                     extra_entity_ids=[], enabled=True, profile='observe'))
                self.zones[key] = self.zone_store._save(definition, None, None, profile, {eid})['zone_id']
                self.profiles[key] = profile

    def _query(self, sql, args=()):
        with self.db:
            return self.db.execute(sql, args)

    def _save_profile(self, key, profile):
        self._query('UPDATE zone_context SET config=? WHERE zone_id=?',
                    (json.dumps({'zone_structure': profile}), self.zones[key]))

    async def _read(self, function, scope, current=None, owner=None):
        from contextlib import nullcontext

        trace = []
        self.db.execute('PRAGMA query_only=ON')
        self.db.set_trace_callback(trace.append)
        try:
            with patch('pilotsuite.core.selections.closing', nullcontext), \
                    patch.object(sqlite3, 'connect', return_value=self.db) as connect:
                result = await function(scope, owner=self.owner if owner is None else owner,
                                        current=current or (lambda *_: self.owner))
                connect.assert_called_once_with(self.store.path.absolute().as_uri() + '?mode=ro', uri=True)
        finally:
            self.db.set_trace_callback(None)
            self.db.execute('PRAGMA query_only=OFF')
        terminal = [s for s in trace if not s.startswith(('SELECT', 'WITH', 'PRAGMA'))]
        if result is None or result is False:
            self.assertIn(terminal, (['BEGIN', 'COMMIT'], ['BEGIN', 'ROLLBACK']))
        else:
            self.assertEqual(['BEGIN', 'COMMIT'], terminal)
        self.assertEqual(1, sum('habitus_zones' in s and 'zone_context' in s for s in trace))
        self.trace = trace
        return result

    async def prepare(self, labels=('label_a', 'label_b'), current=None):
        return await self._read(self.store.motion_provenance_by_labels, labels, current)

    def scope(self, *keys):
        return tuple((self.zones[key], 1, 'label_' + key, ('binary_sensor.' + key,)) for key in keys)

    async def validate(self, scope=None, current=None):
        return await self._read(self.store.motion_provenance_revalidate,
                                self.scope('a', 'b') if scope is None else scope, current)

    async def test_exact_label_join_and_one_shared_journal_read(self):
        labels = ('label_b', 'missing', 'label_a')
        calls = []

        def current(store, selected):
            calls.append((store is self.store, selected is labels))
            return self.owner

        bindings, snapshots = await self.prepare(labels, current)
        self.assertEqual(((self.zones['b'], 1, 'label_b'), (self.zones['a'], 1, 'label_a')), bindings)
        self.assertEqual({self.zones['a'], self.zones['b']}, set(snapshots))
        self.assertEqual([(True, True)] * 2, calls)
        self.assertEqual(1, sum('selection_journal' in s for s in self.trace))
        self.assertTrue(all(v['revision'] == 1 and len(v['journal']) == 1 for v in snapshots.values()))
        self.assertEqual({'binary_sensor.a': 'relevant'}, snapshots[self.zones['a']]['selection']['decisions'])
        self.assertNotIn('uid_', repr(bindings))

    async def test_competing_label_disabled_or_orphan_is_not_unique(self):
        duplicate = {**self.profiles['c'], 'label_id': 'label_a'}
        self._save_profile('c', duplicate)
        row = self.db.execute('SELECT definition FROM habitus_zones WHERE zone_id=?', (self.zones['c'],)).fetchone()
        definition = {**json.loads(row[0]), 'enabled': False}
        self._query('UPDATE habitus_zones SET definition=? WHERE zone_id=?',
                    (json.dumps(definition), self.zones['c']))
        self.assertIsNone(await self.prepare())
        self.assertFalse(any('selection_journal' in s for s in self.trace))
        self._query('DELETE FROM habitus_zones WHERE zone_id=?', (self.zones['c'],))
        self.assertIsNone(await self.prepare())
        self.assertFalse(await self.validate())

    async def test_unbound_pending_wrong_schema_disabled_and_no_name_guess(self):
        labels = ('label_a', 'label_c')
        for profile in (None, {**self.profiles['c'], 'label_id': None, 'label_name': 'Pending'},
                        {**self.profiles['c'], 'schema': 'other'}):
            with self.subTest(profile=profile):
                self._save_profile('c', profile)
                self.assertIsNone(await self.prepare(labels))
                self.assertFalse(any('selection_journal' in s for s in self.trace))
        self._save_profile('c', self.profiles['c'])
        definition = json.loads(self.db.execute('SELECT definition FROM habitus_zones WHERE zone_id=?',
                                               (self.zones['c'],)).fetchone()[0])
        self._query('UPDATE habitus_zones SET definition=? WHERE zone_id=?',
                    (json.dumps({**definition, 'enabled': False}), self.zones['c']))
        self.assertIsNone(await self.prepare(labels))
        self.assertIsNone(await self.prepare(('label_a', 'same_name')))

    async def test_invalid_owner_and_immutable_scope_denied_without_sqlite(self):
        prepare = self.store.motion_provenance_by_labels
        validate = self.store.motion_provenance_revalidate
        pair = ('label_a', 'label_b')
        scope = self.scope('a', 'b')
        with patch.object(sqlite3, 'connect') as connect:
            for labels in (list(pair), pair[:1], pair + ('label_a',), pair + ('$new_zone_label',),
                           pair + ('habitus_zone',), pair + (' x ',), pair + ('x\n',),
                           tuple('label_' + str(i) for i in range(129))):
                self.assertIsNone(await prepare(labels, owner=self.owner, current=lambda *_: self.owner))
            for bad in (scope[:1], list(scope), scope + (scope[0],),
                        (scope[0], (*scope[1][:1], True, *scope[1][2:])),
                        (scope[0], (*scope[1][:2], 'label_a', scope[1][3])),
                        (scope[0], (*scope[1][:3], ('sensor.b',))),
                        (scope[0], (*scope[1][:3], ('binary_sensor.a',))),
                        (scope[0], (*scope[1][:3], tuple('binary_sensor.x' + str(i) for i in range(48)))),
                        (scope[0], (*scope[1][:3], ('binary_sensor.b', 'binary_sensor.b')))):
                self.assertIs(await validate(bad, owner=self.owner, current=lambda *_: self.owner), False)
            for token, seen in ((None, None), (True, True), (self.owner, object())):
                self.assertIsNone(await prepare(pair, owner=token, current=lambda *_: seen))
                self.assertIs(await validate(scope, owner=token, current=lambda *_: seen), False)
            connect.assert_not_called()

    async def test_malformed_context_and_row_bound_never_return_prefix(self):
        # A malformed competing row cannot silently establish uniqueness.
        self._query('UPDATE zone_context SET config=? WHERE zone_id=?',
                    ('{"zone_structure":{},"zone_structure":{"label_id":"label_a"}}', self.zones['c']))
        self.assertIsNone(await self.prepare())
        self.assertFalse(any('selection_journal' in s for s in self.trace))
        self._save_profile('c', self.profiles['c'])
        with self.db:
            self.db.executemany('INSERT INTO zone_context VALUES (?, ?)',
                                (('orphan_' + str(i), '{}') for i in range(126)))
        self.assertIsNone(await self.prepare())
        self.assertIs(await self.validate(), False)
        self.assertFalse(any('selection_journal' in s for s in self.trace))

    async def test_stale_gap_and_pruned_histories_stay_neutral(self):
        self._query('DELETE FROM selection_journal WHERE zone_id=?', (self.zones['c'],))
        result = await self.prepare(('label_c', 'label_a', 'label_b'))
        self.assertEqual(((self.zones['a'], 1, 'label_a'), (self.zones['b'], 1, 'label_b')), result[0])
        self.assertIsNone(await self.prepare(('label_a', 'label_c')))
        self._query('UPDATE zones SET revision=2 WHERE zone_id=?', (self.zones['a'],))
        self.assertIsNone(await self.prepare())

    async def test_combined_actual_journal_bound_no_prefix(self):
        self.store.journal_limit = 6000
        zid = self.zones['a']
        with self.db:
            self.db.executemany('INSERT INTO selection_journal(zone_id,revision,changes) VALUES (?,?,?)',
                                ((zid, i, '{}') for i in range(2, 4999)))
            self.db.execute('UPDATE zones SET revision=4998 WHERE zone_id=?', (zid,))
        labels = ('label_a', 'label_b', 'label_c')
        result = await self.prepare(labels)
        self.assertEqual(5000, sum(len(v['journal']) for v in result[1].values()))
        self._query('INSERT INTO selection_journal(zone_id,revision,changes) VALUES (?,4999,?)', (zid, '{}'))
        self._query('UPDATE zones SET revision=4999 WHERE zone_id=?', (zid,))
        self.assertIsNone(await self.prepare(labels))

    async def test_revalidation_is_one_local_read_of_exact_relevant_rows(self):
        scope = self.scope('a', 'b')
        calls = []

        def current(store, selected):
            calls.append((store is self.store, selected is scope))
            return self.owner

        self.assertIs(await self.validate(scope, current), True)
        self.assertEqual([(True, True)] * 2, calls)
        self.assertEqual(0, sum('selection_journal' in s for s in self.trace))
        choices = [s for s in self.trace if 'FROM selections' in s]
        self.assertEqual(1, len(choices))
        self.assertIn("'binary_sensor.a'", choices[0])
        self.assertIn("'binary_sensor.b'", choices[0])
        self.assertNotIn("'binary_sensor.c'", choices[0])

    async def test_real_revision_aba_and_same_revision_contradictions_deny(self):
        from contextlib import nullcontext

        scope = self.scope('a', 'b')
        zid = self.zones['a']
        with patch('pilotsuite.core.selections.closing', nullcontext), \
                patch.object(sqlite3, 'connect', return_value=self.db):
            self.store._patch(zid, 1, {'binary_sensor.a': 'ignored'}, None)
            changed = self.store._patch(zid, 2, {'binary_sensor.a': 'relevant'}, None)
        self.assertEqual(3, changed['revision'])
        self.assertIs(await self.validate(scope), False)
        fresh = ((zid, 3, 'label_a', ('binary_sensor.a',)), scope[1])
        self.assertIs(await self.validate(fresh), True)
        self._query("UPDATE selections SET decision='ignored' WHERE zone_id=? AND entity_id='binary_sensor.a'", (zid,))
        self.assertIs(await self.validate(fresh), False)
        self._query("UPDATE selections SET decision='relevant' WHERE zone_id=? AND entity_id='binary_sensor.a'", (zid,))
        self._save_profile('a', {**self.profiles['a'], 'members': {}})
        self.assertIs(await self.validate(fresh), False)
        self._save_profile('a', {**self.profiles['a'], 'label_id': 'new_label'})
        self.assertIs(await self.validate(fresh), False)

    async def test_owner_loss_discards_result_and_schema_no_migration(self):
        tokens = iter((self.owner, object()))
        self.assertIsNone(await self.prepare(current=lambda *_: next(tokens)))
        tokens = iter((self.owner, object()))
        self.assertIs(await self.validate(current=lambda *_: next(tokens)), False)
        for version in (8, 10):
            self.db.execute('PRAGMA user_version=' + str(version))
            before = self.db.serialize()
            from contextlib import nullcontext
            with patch('pilotsuite.core.selections.closing', nullcontext), \
                    patch.object(sqlite3, 'connect', return_value=self.db) as connect:
                self.assertIsNone(await self.store.motion_provenance_by_labels(
                    ('label_a', 'label_b'), owner=self.owner, current=lambda *_: self.owner))
                self.assertIs(await self.store.motion_provenance_revalidate(
                    self.scope('a', 'b'), owner=self.owner, current=lambda *_: self.owner), False)
                self.assertEqual(2, connect.call_count)
            self.assertEqual(before, self.db.serialize())

    def label_candidates(self, *keys):
        return tuple(('label_' + key, (('binary_sensor.' + key, 'zwave_js', 'uid_' + key),)) for key in keys)

    async def test_owner_join_exact_labels_one_read_and_revalidation(self):
        from functools import partial
        from pilotsuite.zone_adoption import preview_motion_provenance_by_labels

        requested = self.label_candidates('b', 'missing', 'a')
        calls = []

        def current(store, scope):
            calls.append((store is self.store, scope is requested))
            return self.owner

        result = await self._read(partial(preview_motion_provenance_by_labels, self.store), requested, current)
        self.assertEqual([(True, True)] * 3, calls)
        self.assertEqual(1, sum('selection_journal' in s for s in self.trace))
        self.assertEqual({'authority': 'mapping_only', 'evidence': 'conditional_local_identity_at_read',
                          'matches': {self.zones[key]: {'revision': 1, 'label_id': 'label_' + key,
                                                       'retained': {'binary_sensor.' + key: 'relevant'}}
                                      for key in ('a', 'b')}}, result)
        self.assertNotIn('uid_', json.dumps(result))
        self.assertNotIn('journal', json.dumps(result))
        # Conditional local matches have no action grant; a caller must still
        # independently admit exact current HA identities before History.
        scope = tuple((zid, row['revision'], row['label_id'], tuple(row['retained']))
                      for zid, row in result['matches'].items())
        self.assertIs(await self.validate(scope), True)
        self.assertFalse(any('selection_journal' in s for s in self.trace))
        self._query("UPDATE zones SET revision=2 WHERE zone_id=?", (self.zones['a'],))
        self.assertIs(await self.validate(scope), False)

    async def test_owner_join_wrong_identity_and_optional_digest_remain_conditional(self):
        from functools import partial
        from hashlib import sha256
        from pilotsuite.zone_adoption import preview_motion_provenance_by_labels

        run = partial(preview_motion_provenance_by_labels, self.store)
        a, b = self.label_candidates('a', 'b')
        wrong = ('label_a', (('binary_sensor.a', 'zwave_js', 'different_uid'),))
        result = await self._read(run, (wrong, b))
        self.assertEqual({self.zones['b']}, set(result['matches']))
        nonce = 'a' * 32

        def fingerprint(candidate):
            _, platform, uid = candidate
            body = json.dumps([nonce, 'binary_sensor', platform, uid],
                              ensure_ascii=False, separators=(',', ':')).encode('utf-8')
            return sha256(b"PilotSuite motion candidate identity v1\0" + body).hexdigest()

        digests = tuple((label, tuple((c[0], fingerprint(c)) for c in candidates))
                        for label, candidates in (a, b))
        direct = await self._read(run, (a, b))
        digested = await self._read(partial(run, nonce=nonce), digests)
        self.assertEqual(direct, digested)
        self.assertNotIn(nonce, json.dumps(digested))
        self.assertTrue(all(c[1] not in json.dumps(digested) for _, group in digests for c in group))

    async def test_owner_join_observed_loss_never_restores_result(self):
        from contextlib import nullcontext
        from pilotsuite.zone_adoption import preview_motion_provenance_by_labels

        scope = self.label_candidates('a', 'b')
        for sequence, expected_checks in (((self.owner, object(), self.owner), 2),
                                          ((self.owner, self.owner, object(), self.owner), 3)):
            seen = []
            tokens = iter(sequence)

            def current(store, requested):
                self.assertIs(store, self.store)
                self.assertIs(requested, scope)
                seen.append(True)
                return next(tokens)

            self.db.execute('PRAGMA query_only=ON')
            try:
                with patch('pilotsuite.core.selections.closing', nullcontext), \
                        patch.object(sqlite3, 'connect', return_value=self.db) as connect:
                    result = await preview_motion_provenance_by_labels(self.store, scope,
                                                                       owner=self.owner, current=current)
                    self.assertEqual({}, result['matches'])
                    connect.assert_called_once_with(self.store.path.absolute().as_uri() + '?mode=ro', uri=True)
                self.assertEqual(expected_checks, len(seen))
            finally:
                self.db.execute('PRAGMA query_only=OFF')
        # A fresh operation may observe our unchanged actual local data.
        from functools import partial
        self.assertEqual(2, len((await self._read(partial(preview_motion_provenance_by_labels, self.store),
                                                   scope))['matches']))

    async def test_owner_join_malformed_duplicate_and_unowned_denied_before_open(self):
        from pilotsuite.zone_adoption import preview_motion_provenance_by_labels

        a, b = self.label_candidates('a', 'b')
        malformed = ('label_a', (('sensor.a', 'zwave_js', 'uid_a'),))
        missing_duplicate = ('missing', a[1])
        invalid = ((a,), [a, b], (a, a), (a, b, missing_duplicate), (malformed, b),
                   (a, ('label_b', (('binary_sensor.b', 'zwave_js', 'uid_a'),))),
                   (a, ('label_b', tuple(('binary_sensor.x' + str(i), 'demo', 'u' + str(i))
                                         for i in range(500)))),
                   (a, ('habitus_zone', b[1])))
        with patch.object(sqlite3, 'connect') as connect:
            for scope in invalid:
                result = await preview_motion_provenance_by_labels(self.store, scope,
                                                                   owner=self.owner, current=lambda *_: self.owner)
                self.assertEqual({}, result['matches'])
            for owner, current in ((None, lambda *_: None), (self.owner, lambda *_: object())):
                result = await preview_motion_provenance_by_labels(self.store, (a, b), owner=owner, current=current)
                self.assertEqual({}, result['matches'])
            connect.assert_not_called()

    def _motion_route_fixture(self, body, *, headers=None, raw=None):
        import types
        from hashlib import sha256
        from multidict import CIMultiDict
        from pilotsuite.app import SERVICE_KEY, _ingress_owner_direct_read
        from pilotsuite.learning_entry_api import MOTION_PROVENANCE_PATH, register_motion_provenance
        from pilotsuite.hermes_catalog_api import PEER

        actor = 'a' * 32
        settings = types.SimpleNamespace(canonical_build=True, supervisor_token='fixture',
                                         ingress_allowed_peers=(PEER,), ha_ws_url='ws://supervisor/core/websocket')
        service = types.SimpleNamespace(settings=settings, selections=self.store)
        class App(dict):
            pass
        routes = {}
        app = App({SERVICE_KEY: service})
        app.router = types.SimpleNamespace(add_post=lambda path, handler: routes.setdefault(path, handler))
        register_motion_provenance(app, service_key=SERVICE_KEY, read_owner=_ingress_owner_direct_read)
        self.assertEqual([MOTION_PROVENANCE_PATH], list(routes))
        original = [('X-Remote-User-Id', actor), ('X-Remote-User-Groups', 'system-admin'),
                    ('X-PilotSuite-Expected-Actor', actor), ('Sec-Fetch-Site', 'same-origin'),
                    ('Content-Type', 'application/json')]
        data = json.dumps(body).encode() if raw is None else raw
        class Body:
            async def iter_chunked(self, size):
                for i in range(0, len(data), size):
                    yield data[i:i+size]
        transport = types.SimpleNamespace(is_closing=lambda: False,
                                          get_extra_info=lambda key: (PEER, 12345) if key == 'peername' else None)
        req = types.SimpleNamespace(app=app, method='POST', path=MOTION_PROVENANCE_PATH, raw_path=MOTION_PROVENANCE_PATH,
                                    query={}, headers=CIMultiDict(original if headers is None else headers),
                                    remote=PEER, transport=transport, content_type='application/json', charset=None,
                                    content_length=len(data), content=Body())
        return routes[MOTION_PROVENANCE_PATH], req, service

    def _motion_prepare_body(self, *keys):
        from hashlib import sha256
        nonce = 'b' * 32
        return {'operation': 'prepare', 'nonce': nonce, 'zones': [
            {'label_id': 'label_' + key, 'candidates': [
                {'entity': 'binary_sensor.' + key,
                 'digest': sha256(b"PilotSuite motion candidate identity v1\0" +
                                  json.dumps([nonce, 'binary_sensor', 'zwave_js', 'uid_' + key],
                                             ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()}]}
            for key in keys]}

    async def _invoke_motion_route(self, route, req, *, local=False, admin=None, on_connect=None):
        from contextlib import nullcontext
        from unittest.mock import AsyncMock
        from pilotsuite import hermes_catalog_api as authority

        before = self.db.serialize()
        trace = []
        self.db.execute('PRAGMA query_only=ON')
        self.db.set_trace_callback(trace.append)
        def connect(*args, **kwargs):
            if not local:
                raise AssertionError('unadmitted local database open')
            if on_connect:
                on_connect()
            return self.db
        verifier = AsyncMock(return_value=True) if admin is None else AsyncMock(side_effect=admin)
        try:
            with patch('pilotsuite.core.selections.closing', nullcontext), patch.object(sqlite3, 'connect', side_effect=connect) as opened, \
                    patch.object(authority, 'verify_admin', verifier):
                response = await route(req)
                if local:
                    opened.assert_called_once_with(self.store.path.absolute().as_uri() + '?mode=ro', uri=True)
                else:
                    opened.assert_not_called()
        finally:
            self.db.set_trace_callback(None)
            self.db.execute('PRAGMA query_only=OFF')
        self.assertEqual(before, self.db.serialize())
        self.assertEqual('no-store', response.headers['Cache-Control'])
        self.assertFalse(any(s.lstrip().upper().startswith(('INSERT', 'UPDATE', 'DELETE', 'CREATE', 'ALTER', 'DROP')) for s in trace))
        return response.status, json.loads(response.body), trace, verifier

    async def test_motion_local_route_actual_store_prepare_and_revalidate(self):
        body = self._motion_prepare_body('b', 'missing', 'a')
        route, req, service = self._motion_route_fixture(body)
        status, result, trace, verify = await self._invoke_motion_route(route, req, local=True)
        self.assertEqual(200, status)
        self.assertEqual({'authority':'mapping_only', 'evidence':'conditional_local_identity_at_read',
                          'matches':{self.zones[key]: {'revision':1, 'label_id':'label_' + key,
                                                       'retained':{'binary_sensor.' + key:'relevant'}}
                                     for key in ('a','b')}}, result)
        self.assertEqual(2, verify.await_count)
        self.assertTrue(all(call.args == ('fixture', 'a'*32) and not call.kwargs for call in verify.await_args_list))
        self.assertEqual(1, sum('selection_journal' in sql for sql in trace))
        encoded = json.dumps(result)
        self.assertNotIn('uid_', encoded)
        self.assertNotIn('journal', encoded)
        self.assertNotIn(body['nonce'], encoded)
        self.assertTrue(all(candidate['digest'] not in encoded for row in body['zones'] for candidate in row['candidates']))
        revalidate = {'operation':'revalidate', 'zones':[
            {'zone_id':zid, 'revision':row['revision'], 'label_id':row['label_id'],
             'relevant':list(row['retained'])} for zid,row in result['matches'].items()]}
        r, q, _ = self._motion_route_fixture(revalidate)
        status, result, trace, verify = await self._invoke_motion_route(r, q, local=True)
        self.assertEqual((200, {'current':True}), (status, result))
        self.assertEqual(2, verify.await_count)
        self.assertFalse(any('selection_journal' in sql for sql in trace))
        self._query('UPDATE zones SET revision=2 WHERE zone_id=?', (self.zones['a'],))
        r, q, _ = self._motion_route_fixture(revalidate)
        status, result, _, _ = await self._invoke_motion_route(r, q, local=True)
        self.assertEqual((200, {'current':False}), (status, result))

    async def test_motion_local_route_rejects_bad_actor_path_and_noncanonical(self):
        body = self._motion_prepare_body('a', 'b')
        for change in ('wrongactor','duplicateactor','crosssite','oldhandoff','encodedpath','query','closed','noncanonical','othermethod'):
            with self.subTest(change=change):
                route, req, service = self._motion_route_fixture(body)
                if change == 'wrongactor': req.headers['X-PilotSuite-Expected-Actor'] = 'b'*32
                if change == 'duplicateactor': req.headers.add('X-PilotSuite-Expected-Actor','a'*32)
                if change == 'crosssite': req.headers['Sec-Fetch-Site'] = 'cross-site'
                if change == 'oldhandoff': req.headers.add('X-PilotSuite-Session-Handoff','1')
                if change == 'encodedpath': req.raw_path = '/api/v1/motion%2Dprovenance'
                if change == 'query': req.query = {'x':'1'}
                if change == 'closed': req.transport.is_closing = lambda: True
                if change == 'noncanonical': service.settings.canonical_build = False
                if change == 'othermethod': req.method = 'GET'
                status, result, _, verify = await self._invoke_motion_route(route, req)
                self.assertEqual((403, {'error':'authority_unavailable'}), (status,result))
                verify.assert_not_awaited()

    async def test_motion_local_route_closed_bounded_input_no_db(self):
        from copy import deepcopy
        body = self._motion_prepare_body('a','b')
        invalid = []
        for mutate in ('nonce','rawuid','extra','duplicateentity','duplicatedigest','duplicatelabel','too_many','reserved','wrongoperation'):
            value = deepcopy(body)
            if mutate == 'nonce': value['nonce'] = 'x'*32
            if mutate == 'rawuid': value['zones'][0]['candidates'][0] = {'entity':'binary_sensor.a','unique_id':'uid_a'}
            if mutate == 'extra': value['revision'] = 1
            if mutate == 'duplicateentity': value['zones'][1]['candidates'][0]['entity'] = 'binary_sensor.a'
            if mutate == 'duplicatedigest': value['zones'][1]['candidates'][0]['digest'] = value['zones'][0]['candidates'][0]['digest']
            if mutate == 'duplicatelabel': value['zones'][1]['label_id'] = 'label_a'
            if mutate == 'too_many': value['zones'][0]['candidates'] = [
                {'entity':'binary_sensor.x'+str(i),'digest':f'{i:064x}'} for i in range(48)]
            if mutate == 'reserved': value['zones'][0]['label_id'] = 'habitus_zone'
            if mutate == 'wrongoperation': value['operation'] = 'history'
            invalid.append(value)
        invalid.extend([{'operation':'revalidate','zones':[{'zone_id':self.zones['a'],'label_id':'label_a',
                                                             'revision':True,'relevant':['binary_sensor.a']},
                                                            {'zone_id':self.zones['b'],'label_id':'label_b',
                                                             'revision':1,'relevant':['binary_sensor.b']}]},
                        {'operation':'revalidate','nonce':'a'*32,'zones':[]}])
        for value in invalid:
            r,q,_ = self._motion_route_fixture(value)
            status,result,_,_ = await self._invoke_motion_route(r,q)
            self.assertEqual((400,{'error':'invalid_motion_scope'}),(status,result))
        r,q,_ = self._motion_route_fixture(None,raw=b'{"operation":"prepare","operation":"revalidate"}')
        status,result,_,_ = await self._invoke_motion_route(r,q)
        self.assertEqual((400,{'error':'invalid_motion_scope'}),(status,result))
        r,q,_ = self._motion_route_fixture(None,raw=b' '*32769)
        q.content_length = None
        status,result,_,_ = await self._invoke_motion_route(r,q)
        self.assertEqual((400,{'error':'invalid_motion_scope'}),(status,result))

    async def test_motion_local_route_lost_owner_never_returns_result(self):
        body = self._motion_prepare_body('a','b')
        # A failed second stock admin verification cannot release a local map.
        route,req,_ = self._motion_route_fixture(body)
        status,result,_,verify = await self._invoke_motion_route(route,req,local=True,admin=[True,False])
        self.assertEqual((403,{'error':'authority_unavailable'}),(status,result))
        self.assertEqual(2,verify.await_count)
        # Observe transport loss during the single existing read.
        route,req,service = self._motion_route_fixture(body)
        status,result,_,verify = await self._invoke_motion_route(
            route,req,local=True,on_connect=lambda:setattr(req,'transport',None))
        self.assertEqual((403,{'error':'authority_unavailable'}),(status,result))
        self.assertEqual(1,verify.await_count)
        # This is not a cached grant: a fresh exact request needs fresh admin proof.
        route,req,_ = self._motion_route_fixture(body)
        status,result,_,verify = await self._invoke_motion_route(route,req,admin=[False])
        self.assertEqual((403,{'error':'authority_unavailable'}),(status,result))
        self.assertEqual(1,verify.await_count)

    async def test_motion_local_route_deadline_and_old_guard_semantics(self):
        from aiohttp import web
        from unittest.mock import AsyncMock
        from pilotsuite import hermes_catalog_api as authority, learning_entry_api
        from pilotsuite.app import _ingress_owner_direct_read

        body = self._motion_prepare_body('a','b')
        route,req,service = self._motion_route_fixture(body)
        class HeldBody:
            async def iter_chunked(self, size):
                await asyncio.sleep(.2)
                yield b'{}'
        req.content = HeldBody()
        with patch.object(learning_entry_api,'_MOTION_TIMEOUT',.01):
            status,result,_,verify = await self._invoke_motion_route(route,req)
        self.assertEqual((503,{'error':'motion_provenance_unavailable'}),(status,result))
        self.assertEqual(1,verify.await_count)
        # Existing old reader remains guarded exactly as before, with no new
        # motion body, expected-actor header or callback argument requirement.
        del req.headers['X-PilotSuite-Expected-Actor']
        req.path = req.raw_path = '/api/v1/zones/old/history'
        reader = AsyncMock(return_value=web.json_response({'old':True}))
        with patch.object(authority,'verify_admin',new_callable=AsyncMock,return_value=True) as verify:
            result = await _ingress_owner_direct_read(req,reader)
            self.assertEqual({'old':True},json.loads(result.body))
            reader.assert_awaited_once_with(req)
            self.assertEqual(2,verify.await_count)
        service.settings.canonical_build = False
        with patch.object(authority,'verify_admin',new_callable=AsyncMock) as verify:
            result = await _ingress_owner_direct_read(req,reader)
            self.assertEqual({'old':True},json.loads(result.body))
            verify.assert_not_awaited()

    async def test_independent_motion_reply_must_not_escape_hard_deadline_after_final_admin(self):
        # Same actual registered route and real in-memory local store; alter
        # only the monotonic clock at the last successful fixed auth reply.
        route,req,_=self._motion_route_fixture(self._motion_prepare_body('a','b'))
        loop=asyncio.get_running_loop()
        original_time=loop.time
        offset=0
        count=0
        async def admin(*args,**kwargs):
            nonlocal count,offset
            count+=1
            if count==2:
                offset=60
            return True
        def clock():
            return original_time()+offset
        with patch.object(loop,'time',clock):
            status,result,trace,verify=await self._invoke_motion_route(route,req,local=True,admin=admin)
        self.assertEqual(2,count)
        self.assertEqual(1,sum('selection_journal' in sql for sql in trace))
        print('HARD_DEADLINE_FINAL_STATUS',status,sorted(result))
        self.assertEqual((503,{'error':'motion_provenance_unavailable'}),(status,result))

class DirectRelevanceChoiceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        from contextlib import nullcontext
        from pilotsuite.core.zones import ZoneStore
        from pilotsuite.core.zone_structure import setup_profile

        self.store = SelectionStore(Path('direct-choice-fixture'))
        self.db = sqlite3.connect(':memory:', check_same_thread=False)
        self.addCleanup(self.db.close)
        self.zones = ZoneStore(self.store)
        self.eid, self.label = 'binary_sensor.a', 'label_a'
        self.anchor = 'binary_sensor.root_a'
        self.other_relevant, self.other_ignored = 'binary_sensor.other_relevant', 'binary_sensor.other_ignored'
        self.other_unreviewed = 'binary_sensor.other_unreviewed'
        self.catalog = [dict(entity_id=eid, platform='zwave_js', unique_id='uid_'+eid,
                             in_registry=True, disabled=False, device_class='motion',
                             labels=[self.label], device_labels=[]) for eid in
                        (self.eid, self.other_relevant, self.other_ignored, self.other_unreviewed)]
        self.catalog.append(dict(entity_id=self.anchor,platform='zwave_js',unique_id='uid_'+self.anchor,
                                 in_registry=True,disabled=False,device_class='occupancy',labels=[self.label,'habitus_zone'],device_labels=[]))
        self.catalog.append(dict(entity_id='sensor.extra',platform='fixture',unique_id='uid_other_sensor',
                                 in_registry=True,disabled=False,device_class='temperature',labels=[self.label],device_labels=[]))
        labels = [{'label_id': self.label, 'name': 'Room A'}, {'label_id':'label_b','name':'Room B'}, {'label_id':'habitus_zone','name':'Habitus Zone'}]
        self.profile = setup_profile(dict(label_id=self.label, entity_ids=[r['entity_id'] for r in self.catalog],
                                          relevant_entity_ids=[self.other_relevant],roles={self.anchor:['Habitus Zone']}), labels, self.catalog)
        self.definition = ZoneStore.validate(dict(name='Room A',area_ids=['a'],extra_entity_ids=[],
                                                  enabled=True,profile='observe'))
        b_catalog = [dict(entity_id='binary_sensor.b',platform='zwave_js',unique_id='uid_b',
                          in_registry=True,disabled=False,device_class='motion',labels=['label_b'],device_labels=[])]
        b_profile = setup_profile(dict(label_id='label_b',entity_ids=['binary_sensor.b'],relevant_entity_ids=['binary_sensor.b']),labels,b_catalog)
        with patch.object(Path,'mkdir'), patch('pilotsuite.core.selections.closing',nullcontext), \
                patch('pilotsuite.core.zones.closing',nullcontext), patch.object(sqlite3,'connect',return_value=self.db):
            self.store._initialize()
            self.zid = self.zones._save(self.definition,None,None,self.profile,{self.other_relevant})['zone_id']
            self.b = self.zones._save({**self.definition,'name':'Room B','area_ids':['b']},None,None,b_profile,{'binary_sensor.b'})['zone_id']
            self.store._patch(self.zid,1,{self.other_unreviewed:'unreviewed'},None)

    def state(self):
        return self.store._read(self.db,self.zid)

    def raw(self):
        return self.db.serialize()

    def last_event(self):
        row=self.db.execute('SELECT changes FROM selection_journal WHERE zone_id=? ORDER BY revision DESC LIMIT 1',(self.zid,)).fetchone()
        return json.loads(row[0])

    def digest(self,eid=None,nonce='a'*32):
        from hashlib import sha256
        eid=eid or self.eid
        return sha256(b"PilotSuite motion candidate identity v1\0"+json.dumps(
            [nonce,'binary_sensor','zwave_js','uid_'+eid],ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

    def arguments(self,decision='relevant',**overrides):
        exact=dict(zone_id=self.zid,revision=self.state()['revision'],label_id=self.label,entity_id=self.eid,
                   nonce='a'*32,digest=self.digest(),decision=decision,anchor=(self.anchor,self.digest(self.anchor)),current=lambda:True)
        exact.update(overrides)
        return exact

    async def choice(self,decision='relevant',**overrides):
        from contextlib import nullcontext
        with patch('pilotsuite.core.zones.closing',nullcontext), patch.object(sqlite3,'connect',return_value=self.db):
            return await self.zones.set_direct_relevance(**self.arguments(decision,**overrides))

    def plain(self,choice):
        from contextlib import nullcontext
        with patch('pilotsuite.core.selections.closing',nullcontext),patch.object(sqlite3,'connect',return_value=self.db):
            return self.store._patch(self.zid,self.state()['revision'],{self.eid:choice},None)

    def preview(self,journal=None):
        from pilotsuite.zone_adoption import preview_selection_bindings
        selection=self.state()
        if journal is None:
            journal=list(self.db.execute('SELECT zone_id,revision,changes FROM selection_journal WHERE zone_id=? ORDER BY id',(self.zid,)))
        return preview_selection_bindings(selection,journal,schema_version=9,zone_id=self.zid,revision=selection['revision'],
                                          label_id=self.label,admitted_members=self.catalog)

    def fixed_rows(self):
        return (
            self.db.execute('SELECT definition FROM habitus_zones WHERE zone_id=?',(self.zid,)).fetchone(),
            self.db.execute('SELECT config FROM zone_context WHERE zone_id=?',(self.zid,)).fetchone(),
            self.db.execute('SELECT active FROM selection_modes WHERE zone_id=?',(self.zid,)).fetchone(),
            self.store._read(self.db,self.b),
        )

    async def test_single_choice_preserves_all_other_decisions_and_produces_existing_bound_event(self):
        before=self.state();fixed=self.fixed_rows()
        result=await self.choice()
        self.assertEqual({'zone_id':self.zid,'revision':before['revision']+1,'decision':'relevant','status':'saved'},result)
        self.assertEqual({**before['decisions'],self.eid:'relevant'},self.state()['decisions'])
        self.assertEqual(fixed,self.fixed_rows())
        event=self.last_event();self.assertEqual({'$definition','$structure','$relevance'},set(event))
        self.assertEqual({'before':self.definition,'after':self.definition},event['$definition'])
        self.assertEqual({'before':self.profile,'after':self.profile},event['$structure'])
        self.assertEqual({self.eid:'relevant'},event['$relevance'])
        self.assertEqual('relevant',self.preview()['retained'][self.eid])
        raw=self.raw();self.assertEqual('unchanged',(await self.choice())['status']);self.assertEqual(raw,self.raw())
        result=await self.choice('ignored')
        self.assertEqual('saved',result['status']);self.assertEqual(before['decisions'],self.state()['decisions'])
        self.assertEqual('ignored',self.preview()['retained'][self.eid]);self.assertEqual(fixed,self.fixed_rows())

    async def test_explicit_old_plain_relevant_confirmation_same_decision_one_marker_no_flip(self):
        self.plain('relevant')
        self.assertNotIn(self.eid,self.preview()['retained'])
        before=self.state();fixed=self.fixed_rows();raw=self.raw()
        self.assertEqual('confirmation_required',(await self.choice())['status'])
        self.assertEqual(raw,self.raw())
        result=await self.choice(confirm=True)
        self.assertEqual({'zone_id':self.zid,'revision':before['revision']+1,'decision':'relevant','status':'confirmed'},result)
        self.assertEqual(before['decisions'],self.state()['decisions']);self.assertEqual(fixed,self.fixed_rows())
        event=self.last_event();self.assertEqual({'$definition','$structure','$relevance','$relevance_confirmation'},set(event))
        self.assertEqual({},event['$relevance']);self.assertEqual({'entity_id':self.eid,'decision':'relevant'},event['$relevance_confirmation'])
        self.assertEqual('relevant',self.preview()['retained'][self.eid])
        raw=self.raw();self.assertEqual('unchanged',(await self.choice(confirm=True))['status']);self.assertEqual(raw,self.raw())
        self.plain('ignored');self.assertNotIn(self.eid,self.preview()['retained'])
        self.assertEqual('saved',(await self.choice())['status']);self.assertEqual('relevant',self.preview()['retained'][self.eid])

    async def test_invalid_stale_duplicate_label_missing_identity_and_malformed_journal_do_not_write(self):
        for kwargs in ({'digest':'f'*64},{'label_id':'label_b'},{'revision':1},{'entity_id':'binary_sensor.foreign'},
                       {'confirm':True},{'current':lambda:False}):
            before=self.raw()
            with self.assertRaises((InvalidSelection,SelectionConflict)):
                await self.choice(**kwargs)
            self.assertEqual(before,self.raw())
        context=self.db.execute('SELECT config FROM zone_context WHERE zone_id=?',(self.b,)).fetchone()[0]
        changed=json.loads(context);changed['zone_structure']['label_id']=self.label
        with self.db:self.db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',(json.dumps(changed),self.b))
        before=self.raw()
        with self.assertRaises(SelectionConflict):await self.choice()
        self.assertEqual(before,self.raw())
        with self.db:self.db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',(context,self.b))
        self.plain('relevant')
        with self.db:self.db.execute('UPDATE selection_journal SET changes=? WHERE zone_id=? AND revision=2',('{"$context":null}',self.zid))
        before=self.raw()
        with self.assertRaises(SelectionConflict):await self.choice(confirm=True)
        self.assertEqual(before,self.raw())

    async def test_confirmation_marker_bad_shapes_unconfirmed_prior_and_old_noop_stay_neutral(self):
        self.plain('relevant');await self.choice(confirm=True)
        journal=list(self.db.execute('SELECT zone_id,revision,changes FROM selection_journal WHERE zone_id=? ORDER BY id',(self.zid,)))
        original=json.loads(journal[-1][2])
        for mutation in (
            lambda v:v.pop('$relevance_confirmation'),
            lambda v:v['$relevance_confirmation'].update(decision='ignored'),
            lambda v:v['$relevance_confirmation'].update(entity_id=self.other_relevant),
            lambda v:v['$relevance_confirmation'].update(extra=True),
            lambda v:v['$relevance'].update({self.eid:'relevant'}),
            lambda v:v['$definition']['after'].update(name='Different'),
        ):
            candidate=json.loads(json.dumps(original));mutation(candidate)
            rows=journal[:-1]+[(self.zid,journal[-1][1],json.dumps(candidate))]
            self.assertEqual({'authority':'mapping_only','retained':{}},self.preview(rows))
        self.assertEqual('relevant',self.preview()['retained'][self.eid])

    async def test_confirmation_marker_never_expands_beyond_binary_motion_writer_type(self):
        from contextlib import nullcontext
        with patch('pilotsuite.core.selections.closing',nullcontext),patch.object(sqlite3,'connect',return_value=self.db):
            self.store._patch(self.zid,self.state()['revision'],{'sensor.extra':'relevant'},None)
        before=self.raw()
        with self.assertRaises(InvalidSelection):
            await self.choice(entity_id='sensor.extra',confirm=True)
        self.assertEqual(before,self.raw())
        # A foreign marker outside the actual writer's closed type cannot
        # manufacture a conditional identity binding from old plain choices.
        selection=self.state();selection={**selection,'revision':selection['revision']+1}
        journal=list(self.db.execute('SELECT zone_id,revision,changes FROM selection_journal WHERE zone_id=? ORDER BY id',(self.zid,)))
        marker={'$definition':{'before':self.definition,'after':self.definition},
                '$structure':{'before':self.profile,'after':self.profile},'$relevance':{},
                '$relevance_confirmation':{'entity_id':'sensor.extra','decision':'relevant'}}
        journal.append((self.zid,selection['revision'],json.dumps(marker)))
        from pilotsuite.zone_adoption import preview_selection_bindings
        self.assertEqual({'authority':'mapping_only','retained':{}},preview_selection_bindings(
            selection,journal,schema_version=9,zone_id=self.zid,revision=selection['revision'],
            label_id=self.label,admitted_members=self.catalog))

    async def test_last_gate_rolls_back_after_actual_selection_journal_and_revision_write(self):
        from threading import Event
        stop=Event()
        self.db.set_trace_callback(lambda sql:stop.set() if sql.startswith('INSERT INTO selection_journal') else None)
        before=self.raw()
        try:
            with self.assertRaises(SelectionConflict):
                await self.choice(current=lambda:not stop.is_set())
            self.assertTrue(stop.is_set())
        finally:self.db.set_trace_callback(None)
        self.assertEqual(before,self.raw())

    async def test_observed_async_cancel_before_commit_rolls_back_and_after_dispatch_is_uncertain(self):
        from contextlib import nullcontext
        from threading import Event
        for after in (False,True):
            reached,release=Event(),Event();before=self.raw()
            self.addCleanup(release.set)
            actual=self.zones._record_revision
            def pause_revision(*args):
                actual(*args)
                reached.set()
                if not release.wait(5):raise AssertionError('cancel fixture stalled')
            class CommitBarrier:
                def __init__(self,db):self.db=db
                def __getattr__(self,key):return getattr(self.db,key)
                def __enter__(self):self.db.__enter__();return self
                def __exit__(self,*args):return self.db.__exit__(*args)
                def commit(self):
                    self.db.commit();reached.set()
                    if not release.wait(5):raise AssertionError('postcommit fixture stalled')
            conn=CommitBarrier(self.db) if after else self.db
            guard=patch.object(self.zones,'_record_revision',side_effect=pause_revision) if not after else nullcontext()
            with guard,patch('pilotsuite.core.zones.closing',nullcontext),patch.object(sqlite3,'connect',return_value=conn):
                task=asyncio.create_task(self.zones.set_direct_relevance(**self.arguments()))
                self.assertTrue(await asyncio.to_thread(reached.wait,5))
                task.cancel();await asyncio.sleep(0);release.set()
                with self.assertRaises(asyncio.CancelledError):await task
            if not after:
                self.assertEqual(before,self.raw())
            else:
                self.assertNotEqual(before,self.raw());self.assertEqual('relevant',self.state()['decisions'][self.eid])
                self.assertEqual('relevant',self.preview()['retained'][self.eid])
                self.assertEqual({self.eid:'relevant'},self.last_event()['$relevance'])
                self.assertEqual(3,self.state()['revision'])

    async def test_bound_journal_capacity_cannot_silently_evict_other_provenance(self):
        self.store.journal_limit=self.db.execute('SELECT count(*) FROM selection_journal').fetchone()[0]
        before=self.raw()
        with self.assertRaises(SelectionConflict):await self.choice()
        self.assertEqual(before,self.raw())

    async def test_unjournaled_explicit_sibling_choice_never_rebinds_target_and_default_unreviewed_stays(self):
        for decision in ('relevant','ignored'):
            with self.db:self.db.execute('INSERT INTO selections VALUES(?,?,?)',(self.zid,'binary_sensor.unexplained',decision))
            before=self.raw()
            with self.assertRaises(SelectionConflict):await self.choice()
            self.assertEqual(before,self.raw())
            with self.db:self.db.execute('DELETE FROM selections WHERE zone_id=? AND entity_id=?',(self.zid,'binary_sensor.unexplained'))
        # A default explicit unreviewed row is not a new identity grant and
        # must neither block a valid changed choice nor be silently removed.
        with self.db:self.db.execute('INSERT INTO selections VALUES(?,?,?)',(self.zid,'binary_sensor.unexplained','unreviewed'))
        fixed=self.state()['decisions'];result=await self.choice()
        self.assertEqual('saved',result['status'])
        self.assertEqual({**fixed,self.eid:'relevant'},self.state()['decisions'])
        self.assertEqual({self.eid:'relevant'},self.last_event()['$relevance'])

    async def test_malformed_persisted_definition_is_direct_conflict_legacy_decode_unchanged(self):
        from contextlib import nullcontext
        revision=self.state()['revision']
        with self.db:self.db.execute('UPDATE habitus_zones SET definition=? WHERE zone_id=?',('{invalid',self.zid))
        before=self.raw()
        with self.assertRaises(SelectionConflict):await self.choice()
        self.assertEqual(before,self.raw())
        # Preserve the older general writer's malformed-data behavior.
        with patch('pilotsuite.core.zones.closing',nullcontext),patch.object(sqlite3,'connect',return_value=self.db):
            with self.assertRaises(json.JSONDecodeError):
                self.zones._save(self.definition,self.zid,revision)
        self.assertEqual(before,self.raw())

    async def test_existing_missing_journalled_sibling_and_saved_profile_mismatch_remain_neutral(self):
        with self.db:self.db.execute('DELETE FROM selections WHERE zone_id=? AND entity_id=?',(self.zid,self.other_relevant))
        before=self.raw()
        with self.assertRaises(SelectionConflict):await self.choice()
        self.assertEqual(before,self.raw())
        with self.db:self.db.execute('INSERT INTO selections VALUES(?,?,?)',(self.zid,self.other_relevant,'relevant'))
        raw=self.db.execute('SELECT config FROM zone_context WHERE zone_id=?',(self.zid,)).fetchone()[0]
        changed=json.loads(raw);changed['zone_structure']['members'][self.eid]['identity']['unique_id']='different'
        with self.db:self.db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',(json.dumps(changed),self.zid))
        before=self.raw()
        with self.assertRaises(SelectionConflict):await self.choice()
        self.assertEqual(before,self.raw())




    async def test_v3_direct_choice_requires_exact_saved_anchor_and_never_rebinds(self):
        for proof in (None, (self.anchor,'f'*64), ('binary_sensor.foreign_anchor',self.digest(self.anchor)),
                      (self.eid,self.digest()), (self.anchor,self.digest()), ('sensor.anchor',self.digest(self.anchor))):
            before=self.raw()
            with self.assertRaises((InvalidSelection,SelectionConflict)):
                await self.choice(anchor=proof)
            self.assertEqual(before,self.raw())
        self.assertEqual('saved',(await self.choice())['status'])


    def _motion_advisory_scope(self, *, nonce='a'*32, **changes):
        from pilotsuite.core.follow_on_feedback import _DirectMotionAdvisoryScope
        exact = dict(zone_id=self.zid, zone_revision=self.state()['revision'], label_id=self.label,
                     anchor=(self.anchor,self.digest(self.anchor,nonce)),
                     candidates=tuple((eid,self.digest(eid,nonce)) for eid in (self.eid,self.other_relevant)),
                     nonce=nonce, window_start_us=1000000, window_end_us=21601000000,
                     source_counts=((self.eid,3),(self.other_relevant,1)), episodes=2, gaps=True)
        exact.update(changes)
        return _DirectMotionAdvisoryScope(**exact)

    def _motion_advisory_decision(self, scope, decision=None, revision=None, *,
                                  actor='a'*32, owner=None, current=None):
        from pilotsuite.core.follow_on_feedback import _direct_motion_advisory_feedback
        owner = object() if owner is None else owner
        if current is None:
            current=lambda store,actual,who: owner if store is self.store and actual is scope and who==actor else None
        with self.db:
            self.db.execute('BEGIN' if decision is None else 'BEGIN IMMEDIATE')
            return _direct_motion_advisory_feedback(self.db,self.store,scope,actor=actor,owner=owner,
                                                     current=current,decision=decision,revision=revision)

    async def test_dormant_direct_advisory_exact_current_scope_and_actor_decision_cas(self):
        # The existing selected relevance fixture uses a real in-memory
        # SelectionStore/ZoneStore. No App/Ingress, HA or physical database.
        await self.choice()
        scope=self._motion_advisory_scope()
        before=list(self.db.iterdump())
        self.assertEqual({'decision':'unset','revision':0},self._motion_advisory_decision(scope))
        self.assertEqual(before,list(self.db.iterdump()))
        self.assertEqual({'decision':'unset','revision':0},self._motion_advisory_decision(scope,'unset',0))
        self.assertEqual(before,list(self.db.iterdump()))
        self.assertEqual({'decision':'accepted','revision':1},self._motion_advisory_decision(scope,'accepted',0))
        saved=self.raw()
        self.assertEqual({'decision':'accepted','revision':1},self._motion_advisory_decision(scope,'accepted',1))
        self.assertEqual(saved,self.raw())
        self.assertIsNone(self._motion_advisory_decision(scope,'rejected',0))
        self.assertEqual(saved,self.raw())
        for decision,old,new in [('rejected',1,2),('later',2,3),('unset',3,4)]:
            self.assertEqual({'decision':decision,'revision':new},self._motion_advisory_decision(scope,decision,old))
        self.assertIsNone(self._motion_advisory_decision(scope,'accepted',0))
        self.assertEqual({'decision':'unset','revision':4},self._motion_advisory_decision(scope))
        # A new actor, exact read operation or changed bounded observation
        # cannot see/adopt the old advisory's decision. No family key.
        self.assertEqual({'decision':'unset','revision':0},self._motion_advisory_decision(scope,actor='b'*32))
        self.assertEqual({'decision':'later','revision':1},self._motion_advisory_decision(scope,'later',0,actor='b'*32))
        self.assertEqual({'decision':'unset','revision':4},self._motion_advisory_decision(scope))
        self.assertEqual({'decision':'unset','revision':0},self._motion_advisory_decision(self._motion_advisory_scope(nonce='b'*32)))
        self.assertEqual({'decision':'unset','revision':0},self._motion_advisory_decision(
            self._motion_advisory_scope(source_counts=((self.eid,4),(self.other_relevant,1)))))
        rows=self.db.execute('SELECT candidate,decision,revision FROM follow_on_feedback ORDER BY revision').fetchall()
        self.assertEqual([(r[1],r[2]) for r in rows],[('later',1),('unset',4)])
        self.assertTrue(all(__import__('re').fullmatch(r'[0-9a-f]{64}',r[0]) for r in rows))
        self.assertEqual(before,[line for line in self.db.iterdump()
                                 if not line.startswith(('CREATE TABLE follow_on_feedback','INSERT INTO "follow_on_feedback"'))])

    async def test_dormant_direct_advisory_scope_validation_denies_stale_or_partial(self):
        from dataclasses import replace
        from pilotsuite.core.follow_on_feedback import _direct_motion_advisory_feedback
        await self.choice()
        scope=self._motion_advisory_scope()
        cases=[
            replace(scope,zone_id=self.b),replace(scope,zone_revision=scope.zone_revision-1),
            replace(scope,label_id='label_b'),
            replace(scope,candidates=((self.eid,'f'*64),scope.candidates[1])),
            replace(scope,candidates=(*scope.candidates,(self.other_ignored,self.digest(self.other_ignored))),
                    source_counts=(*scope.source_counts,(self.other_ignored,1))),
            replace(scope,source_counts=((self.eid,3),)),replace(scope,source_counts=((self.eid,3),(self.eid,1))),
            replace(scope,source_counts=((self.eid,3),(self.other_relevant,True))),
            replace(scope,source_counts=((self.eid,5001),(self.other_relevant,0))),
            replace(scope,source_counts=((self.eid,1),(self.other_relevant,0))),
            replace(scope,episodes=True),replace(scope,episodes=73),replace(scope,gaps=1),
            replace(scope,window_end_us=scope.window_end_us+1000),
            replace(scope,window_start_us=scope.window_start_us+1,window_end_us=scope.window_end_us+1)]
        for candidate in cases:
            before=self.raw()
            with self.assertRaises((SelectionConflict,InvalidSelection)):
                self._motion_advisory_decision(candidate,'accepted',0)
            self.assertEqual(before,self.raw())
        for decision,revision in [('execute',0),('accepted',True),('accepted',-1),('accepted',2**53-1),(None,0)]:
            before=self.raw()
            with self.assertRaises(InvalidSelection):
                self._motion_advisory_decision(scope,decision,revision)
            self.assertEqual(before,self.raw())
        before=self.raw()
        owner=object()
        with self.assertRaises(SelectionConflict):
            self._motion_advisory_decision(scope,'accepted',0,actor='b'*32,owner=owner,
                current=lambda store,actual,actor:owner if actor=='a'*32 else None)
        with self.assertRaises(SelectionConflict):
            self._motion_advisory_decision(replace(scope),'accepted',0,owner=owner,
                current=lambda store,actual,actor:owner if actual is scope else None)
        self.assertEqual(before,self.raw())
        with self.assertRaises(RuntimeError):
            _direct_motion_advisory_feedback(self.db,self.store,scope,actor='a'*32,owner=owner,
                                              current=lambda *_:owner,decision='accepted',revision=0)
        self.assertEqual(before,self.raw())
        # Existing local revision changed after the read; the write's own
        # transaction must reject even if the old UI custody returns true.
        self.plain('ignored')
        before=self.raw()
        with self.assertRaises(SelectionConflict):
            self._motion_advisory_decision(scope,'accepted',0)
        self.assertEqual(before,self.raw())
        # Dormant v10 context must not admit any direct-tagged activity
        # through this advisory primitive. This is a RAM-only test row.
        from pilotsuite.core.selections import SELECTION_SCHEMA_VERSION
        if SELECTION_SCHEMA_VERSION==10:
            await self.choice()
            self.assertEqual({'decision':'unset','revision':0},self._motion_advisory_decision(self._motion_advisory_scope()))
            with self.db:
                self.db.execute('INSERT INTO activity_evidence (zone_id,entity_id,occurred,origin,direct_scope) VALUES (?,?,?,?,?)',
                                (self.zid,self.eid,42,'unknown','a'*64))
            before=self.raw()
            with self.assertRaises(SelectionConflict):
                self._motion_advisory_decision(self._motion_advisory_scope(),'accepted',0)
            self.assertEqual(before,self.raw())

    async def test_dormant_direct_advisory_observed_retirement_rolls_back_exact_cas(self):
        await self.choice()
        scope=self._motion_advisory_scope()
        before=self.raw();owner=object();calls=[]
        def current(store,actual,actor):
            self.assertIs(store,self.store);self.assertIs(actual,scope);self.assertEqual(actor,'a'*32)
            has=self.db.execute("SELECT 1 FROM sqlite_master WHERE name='follow_on_feedback'").fetchone()
            calls.append(bool(has))
            return owner if not has else None
        with self.assertRaises(SelectionConflict):
            self._motion_advisory_decision(scope,'accepted',0,owner=owner,current=current)
        self.assertIn(True,calls)
        self.assertEqual(before,self.raw())
        self.assertEqual({'decision':'unset','revision':0},self._motion_advisory_decision(scope))
        from dataclasses import replace
        foreign=replace(scope)
        def changed(store,actual,actor):
            # A local offered scope changed while its callback still returns
            # the token. Ordinary frozen instances never allow this mutation.
            object.__setattr__(actual,'episodes',3)
            return owner
        with self.assertRaises(SelectionConflict):
            self._motion_advisory_decision(foreign,'accepted',0,owner=owner,current=changed)
        self.assertEqual(before,self.raw())
        self.assertEqual({'decision':'accepted','revision':1},self._motion_advisory_decision(scope,'accepted',0))

    async def test_dormant_direct_advisory_reuses_legacy_cas_and_capacity_without_overwrite(self):
        from contextlib import nullcontext
        from pilotsuite.core import follow_on_feedback as feedback
        await self.choice()
        scope=self._motion_advisory_scope()
        legacy='f'*64
        # Existing wrapper still owns its transaction, same table and CAS.
        # Both path and close are replaced by the one synthetic RAM fixture.
        with patch.object(feedback,'closing',nullcontext),patch.object(sqlite3,'connect',return_value=self.db):
            self.assertEqual({'decision':'accepted','revision':1},feedback.save_feedback(self.store.path,legacy,'accepted',0))
            self.assertIsNone(feedback.save_feedback(self.store.path,legacy,'rejected',0))
            self.assertEqual({'decision':'accepted','revision':1},feedback.read_feedback(self.store.path,legacy))
            self.assertEqual({'decision':'unset','revision':2},feedback.save_feedback(self.store.path,legacy,'unset',1))
        prior=self.raw()
        with patch.object(feedback,'LIMIT',1), self.assertRaises(OSError):
            self._motion_advisory_decision(scope,'accepted',0)
        self.assertEqual(prior,self.raw())
        self.assertEqual({'decision':'unset','revision':0},self._motion_advisory_decision(scope))
        self.assertEqual({'decision':'later','revision':1},self._motion_advisory_decision(scope,'later',0))
        self.assertEqual(('unset',2),self.db.execute('SELECT decision,revision FROM follow_on_feedback WHERE candidate=?',(legacy,)).fetchone())
        self.assertEqual(2,self.db.execute('SELECT COUNT(*) FROM follow_on_feedback').fetchone()[0])

    async def test_independent_direct_advisory_stored_revision_zero_is_not_initial_absence(self):
        await self.choice()
        scope=self._motion_advisory_scope()
        self.assertEqual({'decision':'accepted','revision':1},self._motion_advisory_decision(scope,'accepted',0))
        key=self.db.execute('SELECT candidate FROM follow_on_feedback').fetchone()[0]
        controls=[]
        # Deliberately malformed restored fixture rows, not generated by any
        # valid CAS. Revision zero is only the implicit absent initial state.
        for value in ('accepted','unset'):
            with self.db:
                self.db.execute('UPDATE follow_on_feedback SET decision=?,revision=0 WHERE candidate=?',(value,key))
            before=self.raw()
            try:
                inspected=self._motion_advisory_decision(scope)
            except SelectionConflict:
                inspected='denied'
            try:
                written=self._motion_advisory_decision(scope,'rejected',0)
            except SelectionConflict:
                written='denied'
            controls.append(dict(value=value,inspected=inspected,written=written,unchanged=self.raw()==before))
        print('DIRECT_ADVISORY_ZERO_STORED '+json.dumps(controls))
        self.assertTrue(all(row['inspected']=='denied' and row['written']=='denied' and row['unchanged'] for row in controls))


class DirectRelevanceRouteTests(unittest.IsolatedAsyncioTestCase):
    # Reuse the exact existing in-memory schema/profile/journal fixture, not
    # a second selection implementation or its inherited test cases.
    setUp = DirectRelevanceChoiceTests.setUp
    state = DirectRelevanceChoiceTests.state
    raw = DirectRelevanceChoiceTests.raw
    digest = DirectRelevanceChoiceTests.digest
    plain = DirectRelevanceChoiceTests.plain
    preview = DirectRelevanceChoiceTests.preview
    fixed_rows = DirectRelevanceChoiceTests.fixed_rows

    def request_body(self, operation='inspect', **updates):
        value = {'operation': operation, 'label_id': self.label, 'nonce': 'a'*32,
                 'anchor':{'entity':self.anchor,'digest':self.digest(self.anchor)}}
        if operation == 'inspect':
            value['candidates'] = [
                {'entity': self.eid, 'digest': self.digest()},
                {'entity': self.other_relevant, 'digest': self.digest(self.other_relevant)},
                {'entity': 'binary_sensor.foreign', 'digest': 'f'*64}]
        else:
            value.update(zone_id=self.zid, revision=self.state()['revision'],
                         candidate={'entity': self.eid,'digest':self.digest()},
                         decision='relevant', confirm=False)
        return {**value, **updates}

    def route(self, body, raw=None):
        import types
        from multidict import CIMultiDict
        from pilotsuite.app import SERVICE_KEY, _ingress_owner_direct_read
        from pilotsuite.learning_entry_api import MOTION_RELEVANCE_PATH, register_motion_relevance
        from pilotsuite.hermes_catalog_api import PEER

        actor = 'a'*32
        settings = types.SimpleNamespace(canonical_build=True, supervisor_token='fixture',
                                         ingress_allowed_peers=(PEER,), ha_ws_url='ws://supervisor/core/websocket')
        service = types.SimpleNamespace(settings=settings, selections=self.store, zones=self.zones)
        class App(dict):
            pass
        routes = {}
        app = App({SERVICE_KEY: service})
        app.router = types.SimpleNamespace(add_post=lambda path, handler: routes.setdefault(path, handler))
        register_motion_relevance(app, service_key=SERVICE_KEY, read_owner=_ingress_owner_direct_read)
        self.assertEqual(['/api/v1/motion-relevance-choice'], list(routes))
        original = [('X-Remote-User-Id', actor), ('X-Remote-User-Groups', 'system-admin'),
                    ('X-PilotSuite-Expected-Actor', actor), ('Sec-Fetch-Site', 'same-origin'),
                    ('Content-Type', 'application/json')]
        data = json.dumps(body).encode() if raw is None else raw
        class Body:
            async def iter_chunked(self, size):
                for i in range(0,len(data),size):
                    yield data[i:i+size]
        transport = types.SimpleNamespace(is_closing=lambda:False,
                                          get_extra_info=lambda key:(PEER,12345) if key=='peername' else None)
        req = types.SimpleNamespace(app=app, method='POST', path=MOTION_RELEVANCE_PATH, raw_path=MOTION_RELEVANCE_PATH,
                                    query={}, headers=CIMultiDict(original), remote=PEER, transport=transport,
                                    content_type='application/json', charset=None, content_length=len(data), content=Body())
        return routes[MOTION_RELEVANCE_PATH],req,service

    async def invoke(self, route, req, *, local=None, admin=None, on_connect=None):
        from contextlib import nullcontext
        from unittest.mock import AsyncMock
        from pilotsuite import hermes_catalog_api as authority
        trace=[]
        before=self.raw()
        if local=='read':
            self.db.execute('PRAGMA query_only=ON')
        self.db.set_trace_callback(trace.append)
        def connect(*args,**kwargs):
            if local is None:raise AssertionError('unadmitted local database open')
            if on_connect:on_connect()
            return self.db
        verifier=AsyncMock(return_value=True) if admin is None else AsyncMock(side_effect=admin)
        try:
            with patch('pilotsuite.core.selections.closing',nullcontext),patch('pilotsuite.core.zones.closing',nullcontext), \
                    patch.object(sqlite3,'connect',side_effect=connect) as opened,patch.object(authority,'verify_admin',verifier):
                response=await route(req)
                if local=='read':
                    opened.assert_called_once_with(self.store.path.absolute().as_uri()+'?mode=ro',uri=True)
                elif local=='write':
                    opened.assert_called_once_with(self.store.path.absolute().as_uri()+'?mode=rw',timeout=10,uri=True)
                else:opened.assert_not_called()
        finally:
            self.db.set_trace_callback(None)
            self.db.execute('PRAGMA query_only=OFF')
        if local!='write':
            self.assertEqual(before,self.raw())
            self.assertFalse(any(s.lstrip().upper().startswith(('INSERT','UPDATE','DELETE','CREATE','ALTER','DROP')) for s in trace))
        self.assertEqual('no-store',response.headers['Cache-Control'])
        self.assertTrue(all(call.args==('fixture','a'*32) and not call.kwargs for call in verifier.await_args_list))
        return response.status,json.loads(response.body),trace,verifier.await_count

    async def test_exact_selected_inspect_one_read_transaction_and_only_matching_hypotheses(self):
        route,req,_=self.route(self.request_body())
        status,result,trace,count=await self.invoke(route,req,local='read')
        self.assertEqual(200,status);self.assertEqual(2,count)
        old=self.state()['decisions'].get(self.eid,'unreviewed')
        self.assertEqual(dict(zone_id=self.zid,revision=self.state()['revision'],label_id=self.label,choices={
            self.eid:dict(decision=old,status='bound' if self.preview()['retained'].get(self.eid)==old else 'ready'),
            self.other_relevant:dict(decision='relevant',status='bound')}),result)
        self.assertEqual(1,trace.count('BEGIN'))
        self.assertEqual(1,sum('selection_journal' in sql for sql in trace))
        self.assertNotIn('foreign',json.dumps(result));self.assertNotIn('uid_',json.dumps(result))
        self.assertNotIn('a'*32,json.dumps(result));self.assertNotIn('digest',json.dumps(result))

    async def test_explicit_choice_one_atomic_write_then_existing_motion_eligibility_immediate(self):
        before=self.state();fixed=self.fixed_rows()
        route,req,_=self.route(self.request_body('choose'))
        status,result,trace,count=await self.invoke(route,req,local='write')
        self.assertEqual((200,dict(zone_id=self.zid,revision=before['revision']+1,decision='relevant',
                                  status='saved',label_id=self.label,entity=self.eid)),(status,result))
        self.assertEqual(2,count);self.assertEqual(1,trace.count('BEGIN IMMEDIATE'))
        self.assertEqual(1,sum(sql.startswith('INSERT INTO selection_journal') for sql in trace))
        self.assertFalse(any(sql.startswith('DELETE FROM selection_journal') for sql in trace))
        self.assertEqual({**before['decisions'],self.eid:'relevant'},self.state()['decisions'])
        self.assertEqual(fixed,self.fixed_rows());self.assertEqual('relevant',self.preview()['retained'][self.eid])
        route,req,_=self.route(self.request_body())
        status,result,_,_=await self.invoke(route,req,local='read')
        self.assertEqual(200,status);self.assertEqual(dict(decision='relevant',status='bound'),result['choices'][self.eid])
        from pilotsuite.zone_adoption import preview_motion_provenance_by_labels
        from contextlib import nullcontext
        from hashlib import sha256
        nonce='a'*32;digest_b=sha256(b"PilotSuite motion candidate identity v1\0"+json.dumps(
            [nonce,'binary_sensor','zwave_js','uid_b'],separators=(',',':')).encode()).hexdigest()
        owner=object();scope=((self.label,((self.eid,self.digest()),)),('label_b',(('binary_sensor.b',digest_b),)))
        with patch('pilotsuite.core.selections.closing',nullcontext),patch.object(sqlite3,'connect',return_value=self.db):
            proof=await preview_motion_provenance_by_labels(self.store,scope,owner=owner,current=lambda store,actual:owner,nonce=nonce)
        self.assertEqual({self.eid:'relevant'},proof['matches'][self.zid]['retained'])
        route,req,_=self.route(self.request_body('choose',revision=before['revision'],decision='ignored'))
        raw=self.raw();status,_,_,_=await self.invoke(route,req,local='write')
        self.assertEqual(409,status);self.assertEqual(raw,self.raw())

    async def test_old_plain_choice_only_explicit_same_choice_confirmation(self):
        self.plain('relevant');before=self.raw()
        route,req,_=self.route(self.request_body())
        status,result,_,_=await self.invoke(route,req,local='read')
        self.assertEqual(200,status);self.assertEqual(dict(decision='relevant',status='confirmation_required'),result['choices'][self.eid])
        route,req,_=self.route(self.request_body('choose'))
        status,result,_,_=await self.invoke(route,req,local='write')
        self.assertEqual((200,'confirmation_required'),(status,result['status']));self.assertEqual(before,self.raw())
        route,req,_=self.route(self.request_body('choose',confirm=True))
        status,result,_,_=await self.invoke(route,req,local='write')
        self.assertEqual((200,'confirmed'),(status,result['status']))
        self.assertEqual('relevant',self.preview()['retained'][self.eid])

    async def test_closed_body_bound_and_foreign_paths_before_database(self):
        candidate={'entity':self.eid,'digest':self.digest()}
        cases=[self.request_body(extra=True),self.request_body(nonce='bad'),self.request_body(candidates=[candidate,candidate]),
               self.request_body(candidates=[candidate]*49),self.request_body(candidates=[]),
               self.request_body('choose',decision='unreviewed'),self.request_body('choose',confirm=1),
               self.request_body('choose',revision=True),self.request_body('choose',confirm=True,decision='ignored'),
               self.request_body('choose',zone_id='broken\ud800'),self.request_body('choose',zone_id='broken\x00'),
               self.request_body('choose',candidate={**candidate,'uid':'raw'})]
        for body in cases:
            route,req,_=self.route(body)
            status,_,_,count=await self.invoke(route,req)
            self.assertEqual((400,0),(status,count))
        route,req,_=self.route({},raw=b'{"operation":"inspect","operation":"choose"}')
        status,_,_,count=await self.invoke(route,req);self.assertEqual((400,0),(status,count))
        route,req,_=self.route({},raw=b' ' * 32769)
        status,_,_,count=await self.invoke(route,req);self.assertEqual((400,0),(status,count))
        for mutate in (
                lambda r:r.query.update(x='1'),lambda r:setattr(r,'raw_path','//api/v1/motion-relevance-choice'),
                lambda r:r.headers.add('X-PilotSuite-Expected-Actor','a'*32),
                lambda r:r.headers.update({'X-PilotSuite-Session-Handoff':'old'}),
                lambda r:r.headers.update({'Sec-Fetch-Site':'cross-site'}),
                lambda r:setattr(r,'remote','127.0.0.1')):
            route,req,_=self.route(self.request_body('choose'));mutate(req)
            status,_,_,count=await self.invoke(route,req);self.assertEqual((403,0),(status,count))

    async def test_missing_digest_corrupt_sibling_and_missing_profile_read_neutral_no_write(self):
        route,req,_=self.route(self.request_body(candidates=[{'entity':self.eid,'digest':'0'*64}]))
        status,result,_,_=await self.invoke(route,req,local='read')
        self.assertEqual((409,{'error':'local_binding_unavailable'}),(status,result))
        with self.db:self.db.execute('INSERT INTO selections VALUES(?,?,?)',(self.zid,'binary_sensor.unexplained','relevant'))
        route,req,_=self.route(self.request_body())
        status,_,_,_=await self.invoke(route,req,local='read');self.assertEqual(409,status)
        with self.db:self.db.execute('DELETE FROM selections WHERE zone_id=? AND entity_id=?',(self.zid,'binary_sensor.unexplained'))
        old=self.db.execute('SELECT config FROM zone_context WHERE zone_id=?',(self.b,)).fetchone()[0]
        changed=json.loads(old);changed['zone_structure']['label_id']=self.label
        with self.db:self.db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',(json.dumps(changed),self.b))
        route,req,_=self.route(self.request_body())
        status,_,_,_=await self.invoke(route,req,local='read');self.assertEqual(409,status)

    async def test_body_before_admin_and_pre_dispatch_loss_never_opens_db(self):
        route,req,_=self.route(self.request_body('choose'))
        original=req.content;order=[]
        class Body:
            async def iter_chunked(self,size):
                async for part in original.iter_chunked(size):yield part
                order.append('complete_body')
        req.content=Body()
        async def admin(*args):
            order.append('admin')
            self.assertEqual(['complete_body','admin'],order)
            return False
        status,_,_,count=await self.invoke(route,req,admin=admin)
        self.assertEqual((403,1),(status,count))
        route,req,_=self.route(self.request_body('choose'))
        async def changed(*args):
            req.headers['X-PilotSuite-Expected-Actor']='b'*32
            return True
        status,_,_,count=await self.invoke(route,req,admin=changed);self.assertEqual((403,1),(status,count))

    async def test_post_dispatch_admin_loss_reports_uncertain_no_retry(self):
        route,req,_=self.route(self.request_body('choose'))
        status,result,trace,count=await self.invoke(route,req,local='write',admin=[True,False])
        self.assertEqual((503,{'error':'outcome_uncertain'},2),(status,result,count))
        self.assertEqual(1,sum(sql.startswith('INSERT INTO selection_journal') for sql in trace))
        self.assertEqual('relevant',self.state()['decisions'][self.eid]);self.assertEqual(3,self.state()['revision'])

    async def test_late_final_admin_after_dispatch_cannot_deliver_success(self):
        route,req,_=self.route(self.request_body('choose'))
        loop=asyncio.get_running_loop();actual=loop.time;offset=[0]
        calls=[]
        async def admin(*args):
            calls.append(args)
            if len(calls)==2:offset[0]=12
            return True
        with patch.object(loop,'time',side_effect=lambda:actual()+offset[0]):
            status,result,_,count=await self.invoke(route,req,local='write',admin=admin)
        self.assertEqual((503,{'error':'outcome_uncertain'},2),(status,result,count))
        self.assertEqual(3,self.state()['revision'])

    async def test_read_authority_loss_after_local_snapshot_does_not_deliver(self):
        route,req,_=self.route(self.request_body())
        status,result,_,count=await self.invoke(route,req,local='read',admin=[True,False])
        self.assertEqual((403,{'error':'authority_unavailable'},2),(status,result,count))

    async def test_actual_route_task_cancel_before_commit_rollback_no_secondary_write(self):
        from contextlib import nullcontext
        from threading import Event
        from unittest.mock import AsyncMock
        from pilotsuite import hermes_catalog_api as authority
        reached,release=Event(),Event();before=self.raw()
        self.addCleanup(release.set)
        actual=self.zones._record_revision
        def hold(*args):
            actual(*args);reached.set()
            if not release.wait(5):raise AssertionError('cancel fixture stalled')
        route,req,_=self.route(self.request_body('choose'))
        verifier=AsyncMock(return_value=True)
        with patch.object(self.zones,'_record_revision',side_effect=hold),patch('pilotsuite.core.zones.closing',nullcontext), \
                patch.object(sqlite3,'connect',return_value=self.db) as opened,patch.object(authority,'verify_admin',verifier):
            task=asyncio.create_task(route(req))
            self.assertTrue(await asyncio.to_thread(reached.wait,5))
            task.cancel();await asyncio.sleep(0);release.set()
            with self.assertRaises(asyncio.CancelledError):await task
            opened.assert_called_once_with(self.store.path.absolute().as_uri()+'?mode=rw',timeout=10,uri=True)
        self.assertEqual(before,self.raw());self.assertEqual(1,verifier.await_count)

    async def test_exact_48_hypotheses_one_read_no_silent_truncation_or_overflow(self):
        candidates=[{'entity':self.eid,'digest':self.digest()}]+[
            {'entity':'binary_sensor.foreign_'+str(i),'digest':format(i,'064x')} for i in range(47)]
        route,req,_=self.route(self.request_body(candidates=candidates))
        status,result,trace,count=await self.invoke(route,req,local='read')
        self.assertEqual((200,2),(status,count));self.assertEqual({self.eid},set(result['choices']))
        self.assertEqual(1,trace.count('BEGIN'))
        self.assertEqual(1,sum('selection_journal' in sql for sql in trace))
        candidates.append({'entity':'binary_sensor.foreign_47','digest':format(47,'064x')})
        route,req,_=self.route(self.request_body(candidates=candidates))
        status,_,_,count=await self.invoke(route,req)
        self.assertEqual((400,0),(status,count))

    async def test_lane3_pre_worker_database_path_change(self):
     from contextlib import nullcontext
     from unittest.mock import AsyncMock
     from pilotsuite import hermes_catalog_api as authority
     real_thread=asyncio.to_thread
     results={}
     for scenario in ('path','store'):
      route,req,service=self.route(self.request_body('choose'))
      original=self.store.path
      alt=Path('/fixture/forbidden-other-local-store/selections.sqlite3')
      other=SelectionStore(alt.parent)
      before=self.raw()
      attempts=[]; writes=[]
      def connect(location,*args,**kwargs):
       attempts.append((str(location),args,kwargs))
       return self.db
      async def shift(fn,*args,**kwargs):
       if getattr(fn,'__self__',None) is self.zones and getattr(fn,'__name__',None)=='_save':
        if scenario=='path':self.store.path=alt
        else:self.zones.selections=other
        try:return await real_thread(fn,*args,**kwargs)
        finally:
         self.store.path=original;self.zones.selections=self.store
       return await real_thread(fn,*args,**kwargs)
      verify=AsyncMock(return_value=True)
      self.db.set_trace_callback(writes.append)
      try:
       with patch('pilotsuite.core.zones.closing',nullcontext),patch.object(sqlite3,'connect',side_effect=connect),patch.object(asyncio,'to_thread',side_effect=shift),patch.object(authority,'verify_admin',verify):
        response=await route(req)
      finally:self.db.set_trace_callback(None)
      assert self.raw()==before
      assert not any(sql.startswith(('INSERT','UPDATE','DELETE','CREATE')) for sql in writes)
      results[scenario]={'status':response.status,'attempts':attempts,'sql':writes,'admin':verify.await_count}
     print('LANE3 PRE-WORKER PATH',json.dumps(results,sort_keys=True))
     self.assertEqual({'path':[],'store':[]},{k:v['attempts'] for k,v in results.items()},'withdrawn exact path must not open even an existing DB')

    async def test_exact_captured_path_open_has_post_open_gate_before_transaction(self):
        from contextlib import nullcontext
        from unittest.mock import AsyncMock
        from pilotsuite import hermes_catalog_api as authority
        original=self.store.path;before=self.raw();trace=[]
        route,req,_=self.route(self.request_body('choose'))
        verifier=AsyncMock(return_value=True)
        def shift_after_open(*args,**kwargs):
            self.store.path=Path('/fixture/forbidden-other-local-store/selections.sqlite3')
            return self.db
        self.db.set_trace_callback(trace.append)
        try:
            with patch('pilotsuite.core.zones.closing',nullcontext),patch.object(sqlite3,'connect',side_effect=shift_after_open) as opened, \
                    patch.object(authority,'verify_admin',verifier):
                response=await route(req)
                opened.assert_called_once_with(original.absolute().as_uri()+'?mode=rw',timeout=10,uri=True)
        finally:
            self.store.path=original;self.db.set_trace_callback(None)
        self.assertEqual((503,{'error':'outcome_uncertain'}),(response.status,json.loads(response.body)))
        self.assertEqual(before,self.raw())
        self.assertFalse(any(sql.startswith(('BEGIN','INSERT','UPDATE','DELETE','CREATE')) for sql in trace))


    async def test_v3_mandatory_closed_anchor_before_admin_and_old_shape_never_opens(self):
        for operation in ('inspect','choose'):
            missing=self.request_body(operation);missing.pop('anchor')
            bodies=[missing,self.request_body(operation,anchor=None),
                    self.request_body(operation,anchor={'entity':self.anchor,'digest':self.digest(self.anchor),'uid':'raw'}),
                    self.request_body(operation,anchor={'entity':self.eid,'digest':self.digest()}),
                    self.request_body(operation,anchor={'entity':'binary_sensor.foreign','digest':self.digest()}),
                    self.request_body(operation,anchor={'entity':'sensor.anchor','digest':self.digest(self.anchor)})]
            for body in bodies:
                route,req,_=self.route(body)
                status,_,_,count=await self.invoke(route,req)
                self.assertEqual((400,0),(status,count),body)

    async def test_v3_wrong_anchor_same_member_local_conflict_and_no_prior_anchor_neutral(self):
        for operation,mode in [('inspect','read'),('choose','write')]:
            for anchor in ({'entity':self.anchor,'digest':'0'*64},
                           {'entity':'binary_sensor.renamed_anchor','digest':self.digest(self.anchor)}):
                before=self.raw();route,req,_=self.route(self.request_body(operation,anchor=anchor))
                status,result,trace,count=await self.invoke(route,req,local=mode)
                self.assertEqual((409,{'error':'local_binding_unavailable'},2),(status,result,count))
                self.assertEqual(before,self.raw())
                self.assertFalse(any(sql.startswith('INSERT INTO selection_journal') for sql in trace))
        # The existing second fixture is a valid old label-bound profile with
        # a relevant member but no Habitus Zone root saved. It must not be
        # silently enrolled or re-bound by a new current root hypothesis.
        from pilotsuite.zone_adoption import _motion_candidate_digest
        b_digest=_motion_candidate_digest(('binary_sensor.b','zwave_js','uid_b'),'a'*32)
        route,req,_=self.route(self.request_body(label_id='label_b',
            anchor={'entity':'binary_sensor.b_root','digest':'0'*64},
            candidates=[{'entity':'binary_sensor.b','digest':b_digest}]))
        status,result,_,_=await self.invoke(route,req,local='read')
        self.assertEqual((409,{'error':'local_binding_unavailable'}),(status,result))

    async def test_v3_duplicate_saved_anchor_identity_denies_existing_choice_without_write(self):
        from contextlib import nullcontext
        alias='binary_sensor.anchor_alias'
        profile={**self.profile,'members':{**self.profile['members'],alias:{'identity':{
            **self.profile['members'][self.anchor]['identity'],'entity_id':alias},'roles':[]}}}
        with patch('pilotsuite.core.zones.closing',nullcontext),patch.object(sqlite3,'connect',return_value=self.db):
            self.zones._save(self.definition,self.zid,self.state()['revision'],profile,{self.other_relevant})
        before=self.raw()
        for operation,mode in [('inspect','read'),('choose','write')]:
            route,req,_=self.route(self.request_body(operation))
            status,result,_,_=await self.invoke(route,req,local=mode)
            self.assertEqual((409,{'error':'local_binding_unavailable'}),(status,result))
            self.assertEqual(before,self.raw())

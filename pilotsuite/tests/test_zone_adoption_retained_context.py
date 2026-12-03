"""Synthetic offline adoption: retained context constrains, but is not a zone."""
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from pilotsuite import zone_adoption
from pilotsuite.core.selections import SelectionStore
from pilotsuite.core.zones import ZoneStore


def speaker(entity_id, uid, **extras):
    return dict(entity_id=entity_id, unique_id=uid, platform='synthetic', **extras)


def setup(label, row):
    return dict(schema='pilotsuite-zone-structure-v1', label_id=label, members={},
                ha_links={'sound_player': {'entity_id': row['entity_id'], 'identity': row}})


class RetainedZoneContextTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        store = SelectionStore(self.directory)
        await store.initialize()
        self.path = store.path
        zones = ZoneStore(store)
        old = speaker('media_player.synthetic_old', 'original')
        control = speaker('media_player.synthetic_control', 'independent')
        async def save(name, config):
            definition = dict(name=name, area_ids=['synthetic_area'], extra_entity_ids=[],
                              enabled=True, profile='observe')
            draft = await zones.save(definition)
            return (await zones.save(definition, draft['zone_id'], draft['revision'], setup=config))['zone_id']
        self.subject = await save('Synthetic subject', setup('synthetic_label', old))
        self.control = await save('Synthetic control', setup('control_label', control))
        with closing(sqlite3.connect(self.path)) as db, db:
            # Independently vary label and control claims. The control-claim row
            # has no revision row, so absence of metadata cannot release its claim.
            db.execute('INSERT INTO zones VALUES (?, ?)', ('retained-label', 11))
            db.executemany('INSERT INTO zone_context VALUES (?, ?)', [
                ('retained-label', json.dumps({'zone_structure': setup(
                    'synthetic_label', speaker('media_player.synthetic_other', 'other'))})),
                ('retained-control', json.dumps({'zone_structure': setup('retired_label', old)})),
                ('retained-unrelated', json.dumps({'roles': {}})),
            ])
        self.registry = dict(ha_instance='synthetic-ha', revision='registry-review', complete=True,
                             areas=[dict(area_id='synthetic_area', name='Synthetic area')], devices=[],
                             labels=[dict(label_id=i, name=i) for i in ('synthetic_label', 'control_label')],
                             entities=[speaker('media_player.synthetic_renamed', 'original'), control,
                                       speaker(old['entity_id'], 'replacement', area_id='synthetic_area')])
        self.manifest = dict(schema='pilotsuite-adoption-manifest-v1', read_scope='full',
                             source_instance='synthetic-store', ha_instance='synthetic-ha',
                             registry_revision='registry-review', source_sha256=sha256(self.path.read_bytes()).hexdigest(),
                             registry_sha256=sha256(json.dumps(self.registry, sort_keys=True,
                                                               separators=(',', ':')).encode()).hexdigest(),
                             counts=dict(habitus_zones=2, native_areas=1, devices=0, labels=2, entities=3,
                                         automations=0, helpers=0, scripts=0, scenes=0))

    def read(self, **options):
        return zone_adoption.read_adoption(self.path, source_instance='synthetic-store',
                                           ha_instance='synthetic-ha', registry=self.registry, **options)

    def test_retained_claims_open_only_affected_bindings(self):
        result = self.read()
        zones = {row['key'][1]: row for row in result['zones']}
        self.assertEqual(set(zones), {self.subject, self.control})
        independent = zones[self.control]
        self.assertEqual(independent['label']['status'], 'bound')
        self.assertEqual(independent['ha_links']['sound_player']['resolved']['entity_id'],
                         'media_player.synthetic_control')
        subject = zones[self.subject]
        for binding, peer, revision, slot in (
            (subject['label'], 'retained-label', 11, 'label_id'),
            (subject['ha_links']['sound_player'], 'retained-control', None, 'ha_links/sound_player'),
        ):
            with self.subTest(slot=slot):
                self.assertEqual(binding['reason'], 'conflicting_explicit_bindings')
                self.assertIsNone(binding['resolved'])
                self.assertCountEqual(binding['conflicts'], [binding['source'], {
                    'kind': 'pilotsuite_zone_store', 'instance': 'synthetic-store', 'zone_id': peer,
                    'revision': revision, 'locator': '/zone_context/zone_structure/' + slot,
                }])
        candidates = subject['ha_links']['sound_player']['candidates']
        self.assertEqual([row['entity_id'] for row in candidates], ['media_player.synthetic_old'])
        self.assertNotIn('roles', candidates[0])

    def test_pinned_preview_classifies_both_as_conflicts_without_execution(self):
        result = self.read(manifest=self.manifest)
        self.assertEqual(result['authority'], 'mapping_only')
        self.assertEqual(result['zones'], self.read()['zones'])
        preview = result['preview']
        self.assertEqual(preview['coverage']['status'], 'complete')
        self.assertEqual(preview['execution'], {'allowed': False, 'actions': []})
        self.assertEqual(preview['references']['unique']['count'], 0)
        self.assertCountEqual([row['source']['locator'] for row in preview['references']['conflict']['items']],
                              ['/zone_context/zone_structure/label_id',
                               '/zone_context/zone_structure/ha_links/sound_player'])
        self.assertEqual(preview['references']['conflict']['count'], 2)

    def test_both_reads_are_deterministic_without_sql_mutation_or_sidecars(self):
        connect = sqlite3.connect
        denied = []
        opened = []

        def authorize(op, first, second, _database, _trigger):
            if op in (sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ) or (
                    op == sqlite3.SQLITE_TRANSACTION and first == 'BEGIN'):
                return sqlite3.SQLITE_OK
            denied.append((op, first, second))
            return sqlite3.SQLITE_DENY

        def observe(*args, **kwargs):
            db = connect(*args, **kwargs)
            db.set_authorizer(authorize)
            opened.append((args, kwargs))
            return db

        with closing(connect(':memory:')) as calibration:
            calibration.execute('CREATE TABLE control (value TEXT)')
            calibration.set_authorizer(authorize)
            with self.assertRaises(sqlite3.DatabaseError):
                calibration.execute("INSERT INTO control VALUES ('attempt')")
        self.assertIn(sqlite3.SQLITE_INSERT, [op for op, *_ in denied])
        denied.clear()
        before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
        with patch.object(zone_adoption.sqlite3, 'connect', side_effect=observe):
            self.assertEqual(self.read(), self.read())
            self.assertEqual(self.read(manifest=self.manifest), self.read(manifest=self.manifest))
        self.assertEqual(opened, [((self.path.resolve().as_uri() + '?mode=ro&immutable=1',), {'uri': True})] * 4)
        self.assertEqual(denied, [])
        self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)

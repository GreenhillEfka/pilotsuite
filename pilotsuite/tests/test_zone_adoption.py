from contextlib import closing
import json
import os
from pathlib import Path
import subprocess
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

from pilotsuite.core.selections import SelectionStore
from pilotsuite.core.zones import ZoneStore


PACKAGE_ROOT = Path(__file__).resolve().parents[1]


def speaker(eid='media_player.old', uid='original', **fields):
    return dict(entity_id=eid, unique_id=uid, platform='demo', **fields)


class ZoneAdoptionTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.store = SelectionStore(self.directory)
        await self.store.initialize()
        self.zones = ZoneStore(self.store)
        self.zone = await self.zones.save(dict(name='Nord', area_ids=['north'], extra_entity_ids=[],
                                               enabled=True, profile='observe'))
        self.zone_id = self.zone['zone_id']
        self.old = speaker()
        self.setup = {'schema': 'pilotsuite-zone-structure-v1', 'label_id': 'demo_label', 'members': {},
                      'ha_links': {'sound_player': {'entity_id': self.old['entity_id'], 'identity': self.old}}}
        self.zone = await self.zones.save(self.definition(), self.zone_id, self.zone['revision'], setup=self.setup)

    def definition(self):
        return {k: v for k, v in self.zone.items() if k not in {'zone_id', 'revision'}}

    def registry(self, *entities, **options):
        return dict(ha_instance='ha-test', revision='registry-1', entities=list(entities),
                    complete=True, areas=[{'area_id': 'north', 'name': 'Native North'}],
                    labels=[{'label_id': 'demo_label', 'name': 'Zone label'}]) | options

    def cli(self, *args):
        return subprocess.run([sys.executable, '-m', 'pilotsuite.zone_adoption', *map(str, args)],
                              text=True, capture_output=True,
                              env={**os.environ, 'PYTHONPATH': str(PACKAGE_ROOT)}, check=False)

    def test_cli_projects_existing_zone_twice_without_bootstrapping_or_writing(self):
        registry_file = self.directory / 'registry.json'
        registry_file.write_text(json.dumps(self.registry(speaker(name='Lautsprecher'))))
        args = (self.store.path, '--source-instance', 'store-test', '--ha-instance', 'ha-test',
                '--registry', registry_file)
        before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
        first, second = self.cli(*args), self.cli(*args)
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual(first.stdout, second.stdout)
        zones = json.loads(first.stdout)['zones']
        self.assertEqual(len(zones), 1)
        zone, = zones
        self.assertEqual(zone['key'], ['store-test', self.zone_id])
        self.assertEqual(zone['definition'], self.definition())
        self.assertEqual(zone['source']['revision'], self.zone['revision'])
        sound = zone['ha_links']['sound_player']
        self.assertEqual(sound['saved'], self.setup['ha_links']['sound_player'])
        self.assertEqual(sound['status'], 'bound')
        self.assertEqual(sound['resolved']['entity_id'], self.old['entity_id'])
        self.assertEqual(sound['candidates'], [])
        self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)

    def view(self, registry=None):
        from pilotsuite.zone_adoption import read_adoption
        return read_adoption(self.store.path, source_instance='store-test', ha_instance='ha-test', registry=registry)

    def sound(self, registry=None):
        return self.view(registry)['zones'][0]['ha_links']['sound_player']

    def test_rename_keeps_explicit_identity_despite_area_and_id_distractors(self):
        found = self.sound(self.registry(speaker('media_player.renamed', name='New name'),
                                         speaker(uid='replacement', area_id='north')))
        self.assertEqual(found['status'], 'renamed')
        self.assertEqual(found['saved']['identity'], self.old)
        self.assertEqual(found['resolved']['entity_id'], 'media_player.renamed')
        self.assertEqual(found['candidates'], [])

    def test_same_id_replacement_is_only_a_candidate(self):
        found = self.sound(self.registry(speaker(uid='replacement', name='Same name')))
        self.assertEqual(found['reason'], 'identity_replaced')
        self.assertIsNone(found['resolved'])
        self.assertEqual([(c['entity_id'], c['reasons']) for c in found['candidates']],
                         [('media_player.old', ['former_entity_id'])])

    def test_missing_identity_in_complete_catalog_shows_area_candidate_only(self):
        found = self.sound(self.registry(speaker('media_player.nearby', 'alternate', area_id='north')))
        self.assertEqual(found['reason'], 'source_missing')
        self.assertIsNone(found['resolved'])
        self.assertEqual([(c['entity_id'], c['reasons']) for c in found['candidates']],
                         [('media_player.nearby', ['zone_area'])])

    def test_unavailable_partial_and_foreign_catalog_do_not_confirm_or_report_missing(self):
        for catalog, reason in [(None, 'registry_unavailable'),
                                (self.registry(complete=False), 'registry_incomplete'),
                                (self.registry(stale=True), 'registry_stale'),
                                (self.registry(revision=''), 'registry_revision_missing'),
                                (self.registry(speaker(), ha_instance='another'), 'registry_instance_mismatch')]:
            with self.subTest(reason=reason):
                found = self.sound(catalog)
                self.assertEqual(found['reason'], reason)
                self.assertIsNone(found['resolved'])
                self.assertEqual(found['candidates'], [])

    def test_disabled_unavailable_and_duplicate_entries_are_open(self):
        for rows, reason in [([speaker(disabled=True)], 'disabled'),
                             ([speaker(state='unavailable')], 'unavailable'),
                             ([speaker(), speaker('media_player.duplicate')], 'identity_ambiguous'),
                             ([speaker(), speaker(uid='different')], 'registry_id_ambiguous')]:
            with self.subTest(reason=reason):
                found = self.sound(self.registry(*rows))
                self.assertEqual(found['reason'], reason)
                self.assertIsNone(found['resolved'])

    async def test_duplicate_exclusive_link_and_label_leave_both_zones_open(self):
        second = await self.zones.save(self.definition())  # same name and area, distinct identity
        # Seed an inconsistent historical snapshot that the normal save path would refuse.
        with closing(sqlite3.connect(self.store.path)) as db, db:
            db.execute('INSERT INTO zone_context VALUES (?, ?)',
                       (second['zone_id'], json.dumps({'zone_structure': self.setup})))
        zones = self.view(self.registry(speaker(), speaker('media_player.nearby', 'alternate', area_id='north')))['zones']
        self.assertEqual({z['key'][1] for z in zones}, {self.zone_id, second['zone_id']})
        for zone in zones:
            for binding in (zone['label'], zone['ha_links']['sound_player']):
                self.assertEqual(binding['reason'], 'conflicting_explicit_bindings')
                self.assertIsNone(binding['resolved'])
                self.assertEqual({p['zone_id'] for p in binding['conflicts']}, {self.zone_id, second['zone_id']})
            self.assertEqual([c['entity_id'] for c in zone['ha_links']['sound_player']['candidates']],
                             ['media_player.nearby'])

    async def test_preserves_stored_roles_links_and_weak_references_separately(self):
        sensor = dict(entity_id='sensor.temp', platform='demo', unique_id='temp')
        automation = dict(entity_id='automation.demo', platform='automation', unique_id='rule')
        helper = dict(entity_id='input_boolean.manual', platform='input_boolean', unique_id='manual')
        script = dict(entity_id='script.stop', platform='script', unique_id='stop')
        self.setup['members'][sensor['entity_id']] = {'identity': sensor, 'roles': ['Messsensor']}
        self.setup['ha_links']['shutdown_script'] = {'entity_id': script['entity_id'], 'identity': script}
        cfg = {'zone_structure': self.setup, 'organization': {'schema': 'pilotsuite-organization-v1',
               'timing': 'observe', 'assignments': {'manual_override': [helper],
               'lighting_automations': [automation], 'presence_sources': []}},
               'roles': {'temperature': [sensor['entity_id']], 'humidity': [],
                         'reference_temperature': ['sensor.outside']}, 'learning': True}
        with closing(sqlite3.connect(self.store.path)) as db, db:
            db.execute('UPDATE zone_context SET config=? WHERE zone_id=?', (json.dumps(cfg), self.zone_id))
            db.execute('INSERT INTO selections VALUES (?, ?, ?)', (self.zone_id, sensor['entity_id'], 'relevant'))
        registry = self.registry(self.old, sensor | {'device_id': 'd1', 'area_id': 'north',
                                 'labels': ['direct'], 'device_labels': ['inherited'], 'state': '23'},
                                 automation, helper, script)
        result = self.view(registry)
        zone, = result['zones']
        member = zone['members'][sensor['entity_id']]
        self.assertEqual(member['saved']['roles'], ['Messsensor'])
        self.assertEqual(member['resolved']['device_id'], 'd1')
        self.assertEqual(member['resolved']['labels'], ['direct'])
        self.assertEqual(member['resolved']['device_labels'], ['inherited'])
        self.assertNotIn('state', member['resolved'])
        self.assertEqual(zone['areas'][0]['resolved']['name'], 'Native North')
        assignments = zone['organization']['assignments']
        self.assertEqual(assignments['presence_sources'], [])
        self.assertEqual(assignments['manual_override'][0]['status'], 'bound')
        self.assertEqual(assignments['lighting_automations'][0]['status'], 'bound')
        self.assertEqual(zone['ha_links']['shutdown_script']['status'], 'bound')
        self.assertEqual(zone['sensor_roles']['main']['humidity'], [])
        self.assertEqual(zone['sensor_roles']['main']['temperature'][0]['reason'], 'stable_identity_missing')
        self.assertEqual(zone['sensor_roles']['external']['reference_temperature'][0]['saved'], 'sensor.outside')
        self.assertEqual(zone['relevance'][sensor['entity_id']]['saved'], 'relevant')
        self.assertEqual(result['authority'], 'mapping_only')
        self.assertNotIn('learning', zone)

    def test_missing_database_is_not_created(self):
        path = self.directory / 'missing.sqlite3'
        result = self.cli(path, '--source-instance', 'store-test', '--ha-instance', 'ha-test')
        self.assertEqual(result.returncode, 2)
        self.assertFalse(path.exists())

    def test_snapshot_sidecars_are_rejected_instead_of_ignoring_pending_data(self):
        self.store.path.with_suffix('.sqlite3-wal').touch()
        with self.assertRaisesRegex(ValueError, 'closed, standalone'):
            self.view()

    def test_sql_observer_detects_a_write_control_but_no_projection_writes(self):
        connect = sqlite3.connect
        attempts = []

        def authorizer(op, *details):
            if op not in {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_TRANSACTION}:
                attempts.append(op)
                return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK

        def instrumented(*args, **kwargs):
            db = connect(*args, **kwargs)
            db.set_authorizer(authorizer)
            return db

        with closing(instrumented(':memory:')) as control:
            with self.assertRaises(sqlite3.DatabaseError):
                control.execute('CREATE TABLE candidate_probe(value TEXT)')
        self.assertTrue(attempts)
        attempts.clear()
        with patch('pilotsuite.zone_adoption.sqlite3.connect', side_effect=instrumented) as observed:
            result = self.sound(self.registry(speaker(uid='replacement')))
        observed.assert_called_once()
        self.assertTrue(result['candidates'])
        self.assertEqual(attempts, [])

    def test_broad_label_is_observation_and_not_membership(self):
        result, = self.view(self.registry(speaker(),
                            speaker('media_player.direct', 'direct', labels=['demo_label']),
                            speaker('media_player.device', 'device', device_labels=['demo_label'])))['zones']
        self.assertEqual(result['label_observations'], [
            {'entity_id': 'media_player.device', 'origins': ['device']},
            {'entity_id': 'media_player.direct', 'origins': ['entity']}])
        self.assertEqual(result['members'], {})
        self.assertEqual(result['ha_links']['sound_player']['candidates'], [])

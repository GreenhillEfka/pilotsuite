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


class SelectionPreviewTest(unittest.TestCase):
    zone = 'hz_demo'
    eid = 'media_player.old'
    other = 'media_player.second'

    def setUp(self):
        self.members = [speaker(in_registry=True, labels=['north']),
                        speaker(self.other, 'second', in_registry=True, device_labels=['north'])]
        self.decisions = {self.eid: 'relevant', self.other: 'ignored'}

    def structure(self, first=None, delta=None, label='north', prior=None):
        rows = [first or speaker(), speaker(self.other, 'second')]
        setup = dict(schema='pilotsuite-zone-structure-v1', label_id=label,
                     members={r['entity_id']: dict(identity=r, roles=[]) for r in rows})
        previous = prior['$definition']['after'] if prior else None
        definition = dict(name=previous['name'] + ' II' if previous else 'Nord', area_ids=['north'],
                          extra_entity_ids=sorted(setup['members']), enabled=True, profile='observe')
        return {'$definition': {'before': previous, 'after': definition},
                '$structure': {'before': prior.get('$structure', {}).get('after') if prior else None, 'after': setup},
                '$relevance': self.decisions if delta is None else delta}

    def preview(self, *changes, members=None, decisions=None, **scope):
        from pilotsuite.zone_adoption import preview_selection_bindings
        rows = [(self.zone, i, json.dumps(c)) for i, c in enumerate(changes, 1)]
        selection = dict(zone_id=self.zone, revision=len(rows), active=True,
                         decisions=self.decisions if decisions is None else decisions)
        args = dict(zone_id=self.zone, revision=len(rows), label_id='north', schema_version=9,
                    admitted_members=self.members if members is None else members)
        args.update(scope)
        inputs = [selection, args.pop('journal', rows), args]
        before = json.dumps(inputs)
        result = preview_selection_bindings(inputs[0], inputs[1], **args)
        self.assertEqual(json.dumps(inputs), before)
        self.assertEqual(result, dict(authority='mapping_only', retained=result['retained']))
        return result['retained']

    def test_proven_decisions_only_within_current_direct_or_inherited_members(self):
        event = self.structure()
        context = dict(roles={}, learning=False, reset=False, context_learning=False,
                       detector=dict(min_events=5, min_days=3))
        self.assertEqual(self.preview(event, {'$context': context}), self.decisions)
        self.assertEqual(self.preview(event, members=self.members[:1]), {self.eid: 'relevant'})
        self.assertEqual(self.preview(event, members=[]), {})
        self.assertEqual(self.preview(event, decisions={self.eid: 'unreviewed'}), {})
        self.assertEqual(self.preview(event, decisions={self.eid: 'ignored'}), {})

    def test_identity_or_label_lost_renamed_ambiguous_or_replaced(self):
        row = self.members[0]
        for change in (dict(unique_id='other'), dict(unique_id=None), dict(platform=' '),
                       dict(platform='other'), dict(entity_id='media_player.new'), dict(labels=[]),
                       dict(in_registry=False), dict(disabled=True), dict(hidden_by='user'),
                       dict(labels=['north', 'habitus_zone'])):
            with self.subTest(change=change):
                self.assertEqual(self.preview(self.structure(), members=[dict(row, **change)]), {})
        for extra in (row, dict(row, entity_id='media_player.alias')):
            self.assertEqual(self.preview(self.structure(), members=[row, extra]), {})
        self.assertEqual(self.preview(self.structure(first=speaker(uid=None)), members=[row]), {})
        self.assertEqual(self.preview(self.structure(label='south')), {})

    def test_historical_collision_or_output_does_not_prove_a_selection(self):
        conflict = self.structure()
        previous = conflict['$structure']['after']['members']
        previous['media_player.alias'] = dict(identity=speaker('media_player.alias'), roles=[])
        self.assertEqual(self.preview(conflict), {self.other: 'ignored'})
        output = self.structure()
        output['$structure']['after']['members'][self.eid]['roles'] = ['Habitus Zone']
        self.assertEqual(self.preview(output), {self.other: 'ignored'})

    def test_unchanged_choice_cannot_borrow_a_new_identity_or_survive_a_plain_patch(self):
        old = self.structure()
        current = self.structure(delta={}, prior=old)
        self.assertEqual(self.preview(old, current), self.decisions)
        replacement = self.structure(first=speaker(uid='changed'), delta={}, prior=old)
        new = dict(self.members[0], unique_id='changed')
        self.assertEqual(self.preview(old, replacement, members=[new]), {})
        self.assertEqual(self.preview(old, replacement, current, members=self.members[:1]), {})
        removed = self.structure(delta={}, prior=old)
        del removed['$structure']['after']['members'][self.eid]
        replacement = self.structure(first=speaker(uid='changed'), delta={}, prior=removed)
        self.assertEqual(self.preview(old, removed, replacement, members=[new]), {})
        self.assertEqual(self.preview(old, removed, replacement), {self.other: 'ignored'})
        off = {self.eid: dict(before='relevant', after='ignored')}
        on = {self.eid: dict(before='ignored', after='relevant')}
        self.assertEqual(self.preview(old, off, on, current), {self.other: 'ignored'})
        self.assertEqual(self.preview(on, current), {})
        self.assertEqual(self.preview(old, off, self.structure(delta={self.eid: 'relevant'}, prior=old),
                                      members=self.members[:1]), {self.eid: 'relevant'})

    def test_motion_choice_does_not_follow_a_removed_and_readded_member(self):
        eid = 'binary_sensor.entry_motion'
        original = dict(entity_id=eid, platform='demo', unique_id='motion-a')
        saved = {eid: 'relevant', self.other: 'ignored'}
        created = self.structure(first=original, delta=saved)
        removed = self.structure(first=original, delta={}, prior=created)
        del removed['$structure']['after']['members'][eid]

        def check(member, *events):
            admitted = [dict(member, in_registry=True, labels=['north']), self.members[1]]
            return self.preview(*events, members=admitted, decisions=saved)

        self.assertEqual(check(original, created), saved)
        for member in (original, dict(original, unique_id='motion-b')):
            with self.subTest(uid=member['unique_id']):
                readded = self.structure(first=member, delta={}, prior=removed)
                self.assertEqual(check(member, created, removed, readded), {self.other: 'ignored'})
        self.assertEqual(saved[eid], 'relevant')

    def test_only_complete_single_writer_envelopes_can_preserve_a_binding(self):
        first = self.structure()
        context = dict(roles={}, learning=False, reset=False, context_learning=False,
                       detector=dict(min_events=5, min_days=3))
        events = [{'$context': context}, {'$zone_audio': {'restored': False}},
                  {'$zone_lighting': {'mode': 'compare', 'restored': False}},
                  {'$organization': {'before': None, 'profile_hash': 'a' * 64}},
                  {'$definition': self.structure(prior=first)['$definition']}]
        self.assertEqual(self.preview(first, *events), self.decisions)
        for event in events:
            key, = event
            for bad in (None, [], {}, False, dict(event[key], extra=True)):
                with self.subTest(key=key, bad=bad):
                    self.assertEqual(self.preview(first, {key: bad}), {})
        for bad in ({**events[0], **events[1]}, {'$context': dict(context, learning=0)},
                    {'$context': dict(context, context_learning=True)},
                    {'$zone_audio': {'restored': 0}}, {'$zone_lighting': {'mode': 'compare'}},
                    {'$organization': {'before': None, 'profile_hash': 'broken'}},
                    {self.other: None}, {self.other: {'before': 'ignored', 'after': True}}):
            self.assertEqual(self.preview(first, bad), {})

    def test_atomic_evidence_requires_both_valid_sides_and_the_prior_revision(self):
        event = self.structure()
        for key in ('$definition', '$structure'):
            after = event[key]['after']
            for bad in (None, [], {}, {'after': after}, {'before': None},
                        dict(before=None, after=None), dict(before=[], after=after),
                        dict(before=None, after={}, extra=True), dict(before=None, after={'enabled': True})):
                with self.subTest(key=key, bad=bad):
                    self.assertEqual(self.preview({**event, key: bad}), {})
            following = self.structure(prior=event, delta={})
            following[key]['before'] = None
            self.assertEqual(self.preview(event, following), {})
            following[key]['before'] = dict(after, **({'enabled': False} if key == '$definition'
                                                      else {'label_id': 'south'}))
            self.assertEqual(self.preview(event, following), {})
        bootstrap = self.structure()
        bootstrap['$definition']['before'] = dict(name='north', area_ids=['north'], extra_entity_ids=[],
                                                  enabled=True, profile='cellar')
        self.assertEqual(self.preview(bootstrap), self.decisions)
        for delta in (None, [], {self.eid: 'relevant', self.other: True}, {'sensor.foreign': 'relevant'}):
            self.assertEqual(self.preview({**event, '$relevance': delta}), {})
        malformed = self.structure()
        malformed['$definition']['after']['enabled'] = 1
        self.assertEqual(self.preview(malformed), {})
        malformed = self.structure()
        malformed['$structure']['after']['members'][self.other] = None
        self.assertEqual(self.preview(malformed), {})

    def test_context_roles_must_already_match_the_writer(self):
        first = self.structure()

        def context(**roles):
            return {'$context': dict(roles=roles, learning=False, reset=False, context_learning=False,
                                     detector=dict(min_events=5, min_days=3))}

        a, b, c = 'sensor.a', 'sensor.b', 'sensor.c'
        self.assertEqual(self.preview(first, context(temperature=[a, b], reference_temperature=[c])), self.decisions)
        for invalid in (context(presence=['binary_sensor.m'] * 2), context(temperature=[b, a]),
                        context(temperature=[a, b], reference_temperature=[b, c])):
            with self.subTest(invalid=invalid):
                self.assertEqual(self.preview(first, invalid), {})

    def test_definition_noop_needs_a_structure_or_choice_change(self):
        first = self.structure()
        same = self.structure(prior=first, delta={})
        pair = same['$definition']
        pair['after'] = dict(pair['before'])
        self.assertEqual(self.preview(first, {'$definition': pair}), {})
        self.assertEqual(self.preview(first, same), {})
        changed = {**same, '$relevance': {self.eid: 'ignored'}}
        saved = {**self.decisions, self.eid: 'ignored'}
        self.assertEqual(self.preview(first, changed, decisions=saved), saved)

    def test_plain_changes_retire_binding_but_keep_known_choice_for_replay(self):
        first = self.structure()
        off = {self.eid: dict(before='relevant', after='ignored')}
        on = {self.eid: dict(before='ignored', after='relevant')}
        wrong = {self.eid: dict(before='unreviewed', after='ignored')}
        self.assertEqual(self.preview(first, wrong, decisions={**self.decisions, self.eid: 'ignored'}), {})
        self.assertEqual(self.preview(first, off, {self.eid: dict(before='unreviewed', after='relevant')}), {})
        unchanged = self.structure(prior=first, delta={})
        repeated = self.structure(prior=first, delta={self.eid: 'relevant'})
        self.assertEqual(self.preview(first, off, on, unchanged), {self.other: 'ignored'})
        self.assertEqual(self.preview(first, off, on, repeated), {})
        self.assertEqual(self.preview(first, off, repeated), self.decisions)

    def test_bootstrap_does_not_seed_unknown_choices_from_snapshot_or_defaults(self):
        first = self.structure(delta={self.other: 'ignored'})
        first['$definition']['before'] = dict(name='north', area_ids=['north'], extra_entity_ids=[],
                                              enabled=True, profile='cellar')
        self.assertEqual(self.preview(first), {self.other: 'ignored'})
        off = {self.eid: dict(before='relevant', after='ignored')}
        saved = {**self.decisions, self.eid: 'ignored'}
        self.assertEqual(self.preview(first, off, decisions=saved), {self.other: 'ignored'})
        fresh = self.structure(prior=first, delta={self.eid: 'relevant'})
        self.assertEqual(self.preview(first, off, fresh), self.decisions)

    def test_wrong_scope_truncated_gap_duplicate_or_malformed_journal(self):
        event = self.structure()
        for changed in (dict(schema_version=8), dict(zone_id='foreign'), dict(revision=True),
                        dict(revision=2), dict(label_id='south'), dict(journal=[])):
            self.assertEqual(self.preview(event, **changed), {})
        self.assertEqual(self.preview(event, {'$opaque_restore': {}}), {})
        initial = {'$definition': {'before': None, 'after': dict(event['$definition']['after'], enabled=False)}}
        event = self.structure(prior=initial)
        self.assertEqual(self.preview(initial, event), self.decisions)
        suffix = [(self.zone, 2, json.dumps(event))]
        self.assertEqual(self.preview(initial, event, journal=suffix), {})
        first = (self.zone, 1, json.dumps(self.structure()))
        next_row = (self.zone, 2, '{"$context":{}}')
        for rows in ([next_row], [first], [first, first], [first, ('foreign', 2, '{}')],
                     [first, (self.zone, 2, '{"$context":{},"$context":{}}')]):
            self.assertEqual(self.preview(event, {}, journal=rows), {})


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


class MotionProvenanceCandidateTest(unittest.TestCase):
    def make_zone(self, zid, label, eid, uid, choice='relevant'):
        identity = dict(entity_id=eid, platform='zwave_js', unique_id=uid)
        definition = dict(name=label, area_ids=[label], extra_entity_ids=[eid],
                          enabled=True, profile='observe')
        setup = dict(schema='pilotsuite-zone-structure-v1', label_id=label,
                     members={eid: dict(identity=identity, roles=[])})
        event = {'$definition': {'before': None, 'after': definition},
                 '$structure': {'before': None, 'after': setup},
                 '$relevance': {eid: choice}}
        scope = (zid, 1, label, ((eid, 'zwave_js', uid),))
        snap = dict(schema_version=9, zone_id=zid, revision=1,
                    selection=dict(zone_id=zid, revision=1, active=True, decisions={eid: choice}),
                    journal=[(zid, 1, json.dumps(event))])
        return scope, snap, event

    def setUp(self):
        self.a, self.sa, self.ea = self.make_zone(
            'hz_a', 'north', 'binary_sensor.a', 'opaque:node/145 [motion]')
        self.b, self.sb, self.eb = self.make_zone(
            'hz_b', 'south', 'binary_sensor.b', 'opaque:node/146 [motion]', 'ignored')
        self.scope = (self.a, self.b)
        self.snapshots = {'hz_a': self.sa, 'hz_b': self.sb}

    def project(self, snapshots=None, scope=None, **options):
        from pilotsuite.zone_adoption import preview_motion_provenance_candidates

        snapshots = self.snapshots if snapshots is None else snapshots
        scope = self.scope if scope is None else scope
        before = json.dumps([snapshots, scope], sort_keys=True)
        result = preview_motion_provenance_candidates(snapshots, scope, **options)
        self.assertEqual(json.dumps([snapshots, scope], sort_keys=True), before)
        self.assertEqual(set(result), {'authority', 'evidence', 'matches'})
        self.assertEqual(result['authority'], 'mapping_only')
        self.assertEqual(result['evidence'], 'conditional_local_identity_at_read')
        self.assertNotIn('unique_id', json.dumps(result))
        self.assertNotIn('journal', json.dumps(result))
        self.assertNotIn('opaque:node/', json.dumps(result))
        return result['matches']

    def extend(self, snap, scope, *events, choices=None):
        from copy import deepcopy

        updated = deepcopy(snap)
        revision = snap['revision'] + len(events)
        updated['journal'].extend((snap['zone_id'], rev, json.dumps(event))
                                  for rev, event in enumerate(events, snap['revision'] + 1))
        updated['revision'] = updated['selection']['revision'] = revision
        if choices is not None:
            updated['selection']['decisions'] = choices
        return updated, (scope[0], revision, scope[2], scope[3])

    def test_exact_conditional_local_choices_no_current_registry_or_grant(self):
        self.assertEqual(self.project(), {
            'hz_a': dict(revision=1, label_id='north', retained={'binary_sensor.a': 'relevant'}),
            'hz_b': dict(revision=1, label_id='south', retained={'binary_sensor.b': 'ignored'})})
        wrong = (*self.a[:3], (('binary_sensor.a', 'zwave_js', 'different'),))
        result = self.project(scope=(wrong, self.b))
        self.assertNotIn('hz_a', result)
        self.assertEqual(result['hz_b']['retained'], {'binary_sensor.b': 'ignored'})
        wrong_platform = (*self.a[:3], (('binary_sensor.a', 'demo', self.a[3][0][2]),))
        self.assertNotIn('hz_a', self.project(scope=(wrong_platform, self.b)))

    def test_optional_one_operation_digest_is_comparison_only_and_never_returned(self):
        from hashlib import sha256

        nonce = 'a' * 32
        def fingerprint(candidate):
            _, platform, uid = candidate
            body = json.dumps([nonce, 'binary_sensor', platform, uid],
                              ensure_ascii=False, separators=(',', ':')).encode('utf-8')
            return sha256(b"PilotSuite motion candidate identity v1\0" + body).hexdigest()

        digests = tuple((*z[:3], tuple((c[0], fingerprint(c)) for c in z[3])) for z in self.scope)
        result = self.project(scope=digests, nonce=nonce)
        self.assertEqual(result, self.project())
        for zone in digests:
            self.assertNotIn(zone[3][0][1], json.dumps(result))
        self.assertEqual(self.project(scope=digests, nonce='b' * 32), {})
        self.assertEqual(self.project(scope=digests, nonce='invalid'), {})
        self.assertEqual(self.project(scope=digests), {})
        self.assertEqual(self.project(nonce=nonce), {})
        duplicate = (*digests[1][:3], ((digests[1][3][0][0], digests[0][3][0][1]),))
        self.assertEqual(self.project(scope=(digests[0], duplicate), nonce=nonce), {})

    def test_exact_selected_zone_scope_snapshot_revisions_and_partial_read(self):
        from copy import deepcopy

        c, sc, _ = self.make_zone('hz_c', 'east', 'binary_sensor.c', 'third')
        more = (*self.scope, c)
        self.assertEqual(self.project(scope=more), self.project())
        self.assertEqual(self.project(snapshots={'hz_a': self.sa}), {})
        self.assertEqual(self.project(snapshots={**self.snapshots, 'foreign': sc}), {})
        for changed in (dict(revision=2), dict(zone_id='foreign'), dict(schema_version=8),
                        dict(extra=True), dict(journal=[])):
            bad = deepcopy(self.sa)
            bad.update(changed)
            self.assertEqual(self.project(snapshots={'hz_a': bad, 'hz_b': self.sb}), {})
        self.assertEqual(self.project(scope=(self.a, (*self.b[:2], 'north', self.b[3]))), {})
        self.assertEqual(self.project(scope=(self.a, self.a)), {})
        self.assertEqual(self.project(scope=(self.a, ('hz_b', True, 'south', self.b[3]))), {})
        self.assertEqual(self.project(scope=list(self.scope)), {})

    def test_local_replayed_identity_is_not_revived_by_removed_readded_or_plain_change(self):
        from copy import deepcopy

        removed = deepcopy(self.ea)
        removed['$definition']['before'] = deepcopy(self.ea['$definition']['after'])
        removed['$definition']['after']['extra_entity_ids'] = []
        removed['$structure']['before'] = deepcopy(self.ea['$structure']['after'])
        removed['$structure']['after']['members'] = {}
        removed['$relevance'] = {}
        readded = deepcopy(self.ea)
        readded['$definition']['before'] = deepcopy(removed['$definition']['after'])
        readded['$structure']['before'] = deepcopy(removed['$structure']['after'])
        readded['$relevance'] = {}
        xa, aa = self.extend(self.sa, self.a, removed, readded)
        self.assertEqual(set(self.project({'hz_a': xa, 'hz_b': self.sb}, (aa, self.b))), {'hz_b'})
        off = {'binary_sensor.a': {'before': 'relevant', 'after': 'ignored'}}
        on = {'binary_sensor.a': {'before': 'ignored', 'after': 'relevant'}}
        xa, aa = self.extend(self.sa, self.a, off, on)
        self.assertEqual(set(self.project({'hz_a': xa, 'hz_b': self.sb}, (aa, self.b))), {'hz_b'})
        bad = deepcopy(self.sa)
        bad['journal'][0] = ('hz_a', 1, '{"$context":null}')
        self.assertEqual(set(self.project({'hz_a': bad, 'hz_b': self.sb})), {'hz_b'})

    def test_bounded_distinct_motion_candidates_and_combined_journal(self):
        from copy import deepcopy

        for candidate in (('sensor.a', 'zwave_js', 'one'), ('binary_sensor.a', ' ', 'one'),
                          ('binary_sensor.a', 'zwave_js', ''), ('binary_sensor.a', 'zwave_js', 'x' * 513),
                          ('binary_sensor.a', 'zwave_js', 'nul\u0000uid')):
            self.assertEqual(self.project(scope=((*self.a[:3], (candidate,)), self.b)), {})
        duplicate = (*self.b[:3], (self.a[3][0],))
        self.assertEqual(self.project(scope=(self.a, duplicate)), {})
        aliased_identity = (*self.b[:3], (('binary_sensor.b', *self.a[3][0][1:]),))
        self.assertEqual(self.project(scope=(self.a, aliased_identity)), {})
        too_many = tuple(('binary_sensor.x' + str(i), 'demo', 'u' + str(i)) for i in range(500))
        self.assertEqual(self.project(scope=((*self.a[:3], too_many), self.b)), {})
        sa, sb = deepcopy(self.sa), deepcopy(self.sb)
        sa['revision'] = sa['selection']['revision'] = 4999
        sa['journal'] = [('hz_a', i, '{}') for i in range(1, 5000)]
        sb['revision'] = sb['selection']['revision'] = 2
        sb['journal'] = [('hz_b', 1, '{}'), ('hz_b', 2, '{}')]
        self.assertEqual(self.project({'hz_a': sa, 'hz_b': sb},
                                     ((self.a[0], 4999, *self.a[2:]), (self.b[0], 2, *self.b[2:]))), {})

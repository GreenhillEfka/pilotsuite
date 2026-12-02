"""PS-020: complete synthetic inventory through the existing offline CLI."""
import asyncio
from contextlib import closing
from hashlib import sha256
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
from typing import Any
import unittest

from pilotsuite.core.organization import PRESENCE_OUTPUT_ROLES, bind_request, binding_view
from pilotsuite.core.selections import InvalidSelection, SelectionConflict, SelectionStore
from pilotsuite.core.zone_presence import DEFAULTS, validate_spec
from pilotsuite.core.zone_presence_store import KEY as PRESENCE_KEY
from pilotsuite.core.zone_structure import setup_profile
from pilotsuite.core.zones import ZoneStore
from pilotsuite.ha.world import WorldModel

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
EXPECTED_COUNTS = {'habitus_zones': 3, 'native_areas': 2, 'devices': 1, 'labels': 3,
                   'entities': 9, 'automations': 1, 'helpers': 1, 'scripts': 1, 'scenes': 1}


def row(eid, stable, **extra):
    return dict(entity_id=eid, platform='synthetic', unique_id=stable, **extra)


def digest(data):
    return sha256(json.dumps(data, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


async def seed(directory, *, occupied_in=None):
    store = SelectionStore(directory)
    await store.initialize()
    zones = ZoneStore(store)
    stored_zones = {}
    a = row('sensor.previous', 'sense-alpha', name='Twin')
    b = row('media_player.shared', 'sound-shared')
    c = row('light.same', 'old-light', name='Unchanged display name')
    auto = row('automation.basic', 'auto')
    helper = row('input_boolean.manual', 'helper')
    script = row('script.stop', 'script')
    scene = row('scene.calm', 'scene')
    for key, name, areas in [('a', 'Studio', ['shared']), ('b', 'Studio', ['shared', 'gone']),
                             ('c', 'Atelier', [])]:
        zone = await zones.save(dict(name=name, area_ids=areas, extra_entity_ids=[], enabled=True, profile='observe'))
        stored_zones[key] = zone['zone_id']
        structure = {'schema': 'pilotsuite-zone-structure-v1', 'label_id': key, 'members': {}, 'ha_links': {}}
        config = {'zone_structure': structure, 'roles': {}, 'learning': False, 'consented_at': None}
        if key in ('b', 'c'):
            # Historical duplicate claim deliberately refused by the normal save path.
            structure['ha_links']['sound_player'] = {'entity_id': b['entity_id'], 'identity': b}
        if key == 'a':
            structure['members'][a['entity_id']] = {'identity': a, 'roles': ['Habitus Diagnose']}
            structure['ha_links']['shutdown_script'] = {'entity_id': script['entity_id'], 'identity': script}
            config['organization'] = {'schema': 'pilotsuite-organization-v1', 'timing': 'observe',
                                      'assignments': {'manual_override': [helper], 'lighting_automations': [auto]}}
        if key == 'b':
            structure['ha_links']['light_group'] = {'entity_id': c['entity_id'], 'identity': c}
        if key == 'c':
            structure['members'][scene['entity_id']] = {'identity': scene, 'roles': []}
            config['roles'] = {'temperature': ['sensor.unattested']}
        if key == occupied_in:
            occupied = row('sensor.current', 'former-occupant')
            structure['members'][occupied['entity_id']] = {'identity': occupied, 'roles': []}
        with closing(sqlite3.connect(store.path)) as db, db:
            db.execute('INSERT INTO zone_context VALUES (?, ?)', (zone['zone_id'], json.dumps(config)))
    registry: dict[str, Any] = dict(ha_instance='synthetic-ha', revision='register-r12', complete=True,
                    areas=[dict(area_id='shared', name='Native Studio'), dict(area_id='unused', name='Native Yard')],
                    labels=[dict(label_id=key, name=f'Demo {key}') for key in ('a', 'b', 'c')],
                    devices=[dict(device_id='d1', name='Fixture Device', area_id='unused')],
                    entities=[row('sensor.current', 'sense-alpha', name='Renamed', area_id='unused', device_id='d1'),
                              row('sensor.previous', 'distractor', name='Twin', area_id='shared'),
                              b, c | {'unique_id': 'replacement'}, auto, helper, script, scene,
                              row('switch.unassigned', 'unassigned', area_id='shared')])
    manifest = dict(schema='pilotsuite-adoption-manifest-v1', read_scope='full',
                    source_instance='synthetic-store', source_sha256=sha256(store.path.read_bytes()).hexdigest(),
                    ha_instance='synthetic-ha', registry_revision='register-r12', registry_sha256=digest(registry),
                    counts=EXPECTED_COUNTS.copy())
    return store.path, registry, manifest, stored_zones


class InventoryPreviewTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path, self.registry, self.manifest, self.zones = await seed(self.directory)
        self.registry_path = self.directory / 'registry.json'
        self.manifest_path = self.directory / 'manifest.json'

    def inputs(self, registry=None, manifest=None):
        self.registry_path.write_text(json.dumps(self.registry if registry is None else registry))
        self.manifest_path.write_text(json.dumps(self.manifest if manifest is None else manifest))

    def cli(self, *, with_manifest=True, without_site=False, lighting=None):
        args = [sys.executable]
        if without_site:
            # Disable site-packages even when the test runner uses the app venv.
            args.append('-S')
        args.extend(['-m', 'pilotsuite.zone_adoption', str(self.path),
                     '--source-instance', 'synthetic-store', '--ha-instance', 'synthetic-ha'])
        if with_manifest:
            args.extend(['--registry', str(self.registry_path), '--manifest', str(self.manifest_path)])
        if lighting is not None:
            args.extend(['--lighting', str(lighting)])
        return subprocess.run(args, capture_output=True,
                              env={**os.environ, 'PYTHONPATH': str(PACKAGE_ROOT)}, timeout=15)

    def test_offline_cli_starts_without_app_packages(self):
        self.inputs()
        before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
        for with_manifest in (False, True):
            with self.subTest(with_manifest=with_manifest):
                normal = self.cli(with_manifest=with_manifest)
                self.assertEqual(normal.returncode, 0, normal.stderr.decode())
                standalone = self.cli(with_manifest=with_manifest, without_site=True)
                self.assertEqual(standalone.returncode, 0, standalone.stderr.decode())
                self.assertEqual(standalone.stdout, normal.stdout)
                projection = json.loads(standalone.stdout)
                if with_manifest:
                    self.assertEqual(projection['preview']['coverage']['status'], 'complete')
                    self.assertEqual(projection['preview']['references']['unique']['count'], 1)
                else:
                    self.assertEqual(len(projection['zones']), len(self.zones))
                    self.assertNotIn('preview', projection)
        self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)

    def read_cli(self):
        result = self.cli()
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        return result.stdout, json.loads(result.stdout)

    def lighting_fixture(self):
        self.registry['entities'].extend([row('sensor.fixture_lux', 'lux'),
                                          row('light.fixture_dimmer', 'dimmer'),
                                          row('input_number.fixture_target', 'target')])
        self.manifest['counts'].update(entities=EXPECTED_COUNTS['entities'] + 3,
                                       helpers=EXPECTED_COUNTS['helpers'] + 1)
        self.manifest['registry_sha256'] = digest(self.registry)
        self.inputs()
        preview = self.read_cli()[1]['preview']
        revisions = {r['zone_id']: r['revision'] for r in preview['inventory']['habitus_zones']}
        observed = {'status': 'observed', 'value': 0, 'unit': '%',
                    'entity': row('sensor.previous', 'sense-alpha'), 'point': 'fixture-point'}
        target = {'status': 'configured', 'value': 0, 'unit': '%',
                  'entity': row('input_number.fixture_target', 'target'), 'point': 'fixture-point'}
        a, b, c = (self.zones[key] for key in ('a', 'b', 'c'))
        return {'schema': 'pilotsuite-adoption-lighting-v1', 'ha_instance': 'synthetic-ha',
                'source_instance': 'synthetic-store', 'revision': 'lighting-r03', 'registry_revision': 'register-r12',
                'zones': {
                    a: {'zone_revision': revisions[a], 'illumination_target': target,
                        'illumination': observed, 'raw_illuminance': {**observed, 'unit': 'lx',
                                                                    'entity': row('sensor.fixture_lux', 'lux')},
                        'dimmer': {**observed, 'entity': row('light.fixture_dimmer', 'dimmer')},
                        'calibration': {'status': 'historical_full_light', 'reference': 'fixture/archive#full'}},
                    b: {'zone_revision': revisions[b], 'illumination_target': {'status': 'not_configured'}},
                    c: {'zone_revision': revisions[c], 'illumination_target': {'status': 'unreadable'}},
                }}

    def lighting_cli(self, body, *, pin=True):
        lighting_path = self.directory / 'lighting.json'
        raw = json.dumps(body).encode() if isinstance(body, dict) else body
        lighting_path.write_bytes(raw)
        manifest = {**self.manifest, 'lighting_sha256': sha256(raw).hexdigest() if pin else '0' * 64}
        self.inputs(manifest=manifest)
        before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
        first = self.cli(without_site=True, lighting=lighting_path)
        self.assertEqual(first.returncode, 0, first.stderr.decode())
        self.assertEqual(self.cli(without_site=True, lighting=lighting_path).stdout, first.stdout)
        self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)
        return json.loads(first.stdout)['preview']

    def test_lighting_preview_distinguishes_configured_zero_from_absence_and_historical_calibration(self):
        preview = self.lighting_cli(self.lighting_fixture())
        self.assertEqual(preview['coverage']['status'], 'complete')
        self.assertEqual(preview['execution'], {'allowed': False, 'actions': []})
        lighting = preview['lighting']
        self.assertEqual(lighting['status'], 'projected')
        self.assertEqual(lighting['revision'], 'lighting-r03')
        a, b, c = (lighting['zones'][self.zones[key]] for key in ('a', 'b', 'c'))
        self.assertEqual([(a[key]['value'], a[key]['unit']) for key in
                          ('illumination', 'illumination_target', 'raw_illuminance', 'dimmer')],
                         [(0, '%'), (0, '%'), (0, 'lx'), (0, '%')])
        self.assertEqual(a['illumination']['entity_id'], 'sensor.current')
        self.assertEqual(a['illumination_target']['status'], 'configured')
        self.assertEqual(b['illumination_target']['status'], 'not_configured')
        self.assertEqual(c['illumination_target']['status'], 'unreadable')
        self.assertEqual(b['illumination']['status'], 'not_attested')
        self.assertTrue(all(row['illumination_target']['value'] is None for row in (b, c)))
        self.assertEqual(a['calibration'], {'status': 'historical_full_light',
                                           'reference': 'fixture/archive#full', 'operational_evidence': False})

    def test_lighting_rejects_wrong_pins_and_repinned_invalid_data_without_affecting_inventory(self):
        body = self.lighting_fixture()
        preview = self.read_cli()[1]['preview']
        zone_id = self.zones['a']
        original = body['zones'][zone_id]
        def bad_zone(**fields):
            return {**body, 'zones': {**body['zones'], zone_id: {**original, **fields}}}

        for candidate, issue, pin in (
            (body, 'lighting_digest_mismatch', False),
            ({**body, 'ha_instance': 'foreign'}, 'lighting_scope_mismatch', True),
            ({**body, 'registry_revision': 'old'}, 'lighting_scope_mismatch', True),
            (bad_zone(zone_revision=original['zone_revision'] + 1), 'lighting_zone_revision_mismatch', True),
            (bad_zone(raw_illuminance={**original['raw_illuminance'], 'unit': '%'}), 'lighting_schema_invalid', True),
            (bad_zone(illumination_target={**original['illumination_target'], 'value': False}), 'lighting_schema_invalid', True),
            (bad_zone(calibration={'status': 'qualified'}), 'lighting_schema_invalid', True),
            (json.dumps(body).replace('"value": 0', '"value": 17, "value": 0', 1).encode(),
             'lighting_json_invalid', True),
        ):
            with self.subTest(issue=issue, candidate=candidate):
                result = self.lighting_cli(candidate, pin=pin)
                self.assertEqual(result.pop('lighting'), {'status': 'unavailable', 'issue': issue,
                                                          'zones': None, 'revision': None})
                self.assertEqual(result, preview)

    def test_lighting_withholds_value_from_same_address_replacement_without_fallback(self):
        body = self.lighting_fixture()
        row_ = next(r for r in self.registry['entities'] if r['entity_id'] == 'input_number.fixture_target')
        row_['unique_id'] = 'replacement'
        self.manifest['registry_sha256'] = digest(self.registry)
        lighting = self.lighting_cli(body)['lighting']
        zone = lighting['zones'][self.zones['a']]
        self.assertEqual(zone['illumination_target'], {'status': 'source_unresolved',
                                                       'reason': 'identity_replaced', 'value': None, 'unit': '%'})
        self.assertEqual(zone['raw_illuminance']['value'], 0)

    def test_lighting_rejects_an_ambiguous_pin_even_if_last_value_matches(self):
        raw = json.dumps(self.lighting_fixture()).encode()
        lighting_path = self.directory / 'lighting.json'
        lighting_path.write_bytes(raw)
        manifest_prefix = json.dumps(self.manifest)[:-1]
        pin = sha256(raw).hexdigest()
        self.manifest_path.write_text(manifest_prefix + f', "lighting_sha256":"first", "lighting_sha256":"{pin}"}}')
        result = self.cli(without_site=True, lighting=lighting_path)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, b'')
        self.assertIn(b'duplicate key', result.stderr)

    def test_complete_preview_classifies_actual_references_without_changing_catalog(self):
        self.inputs()
        before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
        first, result = self.read_cli()
        self.assertEqual(self.read_cli()[0], first)
        self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)
        self.assertEqual(result['authority'], 'mapping_only')
        preview = result['preview']
        self.assertEqual(preview['coverage']['status'], 'complete')
        self.assertEqual(preview['coverage']['observed'], EXPECTED_COUNTS)
        self.assertEqual(preview['coverage']['expected'], EXPECTED_COUNTS)
        inventory = preview['inventory']
        self.assertEqual({x['area_id'] for x in inventory['native_areas']}, {'shared', 'unused'})
        self.assertEqual({x['zone_id'] for x in inventory['habitus_zones']}, set(self.zones.values()))
        self.assertIn('switch.unassigned', {x['entity_id'] for x in inventory['entities']})
        self.assertEqual([x['entity_id'] for x in inventory['scenes']], ['scene.calm'])
        self.assertEqual([x['entity_id'] for x in inventory['scripts']], ['script.stop'])
        self.assertEqual([x['entity_id'] for x in inventory['helpers']], ['input_boolean.manual'])
        self.assertEqual([x['entity_id'] for x in inventory['automations']], ['automation.basic'])
        groups = preview['references']
        self.assertEqual({k: v['count'] for k, v in groups.items()},
                         {'unique': 1, 'already_matching': 9, 'conflict': 3, 'missing_or_unresolved': 2})
        self.assertTrue(all(v['count'] == len(v['items']) for v in groups.values()))
        rename, = groups['unique']['items']
        self.assertEqual(rename['source']['zone_id'], self.zones['a'])
        self.assertEqual(rename['status'], 'renamed')
        self.assertEqual(rename['resolved']['entity_id'], 'sensor.current')
        self.assertEqual(rename['saved']['identity']['entity_id'], 'sensor.previous')
        self.assertCountEqual([item['reason'] for item in groups['conflict']['items']],
                              ['conflicting_explicit_bindings'] * 2 + ['identity_replaced'])
        self.assertTrue(all(item['resolved'] is None for item in groups['conflict']['items']))
        self.assertCountEqual([item['reason'] for item in groups['missing_or_unresolved']['items']],
                              ['source_missing', 'stable_identity_missing'])
        self.assertFalse(preview['execution']['allowed'])
        self.assertEqual(preview['execution']['actions'], [])

    async def test_rename_requires_free_member_key_in_its_own_zone(self):
        for occupied_in in ('a', 'b'):
            with self.subTest(occupied_in=occupied_in), tempfile.TemporaryDirectory() as directory:
                self.directory = Path(directory)
                self.path, self.registry, self.manifest, self.zones = await seed(self.directory, occupied_in=occupied_in)
                self.registry_path = self.directory / 'registry.json'
                self.manifest_path = self.directory / 'manifest.json'
                self.inputs()
                before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
                raw, result = self.read_cli()
                self.assertEqual(self.read_cli()[0], raw)
                self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)
                preview = result['preview']
                self.assertEqual(preview['coverage']['status'], 'complete')
                self.assertEqual(preview['execution'], {'allowed': False, 'actions': []})
                groups = preview['references']
                self.assertTrue(all(g['count'] == len(g['items']) for g in groups.values()))
                legacy_zone = next(z for z in result['zones'] if z['key'][1] == self.zones['a'])
                rename = legacy_zone['members']['sensor.previous']
                self.assertEqual(rename['status'], 'renamed')
                self.assertEqual(rename['resolved']['entity_id'], 'sensor.current')
                occupied_zone = next(z for z in result['zones'] if z['key'][1] == self.zones[occupied_in])
                occupant = occupied_zone['members']['sensor.current']
                self.assertEqual(occupant['reason'], 'identity_replaced')
                self.assertIn(occupant, groups['conflict']['items'])
                if occupied_in == 'b':
                    self.assertEqual(groups['unique']['items'], [rename])
                else:
                    self.assertEqual(groups['unique']['items'], [])
                    collision, = [r for r in groups['conflict']['items'] if r['source'] == rename['source']]
                    self.assertEqual(collision['reason'], 'member_destination_occupied')
                    self.assertEqual(collision['status'], 'open')
                    self.assertIsNone(collision['resolved'])
                    self.assertEqual(collision['observed'], [rename['resolved']])
                    self.assertEqual(collision['conflicts'], [rename['source'], occupant['source']])

    def test_competing_renames_are_open_only_in_their_own_member_map(self):
        a = row('sensor.older_a', 'sense-alpha', in_registry=True)
        b = row('sensor.older_b', 'sense-alpha', in_registry=True)
        labels = self.registry['labels']

        def selection(label, *entities):
            return {'label_id': label, 'entity_ids': [r['entity_id'] for r in entities], 'relevant_entity_ids': []}

        first = setup_profile(selection('a', a) | {'roles': {a['entity_id']: ['Habitus Diagnose']}}, labels, [a])
        competing = setup_profile(selection('a', a, b), labels, [b], previous=first)
        separate = setup_profile(selection('b', b), labels, [b])
        self.assertEqual(set(competing['members']), {a['entity_id'], b['entity_id']})
        self.assertNotEqual(competing['members'][a['entity_id']]['roles'],
                            competing['members'][b['entity_id']]['roles'])
        with closing(sqlite3.connect(self.path)) as db, db:
            for key, structure in (('a', competing), ('b', separate)):
                zone_id = self.zones[key]
                saved, = db.execute('SELECT config FROM zone_context WHERE zone_id=?', (zone_id,)).fetchone()
                config = json.loads(saved)
                config['zone_structure'] = structure
                db.execute('UPDATE zone_context SET config=? WHERE zone_id=?', (json.dumps(config), zone_id))
        self.inputs(manifest=self.manifest | {'source_sha256': sha256(self.path.read_bytes()).hexdigest()})
        before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
        raw, result = self.read_cli()
        self.assertEqual(self.read_cli()[0], raw)
        self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)
        preview = result['preview']
        self.assertEqual(preview['coverage']['status'], 'complete')
        self.assertEqual(preview['execution'], {'allowed': False, 'actions': []})
        members = {z['key'][1]: z['members'] for z in result['zones']}
        renames = list(members[self.zones['a']].values())
        self.assertEqual([(ref['status'], ref['resolved']['entity_id']) for ref in renames],
                         [('renamed', 'sensor.current')] * 2)
        groups = preview['references']
        self.assertTrue(all(g['count'] == len(g['items']) for g in groups.values()))
        self.assertEqual(groups['unique']['items'], [members[self.zones['b']][b['entity_id']]])
        locators = [ref['source'] for ref in renames]
        self.assertCountEqual([r for r in groups['conflict']['items'] if r['source'] in locators],
                              [{**ref, 'status': 'open', 'reason': 'member_destination_contested',
                                'resolved': None, 'observed': [ref['resolved']], 'conflicts': locators}
                               for ref in renames])

    def install_functional_fixture(self, profiles, *entities):
        with closing(sqlite3.connect(self.path)) as db, db:
            for key, zone_id in self.zones.items():
                cfg = {'organization': profiles[key]} if key in profiles else {}
                db.execute('UPDATE zone_context SET config=? WHERE zone_id=?', (json.dumps(cfg), zone_id))
        registry = self.registry | {'entities': list(entities)}
        self.inputs(registry, self.manifest | {'registry_sha256': digest(registry),
                    'source_sha256': sha256(self.path.read_bytes()).hexdigest(),
                    'counts': EXPECTED_COUNTS | {'entities': len(entities), 'automations': 0,
                                                 'helpers': 0, 'scripts': 0, 'scenes': 0}})

    @staticmethod
    def bind(assignments, catalog, previous=None):
        return bind_request(dict(revision=1, timing='observe', assignments=assignments, confirm=True),
                            catalog, {'organization': previous} if previous else {})

    def test_functional_refreshes_respect_native_role_conflicts_as_a_batch(self):
        old, later, current = [row('binary_sensor.' + key, 'presence-alpha', in_registry=True,
                                  device_class='occupancy') for key in ('old', 'later', 'current')]
        old_id, dest = old['entity_id'], current['entity_id']
        replaced = current | {'unique_id': 'replaced'}
        for first, second, peer in (
            ('presence_sources', 'presence_sources', later),
            ('presence_sources', 'presence_status', later),
            ('presence_sources', 'presence_output', later),
            ('presence_sources', 'presence_sources', current),
            ('presence_sources', 'presence_sources', replaced),
            ('presence_sources', 'presence_status', replaced),
            ('presence_sources', 'presence_status', current),
            ('presence_sources', 'presence_output', current),
            ('presence_status', 'presence_sources', current),
            ('presence_output', 'presence_sources', current),
        ):
            other_id = peer['entity_id']
            with self.subTest(first=first, second=second, peer=peer):
                def request(left, right):
                    return {first: [left, right]} if first == second else {first: [left], second: [right]}

                initial = self.bind({first: [old_id]}, [old])
                competing = self.bind(request(old_id, other_id), [peer], initial)
                if first == second:
                    self.assertEqual(len(self.bind(request(dest, dest), [current])['assignments'][first]), 1)
                else:
                    with self.assertRaisesRegex(InvalidSelection, 'eigene unabhängige Präsenzquelle'):
                        self.bind(request(dest, dest), [current])
                self.install_functional_fixture({'a': competing, 'b': initial}, current)
                before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
                raw, result = self.read_cli()
                self.assertEqual(self.read_cli()[0], raw)
                self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)
                preview = result['preview']
                self.assertEqual(preview['coverage']['status'], 'complete')
                self.assertEqual(preview['execution'], {'allowed': False, 'actions': []})
                assignments = {z['key'][1]: z['organization']['assignments'] for z in result['zones'] if z['organization']}
                saved = [ref for refs in assignments[self.zones['a']].values() for ref in refs]
                left, = [ref for ref in saved if ref['saved']['entity_id'] == old_id]
                right, = [ref for ref in saved if ref is not left]
                self.assertEqual(left['status'], 'renamed')
                self.assertEqual(right['status'], 'renamed' if peer is later else 'bound' if peer is current else 'open')
                groups = preview['references']
                self.assertTrue(all(g['count'] == len(g['items']) for g in groups.values()))
                self.assertEqual(groups['unique']['items'], assignments[self.zones['b']][first])
                conflicts = {r['source']['locator']: r for r in groups['conflict']['items']
                             if r['source']['zone_id'] == self.zones['a']}
                self.assertEqual(set(conflicts), {r['source']['locator'] for r in saved if r['status'] != 'bound'})
                for ref in (r for r in saved if r['status'] == 'renamed'):
                    collision = conflicts[ref['source']['locator']]
                    self.assertEqual(collision['reason'], 'assignment_destination_collision' if first == second
                                     else 'presence_source_output_collision')
                    self.assertEqual(collision['status'], 'open')
                    self.assertIsNone(collision['resolved'])
                    self.assertEqual(collision['observed'], [ref['resolved']])
                    self.assertCountEqual(collision['conflicts'], [left['source'], right['source']])
                if peer is current:
                    self.assertIn(right, groups['already_matching']['items'])
                if peer is replaced:
                    self.assertEqual(conflicts[right['source']['locator']], right)

    def test_functional_refresh_keeps_permitted_sharing_and_checks_output_class(self):
        old = row('binary_sensor.old', 'presence-alpha', in_registry=True, device_class='presence')
        current = old | {'entity_id': 'binary_sensor.current'}
        roles = ('presence_status', 'presence_output', 'manual_override')
        profile = self.bind({role: [old['entity_id']] for role in roles}, [old])
        new = {role: [current['entity_id']] for role in roles}
        self.assertEqual(set(self.bind(new, [current])['assignments']), set(roles))
        for entity, bucket, reason in ((current, None, None),
                (current | {'device_class': 'motion'}, 'conflict', 'presence_device_class_mismatch'),
                ({k: v for k, v in current.items() if k != 'device_class'},
                 'missing_or_unresolved', 'presence_device_class_unverified')):
            with self.subTest(device_class=entity.get('device_class')):
                if reason:
                    with self.assertRaisesRegex(InvalidSelection, 'Fachklasse'):
                        self.bind(new, [entity])
                self.install_functional_fixture({'a': profile}, entity)
                _, result = self.read_cli()
                zone = next(z for z in result['zones'] if z['key'][1] == self.zones['a'])
                assignments = zone['organization']['assignments']
                groups = result['preview']['references']
                self.assertCountEqual(groups['unique']['items'], [refs[0] for role, refs in assignments.items()
                                                                   if not reason or role != 'presence_output'])
                if reason:
                    ref, = assignments['presence_output']
                    rejected, = [r for r in groups[bucket]['items'] if r['source'] == ref['source']]
                    self.assertEqual(rejected['reason'], reason)
                    self.assertEqual(rejected['status'], 'open')
                    self.assertIsNone(rejected['resolved'])

    def test_output_refresh_cannot_take_an_independent_presence_input(self):
        old = row('binary_sensor.old', 'presence-alpha', in_registry=True, device_class='presence')
        current = old | {'entity_id': 'binary_sensor.current'}
        dest = current['entity_id']
        profile = self.bind({'presence_status': [old['entity_id']], 'presence_output': [old['entity_id']],
                             'manual_override': [old['entity_id']]}, [old])
        self.install_functional_fixture({'a': profile, 'b': profile}, current)
        spec = validate_spec(DEFAULTS | {'sources': [dict(entity_id=dest, kind='continuous', required=True,
                             max_age=0, group='synthetic', can_start=True, active_states=['on'])]}, {dest}, [current])
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',
                       (json.dumps({'organization': profile, PRESENCE_KEY: {'spec': spec}}), self.zones['a']))
        manifest = json.loads(self.manifest_path.read_text()) | {'source_sha256': sha256(self.path.read_bytes()).hexdigest()}
        self.manifest_path.write_text(json.dumps(manifest))
        _, result = self.read_cli()
        groups = result['preview']['references']
        conflicts = [r for r in groups['conflict']['items'] if r['source']['zone_id'] == self.zones['a']]
        direct = [r for r in conflicts if r['reason'] == 'presence_evaluation_input_collision']
        self.assertCountEqual([r['source']['locator'].split('/')[-2] for r in direct],
                              ['presence_status', 'presence_output'])
        for r in direct:
            self.assertEqual(r['conflicts'], [r['source'], r['source'] | {
                'locator': f'/zone_context/{PRESENCE_KEY}/spec/sources/0/entity_id'}])
        self.assertEqual(groups['unique']['count'], 3)
        self.assertEqual(len(conflicts), 3)
        independent, = [r for r in conflicts if r['reason'] == 'assignment_profile_presence_collision']
        self.assertCountEqual([src['locator'] for src in independent['conflicts']], [
            '/zone_context/organization/assignments/manual_override/0',
            '/zone_context/organization/assignments/presence_status/0',
            '/zone_context/organization/assignments/presence_output/0',
            f'/zone_context/{PRESENCE_KEY}/spec/sources/0/entity_id'])

    def test_functional_batch_respects_guard_with_retained_output(self):
        old, override, safe = [row('binary_sensor.' + key, key, in_registry=True, device_class='presence')
                               for key in ('old', 'override', 'safe')]
        current = old | {'entity_id': 'binary_sensor.input'}
        former_input = current | {'unique_id': 'former-input'}
        override_now = override | {'entity_id': 'binary_sensor.new_override'}
        profile = self.bind({'presence_output': [old['entity_id']], 'manual_override': [override['entity_id']]},
                            [old, override])
        catalog = [current, override_now, safe]
        self.install_functional_fixture({'a': profile, 'b': profile}, *catalog)
        evaluation_inputs = {'a': former_input, 'b': safe}
        with closing(sqlite3.connect(self.path)) as db, db:
            for key, native_input in evaluation_inputs.items():
                eid = native_input['entity_id']
                spec = validate_spec(DEFAULTS | {'sources': [dict(entity_id=eid, kind='continuous', required=True,
                    max_age=0, group='synthetic', can_start=True, active_states=['on'])]}, {eid}, [native_input])
                db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',
                    (json.dumps({'organization': profile, PRESENCE_KEY: {'spec': spec}}), self.zones[key]))
        manifest = json.loads(self.manifest_path.read_text()) | {'source_sha256': sha256(self.path.read_bytes()).hexdigest()}
        self.manifest_path.write_text(json.dumps(manifest))
        before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
        raw, result = self.read_cli()
        self.assertEqual(self.read_cli()[0], raw)
        self.assertEqual({p.name: p.read_bytes() for p in self.directory.iterdir()}, before)
        refs = result['preview']['references']
        for key, native_input in evaluation_inputs.items():
            selected = {r['source']['locator']: r['resolved']['entity_id'] for r in refs['unique']['items']
                        if r['source']['zone_id'] == self.zones[key]}
            projected_ids = {role: [selected.get(f'/zone_context/organization/assignments/{role}/{i}', r['entity_id'])
                                    for i, r in enumerate(rows)] for role, rows in profile['assignments'].items()}
            projected = self.bind(projected_ids, catalog, profile)
            view = binding_view({'organization': projected}, catalog)['assignments']
            outputs = {r['entity_id'] for role in PRESENCE_OUTPUT_ROLES for r in view.get(role, [])}
            rejected = native_input['entity_id'] in outputs
            self.assertEqual(rejected, key == 'a')
            if key == 'a':
                self.assertFalse(selected, 'no functional batch may be offered if the native guard rejects it')
            else:
                self.assertCountEqual(selected.values(), [current['entity_id'], override_now['entity_id']])

    def test_functional_batch_checks_native_builder_with_retained_output(self):
        out = row('binary_sensor.stored_output', 'output', in_registry=True, device_class='presence')
        old = row('binary_sensor.before_override', 'override', in_registry=True)
        current = old | {'entity_id': 'binary_sensor.after_override'}
        profile = self.bind({'presence_output': [out['entity_id']], 'manual_override': [old['entity_id']]}, [out, old])
        control = self.bind({'manual_override': [old['entity_id']]}, [old])
        invalid = out | {'device_class': 'motion'}
        member = row('sensor.member_old', 'member', in_registry=True)
        member_now = member | {'entity_id': 'sensor.member_new'}
        structure = setup_profile(dict(label_id='a', entity_ids=[member['entity_id']],
                                       relevant_entity_ids=[], roles={}), self.registry['labels'], [member])
        with self.assertRaisesRegex(InvalidSelection, 'Fachklasse'):
            self.bind({'presence_output': [out['entity_id']], 'manual_override': [current['entity_id']]},
                      [invalid, current], profile)
        self.install_functional_fixture({'a': profile, 'b': control}, invalid, current, member_now)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',
                       (json.dumps({'organization': profile, 'zone_structure': structure}), self.zones['a']))
        manifest = json.loads(self.manifest_path.read_text()) | {'source_sha256': sha256(self.path.read_bytes()).hexdigest()}
        self.manifest_path.write_text(json.dumps(manifest))
        _, result = self.read_cli()
        refs = result['preview']['references']
        self.assertCountEqual([(r['source']['zone_id'], r['resolved']['entity_id']) for r in refs['unique']['items']],
                              [(self.zones['a'], member_now['entity_id']), (self.zones['b'], current['entity_id'])])
        blocked, = [r for r in refs['conflict']['items'] if r['source']['zone_id'] == self.zones['a']]
        self.assertEqual(blocked['reason'], 'assignment_profile_rejected')
        self.assertCountEqual([src['locator'] for src in blocked['conflicts']], [
            '/zone_context/organization/assignments/manual_override/0',
            '/zone_context/organization/assignments/presence_output/0'])

    def test_functional_batch_cannot_silently_deduplicate_retained_slots(self):
        source = row('binary_sensor.source', 'source', in_registry=True)
        old = row('binary_sensor.before_override', 'override', in_registry=True)
        current = old | {'entity_id': 'binary_sensor.after_override'}
        ids = {'presence_sources': [source['entity_id']], 'manual_override': [old['entity_id']]}
        saved = self.bind(ids, [source, old])
        # A historically duplicated list is accepted as saved data, but native requests deduplicate it.
        saved['assignments']['presence_sources'] *= 2
        projected = self.bind({'presence_sources': ids['presence_sources'] * 2,
                               'manual_override': [current['entity_id']]}, [source, current], saved)
        self.assertEqual(len(projected['assignments']['presence_sources']), 1)
        self.install_functional_fixture({'a': saved}, source, current)
        _, result = self.read_cli()
        refs = result['preview']['references']
        self.assertEqual(refs['unique']['items'], [])
        blocked, = refs['conflict']['items']
        self.assertEqual(blocked['reason'], 'assignment_profile_rejected')
        self.assertCountEqual([src['locator'] for src in blocked['conflicts']], [
            '/zone_context/organization/assignments/manual_override/0',
            '/zone_context/organization/assignments/presence_sources/0',
            '/zone_context/organization/assignments/presence_sources/1'])

    def test_member_anchor_refresh_checks_native_class_and_saved_relevance(self):
        old = row('binary_sensor.old', 'presence-alpha', in_registry=True, device_class='presence')
        current = old | {'entity_id': 'binary_sensor.current'}
        dest = current['entity_id']

        def payload(eid, relevant):
            return dict(label_id='a', entity_ids=[eid], relevant_entity_ids=relevant, roles={eid: ['Habitus Zone']})

        structure = setup_profile(payload(old['entity_id'], []), self.registry['labels'], [old])
        for entity, relevant, expected in ((current, [], None),
                (current | {'device_class': 'motion'}, [], 'presence_device_class_mismatch'),
                (current, [dest], 'member_anchor_relevance_collision')):
            with self.subTest(device_class=entity['device_class'], relevant=relevant):
                if expected:
                    with self.assertRaisesRegex(InvalidSelection, 'Zonenanker'):
                        setup_profile(payload(dest, relevant), self.registry['labels'], [entity], previous=structure)
                else:
                    setup_profile(payload(dest, relevant), self.registry['labels'], [entity], previous=structure)
                self.install_functional_fixture({}, entity)
                with closing(sqlite3.connect(self.path)) as db, db:
                    db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',
                               (json.dumps({'zone_structure': structure}), self.zones['a']))
                    db.execute('DELETE FROM selections WHERE zone_id=?', (self.zones['a'],))
                    if relevant:
                        db.execute('INSERT INTO selections VALUES (?, ?, ?)', (self.zones['a'], dest, 'relevant'))
                manifest = json.loads(self.manifest_path.read_text()) | {'source_sha256': sha256(self.path.read_bytes()).hexdigest()}
                self.manifest_path.write_text(json.dumps(manifest))
                _, result = self.read_cli()
                groups = result['preview']['references']
                items = groups['conflict' if expected else 'unique']['items']
                self.assertEqual(len(items), 1, 'the anchor refresh must be in the expected bucket')
                ref, = items
                self.assertEqual(ref['reason'], expected)
                if relevant:
                    self.assertEqual(ref['conflicts'], [ref['source'], ref['source'] | {'locator': f'/selections/{dest}'}])

    def test_structure_batch_preserves_all_retained_slots(self):
        anchor = row('binary_sensor.anchor', 'anchor', in_registry=True, device_class='presence')
        old = row('sensor.old', 'member', in_registry=True)
        new = old | {'entity_id': 'sensor.current'}
        script = row('script.stop', 'stop', in_registry=True)
        prev = row('media_player.old', 'sound', in_registry=True)
        player = prev | {'entity_id': 'media_player.current'}
        override = row('binary_sensor.override_old', 'override', in_registry=True)
        override_now = override | {'entity_id': 'binary_sensor.override_new'}
        functional = self.bind({'manual_override': [override['entity_id']]}, [override])
        labels = self.registry['labels']
        entities = [anchor, old, script, prev]
        roles = {anchor['entity_id']: ['Habitus Zone'], old['entity_id']: ['Habitus Diagnose']}
        links = {'shutdown_script': script['entity_id'], 'sound_player': prev['entity_id']}

        def payload(label, roles, links):
            return dict(label_id=label, entity_ids=list(roles), relevant_entity_ids=[], roles=roles, ha_links=links)

        saved = setup_profile(payload('a', roles, links), labels, entities)
        control = setup_profile(payload('b', {old['entity_id']: roles[old['entity_id']]}, {}), labels, entities)
        target = payload('a', {anchor['entity_id']: roles[anchor['entity_id']], new['entity_id']: roles[old['entity_id']]},
                         links | {'sound_player': player['entity_id']})
        member_loc = '/zone_context/zone_structure/members/sensor.old'
        anchor_loc = '/zone_context/zone_structure/members/binary_sensor.anchor'
        script_loc = '/zone_context/zone_structure/ha_links/shutdown_script'
        player_loc = '/zone_context/zone_structure/ha_links/sound_player'
        for case, current, blocker in (
            ('class drift', [anchor | {'device_class': 'motion'}, new, script, player], anchor_loc),
            ('replaced member', [anchor | {'unique_id': 'replacement'}, new, script, player], anchor_loc),
            ('replaced link', [anchor, new, script | {'unique_id': 'replacement'}, player], script_loc),
            ('missing link retained', [anchor, new, player], None),
            ('matching retained', [anchor, new, script, player], None),
        ):
            with self.subTest(case=case):
                if case == 'class drift':
                    with self.assertRaises(InvalidSelection):
                        setup_profile(target, labels, current, previous=saved)
                elif case == 'replaced link':
                    with self.assertRaises(SelectionConflict):
                        setup_profile(target, labels, current, previous=saved)
                else:
                    native = setup_profile(target, labels, current, previous=saved)
                    expected_anchor = saved['members'][anchor['entity_id']]
                    self.assertEqual(native['members'][anchor['entity_id']] == expected_anchor,
                                     case != 'replaced member')
                    self.assertEqual(native['ha_links']['shutdown_script'], saved['ha_links']['shutdown_script'])
                    self.assertEqual(native['members'][new['entity_id']]['roles'], roles[old['entity_id']])
                self.install_functional_fixture({'a': functional}, *current, override_now)
                with closing(sqlite3.connect(self.path)) as db, db:
                    for key, structure in [('a', saved), ('b', control)]:
                        db.execute('UPDATE zone_context SET config=? WHERE zone_id=?',
                                   (json.dumps({'zone_structure': structure} |
                                               ({'organization': functional} if key == 'a' else {})), self.zones[key]))
                manifest = json.loads(self.manifest_path.read_text())
                manifest['counts'].update(scripts=int(any(e['entity_id'].startswith('script.') for e in current)))
                manifest['source_sha256'] = sha256(self.path.read_bytes()).hexdigest()
                self.manifest_path.write_text(json.dumps(manifest))
                before = {p.name: p.read_bytes() for p in self.directory.iterdir()}
                raw, result = self.read_cli()
                refs = result['preview']['references']
                self.assertEqual(raw, self.read_cli()[0])
                self.assertEqual(before, {p.name: p.read_bytes() for p in self.directory.iterdir()})
                expected = [(self.zones['b'], member_loc),
                            (self.zones['a'], '/zone_context/organization/assignments/manual_override/0')]
                if blocker is None:
                    expected += [(self.zones['a'], member_loc), (self.zones['a'], player_loc)]
                self.assertCountEqual([(r['source']['zone_id'], r['source']['locator']) for r in refs['unique']['items']], expected)
                if blocker is not None:
                    blocked = {r['source']['locator']: r for r in refs['conflict']['items']}
                    for loc in (member_loc, player_loc):
                        self.assertIsNone(blocked[loc]['resolved'])
                        self.assertIn(blocker, {s['locator'] for s in blocked[loc]['conflicts']})

    async def test_structure_refresh_does_not_activate_a_dormant_relevance_decision(self):
        for case, decision, historical_id, placement, blocked in (
            ('reused key', 'relevant', 'other', {'area_id': 'unused'}, True),
            ('direct area overrides device', 'relevant', 'other', {'area_id': 'unused', 'device_id': 'd1'}, True),
            ('same identity dormant', 'relevant', 'stable', {'area_id': 'unused'}, True),
            ('same identity already in scope', 'relevant', 'stable', {'device_id': 'd1'}, False),
            ('no selection', None, 'other', {'area_id': 'unused'}, False),
            ('ignored selection', 'ignored', 'other', {'area_id': 'unused'}, False),
            ('unreviewed selection', 'unreviewed', 'other', {'area_id': 'unused'}, False),
        ):
            with self.subTest(case=case):
                directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
                selections = SelectionStore(directory)
                await selections.initialize()
                store = ZoneStore(selections)
                old, dest = 'sensor.old', 'sensor.target'
                prior = row(old, 'stable', area_id='shared', in_registry=True)
                current = row(dest, 'stable', **placement)
                labels = self.registry['labels'][:1]
                definition = store.validate(dict(name='Zone', area_ids=['shared'], extra_entity_ids=[old],
                                                 enabled=True, profile='observe'))
                payload = dict(label_id='a', entity_ids=[old], roles={old: ['Habitus Diagnose']}, relevant_entity_ids=[])
                profile = setup_profile(payload, labels, [prior])
                saved = await store.save(definition, setup=profile)
                world = WorldModel()
                devices = [{'id': 'd1', 'area_id': 'shared'}]
                areas = self.registry['areas']
                historical = [row(dest, historical_id, area_id='shared')]
                if historical_id != 'stable':
                    historical.append(prior)
                await world.replace(dict(areas=areas, devices=devices, entities=historical))
                scope = await world.scope(tuple(definition['area_ids']), tuple(definition['extra_entity_ids']))
                self.assertIn((dest, historical_id), {(r['entity_id'], r['registry']['unique_id']) for r in scope['entities']})
                if decision:
                    await selections.patch(saved['zone_id'], saved['revision'], {dest: decision})
                decisions = (await selections.get(saved['zone_id']))['decisions']
                await world.replace(dict(areas=areas, devices=devices, entities=[current]))
                target = setup_profile(payload | dict(entity_ids=[dest], roles={dest: ['Habitus Diagnose']},
                                       relevant_entity_ids=[dest] if decision == 'relevant' else []), labels,
                                       await world.organization_catalog(), previous=profile)

                async def relevant(extras):
                    scope = await world.scope(tuple(definition['area_ids']), tuple(extras))
                    return {(r['entity_id'], r['registry']['unique_id']) for r in scope['entities']
                            if decisions.get(r['entity_id']) == 'relevant'}

                before = await relevant(definition['extra_entity_ids'])
                after = await relevant(set(definition['extra_entity_ids']) | target['members'].keys())
                self.assertEqual(before, {(dest, 'stable')} if case == 'same identity already in scope' else set())
                self.assertEqual(after, before | ({(dest, 'stable')} if blocked else set()))
                registry = self.registry | dict(labels=labels, entities=[current],
                                                devices=[dict(device_id='d1', area_id='shared')])
                manifest = self.manifest | dict(registry_sha256=digest(registry),
                    source_sha256=sha256(selections.path.read_bytes()).hexdigest(),
                    counts=EXPECTED_COUNTS | dict(habitus_zones=1, labels=1, entities=1,
                                                  automations=0, helpers=0, scripts=0, scenes=0))
                self.path = selections.path
                self.inputs(registry, manifest)
                original, result = await asyncio.to_thread(self.read_cli)
                self.assertEqual(original, (await asyncio.to_thread(self.read_cli))[0])
                self.assertEqual(manifest['source_sha256'], sha256(selections.path.read_bytes()).hexdigest())
                refs = result['preview']['references']
                if blocked:
                    self.assertEqual(refs['unique']['items'], [])
                    conflict, = refs['conflict']['items']
                    self.assertEqual(conflict['reason'], 'structure_profile_relevance_activated')
                    self.assertIsNone(conflict['resolved'])
                    self.assertCountEqual([s['locator'] for s in conflict['conflicts']],
                                          [f'/zone_context/zone_structure/members/{old}', f'/selections/{dest}'])
                else:
                    offer, = refs['unique']['items']
                    self.assertEqual(offer['resolved']['unique_id'], 'stable')

    def test_retained_exclusive_link_conflict_blocks_only_its_structure_batch(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            for key in ('a', 'b'):
                zid = self.zones[key]
                cfg = json.loads(db.execute('SELECT config FROM zone_context WHERE zone_id=?', (zid,)).fetchone()[0])
                # Retain a historical (now conflicted) exclusive link alongside the member rename.
                cfg['zone_structure']['ha_links']['sound_player'] = {
                    'entity_id': 'media_player.shared',
                    'identity': row('media_player.shared', 'sound-shared'),
                }
                db.execute('UPDATE zone_context SET config=? WHERE zone_id=?', (json.dumps(cfg), zid))
        self.inputs(manifest=self.manifest | {'source_sha256': sha256(self.path.read_bytes()).hexdigest()})
        _, result = self.read_cli()
        refs = result['preview']['references']
        self.assertEqual(refs['unique']['items'], [])
        rename, = [r for r in refs['conflict']['items'] if r['source']['locator'].endswith('/sensor.previous')]
        linked_zones = {src['zone_id'] for src in rename['conflicts'] if src['locator'].endswith('/sound_player')}
        self.assertEqual(linked_zones, set(self.zones.values()))

    def test_scope_and_snapshot_negatives_never_produce_a_complete_or_eligible_preview(self):
        partial = self.registry | {'entities': self.registry['entities'][:-1]}
        bad_counts = EXPECTED_COUNTS | {'habitus_zones': 4}
        missing_kind = {k: v for k, v in EXPECTED_COUNTS.items() if k != 'scenes'}
        no_devices = {k: v for k, v in self.registry.items() if k != 'devices'}
        cases = [
            (self.registry, {'read_scope': 'restricted'}, 'read_scope_restricted'),
            (self.registry, {'read_scope': None}, 'read_scope_unverified'),
            (self.registry, {'schema': 'later'}, 'manifest_schema_unsupported'),
            (self.registry, {'source_instance': 'foreign'}, 'source_instance_mismatch'),
            (self.registry | {'ha_instance': 'foreign'}, {}, 'registry_instance_mismatch'),
            (self.registry, {'ha_instance': 'foreign'}, 'manifest_ha_instance_mismatch'),
            (self.registry | {'complete': False}, {}, 'registry_incomplete'),
            (self.registry | {'stale': True}, {}, 'registry_stale'),
            (self.registry | {'revision': 'later'}, {}, 'registry_revision_mismatch'),
            (partial, {'registry_sha256': self.manifest['registry_sha256']}, 'registry_digest_mismatch'),
            (self.registry, {'source_sha256': '0' * 64}, 'source_digest_mismatch'),
            (partial, {}, 'inventory_count_mismatch'),
            (no_devices, {}, 'inventory_collection_missing'),
            (self.registry | {'devices': self.registry['devices'] * 2}, {}, 'inventory_id_ambiguous'),
            (self.registry, {'counts': bad_counts}, 'inventory_count_mismatch'),
            (self.registry, {'counts': missing_kind}, 'manifest_counts_incomplete'),
        ]
        for registry, overrides, issue in cases:
            with self.subTest(issue=issue):
                self.inputs(registry, self.manifest | {'registry_sha256': digest(registry)} | overrides)
                _, result = self.read_cli()
                preview = result['preview']
                self.assertEqual(preview['coverage']['status'], 'incomplete')
                self.assertEqual(preview['coverage']['issue'], issue)
                self.assertIsNone(preview['inventory'])
                self.assertIsNone(preview['references'])
                self.assertEqual(result['zones'], [])
                self.assertFalse(preview['execution']['allowed'])
                if issue == 'inventory_count_mismatch':
                    self.assertNotEqual(preview['coverage']['expected'], preview['coverage']['observed'])
                if issue.startswith('read_scope_'):
                    self.assertIsNone(preview['coverage']['observed'])

    def test_duplicate_stable_identity_is_conflict_not_unique_even_with_full_coverage(self):
        extra = row('sensor.duplicate', 'sense-alpha')
        registry = self.registry | {'entities': [*self.registry['entities'], extra]}
        manifest = self.manifest | {'registry_sha256': digest(registry), 'counts': EXPECTED_COUNTS | {'entities': 10}}
        self.inputs(registry, manifest)
        _, result = self.read_cli()
        preview = result['preview']
        self.assertEqual(preview['coverage']['status'], 'complete')
        self.assertEqual(preview['references']['unique']['items'], [])
        self.assertIn('identity_ambiguous', [ref['reason'] for ref in preview['references']['conflict']['items']])

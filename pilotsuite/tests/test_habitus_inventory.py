import unittest
import tracemalloc
from unittest.mock import patch

from pilotsuite.core.habitus_inventory import project_inventory


def anchor(n, area, labels=None, **extra):
    return dict(entity_id=f'binary_sensor.zone_{n}', name=f'Laborzone {n}', area_id=area,
                labels=['habitus_zone', f'zone_{n}'] if labels is None else labels,
                platform='template', unique_id=f'id-{n}', device_class='occupancy',
                in_registry=True, **extra)


def saved(n, *, uid=None, zone_id=None):
    return ({'zone_id':zone_id or f'z{n}', 'name':f'Gespeichert {n}', 'revision':3},
            {'label_id':f'zone_{n}', 'members':{f'binary_sensor.zone_{n}':{
                'identity':{'entity_id':f'binary_sensor.zone_{n}', 'platform':'template', 'unique_id':uid or f'id-{n}'},
                'roles':['Habitus Zone']}}, 'ha_links':{}})


class HabitusInventoryTest(unittest.TestCase):
    def test_native_graph_refuses_high_fanout_without_discarding_zones(self):
        shared_labels = []
        areas = [dict(area_id='shared', labels=shared_labels)]
        labels = []
        catalog = []
        for i in range(300):
            label = f'zone_{i}'
            labels.append(dict(label_id=label))
            shared_labels.append(label)
            areas.append(dict(area_id=f'a{i}', labels=[label]))
            catalog.append(anchor(i, f'a{i}'))
            catalog.append(dict(entity_id=f'automation.test_{i}', area_id='shared', in_registry=True))
        data = project_inventory(catalog, areas, [], labels=labels, source_status='current',
                                 source_at='fixture-time', current_states={})
        self.assertEqual(data['total'], 300)
        self.assertEqual(data.get('native_objects_status'), 'limit_exceeded')
        self.assertEqual(data['native_objects'], [])

    def test_stock_readings_allow_only_typed_values(self):
        from pilotsuite.core.habitus_inventory import _current_reading
        def read(domain, state, **attrs):
            return _current_reading(dict(entity_id=f'{domain}.fixture', state=state,
                                         last_updated='opaque timestamp', attributes=attrs), None)
        self.assertEqual(read('sensor', '1234567890123456', device_class='opaque class',
                              unit_of_measurement='opaque unit'), {})
        self.assertEqual(read('input_number', '1234567890123456', unit_of_measurement='%'), {})
        self.assertEqual(read('sensor', '1234567890123456', device_class='power', unit_of_measurement='W'), {})
        self.assertEqual(read('sensor', '0', device_class='power', unit_of_measurement='W'),
                         {'state':'0', 'device_class':'power', 'unit':'W'})
        self.assertEqual(read('light', 'off', unit_of_measurement='opaque unit'), {'state':'off'})
        self.assertEqual(read('sensor', 'unavailable', device_class='humidity', unit_of_measurement='%'),
                         {'state':'unavailable', 'device_class':'humidity', 'unit':'%'})
        for domain in ('cover', 'fan', 'input_number'):
            for state in ('unknown', 'unavailable'):
                self.assertEqual(read(domain, state, unit_of_measurement='opaque'), {'state': state})

    def test_stock_projection_keeps_large_multi_area_inventory_and_typed_edges(self):
        areas = [dict(area_id=f'a{i}', labels=[f'zone_{i // 5}']) for i in range(65)]
        labels = [dict(label_id=f'zone_{i}', name=f'Testlabel {i}') for i in range(13)]
        labels.append(dict(label_id='cross_context', name='Weiterer Kontext'))
        catalog = [anchor(i, f'a{i * 5}', ['habitus_zone', f'zone_{i}', 'cross_context']) for i in range(13)]
        states = {}
        for i in range(5270):
            eid = f'sensor.test_source_{i}'
            zone = i % 13
            catalog.append(dict(entity_id=eid, area_id=f'a{zone * 5 + 2}', direct_area_id=f'a{zone * 5 + 2}',
                                labels=[f'zone_{zone}'] if i % 2 else [], device_labels=[f'zone_{zone}'],
                                name='Synthetische Messquelle mit eindeutiger Zuordnung ' + str(i),
                                platform='template', unique_id=eid, in_registry=True))
            states[eid] = dict(entity_id=eid, state='0', last_updated='2026-01-02T03:04:05+00:00',
                               attributes=dict(device_class='power', unit_of_measurement='W'))
        data = project_inventory(catalog, areas, [], labels=labels, source_status='current',
                                 source_at='fixture-time', current_states=states)
        self.assertEqual(len(data['items']), 13)
        self.assertTrue(all(len(item['covered_area_ids']) == 5 for item in data['items']))
        inventories = [item['physical_inventory'] for item in data['items']]
        self.assertTrue(all(item['status'] == 'current' for item in inventories))
        sources = {entity['id']: entity for item in inventories for entity in item['entities']}
        self.assertEqual(len(sources), 5283)
        self.assertEqual({e['kind'] for e in sources['sensor.test_source_0']['relations']},
                         {'area_location', 'inherited_label_context'})
        self.assertNotIn('reading', sources['sensor.test_source_0'])
        self.assertEqual({e['kind'] for e in sources['sensor.test_source_1']['relations']},
                         {'area_location', 'inherited_label_context', 'native_membership'})
        self.assertEqual(sources['sensor.test_source_1']['reading']['state'], '0')

    def test_single_oversize_device_is_rejected_before_bulk_json_allocation(self):
        ids = [f'label-{i}' for i in range(4000)]
        labels = [dict(label_id=key, name='L' * 1200) for key in ids]
        device = dict(id='fixture', area_id='a0', labels=ids)
        tracemalloc.start()
        try:
            result = project_inventory([anchor(0, 'a0')], [dict(area_id='a0')], [], source_status='current',
                source_at=None, devices=[device], labels=labels)
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        self.assertEqual(result['items'][0]['physical_inventory']['status'], 'limit_exceeded')
        self.assertLess(peak, 3 * 1024 * 1024)

    def test_physical_inventory_budget_never_presents_partial_results_as_complete(self):
        catalog = [anchor(i, 'a0') for i in range(3)]
        with patch('pilotsuite.core.habitus_inventory.PHYSICAL_INVENTORY_BUDGET', 400, create=True):
            data = project_inventory(catalog, [dict(area_id='a0')], [], source_status='current',
                source_at=None, devices=[dict(id=f'fixture-{i}', area_id='a0') for i in range(3)])
        self.assertEqual(data['total'], 3)
        self.assertEqual([zone['physical_inventory']['status'] for zone in data['items']], ['limit_exceeded'] * 3)
        self.assertTrue(all(not zone['physical_inventory']['devices'] for zone in data['items']))

    def test_open_zone_lists_device_and_entity_context_without_claiming_membership(self):
        areas = [dict(area_id='a0', labels=['zone_0']), dict(area_id='elsewhere', labels=['zone_0'])]
        catalog = [anchor(0, 'a0'),
                   dict(entity_id='light.local', area_id='a0', device_id='d0', in_registry=True),
                   dict(entity_id='sensor.remote', area_id='elsewhere', direct_area_id='elsewhere',
                        labels=['zone_0'], in_registry=True),
                   dict(entity_id='light.unrelated', area_id='elsewhere', in_registry=True)]
        devices = [dict(id='d0', area_id='a0', labels=['zone_0'], name='Laborgerät', identifiers=['private']),
                   dict(id='empty', area_id='a0', name='Gerät ohne Entitäten')]
        data = project_inventory(catalog, areas, [], source_status='current', source_at='fixture-time',
                                 labels=[dict(label_id='zone_0')], devices=devices)
        zone = data['items'][0]
        self.assertEqual(zone['status'], 'open')
        self.assertEqual(zone['edges'], [])
        inventory = zone['physical_inventory']
        self.assertEqual({d['id'] for d in inventory['devices']}, {'d0', 'empty'})
        self.assertEqual({e['id']: e['relations'] for e in inventory['entities']}, {
            'binary_sensor.zone_0': [{'kind':'area_location', 'source':'ha_entity_registry'},
                                     {'kind':'label_context', 'source':'ha_entity_registry', 'label_id':'zone_0'}],
            'light.local': [{'kind':'area_location', 'source':'ha_device_registry'}],
            'sensor.remote': [{'kind':'label_context', 'source':'ha_entity_registry', 'label_id':'zone_0'}]})
        self.assertNotIn('private', str(data))
        self.assertNotIn('light.unrelated', str(data))

    def test_unique_area_label_does_not_need_to_be_repeated_on_anchor(self):
        zone = project_inventory([anchor(0, 'a0', ['habitus_zone'])], [dict(area_id='a0', labels=['unique'])],
            [], source_status='current', source_at=None, labels=[dict(label_id='unique')],
            devices=[dict(id='remote', area_id=[], labels=['unique'], name='Visible',
                          name_by_user={'unexpected': 'opaque'}, device_labels=['unique'])])['items'][0]
        result, = zone['physical_inventory']['devices']
        self.assertEqual(result['name'], 'Visible')
        self.assertEqual(result['relations'], [{'kind':'label_context', 'source':'ha_device_registry', 'label_id':'unique'}])
        self.assertIsNone(result['area_id'])
        self.assertEqual(zone['edges'], [])

    def test_shared_area_label_context_never_confirms_membership(self):
        rule = dict(entity_id='automation.rule', labels=['zone_0'], in_registry=True,
                    platform='automation', unique_id='r0')
        areas = [dict(area_id='a0', labels=['zone_0']), dict(area_id='a1', labels=['zone_0'])]
        labels = [dict(label_id='zone_0')]
        for anchor_rows, rule_rows, expected in (
            ([anchor(0, 'a0')], [rule], ['unresolved_label_context']),
            ([anchor(0, 'a0'), anchor(1, 'a1', ['habitus_zone', 'zone_0'])], [rule], []),
            ([anchor(0, 'a0'), anchor(1, 'a2', ['habitus_zone', 'zone_0'])], [rule], []),
            ([anchor(0, 'a0', ['habitus_zone'])], [rule], []),
            ([anchor(0, 'a0', disabled=True)], [rule], []),
            ([anchor(0, 'a0')], [dict(rule, unique_id=None)], []),
            ([anchor(0, 'a0')], [dict(rule, entity_id='automation.alias', disabled=True, labels=[]), rule], []),
        ):
            with self.subTest(anchors=anchor_rows, rules=rule_rows):
                data = project_inventory([*anchor_rows, *rule_rows], areas, [], labels=labels,
                                         source_status='current', source_at='fixture-time')
                observed = next(row for row in data['native_objects'] if row['entity_id'] == rule['entity_id'])
                self.assertNotEqual(observed['status'], 'member')
                self.assertEqual([edge['kind'] for edge in observed['zone_links']], expected)

    def test_native_labels_preserve_explicit_membership_and_separate_context(self):
        areas = [dict(area_id='a0', labels=['alpha', 'collision', 'gone', 'broad']),
                 dict(area_id='a1', labels=['beta', 'collision']), dict(area_id='a2'),
                 dict(area_id='elsewhere', labels=['broad'])]
        labels = [dict(label_id=lid, name=lid.title()) for lid in ('alpha', 'beta', 'collision', 'broad')]
        def obj(eid, tags=(), **fields):
            return dict(entity_id=eid, labels=tags, in_registry=True, platform='fixture', unique_id=eid, **fields)

        catalog = [anchor(i, f'a{i}') for i in range(3)] + [
            obj('automation.shared', ['alpha', 'beta', 'beta'], area_id='elsewhere'),
            obj('scene.located', area_id='a0'),
            obj('script.inherited', device_labels=['beta'], device_id='device-1'),
            obj('script.unclear', ['collision', 'gone', 'broad']), obj('script.unassigned'),
            dict(entity_id='scene.no_registry', in_registry=False),
        ]
        result = project_inventory(catalog, areas, [], source_status='current', source_at='fixture-time', labels=labels)
        alpha, beta, no_label = result['items']
        self.assertEqual(alpha['status'], 'open')  # native relations need no saved PilotSuite profile
        self.assertEqual({x['label_id']: x['status'] for x in alpha['area_labels']},
                         {'alpha':'confirmed', 'collision':'ambiguous', 'gone':'missing', 'broad':'ambiguous'})
        self.assertEqual(no_label['area_labels'], [])
        self.assertEqual(alpha['area_label_status'], 'has_labels')
        self.assertEqual(no_label['area_label_status'], 'no_label')
        objects = {x['entity_id']: x for x in result['native_objects']}
        self.assertEqual(len(objects), len(result['native_objects']))
        shared = objects['automation.shared']
        self.assertEqual(shared['status'], 'member')
        self.assertEqual({(x['anchor_id'], x['kind'], x['label_id'], x['source']) for x in shared['zone_links']}, {
            (alpha['anchor_id'], 'native_membership', 'alpha', 'ha_entity_registry'),
            (beta['anchor_id'], 'native_membership', 'beta', 'ha_entity_registry')})
        self.assertEqual(shared['area_id'], 'elsewhere')
        scene = objects['scene.located']
        self.assertEqual((scene['object_type'], scene['status'], scene['zone_links'][0]['kind'],
                          scene['zone_links'][0]['source']), ('scene', 'unassigned', 'area_location', 'ha_entity_registry'))
        script = objects['script.inherited']
        self.assertEqual((script['status'], script['zone_links'][0]['kind'], script['zone_links'][0]['source']),
                         ('unassigned', 'device_label_inheritance', 'ha_device_registry'))
        unclear = objects['script.unclear']
        self.assertEqual((unclear['status'], unclear['zone_links']), ('ambiguous', []))
        self.assertEqual({x['label_id']: x['status'] for x in unclear['entity_labels']},
                         {'collision':'ambiguous', 'gone':'missing', 'broad':'ambiguous'})
        self.assertEqual(objects['script.unassigned']['status'], 'unassigned')
        self.assertEqual(objects['scene.no_registry']['status'], 'registry_missing')

    def test_native_membership_requires_a_unique_stable_registry_identity(self):
        script = dict(entity_id='script.labelled', in_registry=True, platform='fixture', unique_id='native-1',
                      labels=['alpha'], device_labels=['beta'], area_id='a1')
        alias = dict(script, entity_id='script.alias', labels=[], device_labels=[], area_id=None, disabled=True)
        scenes = [dict(alias, entity_id='scene.same_unique_id')]
        platforms = [dict(alias, entity_id='script.different_platform', platform='other')]
        areas = [dict(area_id='a0', labels=['alpha']), dict(area_id='a1', labels=['beta'])]
        labels = [dict(label_id=lid) for lid in ('alpha', 'beta')]
        for fields, extras, status in (
                ({}, [], 'member'),
                ({}, [alias], 'identity_ambiguous'),
                ({}, [dict(alias, labels=['beta'])], 'identity_ambiguous'),
                ({'unique_id': None}, [], 'identity_missing'),
                ({'unique_id': ''}, [], 'identity_missing'),
                ({'platform': None}, [], 'identity_missing'),
                ({'unique_id': 'replacement'}, [alias], 'member')):
            with self.subTest(fields=fields, extras=extras):
                catalog = [anchor(0, 'a0'), anchor(1, 'a1'), dict(script, **fields), *scenes, *platforms, *extras]
                result = project_inventory(catalog, areas, [], source_status='current', source_at='fixture-time', labels=labels)
                objects = {row['entity_id']: row for row in result['native_objects']}
                row = objects['script.labelled']
                self.assertEqual(row['status'], status)
                self.assertEqual(row['entity_labels'][0]['status'], 'confirmed' if status == 'member' else 'unresolved')
                self.assertEqual(row['device_labels'][0]['status'], 'confirmed')
                self.assertEqual([(edge['anchor_id'], edge['kind']) for edge in row['zone_links']],
                                 ([('binary_sensor.zone_0', 'native_membership')] if status == 'member' else []) +
                                 [('binary_sensor.zone_1', 'device_label_inheritance'), ('binary_sensor.zone_1', 'area_location')])
                if extras:
                    other = objects['script.alias']
                    self.assertEqual(other['status'], status if extras[0]['labels'] else 'unassigned')
                    self.assertEqual(other['zone_links'], [])

    def test_manifest_keeps_every_anchor_and_does_not_count_areas(self):
        catalog = [anchor(i, f'a{i}', ['habitus_zone', f'zone_{i}', 'shared_presence_role']) for i in range(13)]
        catalog += [dict(entity_id='binary_sensor.not_a_zone', labels=[], device_labels=['habitus_zone'])]
        areas = [{'area_id':f'a{i}', 'name':f'Bereich {i}', 'floor_id':'up'} for i in range(86)]
        result = project_inventory(catalog, areas, [saved(0), saved(1, uid='replaced'), saved(2),
            saved(2, zone_id='other')], source_status='current', source_at='fixture-time')
        self.assertEqual(result['total'], 13)
        self.assertEqual({x['anchor_id'] for x in result['items']}, {r['entity_id'] for r in catalog[:13]})
        self.assertEqual(result['counts'], {'bound':1, 'open':10, 'ambiguous':1, 'unreadable':1})
        bound, replaced, *_ = result['items']
        self.assertEqual((bound['zone_id'],bound['floor_id'],bound['revision']),('z0','up',3))
        self.assertEqual(bound['edges'][0]['kind'], 'confirmed_role')
        self.assertNotIn('zone_id', replaced)
        self.assertNotIn('unique_id', str(result))

    def test_missing_failed_and_readable_empty_are_not_interchangeable(self):
        for status in ('unavailable','label_missing'):
            result = project_inventory([anchor(1, 'a1')], [], [saved(1)], source_status=status, source_at=None)
            self.assertIsNone(result['total'])
            self.assertEqual(result['items'], [])
        valid = project_inventory([], [], [], source_status='current', source_at='fixture-time')
        self.assertEqual(valid['total'], 0)

    def test_typed_roles_and_links_require_exact_current_registry_identity(self):
        zone, profile = saved(0)
        def identity(eid, uid):
            return dict(entity_id=eid, platform='fixture', unique_id=uid)

        rule = identity('automation.rule', 'rule')
        timer = identity('timer.timer', 'original')
        script = identity('script.shutdown', 'script')
        orphan = identity('automation.similar_but_unsaved', 'unsaved')
        profile['ha_links']['shutdown_script'] = {'entity_id': script['entity_id'], 'identity': script}
        roles = {zone['zone_id']: {'presence_automations': [rule], 'presence_timer': [timer]}}
        catalog = [anchor(0, 'a0'), *[dict(row, in_registry=True) for row in (script, rule, orphan)],
                   dict(timer, in_registry=True, unique_id='replaced')]
        def projection():
            return project_inventory(catalog, [], [(zone, profile)], source_status='current',
                                     source_at='fixture-time', organization=roles)['items'][0]

        result = projection()
        self.assertEqual([(edge['target'], edge['kind'], edge['object_type']) for edge in result['edges']], [
            ('binary_sensor.zone_0', 'confirmed_role', 'sensor'), ('script.shutdown', 'configured_reference', 'script'),
            ('automation.rule', 'organization_role', 'automation')])
        self.assertEqual(result['unconfirmed_saved_references'], 1)
        catalog.append(dict(rule, entity_id='automation.duplicate', in_registry=True))
        self.assertEqual(projection()['unconfirmed_saved_references'], 2)
        self.assertEqual([edge['target'] for edge in projection()['edges']], ['binary_sensor.zone_0', 'script.shutdown'])
        catalog[1] = dict(script, in_registry=True, unique_id='replacement')
        self.assertEqual(projection()['unconfirmed_saved_references'], 3)
        self.assertEqual([edge['target'] for edge in projection()['edges']], ['binary_sensor.zone_0'])

    def test_saved_roles_follow_stable_renames_not_area_or_name_in_the_app_projection(self):
        zone, profile = saved(0)
        rule = dict(entity_id='automation.before', platform='fixture', unique_id='rule')
        script = dict(entity_id='script.before', platform='fixture', unique_id='script')
        profile['ha_links']['shutdown_script'] = {'entity_id': script['entity_id'], 'identity': script}
        organization = {zone['zone_id']: {'lighting_automations': [rule]}}
        catalog = [anchor(0, 'a0')]
        for identity in (rule, script):
            catalog.extend([dict(identity, in_registry=True, name='Gleicher Name', area_id='a0', unique_id='replacement'),
                            dict(identity, in_registry=True, name='Umbenannt', area_id='elsewhere',
                                 entity_id=identity['entity_id'].replace('before', 'after'))])

        def project():
            return project_inventory(catalog, [dict(area_id='a0'), dict(area_id='elsewhere')],
                                     [(zone, profile)], source_status='current', source_at='fixture-time',
                                     organization=organization)['items'][0]

        result = project()
        self.assertEqual(result, project())
        self.assertEqual([(edge['target'], edge['kind']) for edge in result['edges']], [
            ('binary_sensor.zone_0', 'confirmed_role'), ('script.after', 'configured_reference'),
            ('automation.after', 'organization_role')])
        self.assertEqual(result['unconfirmed_saved_references'], 0)
        self.assertEqual(organization[zone['zone_id']]['lighting_automations'][0]['entity_id'], 'automation.before')
        self.assertEqual(profile['ha_links']['shutdown_script']['entity_id'], 'script.before')

        # A duplicate stable identity leaves the rule unconfirmed; a missing script
        # leaves only its old-name replacement, which must not appear as a saved edge.
        catalog.pop(4)
        catalog.append(dict(rule, entity_id='automation.duplicate', in_registry=True, disabled=True))
        result = project()
        self.assertEqual([edge['target'] for edge in result['edges']], ['binary_sensor.zone_0'])
        self.assertEqual(result['unconfirmed_saved_references'], 2)

    def test_exclusive_saved_control_collision_leaves_both_app_edges_open(self):
        zones = [saved(0), saved(1), saved(2)]
        shared = dict(entity_id='media_player.shared', platform='fixture', unique_id='shared')
        previous = dict(shared, entity_id='media_player.before')
        independent = dict(shared, entity_id='media_player.other', unique_id='other')
        for (_, profile), identity in zip(zones, (shared, previous, independent)):
            profile['ha_links']['sound_player'] = {'entity_id': identity['entity_id'], 'identity': identity}
        catalog = [anchor(i, f'a{i}') for i in range(3)] + [dict(shared, in_registry=True),
                                                            dict(independent, in_registry=True)]
        result = project_inventory(catalog, [], zones, source_status='current', source_at='fixture-time')
        rows = result['items']
        self.assertEqual([row['unconfirmed_saved_references'] for row in rows], [1, 1, 0])
        self.assertEqual([[edge['target'] for edge in row['edges'] if edge['role'] == 'sound_player']
                          for row in rows], [[], [], ['media_player.other']])
        missing_label = project_inventory(catalog, [], zones, source_status='current', source_at='fixture-time',
            labels=[dict(label_id='zone_0'), dict(label_id='zone_2')], require_registered_saved_labels=True)['items']
        self.assertEqual([row['status'] for row in missing_label], ['bound', 'open', 'bound'])
        self.assertEqual(missing_label[0]['unconfirmed_saved_references'], 1)

    def test_invalid_and_ambiguous_anchors_stay_visible_without_links(self):
        a = anchor(0,'a0', disabled=True)
        b = anchor(1,'a1'); b['device_class'] = 'motion'
        c = anchor(2,'a2'); d = anchor(3,'a2', labels=['habitus_zone','zone_2'])
        result = project_inventory([a,b,c,d], [], [saved(2)], source_status='current', source_at='fixture-time')
        self.assertEqual([r['status'] for r in result['items']], ['unreadable','unreadable','ambiguous','ambiguous'])
        self.assertTrue(all(not r['edges'] and 'zone_id' not in r for r in result['items']))

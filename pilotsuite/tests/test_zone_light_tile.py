import json
import unittest

from pilotsuite.core.zone_light_tile import (
    LightInventory, LightNode, MetricBinding, MetricReading, project_light_tile,
)

ZONE = 'fixture-zone'


def metric(role, value):
    return {'status': 'current', 'unit': 'lx' if role == 'illuminance' else '%', 'value': value}


class ZoneLightTileTest(unittest.TestCase):
    def test_explicit_bindings_keep_independent_zero_values_in_json(self):
        bindings = [MetricBinding(role, ZONE, source) for role, source in (
            ('illumination_actual', 'actual'), ('illumination_target', 'target'),
            ('illuminance', 'lux'), ('dimmer_level', 'dimmer'))]
        readings = [MetricReading(ZONE, source, kind, unit, value)
                    for source, kind, unit, value in (
                        ('actual', 'sensor', '%', '0'), ('target', 'input_number', '%', 0),
                        ('lux', 'sensor', 'lx', '182.5'), ('dimmer', 'light', '%', 33))]
        tile = project_light_tile(ZONE, bindings=bindings, readings=readings)
        self.assertEqual(json.loads(json.dumps(tile, allow_nan=False))['metrics'], {
            'illumination_actual': metric('illumination_actual', 0),
            'illumination_target': metric('illumination_target', 0),
            'illuminance': metric('illuminance', 182.5),
            'dimmer_level': metric('dimmer_level', 33),
        })

    def test_missing_ambiguous_stale_or_repurposed_binding_never_falls_back(self):
        readings = [MetricReading(ZONE, 'sensor.actual_name', 'sensor', '%', 20),
                    MetricReading(ZONE, 'replacement', 'sensor', '%', 90)]
        for bindings in ([], [MetricBinding('illumination_actual', ZONE, 'old')],
                         [MetricBinding('illumination_actual', 'other-zone', 'replacement')],
                         [MetricBinding('illumination_actual', ZONE, 'sensor.actual_name'),
                          MetricBinding('illumination_actual', ZONE, 'replacement')],
                         [MetricBinding('illumination_actual', ZONE, 'sensor.actual_name'),
                          MetricBinding('illumination_target', ZONE, 'sensor.actual_name')]):
            with self.subTest(bindings=bindings):
                tile = project_light_tile(ZONE, bindings=bindings, readings=readings)
                self.assertEqual(tile['metrics']['illumination_actual'],
                                 {'status': 'unproven', 'unit': '%', 'value': None})

    def test_offline_unknown_and_non_measurements_have_no_numeric_value(self):
        binding = MetricBinding('dimmer_level', ZONE, 'dimmer')
        for value, unit, expected in (
            ('unavailable', '%', 'unavailable'), ('unknown', '%', 'unknown'),
            (None, '%', 'unproven'),
            ('off', '%', 'unproven'), (True, '%', 'unproven'), ('NaN', '%', 'unproven'),
            (255, '%', 'unproven'), (0, None, 'unproven'), (0, '%', 'current'),
        ):
            with self.subTest(value=value, unit=unit):
                result = project_light_tile(ZONE, bindings=[binding], readings=[
                    MetricReading(ZONE, 'dimmer', 'light', unit, value)])['metrics']['dimmer_level']
                self.assertEqual(result, {'status': expected, 'unit': '%',
                                          'value': 0 if expected == 'current' else None})
        duplicates = [MetricReading(ZONE, 'dimmer', 'light', '%', 0)] * 2
        result = project_light_tile(ZONE, bindings=[binding], readings=duplicates)['metrics']['dimmer_level']
        self.assertEqual(result['status'], 'unproven')

    def test_confirmed_groups_deduplicate_canonical_leaves_without_counting_group_state(self):
        nodes = [LightNode('a', 'light', 'on'), LightNode('b', 'light', 'off'),
                 LightNode('g1', 'group', 'on', ('a', 'g2')),
                 LightNode('g2', 'group', 'on', ('a', 'b'))]
        count = self._count(nodes, roots=('a', 'g1', 'g2', 'a'))
        self.assertEqual(count, {'status': 'current', 'on': 1, 'off': 1,
                                 'unknown': 0, 'unavailable': 0})

    def test_confirmed_off_is_neither_empty_nor_unavailable(self):
        self.assertEqual(self._count([LightNode('a', 'light', 'off')], roots=('a',)),
                         {'status': 'current', 'on': 0, 'off': 1, 'unknown': 0, 'unavailable': 0})

    def test_offline_and_unknown_lights_prevent_exact_on_or_off_count(self):
        nodes = [LightNode('a', 'light', 'off'), LightNode('b', 'light', 'unavailable'),
                 LightNode('c', 'light', 'unknown'), LightNode('d', 'light', 'on')]
        self.assertEqual(self._count(nodes, roots=('a', 'b', 'c', 'd')),
                         {'status': 'incomplete', 'on': None, 'off': None,
                          'unknown': 1, 'unavailable': 1})

    def test_unproven_inventory_or_topology_never_returns_a_number(self):
        blank = {'status': 'unproven', 'on': None, 'off': None, 'unknown': None, 'unavailable': None}
        self.assertEqual(project_light_tile(ZONE)['light_count'], blank)
        self.assertEqual(self._count([], complete=False), blank)
        self.assertEqual(self._count([], zone='other-zone'), blank)
        self.assertEqual(self._count([LightNode('unreachable', 'light', 'on')]), blank)
        for nodes, root in (
            ([LightNode('a', 'group', 'on')], 'a'),
            ([LightNode('a', 'group', 'off', ())], 'a'),
            ([LightNode('a', 'group', 'on', ('b',)), LightNode('b', 'group', 'on', ('a',))], 'a'),
            ([LightNode('a', 'group', 'on', ('missing',))], 'a'),
            ([LightNode('a', 'light', 'on'), LightNode('a', 'light', 'off')], 'a'),
            ([LightNode('a', 'unknown', 'on')], 'a'),
            ([LightNode('a', 'light', 'on', ('missing',))], 'a'),
        ):
            with self.subTest(nodes=nodes, root=root):
                self.assertEqual(self._count(nodes, roots=(root,)), blank)

    def test_confirmed_empty_scope_is_a_real_zero(self):
        self.assertEqual(self._count([]), {'status': 'current', 'on': 0, 'off': 0,
                                           'unknown': 0, 'unavailable': 0})

    def test_missing_or_invalid_light_state_is_not_an_explicit_unknown_observation(self):
        for state in (None, '', 'not-a-light-state'):
            with self.subTest(state=state):
                self.assertEqual(self._count([LightNode('a', 'light', state)], roots=('a',)),
                                 {'status': 'unproven', 'on': None, 'off': None,
                                  'unknown': None, 'unavailable': None})

    @staticmethod
    def _count(nodes, *, roots=(), complete=True, zone=ZONE):
        return project_light_tile(ZONE, inventory=LightInventory(zone, roots, nodes, complete))['light_count']

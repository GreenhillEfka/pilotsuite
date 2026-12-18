"""Pure fixture: no Home Assistant instance or device calls."""
from dataclasses import replace
import importlib.util
from pathlib import Path
import sys
import unittest

path = Path(__file__).resolve().parents[2].joinpath(
    'custom_components', 'pilotsuite_single_action', 'light_closure.py')
spec = importlib.util.spec_from_file_location('pilotsuite_test_light_closure', path)
module = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = module
spec.loader.exec_module(module)
Node, verify = module.LightNode, module.verify_light_closure


def node(name, kind, zone, *, members=(), device=None):
    eno = 'light.' + name
    return Node(eno, 'registry:' + name, 'revision:' + name, kind, frozenset({zone}),
                'off', tuple('light.' + member for member in members), device)


class ClosureTest(unittest.TestCase):
    def setUp(self):
        rows = [node('house', 'group', 'main', members=('room1', 'room2')),
                node('room1', 'group', 'one', members=('segment_a', 'segment_b')),
                node('room2', 'group', 'two', members=('leaf',)),
                node('segment_a', 'segment', 'one', device='strip'),
                node('segment_b', 'segment', 'one', device='strip'),
                node('leaf', 'light', 'two', device='bulb')]
        self.rows = {row.entity_id: row for row in rows}
        self.scope = frozenset({'main', 'one', 'two'})

    def check(self, resolve=None, *, read=lambda _: True, control=lambda _: True):
        return verify('light.house', self.scope, resolve or self.rows.get, read, control)

    def test_nested_segments_are_not_two_hardware_devices(self):
        proof = self.check()
        self.assertEqual(proof.leaves, ('light.leaf', 'light.segment_a', 'light.segment_b'))
        self.assertEqual(proof.segments, ('light.segment_a', 'light.segment_b'))
        self.assertEqual(proof.device_count, 2)
        self.assertEqual(proof.unidentified_leaves, ())
        self.rows['light.leaf'] = replace(self.rows['light.leaf'], device_id=None)
        new = self.check()
        self.assertEqual(new.device_count, 1)
        self.assertEqual(new.unidentified_leaves, ('light.leaf',))
        self.assertNotEqual(proof.revision, new.revision)

    def test_every_leaf_has_read_and_control_permission(self):
        self.assertIsNone(self.check(control=lambda row: row.entity_id != 'light.segment_a'))
        self.assertIsNone(self.check(read=lambda row: row.entity_id != 'light.room1'))
        self.assertIsNone(self.check(read=lambda row: row.entity_id != 'light.leaf'))

    def test_missing_unknown_state_scope_and_role(self):
        leaf = self.rows.pop('light.leaf')
        self.assertIsNone(self.check())
        for replacement in [replace(leaf, state='unavailable'), replace(leaf, kind='sensor'),
                            replace(leaf, zone_ids=frozenset({'two', 'outside'})),
                            replace(leaf, kind='segment', device_id=None)]:
            self.rows['light.leaf'] = replacement
            self.assertIsNone(self.check())

    def test_cycle_and_duplicate_direct_links(self):
        room = self.rows['light.room2']
        for links in [('light.house',), ('light.leaf', 'light.leaf')]:
            self.rows['light.room2'] = replace(room, members=links)
            self.assertIsNone(self.check())

    def test_shared_leaf_is_canonical_but_registry_alias_fails(self):
        self.rows['light.room1'] = replace(self.rows['light.room1'],
                                            members=('light.leaf', 'light.segment_b'))
        proof = self.check()
        self.assertEqual(proof.leaves, ('light.leaf', 'light.segment_b'))
        self.rows['light.segment_b'] = replace(self.rows['light.segment_b'],
                                                registry_id=self.rows['light.leaf'].registry_id)
        self.assertIsNone(self.check())

    def test_snapshot_conflict(self):
        reads = {}
        def resolve(entity):
            reads[entity] = reads.get(entity, 0) + 1
            row = self.rows.get(entity)
            return replace(row, state='on') if entity == 'light.leaf' and reads[entity] > 1 else row
        self.assertIsNone(self.check(resolve))

    def test_only_observation_changes_with_known_state(self):
        before = self.check()
        self.rows['light.leaf'] = replace(self.rows['light.leaf'], state='on')
        after = self.check()
        self.assertEqual(before.revision, after.revision)
        self.assertNotEqual(before.observation, after.observation)

    def test_over_budget_even_with_cached_dag(self):
        first = self.rows['light.house']
        self.rows[first.entity_id] = replace(first, members=('light.room2', 'light.deep0'))
        for i in range(module.MAX_DEPTH):
            child = f'deep{i+1}' if i + 1 < module.MAX_DEPTH else 'room2'
            row = node(f'deep{i}', 'group', 'one', members=(child,))
            self.rows[row.entity_id] = row
        self.assertIsNone(self.check())
        names = tuple(f'x{i}' for i in range(module.MAX_NODES))
        self.rows[first.entity_id] = replace(first, members=tuple('light.' + name for name in names))
        for name in names:
            self.rows['light.' + name] = node(name, 'light', 'main')
        self.assertIsNone(self.check())


if __name__ == '__main__':
    unittest.main()

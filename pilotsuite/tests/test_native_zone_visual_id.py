"""Exercise the exact workspace listing with a synthetic HA registry and actor."""
import ast
import re
import runpy
from pathlib import Path
from types import SimpleNamespace as N
import unittest

SOURCE = Path(__file__).resolve().parents[2] / 'custom_components/pilotsuite_single_action/native.py'


class ZoneVisualIdentity(unittest.TestCase):
    def setUp(self):
        self.a, self.b = 'binary_sensor.office', 'binary_sensor.kitchen'
        self.a_id, self.b_id, self.private_id = 'a'*32, 'b'*32, 'c'*32
        self.rows = [self.row(self.a, self.a_id), self.row(self.b, self.b_id),
                     self.row('binary_sensor.unreadable', self.private_id)]
        self.permissions = {self.a, self.b}
        self.states = {row.entity_id: N(name='Equal name', state='unknown', attributes={'device_class':'occupancy'})
                       for row in self.rows}
        tree = ast.parse(SOURCE.read_text())
        functions = [node for node in tree.body if isinstance(node, ast.FunctionDef)
                     and node.name in ('workspace_listing', 'workspace_readings')]
        namespaces = dict(re=re, POLICY_READ='read', POLICY_CONTROL='control', DOMAINS=(),
                          ar=N(async_get=lambda _: N(async_get_area=lambda _: None)),
                          dr=N(async_get=lambda _: N(async_get=lambda _: None)),
                          lr=N(async_get=lambda _: N(async_get_label=lambda _: None)),
                          project_zone_label_membership=lambda *_, **__: {},
                          project_workspace_originals=runpy.run_path(str(SOURCE.with_name('zone_label_membership.py')))['project_workspace_originals'],
                          lighting_preferences=lambda *_: {},
                          workspace_sensors=lambda *_: {'items': []})
        exec(compile(ast.Module(body=functions, type_ignores=[]), str(SOURCE), 'exec'), namespaces)
        self.workspace = namespaces['workspace_listing']

    @staticmethod
    def row(entity, registry_id):
        return N(entity_id=entity, id=registry_id, domain=entity.split('.')[0], labels={'habitus_zone','one'},
                 disabled=False, hidden_by=None, area_id=None, platform='fixture', device_id=None)

    def call(self, anchor=None):
        # Distinct dict keys permit duplicate malformed rows in the test only.
        registry = N(entities={i: row for i, row in enumerate(self.rows)},
                     async_get=lambda entity: next((row for row in self.rows if row.entity_id==entity), None))
        actor=N(permissions=N(check_entity=lambda entity, policy: policy=='read' and entity in self.permissions))
        return self.workspace(N(states=self.states), registry, actor, anchor)

    def visual(self, entity):
        return next(row.get('visual_id') for row in self.call()['zones'] if row['anchor']==entity)

    def test_same_id_across_entity_and_name_rename_and_selected_scope(self):
        value=self.visual(self.a)
        self.assertEqual(value, 'registry:'+self.a_id)
        self.assertEqual(self.call(self.a)['visual_id'],value)
        self.assertNotEqual(self.visual(self.b),value)
        self.assertNotIn(self.private_id,str(self.call()))
        self.assertIsNone(self.call('binary_sensor.unreadable'))
        renamed='binary_sensor.renamed'
        self.rows[0].entity_id=renamed
        self.states[renamed]=self.states.pop(self.a)
        self.states[renamed].name='Different name'
        self.permissions.remove(self.a);self.permissions.add(renamed)
        self.assertEqual(self.visual(renamed),value)
        self.assertEqual(self.call(renamed)['visual_id'],value)
        self.assertIsNone(self.call(self.a))

    def test_missing_invalid_or_duplicate_ids_never_choose_a_winner(self):
        for invalid in [None,'', 'bad', 'A'*32, 'a'*33, [], {'id':self.a_id}]:
            self.rows[0].id=invalid
            self.assertIsNone(self.visual(self.a))
            self.assertNotIn('visual_id',self.call(self.a))
        del self.rows[0].id
        self.assertNotIn('visual_id',self.call(self.a))
        self.rows[0].id=self.a_id
        self.rows[2].id=self.a_id
        self.assertIsNone(self.visual(self.a))
        self.assertNotIn('visual_id',self.call(self.a))
        self.rows[2].id=self.private_id
        self.rows.append(self.row(self.a,'d'*32))
        self.assertIsNone(self.visual(self.a))
        self.assertNotIn('visual_id',self.call(self.a))
        self.assertEqual(self.visual(self.b),'registry:'+self.b_id)

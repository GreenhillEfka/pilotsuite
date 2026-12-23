"""No full-house or person inferences from the authorized visible anchor roster."""
import copy
from pathlib import Path
import runpy
import unittest

ROOT=Path(__file__).resolve().parents[2]
project=runpy.run_path(str(ROOT/'custom_components/pilotsuite_single_action/house_presence_observation.py'))['project_house_presence']
BASIS='authorized_workspace_presence_anchors_only'
UNAVAILABLE={'basis':BASIS,'status':'unavailable'}


def row(anchor='binary_sensor.one',state='on',visual=None):
    value={'anchor':anchor,'state':state,'name':'An arbitrary display name'}
    if visual is not None:
        value['visual_id']='registry:'+visual
    return value


class HousePresenceTests(unittest.TestCase):
    def test_exact_visible_anchor_counts_and_unknown(self):
        rows=[row(),row('binary_sensor.two','off','a'*32),row('binary_sensor.three','unknown','b'*32)]
        before=copy.deepcopy(rows)
        expected={'basis':BASIS,'status':'partial','visible_anchors':3,'present':1,'absent':1,'unknown':1}
        self.assertEqual(project(rows),expected)
        self.assertEqual(project(list(reversed(rows))),expected)
        self.assertEqual(rows,before)

    def test_empty_unknown_and_known_are_distinct(self):
        self.assertEqual(project([]),{'basis':BASIS,'status':'empty_visible_scope','visible_anchors':0,
                                      'present':0,'absent':0,'unknown':0})
        self.assertEqual(project([row(state='unknown')]),
                         {'basis':BASIS,'status':'unknown','visible_anchors':1,'present':0,'absent':0,'unknown':1})
        self.assertEqual(project([row(state='off')]),
                         {'basis':BASIS,'status':'observed','visible_anchors':1,'present':0,'absent':1,'unknown':0})

    def test_bad_scope_is_unavailable_not_zero_or_partial(self):
        for rows in (None, {}, (), [None], [row(anchor='light.one')], [row(state='unavailable')],
                     [row(state=True)], [row(state='')], [row(anchor='binary_sensor.')],
                     [row(),row()], [row(),row(state='unknown')], [row(visual='z'*32)],
                     [row(visual='a'*32),row('binary_sensor.two',visual='a'*32)],
                     [row(f'binary_sensor.anchor{i}') for i in range(129)]):
            with self.subTest(rows=str(rows)[:100]):
                self.assertEqual(project(rows),UNAVAILABLE)

    def test_names_and_unrelated_values_do_not_change_counts(self):
        one=row()
        one.update(name='Someone is here',players=['media_player.a'],physical_presence=42,person='Do not infer')
        self.assertEqual(project([one]),project([row()]))

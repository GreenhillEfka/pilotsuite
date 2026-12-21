from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import SimpleNamespace
import unittest

SOURCE = Path(__file__).resolve().parents[2] / 'custom_components/pilotsuite_single_action/zone_membership_review.py'
SPEC = spec_from_file_location('zone_membership_review',SOURCE)
MODULE = module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class LabelFilterContract(unittest.TestCase):
    def test_only_direct_labels_on_readable_candidates_are_resolved(self):
        def row(id, labels):
            return SimpleNamespace(entity_id=id,domain='light',device_id='d',area_id='zone',
                labels=set(labels),disabled=False,hidden_by=None)
        registry_reads = []
        def label(id):
            registry_reads.append(id)
            if id=='energy':
                return SimpleNamespace(label_id='energy',name='Energie')
        result = MODULE.project_zone_membership_review(
            (row('light.a',['energy','deleted']),row('light.b',['private'])),
            anchor='binary_sensor.anchor',area_id='zone',tag='zone',all_zone_tags={'zone'},
            device_lookup=lambda _:SimpleNamespace(area_id='zone',labels={'parent'},disabled_by=None),
            can_read=lambda entity:entity=='light.a',name_for=lambda _: 'Lampe',label_lookup=label)
        self.assertEqual(result['candidates'][0]['labels'],[{'id':'energy','name':'Energie'}])
        self.assertEqual(registry_reads,['deleted','energy'])

from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import SimpleNamespace
import unittest

SOURCE = Path(__file__).resolve().parents[2] / 'custom_components/pilotsuite_single_action/zone_membership_review.py'
SPEC = spec_from_file_location('zone_membership_review',SOURCE)
MODULE = module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class LabelFilterContract(unittest.TestCase):
    def test_conflicting_device_area_keeps_candidate_without_recommending_either_source(self):
        parent = SimpleNamespace(area_id='other', labels={'zone'}, disabled_by=None)
        rows = [SimpleNamespace(entity_id='light.'+key, domain='light', device_id='d', area_id=area,
                                labels=set(), disabled=False, hidden_by=None)
                for key,area in (('implicit',None), ('explicit','zone'))]

        def project():
            return MODULE.project_zone_membership_review(
                rows, anchor='binary_sensor.anchor', area_id='zone', tag='zone', all_zone_tags={'zone','other'},
                device_lookup=lambda _:parent, can_read=lambda _:True, name_for=lambda row:row.entity_id)

        result = project()
        self.assertEqual({r['entity'] for r in result['candidates']}, {'light.implicit','light.explicit'})
        self.assertEqual(result['suggestions'], [])
        parent.labels.clear()
        self.assertEqual(project()['suggestions'], [])
        parent.area_id = 'zone'
        self.assertEqual(len(project()['suggestions']), 2)

    def test_device_hint_survives_confirmed_subarea_but_not_foreign_area(self):
        parent = SimpleNamespace(area_id='annex', labels={'zone'}, disabled_by=None)
        row = SimpleNamespace(entity_id='light.desk', domain='light', device_id='d', area_id=None,
                              labels=set(), disabled=False, hidden_by=None)
        annex = SimpleNamespace(labels={'zone','other_metadata'})

        def suggestions():
            review = MODULE.project_zone_membership_review(
                [row], anchor='binary_sensor.anchor', area_id='zone', tag='zone', all_zone_tags={'zone','other'},
                device_lookup=lambda _:parent, can_read=lambda _:True, name_for=lambda item:item.entity_id,
                area_lookup={'annex':annex}.get)
            self.assertEqual(review['candidates'], [{'entity':row.entity_id,'name':row.entity_id}])
            return [item['reason'] for item in review['suggestions']]

        self.assertEqual(suggestions(), ['Gerät trägt das Zonen-Tag'])
        annex.labels = {'other_metadata'}
        self.assertEqual(suggestions(), ['Gerät trägt das Zonen-Tag'])
        for labels in ({'other'}, {'zone','other'}):
            annex.labels = labels
            self.assertEqual(suggestions(), [])
        parent.area_id = None
        self.assertEqual(suggestions(), ['Gerät trägt das Zonen-Tag'])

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

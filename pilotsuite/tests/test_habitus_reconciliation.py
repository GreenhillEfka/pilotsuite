import unittest

from pilotsuite.core.habitus_inventory import reconcile_memberships


class ReconcileMembershipsTest(unittest.TestCase):
    def test_exact_typed_edges_disabled_and_unknown_are_distinct(self):
        target = 'binary_sensor.anchor'
        zone = dict(anchor_id=target, status='bound', area_labels=[dict(status='confirmed',label_id='zone')],
                    edges=[dict(object_type='script',target='script.moved',kind='configured_reference')],
                    physical_inventory=dict(status='current',entities=[
                        dict(id='input_boolean.quiet',disabled=True,relations=[
                            dict(kind='unresolved_label_context',label_id='zone')])]))
        def member(eid, kind, disabled=False, rel='native_membership'):
            return dict(entity_id=eid,object_type=kind,disabled=disabled,
                        zone_links=[dict(anchor_id=target,kind=rel)])
        objects = [member('automation.disabled','automation',True),
                   member('scene.ambiguous','scene',rel='unresolved_label_context')]
        result = reconcile_memberships(zone, objects)['types']
        self.assertEqual(result['automation']['disabled'],1)
        self.assertEqual(result['scene']['unresolved'],1)
        self.assertEqual(result['helper']['disabled'],1)
        self.assertEqual(result['helper']['assigned'],0)
        self.assertEqual(result['script']['saved_without_native_confirmation'],1)
        self.assertIsNone(reconcile_memberships(zone,objects,False)['types'])
        zone['status'] = 'open'
        self.assertIsNone(reconcile_memberships(zone,objects)['types']['script']['saved_without_native_confirmation'])

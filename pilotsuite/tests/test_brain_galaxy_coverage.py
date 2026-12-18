import unittest
from pilotsuite.core.brain_galaxy import project_galaxy

class GalaxyCoverageTest(unittest.TestCase):
    def test_confirmed_disabled_unresolved_and_read_limit_are_distinct(self):
        anchor = 'binary_sensor.demo_zone'
        sensor = 'sensor.demo_lux'
        zone = dict(anchor_id=anchor, name='Demo', native_anchor_valid=True,
                    area_labels=[dict(status='confirmed')], status='bound',
                    unconfirmed_saved_references=0,
                    edges=[dict(target=sensor, role='Helligkeit', kind='confirmed_member')],
                    physical_inventory=dict(status='current', entities=[
                        dict(id=sensor, name='Lux', disabled=False, device_id=None, reading={},
                             relations=[dict(kind='native_membership')])]))
        def entry(eid, *, disabled=False, kind='native_membership'):
            return dict(entity_id=eid, object_type=eid.split('.')[0], disabled=disabled,
                        zone_links=[dict(anchor_id=anchor, kind=kind)])
        inventory = dict(items=[zone], native_objects=[
            entry('automation.demo', disabled=True), entry('scene.demo'),
            entry('script.unresolved', kind='unresolved_label_context')])
        snapshot = dict(entities=[dict(entity_id=eid,id=eid) for eid in (anchor,sensor)],
                        devices=[], states=[])
        def result():
            return project_galaxy(inventory, snapshot, '2026-01-01T10:00:00Z')['zones'][0]
        row = result()
        self.assertEqual(row['coverage']['status'], 'unresolved')
        self.assertEqual(row['rules'], [])
        self.assertEqual(row['scenes'], ['scene.demo'])
        self.assertEqual(row['coverage']['confirmed_native_object_count'], 2)
        self.assertTrue(row['native_assignments'][0]['disabled'])
        self.assertEqual(row['devices'][0]['entities'][0]['roles'][0]['role'], 'Helligkeit')
        inventory['native_objects'].pop()
        self.assertEqual(result()['coverage']['status'], 'current')
        inventory['native_objects_status'] = 'limit_exceeded'
        self.assertIsNone(result()['coverage']['confirmed_native_object_count'])

    def test_native_anchor_is_visible_without_granting_its_unconfirmed_members(self):
        anchor = 'binary_sensor.demo_zone'
        scope = dict(anchor_id=anchor, name='Demo', native_anchor_valid=True,
                     area_labels=[dict(status='other')], status='unbound')
        inventory = dict(items=[scope], native_objects=[dict(entity_id='automation.demo',
            object_type='automation', disabled=False, zone_links=[dict(anchor_id=anchor, kind='native_membership')])])
        snapshot = dict(entities=[dict(entity_id=anchor, id='stable-anchor')], devices=[],
                        states=[dict(entity_id=anchor, state='on', attributes={'private':'discarded'})])
        result = project_galaxy(inventory, snapshot, '2026-01-01T10:00:00Z')
        self.assertEqual(result['unverified_zone_count'], 0)
        zone, = result['zones']
        self.assertEqual(zone['coverage']['status'], 'anchor_only')
        self.assertIsNone(zone['coverage']['confirmed_native_object_count'])
        self.assertFalse(zone['rules'])
        self.assertEqual(zone['devices'][0]['entities'][0]['entity_id'], anchor)
        self.assertNotIn('private', repr(zone))

    def test_cross_zone_links_require_fixed_unambiguous_membership(self):
        from pilotsuite.core.brain_galaxy import cross_zone_references
        def zone(key, members, *, status='current'):
            return dict(key=key,name=key,coverage={'status':status},
                        devices=[{'entities':[{'entity_id':m} for m in members]}])
        galaxy = dict(source_status='current',zones=[zone('first',['light.a','light.shared']),
            zone('second',['light.b','light.shared','light.template']),
            zone('third',['light.unconfirmed'],status='anchor_only')])
        def ref(eid, form='fixed', resolution='registered'):
            return dict(id=eid,kind='entity',role='target',resolution=resolution,form=form)
        projection = {'steps':[{'references':[ref('light.a'),ref('light.b'),ref('light.shared'),
            ref('light.template','template_literal'),ref('light.unconfirmed'),ref('light.b',resolution='disabled')]}]}
        self.assertEqual(cross_zone_references(projection,galaxy,'first'),
                         [{'zone':'second','name':'second','role':'target'}])
        self.assertEqual(cross_zone_references(projection,dict(galaxy,source_status='unavailable'),'first'),[])

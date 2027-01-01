"""One existing PilotSuite, distinct simultaneous mobile and desktop readers."""
import unittest
try:
    from . import test_app_access as fixture
except ImportError:
    import test_app_access as fixture


class Sessions(unittest.TestCase):
    def setUp(self):
        self.case = fixture.AppAccess()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.call = self.case.request
        self.addCleanup(lambda: self.assertEqual(self.case.client.writes, []))

    def view(self, slot, **kw):
        snapshot = self.call('/snapshot', extra={'X-PilotSuite-Window': str(slot).zfill(32)}, **kw)
        self.assertEqual(snapshot['status'], 'supplied')
        return dict(ref=snapshot['layout_ref'], zone_id='ha-zone-'+'1'*32, label_id='Flur',
                    member_id='registry:'+'2'*32, entity_id='sensor.temp')

    def test_opaque_view_hint_stable_only_in_the_same_ingress_and_structure(self):
        zid = "ha-zone-" + "1"*32
        def hint(**kw):
            value = self.call("/snapshot",**kw)
            key = value["view_keys"][zid]
            self.assertRegex(key, "^[0-9a-f]{64}$")
            self.assertNotEqual(key, value["layout_ref"])
            return key
        initial = hint()
        self.assertEqual(initial, hint())
        self.assertNotEqual(initial, hint(scope="/api/hassio_ingress/other"))
        self.case.app.events._invalidate()
        self.assertNotEqual(initial, hint())

    def test_pane_position_bound_to_local_identity_even_with_equal_count(self):
        zid = 'ha-zone-' + '1'*32
        def key():
            return self.call('/snapshot')['view_keys'][zid]
        home = self.case.client.home
        entry = next(item for item in home['entities'] if item['entity_id'] == 'sensor.temp')
        initial = key()
        home['entities'].reverse()
        self.assertEqual(initial, key())
        entry['id'] = 'e'*32
        self.assertNotEqual(initial, key())

    def test_draft_hint_follows_only_the_same_document_and_actor_after_creation(self):
        def hint(n=1, **kw):
            value = self.call('/snapshot', extra={'X-PilotSuite-Window': str(n).zfill(32)}, **kw)
            self.assertRegex(value['draft_scope'], '^[0-9a-f]{64}$')
            self.assertNotEqual(value['draft_scope'], value['layout_ref'])
            return value['draft_scope']
        self.assertNotIn('draft_scope', self.call('/snapshot'))
        old = hint()
        self.case.app.events._invalidate()
        self.assertEqual(old, hint())
        self.assertNotEqual(old, hint(2))
        self.assertNotEqual(old, hint(scope='/api/hassio_ingress/other'))
        self.case.client.users[0]['id'] = '8'*32
        self.assertNotEqual(old, hint(user='8'*32))

    def test_scene_source_filter_gets_no_group_members_or_raw_platform(self):
        home = self.case.client.home
        for index, platform in [('4', 'group'), ('5', 'ordinary')]:
            eid = 'light.lamp_' + index
            home['entities'].append(dict(id=index*32, entity_id=eid, platform=platform, labels=['Flur'],
                                         hidden_by=None, disabled_by=None))
            home['states'].append(dict(entity_id=eid, state='on', attributes={'entity_id': ['light.other']}))
        rows = self.call('/snapshot')['rows']
        entities = {e['entity_id']: e for e in rows['entities']}
        self.assertEqual(entities['light.lamp_4'].get('value_origin'), 'group')
        self.assertNotIn('value_origin', entities['light.lamp_5'])
        self.assertNotIn('platform', entities['light.lamp_4'])
        self.assertNotIn('light.other', str(rows))

    def test_mobile_and_web_can_read_the_same_zone_independently(self):
        phone, tablet, web = map(self.view, (1, 2, 3))
        self.assertEqual(len({phone['ref'],tablet['ref'],web['ref']}), 3)
        for selection in (phone, tablet, web):
            self.assertEqual(self.call('/history', selection)['status'], 'history')

    def test_refresh_replaces_only_this_window_and_never_grants_new_identity(self):
        before, other, fresh = map(self.view, (1, 2, 1))
        self.assertEqual(self.call('/history', before)['status'], 'selection_expired')
        self.assertEqual(self.call('/history', other)['status'], 'history')
        self.assertEqual(self.call('/history', fresh)['status'], 'history')
        self.assertEqual(self.call('/history', other,scope='/api/hassio_ingress/other')['status'], 'selection_expired')
        self.case.client.home['entities'][1]['id']='b'*32
        self.assertEqual(self.call('/history', other)['status'], 'selection_expired')

    def test_bound_and_actor_loss(self):
        views=[self.view(i) for i in range(10)]
        self.assertEqual(self.call('/history',views[0])['status'],'selection_expired')
        self.assertEqual(self.call('/history',views[-2])['status'],'history')
        self.case.client.users.clear()
        self.assertEqual(self.call('/history',views[-2])['status'],'admin_required')

    def test_scope_and_structure_change_retire_previous_reads(self):
        phone=self.view(1)
        self.view(2)
        self.case.app.events._invalidate()
        self.assertEqual(self.call('/history',phone)['status'],'selection_expired')
        self.assertEqual(self.call('/snapshot',extra={'X-PilotSuite-Window':'bogus'})['status'],'invalid_request')

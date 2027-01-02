"""Synthetic zone-rule target review. Native HA configuration and actions are mocked."""
from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch
from tests.new_domain import test_app_access as stock
import ha_gateway
from ha_rules import scene_config_request as config_reader

class ScopedSceneReview(TestCase):
    def setUp(self):
        sim=stock.RuleTests();sim.setUp()
        self.sim=sim;self.addCleanup(sim.doCleanups)
        self.call=sim.call
        raw=self.raw=sim.client.home
        self.scene=next(s for s in raw['states'] if s['entity_id']=='scene.evening')
        self.reg=next(s for s in raw['entities'] if s['entity_id']=='scene.evening')
        self.reg.update(platform='homeassistant',unique_id='fictional_scene')
        self.scene['attributes'].update(id='fictional_scene',entity_id=['light.wall'])
        self.cfg={'id':'fictional_scene','name':'Private scene config','entities':{'light.wall':{'state':'on','brightness':30}}}
        self.enterContext(patch('ha_rules.scene_config_request',side_effect=lambda key,uid:deepcopy(self.cfg),create=True))
        self.raw['entities'].append(dict(id='e'*32,entity_id='light.side',labels=['z01'],area_id='z01',platform='fixture',disabled_by=None,hidden_by=None))
        self.raw['states'].append(dict(entity_id='light.side',state='off',attributes={}))
        self.spec=dict(sim.spec,ref=self.call('/snapshot')['layout_ref'])
    def plan(self):
        draft=self.call('/rule-preview',self.spec)
        self.assertEqual(draft['status'],'rule_preview',draft)
        self.assertNotIn('Private scene config',str(draft))
        return draft
    def test_scope_and_same_native_id_but_changed_color(self):
        d=self.plan()
        self.assertEqual(d['target_review']['members'],['light.wall'])
        self.cfg['entities']['light.wall']['brightness']=200
        self.assertEqual(self.call('/rule-create',{'ticket':d['ticket']})['status'],'expired')
        self.assertEqual(self.sim.posts,[])
    def test_membership_changed_or_became_opaque(self):
        for attr in (['light.side'],[]):
            with self.subTest(attr=attr):
                self.scene['attributes']['entity_id']=['light.wall']
                d=self.plan()
                self.scene['attributes']['entity_id']=attr
                self.assertNotEqual(self.call('/rule-create',{'ticket':d['ticket']})['status'],'rule_created')
                self.assertEqual(self.sim.posts,[])
    def test_other_room_receives_relevant_label(self):
        d=self.plan()
        next(s for s in self.raw['entities'] if s['entity_id']=='light.side')['labels'].append('z00')
        self.assertEqual(self.call('/rule-create',{'ticket':d['ticket']})['status'],'expired')
        self.assertEqual(self.sim.posts,[])
    def test_unrelated_label_keeps_preview_valid(self):
        d=self.plan()
        next(s for s in self.raw['entities'] if s['entity_id']=='light.side')['labels'].append('z02')
        self.assertEqual(self.call('/rule-create',{'ticket':d['ticket']})['status'],'rule_created')
        self.assertEqual(len(self.sim.posts),1)
    def test_foreign_scene_original_command_unchanged(self):
        d=self.sim.access.preview()
        self.cfg=None
        self.scene['attributes'].pop('entity_id')
        self.assertEqual(self.call('/execute',d)['status'],'completed')
        self.assertEqual(len(self.sim.client.writes),1)
    def test_opaque_scene_cannot_be_qualified_by_label(self):
        self.cfg=None
        self.assertNotEqual(self.call('/rule-preview',self.spec)['status'],'rule_preview')
        self.assertEqual(self.sim.posts,[])
    def test_group_contents_rechecked_even_at_same_size(self):
        wall=next(r for r in self.raw['entities'] if r['entity_id']=='light.wall')
        wall['platform']='group'
        for i in range(2):
            eid='light.local'+str(i)
            self.raw['entities'].append(dict(id=str(7+i)*32,entity_id=eid,labels=['z00'],area_id='z00',platform='fixture',disabled_by=None,hidden_by=None))
            self.raw['states'].append(dict(entity_id=eid,state='on',attributes={}))
        attrs=next(r for r in self.raw['states'] if r['entity_id']=='light.wall')['attributes']
        attrs['entity_id']=['light.local0']
        self.spec['ref']=self.call('/snapshot')['layout_ref']
        d=self.plan()
        self.assertEqual(d['target_review']['members'],['light.local0'])
        attrs['entity_id']=['light.local1']
        self.assertEqual(self.call('/rule-create',{'ticket':d['ticket']})['status'],'expired')
        self.assertEqual(self.sim.posts,[])
    def test_scene_apply_is_not_proven_complete(self):
        p=ha_gateway.configured_flow({'id':'test','triggers':[{'trigger':'state','entity_id':'binary_sensor.p0'}],'actions':[{'action':'scene.apply','data':{'entities':{'light.wall':{'state':'on','brightness':144}}}}]}, {'binary_sensor.p0','light.wall'})
        self.assertTrue(p['partial'])


    def test_native_config_api_is_read_only(self):
        from unittest.mock import Mock
        # The test double exposes the unpatched read helper for this one case.
        actual = config_reader
        response = Mock(status=200)
        response.read.return_value = b'{"id":"fixture","entities":{"light.fixture":{"state":"on"}}}'
        with patch("ha_rules.HTTPConnection") as factory:
            conn=factory.return_value
            conn.getresponse.return_value=response
            self.assertEqual(actual("synthetic","fixture")["id"],"fixture")
            conn.request.assert_called_once_with("GET","/core/api/config/scene/config/fixture",
                                                headers={"Authorization":"Bearer synthetic"})
            response.read.assert_called_once_with(65537)
            conn.close.assert_called_once()
            response.status=404
            self.assertIsNone(actual("synthetic","fixture"))
    def test_new_scene_config_members_must_match_native_roster(self):
        self.cfg["entities"]={"light.side":{"state":"on"}}
        self.assertEqual(self.call('/rule-preview',self.spec)['status'],'scene_target_review_required')
        self.assertEqual(self.sim.posts,[])

    def test_scoped_group_rule_uses_same_member_proof(self):
        wall=next(r for r in self.raw['entities'] if r['entity_id']=='light.wall')
        wall['platform']='group'
        self.raw['entities'].append(dict(id='d'*32,entity_id='light.local',labels=['z00'],area_id='z00',platform='fixture',disabled_by=None,hidden_by=None))
        self.raw['states'].append(dict(entity_id='light.local',state='on',attributes={}))
        attrs=next(r for r in self.raw['states'] if r['entity_id']=='light.wall')['attributes']
        attrs['entity_id']=['light.local']
        self.spec.update(target='light.wall',action='light.turn_on',ref=self.call('/snapshot')['layout_ref'])
        d=self.plan()
        self.assertEqual(d['target_review'],dict(kind='group',members=['light.local'],effects_complete=False))
        attrs['entity_id']=['light.side']
        self.assertNotEqual(self.call('/rule-create',{'ticket':d['ticket']})['status'],'rule_created')
        self.assertEqual(self.sim.posts,[])

    def test_native_aggregate_marks_do_not_qualify_as_single_lights(self):
        wall=next(r for r in self.raw['entities'] if r['entity_id']=='light.wall')
        wall['platform']='hue'
        attrs=next(r for r in self.raw['states'] if r['entity_id']=='light.wall')['attributes']
        direct=dict(self.spec,target='light.wall',action='light.turn_on',ref=self.call('/snapshot')['layout_ref'])
        for spec in (direct,dict(self.spec,ref=direct['ref'])):
            for marker in (dict(is_hue_group=True),dict(group_entities=['light.side']),dict(group_entities=[])):
                with self.subTest(target=spec['target'],aggregate=marker), patch.dict(attrs,marker):
                    self.assertEqual(self.call('/rule-preview',spec)['status'],'scene_target_review_required')
        self.assertEqual(self.sim.posts,[])

    def test_hue_leaf_becoming_an_aggregate_invalidates_scene_ticket(self):
        wall=next(r for r in self.raw['entities'] if r['entity_id']=='light.wall')
        wall['platform']='hue'
        attrs=next(r for r in self.raw['states'] if r['entity_id']=='light.wall')['attributes']
        attrs.update(is_hue_group=False)
        self.spec['ref']=self.call('/snapshot')['layout_ref']
        d=self.plan()
        self.assertEqual(d['target_review']['members'],['light.wall'])
        attrs.update(is_hue_group=True,group_entities=['light.side'])
        self.assertNotEqual(self.call('/rule-create',{'ticket':d['ticket']})['status'],'rule_created')
        self.assertEqual(self.sim.posts,[])

    def test_declared_group_with_contradictory_rosters_is_held(self):
        wall=next(r for r in self.raw['entities'] if r['entity_id']=='light.wall')
        wall['platform']='group'
        self.raw['entities'].append(dict(id='d'*32,entity_id='light.local',labels=['z00'],area_id='z00',platform='fixture',disabled_by=None,hidden_by=None))
        self.raw['states'].append(dict(entity_id='light.local',state='on',attributes={}))
        attrs=next(r for r in self.raw['states'] if r['entity_id']=='light.wall')['attributes']
        attrs.update(entity_id=['light.local'],group_entities=['light.local'])
        self.spec.update(target='light.wall',action='light.turn_on',ref=self.call('/snapshot')['layout_ref'])
        d=self.plan()
        self.assertEqual(d['target_review']['members'],['light.local'])
        attrs['group_entities']=['light.side']
        self.assertNotEqual(self.call('/rule-create',{'ticket':d['ticket']})['status'],'rule_created')
        self.assertEqual(self.sim.posts,[])

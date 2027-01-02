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


class SelectedLightTargets(TestCase):
    def setUp(self):
        sim=stock.RuleTests();sim.setUp()
        self.sim=sim;self.addCleanup(sim.doCleanups)
        self.call=sim.call
        raw=self.raw=sim.client.home
        self.group="light.wall"
        self.ids=["light.chosen_a","light.chosen_b","light.third"]
        for n,eid in enumerate(self.ids,1801):
            raw["entities"].append(dict(id=f"{n:032x}",entity_id=eid,platform="hue",unique_id=f"leaf-{n}",
                 labels=["z00"],disabled_by=None,hidden_by=None,area_id="z00"))
            raw["states"].append(dict(entity_id=eid,state="on",attributes={"is_hue_group":False}))
        self.rows={r["entity_id"]:r for r in raw["entities"]}
        self.states={r["entity_id"]:r for r in raw["states"]}
        self.rows[self.group].update(platform="group",unique_id="native-group")
        self.attrs=self.states[self.group]["attributes"]
        self.attrs.update(entity_id=self.ids[:2])
        self.fields=dict(sim.spec,ref=self.call("/snapshot")["layout_ref"],target=self.group,action="light.turn_on",
                         light_targets=[self.reference(eid) for eid in self.ids[:2]])

    def reference(self,id):
        return dict(entity_id=id,member_id="registry:"+self.rows[id]["id"])

    def preview(self,**changes):
        return self.call("/rule-preview",dict(self.fields,**changes))

    def test_exact_membership_new_rule_once_and_no_expanded_native_command(self):
        for direction,action in (("entered","light.turn_on"),("left","light.turn_off")):
            reply=self.preview(when=direction,action=action)
            self.assertEqual(reply["status"],"rule_preview",reply)
            self.assertNotIn("_selected_light_stamp",reply)
            self.assertEqual(reply["light_targets"],self.fields["light_targets"])
            self.assertEqual(reply["target_review"]["members"],self.ids[:2])
            self.assertEqual(reply["definition"]["actions"][0]["target"],{"entity_id":self.group})
            self.assertEqual(reply["definition"]["actions"][0]["action"],action)
        self.assertEqual(self.sim.posts,[])
        result=self.call("/rule-create",dict(ticket=reply["ticket"]))
        self.assertEqual(result["status"],"rule_created",result)
        self.assertEqual(self.call("/rule-create",dict(ticket=reply["ticket"]))["status"],"expired")
        self.assertEqual(len(self.sim.posts),1)
        self.assertEqual(self.sim.client.writes,[])

    def test_roster_already_changed_before_preview_and_later_changed_protect_selection(self):
        self.attrs["entity_id"]=[self.ids[0],self.ids[2]]
        self.assertNotEqual(self.preview()["status"],"rule_preview")
        self.attrs["entity_id"]=self.ids[:2]
        ticket=self.preview()
        self.assertEqual(ticket["status"],"rule_preview")
        self.attrs["entity_id"]=[self.ids[1],self.ids[2]]
        self.assertNotEqual(self.call("/rule-create",dict(ticket=ticket["ticket"]))["status"],"rule_created")
        self.assertEqual(self.sim.posts,[])

    def test_nonleaf_unavailable_shared_and_stale_identity_rejected(self):
        from unittest.mock import patch
        a=self.ids[0]
        cases=[
            (self.rows[a],dict(platform="template")),(self.rows[a],dict(id="a"*32)),
            (self.rows[a],dict(labels=["z00","z01"])),(self.states[a],dict(state="unavailable")),
            (self.states[a]["attributes"],dict(restored=True)),(self.states[a]["attributes"],dict(is_hue_group=True)),
            (self.attrs,dict(group_entities=self.ids[1:]))
        ]
        for row,change in cases:
            with self.subTest(change=change), patch.dict(row,change):
                self.assertNotEqual(self.preview()["status"],"rule_preview")
        for overrides in (dict(light_targets=[self.reference(self.ids[0])]*2),
                          dict(light_targets=[self.reference(self.group)]),
                          dict(light_targets=[dict(self.reference(a),member_id="registry:"+"8"*32)]),
                          dict(when="entered",action="light.turn_off"),dict(presence_source="binary_sensor.other")):
            self.assertNotEqual(self.preview(**overrides)["status"],"rule_preview")
        self.assertEqual(self.sim.posts,[])

    def test_single_leaf_only_never_group_inferred(self):
        a,b=self.ids[:2]
        reply=self.preview(target=a,light_targets=[self.reference(a)])
        self.assertEqual(reply["status"],"rule_preview",reply)
        self.assertEqual(reply["light_targets"],[self.reference(a)])
        self.assertNotIn("target_review",reply)
        self.assertNotEqual(self.preview(target=a,light_targets=[self.reference(b)])["status"],"rule_preview")
        self.assertEqual(self.sim.posts,[])

    def test_group_changes_after_native_write_receipt_not_issued(self):
        import ha_rules
        from unittest.mock import patch
        d=self.preview()
        self.assertEqual(d["status"],"rule_preview")
        original=ha_rules.config_request.side_effect
        def during(key,uid,config=None):
            value=original(key,uid,config)
            if config is not None:self.attrs["entity_id"]=[self.ids[0],self.ids[2]]
            return value
        with patch("ha_rules.config_request",side_effect=during):
            result=self.call("/rule-create",dict(ticket=d["ticket"]))
        self.assertEqual(result["status"],"rule_saved_unverified")
        self.assertFalse((self.sim.access.app.rules.directory/d["rule_id"]).exists())
        self.assertEqual(self.call("/rule-create",dict(ticket=d["ticket"]))["status"],"expired")
        self.assertEqual(len(self.sim.posts),1)

    def test_existing_owned_target_and_direction_keep_same_uid_and_readback(self):
        from unittest.mock import patch
        d=self.preview()
        self.assertEqual(d["status"],"rule_preview")
        self.assertEqual(self.call("/rule-create",dict(ticket=d["ticket"]))["status"],"rule_created")
        old=deepcopy(self.sim.db[d["rule_id"]])
        snap=self.call("/snapshot")
        e=dict(entity_id="automation.fresh",revision=snap["rows"]["programs"]["automation.fresh"]["revision"])
        self.fields.update(edit=e,ref=snap["layout_ref"],minutes=8)
        self.assertNotEqual(self.preview(action="light.turn_off")["status"],"rule_preview")
        self.assertNotEqual(self.preview(target=self.ids[0],light_targets=[self.reference(self.ids[0])])["status"],"rule_preview")
        edited=self.preview()
        self.assertEqual(edited["status"],"rule_preview",edited)
        self.assertEqual(edited["rule_id"],d["rule_id"])
        self.assertEqual(edited["definition"]["actions"],old["actions"])
        posts=[]
        def save(key,uid,config=None):
            if config is not None:
                posts.append(uid);self.sim.db[uid]=self.sim.client.rules["automation.fresh"]=dict(config,id=uid)
            return self.sim.db[uid]
        with patch("ha_rules.config_request",side_effect=save):
            self.assertEqual(self.call("/rule-create",dict(ticket=edited["ticket"],edit=True))["status"],"rule_updated")
        self.assertEqual(posts,[d["rule_id"]])
        self.assertEqual(self.sim.db[d["rule_id"]]["actions"],old["actions"])
        self.assertEqual(self.sim.db[d["rule_id"]]["triggers"][0]["for"]["minutes"],8)

    def _create_and_replace(self):
        initial=self.preview()
        self.assertEqual(initial["status"],"rule_preview",initial)
        self.assertEqual(self.call("/rule-create",dict(ticket=initial["ticket"]))["status"],"rule_created")
        uid=initial["rule_id"]
        old=deepcopy(self.sim.db[uid])
        snap=self.call("/snapshot")
        fields=dict(self.fields,ref=snap["layout_ref"],
                    edit=dict(entity_id="automation.fresh",revision=snap["rows"]["programs"]["automation.fresh"]["revision"]),
                    target=self.ids[2],light_targets=[self.reference(self.ids[2])],
                    replace_light_target=dict(self.reference(self.group),light_targets=self.fields["light_targets"]))
        return uid,old,fields

    def _record_edit(self,posts,after_write=lambda:None):
        def save(key,uid,config=None):
            if config is not None:
                posts.append(uid)
                self.sim.db[uid]=self.sim.client.rules["automation.fresh"]=dict(config,id=uid)
                after_write()
            return self.sim.db[uid]
        return patch("ha_rules.config_request",side_effect=save)

    def test_explicit_target_replacement_and_return_keep_document_identity(self):
        uid,old,fields=self._create_and_replace()
        ordinary=dict(fields)
        ordinary.pop("replace_light_target")
        self.assertNotEqual(self.call("/rule-preview",ordinary)["status"],"rule_preview")
        self.assertNotEqual(self.call("/rule-preview",dict(fields,minutes=1))["status"],"rule_preview")
        overlap=dict(fields,target=self.ids[0],light_targets=[self.reference(self.ids[0])])
        self.assertNotEqual(self.call("/rule-preview",overlap)["status"],"rule_preview")
        reply=self.call("/rule-preview",fields)
        self.assertEqual(reply["status"],"rule_preview",reply)
        self.assertEqual(reply["rule_id"],uid)
        self.assertEqual(reply["replace_light_target"],fields["replace_light_target"])
        self.assertNotIn("_replace_rule_census",reply)
        self.assertNotIn("_replace_light_stamp",reply)
        expected=deepcopy(old)
        expected["actions"][0]["target"]={"entity_id":self.ids[2]}
        posts=[]
        with self._record_edit(posts):
            outcome=self.call("/rule-create",dict(ticket=reply["ticket"],edit=True))
        self.assertEqual(outcome["status"],"rule_updated",outcome)
        self.assertEqual(posts,[uid])
        self.assertEqual(self.sim.db[uid],expected)
        snap=self.call("/snapshot")
        back=dict(fields,ref=snap["layout_ref"],target=self.group,light_targets=self.fields["light_targets"],
                  edit=dict(entity_id="automation.fresh",revision=snap["rows"]["programs"]["automation.fresh"]["revision"]),
                  replace_light_target=dict(self.reference(self.ids[2]),light_targets=[self.reference(self.ids[2])]))
        reply=self.call("/rule-preview",back)
        self.assertEqual(reply["status"],"rule_preview",reply)
        with self._record_edit(posts):
            outcome=self.call("/rule-create",dict(ticket=reply["ticket"],edit=True))
        self.assertEqual(outcome["status"],"rule_updated",outcome)
        self.assertEqual(posts,[uid,uid])
        self.assertEqual(self.sim.db[uid],old)
        self.assertEqual(len(self.sim.posts),1)
        self.assertEqual(self.sim.client.writes,[])

    def test_replacement_drift_before_confirmation_and_after_save(self):
        uid,old,fields=self._create_and_replace()
        reply=self.call("/rule-preview",fields)
        self.assertEqual(reply["status"],"rule_preview",reply)
        self.attrs["entity_id"]=[self.ids[0],self.ids[2]]
        posts=[]
        with self._record_edit(posts):
            outcome=self.call("/rule-create",dict(ticket=reply["ticket"],edit=True))
        self.assertNotEqual(outcome["status"],"rule_updated",outcome)
        self.assertEqual(posts,[])
        self.assertEqual(self.sim.db[uid],old)
        self.attrs["entity_id"]=self.ids[:2]
        reply=self.call("/rule-preview",fields)
        self.assertEqual(reply["status"],"rule_preview",reply)
        receipt=self.sim.access.app.rules.directory/uid
        before=receipt.read_bytes()
        with self._record_edit(posts,lambda:self.attrs.update(entity_id=[self.ids[0],self.ids[2]])):
            outcome=self.call("/rule-create",dict(ticket=reply["ticket"],edit=True))
        self.assertEqual(outcome["status"],"rule_uncertain",outcome)
        self.assertEqual(posts,[uid])
        self.assertEqual(receipt.read_bytes(),before)
        self.assertEqual(self.call("/rule-create",dict(ticket=reply["ticket"],edit=True))["status"],"expired")
        self.assertEqual(self.sim.client.writes,[])

    def test_existing_target_editor_after_replacement_uses_same_owned_uid(self):
        uid,old,fields=self._create_and_replace()
        reply=self.call("/rule-preview",fields)
        self.assertEqual(reply["status"],"rule_preview",reply)
        posts=[]
        with self._record_edit(posts):
            outcome=self.call("/rule-create",dict(ticket=reply["ticket"],edit=True))
        self.assertEqual(outcome["status"],"rule_updated",outcome)
        snap=self.call("/snapshot")
        ordinary=dict(fields,ref=snap["layout_ref"],minutes=8,
                      edit=dict(entity_id="automation.fresh",revision=snap["rows"]["programs"]["automation.fresh"]["revision"]))
        ordinary.pop("replace_light_target")
        reply=self.call("/rule-preview",ordinary)
        self.assertEqual(reply["status"],"rule_preview",reply)
        self.assertEqual(reply["rule_id"],uid)
        with self._record_edit(posts):
            outcome=self.call("/rule-create",dict(ticket=reply["ticket"],edit=True))
        self.assertEqual(outcome["status"],"rule_updated",outcome)
        self.assertEqual(self.sim.db[uid]["actions"][0]["target"],{"entity_id":self.ids[2]})
        self.assertEqual(self.sim.db[uid]["triggers"][0]["for"]["minutes"],8)
        self.assertEqual(posts,[uid,uid])
        self.assertEqual(len(self.sim.posts),1)
        self.assertEqual(self.sim.client.writes,[])

    def test_native_target_identity_since_same_snapshot_is_not_just_member_id(self):
        uid,old,fields=self._create_and_replace()
        self.assertNotIn("_rule_light_identities",self.call("/snapshot")["rows"])
        # Snapshot deliberately refreshed only before the request. The
        # retained member and entity IDs cannot authorize a replacement
        # native object after that read.
        snap=self.call("/snapshot")
        fields["ref"]=snap["layout_ref"]
        for eid in (self.group,*self.ids):
            with self.subTest(eid=eid),patch.dict(self.rows[eid],unique_id="replacement-fixture"):
                self.assertNotEqual(self.call("/rule-preview",fields)["status"],"rule_preview")
        self.assertEqual(self.call("/rule-preview",fields)["status"],"rule_preview")
        self.assertEqual(self.sim.db[uid],old)
        self.assertEqual(len(self.sim.posts),1)

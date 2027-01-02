"""Owner-only, exact native fixed-timer configuration path. Fictional fixtures."""
import unittest
from copy import deepcopy
from unittest.mock import patch
import json

import ha_gateway as gw
import ha_insights as report
from tests.new_domain import test_app_access as app_fixture

ZONE='ha-zone-'+'1'*32
TAG='Flur'
SOURCE='binary_sensor.contact'
TIMER='timer.grace'
RULE='automation.fixed'
RIVAL='automation.rival'
MARKER='habitus_zone'

def mid(n):return 'registry:'+f'{n:032x}'

def definition(uid='fixed-native',source=SOURCE,timer=TIMER):
    return {'id':uid,'alias':'do not expose this description','mode':'restart',
            'triggers':[{'trigger':'state','entity_id':[source],'to':'off','id':'away'},
                        {'platform':'state','entity_id':source,'to':'on','id':'seen'}],
            'conditions':[],
            'actions':[{'choose':[{'conditions':[{'condition':'trigger','id':['seen']}],
                                    'sequence':[{'action':'timer.cancel','target':{'entity_id':timer}}]},
                                  {'conditions':[{'condition':'trigger','id':'away'}],
                                   'sequence':[{'service':'timer.start','target':{'entity_id':[timer]}}]}]}]}

class FixedTimer(unittest.TestCase):
    def setUp(self):
        self.case=app_fixture.AppAccess();self.case.setUp();self.addCleanup(self.case.doCleanups)
        self.client=self.case.client;self.home=self.client.home
        self.addCleanup(lambda:self.assertEqual(self.client.writes,[]))
        self.home['entities'][0].update(platform='template',unique_id='anchor-native')
        self.home['areas'][0]['labels']=[TAG]
        self.home['devices']=[dict(id='d'*32,name='Contact',labels=[],area_id='test',identifiers=[['zha','fictional-device']])]
        self.add(SOURCE,4,'zha','contact-native','off',{'device_class':'door'},device_id='d'*32)
        self.add(TIMER,5,'timer','timer-native','idle',{'duration':'0:07:03'})
        self.add(RULE,6,'automation','fixed-native','on',{'id':'fixed-native'})
        self.client.rules[RULE]=definition()
    def add(self,eid,n,platform,uid,state,attrs,**extra):
        self.home['entities'].append(dict(entity_id=eid,id=f'{n:032x}',platform=platform,unique_id=uid,labels=[TAG],
            hidden_by=None,disabled_by=None,area_id='test',created_at=0,modified_at=0,**extra))
        self.home['states'].append(dict(entity_id=eid,state=state,attributes=attrs))
    def entry(self,eid):return next(r for r in self.home['entities'] if r['entity_id']==eid)
    def state(self,eid):return next(r for r in self.home['states'] if r['entity_id']==eid)
    def snapshot(self):
        self.snap=self.case.request('/snapshot')
        self.assertEqual(self.snap['status'],'supplied')
        self.assertNotIn('_fixed_timer_paths',json.dumps(self.snap))
        return self.snap['rows'].get('programs',{}).get(RULE,{}).get('fixed_timer_path')
    def mount(self):
        path=self.snapshot();self.assertIsNotNone(path,self.snap['rows'].get('programs'))
        self.payload=dict(mode='fixed-timer-review',ref=self.snap['layout_ref'],zone_id=ZONE,label_id=TAG,
                          member_id=mid(6),entity_id=RULE,revision=path['revision'])
        return path
    def read(self,**changes):
        return self.case.request('/zone-services',self.payload|changes)
    def command_ids(self):
        return [r['entity_id'] for r in self.client.commands if r['type']=='automation/config']
    def rival(self,active='on',action=None):
        self.add(RIVAL,7,'automation','rival-native',active,{'id':'rival-native'})
        self.client.rules[RIVAL]={'id':'rival-native','mode':'single','triggers':[],'actions':
            [{'action':'timer.start','target':{'entity_id':TIMER}}] if action is None else action}
    def test_owner_snapshot_exact_boolean_branch_and_review_no_history_or_write(self):
        path=self.mount()
        self.assertEqual(path,dict(zone_id=ZONE,label_id=TAG,revision=gw.digest(self.client.rules[RULE]),
            source={'entity_id':SOURCE,'member_id':mid(4)},timer={'entity_id':TIMER,'member_id':mid(5)},
            branches={'on':'timer.cancel','off':'timer.start'},timer_state='idle',idle_duration_seconds=423,
            status='configured_partial',all_writers_proven=False,write_supported=False))
        self.assertEqual(self.command_ids(),[RULE])
        self.assertEqual(self.read(),dict(status='fixed_timer_review',zone_id=ZONE,label_id=TAG,path=path))
        self.assertEqual(self.command_ids(),[RULE,RULE,RULE])
        self.assertFalse(any(c['type'].startswith('history/') for c in self.client.commands))
        self.assertNotIn('fixed-native',json.dumps(path));self.assertNotIn('fictional-device',json.dumps(path))
    def test_reorder_rename_and_singleton_literal_preserve_semantics_at_new_snapshot(self):
        cfg=self.client.rules[RULE];cfg['triggers'].reverse();cfg['actions'][0]['choose'].reverse()
        cfg['alias']='another arbitrary name'
        cfg['triggers'][0]['id']='renamed'
        cfg['actions'][0]['choose'][1]['conditions'][0]['id']='renamed'
        self.assertEqual(self.mount()['branches'],{'on':'timer.cancel','off':'timer.start'})
    def test_native_idle_current_seconds_only_no_active_default_or_uncertain_duration(self):
        row=self.state(TIMER)
        for state,attrs,actual,value in [
            ('idle',{'duration':'0:00:30'},'idle',30),
            ('idle',{'duration':'0:00:00'},'idle',None),
            ('idle',{'duration':90},'idle',None),
            ('idle',{'duration':'0:00:30','remaining':'0:00:15'},'idle',None),
            ('idle',{'duration':'0:00:30','finishes_at':'2027-01-02T00:10:00Z'},'idle',None),
            ('active',{'duration':'0:03:00','finishes_at':'2027-01-02T00:10:00Z'},'active',None),
            ('paused',{'duration':'0:03:00','remaining':'0:02:00'},'paused',None),
            ('unavailable',{'duration':'0:03:00'},'unavailable',None),
            ('unknown',{'duration':'0:03:00'},'unknown',None),
            ('idle',{'duration':'0:03:00','restored':True},'unknown',None),
            ('idle',{'duration':'0:03:00','assumed_state':True},'unknown',None),
            ('idle',{'duration':'9999999:00:00'},'idle',None)]:
            row.update(state=state,attributes=attrs)
            with self.subTest(state=state,attrs=attrs):
                path=self.mount();self.assertEqual((path['timer_state'],path['idle_duration_seconds']),(actual,value))
                self.assertEqual(self.read()['path'],path)
    def test_owner_withdrawal_and_wrong_scope_denial_before_config_read(self):
        self.mount()
        for change in (dict(zone_id='other'),dict(label_id='other'),dict(member_id=mid(4)),
                       dict(entity_id=RIVAL),dict(revision='a'*64),dict(ref='other'),dict(extra=True)):
            before=self.command_ids()
            self.assertIn(self.read(**change)['status'],('selection_expired','invalid_request'))
            self.assertEqual(self.command_ids(),before)
        self.client.users[0].update(is_owner=False,group_ids=['system-admin'])
        self.assertNotEqual(self.read()['status'],'fixed_timer_review')
        self.assertIsNone(self.snapshot())
    def test_native_identity_changes_before_read_and_during_read_rejected(self):
        self.mount();original=self.entry(SOURCE)['unique_id']
        self.entry(SOURCE)['unique_id']='different'
        before=self.command_ids();self.assertEqual(self.read()['status'],'selection_expired')
        self.assertEqual(self.command_ids(),before)
        self.entry(SOURCE)['unique_id']=original
        self.mount();send=self.client.send
        def drift(raw):
            obj=json.loads(raw);send(raw)
            if obj['type']=='automation/config':
                self.home['devices'][0]['identifiers']=[['zha','replaced-device']]
        self.client.send=drift
        self.assertEqual(self.read()['status'],'selection_expired')
    def test_changed_native_rule_revision_or_new_active_local_rival_stops(self):
        self.mount();self.client.rules[RULE]['description']='new'
        self.assertEqual(self.read()['status'],'selection_expired')
        self.mount();self.rival(active='off')
        self.assertEqual(self.read()['status'],'fixed_timer_review')
        self.state(RIVAL)['state']='on'
        self.assertEqual(self.read()['status'],'selection_expired')
        self.assertIsNone(self.snapshot())
    def test_rival_or_missing_local_config_blocks_but_other_literal_timer_is_not_rival(self):
        self.rival(action=[{'choose':[{'conditions':[],'sequence':[{'action':'timer.change','target':{'entity_id':TIMER},'data':{'duration':-1}}]}]}])
        self.assertIsNone(self.snapshot())
        self.client.rules[RIVAL]['actions']=[{'action':'timer.start','target':{'entity_id':'timer.other'}}]
        self.mount()
        self.client.rules[RIVAL]['actions']=[{'action':'timer.start','target':{'area_id':'test'}}]
        self.assertEqual(self.read()['status'],'selection_expired');self.assertIsNone(self.snapshot())
        self.client.rules.pop(RIVAL)
        self.assertIsNone(self.snapshot())
    def test_snapshot_identity_drift_while_reading_definition_withdraws_projection(self):
        send=self.client.send
        def drift(raw):
            obj=json.loads(raw);send(raw)
            if obj['type']=='automation/config':self.entry(TIMER)['unique_id']='changed'
        self.client.send=drift
        self.assertIsNone(self.snapshot())
    def test_direct_tag_binding_and_derived_source_never_admitted(self):
        original=deepcopy(self.entry(SOURCE))
        for mut in (
            lambda r:r.update(platform='template'),
            lambda r:r.update(device_id=None),
            lambda r:r.update(labels=[]),
            lambda r:r.update(unique_id=''),
            lambda r:r.update(hidden_by='user')):
            r=self.entry(SOURCE);r.clear();r.update(deepcopy(original));mut(r)
            with self.subTest(registry=r):self.assertIsNone(self.snapshot())
        r=self.entry(SOURCE);r.clear();r.update(original)
        self.state(SOURCE)['attributes']['group_entities']=['binary_sensor.other']
        self.assertIsNone(self.snapshot())
        self.state(SOURCE)['attributes'].pop('group_entities')
        self.entry(TIMER)['device_id']='d'*32
        self.assertIsNone(self.snapshot())
    def test_device_label_only_and_owner_withdrawal_during_snapshot(self):
        self.home['devices'][0]['labels']=[TAG]
        self.entry(SOURCE)['labels']=[]
        self.assertIsNone(self.snapshot())
        self.entry(SOURCE)['labels']=[TAG]
        send=self.client.send
        def withdraw(raw):
            obj=json.loads(raw);send(raw)
            if obj['type']=='automation/config':
                self.client.users[0].update(is_owner=False,group_ids=['system-admin'])
        self.client.send=withdraw
        self.assertIsNone(self.snapshot())

    def test_disqualify_managed_rule_and_revision_overtaking_earlier_reply(self):
        with patch.object(self.case.app.rules,'managed',return_value=True):
            self.assertIsNone(self.snapshot())
        self.mount()
        send=self.client.send
        def drift(raw):
            obj=json.loads(raw);send(raw)
            if obj['type']=='automation/config':
                self.client.rules[RULE]['description']='changed after response'
        self.client.send=drift
        self.assertEqual(self.read()['status'],'selection_expired')

    def test_restored_or_missing_foreign_writer_proof_stays_false_and_review_reads_only_local(self):
        f='automation.external'
        self.add(f,8,'automation','outside','on',{'id':'outside'})
        self.entry(f)['labels']=['unrelated']
        self.client.rules[f]=definition(uid='outside')
        path=self.mount()
        self.assertFalse(path['all_writers_proven'])
        before=len(self.command_ids())
        self.assertEqual(self.read()['path'],path)
        self.assertEqual(self.command_ids()[before:],[RULE,RULE])

    def test_current_state_is_not_a_stored_duration_and_drift_returns_new_fact_only(self):
        old=self.mount()
        self.assertEqual(old['idle_duration_seconds'],423)
        self.state(TIMER).update(state='active',attributes={'duration':'0:07:03','finishes_at':'2027-01-02T00:10:00Z'})
        later=self.read()['path']
        self.assertEqual(later['timer_state'],'active')
        self.assertIsNone(later['idle_duration_seconds'])
        self.assertEqual(later['revision'],old['revision'])
        # Native current source availability is required to maintain this direct path.
        self.state(SOURCE)['state']='unavailable'
        self.assertEqual(self.read()['status'],'selection_expired')

    def test_active_local_census_bounded_without_partial_claim(self):
        for i in range(64):
            eid='automation.local_'+str(i)
            uid='native-local-'+str(i)
            self.add(eid,100+i,'automation',uid,'on',{'id':uid})
            self.client.rules[eid]={'id':uid,'mode':'single','triggers':[],'actions':[]}
        self.assertIsNone(self.snapshot())

    def test_shared_source_or_timer_and_duplicate_native_uid_rejected(self):
        self.home['areas'].append(dict(area_id='far',labels=['unrelated']))
        self.add('binary_sensor.other_anchor',9,'template','other-anchor','off',{'device_class':'occupancy'})
        self.entry('binary_sensor.other_anchor').update(area_id='far',labels=[MARKER,'unrelated'])
        self.entry(SOURCE)['labels']=[TAG,'unrelated']
        self.assertIsNone(self.snapshot())
        self.entry(SOURCE)['labels']=[TAG]
        self.entry(TIMER)['labels']=[TAG,'unrelated']
        self.assertIsNone(self.snapshot())
        self.entry(TIMER)['labels']=[TAG]
        self.add('timer.copy',10,'timer','timer-native','idle',{})
        self.assertIsNone(self.snapshot())

    def test_positive_registry_device_token_required_and_native_device_twins_rejected(self):
        device=self.home['devices'][0]
        device['identifiers']=[]
        self.assertIsNone(self.snapshot())
        device['connections']=[['mac','not-a-real-device']]
        self.mount()
        self.home['devices'].append(dict(id='e'*32,labels=[],connections=[['mac','not-a-real-device']],identifiers=[['malformed']]))
        self.assertEqual(self.read()['status'],'selection_expired')
        self.assertIsNone(self.snapshot())

    def test_known_group_and_virtual_markers_on_either_native_endpoint_never_admitted(self):
        for eid in (SOURCE,TIMER):
            rows=[self.entry(eid),self.state(eid)['attributes']]
            for row in rows:
                for k,v in (('group_members',['binary_sensor.other']),('is_hue_group',True),
                            ('group_id','other'),('is_virtual',True)):
                    row[k]=v
                    with self.subTest(eid=eid,key=k):self.assertIsNone(self.snapshot())
                    row.pop(k)
                row['is_hue_group']=False
                self.mount()
                row.pop('is_hue_group')
        self.home['devices'][0]['is_virtual']=True
        self.assertIsNone(self.snapshot())

    def test_reject_incomplete_or_unreliable_active_census(self):
        self.rival(active='unknown')
        self.assertIsNone(self.snapshot())
        self.state(RIVAL)['state']='on'
        self.state(RIVAL)['attributes']['restored']=True
        self.assertIsNone(self.snapshot())

class Shape(unittest.TestCase):
    def test_exact_native_shape_and_counterexamples(self):
        cfg=definition()
        self.assertEqual(report._fixed_timer_declaration(cfg),(SOURCE,TIMER))
        for mutate in (
            lambda x:x.update(mode='single'),
            lambda x:x.update(id='pilotsuite_v1_orphan'),
            lambda x:x.update(variables={}),
            lambda x:x.update(conditions=[{'condition':'state','entity_id':SOURCE,'state':'off'}]),
            lambda x:x['triggers'][0].update(id='seen'),
            lambda x:x['triggers'][0].update(to='on'),
            lambda x:x['triggers'][0].update(entity_id='binary_sensor.other'),
            lambda x:x['triggers'][0].update(**{'for':'00:01:00'}),
            lambda x:x['actions'][0].update(default=[]),
            lambda x:x['actions'][0]['choose'][0]['conditions'][0].update(id=['seen','away']),
            lambda x:x['actions'][0]['choose'][0]['sequence'][0].update(action='timer.start'),
            lambda x:x['actions'][0]['choose'][1]['sequence'][0].update(data={}),
            lambda x:x['actions'][0]['choose'][1]['sequence'][0].update(data={'duration':0}),
            lambda x:x['actions'][0]['choose'][1]['sequence'][0].update(target={'entity_id':['timer.other']}),
            lambda x:x['actions'][0]['choose'][1]['sequence'][0].update(target={'label_id':'test'}),
            lambda x:x['actions'][0]['choose'][0]['sequence'].append({'action':'light.turn_on'}),
            lambda x:x['actions'][0]['choose'][0]['sequence'][0].update(enabled=False),
        ):
            x=deepcopy(cfg);mutate(x)
            with self.subTest(cfg=x):self.assertIsNone(report._fixed_timer_declaration(x))

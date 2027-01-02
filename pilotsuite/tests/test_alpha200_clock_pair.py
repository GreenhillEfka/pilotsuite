"""One real rule path, fictional HA transport. No helper or ordinary clock mutation."""
from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch
from tests.new_domain import test_app_access as stock
from tests.test_alpha200_time_policy import inventory
import ha_rules

A,B='input_datetime.start','input_datetime.stop'
PAIR=dict(after=A,before=B)
RULE='automation.fresh'


class ClockPair(TestCase):
    def setUp(self):
        sim=self.sim=stock.RuleTests()
        sim.setUp()
        self.addCleanup(sim.doCleanups)
        self.call=sim.call
        raw=self.raw=inventory(sim.client.home)
        self.s={r['entity_id']:r for r in raw['states']}
        self.e={r['entity_id']:r for r in raw['entities']}
        self.fields=dict(sim.spec,ref=self.call('/snapshot')['layout_ref'],
                         target='light.wall',action='light.turn_on',time_helpers=PAIR)

    def verify(self,fields=None):
        data=self.call('/rule-preview',fields or self.fields)
        self.assertEqual(data['status'],'rule_preview',data)
        return data

    def save(self):
        p=self.verify()
        self.assertEqual(self.call('/rule-create',dict(ticket=p['ticket']))['status'],'rule_created')
        return p

    def test_roundtrip_native_pair_not_copied_time_one_shot(self):
        before=deepcopy(self.sim.client.rules)
        p=self.save()
        self.assertEqual(p['time_values'],dict(after='22:00',before='06:00'))
        self.assertEqual(p['time_helpers'],PAIR)
        self.assertEqual(p['definition']['conditions'][-1],dict(condition='time',**PAIR))
        self.assertEqual(self.call('/rule-create',dict(ticket=p['ticket']))['status'],'expired')
        self.assertEqual(self.sim.posts,[p['rule_id']])
        self.assertFalse(self.sim.client.writes)
        self.assertEqual(before,{k:v for k,v in self.sim.client.rules.items() if k!=RULE})
        for time in ('22:00:00','21:30:00'):
            self.s[A]['state']=time
            rows=self.call('/snapshot')['rows']
            item=rows['programs'][RULE]
            self.assertTrue(item['managed'])
            self.assertFalse(item['partial'])
            self.assertTrue(item['steps'][1]['clock_guard'])
            self.assertTrue(item['steps'][2]['clock_link'])
            self.assertNotIn(A,str(item))
            related=next(r for r in rows['native_time_rules'] if r['rule_id']==RULE)
            self.assertFalse(related['partial'])
            self.assertEqual(related['revision'],item['revision'])
            refs=related['paths'][0]['bounds']
            self.assertEqual({k:r['entity_id'] for k,r in refs.items()},PAIR)
            self.assertEqual(related['paths'][0]['path'],'conditions/1')
            self.assertEqual(next(r['value'] for r in rows['time_sources'] if r['entity_id']==A),time)
            self.assertEqual(self.sim.db[p['rule_id']],dict(p['definition'],id=p['rule_id']))

    def test_edit_fixed_to_two_helpers_and_change_one_in_place(self):
        fixed={k:v for k,v in self.fields.items() if k!='time_helpers'}
        p=self.verify(dict(fixed,time_window=dict(after='21:00',before='05:00')))
        uid=p['rule_id']
        self.assertEqual(self.call('/rule-create',dict(ticket=p['ticket']))['status'],'rule_created')
        edits=[]
        def update(key,rule,change=None):
            self.assertEqual(rule,uid)
            if change is not None:
                edits.append(rule)
                self.sim.db[rule]=self.sim.client.rules[RULE]=dict(change,id=rule)
            return self.sim.db[rule]
        with patch('ha_rules.config_request',side_effect=update):
            for pair in (PAIR,dict(PAIR,before='input_datetime.late')):
                snap=self.call('/snapshot')
                old=snap['rows']['programs'][RULE]
                data=dict(self.fields,ref=snap['layout_ref'],time_helpers=pair,minutes=4,
                          edit={'entity_id':RULE,'revision':old['revision']})
                preview=self.verify(data)
                self.assertEqual(preview['rule_id'],uid)
                req=dict(ticket=preview['ticket'],edit=True)
                self.assertEqual(self.call('/rule-create',req)['status'],'rule_updated')
                self.assertEqual(self.call('/rule-create',req)['status'],'expired')
                current=self.call('/snapshot')['rows']['programs'][RULE]
                self.assertTrue(current['managed'])
                self.assertFalse(current['partial'])
                self.assertNotEqual(current['revision'],old['revision'])
                self.assertEqual(self.sim.db[uid]['conditions'][-1],dict(condition='time',**pair))
        self.assertEqual(edits,[uid,uid])
        self.assertEqual(self.sim.posts,[uid])
        self.assertFalse(self.sim.client.writes)

    def test_not_a_general_time_or_script_api(self):
        for delta in (dict(time_helpers=None),dict(time_helpers=[A,B]),dict(time_helpers={'after':A}),
                      dict(time_helpers=dict(PAIR,after=1)),dict(time_helpers=dict(PAIR,after=B)),
                      dict(time_helpers=dict(PAIR,offset=15)),dict(time_helpers=dict(PAIR,after='input_datetime.dated')),
                      dict(time_helpers=dict(PAIR,after='input_datetime.missing')),
                      dict(time_helpers=dict(PAIR,after='binary_sensor.first')),
                      dict(time_helpers=dict(PAIR,after="input_datetime.a'")),
                      dict(when='left'),dict(action='light.turn_off'),dict(music_script='script.elsewhere'),
                      dict(time_window=dict(after='22:00',before='06:00')),dict(clock_key='a'*64),
                      dict(recipe_version=2,color_temperature=dict(kelvin=2600))):
            with self.subTest(delta=delta):
                self.assertNotEqual(self.call('/rule-preview',dict(self.fields,**delta))['status'],'rule_preview')
        self.assertFalse(self.sim.posts)

    def test_changed_freshness_or_identity_between_steps_no_write(self):
        for row,delta in ((self.e[A],dict(id='e'*32)),(self.e[A],dict(unique_id='replaced')),
                          (self.e[A],dict(visible='unchanged',disabled_by='user')),
                          (self.e[A],dict(unique_id=self.e[B]['unique_id'])),(self.e[A],dict(device_id='x')),
                          (self.s[A],dict(state='22:00')),(self.s[A],dict(state='06:00:00')),(self.s[A],dict(state='21:59:59')),
                          (self.s[A],dict(state='21:00:00')),(self.s[B],dict(state='unavailable')),
                          (self.s[B]['attributes'],dict(has_date=True)),(self.s[B]['attributes'],dict(restored=True)),
                          (self.s[B]['attributes'],dict(assumed_state=True))):
            with self.subTest(delta=delta):
                ticket=self.verify()['ticket']
                with patch.dict(row,delta):
                    self.assertNotEqual(self.call('/rule-create',dict(ticket=ticket))['status'],'rule_created')
                    self.assertNotEqual(self.call('/rule-preview',self.fields)['status'],'rule_preview')
                self.assertEqual(self.call('/rule-create',dict(ticket=ticket))['status'],'expired')
        self.assertFalse(self.sim.posts)

    def test_owner_lost_before_confirm_or_reopen(self):
        t=self.verify()['ticket']
        owner=self.sim.client.users[0]
        with patch.dict(owner,is_owner=False,group_ids=['system-admin']):
            self.assertNotEqual(self.call('/rule-create',dict(ticket=t))['status'],'rule_created')
        self.assertFalse(self.sim.posts)
        self.save()
        with patch.dict(owner,is_owner=False,group_ids=['system-admin']):
            rows=self.call('/snapshot')['rows']
            self.assertNotIn('time_sources',rows)
            self.assertNotIn('native_time_rules',rows)
            self.assertNotIn(A,str(rows['programs'][RULE]))
            self.assertTrue(rows['programs'][RULE]['partial'])

    def test_old_client_and_replacement_cannot_downgrade(self):
        p=self.save()
        snap=self.call('/snapshot')
        before=deepcopy(self.sim.db)
        data=dict(self.fields,ref=snap['layout_ref'],minutes=4,
                  edit={'entity_id':RULE,'revision':snap['rows']['programs'][RULE]['revision']})
        self.assertEqual(self.verify(data)['editing'],RULE)
        no_pair={k:v for k,v in data.items() if k!='time_helpers'}
        self.assertNotEqual(self.call('/rule-preview',no_pair)['status'],'rule_preview')
        self.e[A]['unique_id']='new'
        snap=self.call('/snapshot')
        self.assertTrue(snap['rows']['programs'][RULE]['partial'])
        self.assertNotEqual(self.call('/rule-preview',dict(data,ref=snap['layout_ref']))['status'],'rule_preview')
        self.assertEqual(self.sim.db,before)
        self.assertEqual(self.sim.posts,[p['rule_id']])

    def test_only_exact_guard_and_native_condition_are_editable(self):
        p=self.verify()
        cfg=dict(p['definition'],id=p['rule_id'])
        self.assertEqual(ha_rules.rule_options(cfg,set(self.e))['time_helpers'],PAIR)
        for change in ('guard','extra','replace','remove','unknown'):
            bad=deepcopy(cfg)
            conditions=bad['conditions']
            if change=='guard':conditions[0]['value_template']+=' '
            if change=='extra':conditions[-1]['weekday']=['sun']
            if change=='replace':conditions[-1]['after']='input_datetime.early'
            if change=='remove':conditions.pop(0)
            if change=='unknown':conditions[0]['value_template']='{{ true }}'
            self.assertIsNone(ha_rules.rule_options(bad,set(self.e)),change)

    def test_post_confirmation_change_is_uncertain_not_retried(self):
        p=self.verify()
        original=ha_rules.config_request
        def changed(key,uid,config=None):
            value=original(key,uid,config)
            if config is not None:self.s[A]['state']='20:00:00'
            return value
        with patch('ha_rules.config_request',side_effect=changed):
            req=dict(ticket=p['ticket'])
            self.assertIn(self.call('/rule-create',req)['status'],{'rule_saved_unverified','rule_uncertain'})
            self.assertEqual(self.call('/rule-create',req)['status'],'expired')
        self.assertEqual(self.sim.posts,[p['rule_id']])
        self.assertFalse(self.sim.client.writes)

    def freeze_request(self):
        p=self.save()
        snap=self.call('/snapshot')
        ref=snap['layout_ref']
        edit={'entity_id':RULE,'revision':snap['rows']['programs'][RULE]['revision']}
        data=dict(self.fields,ref=ref,edit=edit,freeze_time_helpers=PAIR,time_window=p['time_values'])
        del data['time_helpers']
        return p['rule_id'],data

    def test_freeze_is_explicit_and_limited_to_the_previous_pair_values_and_nothing_else(self):
        uid,data=self.freeze_request()
        saved=deepcopy(self.sim.db)
        # A previous client with only literal time_window (or an implicit all-day edit)
        # may not break the existing link, even when both times happen to match.
        for key in ('freeze_time_helpers','edit','time_window'):
            candidate={k:v for k,v in data.items() if k!=key}
            self.assertNotEqual(self.call('/rule-preview',candidate)['status'],'rule_preview')
        for change in (dict(freeze_time_helpers=True),dict(freeze_time_helpers=None),
                       dict(freeze_time_helpers=dict(PAIR,after='input_datetime.early')),
                       dict(freeze_time_helpers=dict(after=B,before=A)),
                       dict(time_helpers=PAIR),dict(time_window={'after':'22:00','before':'06:01'}),
                       dict(time_window=None),dict(time_window={'after':'22:00','before':'22:00'}),
                       dict(minutes=9),dict(when='left'),dict(action='light.turn_off'),
                       dict(music_script='script.elsewhere')):
            with self.subTest(change=change):
                self.assertNotEqual(self.call('/rule-preview',dict(data,**change))['status'],'rule_preview')
        self.assertEqual(self.sim.db,saved)
        self.assertEqual(self.sim.posts,[uid])
        self.assertFalse(self.sim.client.writes)

    def test_freeze_only_replaces_the_time_pair_and_retains_native_id_and_future_independence(self):
        self.fields.update(minutes=3)
        uid,data=self.freeze_request()
        original=deepcopy(self.sim.db[uid])
        fixed=dict(condition='time',after='22:00:00',before='06:00:00')
        expected=dict(original,conditions=[*original['conditions'][:-2],fixed])
        labels=deepcopy(self.sim.labels)
        helpers=deepcopy([s for s in self.raw['states'] if s['entity_id'].startswith('input_datetime.')])
        p=self.verify(data)
        self.assertEqual(p['freeze_time_helpers'],PAIR)
        self.assertEqual(p['time_values'],data['time_window'])
        self.assertNotIn('time_helpers',p)
        self.assertEqual(dict(p['definition'],id=p['rule_id']),expected)
        writes=[]
        def update(key,rule,change=None):
            self.assertEqual(rule,uid)
            if change is not None:
                writes.append(rule)
                self.sim.db[rule]=self.sim.client.rules[RULE]=dict(change,id=rule)
            return self.sim.db[rule]
        with patch('ha_rules.config_request',side_effect=update):
            req=dict(ticket=p['ticket'],edit=True)
            self.assertEqual(self.call('/rule-create',req)['status'],'rule_updated')
            self.assertEqual(self.call('/rule-create',req)['status'],'expired')
        self.assertEqual(writes,[uid])
        self.assertEqual(self.sim.labels,labels)
        self.assertEqual(self.sim.posts,[uid])
        self.assertEqual([s for s in self.raw['states'] if s['entity_id'].startswith('input_datetime.')],helpers)
        self.assertFalse(self.sim.client.writes)
        self.s[A]['state']='20:00:00'
        self.s[B]['state']='unavailable'
        snap=self.call('/snapshot')
        item=snap['rows']['programs'][RULE]
        self.assertTrue(item['managed'])
        self.assertFalse(item['partial'])
        self.assertEqual({key:item['steps'][1][key] for key in ('after','before')},
                         {key:fixed[key] for key in ('after','before')})
        self.assertFalse(any(s.get('clock_link') for s in item['steps']))
        self.assertEqual(self.sim.db[uid],expected)
        data.update(ref=snap['layout_ref'],edit=dict(data['edit'],revision=item['revision']))
        self.assertNotEqual(self.call('/rule-preview',data)['status'],'rule_preview')

    def test_freeze_does_not_ignore_intervening_changes(self):
        uid,data=self.freeze_request()
        saved=deepcopy(self.sim.db)
        for obj,change in ((self.e[A],{'unique_id':'swap'}),(self.s[A],{'state':'21:00:00'}),
                           (self.s[B],{'state':'unknown'}),(self.sim.client.users[0],{'is_owner':False})):
            with self.subTest(change=change):
                ticket=self.verify(data)['ticket']
                req=dict(ticket=ticket,edit=True)
                with patch.dict(obj,change):
                    self.assertNotEqual(self.call('/rule-create',req)['status'],'rule_updated')
                self.assertEqual(self.call('/rule-create',req)['status'],'expired')
        self.assertEqual(self.sim.db,saved)
        self.assertEqual(self.sim.posts,[uid])
        self.assertFalse(self.sim.client.writes)

    def test_freeze_late_change_is_not_confirmed_or_retried(self):
        uid,data=self.freeze_request()
        ticket=self.verify(data)['ticket']
        writes=[]
        def update(key,rule,change=None):
            self.assertEqual(rule,uid)
            if change is not None:
                writes.append(rule)
                self.sim.db[rule]=self.sim.client.rules[RULE]=dict(change,id=rule)
                self.s[B]['state']='09:00:00'
            return self.sim.db[rule]
        with patch('ha_rules.config_request',side_effect=update):
            req=dict(ticket=ticket,edit=True)
            self.assertIn(self.call('/rule-create',req)['status'],{'rule_saved_unverified','rule_uncertain'})
            self.assertEqual(self.call('/rule-create',req)['status'],'expired')
        self.assertEqual(writes,[uid])
        self.assertFalse(self.sim.client.writes)

    def test_freeze_keeps_the_lux_gate_and_cannot_be_applied_to_an_already_fixed_rule(self):
        self.s['sensor.t0']['attributes'].update(device_class='illuminance',unit_of_measurement='lx')
        self.fields.update(lux='sensor.t0',below=30,ref=self.call('/snapshot')['layout_ref'])
        uid,data=self.freeze_request()
        saved=deepcopy(self.sim.db[uid])
        expected=dict(saved,conditions=[saved['conditions'][0],dict(condition='time',after='22:00:00',before='06:00:00')])
        self.assertEqual(saved['conditions'][0]['below'],30)
        for change in (dict(lux=None,below=None),dict(below=31)):
            self.assertNotEqual(self.call('/rule-preview',dict(data,**change))['status'],'rule_preview')
        p=self.verify(data)
        self.assertEqual(dict(p['definition'],id=p['rule_id']),expected)
        def update(key,rule,change=None):
            self.assertEqual(rule,uid)
            if change is not None:
                self.sim.db[rule]=self.sim.client.rules[RULE]=dict(change,id=rule)
            return self.sim.db[rule]
        with patch('ha_rules.config_request',side_effect=update):
            self.assertEqual(self.call('/rule-create',dict(ticket=p['ticket'],edit=True))['status'],'rule_updated')
        self.assertEqual(self.sim.db[uid],expected)
        snap=self.call('/snapshot')
        item=snap['rows']['programs'][RULE]
        self.assertTrue(item['managed'])
        self.assertFalse(item['partial'])
        self.assertEqual(item['steps'][1]['below'],30)
        data.update(ref=snap['layout_ref'],edit=dict(data['edit'],revision=item['revision']))
        self.assertNotEqual(self.call('/rule-preview',data)['status'],'rule_preview')
        self.assertEqual(self.sim.db[uid],expected)
        self.assertFalse(self.sim.client.writes)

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

    def test_shifted_rule_keeps_exact_owner_pair_and_roundtrip_current_offset(self):
        self.fields.update(time_offset_minutes=30)
        p=self.save()
        self.assertEqual(p['time_values'],dict(after='22:00',before='06:00'))
        self.assertEqual(p['effective_time_values'],dict(after='22:30',before='06:30'))
        self.assertEqual(p['time_offset_minutes'],30)
        self.assertEqual(ha_rules.clock_shift_options(p['definition']['conditions'][-1])['time_helpers'],PAIR)
        self.s[A]['state']='23:45:00'
        snap=self.call('/snapshot')
        rule=snap['rows']['programs'][RULE]
        self.assertTrue(rule['managed'])
        self.assertFalse(rule['partial'])
        self.assertTrue(rule['steps'][1]['clock_guard'])
        self.assertEqual(rule['steps'][2]['clock_offset_minutes'],30)
        self.assertTrue(rule['steps'][2]['clock_link'])
        self.assertNotIn(A,str(rule))
        path=next(r for r in snap['rows']['native_time_rules'] if r['rule_id']==RULE)
        self.assertFalse(path['partial'])
        self.assertEqual(path['paths'][0]['clock_offset_minutes'],30)
        self.assertEqual(path['paths'][0]['bounds']['after']['entity_id'],A)
        self.assertEqual(next(r['value'] for r in snap['rows']['time_sources'] if r['entity_id']==A),'23:45:00')
        self.assertEqual(self.sim.posts,[p['rule_id']])
        self.assertFalse(self.sim.client.writes)

    def test_shift_and_reset_only_the_same_native_pair_no_old_client_default_no_freeze_bypass(self):
        p=self.save()
        uid=p['rule_id']
        original=deepcopy(self.sim.db[uid])
        others={k:deepcopy(v) for k,v in self.sim.client.rules.items() if k!=RULE}
        writes=[]
        def update(key,rule,change=None):
            self.assertEqual(rule,uid)
            if change is not None:
                writes.append(rule)
                self.sim.db[rule]=self.sim.client.rules[RULE]=dict(change,id=rule)
            return self.sim.db[rule]
        with patch('ha_rules.config_request',side_effect=update):
            for shift in (-45,720,0):
                snap=self.call('/snapshot')
                old=snap['rows']['programs'][RULE]
                data=dict(self.fields,ref=snap['layout_ref'],time_offset_minutes=shift,
                          edit={'entity_id':RULE,'revision':old['revision']})
                if writes:
                    for omitted in ({k:v for k,v in data.items() if k!='time_offset_minutes'},
                                    {**{k:v for k,v in data.items() if k not in ('time_offset_minutes','time_helpers')},
                                     'freeze_time_helpers':PAIR,'time_window':{'after':'22:00','before':'06:00'}}):
                        self.assertNotEqual(self.call('/rule-preview',omitted)['status'],'rule_preview')
                for change in (dict(minutes=1),dict(time_helpers=dict(PAIR,before='input_datetime.early'))):
                    self.assertNotEqual(self.call('/rule-preview',dict(data,**change))['status'],'rule_preview')
                preview=self.verify(data)
                self.assertEqual(preview['time_offset_minutes'],shift)
                self.assertEqual(preview['rule_id'],uid)
                req=dict(ticket=preview['ticket'],edit=True)
                self.assertEqual(self.call('/rule-create',req)['status'],'rule_updated')
                self.assertEqual(self.call('/rule-create',req)['status'],'expired')
                current=self.call('/snapshot')['rows']['programs'][RULE]
                self.assertTrue(current['managed'])
                self.assertFalse(current['partial'])
                self.assertEqual(self.sim.db[uid]['triggers'],original['triggers'])
                self.assertEqual(self.sim.db[uid]['actions'],original['actions'])
                self.assertEqual({k:v for k,v in self.sim.client.rules.items() if k!=RULE},others)
        self.assertEqual(writes,[uid]*3)
        self.assertEqual(self.sim.db[uid],original)
        self.assertEqual(self.sim.posts,[uid])
        self.assertFalse(self.sim.client.writes)

    def test_shift_does_not_convert_a_fixed_quiet_period_or_unrecognized_template(self):
        fixed={k:v for k,v in self.fields.items() if k!='time_helpers'}
        draft=self.verify(dict(fixed,time_window=dict(after='21:00',before='05:00')))
        self.assertEqual(self.call('/rule-create',dict(ticket=draft['ticket']))['status'],'rule_created')
        snap=self.call('/snapshot')
        data=dict(self.fields,ref=snap['layout_ref'],time_offset_minutes=60,
                  edit={'entity_id':RULE,'revision':snap['rows']['programs'][RULE]['revision']})
        self.assertNotEqual(self.call('/rule-preview',data)['status'],'rule_preview')
        self.assertEqual(self.sim.db[draft['rule_id']],dict(draft['definition'],id=draft['rule_id']))
        self.assertFalse(self.sim.client.writes)

    def test_shift_rejects_bad_schema_and_changed_binding_at_confirm(self):
        data=dict(self.fields,time_offset_minutes=60)
        for delta in (dict(time_offset_minutes=721),dict(time_offset_minutes=-721),
                      dict(time_offset_minutes=True),dict(time_offset_minutes=1.5),
                      dict(time_offset_minutes='60'),dict(time_offset_minutes=None),
                      dict(time_helpers=None),dict(action='light.turn_off'),
                      dict(time_window=dict(after='20:00',before='23:00')),
                      dict(music_script='script.elsewhere')):
            with self.subTest(delta=delta):
                self.assertNotEqual(self.call('/rule-preview',dict(data,**delta))['status'],'rule_preview')
        for obj,change in ((self.e[A],{'unique_id':'swap'}),(self.s[A],{'state':'21:00:00'}),
                           (self.s[B],{'state':'unknown'}),(self.sim.client.users[0],{'is_owner':False})):
            with self.subTest(change=change):
                ticket=self.verify(data)['ticket']
                req=dict(ticket=ticket)
                with patch.dict(obj,change):
                    self.assertNotEqual(self.call('/rule-create',req)['status'],'rule_created')
                self.assertEqual(self.call('/rule-create',req)['status'],'expired')
        self.assertFalse(self.sim.posts)
        self.assertFalse(self.sim.client.writes)

    def test_shift_only_exact_canonical_declaration_not_an_arbitrary_template(self):
        p=self.verify(dict(self.fields,time_offset_minutes=30))
        cfg=dict(p['definition'],id=p['rule_id'])
        self.assertEqual(ha_rules.rule_options(cfg,set(self.e))['time_offset_minutes'],30)
        for change in ('guard','offset','remove','reference','math','extra'):
            bad=deepcopy(cfg)
            cond=bad['conditions'][-1]
            if change=='guard': bad['conditions'][-2]['value_template']='{{ true }}'
            if change=='offset': cond['value_template']=cond['value_template'].replace(' 30 input_', ' 31 input_',1)
            if change=='remove':bad['conditions'].pop(0)
            if change=='reference':cond['value_template']=cond['value_template'].replace(A,'input_datetime.other',1)
            if change=='math':cond['value_template']=cond['value_template'].replace('% 1440 <','% 1440 <=')
            if change=='extra':cond['alias']='Not canonical'
            self.assertIsNone(ha_rules.rule_options(bad,set(self.e)),change)

    def test_shift_hidden_house_sources_on_role_loss(self):
        self.fields.update(time_offset_minutes=-30)
        self.save()
        with patch.dict(self.sim.client.users[0],is_owner=False,group_ids=['system-admin']):
            rows=self.call('/snapshot')['rows']
            item=rows['programs'][RULE]
            self.assertTrue(item['partial'])
            self.assertNotIn(A,str(item))
            self.assertNotIn(B,str(item))
            self.assertNotIn('time_sources',rows)
            self.assertNotIn('native_time_rules',rows)

    def test_shift_late_source_change_uncertain_no_new_rule_or_retry(self):
        p=self.verify(dict(self.fields,time_offset_minutes=30))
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

    def test_existing_absolute_top_level_or_negated_quiet_gate_cannot_be_dropped(self):
        p=self.save()
        uid=p['rule_id']
        pristine=deepcopy(self.sim.db[uid])
        fixed=dict(condition='time',after='07:00:00',before='21:00:00')
        for quiet in (fixed,dict(condition='not',conditions=[fixed]),
                      dict(condition='state',entity_id='input_boolean.quiet_hours',state='off')):
            with self.subTest(quiet=quiet):
                modified=deepcopy(pristine)
                modified['conditions'].insert(0,deepcopy(quiet))
                self.sim.db[uid]=self.sim.client.rules[RULE]=modified
                self.assertIsNone(ha_rules.rule_options(modified,set(self.e)))
                snap=self.call('/snapshot')
                old=snap['rows']['programs'][RULE]
                data=dict(self.fields,ref=snap['layout_ref'],time_offset_minutes=30,
                          edit={'entity_id':RULE,'revision':old['revision']})
                self.assertNotEqual(self.call('/rule-preview',data)['status'],'rule_preview')
                no_pair={k:v for k,v in data.items() if k not in ('time_helpers','time_offset_minutes')}
                self.assertNotEqual(self.call('/rule-preview',no_pair)['status'],'rule_preview')
                self.assertEqual(self.sim.db[uid],modified)
        self.assertEqual(self.sim.posts,[uid])
        self.assertFalse(self.sim.client.writes)

    def test_absolute_sibling_quiet_period_stays_native_and_revision_changes_retire_shift_ticket(self):
        other=self.sim.client.rules['automation.evening']
        other['conditions']=[dict(condition='not',conditions=[
            dict(condition='time',after='22:30:00',before='06:15:00',weekday=['mon','tue'])])]
        before=deepcopy(other)
        snap=self.call('/snapshot')
        evidence=next(r for r in snap['rows']['native_time_rules'] if r['rule_id']=='automation.evening')
        fixed=evidence['paths'][0]
        self.assertEqual(fixed['bounds'],dict(after={'clock':'22:30:00'},before={'clock':'06:15:00'}))
        self.assertTrue(fixed['weekdays_restricted'])
        self.assertEqual(fixed['logic'],[dict(operator='not',path='conditions/0')])
        self.assertNotIn('clock_offset_minutes',fixed)
        self.fields.update(ref=snap['layout_ref'],time_offset_minutes=120)
        pending=self.verify()['ticket']
        other['conditions'][0]['conditions'][0]['after']='23:00:00'
        self.assertNotEqual(self.call('/rule-create',dict(ticket=pending))['status'],'rule_created')
        self.assertFalse(self.sim.posts)
        other.clear();other.update(deepcopy(before))
        p=self.save()
        self.assertEqual(self.sim.client.rules['automation.evening'],before)
        new=self.call('/snapshot')
        self.assertEqual(next(r for r in new['rows']['native_time_rules'] if r['rule_id']=='automation.evening'),evidence)
        rule_id=p['rule_id']
        self.assertEqual(self.sim.posts,[rule_id])
        def update(key,uid,change=None):
            self.assertEqual(uid,rule_id)
            if change is not None:self.sim.db[uid]=self.sim.client.rules[RULE]=dict(change,id=uid)
            return self.sim.db[uid]
        with patch('ha_rules.config_request',side_effect=update):
            reset=self.verify(dict(self.fields,ref=new['layout_ref'],time_offset_minutes=0,
                  edit={'entity_id':RULE,'revision':new['rows']['programs'][RULE]['revision']}))
            self.assertEqual(self.call('/rule-create',dict(ticket=reset['ticket'],edit=True))['status'],'rule_updated')
        self.assertEqual(self.sim.client.rules['automation.evening'],before)
        self.assertFalse(self.sim.client.writes)

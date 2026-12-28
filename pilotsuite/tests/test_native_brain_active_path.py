"""Contract coverage for current read-only active-path proof."""
import copy
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from runpy import run_path
import unittest

module = run_path(str(Path(__file__).resolve().parents[2] /
                      'custom_components/pilotsuite_single_action/brain_provenance.py'))
BrainBinding = module['BrainBinding']
project_active_path = module['project_active_path']
project_trace = module['project_trace']


class ActivePathTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 20, tzinfo=timezone.utc)
        self.when = self.now - timedelta(seconds=2)
        self.triggered = self.when-timedelta(milliseconds=2)
        self.started = self.when-timedelta(milliseconds=1)
        self.enabled_since = self.triggered-timedelta(seconds=1)
        self.expiry = self.now + timedelta(seconds=30)
        self.motion = 'binary_sensor.motion'
        self.timer = 'timer.zone'
        self.light = 'light.zone'
        self.binding = BrainBinding('binary_sensor.anchor','automation.rule','unique',frozenset({self.motion}))
        self.native_actions = [{'action':'timer.start','target':{'entity_id':self.timer}},
                               {'action':'light.turn_on','target':{'entity_id':self.light}}]
        motion_step = {'platform':'state','entity_id':self.motion,'idx':'0','id':'0',
             'for':None,'attribute':None,
             'from_state':{'entity_id':self.motion,'state':'off'},
             'to_state':{'entity_id':self.motion,'state':'on','last_changed':self.triggered,'context':{'id':'trigger'}}}
        self.config = {'triggers':[{'trigger':'state','entity_id':self.motion,'to':'on'}],
                       'actions':self.native_actions}
        self.trace = {'domain':'automation','item_id':'unique','run_id':'a'*32,
            'state':'stopped','script_execution':'finished','last_step':'action/1','timestamp':{'start':self.started},
            'context':{'id':'run-context','parent_id':'trigger'},'config':copy.deepcopy(self.config),
            'trace': {'trigger/0':[{'path':'trigger/0','changed_variables':{'trigger':motion_step}}]}}
        for index,(entity,service) in enumerate(((self.timer,'start'),(self.light,'turn_on'))):
            path = f'action/{index}'
            self.trace['trace'][path] = [{'path':path,'timestamp':self.when,'result':{
                'running_script':False,'params':{'domain':entity.split('.')[0],
                 'service':service,'service_data':{},'target':{'entity_id':[entity]}}}}]
        self.states = {self.motion:{'entity_id':self.motion,'state':'off','attributes':{'device_class':'motion'}}}
        for entity,state in ((self.timer,'active'),(self.light,'on')):
            self.states[entity] = {'entity_id':entity,'state':state,
                'last_updated':self.when + timedelta(milliseconds=1),
                'last_changed':self.when + timedelta(milliseconds=1),
                'context':{'id':'run-context'},'attributes':{}}
        self.states[self.timer]['attributes']['finishes_at'] = self.expiry.isoformat()
        self.allowed = {self.timer,self.light}

    def proof(self):
        return project_active_path(self.trace,self.binding,'a'*32,current_config=self.config,
            get_state=self.states.get,can_use=self.allowed.__contains__,now=self.now,rule_enabled_since=self.enabled_since)

    def test_exact_native_receipt_without_ids(self):
        self.assertEqual(self.proof(),{'input':self.motion,'rule':'automation.rule','timer':self.timer,
                                     'light':self.light,'finishes_at':self.expiry.isoformat(),
                                     'timer_updated':self.states[self.timer]['last_updated'].isoformat(),
                                     'light_updated':self.states[self.light]['last_updated'].isoformat(),
                                     'timer_context':'run-context','light_context':'run-context',
                                     'step_number':2,'output_step':'action/1',
                                     'timer_step_number':1,'timer_step':'action/0'})

    def test_output_before_timer_has_exact_first_step(self):
        self.config['actions'].reverse()
        self.trace['config']=copy.deepcopy(self.config)
        steps=self.trace['trace']
        steps['action/0'],steps['action/1']=steps['action/1'],steps['action/0']
        for key in ('action/0','action/1'):
            steps[key][0]['path']=key
        proof=self.proof()
        self.assertEqual((proof['step_number'],proof['output_step']),(1,'action/0'))
        self.assertEqual((proof['timer_step_number'],proof['timer_step']),(2,'action/1'))
        self.assertEqual(proof['light'],self.light)
        self.states[self.light]['context']['id']='manual'
        self.assertIsNone(self.proof())

    def test_single_direct_action_never_proves_timer_and_output_pair(self):
        config,trace=copy.deepcopy(self.config),copy.deepcopy(self.trace)
        for index in (0,1):
            with self.subTest(index=index):
                self.config=copy.deepcopy(config)
                self.config['actions']=self.config['actions'][index:index+1]
                self.trace=copy.deepcopy(trace)
                self.trace['config']=copy.deepcopy(self.config)
                step=self.trace['trace'][f'action/{index}']
                step[0]['path']='action/0'
                self.trace['trace']={'trigger/0':self.trace['trace']['trigger/0'],'action/0':step}
                self.trace['last_step']='action/0'
                self.assertEqual(module['configured_active_pairs'](self.config),())
                self.assertIsNone(self.proof())

    def test_current_trigger_discrepancies_withhold_specific_edge(self):
        other='binary_sensor.other'
        self.binding=replace(self.binding,inputs=frozenset({self.motion,other}))
        original=copy.deepcopy(self.config['triggers'][0])
        self.assertIsNotNone(self.proof())
        for changed in (
            {'entity_id':other}, {'from':'on'}, {'to':'off'}, {'to':['on','off']},
            {'entity_id':[self.motion,other]}, {'attribute':'value'}, {'for':'00:00:10'},
            {'enabled':False}, {'id':'different'}, {'platform':'state'},
            {'not_from':'unknown'}, {'entity_id':"{{ 'binary_sensor.motion' }}"},
        ):
            with self.subTest(changed=changed):
                self.config['triggers']=[{**original,**changed}]
                self.assertIsNone(self.proof())
        self.config['triggers']=[{'trigger':'state','entity_id':other,'to':'on'},original]
        self.assertIsNone(self.proof(),'same source at different ordinal is not the recorded trigger')
        self.config['triggers']=[original]
        self.assertIsNotNone(self.proof())
        self.trace['config']['triggers'][0]['entity_id']=other
        self.assertIsNone(self.proof(),'recorded configuration must also match the actual trigger')

    def test_matching_simple_singleton_and_exact_trace_ordinal(self):
        original=copy.deepcopy(self.config['triggers'][0])
        other={'trigger':'state','entity_id':'binary_sensor.other','to':'on'}
        literal={**original,'entity_id':[self.motion],'from':'off','id':'motion'}
        self.config['triggers']=[other,literal]
        self.trace['config']=copy.deepcopy(self.config)
        steps=self.trace['trace']
        entry=steps.pop('trigger/0')[0]
        steps['trigger/1']=[entry];entry['path']='trigger/1'
        receipt=entry['changed_variables']['trigger']
        receipt.update(idx='1',id='motion')
        self.assertIsNotNone(self.proof())
        for key,bad in (('idx','0'),('id','else'),('for',5),('attribute','x')):
            with self.subTest(key=key):
                value=receipt[key];receipt[key]=bad
                self.assertIsNone(self.proof());receipt[key]=value
        entry['path']='trigger/0'
        self.assertIsNone(self.proof())
        entry['path']='trigger/1';self.assertIsNotNone(self.proof())
        self.config['triggers']=[other]*64+[literal]
        self.assertIsNone(self.proof())

    def test_coarse_ongoing_witness_never_claims_old_current_edge(self):
        self.config['triggers'][0]['entity_id']='binary_sensor.other'
        self.assertIsNone(self.proof())
        def coarse():
            return project_active_path(self.trace,self.binding,'a'*32,current_config=self.config,
                get_state=self.states.get,can_use=self.allowed.__contains__,now=self.now,
                rule_enabled_since=self.enabled_since,include_coarse=True)
        proof=coarse()
        self.assertEqual(set(proof),{'timer','light','finishes_at','timer_updated','light_updated','timer_context','light_context'})
        self.assertEqual(proof['light'],self.light)
        self.states[self.light]['context']['id']='manual'
        self.assertIsNone(coarse())

    def test_unknown_or_wrong_current_input_cannot_claim_current_edge(self):
        for state in ('unknown','unavailable'):
            self.states[self.motion]['state']=state
            self.assertIsNone(self.proof())
        self.states[self.motion]['state']='off'
        self.assertIsNotNone(self.proof(),'motion may end while its timer is still active')
        for flag in ('assumed_state','restored'):
            self.states[self.motion]['attributes'][flag]='false'
            self.assertIsNone(self.proof())
            del self.states[self.motion]['attributes'][flag]
        self.states[self.motion]['entity_id']='binary_sensor.other'
        self.assertIsNone(self.proof())

    def test_current_enabled_interval_must_precede_attested_trigger(self):
        self.assertIsNotNone(self.proof())
        for value in (None,'invalid',self.triggered.replace(tzinfo=None),self.triggered,
                      self.started,self.now,self.now+timedelta(seconds=1)):
            with self.subTest(enabled_since=value):
                self.enabled_since=value
                self.assertIsNone(self.proof())
        self.enabled_since=self.triggered-timedelta(seconds=1)
        self.trace['timestamp']['start']=self.triggered-timedelta(microseconds=1)
        self.assertIsNone(self.proof())
        self.trace['timestamp']['start']=self.started
        trigger=self.trace['trace']['trigger/0'][0]['changed_variables']['trigger']['to_state']
        trigger.pop('last_changed')
        self.assertIsNone(self.proof())
        trigger['last_changed']=self.triggered
        self.assertIsNotNone(self.proof())

    def test_trailing_delay_keeps_live_proof_separate_from_history(self):
        delay={'delay':'00:00:20'}
        self.config['actions'].append(delay)
        self.trace['config']=copy.deepcopy(self.config)
        self.trace.update(state='running',script_execution=None,last_step='action/2')
        result={'delay':20.0,'done':False}
        self.trace['trace']['action/2']=[{'path':'action/2','result':result}]
        waiting=self.proof()
        self.assertTrue(waiting['waiting'])
        self.assertEqual((waiting['step_number'],waiting['output_step']),(2,'action/1'))
        self.assertEqual((waiting['timer_step_number'],waiting['timer_step']),(1,'action/0'))
        self.assertIsNone(project_trace(self.trace,self.binding,'a'*32))
        result['done']=True
        self.assertIsNone(self.proof())
        self.trace.update(state='stopped',script_execution='finished')
        completed=self.proof()
        self.assertNotIn('waiting',completed)
        self.assertEqual((completed['step_number'],completed['output_step']),(2,'action/1'))
        self.assertEqual((completed['timer_step_number'],completed['timer_step']),(1,'action/0'))
        self.config['actions'][2]={'delay':'00:00:25'}
        self.assertIsNone(self.proof())
        self.config['actions'][2]=delay
        self.states[self.light]['context']['id']='manual'
        self.assertIsNone(self.proof())

    def test_each_literal_light_has_its_own_current_evidence(self):
        other='light.second'
        targets=[self.light,other]
        self.config['actions'][1]['target']['entity_id']=targets
        self.trace['config']=copy.deepcopy(self.config)
        params=self.trace['trace']['action/1'][0]['result']['params']
        params['target']['entity_id']=list(reversed(targets))
        self.states[other]=dict(self.states[self.light],entity_id=other)
        self.allowed.add(other)
        def paths():
            return module['project_active_paths'](self.trace,self.binding,'a'*32,current_config=self.config,
                get_state=self.states.get,can_use=self.allowed.__contains__,now=self.now,rule_enabled_since=self.enabled_since)
        self.assertEqual({row['light'] for row in paths()},set(targets))
        self.assertEqual({(row['step_number'],row['output_step']) for row in paths()},{(2,'action/1')})
        self.assertEqual({(row['timer_step_number'],row['timer_step']) for row in paths()},{(1,'action/0')})
        self.assertEqual(set(module['configured_active_pairs'](self.config)),{(self.timer,key) for key in targets})
        self.states[other]['context']={'id':'manual'}
        self.assertEqual([row['light'] for row in paths()],[self.light])
        self.allowed.remove(self.light)
        self.assertEqual(paths(),())
        self.allowed.add(self.light)
        params['target']['entity_id']=[self.light]
        self.assertEqual(paths(),())
        params['target']['entity_id']=[self.light,self.light]
        self.assertEqual(paths(),())

    def test_sequential_actuators_preserve_exact_steps_and_independent_effects(self):
        switch='switch.second'
        extra={'action':'switch.turn_on','target':{'entity_id':switch}}
        self.config['actions'].append(extra)
        self.trace['config']=copy.deepcopy(self.config)
        self.trace.update(last_step='action/2')
        self.trace['trace']['action/2']=[{'path':'action/2','timestamp':self.when,'result':{
            'running_script':False,'params':{'domain':'switch','service':'turn_on','service_data':{},'target':{'entity_id':[switch]}}}}]
        self.states[switch]=dict(self.states[self.light],entity_id=switch)
        self.allowed.add(switch)
        def paths():
            return module['project_active_paths'](self.trace,self.binding,'a'*32,current_config=self.config,
                get_state=self.states.get,can_use=self.allowed.__contains__,now=self.now,rule_enabled_since=self.enabled_since)
        self.assertEqual([(row.get('light') or row.get('switch'),row['step_number']) for row in paths()],
                         [(self.light,2),(switch,3)])
        self.states[switch]['context']={'id':'manual'}
        self.assertEqual([(row['light'],row['step_number']) for row in paths()],[(self.light,2)])
        self.trace['trace']['action/2'][0]['error']='unverified'
        self.assertEqual(paths(),())
        self.config['actions'].append(copy.deepcopy(extra))
        self.assertEqual(module['configured_active_pairs'](self.config),())

    def test_external_light_off_on_invalidates_even_if_now_on(self):
        self.states[self.light]['state']='off'
        self.assertIsNone(self.proof())
        self.states[self.light].update(state='on',context={'id':'manual'})
        self.assertIsNone(self.proof())

    def test_external_restart_expiry_cancel_and_unavailable(self):
        timer = self.states[self.timer]
        for state,context,expiry in [('active','competing',self.expiry),('active','run-context',self.now),
            ('idle','run-context',self.expiry),('unavailable','run-context',self.expiry)]:
            with self.subTest(state=state,context=context,expiry=expiry):
                timer.update(state=state,context={'id':context},attributes={'finishes_at':expiry})
                self.assertIsNone(self.proof())

    def test_explicit_target_permissions_and_no_templates(self):
        for entity in (self.timer,self.light):
            self.allowed.remove(entity)
            self.assertIsNone(self.proof())
            self.allowed.add(entity)
        self.config['actions'][0]['target']['entity_id']="{{ 'timer.zone' }}"
        self.assertIsNone(self.proof())

    def test_no_indirect_or_multi_targeting(self):
        params=self.trace['trace']['action/0'][0]['result']['params']
        params['target']['entity_id']=[self.timer,'timer.other']
        self.assertIsNone(self.proof())
        params['target']['entity_id']=[self.timer]
        params['service_data']['area_id']='somewhere'
        self.assertIsNone(self.proof())

    def test_preexisting_light_and_reported_after_run_only_for_attribute_change(self):
        self.states[self.light]['last_changed']=self.when - timedelta(milliseconds=1)
        self.assertIsNone(self.proof())

    def test_duplicate_steps_and_unsupported_trigger_types(self):
        self.trace['trace']['action/0'].append(self.trace['trace']['action/0'][0])
        self.assertIsNone(self.proof())
        self.trace['trace']['action/0'].pop()
        self.states[self.motion]['attributes']['device_class']='door'
        self.assertIsNone(self.proof())

    def test_assumed_restored_and_unavailable_output_do_not_prove_a_path(self):
        for entity in (self.timer,self.light):
            for flag in ('assumed_state','restored'):
                self.states[entity]['attributes'][flag]=True
                self.assertIsNone(self.proof())
                del self.states[entity]['attributes'][flag]
        self.states[self.light]['state']='unavailable'
        self.assertIsNone(self.proof())

    def test_only_the_recorded_then_branch_can_prove_the_pair(self):
        guard=[{'condition':'state','entity_id':self.motion,'state':'on'}]
        self.config={**self.config,'actions':[{'if':guard,'then':self.native_actions}]}
        self.trace['config']=copy.deepcopy(self.config)
        steps=self.trace['trace']
        for index in (0,1):
            path=f'action/0/then/{index}'
            steps[path]=steps.pop(f'action/{index}')
            steps[path][0]['path']=path
        steps['action/0']=[{'path':'action/0','result':{'choice':'then'}}]
        steps['action/0/if']=[{'path':'action/0/if','result':{'result':True}}]
        self.trace['last_step']='action/0/then/1'
        proof=self.proof()
        self.assertEqual((proof['step_number'],proof['output_step']),(2,'action/0/then/1'))
        self.assertEqual((proof['timer_step_number'],proof['timer_step']),(1,'action/0/then/0'))
        steps['action/0/if'][0]['result']['result']=False
        self.assertIsNone(self.proof())
        steps['action/0/if'][0]['result']['result']=True
        steps['action/0'][0]['result']['choice']='else'
        self.assertIsNone(self.proof())
        steps['action/0'][0]['result']['choice']='then'
        steps['action/0/else/0']=[]
        self.assertIsNone(self.proof())
        del steps['action/0/else/0']
        guard[0]['state']='off'
        self.assertIsNone(self.proof())

    def test_choice_needs_the_selected_branch_and_earlier_rejections(self):
        guard={'condition':'state','entity_id':self.motion,'state':'on'}
        earlier=[{'action':'timer.start','target':{'entity_id':'timer.other'}},
                 {'action':'light.turn_on','target':{'entity_id':'light.other'}}]
        branches=[{'conditions':[dict(guard,state='off')],'sequence':earlier},
                  {'conditions':[guard],'sequence':self.native_actions}]
        self.config={**self.config,'actions':[{'choose':branches}]}
        self.trace['config']=copy.deepcopy(self.config)
        self.assertEqual(module['configured_active_pairs'](self.config),
                         (('timer.other','light.other'),(self.timer,self.light)))
        steps=self.trace['trace']
        for index in (0,1):
            path=f'action/0/choose/1/sequence/{index}'
            steps[path]=steps.pop(f'action/{index}')
            steps[path][0]['path']=path
        steps['action/0']=[{'path':'action/0','result':{'choice':1}}]
        for index,outcome in enumerate((False,True)):
            key=f'action/0/choose/{index}'
            steps[key]=[{'path':key,'result':{'result':outcome}}]
        self.trace['last_step']='action/0/choose/1/sequence/1'
        proof=self.proof()
        self.assertEqual(proof['light'],self.light)
        self.assertEqual((proof['step_number'],proof['output_step']),(2,'action/0/choose/1/sequence/1'))
        self.assertEqual((proof['timer_step_number'],proof['timer_step']),(1,'action/0/choose/1/sequence/0'))
        steps['action/0/choose/0'][0]['result']['result']=True
        self.assertIsNone(self.proof())
        steps['action/0/choose/0'][0]['result']['result']=False
        steps['action/0'][0]['result']['choice']=True
        self.assertIsNone(self.proof())
        steps['action/0'][0]['result']['choice']=1
        steps['action/0/default/0']=[]
        self.assertIsNone(self.proof())
        del steps['action/0/default/0']
        branches[0]['conditions'][0]['state']='on'
        self.assertIsNone(self.proof())

    def test_literal_switch_and_timer_require_the_same_run_context(self):
        switch='switch.fixture'
        for config in (self.config,self.trace['config']):
            config['actions'][1]={'action':'switch.turn_on','target':{'entity_id':switch}}
        params=self.trace['trace']['action/1'][0]['result']['params']
        params.update(domain='switch',target={'entity_id':[switch]})
        self.states[switch]=dict(self.states[self.light],entity_id=switch)
        self.allowed.add(switch)
        proof=self.proof()
        self.assertEqual(proof['switch'],switch)
        self.assertNotIn('light',proof)
        self.assertEqual((proof['step_number'],proof['output_step']),(2,'action/1'))
        self.states[switch]['context']={'id':'manually-changed'}
        self.assertIsNone(self.proof())

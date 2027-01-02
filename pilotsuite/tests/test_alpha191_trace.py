"""Synthetic HA trace/config pairs. No connection, template evaluation or actions."""
from copy import deepcopy
import unittest

from ha_gateway import digest
from ha_insights import trace_observation


UID, RUN = 'fixture_rule', 'b'*32
GUARD, OUTPUT = 'binary_sensor.fixture', 'light.example'
ALLOWED = frozenset((GUARD, OUTPUT, 'input_boolean.pause', 'switch.relay', 'timer.local'))
LAST = 'action/24/conditions/1/entity_id/0'


def row(path, **result):
    return [dict(path=path, result=result)]


def fixture():
    config = dict(id=UID, alias='Alias to omit', variables={'x': '{{ never_evaluate }}'},
                  triggers=[dict(trigger='event', event_type='sample') for _ in range(6)],
                  actions=[dict(delay=1) for _ in range(24)]+[
                      dict(condition='or', conditions=[
                          dict(condition='state', entity_id='binary_sensor.other', state='on'),
                          dict(condition='state', entity_id=[GUARD], state='off')])])
    trace = {'trigger/5': row('trigger/5'), 'action/24': row('action/24', result=False),
             LAST: row(LAST, result=False, wanted_state='off', state='on')}
    return dict(domain='automation', item_id=UID, run_id=RUN, state='stopped', config=config,
                timestamp=dict(start='2026-11-01T00:10:05.002003+02:00', finish='2026-10-31T22:11:00Z'),
                script_execution='aborted', last_step=LAST, trace=trace, blueprint_inputs={'key':'private'})


def observe(raw, **options):
    args = dict(uid=UID, run_id=RUN, revision=digest(raw['config']), allowed=ALLOWED, digest=digest)
    return trace_observation(raw, **{**args, **options})


def command(entity=OUTPUT, service='turn_on'):
    return dict(domain=entity.partition('.')[0], service=service, target={'entity_id':[entity]},
                service_data={'brightness_pct':42})


class TraceObservation(unittest.TestCase):
    def test_terminal_or_arm_binds_to_exact_revision_without_exporting_private_content(self):
        raw = fixture()
        before = deepcopy(raw)
        self.assertEqual(observe(raw), dict(start='2026-10-31T22:10:05.002003Z', outcome='aborted', trigger=6,
                                             check=dict(entity=GUARD, state='on', wanted='off'), actions=[]))
        self.assertEqual(raw, before)
        self.assertIsNone(observe(raw, allowed=frozenset())['check'])
        revision = digest(raw['config'])
        raw['config']['variables']['x'] = 'rendered'
        self.assertIsNone(observe(raw, revision=revision))
        raw['config'] = dict(id=UID, use_blueprint={'input':raw['blueprint_inputs']})
        self.assertIsNone(observe(raw, revision=revision))

    def test_malformed_or_inconsistent_identity_drops_the_entire_trace(self):
        raw = fixture()
        for change in [dict(domain='script'), dict(state='running'), dict(item_id='other'),
                       dict(run_id='c'*32), dict(trace={}), dict(trace={'bad':None}),
                       dict(trace={str(i):[] for i in range(1025)}), dict(timestamp={}),
                       dict(timestamp={'start':'2026-01-01T10:00:00'}), dict(timestamp={'start':123}),
                       dict(timestamp={'start':'2026-02-31T10:00:00Z'}),
                       dict(config={'id':'other'}), dict(config={'id':UID,'x':'x'*524289})]:
            with self.subTest(keys=list(change)):
                self.assertIsNone(observe({**raw, **change}))
        for field in ('timestamp','config','trace','run_id','domain','state','item_id'):
            missing = dict(raw)
            del missing[field]
            self.assertIsNone(trace_observation(missing, UID, RUN, digest(raw['config']), ALLOWED, digest))
        raw['config']['sensitive_type'] = True
        revision = digest(raw['config'])
        raw['config']['sensitive_type'] = 1
        self.assertIsNone(observe(raw, revision=revision))

    def test_only_one_actual_trigger_path_with_an_in_range_config_index(self):
        raw = fixture()
        raw['trace']['trigger/1'] = row('trigger/1')
        self.assertIsNone(observe(raw)['trigger'])
        raw = fixture()
        raw['config']['triggers'] = [{'trigger':'state'}]*193
        for index, expected in [('191',192), ('192',None), ('-1',None), ('01',None)]:
            path = 'trigger/'+index
            self.assertEqual(observe(dict(raw, trace={path:row(path)}))['trigger'], expected)
        raw = fixture()
        raw['config']['triggers'].pop()
        self.assertIsNone(observe(raw)['trigger'])
        raw['config']['trigger'] = raw['config'].pop('triggers')[0]
        raw['trace'] = {'trigger/0':row('trigger/0')}
        self.assertEqual(observe(raw)['trigger'], 1)
        self.assertIsNone(observe(dict(raw,not_triggered=True)))
        raw['trace']['trigger/0'][0]['path'] = 'trigger/1'
        self.assertIsNone(observe(raw)['trigger'])

    def test_only_explicit_failed_local_state_leaf_at_last_path(self):
        for change in [dict(result=0),dict(result=True),dict(wanted_state='on'),
                       dict(state='unknown'),dict(state='off'),dict(entity_id='input_boolean.pause')]:
            raw = fixture()
            raw['trace'][LAST][0]['result'].update(change)
            self.assertIsNone(observe(raw)['check'])
        for change in [dict(condition='template'),dict(attribute='other'),{'for':1},
                       dict(entity_id=[GUARD,'input_boolean.pause']),dict(entity_id=OUTPUT),
                       dict(entity_id='binary_sensor.other'),dict(state='{{ x }}')]:
            raw = fixture()
            raw['config']['actions'][24]['conditions'][1].update(change)
            self.assertIsNone(observe(raw)['check'])
        raw = fixture()
        self.assertIsNone(observe(dict(raw,last_step='action/24'))['check'])
        raw['trace'][LAST] *= 2
        self.assertIsNone(observe(raw)['check'])
        raw = fixture()
        raw['config']['actions'][24]['condition'] = 'not'
        self.assertIsNone(observe(raw)['check'])

    def test_singular_global_condition_and_other_stop_kinds(self):
        raw = fixture()
        path = 'condition/0/entity_id/0'
        raw['config']['condition'] = dict(condition='state',entity_id='input_boolean.pause',state='on')
        raw.update(last_step=path,trace={path:row(path,result=False,state='off',wanted_state='on')},
                   script_execution='failed_conditions',timestamp=dict(start='2026-08-01T11:04:00Z'))
        result = observe(raw)
        self.assertEqual(result['check'],dict(entity='input_boolean.pause',state='off',wanted='on'))
        self.assertEqual(result['start'],'2026-08-01T11:04:00Z')
        self.assertEqual(result['outcome'],'aborted')
        for status, expected in [('finished','finished'),('error','error'),('cancelled','stopped'),(None,'stopped')]:
            result = observe(dict(raw,script_execution=status))
            self.assertEqual(result['outcome'],expected)
            self.assertIsNone(result['check'])

    def test_only_recorded_singleton_calls_six_maximum_never_device_outcomes(self):
        calls = [(OUTPUT,'turn_on'), ('switch.relay','turn_off'),('timer.local','start'),
                 ('timer.local','cancel'),(OUTPUT,'turn_off'),('switch.relay','turn_on'),(OUTPUT,'turn_off')]
        raw = fixture()
        raw['config']['actions'] = [dict(action=e.split('.')[0]+'.'+s,target={'entity_id':e}) for e,s in calls]
        raw.update(script_execution='finished',last_step='action/6',
                   trace={'action/'+str(i):row('action/'+str(i),params=command(e,s)) for i,(e,s) in enumerate(calls)})
        self.assertEqual(observe(raw)['actions'],[dict(entity=e,operation=e.split('.')[0]+'.'+s) for e,s in calls[:6]])
        raw['trace'] = {'action/0': row('action/0',result=True)}
        self.assertEqual(observe(raw)['actions'],[])

    def test_earlier_timer_then_aborted_action_is_not_a_failed_precondition(self):
        raw = fixture()
        raw['config']['actions'][0] = dict(action='timer.start', target={'entity_id':'timer.local'})
        params = command('timer.local', 'start')
        params['service_data'] = dict(duration=120, entity_id=['timer.local'])
        raw['trace']['action/0'] = row('action/0', params=params)
        result = observe(raw)
        self.assertEqual(result['actions'], [dict(entity='timer.local', operation='timer.start')])
        self.assertEqual(result['check'], dict(entity=GUARD, state='on', wanted='off'))
        raw['script_execution'] = 'failed_conditions'
        result = observe(raw)
        self.assertEqual(result['actions'], [])
        self.assertIsNone(result['check'])

    def test_core_mirrors_the_same_resolved_timer_in_both_fields(self):
        raw = fixture()
        params = command('timer.local', 'start')
        params['service_data'] = dict(duration=120, entity_id=['timer.local'])
        raw['config']['actions'] = [dict(action='timer.start', target={'entity_id':'timer.local'})]
        raw.update(script_execution='finished',last_step='action/0',
                   trace={'action/0': row('action/0',params=params)})
        self.assertEqual(observe(raw)['actions'],[dict(entity='timer.local',operation='timer.start')])
        for both in (['timer.other'], ['timer.local','timer.other'], None, []):
            params['service_data']['entity_id'] = both
            self.assertEqual(observe(raw)['actions'],[])

    def test_never_expand_selectors_foreign_ids_or_nested_condition_rows(self):
        raw = fixture()
        raw['config']['actions'] = [dict(action='light.turn_on',target={'entity_id':OUTPUT})]
        for change in [dict(service='toggle'),dict(domain='switch'),dict(target={'entity_id':'light.unrelated'}),
                       dict(target={'area_id':'room'}),dict(target={'entity_id':[OUTPUT,OUTPUT]}),
                       dict(target={'entity_id':OUTPUT,'device_id':'other'}),dict(service_data={'label_id':'room'}),
                       dict(service_data={'entity_id':OUTPUT}),dict(target=None),dict(service_data=[])]:
            raw['trace'] = {'action/0':row('action/0',params={**command(),**change})}
            self.assertEqual(observe(raw)['actions'],[])
        for path in ['condition/0','action/0/conditions/0','trigger/0','action/0/alias']:
            raw['trace'] = {path:row(path,params=command())}
            self.assertEqual(observe(raw)['actions'],[])
        raw['trace'] = {'action/0':row('action/0',params=command())}
        raw['trace']['action/0'][0]['error'] = 'Private diagnostic'
        self.assertEqual(observe(raw)['actions'],[])

    def test_rendered_nested_command_has_a_local_recorded_target_even_with_jinja(self):
        raw = fixture()
        path = 'action/0/choose/1/sequence/0'
        raw['config']['actions'] = [dict(choose=[dict(sequence=[]), dict(sequence=[
            dict(action='light.turn_on', target={'entity_id':'{{ selected_lamp }}'})])])]
        raw.update(run_id='example-run.2', script_execution='finished', last_step=path,
                   trace={path:row(path,params=command())})
        self.assertEqual(observe(raw,run_id=raw['run_id'])['actions'],[dict(entity=OUTPUT,operation='light.turn_on')])
        raw['trace'][path][0]['result']['params']['target'] = {'entity_id':'{{ selected_lamp }}'}
        self.assertEqual(observe(raw,run_id=raw['run_id'])['actions'],[])
        raw['run_id'] = 'x'*129
        self.assertIsNone(observe(raw, run_id=raw['run_id']))

    def test_conflicting_indices_and_ancestor_results_do_not_identify_a_blocker(self):
        raw = fixture()
        raw['trace']['trigger/5'][0]['changed_variables'] = {'trigger':{'idx':'1'}}
        raw['trace']['action/24'][0]['result']['result'] = True
        result = observe(raw)
        self.assertIsNone(result['trigger'])
        self.assertIsNone(result['check'])
        raw = fixture()
        raw['trace']['trigger/5'][0]['changed_variables'] = {'trigger':{'idx':'5'}}
        self.assertEqual(observe(raw)['trigger'],6)

class TimerArgumentEvidence(unittest.TestCase):
    def run_trace(self,cfg,trace,**extra):
        raw=fixture();raw['config']['actions']=cfg
        raw.update(trace=trace,script_execution='finished',last_step='action/0',**extra)
        return raw,observe(raw,timer_entities=frozenset({'timer.local'}))
    def test_native_trace_start_delta_zero_default_and_unknown_remain_distinct(self):
        e='timer.local'
        cfg=[dict(action='timer.start',target={'entity_id':e},data={'duration':'{{ unknown_macro() }}'}),
             dict(choose=[dict(conditions=[],sequence=[dict(action='timer.change',target={'entity_id':e},data={'duration':'{{ delta }}'})])]),
             dict(action='timer.start',target={'entity_id':e}),
             dict(action='timer.start',target={'entity_id':e},data={'duration':0}),
             dict(action='timer.start',target={'entity_id':e},data={'duration':'{{ unknown_macro() }}'})]
        def native(svc,values):
            return dict(domain='timer',service=svc,target={'entity_id':[e]},service_data=values)
        trace={'action/0':row('action/0',params=native('start',dict(duration='00:07:00',entity_id=[e]))),
               'action/1/choose/0/sequence/0':row('action/1/choose/0/sequence/0',params=native('change',dict(duration=-90))),
               'action/2':row('action/2',params=native('start',{})),
               'action/3':row('action/3',params=native('start',dict(duration=0))),
               'action/4':row('action/4',params=native('start',dict(duration='{{ omitted }}')))}
        raw,got=self.run_trace(cfg,trace)
        self.assertEqual([(x['operation'],x['argument'],x['seconds']) for x in got['timer_calls']],
            [('timer.start','recorded',420),('timer.change','recorded',-90),('timer.start','not_explicit',None),
             ('timer.start','recorded',0),('timer.start','unresolved',None)])
        self.assertNotIn('timer_calls',observe(raw));self.assertNotIn('unknown_macro',str(got));self.assertNotIn('omitted',str(got))
    def test_proof_rejects_mismatched_target_operation_branch_and_double_iteration(self):
        e='timer.local'
        cfg=[dict(action='timer.start',target={'entity_id':e},data={'duration':120})]
        def native(**kw):
            return dict(domain='timer',service='start',target={'entity_id':[e]},service_data={'duration':120})|kw
        raw,got=self.run_trace(cfg,{'action/0':row('action/0',params=native())});self.assertEqual(got['timer_calls'][0]['seconds'],120)
        for path,rows in [
          ('action/1',row('action/1',params=native())),
          ('action/0',row('action/0',params=native(service='change'))),
          ('action/0',row('action/0',params=native(target={'entity_id':[e,'timer.foreign']}))),
          ('action/0',row('action/0',params=native(service_data={'duration':120,'entity_id':['timer.foreign']}))),
          ('action/0',row('action/0',params=native(target={'area_id':'house'}))),
          ('action/0',row('action/0',params=native())*2)]:
            _,got=self.run_trace(cfg,{path:rows});self.assertEqual(got['timer_calls'],[],(path,rows))
        raw,got=self.run_trace(cfg,{'action/0':row('action/0',params=native(service_data={'duration':121}))})
        self.assertEqual(got['timer_calls'][0]['argument'],'unresolved');self.assertIsNone(got['timer_calls'][0]['seconds'])
        self.assertEqual(observe(raw,timer_entities=frozenset())['timer_calls'],[])
        raw,got=self.run_trace(cfg,{'action/0':row('action/0',params=native(service_data={'duration':True}))})
        self.assertIsNone(got['timer_calls'][0]['seconds']);self.assertNotIn('timer_calls',observe(raw))
        raw['script_execution']='failed_conditions';self.assertEqual(observe(raw,timer_entities=frozenset({e}))['timer_calls'],[])
    def test_bad_non_template_literal_cannot_certify_valid_resolved_duration(self):
        e='timer.local'
        native=dict(domain='timer',service='start',target={'entity_id':e},service_data={'duration':120})
        for invalid in (False,None,-1,0.5,'not a duration','{{ unfinished',{'minutes':2},['2:00']):
            with self.subTest(invalid=invalid):
                cfg=[dict(action='timer.start',target={'entity_id':e},data={'duration':invalid})]
                _,result=self.run_trace(cfg,{'action/0':row('action/0',params=native)})
                self.assertEqual(result['timer_calls'][0]['argument'],'unresolved')
                self.assertIsNone(result['timer_calls'][0]['seconds'])

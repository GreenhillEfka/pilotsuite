"""Synthetic exact retained stock trace shapes; no HA import, run or query."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from importlib import import_module
from pathlib import Path
import sys
from types import ModuleType
import unittest

# Load the actual pure modules and their relative imports without starting the
# integration package (whose __init__ requires a genuine HA instance).
package = ModuleType('_ps_rule_stop_timeout_source_fixture')
package.__path__ = [str(Path(__file__).resolve().parents[2] / 'custom_components/pilotsuite_single_action')]
sys.modules[package.__name__] = package
provenance = import_module(package.__name__ + '.brain_provenance')
BINDING=provenance.BrainBinding('binary_sensor.zone','automation.rule','rule_id',frozenset({'binary_sensor.motion','binary_sensor.guard'}))
START=datetime(2026,1,1,10,0,tzinfo=timezone.utc)
READ=lambda entity:entity in BINDING.inputs
UNKNOWN={'status':'unknown','coverage':'retained_qualified_only'}
FIELD='observed_wait_timeout_stops'


def fixture(kind='wait_template', timeout=0, *, run='a'*32, offset=0, ordinal=1):
    wait={kind:('{{ false }}{# SYNTHETIC_PRIVATE #}' if kind=='wait_template' else [{'trigger':'event','event_type':'synthetic_private'}]),
          'timeout':timeout, 'continue_on_timeout':False}
    # Flat prior steps are observed as direct paths; the following step does
    # not appear in the terminal trace. No service is actually called here.
    configs=[{'delay':1} for _ in range(ordinal)]+[wait,{'event':'synthetic_private_never'}]
    current={'id':'rule_id','triggers':[{'trigger':'state','entity_id':'binary_sensor.motion','from':'off','to':'on'}],
             'conditions':[{'condition':'state','entity_id':'binary_sensor.guard','state':'on'}],'actions':configs}
    at=lambda ms:START+timedelta(seconds=offset,milliseconds=ms)
    def row(path,ms,**fields):return [{'path':path,'timestamp':at(ms),**fields}]
    step='action/'+str(ordinal)
    observed_wait={'remaining':0.0,'completed':False,**({'trigger':None} if kind=='wait_for_trigger' else {})}
    traces={
        'trigger/0':row('trigger/0',1,changed_variables={'trigger':{
            'platform':'state','idx':'0','id':'0','entity_id':'binary_sensor.motion',
            'from_state':{'entity_id':'binary_sensor.motion','state':'off'},
            'to_state':{'entity_id':'binary_sensor.motion','state':'on','context':{'id':'synthetic-cause'}}}}),
        'condition/0':row('condition/0',2,result={'result':True}),
        'condition/0/entity_id/0':row('condition/0/entity_id/0',3,result={'result':True,'wanted_state':'on','state':'on'}),
        **{'action/'+str(i):row('action/'+str(i),4+i,result={'delay':1}) for i in range(ordinal)},
        step:row(step,4+ordinal,error='TimeoutError',result={'wait':observed_wait,'timeout':True})}
    raw={'domain':'automation','item_id':'rule_id','run_id':run,'state':'stopped','script_execution':'aborted','last_step':step,
         'timestamp':{'start':at(0),'finish':at(100)},'blueprint_inputs':None,'config':deepcopy(current),
         'context':{'id':'synthetic-run','parent_id':'synthetic-cause'},'trace':traces}
    return current,raw


def review(config, rows, readable=READ):
    return provenance.retained_literal_condition_review(rows,BINDING,config,readable)


def expected_timeout(raw,count=1):
    return {'count':count,'latest_finished_at':raw['timestamp']['finish'].isoformat()}


def condition_blocked(raw):
    raw=deepcopy(raw);raw['run_id']='b'*32;raw['script_execution']='failed_conditions';raw['last_step']='condition/0/entity_id/0'
    raw['trace']={k:v for k,v in raw['trace'].items() if not k.startswith('action/')}
    raw['trace']['condition/0'][0]['result']['result']=False
    raw['trace']['condition/0/entity_id/0'][0]['result'].update(result=False,state='off')
    return raw


def condition_passed(raw):
    raw=deepcopy(raw);raw['run_id']='c'*32;raw['script_execution']='finished'
    action=raw['trace'][raw['last_step']][0];action.pop('error');action['result']['wait']['completed']=True;action['result'].pop('timeout')
    ordinal=int(raw['last_step'].rsplit('/',1)[1])+1;path='action/'+str(ordinal)
    raw['trace'][path]=[{'path':path,'timestamp':raw['timestamp']['finish']-timedelta(milliseconds=1),'result':{'event':'synthetic_private_never'}}]
    raw['last_step']=path
    return raw


class RuleStopTimeoutTests(unittest.TestCase):
    def test_exact_explicit_timeout_abort_both_wait_types_and_direct_paths(self):
        for kind in ('wait_template','wait_for_trigger'):
            for timeout in (0,1.5,'{{ 4 }}{# SYNTHETIC_PRIVATE #}'):
                for ordinal in (0,1,3):
                    with self.subTest(kind=kind,timeout=timeout,ordinal=ordinal):
                        config,raw=fixture(kind,timeout,ordinal=ordinal)
                        self.assertEqual(review(config,[raw]),{**UNKNOWN,FIELD:expected_timeout(raw)})
                        self.assertIsNone(provenance.project_trace(raw,BINDING,raw['run_id']))
                        self.assertIsNone(provenance.project_literal_global_condition(raw,BINDING,raw['run_id'],config,READ))

    def test_existing_condition_denominator_and_oldest_unchanged(self):
        config,raw=fixture();blocked=condition_blocked(raw);passed=condition_passed(raw)
        base={'status':'observed','coverage':'retained_qualified_only','condition':'binary_sensor.guard','qualified':2,
              'blocked':1,'passed':1,'oldest':START.isoformat()}
        self.assertEqual(review(config,[blocked,passed]),base)
        self.assertEqual(review(config,[blocked,raw,passed]),{**base,FIELD:expected_timeout(raw)})
        self.assertEqual(review(config,[raw,raw,blocked,passed,raw]),{**base,FIELD:expected_timeout(raw)})
        self.assertEqual(review(config,[{'run_id':str(i)} for i in range(5)]+[raw]),UNKNOWN)
        # Never inspect a sixth retained row; duplicated IDs cannot inflate evidence.
        _,newer=fixture(run='d'*32,offset=1)
        inspected=[]
        def stream():
            for item in (raw,newer,newer,blocked,passed,None):
                inspected.append(item);yield item
        got=review(config,stream())
        self.assertEqual(len(inspected),5)
        self.assertEqual(got,{**base,FIELD:expected_timeout(newer,2)})
        self.assertNotIn('synthetic',str(got).lower());self.assertNotIn('action/',str(got))
        six=[fixture(run=str(i)*32,offset=i)[1] for i in range(6)]
        self.assertEqual(review(config,reversed(six)),{**UNKNOWN,FIELD:expected_timeout(six[5],5)})

    def test_unknown_or_wrong_stock_terminal_evidence_never_counts(self):
        for name,change in {
            'running':lambda r:r.update(state='running'), 'finished':lambda r:r.update(script_execution='finished'),
            'cancelled':lambda r:r.update(script_execution='cancelled'), 'generic aborted':lambda r:r['trace'][r['last_step']][0].pop('result'),
            'top error':lambda r:r.update(error='TimeoutError'), 'not triggered':lambda r:r.update(not_triggered=True),
            'blueprint':lambda r:r.update(blueprint_inputs={}), 'foreign rule':lambda r:r.update(item_id='other'),
            'foreign domain':lambda r:r.update(domain='script'), 'bad run':lambda r:r.update(run_id=''),
            'bad context':lambda r:r['context'].update(parent_id='other'),
            'wrong trigger':lambda r:r['trace']['trigger/0'][0]['changed_variables']['trigger'].update(idx='1'),
            'manual':lambda r:r['trace'].pop('trigger/0'), 'wrong config':lambda r:r['config'].update(alias='changed'),
            'condition false':lambda r:r['trace']['condition/0'][0]['result'].update(result=False),
            'guard unknown':lambda r:r['trace']['condition/0/entity_id/0'][0]['result'].update(state='unknown'),
            'no finish':lambda r:r['timestamp'].pop('finish'), 'finish before start':lambda r:r['timestamp'].update(finish=START-timedelta(seconds=1)),
            'naive finish':lambda r:r['timestamp'].update(finish=START.replace(tzinfo=None)),
            'future finish':lambda r:r['timestamp'].update(finish=datetime(2999,1,1,tzinfo=timezone.utc)),
            'action before guard':lambda r:r['trace'][r['last_step']][0].update(timestamp=START),
            'wrong timestamp order':lambda r:r['trace']['action/0'][0].update(timestamp=START+timedelta(milliseconds=50)),
            'wrong last path':lambda r:r.update(last_step='action/0'),
            'later path':lambda r:r['trace'].update({'action/2':[{'path':'action/2'}]}),
            'missing prior path':lambda r:r['trace'].pop('action/0'),
            'child path':lambda r:r['trace'].update({'action/1/sequence/0':[{}]}),
            'wrong entry path':lambda r:r['trace'][r['last_step']][0].update(path='action/0'),
            'duplicate entry':lambda r:r['trace'][r['last_step']].append(deepcopy(r['trace'][r['last_step']][0])),
            'other error':lambda r:r['trace'][r['last_step']][0].update(error='TimeoutError: private'),
            'child id':lambda r:r['trace'][r['last_step']][0].update(child_id={}),
            'template error':lambda r:r['trace'][r['last_step']][0].update(template_errors=[]),
            'malformed variables':lambda r:r['trace'][r['last_step']][0].update(changed_variables=[]),
            'unexpected result':lambda r:r['trace'][r['last_step']][0]['result'].update(extra=True),
            'wrong marker':lambda r:r['trace'][r['last_step']][0]['result'].update(timeout=1),
            'completed':lambda r:r['trace'][r['last_step']][0]['result']['wait'].update(completed=True),
            'coerced completion':lambda r:r['trace'][r['last_step']][0]['result']['wait'].update(completed=0),
            'remaining bool':lambda r:r['trace'][r['last_step']][0]['result']['wait'].update(remaining=False),
            'remaining positive':lambda r:r['trace'][r['last_step']][0]['result']['wait'].update(remaining=0.1),
            'partial wait':lambda r:r['trace'][r['last_step']][0]['result']['wait'].pop('completed'),
            'hidden result':lambda r:r['trace'][r['last_step']][0]['result']['wait'].update(private='synthetic_private'),
        }.items():
            with self.subTest(name=name):
                config,raw=fixture();change(raw)
                self.assertNotIn(FIELD,review(config,[raw]))
        config,raw=fixture('wait_for_trigger');raw['trace'][raw['last_step']][0]['result']['wait']['trigger']={'id':'synthetic'}
        self.assertEqual(review(config,[raw]),UNKNOWN)
        config,raw=fixture();self.assertEqual(review(config,[raw],lambda entity:entity.endswith('motion')),UNKNOWN)

    def test_explicit_and_current_typed_configuration_only(self):
        changes={
            'continue true':lambda r:r.update(continue_on_timeout=True), 'missing policy':lambda r:r.pop('continue_on_timeout'),
            'coerced policy':lambda r:r.update(continue_on_timeout=0),'dynamic policy':lambda r:r.update(continue_on_timeout='{{ false }}'),
            'missing timeout':lambda r:r.pop('timeout'),'null timeout':lambda r:r.update(timeout=None),
            'bool timeout':lambda r:r.update(timeout=False),'disabled':lambda r:r.update(enabled=False),
            'continue error':lambda r:r.update(continue_on_error=True),'unknown action type':lambda r:r.update(delay=0),
            'opaque extra key':lambda r:r.update(private='synthetic_private'),
        }
        for name,change in changes.items():
            with self.subTest(name=name):
                config,raw=fixture();change(config['actions'][1]);raw['config']=deepcopy(config)
                self.assertEqual(review(config,[raw]),UNKNOWN)
        # Python considers bool False == 0; a revision must preserve the types.
        config,raw=fixture();raw['config']['actions'][1]['continue_on_timeout']=0
        self.assertEqual(review(config,[raw]),UNKNOWN)
        config,raw=fixture();raw['config']['actions'][1]['timeout']=False
        self.assertEqual(review(config,[raw]),UNKNOWN)
        config,raw=fixture();config['actions'][0]={'choose':[]};raw['config']=deepcopy(config)
        self.assertEqual(review(config,[raw]),UNKNOWN)


if __name__=='__main__':unittest.main()

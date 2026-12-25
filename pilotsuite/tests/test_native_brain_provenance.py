import unittest
from types import SimpleNamespace
from pathlib import Path
from runpy import run_path
module = run_path(str(Path(__file__).resolve().parents[2] /
                      'custom_components/pilotsuite_single_action/brain_provenance.py'))
BrainBinding = module['BrainBinding']
bind_native_scope = module['bind_native_scope']
project_trace = module['project_trace']
read_brain_run = module['read_brain_run']

class ProvenanceTests(unittest.IsolatedAsyncioTestCase):
    async def test_no_read_after_denial_and_discard_revocation(self):
        access={'binary_sensor.zone','automation.rule','sensor.ok'}
        auth=SimpleNamespace(is_admin=True,permissions=SimpleNamespace(check_entity=lambda entity, policy:entity in access))
        async def scope():
            return bind_native_scope(auth,'binary_sensor.zone','automation.rule','rule_id',
                ['sensor.ok','sensor.hidden'],{'automation.rule'})
        calls=[]
        async def read(key,run):
            self.assertEqual((await scope()).inputs,frozenset({'sensor.ok'}))
            calls.append(key)
            access.remove('automation.rule')
            return {'secret':'must not survive'}
        self.assertIsNone(await read_brain_run(resolve_scope=scope,read_trace=read,run_id='a'*32))
        self.assertEqual(calls,['automation.rule_id'])
        self.assertIsNone(await read_brain_run(resolve_scope=scope,read_trace=read,run_id='a'*32))
        self.assertEqual(len(calls),1)
        access.add('automation.rule')
        auth.is_admin=False
        self.assertIsNone(await read_brain_run(resolve_scope=scope,read_trace=read,run_id='a'*32))
        self.assertEqual(len(calls),1)

    def test_rendered_target_is_neither_dispatch_nor_effect(self):
        step={'result':{'running_script':False,'params':{'domain':'light','service':'turn_on',
              'target':{'entity_id':'light.allowed'},'service_data':{}}}}
        extract=module['resolved_step_targets']
        self.assertEqual(extract([step],lambda x:x=='light.allowed'),('light.allowed',))
        self.assertEqual(extract([step],lambda x:False),())
        step['result']['params']['service_data']['area_id']='other'
        self.assertEqual(extract([step],lambda x:True),())
        del step['result']['params']['service_data']['area_id']
        step['error']='action failed'
        self.assertEqual(extract([step],lambda x:True),())

    def test_action_step_is_run_not_dispatch(self):
        binding=BrainBinding('binary_sensor.zone','automation.rule','rule_id',frozenset({'sensor.ok'}))
        run='a'*32
        raw={'domain':'automation','item_id':'rule_id','run_id':run,'state':'stopped','script_execution':'finished','last_step':'action/0',
             'context':{'id':'private-run','parent_id':'private-trigger'},
             'trace':{'trigger/0':[{'changed_variables':{'trigger':{
                'platform':'state','entity_id':'sensor.ok',
                'to_state':{'entity_id':'sensor.ok','context':{'id':'private-trigger'}}}}}],
                'action/0':[{'path':'action/0','result':{'result':True},'secret':'no leak'}]}}
        receipt=project_trace(raw,binding,run)
        self.assertEqual(receipt,{'status':'confirmed_run','input':'sensor.ok','rule':'automation.rule',
                                  'action_path':'action/0','action_dispatch':'unconfirmed','effect':'unconfirmed'})
        raw['trace']['condition/0']=raw['trace'].pop('action/0')
        self.assertIsNone(project_trace(raw,binding,run))


class HistoricalPinProofTests(unittest.TestCase):
    def setUp(self):
        from dataclasses import replace
        self.replace=replace
        self.revision=run_path(str(Path(__file__).resolve().parents[2] /
                      'custom_components/pilotsuite_single_action/automation_yaml.py'))['revision']
        self.config={'id':'rule_id','trigger':[{'platform':'state','entity_id':'sensor.ok'}],
                     'action':[{'service':'light.turn_on','target':{'entity_id':'light.allowed'}}]}
        self.digest=module['historical_config_revision'](self.config,self.revision)
        self.values=dict(actor='human',session='browser_session',anchor='binary_sensor.zone',owner_id='a'*32,
            rule='automation.rule',rule_id='b'*32,native_id='rule_id',area_id='zone_area',tag='zone',
            owner_labels={'habitus_zone','zone'},rule_labels={'zone'},revision=self.digest)
        self.token=self.make_token()
        self.basis=module['HistoricalPinBasis']('automation.rule',self.digest,self.token,object(),object(),object())
        self.row={'started':'2026-12-24T00:00:00+00:00','input':'sensor.ok','rule':'automation.rule',
                  'action_path':'action/0','resolved_targets':['light.allowed']}

    def make_token(self, **changes):
        return module['historical_pin_token'](b'k'*32,**{**self.values,**changes})

    def attach(self, rows, recorded, after=None):
        return module['attach_historical_pin_receipts'](rows,recorded,self.basis,after or self.basis)

    def test_exact_canonical_config_not_action_index_alone(self):
        from copy import deepcopy
        project=module['historical_config_revision']
        self.assertEqual(self.digest,self.revision(self.config))
        self.assertEqual(project(dict(reversed(list(self.config.items()))),self.revision),self.digest)
        changed=deepcopy(self.config);changed['action'][0]['target']['entity_id']='light.other'
        self.assertNotEqual(project(changed,self.revision),self.digest)
        self.assertEqual(self.attach([self.row],{0:project(changed,self.revision)}),[self.row])

    def test_unknown_oversized_or_nonliteral_config_denies_without_evaluation(self):
        project=module['historical_config_revision']
        loop={};loop['loop']=loop
        for bad in (None,[],{'bad':float('nan')},{'bad':float('inf')},{'bad':2**257},
                    {'bad':object()},{'bad':'x'*48001},{'bad':[None]*257},{'bad':(1,2)},
                    {1:'not key'},loop):
            with self.subTest(kind=type(bad).__name__):
                self.assertIsNone(project(bad,lambda _raw:self.fail('unsafe config passed to digest')))
        self.assertIsNone(project({'ok':True},lambda _:'not digest'))

    def test_token_is_opaque_and_bound_to_scope(self):
        self.assertRegex(self.token,r'^[0-9a-f]{64}$');self.assertNotEqual(self.token,self.digest)
        self.assertEqual(self.token,self.make_token(owner_labels={'zone','habitus_zone'}))
        for change in (dict(actor='other'),dict(session='other'),dict(owner_id='c'*32),dict(rule_id='c'*32),
                       dict(anchor='binary_sensor.other'),dict(native_id='other'),dict(area_id='other'),
                       dict(rule_labels={'zone','other'}),dict(revision='c'*64)):
            self.assertNotEqual(self.token,self.make_token(**change))
        for change in (dict(session=None),dict(rule_id=''),dict(owner_labels={'habitus_zone'}),
                       dict(rule_labels={'zone','x'*129}),dict(revision=None)):
            self.assertIsNone(self.make_token(**change))

    def test_unique_exact_revision_only(self):
        marked=self.attach([self.row],{0:self.digest})
        self.assertEqual(marked,[{**self.row,'historical_pin_revision':self.token}])
        self.assertNotIn('historical_pin_revision',self.row)
        self.assertEqual(self.attach([self.row],{}),[self.row])
        duplicate={**self.row,'resolved_targets':['light.other']}
        self.assertEqual(self.attach([self.row,duplicate],{0:self.digest,1:self.digest}),[self.row,duplicate])
        different={**self.row,'started':'2026-12-24T00:01:00+00:00'}
        self.assertEqual(self.attach([self.row,different],{0:self.digest}),[marked[0],different])

    def test_held_revision_or_object_replacement_denies_pin_only(self):
        for change in (dict(revision='d'*64),dict(token='d'*64),dict(owner_row=object()),
                       dict(rule_row=object()),dict(runtime=object()),dict(rule='automation.other')):
            after=self.replace(self.basis,**change)
            self.assertEqual(self.attach([self.row],{0:self.digest},after),[self.row])
        self.assertEqual(module['attach_historical_pin_receipts']([self.row],{0:self.digest},self.basis,None),[self.row])

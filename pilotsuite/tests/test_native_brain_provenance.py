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

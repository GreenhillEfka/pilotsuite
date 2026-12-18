from copy import deepcopy
from unittest import TestCase

from pilotsuite.core.brain_device_receipt import direct_light_action, observed_light_receipt

ID = 'light.fixture'
CTX = 'fixture-context-12345678'
WHEN = '2026-01-01T10:00:00Z'
RAW = dict(state='stopped',script_execution='finished',context={'id':CTX},
           trace={'action/0':[dict(timestamp=WHEN,result={'running_script':False,'params':
               {'domain':'light','service':'turn_on','target':{'entity_id':ID},'service_data':{}}})]})
EVENT = dict(entity_id=ID,old_state={'entity_id':ID,'state':'off'},
             new_state={'entity_id':ID,'state':'on','last_changed':WHEN,'context':{'id':CTX}})

class SeparateReceiptTests(TestCase):
    def test_exact_native_context_and_approved_target(self):
        action=direct_light_action(RAW,'action/0',ID)
        report=observed_light_receipt(action,EVENT)
        self.assertEqual(report['kind'],'device')
        self.assertNotIn(CTX,repr(report))
        self.assertIsNone(direct_light_action(RAW,'action/0','light.other'))
        event=deepcopy(EVENT);event['new_state']['context']['id']='wrong'
        self.assertIsNone(observed_light_receipt(action,event))

    def test_dynamic_area_competitor_and_group_are_not_receipts(self):
        for target in ({'area_id':'kitchen'},{'entity_id':[ID,'light.other']}):
            raw=deepcopy(RAW);raw['trace']['action/0'][0]['result']['params']['target']=target
            self.assertIsNone(direct_light_action(raw,'action/0',ID))
        event=deepcopy(EVENT);event['new_state']['last_changed']='2026-01-01T10:00:16Z'
        self.assertIsNone(observed_light_receipt(direct_light_action(RAW,'action/0',ID),event))

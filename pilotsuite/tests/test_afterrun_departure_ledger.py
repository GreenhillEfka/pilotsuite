import importlib
import unittest
from datetime import datetime,timezone
from unittest.mock import AsyncMock,patch
from test_afterrun_review import package
ledger=importlib.import_module(package.__name__+'.afterrun_departure_ledger')
enrollment=importlib.import_module(package.__name__+'.afterrun_enrollment')
lifecycle=importlib.import_module(package.__name__+'.afterrun_observer_lifecycle')

def dt(value):return datetime.fromtimestamp(value,timezone.utc)
def row(entity,state,t,ctx='initial',**attrs):return dict(entity_id=entity,state=state,last_updated=dt(t),context={'id':ctx},attributes=attrs)

class LedgerTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.binding=('binary_sensor.demo','automation.demo','ab'*32,'input_number.demo','timer.demo')
        self.anchor,self.rule,_,self.helper,self.timer=self.binding
        guards=tuple(enrollment.Guard(role,'input_boolean.g'+str(i),'off') for i,role in
            enumerate(('manual_override','productive_hold','forgetting_safeguard')))
        self.enrolled=enrollment.ObserverEnrollment(self.binding,guards)
        self.bound=lifecycle.Boundary(self.binding,1,100,10)
        self.proof={'binding':self.binding,'native_rule_id':'demo','baseline':5}
        self.initial={entity:row(entity,value,98) for entity,value in [(self.anchor,'on'),(self.helper,'5'),(self.timer,'idle'),*((g.entity,'off') for g in guards)]}
        self.now=self.initial.copy();self.record={entity:[r] for entity,r in self.now.items()}
        self.ledger=ledger.DepartureLedger(self.enrolled,self.proof,5,6)
        self.assertTrue(self.ledger.begin(self.bound,self.initial))
    def event(self,kind,entity,t,**values):return self.ledger.consume(dict(kind=kind,entity_id=entity,at=dt(t),**values),self.bound)
    def edge(self,entity,state,t,ctx='edge',**attrs):
        before=self.now[entity];after=row(entity,state,t,ctx,**attrs);self.now[entity]=after;self.record[entity].append(after)
        return self.event('state',entity,t,before=before,after=after)
    def timer_run(self,t,run_id):
        self.assertTrue(self.edge(self.anchor,'off',t,'depart'+str(t)))
        self.assertTrue(self.event('automation_start',self.rule,t+.1,data={'entity_id':self.rule,'item_id':'demo','run_id':run_id},context={'id':'run'+str(t),'parent_id':'depart'+str(t),'user_id':None}))
        self.assertEqual(self.ledger.expected_start_context(),'run'+str(t))
        self.assertTrue(self.event('native_start',self.timer,t+.2,context_id='run'+str(t)))
        self.assertTrue(self.edge(self.timer,'active',t+.3,'run'+str(t),finishes_at=dt(t+301)))
        self.assertTrue(self.event('timer_event',self.timer,t+.4,event_type='timer.started'))
    def context_proof(self,end):return ledger.RecorderContextAttestation(self.bound,end,ledger._digest(self.ledger.initial,self.ledger.edges))
    async def test_return_and_natural_finish_accounted_without_quality(self):
        self.timer_run(110,'a'*32)
        self.assertTrue(self.edge(self.anchor,'on',120,'return'))
        self.assertTrue(self.edge(self.timer,'idle',411,'timeridle'))
        self.assertTrue(self.event('timer_event',self.timer,412,event_type='timer.finished',finished_at=dt(411)))
        self.timer_run(420,'b'*32)
        self.assertTrue(self.edge(self.timer,'idle',721,'timeridle2'))
        self.assertTrue(self.event('timer_event',self.timer,722,event_type='timer.finished',finished_at=dt(721)))
        with patch.object(ledger,'finish_candidate',new=AsyncMock(return_value={'verified':True})) as trace:
            self.assertTrue(await self.ledger.verify_traces(is_current=lambda:True,resolve=None,read_trace=None))
            self.assertEqual(trace.await_count,2)
        result=self.ledger.reconcile(boundary=self.bound,end=900,final=self.now,rows=self.record,current=True,context_proof=self.context_proof(900))
        self.assertEqual(result,{'status':'reconciled_accounting','departures':2,'returns':1,'without_observed_return':1,
            'owned_finishes':2,'trace_verified':2,'unresolved':0,'recorder_reconciled':True,'quality_available':False})
    async def test_unqualified_departure_not_omitted_and_recorder_mismatch(self):
        self.assertTrue(self.edge(self.anchor,'off',110));self.assertTrue(self.edge(self.anchor,'on',120));self.assertTrue(self.edge(self.anchor,'off',130))
        self.record[self.anchor].pop(2)
        result=self.ledger.reconcile(boundary=self.bound,end=140,final=self.now,rows=self.record,current=True,context_proof=self.context_proof(140))
        self.assertEqual((result['departures'],result['returns'],result['unresolved']),(2,1,2));self.assertFalse(result['recorder_reconciled']);self.assertFalse(result['quality_available'])
    async def test_unconfirmed_writer_and_scope_revocation_close_generation(self):
        self.timer_run(110,'a'*32);self.assertTrue(self.edge(self.anchor,'on',115))
        self.assertFalse(self.event('invalidate',self.timer,116,reason='unconfirmed_timer_call'))
        self.assertFalse(self.edge(self.anchor,'off',120));result=self.ledger.summary()
        self.assertEqual((result['departures'],result['returns'],result['unresolved']),(1,1,1));self.assertFalse(result['quality_available'])
    async def test_old_generation_helper_change_fail_closed(self):
        self.assertTrue(self.edge(self.anchor,'off',110));self.assertFalse(self.edge(self.helper,'6',120))
        self.assertEqual(self.ledger.summary()['departures'],1);self.assertFalse(self.ledger.valid)
        self.assertFalse(self.ledger.begin(self.bound,self.initial))

    async def test_unavailable_context_proof_is_not_recorder_reconciliation(self):
        self.assertTrue(self.edge(self.anchor,'off',110))
        report=self.ledger.reconcile(boundary=self.bound,end=130,final=self.now,rows=self.record,current=True)
        self.assertEqual(report['departures'],1);self.assertEqual(report['unresolved'],1)
        self.assertFalse(report['recorder_reconciled']);self.assertFalse(report['quality_available'])

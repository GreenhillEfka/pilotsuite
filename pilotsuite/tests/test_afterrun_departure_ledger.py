import importlib
import unittest
from datetime import datetime,timezone
from unittest.mock import AsyncMock,patch
from test_afterrun_review import package
ledger=importlib.import_module(package.__name__+'.afterrun_departure_ledger')
enrollment=importlib.import_module(package.__name__+'.afterrun_enrollment')
lifecycle=importlib.import_module(package.__name__+'.afterrun_observer_lifecycle')
paired=importlib.import_module(package.__name__+'.afterrun_paired_horizon')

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
    def timer_run(self,t,run_id,duration=300):
        self.assertTrue(self.edge(self.anchor,'off',t,'depart'+str(t)))
        self.assertTrue(self.event('automation_start',self.rule,t+.1,data={'entity_id':self.rule,'item_id':'demo','run_id':run_id},context={'id':'run'+str(t),'parent_id':'depart'+str(t),'user_id':None}))
        self.assertEqual(self.ledger.expected_start_context(),'run'+str(t))
        self.assertTrue(self.event('native_start',self.timer,t+.2,context_id='run'+str(t)))
        self.assertTrue(self.edge(self.timer,'active',t+.3,'run'+str(t),finishes_at=dt(t+duration+1)))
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
        self.assertEqual(paired.paired_horizon_accounting(self.ledger)['status'],'window_not_predeclared')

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

    def fixed_window(self,baseline,variant,seconds=2500):
        self.proof=dict(self.proof,baseline=baseline,path='action/0/choose/0/sequence/0')
        self.initial[self.helper]=row(self.helper,str(baseline),98)
        self.now=self.initial.copy();self.record={entity:[r] for entity,r in self.now.items()}
        self.ledger=ledger.DepartureLedger(self.enrolled,self.proof,baseline,variant,window_seconds=seconds)
        self.assertTrue(self.ledger.begin(self.bound,self.initial))

    def completed_run(self,t,run_id,baseline,returned=None,extra_seconds=0):
        d=baseline*60+extra_seconds
        self.timer_run(t,run_id,d)
        if returned is not None and returned<t+d+1:self.assertTrue(self.edge(self.anchor,'on',returned,'return'+str(t)))
        self.assertTrue(self.edge(self.timer,'idle',t+d+1,'idle'+str(t)))
        self.assertTrue(self.event('timer_event',self.timer,t+d+2,event_type='timer.finished',finished_at=dt(t+d+1)))
        if returned is not None and returned>=t+d+2:self.assertTrue(self.edge(self.anchor,'on',returned,'return'+str(t)))
        path=self.proof['path']
        return {'trace':{path:[{'path':path,'timestamp':dt(t+.15),'result':{'running_script':False,'params':{
            'domain':'timer','service':'start','target':{'entity_id':self.timer},'service_data':{'duration':{'seconds':d}}}}}]}}

    async def verify_and_seal(self,traces,end):
        with patch.object(ledger,'finish_candidate',new=AsyncMock(side_effect=traces)):
            self.assertTrue(await self.ledger.verify_traces(is_current=lambda:True,resolve=None,read_trace=None))
        self.ledger.reconcile(boundary=self.bound,end=end,final=self.now,rows=self.record,current=True,context_proof=self.context_proof(end))
        return paired.paired_horizon_accounting(self.ledger)

    async def test_fixed_common_horizon_all_departures_positive_accounting_only(self):
        for baseline,variant in ((5,6),(5,7),(7,6),(7,5)):
            self.fixed_window(baseline,variant)
            a=self.completed_run(110,'a'*32,baseline,returned=120)
            b=self.completed_run(1500,'b'*32,baseline)
            result=await self.verify_and_seal([a,b],2601)
            self.assertEqual(result['status'],'paired_horizons_complete_action_scope_unproven',result)
            self.assertEqual((result['departures'],result['resolved'],result['returns'],result['no_observed_return_within_horizon']),(2,2,1,1))
            self.assertFalse(result['quality_available']);self.assertFalse(result['action_scope_complete'])
            inputs=paired.paired_timing_inputs(self.ledger)
            self.assertEqual(len(inputs),2)
            self.assertEqual((inputs[0].baseline_seconds,inputs[0].candidate_seconds,inputs[0].horizon_seconds),(baseline*60,variant*60,max(baseline,variant)*60+120))
            self.assertAlmostEqual(inputs[0].return_gap,9.85,places=5)
            self.assertIsNone(inputs[1].return_gap)

    async def test_late_return_outside_common_horizon_is_not_credited(self):
        self.fixed_window(5,6)
        a=self.completed_run(110,'a'*32,5,returned=700)
        b=self.completed_run(1500,'b'*32,5)
        result=await self.verify_and_seal([a,b],2601)
        self.assertEqual((result['resolved'],result['returns'],result['no_observed_return_within_horizon']),(2,0,2))

    async def test_partial_cutoff_overlap_and_ambiguous_equality_withhold_denominator(self):
        for mode in ('short','overlap','equal','wrong_trace','stop_early'):
            self.fixed_window(5,6,seconds=800 if mode=='short' else 2500)
            a=self.completed_run(110,'a'*32,5,returned=410.15 if mode=='equal' else 120)
            b=self.completed_run(420 if mode in ('overlap','short') else 1500,'b'*32,5)
            if mode=='wrong_trace':b={'trace':{}}
            result=await self.verify_and_seal([a,b],901 if mode=='short' else 1900 if mode=='stop_early' else 2601)
            self.assertNotEqual(result['status'],'paired_horizons_complete_action_scope_unproven',mode)
            self.assertIsNone(paired.paired_timing_inputs(self.ledger))
            self.assertEqual(result['departures'],2)
            self.assertFalse(result['quality_available'])

    async def test_unknown_dropout_manual_foreign_writer_never_attest(self):
        for failure in ('unknown','manual_timer','foreign_writer','dropout'):
            self.fixed_window(5,6)
            self.completed_run(110,'a'*32,5,returned=120)
            if failure=='unknown':self.assertFalse(self.edge(self.anchor,'unknown',500))
            elif failure=='dropout':self.ledger.invalidate('coverage_lost')
            else:self.assertFalse(self.event('invalidate',self.timer,500,reason=failure))
            result=paired.paired_horizon_accounting(self.ledger)
            self.assertEqual(result['status'],'window_unconfirmed',failure)
            self.assertEqual(result['departures'],1)
            self.assertEqual(result['resolved'],0)
            self.assertIsNone(paired.paired_timing_inputs(self.ledger))
            self.assertFalse(result['quality_available'])

    async def test_all_legal_variants_common_denominator_and_ties(self):
        for baseline,grid,expected in ((7,(5,30,1),(5,6,8,9)),(5,(5,30,1),(6,7)),(7,(5,30,2),(5,9))):
            self.fixed_window(baseline,expected[0],seconds=2500)
            self.proof['grid']=grid
            self.ledger=ledger.DepartureLedger(self.enrolled,self.proof,baseline,expected[0],window_seconds=2500)
            self.assertTrue(self.ledger.begin(self.bound,self.initial))
            with patch.object(paired,'SERVER_WINDOW_SECONDS',2500):
                plan=paired.fixed_horizon_plan(self.proof)
                self.assertEqual(plan.variants,expected)
                a=self.completed_run(110,'a'*32,baseline,returned=120)
                b=self.completed_run(1300,'b'*32,baseline)
                await self.verify_and_seal([a,b],2601)
                result=paired.common_horizon_accounting(self.ledger,plan)
                self.assertEqual(result['status'],'common_horizons_complete_action_scope_unproven',result)
                self.assertEqual((result['departures'],result['resolved'],result['returns']),(2,2,1))
                self.assertEqual([row['minutes'] for row in result['counts']],sorted((baseline,*expected)))
                self.assertTrue(all(row['observed_returns_before_delay']==1 for row in result['counts']))
                self.assertFalse(result['quality_available']);self.assertFalse(result['action_scope_complete'])

    async def test_any_variant_tie_or_longest_horizon_excludes_all_counts(self):
        for mode in ('tie_other_variant','short_longest_variant','early_end','outcome_selected','unknown'):
            self.fixed_window(5,6,seconds=500 if mode=='short_longest_variant' else 1000)
            self.proof['grid']=(5,30,1)
            window=self.ledger._window_seconds
            self.ledger=ledger.DepartureLedger(self.enrolled,self.proof,5,6,
                window_seconds=None if mode=='outcome_selected' else window)
            self.assertTrue(self.ledger.begin(self.bound,self.initial))
            with patch.object(paired,'SERVER_WINDOW_SECONDS',window):
                plan=paired.fixed_horizon_plan(self.proof)
                trace=self.completed_run(110,'a'*32,5,returned=530.15 if mode=='tie_other_variant' else 120)
                if mode=='unknown':self.ledger.invalidate('coverage_lost')
                else:await self.verify_and_seal([trace],750 if mode=='early_end' else 601 if mode=='short_longest_variant' else 1101)
                result=paired.common_horizon_accounting(self.ledger,plan)
                self.assertIsNone(result['counts'],mode)
                self.assertEqual(result['departures'],1)
                self.assertFalse(result['quality_available'])

    def test_fixed_plan_grid_edges_and_no_clamp(self):
        for baseline,grid,expected in ((5,(5,30,1),(6,7)),(29,(5,30,1),(27,28,30)),
                                     (30,(5,30,1),(28,29)),(6,(6,30,2),(8,)),(7,(5,30,2),(5,9))):
            plan=paired.fixed_horizon_plan(dict(self.proof,baseline=baseline,grid=grid))
            self.assertEqual(plan.variants,expected)
            self.assertEqual(plan.seconds,paired.SERVER_WINDOW_SECONDS)
        for baseline,grid in ((5,(5,30,3)),(5,(5,30,0)),(5,(5,30,True)),(4,(1,30,1)),(6,(5,30,2))):
            self.assertIsNone(paired.fixed_horizon_plan(dict(self.proof,baseline=baseline,grid=grid)))

    async def test_common_horizon_preserves_actual_trace_offset_and_descriptive_counts(self):
        self.fixed_window(7,8,seconds=1000)
        self.proof['grid']=(5,30,1)
        self.ledger=ledger.DepartureLedger(self.enrolled,self.proof,7,8,window_seconds=1000)
        self.assertTrue(self.ledger.begin(self.bound,self.initial))
        with patch.object(paired,'SERVER_WINDOW_SECONDS',1000):
            plan=paired.fixed_horizon_plan(self.proof)
            trace=self.completed_run(110,'a'*32,7,returned=510.15,extra_seconds=30)
            await self.verify_and_seal([trace],1101)
            result=paired.common_horizon_accounting(self.ledger,plan)
            self.assertEqual(result['status'],'common_horizons_complete_action_scope_unproven',result)
            self.assertEqual(self.ledger.cases[0].trace_seconds,450)
            self.assertEqual([row['observed_returns_before_delay'] for row in result['counts']],[0,0,1,1,1])
            self.assertEqual([row['observed_returns_after_delay'] for row in result['counts']],[1,1,0,0,0])
            self.assertFalse(result['quality_available'])

    def same_rule_completion(self):
        self.fixed_window(5,6)
        start={'action':'timer.start','target':{'entity_id':self.timer},'data':{'duration':300}}
        def when(key):return [{'condition':'trigger','id':key}]
        self.proof['config']={'triggers':[{'trigger':'state','entity_id':self.anchor,'to':'off','id':'away'},
            {'trigger':'state','entity_id':'binary_sensor.motion','to':'on','id':'pulse'},
            {'trigger':'event','event_type':'timer.finished','event_data':{'entity_id':self.timer},'id':'done'}],
            'actions':[{'choose':[{'conditions':when('away'),'sequence':[start]},
                                  {'conditions':when('done'),'sequence':[{'stop':'Completed'}]}]},
                       {'if':when('pulse'),'then':[start]}]}
        self.ledger=ledger.DepartureLedger(self.enrolled,self.proof,5,6,window_seconds=2500)
        self.assertTrue(self.ledger.begin(self.bound,self.initial))
        self.timer_run(110,'a'*32)
        self.assertTrue(self.edge(self.timer,'idle',411,'timeridle'))
        self.assertTrue(self.event('timer_event',self.timer,412,event_type='timer.finished',finished_at=dt(411),
                                   context_id='natural_finish',user_id=None))
        def event(parent='natural_finish',run='b'*32):
            return self.event('automation_start',self.rule,412.1,
                data={'entity_id':self.rule,'item_id':'demo','run_id':run},
                context={'id':'completion_run','parent_id':parent,'user_id':None})
        return event

    async def test_exact_completion_branch_requires_independent_trace(self):
        emit=self.same_rule_completion()
        self.assertTrue(emit())
        case,=self.ledger.cases
        self.assertFalse(case.completion_trace_verified)
        proof=self.proof
        paths={'trigger/2','action/0','action/0/choose/0','action/0/choose/0/conditions/0',
               'action/0/choose/1','action/0/choose/1/conditions/0','action/0/choose/1/sequence/0'}
        completion={'domain':'automation','item_id':'demo','run_id':'b'*32,'config':proof['config'],
                    'state':'stopped','script_execution':'finished','context':{'id':'completion_run','parent_id':'natural_finish','user_id':None},
                    'trace':{path:[{'path':path}] for path in paths}}
        completion['trace']['trigger/2'][0]['changed_variables']={'trigger':{'id':'done','platform':'event','event':{
            'event_type':'timer.finished','time_fired':dt(412),'context':{'id':'natural_finish'},
            'data':{'entity_id':self.timer,'finished_at':dt(411)}}}}
        completion['trace']['action/0/choose/1/sequence/0'][0]['result']={'stop':'Completed','error':False}
        async def resolve():return proof
        from copy import deepcopy
        bridge=importlib.import_module(package.__name__+'.afterrun_run_bridge')
        for mode in ('wrong_parent','wrong_trigger','missing_time','unexpected_action','service_call','wrong_stop'):
            bad=deepcopy(completion)
            if mode=='wrong_parent':bad['context']['parent_id']='foreign'
            elif mode=='wrong_trigger':bad['trace']['trigger/2'][0]['changed_variables']['trigger']['id']='pulse'
            elif mode=='missing_time':del bad['trace']['trigger/2'][0]['changed_variables']['trigger']['event']['time_fired']
            elif mode=='unexpected_action':bad['trace']['action/1']=[{'path':'action/1'}]
            elif mode=='service_call':bad['trace']['action/0'][0]['result']={'params':{'domain':'timer','service':'start'}}
            else:bad['trace']['action/0/choose/1/sequence/0'][0]['result']['stop']='Other'
            async def bad_read(*_):return bad
            self.assertFalse(await bridge.finish_completion_candidate(case.completion_run,resolve=resolve,read_trace=bad_read),mode)
        async def read(*_):return completion
        self.assertTrue(await bridge.finish_completion_candidate(case.completion_run,resolve=resolve,read_trace=read))
        with patch.object(ledger,'finish_candidate',new=AsyncMock(return_value={'verified':True})):
            self.assertTrue(await self.ledger.verify_traces(is_current=lambda:True,resolve=resolve,read_trace=read))
        self.assertTrue(case.completion_trace_verified)
        self.assertFalse(case.unresolved)
        self.assertFalse(self.ledger.summary()['quality_available'])

    async def test_foreign_completion_duplicate_or_missing_trace_fails_closed(self):
        emit=self.same_rule_completion()
        self.assertFalse(emit(parent='unrelated_pulse'))
        self.assertFalse(self.ledger.valid)
        emit=self.same_rule_completion();self.assertTrue(emit())
        self.assertFalse(emit(run='c'*32));self.assertFalse(self.ledger.valid)
        self.same_rule_completion()
        async def resolve():return self.proof
        with patch.object(ledger,'finish_candidate',new=AsyncMock(return_value={'verified':True})):
            self.assertTrue(await self.ledger.verify_traces(is_current=lambda:True,resolve=resolve,read_trace=None))
        self.assertTrue(self.ledger.cases[0].unresolved)
        self.assertFalse(self.ledger.summary()['quality_available'])

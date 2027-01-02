"""Synthetic direct-stage timing model; no Home Assistant instance or socket."""
import unittest
from unittest.mock import patch
from tests.new_domain import test_app_access as fixture
from tests.new_domain.test_zone_insights import row,SECOND
import ha_insights as report
from ha_rules import _helper_template

M='binary_sensor.pre_motion'; H='input_boolean.presence'; L='light.individual'
P='input_number.presence_duration'; N='input_number.light_duration'
A='automation.presence_end'; B='automation.light_end'

def mid(c): return 'registry:'+c*32

def rule(uid,source,helper,op,target):
    return dict(id=uid,trigger=[dict(platform='state',entity_id=source,**{'from':'on','to':'off','for':{'minutes':_helper_template('duration',helper)}})],
                action=[dict(service=op,target={'entity_id':target})],condition=[],mode='restart')

class Timing(unittest.TestCase):
    def setUp(self):
        c=fixture.AppAccess(); c.setUp(); self.addCleanup(c.doCleanups)
        self.call,self.client=c.request,c.client
        self.home=h=c.client.home
        h['entities'][0].update(platform='template',unique_id='hub',created_at=0,modified_at=0)
        def add(eid,key,kind,state='on',attrs=None):
            h['entities'].append(dict(entity_id=eid,id=key*32,platform=kind,unique_id='fixture-'+key,
                labels=['Flur'],area_id='test',disabled_by=None,hidden_by=None,created_at=0,modified_at=0))
            h['states'].append(dict(entity_id=eid,state=state,attributes=attrs or {}))
        add(M,'4','fixture',attrs={'device_class':'motion'})
        add(H,'5','input_boolean');add(L,'6','fixture')
        add(P,'7','input_number','2',{'unit_of_measurement':'min','min':0,'max':6,'step':1})
        add(N,'8','input_number','1',{'unit_of_measurement':'min','min':1,'max':5,'step':2})
        add(A,'9','automation',attrs={'id':'presence-end'});add(B,'b','automation',attrs={'id':'light-end'})
        self.client.rules[A]=rule('presence-end',M,P,'input_boolean.turn_off',H)
        self.client.rules[B]=rule('light-end',H,N,'light.turn_off',L)
        self.snap=self.call('/snapshot')
        self.assertNotIn('fixture-',str(self.snap))
        self.assertFalse(any(c['type'].startswith('history/') for c in self.client.commands))
        self.addCleanup(lambda:self.assertEqual(self.client.writes,[]))
        self.assertEqual(len(self.snap.get('timing_models',[])),2,self.snap.get('rows',{}).get('programs'))
        self.model=self.snap['timing_models'][1]
        self.payload=dict(ref=self.snap['layout_ref'],mode='timing',members=[mid('4'),mid('5'),mid('6')])
    def records(self):
        return {M:[row(t,s) for t,s in [(0,'on'),(10,'off'),(70,'on'),(100,'off'),(280,'on'),(300,'off'),(500,'on'),(550,'off'),(750,'on'),(780,'off')]],
                H:[row(t,s,None) for t,s in [(0,'on'),(420,'off'),(500,'on'),(600,'off'),(750,'on')]],
                L:[row(t,s,None) for t,s in [(0,'on'),(480,'off'),(500,'on')]]}
    def request(self,raw=None,payload=None,mutation=None):
        commands=[]; orig=fixture.gateway.Link.ask
        def ask(link,kind,**args):
            if kind=='history/history_during_period':
                commands.append(args)
                if mutation:mutation()
                return {k:v for k,v in (raw or self.records()).items() if k in args['entity_ids']}
            return orig(link,kind,**args)
        with patch.object(fixture.gateway.Link,'ask',ask),patch.object(report,'clock_us',return_value=900*SECOND):
            result=self.call('/insights',payload or self.payload)
        return result,commands
    def test_exact_common_intervals_independent_and_joint(self):
        r,cmd=self.request()
        self.assertEqual(r.get('status'),'insights',r)
        self.assertEqual(r['model'],self.model)
        self.assertEqual(r['windows'],[[10*SECOND,70*SECOND],[100*SECOND,280*SECOND],[300*SECOND,500*SECOND]])
        self.assertEqual(r['excluded'],dict(left_edge=0,right_edge=1,broken=0,early_end=1,unset_target=0))
        self.assertEqual(r['common_us'],900*SECOND)
        self.assertEqual(set(cmd[0]['entity_ids']),{M,H,L})
        self.assertFalse(r['complete']);self.assertEqual(len(cmd),1)
        self.assertEqual(self.model['stages'][0]['parameter']['variants'],[0,1,2,3,4]);self.assertEqual(self.model['stages'][1]['parameter']['variants'],[1,3])
        r,cmd=self.request(payload=self.payload|{'members':[mid('4'),mid('5')]})
        self.assertEqual((r['streams'],set(cmd[0]['entity_ids'])),(2,{M,H}))
    def test_conflicts_before_and_after_read_or_foreign(self):
        for members in [[mid('5'),mid('4')],[mid('4'),mid('5'),mid('8')],[mid('4')],[mid('4'),mid('4')]]:
            r,cmd=self.request(payload=self.payload|{'members':members});self.assertEqual((r['status'],len(cmd)),('selection_expired',0))
        param=next(s for s in self.home['states'] if s['entity_id']==P)
        for patch_value in ['3','unavailable']:
            with patch.dict(param,{'state':patch_value}):
                r,cmd=self.request();self.assertEqual((r['status'],len(cmd)),('selection_expired',0))
        r,cmd=self.request(mutation=lambda:param.update(state='3'));self.assertEqual((r['status'],len(cmd)),('selection_expired',1))
    def test_no_model_for_two_raw_motions_or_ambiguous_template_or_missing_grid(self):
        for change in (lambda:self.client.rules[B]['trigger'][0].update(entity_id='binary_sensor.template'),
                       lambda:next(s for s in self.home['states'] if s['entity_id']==N)['attributes'].update(step=2,min=0),
                       lambda:self.client.rules[B].update(condition=[{'condition':'state','entity_id':H,'state':'off'}])):
            from copy import deepcopy
            old=deepcopy(self.client.rules); old_states=deepcopy(self.home['states'])
            change(); self.assertEqual(len(self.call('/snapshot').get('timing_models',[])),1)
            self.client.rules=old;self.home['states']=old_states
        self.home['entities'].append(dict(entity_id='binary_sensor.peer',id='c'*32,platform='fixture',unique_id='peer',labels=['Flur'],area_id='test',disabled_by=None,hidden_by=None,created_at=0,modified_at=0))
        self.home['states'].append(dict(entity_id='binary_sensor.peer',state='on',attributes={'device_class':'motion'}))
        self.assertFalse(self.call('/snapshot').get('timing_models'))
    def test_gap_and_left_edge(self):
        raw=self.records(); raw[M]=[row(t,s) for t,s in [(0,'off'),(20,'on'),(30,'off'),(40,'unknown'),(50,'off'),(75,'on'),(100,'off'),(120,'on')]]
        raw[H]=[row(0,'on',None)];raw[L]=[row(0,'on',None)]
        r,_=self.request(raw)
        self.assertEqual(r['coverage'],'gaps');self.assertEqual(r['windows'],[[100*SECOND,120*SECOND]])
        self.assertEqual(r['excluded']['left_edge'],2);self.assertEqual(r['excluded']['broken'],1)
        self.assertEqual(r['common_us'],890*SECOND)
    def test_zero_and_same_tick_no_false_hold(self):
        param=next(s for s in self.home['states'] if s['entity_id']==P)
        param.update(state='0')
        snap=self.call('/snapshot'); self.assertEqual(snap['timing_models'][1]['stages'][0]['parameter']['variants'],[0,1,2])
        raw={M:[row(t,s) for t,s in [(0,'on'),(10,'off'),(70,'on'),(100,'off'),(170,'on')]],
             H:[row(t,s,None) for t,s in [(0,'on'),(10,'off'),(70,'on')]],L:[row(0,'on',None)]}
        r,_=self.request(raw,payload=self.payload|{'ref':snap['layout_ref']})
        self.assertEqual(r['windows'],[[100*SECOND,170*SECOND]])
        self.assertEqual(r['excluded']['unset_target'],1)
    def test_revision_changed_during_history_never_publishes(self):
        r,cmd=self.request(mutation=lambda:self.client.rules[B].update(mode='single'))
        self.assertEqual((r['status'],len(cmd)),('selection_expired',1))

from datetime import datetime, timezone
from pathlib import Path
from runpy import run_path
import unittest

normalize=run_path(str(Path(__file__).resolve().parents[2] /
                        'custom_components/pilotsuite_single_action/afterrun_evidence.py'))['normalize']
ANCHOR,HELPER,TIMER='binary_sensor.demo','input_number.demo','timer.demo'
B=(ANCHOR,'automation.demo','r1',HELPER,TIMER)
PATH='action/0/choose/0/sequence/0'


def at(n):
    return datetime.fromtimestamp(n,timezone.utc).isoformat()


def row(entity,value,t,ctx,attrs=None):
    return dict(entity_id=entity,state=value,last_updated=at(t),context={'id':ctx},attributes=attrs or {})


def fixture():
    before,after=row(ANCHOR,'on',999,'old'),row(ANCHOR,'off',1000,'cause')
    raw=dict(run_id='a'*32,domain='automation',item_id='demo',config={'id':'demo'},script_execution='finished',
             state='stopped',context={'id':'run','parent_id':'cause'},trace={
                 'trigger/0':[{'changed_variables':{'trigger':{
                     'platform':'state','entity_id':ANCHOR,'from_state':before,'to_state':after}}}],
                 PATH:[{'path':PATH,'timestamp':at(1001),'result':{'running_script':False,'params':{
                     'domain':'timer','service':'start','target':{'entity_id':TIMER},
                     'service_data':{'duration':{'seconds':620}}}}}],
             })
    return raw,dict(binding=B,native_rule_id='demo',config=raw['config'],baseline=10,anchor_rows=[after],
                    timer_rows=[row(TIMER,'active',1002,'run',{'finishes_at':at(1621)}),row(TIMER,'idle',1621,'finish')],
                    coverage=(999,1700),nominal_at=lambda h,t:10,guard_clear=lambda a,b:True,
                    completion_at=1621,trace_checked=True)


class EvidenceTest(unittest.TestCase):
    def test_exact_complete_receipt(self):
        raw,kw=fixture()
        got=normalize(raw,**kw)
        self.assertEqual(got['trace_duration'],620)
        self.assertEqual(got['start'],1001)
        self.assertIsNone(got['return_at'])

    def test_finished_event_guard_and_time_window_are_required(self):
        for override in [dict(completion_at=None),dict(completion_at=1619),dict(guard_clear=lambda a,b:False),
                         dict(nominal_at=lambda h,t:8),dict(trace_checked=False)]:
            raw,kw=fixture()
            self.assertIsNone(normalize(raw,**(kw|override)))

    def test_mismatch_and_unavailable_reject(self):
        raw,kw=fixture()
        self.assertIsNone(normalize(raw,**(kw|{'config':{'id':'other'}})))
        kw['anchor_rows'].append(row(ANCHOR,'unavailable',1100,'bad'))
        self.assertIsNone(normalize(raw,**kw))

    def test_restart_is_not_a_completed_independent_episode(self):
        raw,kw=fixture()
        kw['timer_rows'].insert(1,row(TIMER,'active',1200,'other',{'finishes_at':at(1800)}))
        self.assertIsNone(normalize(raw,**kw))

    def test_idle_then_finish_on_native_deadline(self):
        for idle,firing,valid in ((1621,1621.002,True),(1621.002,1621,False),
                                  (1620.997,1621,False),(1621,1626.001,False)):
            with self.subTest(idle=idle,firing=firing):
                raw,kw=fixture()
                kw['timer_rows'][1]=row(TIMER,'idle',idle,'finish')
                kw['completion_at']=firing
                self.assertEqual(normalize(raw,**kw) is not None,valid)

    def test_fractional_trace_time_does_not_override_native_deadline(self):
        raw,kw=fixture()
        kw['timer_rows'][0]['attributes']['finishes_at']=at(1620.9)
        kw['timer_rows'][1]=row(TIMER,'idle',1620.95,'finish')
        kw['completion_at']=1620.96
        self.assertIsNotNone(normalize(raw,**kw))
        kw['guard_clear']=lambda *_:False
        self.assertIsNone(normalize(raw,**kw))

    def test_pinned_core_duplicate_exact_target_only(self):
        for duplicate in (TIMER,[TIMER],['timer.other'],[TIMER,'timer.other'],['all'],[TIMER,TIMER],None):
            with self.subTest(duplicate=duplicate):
                raw,kw=fixture()
                params=raw['trace'][PATH][0]['result']['params']
                params['target']={'entity_id':[TIMER]}
                params['service_data']={'duration':620,'entity_id':duplicate}
                self.assertEqual(normalize(raw,**kw) is not None,duplicate in (TIMER,[TIMER]))
        raw,kw=fixture();raw['trace'][PATH][0]['result']['params']['service_data']={'duration':620,'entity_id':[TIMER],'area_id':'other'}
        self.assertIsNone(normalize(raw,**kw))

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
        h["devices"].append(dict(id="d4"*16,name="Fiction motion",area_id="test",labels=[]))
        h["entities"][-1]["device_id"]="d4"*16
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

    def phase_case(self):
        from tests.test_alpha200_time_policy import inventory,ref
        # The added timebox has area-label metadata. Make the previously
        # legacy-only test area's true anchor label explicit, not inferred.
        next(a for a in self.home["areas"] if a["area_id"]=="test")["labels"]=["Flur"]
        inventory(self.home)
        values={"input_datetime.start":"00:00:00","input_datetime.stop":"00:02:00",
                "input_datetime.early":"00:04:00","input_datetime.late":"00:08:00"}
        for row in self.home["states"]:
            if row["entity_id"] in values:row["state"]=values[row["entity_id"]]
        self.snap=self.call('/snapshot')
        by={x["entity_id"]:x for x in self.snap["rows"]["time_sources"]}
        draft=dict(phases=[dict(phase="nacht",after=ref(by["input_datetime.start"]),before=ref(by["input_datetime.stop"])),
                           dict(phase="tag",after=ref(by["input_datetime.early"]),before=ref(by["input_datetime.late"]))],
                   zone=dict(mode="inherit"),module=dict(mode="inherit",base="house"))
        payload=self.payload|{"ref":self.snap["layout_ref"],"phase_draft":draft}
        def tz_ask(link,kind,**args):
            if kind=="get_config":return dict(time_zone="UTC")
            return original(link,kind,**args)
        original=fixture.gateway.Link.ask
        return payload,patch.object(fixture.gateway.Link,"ask",tz_ask)
    def test_same_windows_current_phase_only_no_extra_recorder_scope(self):
        payload,timezone=self.phase_case()
        with timezone:r,cmd=self.request(payload=payload)
        self.assertEqual(r.get('status'),'insights',r)
        self.assertEqual(r['windows'],[[10*SECOND,70*SECOND],[100*SECOND,280*SECOND],[300*SECOND,500*SECOND]])
        q=r["phase_comparison"]
        self.assertEqual(q["basis"],"current_phase_draft")
        self.assertEqual(q["historical_phase_evidence"],"not_read")
        self.assertEqual(q["draft"],payload["phase_draft"]);self.assertFalse(q["write_supported"])
        self.assertEqual(q["assignments"],[{"phase":"nacht","status":"assigned"},{"phase":"nacht","status":"assigned"},{"phase":"tag","status":"assigned"}])
        self.assertEqual(len(cmd),1);self.assertEqual(set(cmd[0]["entity_ids"]),{M,H,L})
        self.assertNotIn("phase_comparison",self.request(payload={k:v for k,v in payload.items() if k!="phase_draft"})[0])
    def test_phase_shift_changes_departure_only_and_never_uses_retired_source(self):
        payload,timezone=self.phase_case()
        payload["phase_draft"]["module"]=dict(mode="shift",base="house",minutes=2)
        with timezone:r,cmd=self.request(payload=payload)
        self.assertEqual(r["phase_comparison"]["assignments"],[{"phase":None,"status":"gap"},{"phase":None,"status":"gap"},{"phase":None,"status":"gap"}])
        self.assertEqual(len(cmd),1)
        p=next(x for x in self.home["states"] if x["entity_id"]=="input_datetime.start")
        with timezone:
            r,cmd=self.request(payload=payload,mutation=lambda:p.update(state="00:01:00"))
        self.assertEqual((r["status"],len(cmd)),("selection_expired",1))
        with timezone:r,cmd=self.request(payload=payload)
        self.assertEqual((r["status"],len(cmd)),("selection_expired",0))
    def test_owner_and_malformed_phase_intent_never_expand_other_modes(self):
        payload,timezone=self.phase_case()
        for bad in (payload|dict(mode="habitus"),payload|dict(phase_draft=[]),payload|dict(phase_draft=payload["phase_draft"]|{"exception":{"after":"00:00","before":"00:01"}})):
            with timezone:r,cmd=self.request(payload=bad)
            self.assertNotEqual(r["status"],"insights");self.assertFalse(cmd)
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        with timezone:r,cmd=self.request(payload=payload)
        self.assertNotEqual(r["status"],"insights");self.assertFalse(cmd)
    def test_derived_motion_never_passes_for_an_independent_upstream_report(self):
        entry=next(x for x in self.home["entities"] if x["entity_id"]==M)
        for platform in ("template","group","filter","bayesian","threshold"):
            with patch.dict(entry,{"platform":platform}):
                r,cmd=self.request()
                self.assertEqual((r["status"],len(cmd)),("selection_expired",0))
                self.assertFalse(self.call('/snapshot').get('timing_models'))
        self.snap=self.call('/snapshot')
        with patch.dict(entry,{"device_id":None}):
            self.assertFalse(self.call('/snapshot').get('timing_models'))
        state=next(x for x in self.home["states"] if x["entity_id"]==M)
        with patch.dict(state["attributes"],{"is_group":True}):
            self.assertFalse(self.call('/snapshot').get('timing_models'))

    def _local_rule(self,n=1,*,enabled=True,rival=False):
        eid=f'automation.timing_extra_{n}'
        uid=f'local-extra-{n}'
        self.home["entities"].append(dict(entity_id=eid,id=f'{10000+n:032x}',
            platform="automation",unique_id=uid,labels=["Flur"],area_id="test",
            disabled_by=None,hidden_by=None,created_at=0,modified_at=0))
        self.home["states"].append(dict(entity_id=eid,state="on" if enabled else "off",attributes={"id":uid}))
        cfg=rule(uid,M,P,'input_boolean.turn_off',H)
        if not rival:cfg["condition"]=[{"condition":"state","entity_id":M,"state":"off"}]
        self.client.rules[eid]=cfg
        return eid
    def _fresh_payload(self):
        snap=self.call('/snapshot')
        return snap,self.payload|{"ref":snap["layout_ref"]}
    def _config_reads(self):
        return [v["entity_id"] for v in self.client.commands if v["type"]=="automation/config"]
    def test_existing_snapshot_reads_only_original_admitted_configs_no_history(self):
        third=self._local_rule()
        self.client.commands.clear();snap,payload=self._fresh_payload()
        self.assertEqual(len(snap["timing_models"]),2)
        self.assertEqual(sorted(self._config_reads()),sorted([A,B,third]))
        self.assertFalse(any(c["type"].startswith("history/") for c in self.client.commands))
        # Unrelated local body/title edits need not suppress identical eligible
        # stages. It is still read in the bounded active local census.
        self.client.rules[third]["alias"]="Title changed"
        self.client.commands.clear();r,cmd=self.request(payload=payload)
        self.assertEqual(r["status"],"insights");self.assertEqual(len(cmd),1)
        self.assertEqual(sorted(self._config_reads()),sorted([A,B,third]*2))
        self.assertEqual(set(cmd[0]["entity_ids"]),{M,H,L})
    def test_local_rule_definition_missing_and_budget_exceeded_are_not_absence_proof(self):
        third=self._local_rule();snap,payload=self._fresh_payload()
        self.assertEqual(len(snap["timing_models"]),2)
        self.client.rules.pop(third)
        r,cmd=self.request(payload=payload)
        self.assertEqual((r["status"],len(cmd)),("selection_expired",0))
        self.assertFalse(self.call('/snapshot').get('timing_models'))
        self.client.rules[third]=rule('local-extra-1',M,P,'input_boolean.turn_off',H)
        self.client.rules[third]['condition']=[{"condition":"state","entity_id":M,"state":"off"}]
        # 2 original +63 extra active rules exceed the explicit local limit.
        for n in range(2,64):self._local_rule(n)
        self.client.commands.clear();snap,payload=self._fresh_payload()
        self.assertFalse(snap.get('timing_models'))
        self.assertEqual(len(self._config_reads()),65) # unchanged ordinary scan
        self.assertFalse(any(c["type"].startswith("history/") for c in self.client.commands))
    def test_disabled_added_rule_free_but_activation_during_history_rejects(self):
        third=self._local_rule(enabled=False,rival=True)
        r,cmd=self.request();self.assertEqual((r["status"],len(cmd)),("insights",1))
        row=next(s for s in self.home["states"] if s["entity_id"]==third)
        r,cmd=self.request(mutation=lambda:row.update(state="on"))
        self.assertEqual((r["status"],len(cmd)),("selection_expired",1))
        self.assertFalse(self.call('/snapshot').get('timing_models'))
    def test_new_competitor_while_reading_configs_blocks_before_history(self):
        prior=self.client.send
        inserted=[]
        import json
        def send(raw):
            obj=json.loads(raw)
            prior(raw)
            if obj["type"]=="automation/config" and not inserted:
                inserted.append(self._local_rule(rival=True))
        self.client.send=send
        r,cmd=self.request()
        self.assertTrue(inserted)
        self.assertEqual((r["status"],len(cmd)),("selection_expired",0))
    def test_historical_derived_marker_censors_same_state_unchanged_clock(self):
        for attrs in [{"is_group":True},{"group_entities":["binary_sensor.other"]},{"source_entity_id":"binary_sensor.other"}]:
            raw=self.records()
            sample=row(20,'off');sample['lc']=10;sample['a'].update(attrs)
            recovery=row(30,'off');recovery['lc']=10
            raw[M][2:2]=[sample,recovery]
            r,cmd=self.request(raw)
            self.assertEqual(r['coverage'],'gaps')
            self.assertEqual(r['windows'],[[100*SECOND,280*SECOND],[300*SECOND,500*SECOND]])
            self.assertEqual(r['excluded']['broken'],1)
            self.assertEqual(len(cmd),1)

    def test_return_and_no_recorded_return_at_long_and_short_right_edges(self):
        # The 15-minute Recorder request can map to 17:57–18:12 or
        # 17:51–18:06. All timestamps here are synthetic seconds.
        param=next(s for s in self.home['states'] if s['entity_id']==P)
        param['state']='7';param['attributes']['max']=12
        snap=self.call('/snapshot')
        payload=self.payload|{'members':[mid('4'),mid('5')],'ref':snap['layout_ref']}
        self.assertIn(5,snap['timing_models'][0]['stages'][0]['parameter']['variants'])
        self.assertIn(9,snap['timing_models'][0]['stages'][0]['parameter']['variants'])
        def stable(t,start):
            return dict(row(t,'off'),lc=start)
        def request(motion,helper):
            r,cmd=self.request({M:motion,H:helper},payload=payload|{'adaptive_example':True})
            self.assertEqual(r['status'],'insights');self.assertEqual(len(cmd),1)
            self.assertFalse(r['complete']) # no Recorder continuity evidence
            return r
        # 18:00 departure, 18:12 actual observed return; same closed gap
        # can compare fixed 5,7,9, each has later return (not no return).
        before=[row(0,'on'),row(180,'off'),stable(540,180)]
        helper=[row(0,'on',None),row(600,'off',None)]
        returned=request(before+[row(900,'on')],helper)
        self.assertEqual(returned['windows'],[[180*SECOND,900*SECOND]])
        self.assertEqual(returned['excluded']['right_edge'],0)
        # 18:00–18:12 without a recorded return: even a last consistent
        # native off report at the right edge does not certify coverage.
        long_open=request(before+[stable(900,180)],helper)
        self.assertEqual(long_open['windows'],[])
        self.assertEqual(long_open['excluded']['right_edge'],1)
        self.assertEqual(long_open['coverage'],'limited')
        self.assertEqual(long_open['adaptive_example']['rises'],[])
        # 18:00–18:06 ending earlier than the 7/9-minute example.
        short=request([row(0,'on'),row(540,'off'),stable(900,540)],[row(0,'on',None)])
        self.assertEqual(short['windows'],[])
        self.assertEqual(short['excluded']['right_edge'],1)
        # An observed interrupted clock at 18:06 must break the old gap;
        # even a later observed return after rebaseline cannot recover it.
        restart=request([row(0,'on'),row(180,'off'),row(540,'off'),stable(560,540),row(900,'on')],helper)
        self.assertEqual(restart['windows'],[])
        self.assertEqual(restart['excluded']['broken'],1)
        self.assertEqual(restart['coverage'],'gaps')
        self.assertEqual(restart['adaptive_example']['rises'],[])

    def test_pure_coverage_oracle_does_not_make_unknown_a_no_return_case(self):
        # W08 accepts externally established coverage only; this pure
        # synthetic oracle is NOT the active Recorder route's proof.
        from pilotsuite.core.w08_window_reference import Window,Coverage,compare_windows
        r=compare_windows((Window(0,720,Coverage.COMPLETE),),
                          (Window(720,1440,Coverage.UNKNOWN),),())
        self.assertEqual(r.episodes.misses,1)
        self.assertEqual(r.reference.misses,0)
        self.assertEqual(r.reference.unknown_without_b,1)
        self.assertIsNone(r.difference)
        # Externally proven 12 min no-return horizon would cover every
        # 5/7/9 min variant on the same interval. The purely hypothetical
        # durations would therefore differ by 240 s, not device runtime.
        candidates=[5*60,7*60,9*60]
        self.assertTrue(all(n<=720 for n in candidates))
        self.assertEqual([min(720,n) for n in candidates],[300,420,540])
        self.assertEqual(min(720,540)-min(720,300),240)
        # Even with a proven prefix of six minutes, the common 9 minute
        # horizon has not been observed. Never count that as a full trial.
        self.assertFalse(all(n<=360 for n in candidates))

class PhaseClassification(unittest.TestCase):
    def test_current_reported_interval_cannot_import_a_foreign_clock_offset(self):
        from tests.test_alpha200_time_policy import inventory,ref
        from ha_time_policy import time_sources
        sources=time_sources(inventory(dict(entities=[],states=[],areas=[],devices=[])))
        source=next(r for r in sources if r['entity_id']=='binary_sensor.first')
        draft=dict(phases=[ref(source,'nacht')],module={'mode':'inherit','base':'house'})
        self.assertEqual(report.timing_phase_context(sources,draft,'Europe/Berlin')['basis'],'current_phase_draft')
        with self.assertRaises(ValueError):report.timing_phase_context(sources,draft,'UTC')

    def test_day_gap_overlap_cross_boundary_midnight_and_dst(self):
        from datetime import datetime, timezone
        from zoneinfo import ZoneInfo
        tz=ZoneInfo("Europe/Berlin")
        def stamp(day,h,m,fold=0):
            return round(datetime.fromisoformat(day).replace(hour=h,minute=m,tzinfo=tz,fold=fold).timestamp()*SECOND)
        context=dict(timezone="Europe/Berlin",effective=[
          dict(phase="nacht",after="22:00:00",before="06:00:00"),
          dict(phase="morgen",after="05:50:00",before="08:00:00"),
          dict(phase="tag",after="09:00:00",before="18:00:00")])
        cases=[
            (stamp("2027-01-02",5,40),stamp("2027-01-02",5,55),"assigned","nacht"),
            (stamp("2027-01-02",5,55),stamp("2027-01-02",6,1),"overlap",None),
            (stamp("2027-01-02",8,5),stamp("2027-01-02",8,10),"gap",None),
            (stamp("2027-01-02",23,55),stamp("2027-01-03",0,5),"assigned","nacht"),
            (stamp("2027-03-28",1,55),stamp("2027-03-28",3,5),"dst",None),
            (stamp("2027-10-31",2,10,0),stamp("2027-10-31",2,15,0),"dst",None),
            (stamp("2027-10-31",2,10,1),stamp("2027-10-31",2,15,1),"dst",None)]
        r=report.classify_timing_phases([(a,b) for a,b,_,_ in cases],context)
        self.assertEqual(r["assignments"],[dict(phase=p,status=s) for _,_,s,p in cases])

class AdaptiveExample(unittest.TestCase):
    setUp=Timing.setUp
    request=Timing.request
    records=Timing.records

    def test_observed_previous_rises_align_only_with_same_closed_gaps(self):
        r,cmd=self.request(payload=self.payload|{'adaptive_example':True})
        self.assertEqual(r.get('status'),'insights',r)
        self.assertEqual(r['windows'],[[10*SECOND,70*SECOND],[100*SECOND,280*SECOND],[300*SECOND,500*SECOND]])
        a=r['adaptive_example'];self.assertEqual(a,dict(basis='observed_motion_rises_only',lookback_seconds=300,rises=[None,None,2],actual_rule_evidence=False,write_supported=False))
        self.assertEqual(len(cmd),1);self.assertEqual(set(cmd[0]['entity_ids']),{M,H,L})
        self.assertNotIn('adaptive_example',self.request()[0])
    def test_lost_coverage_and_boundary_not_invented_zero(self):
        raw=self.records();raw[M]=[row(t,s) for t,s in [(0,'off'),(10,'on'),(30,'off'),(60,'unknown'),(70,'off'),(200,'on'),(300,'off'),(350,'on'),(400,'off'),(500,'on'),(600,'off'),(700,'on')]]
        raw[H]=[row(0,'on',None)];raw[L]=[row(0,'on',None)]
        r,_=self.request(raw,payload=self.payload|{'adaptive_example':True});self.assertEqual(r['coverage'],'gaps')
        d=dict(zip([a//SECOND for a,b in r['windows']],r['adaptive_example']['rises']))
        self.assertIsNone(d[300]);self.assertEqual(d[400],2);self.assertEqual(d[600],2)
        # Exactly the left boundary of the lookback is excluded; ON baseline is not a rise.
        raw[M]=[row(t,s) for t,s in [(0,'off'),(10,'on'),(60,'off'),(200,'on'),(310,'off'),(400,'on')]]
        r,_=self.request(raw,payload=self.payload|{'adaptive_example':True});self.assertEqual(r['adaptive_example']['rises'],[None,1])
    def test_example_request_exact_boolean_and_no_new_permissions(self):
        for delta in (dict(adaptive_example=False),dict(adaptive_example=1),dict(adaptive_example={}),dict(mode='motion',adaptive_example=True)):
            r,cmd=self.request(payload=self.payload|delta);self.assertEqual(r['status'],'invalid_request');self.assertEqual(cmd,[])
        param=next(s for s in self.home['states'] if s['entity_id']==P)
        r,cmd=self.request(payload=self.payload|{'adaptive_example':True},mutation=lambda:param.update(state='3'));self.assertEqual(r['status'],'selection_expired');self.assertEqual(len(cmd),1)

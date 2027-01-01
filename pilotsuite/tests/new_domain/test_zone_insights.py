"""Finite synthetic Recorder contracts, independent of HA and wall time."""
import unittest
from unittest.mock import patch
try:
    from . import test_app_access as fixture
except ImportError:
    import test_app_access as fixture
import ha_insights as report

SECOND=1_000_000
A,B,C='binary_sensor.a','binary_sensor.b','binary_sensor.c'
M,N,P='registry:'+'4'*32,'registry:'+'5'*32,'registry:'+'6'*32
Z,Y,X=['ha-zone-'+c*32 for c in '123']


def row(t,state,kind='motion',**attrs):
    return dict(lu=t,s=state,a=dict(attrs,**({'device_class':kind} if kind else {})))


def points(*times,kind='motion'):
    return [row(t,'on' if i%2 else 'off',kind) for i,t in enumerate(times)]


def routes(a,b,c=None,third=X):
    raw={A:a,B:b}
    sensors={A:(Z,'motion',0),B:(Y,'motion',0)}
    if c is not None:
        raw[C]=c
        sensors[C]=(third,'motion',0)
    return report.project(raw,sensors,0,21600*SECOND,'motion')


class Observations(unittest.TestCase):
    def test_return_and_inclusive_boundaries(self):
        r=routes(points(0,10,20,80),points(0,55,61,125))
        self.assertEqual(r['pairs'],[[Z,Y,2],[Y,Z,1]])
        self.assertEqual(r['coverage'],'limited')
        self.assertFalse(r['complete'])
        self.assertEqual(routes(points(1,10),points(2,55.000001))['pairs'],[])
        self.assertEqual(routes(points(1,21555),points(2,21600))['pairs'],[[Z,Y,1]])

    def test_middle_zone_is_never_skipped_and_same_zone_is_coalesced(self):
        self.assertEqual(routes(points(1,10),points(2,40),points(3,25))['pairs'],[[Z,X,1],[X,Y,1]])
        self.assertEqual(routes(points(1,10),points(2,40),points(3,10),Z)['pairs'],[[Z,Y,1]])
        self.assertEqual(routes(points(1,10),points(2,40),points(3,10))['pairs'],[])

    def test_missing_intermediate_or_discontinuity_breaks_adjacency(self):
        for c in [[],[row(1,'off'),row(14,'unknown')],[row(1,'off'),row(20,'unavailable')]]:
            with self.subTest(c=c):
                r=routes(points(1,10),points(2,40),c)
                self.assertEqual(r['coverage'],'gaps')
                self.assertEqual(r['pairs'],[])
        for flag in ['restored','assumed_state']:
            for value in (None,0,'',True,False):
                with self.subTest(flag=flag,value=value):
                    r=routes([row(1,'off'),row(10,'on',**{flag:value})],points(2,30))
                    self.assertEqual(r['pairs'],[[Z,Y,1]] if value is False else [])

    def test_repeated_same_state_needs_same_changed_clock(self):
        a,b=points(1,10),points(2,50)
        for t in (10,30):
            r=routes(a+[dict(row(32,'on'),lc=t)],b)
            self.assertEqual(r['pairs'],[[Z,Y,1]] if t==10 else [])
        self.assertEqual(routes(a+[row(10,'off')],b)['pairs'],[])

    def test_reject_foreign_unordered_out_of_window_and_invalid_timestamp(self):
        for a in [[dict(row(2,'on'),ei=B)],points(20,1),points(-1,15),points(2,21601),points(1,True)]:
            with self.assertRaises(ValueError):
                routes(a,points(2,8))
        with self.assertRaises(ValueError):
            report.project({A:[],B:[]},{A:(Z,'motion',0)},0,21600*SECOND,'motion')

    def test_15_minute_windows_have_no_invented_completeness(self):
        raw={A:points(1,150,240,290,407,514,kind='occupancy'),
             'light.desk':points(1,160,169,311,320,kind=None)}
        r=report.project(raw,{A:(Z,'occupancy',0),'light.desk':(Z,'light',0)},0,900*SECOND,'habitus')
        self.assertEqual((r['starts'],r['with_light'],r['reference'],r['eligible']),(3,2,0,0))
        self.assertEqual(r['return_seconds'],[50,107])
        self.assertFalse(r['complete'])
        raw[A].append(row(600,'unavailable','occupancy'))
        self.assertEqual(report.project(raw,{A:(Z,'occupancy',0),'light.desk':(Z,'light',0)},
                                        0,900*SECOND,'habitus')['coverage'],'gaps')

    def test_light_return_needs_four_consecutive_changes_before_timeline_cut(self):
        def observe(light, presence=((1,'on'),(100,'off'),(430,'on'))):
            raw={A:[row(t,s,'occupancy') for t,s in presence],
                 'light.desk':[row(t,s,None) for t,s in light]}
            sensors={A:(Z,'occupancy',0),'light.desk':(Z,'light',0)}
            return report.project(raw,sensors,0,900*SECOND,'habitus')

        # A and B share both counters and the same presence interval.
        sequence=[(1,'on'),(400,'off'),(440,'on')]
        key='last_light_return_us'
        ticks=[s*SECOND for s in (100,400,430,440)]
        a=observe(sequence)
        self.assertEqual(a[key],ticks)
        b=observe([(1,'off'),(440,'on')])
        c=observe([(1,'on')])
        for result in (a,b,c):
            self.assertEqual(result['return_seconds'],[330])
            self.assertFalse(result['complete'])
            self.assertEqual(result['eligible'],0)
        self.assertEqual([r['with_light'] for r in (a,b,c)],[1,1,0])
        for result in (b,c):
            self.assertNotIn(key,result)

        # D and E break adjacency. A second on/off pair cannot be skipped.
        for changes in [sequence[:2]+[(410,'unavailable'),(440,'on')],
                        sequence[:2]+[(430,'on')]]:
            result=observe(changes)
            self.assertEqual(result['coverage'],'gaps')
            self.assertEqual(result['return_seconds'],[])
            self.assertNotIn(key,result)
        self.assertNotIn(key,observe(sequence[:2]+[(410,'on'),(415,'off'),(440,'on')]))

        # F retains the latest full sequence even when no step is visible.
        cut=observe(sequence+[(441+i,'on' if i%2 else 'off') for i in range(62)])
        self.assertEqual(cut[key],ticks)
        self.assertEqual((cut['omitted'],len(cut['timeline'])),(6,60))
        self.assertGreater(cut['timeline'][0][0],ticks[-1])
        latest=observe(sequence+[(800,'off'),(840,'on')],
                       [(1,'on'),(100,'off'),(430,'on'),(500,'off'),(830,'on')])
        self.assertEqual(latest['return_seconds'],[330,330])
        self.assertEqual(latest[key],[s*SECOND for s in (500,800,830,840)])

    def test_incomplete_or_simultaneous_window_does_not_count_as_learning(self):
        sensors={A:(Z,'occupancy',0),'light.desk':(Z,'light',0)}
        def sample(rows):
            return report.project({A:points(1,150,kind='occupancy'),'light.desk':rows},sensors,0,900*SECOND,'habitus')
        for light in [points(145,160,kind=None), points(2,150,kind=None),
                      [row(1,'off',None),row(151,'unknown',None),row(155,'off',None),row(160,'on',None)],
                      [row(1,'off',None),row(160,'on',None),row(199,'unavailable',None)],
                      [row(1,'off',None),row(92,'unavailable',None),row(120,'off',None),row(160,'on',None)]]:
            with self.subTest(light=light):
                r=sample(light)
                self.assertEqual((r['starts'],r['with_light'],r['reference'],r['eligible']),(0,0,0,0))
        self.assertEqual(sample(points(2,210,kind=None))['with_light'],1)

    def test_first_signal_before_common_baseline_is_not_counted(self):
        self.assertEqual(routes(points(1,11,12,25),points(11,20))['pairs'],[[Y,Z,1]])

    def test_recent_new_identity_excludes_older_events(self):
        sensors={A:(Z,'motion',12*SECOND),B:(Y,'motion',0)}
        r=report.project({A:points(1,10),B:points(2,20)},sensors,0,21600*SECOND,'motion')
        self.assertEqual((r['coverage'],r['pairs']),('gaps',[]))


class IngressObservations(unittest.TestCase):
    def setUp(self):
        case=fixture.AppAccess()
        case.setUp()
        self.addCleanup(case.doCleanups)
        self.call=case.request
        self.client=case.client
        home=self.client.home
        home['labels'].append(dict(label_id='Study',name='Study'))
        home['entities'][0].update(platform='template',unique_id='hub',created_at=0,modified_at=0)
        def add(eid,key,labels,kind='motion',platform='fixture'):
            home['entities'].append(dict(entity_id=eid,id=key*32,platform=platform,unique_id='private-'+key,
                labels=labels,area_id='test',disabled_by=None,hidden_by=None,created_at=0,modified_at=0))
            home['states'].append(dict(entity_id=eid,state='off',attributes={'device_class':kind} if kind else {}))
        add('binary_sensor.second','7',['habitus_zone','Study'],'presence','template')
        add(A,'4',['Flur'])
        add(B,'5',['Study'])
        add(C,'6',['Study','Flur'])
        add('light.desk','8',['Flur'],None,'light')
        self.snap=self.call('/snapshot')
        self.assertNotIn('private-',str(self.snap))
        self.payload=dict(ref=self.snap['layout_ref'],mode='motion',members=[M,N])
        self.addCleanup(lambda: self.assertEqual(self.client.writes, []))

    def test_two_exact_eligible_motions_one_request_only(self):
        commands=[]
        def ask(link,kind,**args):
            if kind=='history/history_during_period':
                commands.append(args)
                return {A:points(1,10),B:points(2,30)}
            return original(link,kind,**args)
        original=fixture.gateway.Link.ask
        with patch.object(fixture.gateway.Link,'ask',ask),patch.object(report,'clock_us',return_value=21600*SECOND):
            r=self.call('/insights',self.payload)
        self.assertEqual(r['status'],'insights')
        self.assertEqual(len(commands),1)
        self.assertEqual(set(commands[0]['entity_ids']),{A,B})
        self.assertEqual(r['pairs'],[[Z,'ha-zone-'+'7'*32,1]])
        for key in ('minimal_response','no_attributes','include_start_time_state','significant_changes_only'):
            self.assertIs(commands[0][key],False)

    def test_shared_duplicate_foreign_stale_and_replaced_never_query(self):
        for diff in (dict(members=[M,P]),dict(members=[M,M]),dict(members=[]),dict(members=[M,'other']),
                     dict(mode='invalid'),dict(ref='other'),dict(source='invented')):
            self.assertNotEqual(self.call('/insights',self.payload|diff)['status'],'insights')
        self.client.home['entities'][-3]['unique_id']='new'
        self.assertNotEqual(self.call('/insights',self.payload)['status'],'insights')
        self.assertFalse(any(c['type'].startswith('history/') for c in self.client.commands))

    def test_replaced_after_read_never_publishes(self):
        def ask(link,kind,**args):
            if kind=='history/history_during_period':
                self.client.home['entities'][-3]['unique_id']='new'
                return {A:[],B:[]}
            return original(link,kind,**args)
        original=fixture.gateway.Link.ask
        with patch.object(fixture.gateway.Link,'ask',ask):
            self.assertEqual(self.call('/insights',self.payload)['status'],'selection_expired')

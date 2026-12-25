"""Bounded one-use discovery pages: exact fresh registry and actor, no product writes."""
import importlib
from pathlib import Path
import sys
import types
import unittest
from types import SimpleNamespace as N

PACKAGE=types.ModuleType('fixture_admin_discovery_adapter')
PACKAGE.__path__=[str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action')]
sys.modules[PACKAGE.__name__]=PACKAGE
M=importlib.import_module(PACKAGE.__name__+'.zone_membership_review')
LEASE=importlib.import_module(PACKAGE.__name__+'.native_sensor_comparison').SensorComparisonLeases
ANCHOR='binary_sensor.office'

def row(entity,number,*,area='office',labels=(),device=None,hidden=None):
    return N(entity_id=entity,id=f'{number:032x}',unique_id=f'uid{number}',platform='fixture',
        domain=entity.split('.')[0],area_id=area,device_id=device,labels=set(labels),disabled=False,
        disabled_by=None,hidden_by=hidden,entity_category=None,device_class=None,original_device_class=None,name=entity,original_name=None)

class Loop:
    def __init__(self):self.now=0;self.timers=[]
    def time(self):return self.now
    def call_at(self,deadline,callback):
        out=N(deadline=deadline,callback=callback,cancelled=False);out.cancel=lambda:setattr(out,'cancelled',True);self.timers.append(out);return out
    def advance(self,seconds):
        self.now+=seconds
        for timer in list(self.timers):
            if not timer.cancelled and timer.deadline<=self.now:timer.cancelled=True;timer.callback()

class AdminDiscoveryAdapterTest(unittest.TestCase):
    def setUp(self):
        self.rows=[row(ANCHOR,1,labels={'habitus_zone','office_tag'}),row('light.a',2),row('light.b',3,device='device'),row('light.c',4,labels={'foreign_tag'}),row('sensor.hidden',5,hidden='user')]
        self.areas={'office':{'office_tag'},'hall':{'foreign_tag'}}
        self.devices={'device':N(id='device',area_id='office',labels=set(),disabled_by=None)}
        self.allowed={r.entity_id for r in self.rows};self.labels={'habitus_zone','office_tag','foreign_tag'}
        self.connection=object();self.actor='actor';self.session='refresh';self.loop=Loop();self.leases=LEASE(self.loop)
    def call(self,request=None,**kw):
        return M.admin_discovery_page(**{'rows':self.rows,'anchor':ANCHOR,'area_labels':self.areas,
            'is_admin':True,'device_lookup':self.devices.get,'can_read':lambda item:item in self.allowed,
            'name_for':lambda entry:entry.name,'label_exists':lambda tag:tag in self.labels,
            'zone_visible':lambda anchor:anchor==ANCHOR,'leases':self.leases,'connection':self.connection,
            'actor':self.actor,'session':self.session,'request':request if request is not None else {'limit':1},**kw})
    def first(self):
        out=self.call();self.assertEqual(out['status'],'available');self.assertEqual(out['next_offset'],1);self.assertEqual(len(out['revision']),64);return out
    def continuation(self,first,**kw):return self.call({'limit':1,'offset':1,'revision':first['revision']},**kw)
    def test_one_use_paging_no_raw_identity_and_untagged(self):
        first=self.first();self.assertEqual(first['items'][0]['entity'],'light.a');self.assertEqual(first['items'][0]['disposition'],'suggested')
        second=self.continuation(first);self.assertEqual(second['status'],'available');self.assertNotEqual(second['revision'],first['revision'])
        self.assertNotEqual(self.continuation(first)['status'],'available');self.assertNotIn('uid',str(first));self.assertNotIn('refresh',str(first));self.assertNotIn('configured_evidence',str(first))
    def test_fresh_permission_and_physical_connection(self):
        for overrides in ({'connection':object()},{'actor':'foreign'},{'session':'other'}):
            first=self.first();self.assertNotEqual(self.continuation(first,**overrides)['status'],'available')
            self.assertEqual(self.continuation(first)['status'],'available')
        for overrides in ({'is_admin':False},{'zone_visible':lambda _:False},{'can_read':lambda _:False}):
            first=self.first();self.assertNotEqual(self.continuation(first,**overrides)['status'],'available')
            self.assertNotEqual(self.continuation(first)['status'],'available')
        first=self.first();self.allowed.discard('light.c');self.assertNotEqual(self.continuation(first)['status'],'available')
    def test_same_entity_replacement_and_device_area_label_drift(self):
        for mutate in (lambda:setattr(self.rows[2],'id','9'*32),lambda:self.devices['device'].labels.add('foreign_tag'),lambda:self.areas['office'].add('foreign_tag'),lambda:self.labels.discard('foreign_tag')):
            self.setUp();first=self.first();mutate();self.assertNotEqual(self.continuation(first)['status'],'available')
    def test_query_page_replay_expiry_and_no_missing_revision(self):
        first=self.first();self.assertNotEqual(self.call({'limit':1,'offset':1,'revision':first['revision'],'query':'changed'})['status'],'available')
        first=self.first();self.loop.advance(61);self.assertNotEqual(self.continuation(first)['status'],'available')
        for request in ({'offset':1},{'limit':51},{'offset':True},{'query':'x\n'},{'configured_refs':{}},{'revision':'a'*64},{'limit':1,'offset':2,'revision':'a'*64}):
            self.assertNotEqual(self.call(request)['status'],'available')
    def test_ambiguity_and_nonbinary_marker_fail_closed(self):
        self.rows.append(row('sensor.fake_anchor',7,labels={'habitus_zone','office_tag'}));self.assertNotEqual(self.call()['status'],'available')
    def test_terminal_page_and_hidden_not_returned(self):
        self.allowed.discard('light.c')
        page=self.call({'limit':50});self.assertEqual(page['status'],'available')
        self.assertEqual({r['entity'] for r in page['items']},{'light.a','light.b'})
        self.assertIsNone(page['revision']);self.assertIsNone(page['next_offset'])
        self.assertNotIn('sensor.hidden',str(page));self.assertNotIn('light.c',str(page))

    def test_new_terminal_query_retires_old_page(self):
        first=self.first();terminal=self.call({'query':'no such entity','limit':1})
        self.assertEqual(terminal['status'],'available');self.assertIsNone(terminal['revision'])
        self.assertNotEqual(self.continuation(first)['status'],'available')
    def test_continuation_is_bound_to_exact_watched_lifetime(self):
        first=self.call({'limit':1},watch_witness=object())
        self.assertEqual(first['status'],'available')
        self.assertNotEqual(self.continuation(first,watch_witness=object())['status'],'available')
        self.assertNotEqual(self.continuation(first)['status'],'available')
        witness=object();first=self.call({'limit':1},watch_witness=witness)
        self.assertEqual(self.continuation(first,watch_witness=witness)['status'],'available')

    def test_marker_bound(self):
        self.rows.extend(row(f'binary_sensor.extra_{i}',100+i,labels={'habitus_zone'}) for i in range(128))
        self.assertNotEqual(self.call()['status'],'available')
    def test_scan_bound(self):
        self.rows=[self.rows[0]]*20001;self.assertNotEqual(self.call()['status'],'available')

    def test_internal_configured_fingerprint_and_incomplete(self):
        self.rows.extend([row('automation.unassigned',20,area=None),row('automation.deleted_rule',21,area=None,labels={'delete'}),row('binary_sensor.hall',22,area='hall',labels={'habitus_zone','foreign_tag'}),row('light.foreign',23,area='hall',labels={'foreign_tag'})]);self.allowed.update(r.entity_id for r in self.rows)
        facts={'automation.unassigned':{'refs':(('target','light.a'),('target','light.foreign')),'incomplete':True},'automation.deleted_rule':{'refs':(('target','light.b'),),'incomplete':False}}
        calls=[]
        def reader(snapshot,readable,device):
            calls.append(1);self.assertEqual(tuple(self.rows),snapshot);self.assertTrue(readable('automation.unassigned'));return facts
        opts={'domain':'automation','limit':1}
        first=self.call(opts,configured_reference_reader=reader)
        self.assertEqual(first['status'],'available');self.assertEqual(first['next_offset'],1);item=first['items'][0]
        self.assertEqual(item['entity'],'automation.unassigned');self.assertEqual(item['disposition'],'review');self.assertIn('configured_cross_zone',item['reasons'])
        self.assertEqual(item['configured_evidence'],{'basis':'literal_configured_subset','zone_basis':'registry_assignment_or_unique_area_candidate','runtime_proven':False,'complete':False,'local':1,'other':1,'unresolved':True,'roles':['target']})
        self.assertNotIn('light.a',str(item));self.assertNotIn('light.foreign',str(item))
        facts['automation.unassigned']={'refs':(('target','light.b'),('target','light.foreign')),'incomplete':True}
        stale={**opts,'offset':1,'revision':first['revision']}
        self.assertEqual(self.call(stale,configured_reference_reader=reader)['status'],'changed')
        self.assertEqual(self.call(stale,configured_reference_reader=reader)['status'],'changed');self.assertEqual(len(calls),2)
        fresh=self.call(opts,configured_reference_reader=reader);self.assertEqual(fresh['items'],first['items'])
        second=self.call({**opts,'offset':1,'revision':fresh['revision']},configured_reference_reader=reader)
        self.assertEqual(second['status'],'available');self.assertEqual(second['items'][0]['disposition'],'excluded');self.assertIn('marked_for_review',second['items'][0]['reasons'])

    def test_internal_configured_unavailable_empty_and_preadmission(self):
        calls=[];mode=[None]
        def reader(snapshot,readable,device):calls.append(1);return mode[0]
        for overrides in ({'is_admin':False},{'zone_visible':lambda _:False},{'can_read':lambda _:False}):
            self.assertNotEqual(self.call(configured_reference_reader=reader,**overrides)['status'],'available')
        self.assertNotEqual(self.call({'configured_refs':{}},configured_reference_reader=reader)['status'],'available');self.assertEqual(calls,[])
        first=self.first();self.assertNotIn('configured_evidence',str(first))
        with_reader=self.call(configured_reference_reader=reader);self.assertEqual(with_reader['items'],first['items']);self.assertEqual(len(calls),1)
        mode[0]={}
        stale={'limit':1,'offset':1,'revision':with_reader['revision']}
        self.assertEqual(self.call(stale,configured_reference_reader=reader)['status'],'changed');self.assertEqual(len(calls),2)
        fresh=self.call(configured_reference_reader=reader);self.assertEqual(fresh['items'],first['items']);self.assertEqual(len(calls),3)
        self.rows[1].id='a'*32
        stale={'limit':1,'offset':1,'revision':fresh['revision']}
        self.assertEqual(self.call(stale,configured_reference_reader=reader)['status'],'changed');self.assertEqual(len(calls),3)

    def test_internal_callback_anchor_preadmission(self):
        for mutate in (lambda:self.rows.append(row(ANCHOR,90,labels={'habitus_zone','office_tag'})),
                       lambda:setattr(self.rows[0],'hidden_by','user'),
                       lambda:setattr(self.rows[0],'disabled',True),
                       lambda:setattr(self.rows[0],'device_id','missing'),
                       lambda:self.rows.append(row('binary_sensor.competing',91,labels={'habitus_zone','office_tag'}))):
            self.setUp();mutate();calls=[]
            def reader(*args):
                calls.append(1)
                raise AssertionError('callback before exact owner admission')
            with self.subTest(mutation=mutate):
                self.assertNotEqual(self.call(configured_reference_reader=reader)['status'],'available')
                self.assertEqual(calls,[])

    def test_configured_callback_total_pair_budget(self):
        facts={}
        for i in range(33):
            entity=f'automation.bound_{i}';self.rows.append(row(entity,100+i,area=None));self.allowed.add(entity)
            facts[entity]={'refs':(('target','light.a'),)*128,'incomplete':False}
        calls=[]
        def reader(*args):calls.append(1);return facts
        result=self.call({'domain':'automation','limit':50},configured_reference_reader=reader)
        self.assertEqual(result['status'],'available');self.assertEqual(result['total'],33);self.assertEqual(calls,[1]);self.assertNotIn('configured_evidence',str(result));self.assertTrue(all(item['disposition']=='unrelated' for item in result['items']))

if __name__=='__main__':unittest.main()

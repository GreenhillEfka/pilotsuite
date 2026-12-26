"""Existing final workspace State capture: report times only, no extra query."""
import ast
import asyncio
from collections import Counter
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import importlib
from pathlib import Path
import sys
import types
from types import SimpleNamespace as N
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
package=types.ModuleType('ps_report_time_runtime_fixture');package.__path__=[str(ROOT)]
sys.modules[package.__name__]=package
project=importlib.import_module(package.__name__+'.zone_activity_evidence').project_zone_sensor_report_times
NOW=datetime(2026,12,24,7,0,tzinfo=timezone.utc)
ANCHOR='binary_sensor.anchor'
SENSOR='sensor.temperature'
BINARY='binary_sensor.motion'
TAG='office'
VISUAL='registry:'+'1'*32


def registry_row(entity,i,labels=None):
    return N(entity_id=entity,id=f'{i:032x}',domain=entity.split('.')[0],disabled=False,hidden_by=None,
             labels=set(labels or (TAG,)),area_id='area',name=entity,device_class=None,original_device_class=None)


def sample(entity,value='20',attrs=None):
    return N(entity_id=entity,state=value,name=entity,attributes=dict(attrs or {}),
             last_changed=NOW-timedelta(days=1,microseconds=5),last_updated=NOW-timedelta(hours=1,microseconds=2),
             last_reported=NOW-timedelta(seconds=10,microseconds=1))


class NativeSensorReportTests(unittest.TestCase):
    def setUp(self):
        self.registry={ANCHOR:registry_row(ANCHOR,0x11111111111111111111111111111111,{'habitus_zone',TAG}),
                       SENSOR:registry_row(SENSOR,2),BINARY:registry_row(BINARY,3,{'office','shared'})}
        self.states={SENSOR:sample(SENSOR,'20',{'unit_of_measurement':'°C','secret':'never-output'}),
                     BINARY:sample(BINARY,'off',{'secret':'never-output'})}
        self.readable=set(self.registry)
        self.listing={'visual_id':VISUAL,'sensors':{'truncated':False,'items':[
                      {'entity':e,'name':e,'state':self.states[e].state,'unit':self.states[e].attributes.get('unit_of_measurement')}
                      for e in (SENSOR,BINARY)]},'label_membership':{'truncated':False,'items':[
                      {'entity':SENSOR,'label_ids':[TAG],'relation':'assignment'},
                      {'entity':BINARY,'label_ids':[TAG],'relation':'shared_assignment'}]},
                      'zone':'Office','presence':'on','members':[],'scenes':[],'readings':[]}
        self.sources={'rows':[(self.registry[e],self.states[e]) for e in (SENSOR,BINARY)],
                      'ids':Counter(r.id for r in self.registry.values()),'entities':Counter(self.registry.keys())}

    def call(self,**kwargs):
        return project(**({'anchor':ANCHOR,'listing':self.listing,'sources':self.sources,
                           'registry_lookup':self.registry.get,'can_read':lambda e:e in self.readable,'evaluated_at':NOW}|kwargs))

    def test_common_observation_witness_uses_existing_report_validation(self):
        module=importlib.import_module(package.__name__+'.zone_activity_evidence');w=[];calls=[];reads=[]
        r=self.call(observation_witness=w,registry_lookup=lambda e:(calls.append(e),self.registry.get(e))[1],can_read=lambda e:(reads.append(e),e in self.readable)[1])
        self.assertEqual(len(w),1);self.assertIs(w[0].report,r);self.assertIs(w[0].listing,self.listing);self.assertIs(w[0].sources,self.sources);self.assertEqual(w[0].captured,tuple(self.sources['rows']));self.assertIs(w[0].by_row[SENSOR],self.listing['sensors']['items'][0])
        self.assertEqual(Counter(calls),{ANCHOR:2,SENSOR:1,BINARY:1});self.assertEqual(Counter(reads),{ANCHOR:1,SENSOR:1,BINARY:1})
        prepared=module._prepared_zone_observation
        self.assertIs(prepared(ANCHOR,self.listing,self.sources,r,prepared=w[0]),w[0])
        for a,l,s,p in ((ANCHOR,dict(self.listing),self.sources,r),(ANCHOR,self.listing,dict(self.sources),r),(ANCHOR,self.listing,self.sources,dict(r)),('binary_sensor.foreign',self.listing,self.sources,r)):
            self.assertIsNone(prepared(a,l,s,p,prepared=w[0]))
        for mode in ('hidden','acl','duplicate','extra','raw','truncation','foreign','label','owner_acl'):
            with self.subTest(mode=mode):
                self.setUp();q=[]
                if mode=='hidden':self.registry[SENSOR].hidden_by='user'
                elif mode=='acl':self.readable.remove(SENSOR)
                elif mode=='duplicate':self.sources['rows'].append(self.sources['rows'][0])
                elif mode=='extra':
                    self.sources['rows'].append((registry_row('sensor.foreign',12),sample('sensor.foreign')))
                elif mode=='raw':self.listing['sensors']['items'][0]['state']='100'
                elif mode=='truncation':self.listing['sensors']['truncated']=True
                elif mode=='foreign':self.states[SENSOR].entity_id='sensor.foreign'
                elif mode=='label':self.registry[SENSOR].labels.clear()
                elif mode=='owner_acl':self.readable.remove(ANCHOR)
                self.call(observation_witness=q);self.assertEqual(q,[])

    def test_battery_prepared_observation(self):
        from ps_report_time_runtime_fixture.zone_activity_evidence import project_zone_battery_observation
        e1,e2,e3=SENSOR,BINARY,'binary_sensor.charging';d1='a'*32;d2='b'*32;entry='entry'
        devices={d1:N(id=d1,config_entry_id=entry,disabled_by=None,is_composite_device=False,entry_type=None,name='Same'),d2:N(id=d2,config_entry_id=entry,disabled_by=None,is_composite_device=False,entry_type=None,name='Same')}
        self.registry[e3]=registry_row(e3,4);self.states[e3]=sample(e3,'off',{'device_class':'battery_charging'});self.readable.add(e3)
        self.listing['sensors']['items'].append({'entity':e3,'name':e3,'state':'off','unit':None});self.listing['label_membership']['items'].append({'entity':e3,'label_ids':[TAG],'relation':'assignment'});self.sources['rows'].append((self.registry[e3],self.states[e3]));self.sources['ids'][self.registry[e3].id]=1;self.sources['entities'][e3]=1
        for e,cls in ((e1,'battery'),(e2,'battery'),(e3,'battery_charging')):
            self.registry[e].original_device_class=cls;self.registry[e].device_id=d1;self.registry[e].config_entry_id=entry;self.states[e].attributes={'device_class':cls}
        raw=self.listing['sensors']['items'][0];raw.update(state='100',unit='%');self.states[e1].state='100';self.states[e1].attributes['unit_of_measurement']='%';self.states[e2].state='on';self.listing['sensors']['items'][1]['state']='on'
        def call():
            witness=[];report=self.call(observation_witness=witness);calls=[]
            out=project_zone_battery_observation(ANCHOR,self.listing,self.sources,report,device_lookup=lambda did:(calls.append(did),devices.get(did))[1],prepared=witness[0] if witness else None)
            return out,calls
        o,calls=call();self.assertEqual(calls,[d1]);self.assertEqual(len(o),1)
        self.assertEqual({x['kind']:(x['status'],x['value']) for x in o[0]['sources']},{'percentage':('reported','100'),'low_flag':('reported','on'),'charging':('reported','off')})
        self.assertTrue(all(x['report_age_seconds']==10 for x in o[0]['sources']))
        self.states[e1].state=raw['state']='100.00000000000000001';self.assertEqual(next(x for x in call()[0][0]['sources'] if x['kind']=='percentage')['status'],'unknown')
        self.states[e1].state=raw['state']='unavailable';self.assertEqual(next(x for x in call()[0][0]['sources'] if x['kind']=='percentage')['status'],'unavailable')
        self.states[e1].state=raw['state']='0.0';self.states[e1].attributes['restored']=0;self.assertEqual(next(x for x in call()[0][0]['sources'] if x['kind']=='percentage')['status'],'unknown');self.states[e1].attributes.pop('restored')
        self.registry[e1].device_class='humidity';self.assertNotIn('percentage',{x['kind'] for x in call()[0][0]['sources']});self.registry[e1].device_class=None
        self.registry[e2].device_id=d2;o,calls=call();self.assertEqual(len(o),2);self.assertEqual(calls,[d1,d2]);self.assertEqual([x['name'] for x in o],['Same','Same'])
        self.registry[e3].device_id=d2;self.registry[e1].config_entry_id='other';self.assertEqual(len(call()[0]),1)
        self.readable.remove(e2);self.assertEqual(call()[0],[])
    def test_cluster_prepared_observation(self):
        from ps_report_time_runtime_fixture.zone_activity_evidence import project_zone_integration_clusters
        devices={};entry='entry';ids=['sensor.c'+str(i) for i in range(7)]
        self.listing['sensors']['items']=[];self.listing['label_membership']['items']=[];self.sources['rows']=[]
        for i,e in enumerate(ids):
            code=[1,1,2,3,4,5,6][i];did=f'{code:032x}';ent='other' if i==6 else entry
            row=registry_row(e,i+5);row.config_entry_id=ent;row.device_id=did;row.platform='sensor';self.registry[e]=row;self.readable.add(e)
            raw='unavailable' if i in (0,1,2,3,6) else 'unknown' if i==4 else 'idle';state=sample(e,raw);self.states[e]=state
            self.listing['sensors']['items'].append({'entity':e,'name':e,'state':raw,'unit':None});self.listing['label_membership']['items'].append({'entity':e,'label_ids':[TAG],'relation':'assignment'});self.sources['rows'].append((row,state));self.sources['ids'][row.id]=1;self.sources['entities'][e]=1;devices[did]=N(id=did,config_entry_id=ent,disabled_by=None,is_composite_device=False,entry_type=None)
        def call():
            witness=[];report=self.call(observation_witness=witness);calls=[]
            out=project_zone_integration_clusters(ANCHOR,self.listing,self.sources,report,device_lookup=lambda did:(calls.append(did),devices.get(did))[1],prepared=witness[0] if witness else None)
            return out,calls
        o,calls=call();self.assertEqual(len(o),1);self.assertEqual(len(calls),6);self.assertEqual(len(o[0]['devices']),5);self.assertEqual(o[0]['devices'][0],{'entities':ids[:2],'status':'unavailable'});self.assertEqual([x['status'] for x in o[0]['devices']],['unavailable','unavailable','unavailable','unknown','reported'])
        self.states[ids[0]].state=self.listing['sensors']['items'][0]['state']='idle';self.assertEqual(call()[0][0]['devices'][0]['status'],'mixed')
        self.registry[ids[1]].platform='other';self.assertEqual(call()[0],[]);self.registry[ids[1]].platform='sensor'
        devices[self.registry[ids[2]].device_id].is_composite_device=True;self.assertEqual(call()[0],[]);devices[self.registry[ids[2]].device_id].is_composite_device=False
        self.readable.remove(ids[-1]);self.assertEqual(call()[0],[])

    def test_window_climate_uses_shared_final_observation(self):
        module=importlib.import_module(package.__name__+'.zone_activity_evidence')
        for case,expected in [('heating',True),('cooling',True),('idle',False),('mode-only',False),('closed',False),('foreign',False),('hidden-shared',False),('assumed',False),('old301',False),('wrong-class',False),('wrong-mode',False),('boundary300',True),('future',False),('climate-acl',False),('wrong-binding',False),('contradictory-registered',False),('composite',False),('service',False)]:
            with self.subTest(case=case):
                self.setUp();r=self.registry[BINARY];s=self.states[BINARY];r.original_device_class='window';r.platform='mqtt';r.labels={TAG};r.device_id=None
                self.listing['label_membership']['items'][1]['relation']='assignment';s.state=self.listing['sensors']['items'][1]['state']='on';s.attributes={'device_class':'window'}
                c='climate.fixture';cr=registry_row(c,4);cr.platform='mqtt';cr.device_id=None;self.registry[c]=cr;self.readable.add(c)
                cs=sample(c,'heat',{'hvac_action':'heating'});binding=N(zone_id=ANCHOR,member_id=c,registry_id=cr.id,revision='a'*64)
                self.sources['ids'][cr.id]=1;self.sources['entities'][c]=1;self.sources['program_owners']={TAG:{self.registry[ANCHOR].id}};self.sources['climate_claims']=[(cr,binding,cs)]
                self.listing['thermostats']=[{'entity':c,'name':cs.name,'revision':binding.revision}];self.listing['label_membership']['items'].append({'entity':c,'relation':'assignment','label_ids':[TAG]})
                if case=='cooling':cs.state='cool';cs.attributes['hvac_action']='cooling'
                elif case=='idle':cs.attributes['hvac_action']='idle'
                elif case=='mode-only':cs.attributes.pop('hvac_action')
                elif case=='closed':s.state=self.listing['sensors']['items'][1]['state']='off'
                elif case=='foreign':r.labels={'foreign'}
                elif case=='hidden-shared':self.sources['program_owners'][TAG].add('f'*32)
                elif case=='assumed':s.attributes['assumed_state']=True;self.listing['sensors']['items'][1]['state']='unknown'
                elif case=='old301':s.last_changed=s.last_updated=s.last_reported=NOW-timedelta(seconds=301)
                elif case=='wrong-class':s.attributes['device_class']='door'
                elif case=='wrong-mode':cs.state='cool'
                elif case=='boundary300':s.last_changed=s.last_updated=s.last_reported=NOW-timedelta(seconds=300)
                elif case=='future':cs.last_reported=NOW+timedelta(seconds=1)
                elif case=='climate-acl':self.readable.remove(c)
                elif case=='wrong-binding':binding.revision='b'*64
                elif case=='contradictory-registered':r.device_class='window';r.original_device_class='smoke'
                elif case in ('composite','service'):r.device_id='d'*32
                device=N(id='d'*32,disabled_by=None,is_composite_device=case=='composite',entry_type='service' if case=='service' else None,labels=set())
                w=[];report=self.call(observation_witness=w)
                result=module.project_window_climate(ANCHOR,self.listing,self.sources,report,registry_lookup=self.registry.get,device_lookup=lambda _:device,can_read=lambda e:e in self.readable,evaluated_at=NOW,prepared=w[0]) if w else None
                self.assertEqual(bool(result),expected)
                if expected:
                    self.assertEqual(result['windows'],[BINARY]);self.assertEqual(result['climate'],[{'entity':c,'action':cs.attributes['hvac_action']}])
                    if case=='boundary300':self.assertEqual(result['valid_until'],NOW.isoformat(timespec='milliseconds'))

    def test_binary_observation_projection(self):
        module=importlib.import_module(package.__name__+'.zone_activity_evidence')
        helper=module.project_zone_binary_observations
        def observation():
            witness=[];report=self.call(observation_witness=witness)
            return helper(ANCHOR,self.listing,self.sources,report,prepared=witness[0]) if witness else {}
        e=BINARY;r=self.registry[e];s=self.states[e];raw=self.listing['sensors']['items'][1]
        self.assertEqual(observation(),{});r.original_device_class='smoke';s.attributes['device_class']='smoke'
        self.assertEqual(observation(),{e:{'kind':'smoke','state':'off'}});raw['state']=s.state='on';self.assertEqual(observation(),{e:{'kind':'smoke','state':'on'}})
        s.attributes['restored']=0;self.assertEqual(observation(),{e:{'kind':'smoke','state':'unknown'}});s.attributes.pop('restored')
        s.attributes['device_class']='moisture';self.assertEqual(observation(),{e:{'kind':'smoke','state':'unknown'}})
        s.attributes['device_class']='smoke';raw['state']=s.state='unavailable';self.assertEqual(observation(),{e:{'kind':'smoke','state':'unavailable'}})
        r.original_device_class=None;s.attributes['device_class']='connectivity';raw['state']=s.state='off';self.assertEqual(observation(),{e:{'kind':'connectivity','state':'off'}})
        r.original_device_class='motion';self.assertEqual(observation(),{});r.original_device_class=None
        self.readable.remove(e);self.assertEqual(observation(),{});self.readable.add(e)
        self.sources['rows'].append(self.sources['rows'][-1]);self.assertEqual(observation(),{});self.sources['rows'].pop()
        self.listing['sensors']['truncated']=True;self.assertEqual(observation(),{})

    def test_water_and_generic_flow_are_typed_without_extra_read(self):
        import re
        from math import isfinite
        source=ROOT/'native.py';tree=ast.parse(source.read_text())
        fn=next(node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name=='workspace_sensors')
        namespace={'ar':N(async_get=lambda _:N(async_get_area=lambda area:N(labels={TAG}))),
                   'lr':N(async_get=lambda _:N(async_get_label=lambda tag:True)),'POLICY_READ':'read','isfinite':isfinite,'re':re}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),str(source),'exec'),namespace)
        for mode,kind,unit,sc,reg,ru,raw,flags,expected in (
            ('water','water','L','total_increasing','water','L','0',{},True),('total','water','m³','total','water','m³','15.4',{},True),('flow','volume_flow_rate','L/min','measurement','volume_flow_rate','L/min','1.2',{},True),('signed-flow','volume_flow_rate','m³/h','measurement',None,None,'-0.1',{},True),
            ('gas','gas','m³','total_increasing','gas','m³','10',{},False),('unit-only',None,'L/min','measurement',None,None,'10',{},False),('conflict','water','L','total_increasing','gas','L','10',{},False),('unit-conflict','water','L','total_increasing','water','m³','10',{},False),('water-rate','water','L/min','measurement','water','L/min','10',{},False),('flow-total','volume_flow_rate','L/min','total','volume_flow_rate','L/min','10',{},False),('missing-class','water','L',None,'water','L','10',{},False),('invalid-negative','water','L','total_increasing','water','L','-1',{},False),('unknown','water','L','total','water','L','unknown',{},False),('unavailable','volume_flow_rate','L/min','measurement',None,None,'unavailable',{},False),('overflow','water','L','total','water','L','1e999',{},False),('restored','water','L','total','water','L','10',{'restored':0},False),('wrong-state','water','L','total','water','L','10',{},False)):
            with self.subTest(mode=mode):
                self.setUp();self.registry[SENSOR].device_class=reg;self.registry[SENSOR].unit_of_measurement=ru
                self.states[SENSOR]=sample('sensor.foreign' if mode=='wrong-state' else SENSOR,raw,{'unit_of_measurement':unit,'device_class':kind,'state_class':sc,**flags})
                calls=[]
                class States(dict):
                    def get(self,key,*args):calls.append(key);return super().get(key,*args)
                hass=N(states=States(self.states));registry=N(entities=self.registry,async_get=self.registry.get);user=N(permissions=N(check_entity=lambda entity,_policy:entity in self.readable))
                ordinary=namespace['workspace_sensors'](hass,registry,user,ANCHOR);row=next(r for r in ordinary['items'] if r['entity']==SENSOR)
                self.assertEqual(row.pop('water_meter_observation',None),{'kind':kind,'unit':unit,'state_class':sc} if expected else None)
                self.assertEqual(row,{'entity':SENSOR,'name':self.states[SENSOR].name,'state':raw,'unit':unit});self.assertEqual(Counter(calls),{SENSOR:1,BINARY:1})

    def test_exact_snapshot_shared_binary_and_numeric_no_raw_value_context_attrs(self):
        result=self.call();self.assertEqual(set(result),{'schema','basis','anchor','owner_registry_id','evaluated_at','coverage','truncated','items'})
        self.assertEqual(result['schema'],'pilotsuite/zone-sensor-report-times/1')
        self.assertEqual(result['basis'],'ha_state_machine_timestamps_only')
        self.assertEqual(result['coverage'],'complete_authorized_roster');self.assertEqual(result['owner_registry_id'],'1'*32)
        self.assertFalse(result['truncated']);self.assertEqual(result['evaluated_at'],NOW.isoformat(timespec='microseconds'))
        byid={r['entity']:r for r in result['items']};self.assertEqual(set(byid),{SENSOR,BINARY})
        for entity,row in byid.items():
            self.assertEqual(set(row),{'entity','registry_id','state_status','time_status','last_changed','last_updated','last_reported'})
            self.assertEqual(row['registry_id'],self.registry[entity].id)
            self.assertEqual(row['state_status'],'reported');self.assertEqual(row['time_status'],'observed')
            for field in ('last_changed','last_updated','last_reported'):
                self.assertEqual(row[field],getattr(self.states[entity],field).isoformat(timespec='microseconds'))
        self.assertNotIn('never-output',str(result));self.assertNotIn('context',str(result))
        self.states[SENSOR].last_reported+=timedelta(seconds=5)
        fresh={r['entity']:r for r in self.call()['items']}
        self.assertEqual(fresh[SENSOR]['last_changed'],byid[SENSOR]['last_changed'])
        self.assertEqual(fresh[SENSOR]['last_updated'],byid[SENSOR]['last_updated'])
        self.assertNotEqual(fresh[SENSOR]['last_reported'],byid[SENSOR]['last_reported'])

    def test_partial_identity_acl_duplicate_hidden_and_foreign(self):
        def partial():
            result=self.call();self.assertEqual(result['coverage'],'partial_authorized_roster')
            self.assertEqual({row['entity'] for row in result['items']},{SENSOR})
        self.readable.remove(BINARY);partial();self.readable.add(BINARY)
        row=self.registry[BINARY];row.hidden_by='user';partial();row.hidden_by=None
        row.labels.remove(TAG);partial();row.labels.add(TAG)
        self.states[BINARY].entity_id=SENSOR;partial();self.states[BINARY].entity_id=BINARY
        self.sources['ids'][row.id]=2;partial();self.sources['ids'][row.id]=1
        self.sources['rows'].append(self.sources['rows'][1]);partial();self.sources['rows'].pop()
        self.registry[BINARY]=deepcopy(row);partial();self.registry[BINARY]=row
        self.listing['label_membership']['items'][1]['relation']='service_zone';partial()
        self.listing['label_membership']['items'][1]['relation']='shared_assignment'
        self.listing['sensors']['items'][1]['state']='on';partial();self.listing['sensors']['items'][1]['state']='off'
        self.listing['visual_id']='registry:'+'9'*32;self.assertIsNone(self.call());self.listing['visual_id']=VISUAL
        self.readable.remove(ANCHOR);self.assertIsNone(self.call())

    def test_missing_unavailable_restored_future_order_and_naive(self):
        r=self.registry[SENSOR];state=self.states[SENSOR]
        def sensor():return next(row for row in self.call()['items'] if row['entity']==SENSOR)
        self.sources['rows'][0]=(r,None);self.listing['sensors']['items'][0]['state']='unknown'
        self.assertEqual(sensor()['state_status'],'unknown');self.assertIsNone(sensor()['last_reported'])
        self.sources['rows'][0]=(r,state);state.state='unavailable';self.listing['sensors']['items'][0]['state']='unavailable'
        self.assertEqual(sensor()['state_status'],'unavailable');self.assertEqual(sensor()['time_status'],'observed')
        state.state='20';state.attributes['restored']=True;self.listing['sensors']['items'][0]['state']='unknown'
        self.assertEqual(sensor()['state_status'],'unknown');self.assertIsNone(sensor()['last_updated'])
        state.attributes.pop('restored');self.listing['sensors']['items'][0]['state']='20'
        state.attributes['assumed_state']=0
        self.assertEqual(sensor()['state_status'],'unknown');state.attributes.pop('assumed_state')
        state.last_changed=NOW+timedelta(seconds=1);self.assertIsNone(sensor()['last_changed'])
        state.last_changed=NOW.replace(tzinfo=None);self.assertIsNone(sensor()['last_changed'])
        state.last_changed=state.last_updated+timedelta(microseconds=1)
        self.assertIsNone(sensor()['last_changed']);self.assertIsNone(sensor()['last_updated'])
        self.assertEqual(sensor()['time_status'],'partial')

    def test_explicit_partial_truncation_and_empty_roster(self):
        self.listing['sensors']['truncated']=True
        result=self.call();self.assertTrue(result['truncated']);self.assertEqual(result['items'],[])
        self.listing['sensors']['truncated']=False;self.listing['label_membership']['truncated']=True
        self.assertTrue(self.call()['truncated'])
        self.listing['label_membership']['truncated']=False;self.listing['sensors']['items']=[];self.sources['rows']=[]
        self.assertEqual(self.call()['coverage'],'complete_authorized_roster')
        self.sources['rows']=[(None,)];self.assertEqual(self.call()['coverage'],'partial_authorized_roster')
        self.assertFalse(self.call()['truncated'],'malformed is partial, not invented cap')
        self.sources['rows']=[(None,None)]*513
        result=self.call();self.assertEqual(result['items'],[]);self.assertTrue(result['truncated'])

    def test_actual_workspace_sensors_collector_no_added_state_reads(self):
        source=ROOT/'native.py';tree=ast.parse(source.read_text())
        fn=next(node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name=='workspace_sensors')
        namespace={'ar':N(async_get=lambda _:N(async_get_area=lambda area:N(labels={TAG}))),
                   'lr':N(async_get=lambda _:N(async_get_label=lambda tag:True)),'POLICY_READ':'read'}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),str(source),'exec'),namespace)
        calls=[]
        class States(dict):
            def get(self,key,*args):calls.append(key);return super().get(key,*args)
        hass=N(states=States(self.states));registry=N(entities=self.registry,async_get=self.registry.get)
        user=N(permissions=N(check_entity=lambda entity,_policy:entity in self.readable))
        scan=namespace['workspace_sensors'];ordinary=scan(hass,registry,user,ANCHOR);before=list(calls);calls.clear()
        captured=[];self.assertEqual(scan(hass,registry,user,ANCHOR,sensor_report_rows=captured),ordinary)
        self.assertEqual(calls,before);self.assertEqual(set(calls),{SENSOR,BINARY})
        self.assertTrue(all(state is self.states[row.entity_id] for row,state in captured))
        self.assertEqual([row.entity_id for row,_ in captured],[SENSOR,BINARY])

    def test_actual_workspace_handler_initial_fresh_unchanged_and_special_modes(self):
        source=ROOT/'native.py';tree=ast.parse(source.read_text())
        register=next(node for node in tree.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='register')
        capability=next(node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name=='admin_discovery_capability')
        self.assertIn('ADMIN_ZONE_DISCOVERY_READY = False',source.read_text())
        self.assertIn('NATIVE_MANAGEMENT_WATCH_READY = False',source.read_text())
        fn=next(node for node in register.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='workspace')
        fn.decorator_list=[]
        results=[];calls=[];user=N(id='user',is_admin=False,permissions=N(check_entity=lambda entity,_policy:entity in self.readable))
        conn=N(refresh_token_id='session',send_error=lambda *args:results.append(('error',args)),send_result=lambda *args:results.append(('result',args)))
        async def principal(_):calls.append('principal');return user
        def listing(h,r,u,a,**kw):
            calls.append('fresh_capture' if 'sensor_report_sources' in kw else 'ordinary')
            if 'sensor_report_sources' in kw:kw['sensor_report_sources'].update(self.sources)
            return deepcopy(self.listing if a else {'zones':[]})
        async def rooms(*a,**kw):
            calls.append('subrooms');self.states[SENSOR].last_reported+=timedelta(microseconds=1)
            return [],None,[],()
        hass=N(data={});reg=N(async_get=self.registry.get)
        util=types.ModuleType('homeassistant.util');util.dt=N(utcnow=lambda:NOW)
        space={'__package__':package.__name__,'source':N(_principal=principal,_active=lambda:True),'hass':hass,
               'er':N(async_get=lambda _:reg),'lr':N(async_get=lambda _:N(async_get_label=lambda _tag:None)),
               'dr':N(async_get=lambda _:N(async_get=lambda did:None)),
               'workspace_listing':listing,'existing_subrooms':rooms,'POLICY_READ':'read','MANUAL_LIGHTING_LABEL':'manual',
               'CORE_VERSION':'2026.12.3','ADMIN_ZONE_DISCOVERY_READY':False,'NATIVE_MANAGEMENT_WATCH_READY':False,
               'native_management_watches':None,
               'managed_scenes':N(writable=lambda _:False),'afterrun_cap_source':None,'witness_buffer':None,
               'finite_learning':None,'timeline_run_preview':False,'OVERVIEW_ACTIVE_PATHS_READY':False,'HISTORICAL_PIN_READY':False,
               'global_zone_status':None,'scene_device_setup':None,'visual_instance_metadata':lambda *a:{},
               'selectable_presentation':lambda _:None}
        exec(compile(ast.Module(body=[capability,fn],type_ignores=[]),str(source),'exec'),space)
        with patch.dict(sys.modules,{'homeassistant.util':util}):
            async def invoke(msg):await space['workspace'](hass,conn,{'id':1,'type':'fixture/workspace',**msg})
            asyncio.run(invoke({'anchor':ANCHOR}));self.assertEqual(results[-1][0],'result')
            response=results[-1][1][1];report=response.pop('sensor_report_times')
            # Plain native workspace now also reports its supported passive
            # departure review; special modes must not expose that capability.
            self.assertIs(response.pop('departure_review_supported'),True)
            self.assertEqual(calls,['principal','ordinary','subrooms','principal','fresh_capture'])
            self.assertEqual(next(row for row in report['items'] if row['entity']==SENSOR)['last_reported'],
                             self.states[SENSOR].last_reported.isoformat(timespec='microseconds'))
            calls.clear();asyncio.run(invoke({'anchor':ANCHOR,'include_habitus_availability':True}))
            self.assertEqual(results[-1][0],'result');self.assertEqual(results[-1][1][1],response)
            self.assertEqual(calls,['principal','ordinary','subrooms','principal','ordinary'])
            async def revoked_rooms(*a,**kw):
                self.readable.remove(BINARY);return [],None,[],()
            space['existing_subrooms']=revoked_rooms
            asyncio.run(invoke({'anchor':ANCHOR}));self.assertEqual(results[-1][0],'result')
            self.assertNotIn(BINARY,{row['entity'] for row in results[-1][1][1]['sensor_report_times']['items']})
            calls.clear()
            async def replaced_session(*a,**kw):
                conn.refresh_token_id='other';return [],None,[],()
            space['existing_subrooms']=replaced_session
            asyncio.run(invoke({'anchor':ANCHOR}));self.assertEqual(results[-1][0],'result')
            self.assertNotIn('sensor_report_times',results[-1][1][1])


if __name__=='__main__':unittest.main()

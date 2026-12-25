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

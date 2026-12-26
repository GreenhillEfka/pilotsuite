"""Actual native overview capture/projection and closed special handler branch; no HA boot."""
import ast,asyncio,json,re,sys,types
from hashlib import sha256
from collections.abc import Mapping
from math import isfinite
from pathlib import Path
from types import SimpleNamespace as N
from unittest import TestCase,main
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
NATIVE_TEXT=(ROOT/'native.py').read_text();VIEWS_TEXT=(ROOT/'habitus_views.py').read_text()
def make_namespace(native,views):
    tree=ast.parse(native)
    names={'workspace_listing','workspace_readings','overview_sensor_capture','workspace_overview_measurements','workspace_search_cards','current'}
    nodes=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in names]
    ns={'re':re,'Mapping':Mapping,'isfinite':isfinite,'POLICY_READ':'read','POLICY_CONTROL':'control','SCENE_LABEL':'pilotsuite_zone_scene',
        'json':json,'sha256':sha256,'Binding':lambda *args:args,'DOMAINS':('light','switch','media_player','fan','input_number','input_boolean'),
        'er':N(async_get=lambda h:h.registry),
        'ar':N(async_get=lambda h:N(async_get_area=h.areas.get)),
        'dr':N(async_get=lambda _:N(async_get=lambda _:None)),
        'lr':N(async_get=lambda _:N(async_get_label=lambda _:True))}
    exec(compile(ast.Module(body=nodes,type_ignores=[]),str(ROOT/'native.py'),'exec'),ns)
    exec(compile(views,str(ROOT/'habitus_views.py'),'exec'),ns)
    return ns,tree

class OpticalOverview(TestCase):
    def setUp(self):
        self.ns,self.tree=make_namespace(NATIVE_TEXT,VIEWS_TEXT)
        self.rows={};self.states={};self.areas={};self.denied=set();self.denied_control=set();self.calls=[]
        self.h=N(areas=self.areas,states=N(get=self.state))
        self.actor=N(id='actor',is_admin=True,permissions=N(check_entity=lambda id,p:id not in self.denied and (p!='control' or id not in self.denied_control)))
        self.config={'views':[]}
        self.add_zone('office');self.add_zone('other')
    def state(self,id):
        self.calls.append(id);return self.states.get(id)
    def row(self,id,tag,kind,unit,value,*,labels=None,hidden=False,registry_id=None,**flags):
        r=N(entity_id=id,id=registry_id or f'{len(self.rows)+1:032x}',domain=id.split('.')[0],
            labels=set(labels if labels is not None else [tag]),disabled=False,hidden_by='user' if hidden else None,
            area_id=tag if id.startswith('binary_sensor.') else None,device_id=None,platform='fixture',
            device_class=None,original_device_class=kind,unit_of_measurement=unit,
            unique_id=id,entity_category=None)
        self.rows[id]=r;self.states[id]=N(entity_id=id,state=value,name=id,attributes={'device_class':kind,'unit_of_measurement':unit,**flags})
        return r
    def add_zone(self,tag):
        self.areas[tag]=N(id=tag,labels={tag});self.row('binary_sensor.'+tag,tag,'occupancy',None,'on',labels={tag,'habitus_zone'})
        self.config['views'].append({'path':tag,'cards':[]})
    def listing(self,capture=None):
        self.reg=N(entities=self.rows,async_get=self.rows.get)
        return self.ns['workspace_listing'](self.h,self.reg,self.actor,None,overview_sensor_rows=capture)
    def project(self,zone,capture,witness=False,config=None):
        listing=self.listing(capture)
        row=next(z for z in listing['zones'] if z['anchor']=='binary_sensor.'+zone)
        refs=self.ns['zone_summary_refs'](self.config if config is None else config,zone,confirmed=True)
        if refs is None:return []
        return self.ns['workspace_overview_measurements'](self.h,self.reg,self.actor,row,zone,refs,capture,witness=witness)
    def test_exact_capture_shared_and_plain_no_lookup(self):
        self.row('sensor.shared','office','illuminance','lx','0',labels={'office','other'})
        self.row('sensor.foreign','foreign','illuminance','lx','7')
        self.row('sensor.denied','office','illuminance','lx','8');self.denied.add('sensor.denied')
        self.row('sensor.hidden','office','illuminance','lx','8',hidden=True)
        plain=self.listing()
        self.assertFalse(any(id.startswith('sensor.') for id in self.calls))
        self.calls.clear();capture=self.ns['overview_sensor_capture'](self.config)
        self.assertEqual(self.listing(capture),plain)
        self.assertEqual([x for x in self.calls if x.startswith('sensor.')],['sensor.shared'])
        self.assertIs(capture['rows']['binary_sensor.office'][0][1],capture['rows']['binary_sensor.other'][0][1])
    def test_exact_bounds_no_partial_promotion(self):
        for i in range(128):self.row(f'sensor.office_{i}','office',None,'%',str(i))
        capture=self.ns['overview_sensor_capture'](self.config);self.listing(capture)
        self.assertEqual(len(capture['rows']['binary_sensor.office']),128)
        self.row('sensor.over','office','illuminance','lx','1');self.row('sensor.other','other','illuminance','lx','2')
        capture=self.ns['overview_sensor_capture'](self.config);self.listing(capture)
        self.assertIsNone(capture['rows']['binary_sensor.office']);self.assertEqual(len(capture['rows']['binary_sensor.other']),1)
        self.assertEqual(capture['reads'],129)
        # New complete 8*128 exact global budget; next distinct row is overflow.
        self.setUp()
        for i in range(6):self.add_zone(f'z{i}')
        for tag in self.areas:
            for i in range(128):self.row(f'sensor.{tag}_{i}',tag,None,'%',str(i))
        capture=self.ns['overview_sensor_capture'](self.config);self.listing(capture)
        self.assertFalse(capture['overflow']);self.assertEqual(capture['reads'],1024)
        self.add_zone('spill');self.row('sensor.spill','spill','illuminance','lx','1')
        capture=self.ns['overview_sensor_capture'](self.config);self.listing(capture)
        self.assertTrue(capture['overflow']);self.assertEqual(capture['reads'],1024);self.assertEqual(capture['rows'],{})
    def test_reference_choice_and_actual_witness(self):
        self.row('sensor.office_temperatur','office','temperature','°C','21.5')
        self.row('sensor.lux','office','illuminance','lx','0')
        c=self.row('sensor.coverage','office',None,'%','55',labels={'office','pilotsuite_light_coverage'})
        self.config['views'][0]['cards']=[{'entity':'sensor.office_temperatur'}]
        capture=self.ns['overview_sensor_capture'](self.config)
        actual=self.project('office',capture,witness=True)
        self.assertEqual([r['kind'] for r in actual],['temperature','illuminance','coverage'])
        self.assertEqual(actual[-1],{'entity':'sensor.coverage','kind':'coverage','unit':'%','registry_id':c.id,'label_id':'office','reading_origin':'unique_assigned_light'})
        self.assertFalse(any('value' in row for row in actual))
        self.config['views'][0]['cards'].append({'entity':'sensor.office_helligkeit'})
        actual=self.project('office',self.ns['overview_sensor_capture'](self.config),witness=True)
        self.assertNotIn('illuminance',[r['kind'] for r in actual])
        e=self.row('sensor.office_helligkeit','office','illuminance','lx','unavailable')
        actual=self.project('office',self.ns['overview_sensor_capture'](self.config),witness=True)
        self.assertEqual(next(r for r in actual if r['kind']=='illuminance'),{'entity':e.entity_id,'kind':'illuminance','unit':'lx','registry_id':e.id,'label_id':'office'})
    def test_ambiguity_hidden_owner_and_bad_identity_no_winner(self):
        a=self.row('sensor.lux','office','illuminance','lx','0')
        self.row('sensor.ambiguous','office','illuminance','lx','unknown')
        self.assertEqual(self.project('office',self.ns['overview_sensor_capture'](self.config),True),[])
        del self.rows['sensor.ambiguous']
        self.row('sensor.foreign','other','temperature','°C','20',registry_id=a.id)
        self.assertEqual(self.project('office',self.ns['overview_sensor_capture'](self.config),True),[])
        self.row('binary_sensor.hidden','office','occupancy',None,'off',labels={'office','habitus_zone'},hidden=True)
        capture=self.ns['overview_sensor_capture'](self.config);self.calls.clear()
        self.assertEqual(self.project('office',capture),[]);self.assertNotIn('sensor.lux',self.calls)
    def test_overflow_preserves_explicit_climate_not_optical(self):
        self.row('sensor.office_temperatur','office','temperature','°C','21.5')
        self.row('sensor.lux','office','illuminance','lx','0')
        for i in range(127):self.row(f'sensor.extra_{i}','office',None,'%',str(i))
        self.config['views'][0]['cards']=[{'entity':'sensor.office_temperatur'}]
        self.assertEqual(self.project('office',self.ns['overview_sensor_capture'](self.config)),[{'entity':'sensor.office_temperatur','kind':'temperature','unit':'°C'}])
        self.assertEqual(self.project('office',self.ns['overview_sensor_capture'](self.config),True),[])
    def test_private_climate_direct_fallback_and_configured_witness_no_second_lookup(self):
        temp=self.row('sensor.office_temperatur','office','temperature','°F','70')
        hum=self.row('sensor.office_luftfeuchtigkeit','office','humidity','%','53')
        direct=self.project('office',self.ns['overview_sensor_capture'](self.config),True)
        self.assertEqual(direct,[{'entity':temp.entity_id,'kind':'temperature','unit':'°F','registry_id':temp.id,'label_id':'office','reading_origin':'unique_assigned_climate'},
                                 {'entity':hum.entity_id,'kind':'humidity','unit':'%','registry_id':hum.id,'label_id':'office','reading_origin':'unique_assigned_climate'}])
        self.config['views'][0]['cards']=[{'entity':temp.entity_id},{'entity':hum.entity_id}]
        capture=self.ns['overview_sensor_capture'](self.config);listing=self.listing(capture)
        row=next(z for z in listing['zones'] if z['anchor']=='binary_sensor.office')
        refs=self.ns['zone_summary_refs'](self.config,'office',confirmed=True);n=len(self.calls)
        got=self.ns['workspace_overview_measurements'](self.h,self.reg,self.actor,row,'office',refs,capture,witness=True)
        self.assertEqual(len(self.calls),n)
        self.assertEqual(got,[{'entity':temp.entity_id,'kind':'temperature','unit':'°F','registry_id':temp.id,'label_id':'office'},
                              {'entity':hum.entity_id,'kind':'humidity','unit':'%','registry_id':hum.id,'label_id':'office'}])
        self.states[hum.entity_id].attributes['assumed_state']=0
        private=self.project('office',self.ns['overview_sensor_capture'](self.config),True)
        ordinary=self.project('office',self.ns['overview_sensor_capture'](self.config),False)
        self.assertEqual([r['kind'] for r in private],['temperature'])
        self.assertEqual([r['kind'] for r in ordinary],['temperature','humidity'])
    def test_climate_explicit_missing_invalid_ambiguous_never_promotes_other_sensor(self):
        self.row('sensor.direct_temp','office','temperature','°C','20')
        self.row('sensor.direct_hum','office','humidity','%','51')
        declared='sensor.office_temperatur'
        self.config['views'][0]['cards']=[{'entity':declared}]
        out=self.project('office',self.ns['overview_sensor_capture'](self.config),True)
        self.assertEqual([(r['kind'],r['entity']) for r in out],[('humidity','sensor.direct_hum')])
        self.row(declared,'office','temperature','°C','unavailable')
        out=self.project('office',self.ns['overview_sensor_capture'](self.config),True)
        selected=next(r for r in out if r['kind']=='temperature')
        self.assertEqual(selected['entity'],declared);self.assertNotIn('reading_origin',selected)
        self.states[declared].attributes['unit_of_measurement']='ppm'
        out=self.project('office',self.ns['overview_sensor_capture'](self.config),True)
        self.assertNotIn('temperature',[r['kind'] for r in out])
        self.config['views'][0]['cards']=[]
        out=self.project('office',self.ns['overview_sensor_capture'](self.config),True)
        self.assertNotIn('temperature',[r['kind'] for r in out],'ambiguous current/registered candidates cannot promote direct source')
        del self.rows[declared];del self.states[declared]
        out=self.project('office',self.ns['overview_sensor_capture'](self.config),True)
        self.assertEqual(next(r for r in out if r['kind']=='temperature')['reading_origin'],'unique_assigned_climate')
        self.row('sensor.other_temp','office','temperature','°C','unknown')
        out=self.project('office',self.ns['overview_sensor_capture'](self.config),True)
        self.assertNotIn('temperature',[r['kind'] for r in out])
    def test_actual_search_history_comprehension_does_not_read_direct_fallback(self):
        temp=self.row('sensor.office_temperatur','office','temperature','°C','21.5')
        humidity=self.row('sensor.direct_hum','office','humidity','%','53')
        self.config['views'][0]['cards']=[{'entity':temp.entity_id}]
        climate=self.project('office',self.ns['overview_sensor_capture'](self.config))
        self.assertEqual([(r['kind'],r.get('reading_origin')) for r in climate],[('temperature',None),('humidity','unique_assigned_climate')])
        handler=next(n for n in ast.walk(self.tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=='workspace')
        assignment=next(n for n in ast.walk(handler) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Subscript) and isinstance(t.slice,ast.Constant) and t.slice.value=='search_history' for t in n.targets))
        self.calls.clear();zone_row={'climate_summary':climate};ns={'zone_row':zone_row,'climate':climate,'refs':{temp.entity_id},'hass':self.h}
        exec(compile(ast.Module(body=[assignment],type_ignores=[]),str(ROOT/'native.py'),'exec'),ns)
        self.assertEqual(self.calls,[temp.entity_id]);self.assertEqual(zone_row['search_history'],[{'entity':temp.entity_id,'unit':'°C','name':temp.entity_id}])
    def test_shared_direct_typed_climate_one_lookup_and_plain_percent_not_guessed(self):
        temp=self.row('sensor.shared_temperature','office','temperature','°C','19.5',labels={'office','other'})
        self.row('sensor.plain_percent','office',None,'%','40')
        self.denied.add('sensor.private_hum');self.row('sensor.private_hum','office','humidity','%','60')
        capture=self.ns['overview_sensor_capture'](self.config);listing=self.listing(capture)
        n=len(self.calls)
        for tag in ('office','other'):
            row=next(z for z in listing['zones'] if z['anchor']=='binary_sensor.'+tag)
            got=self.ns['workspace_overview_measurements'](self.h,self.reg,self.actor,row,tag,frozenset(),capture,witness=True)
            self.assertEqual(got,[{'entity':temp.entity_id,'kind':'temperature','unit':'°C','registry_id':temp.id,'label_id':tag,'reading_origin':'unique_assigned_climate'}])
        self.assertEqual(len(self.calls),n);self.assertEqual(self.calls.count(temp.entity_id),1);self.assertNotIn('sensor.private_hum',self.calls)
    def test_malformed_dashboard_not_known_absent(self):
        refs=self.ns['zone_summary_refs']
        self.assertIsNone(refs({'views':[{'path':'office'},{'path':'office'}]},'office',confirmed=True))
        self.assertEqual(refs({'views':[{'path':'office'},{'path':'office'}]},'office'),frozenset())
        self.assertEqual(refs({'views':[]},'office',confirmed=True),frozenset())
        self.assertIsNone(refs({},'office',confirmed=True))
        self.assertIsNone(self.ns['overview_sensor_capture']({}))
    def test_actual_special_handler_one_listing_private_climate_optical_and_exact_device_search(self):
        self.row('sensor.lux','office','illuminance','lx','0')
        temperature=self.row('sensor.office_temperatur','office','temperature','°C','21.5')
        humidity=self.row('sensor.office_luftfeuchtigkeit','office','humidity','%','53')
        self.config['views'][0]['cards']=[{'entity':temperature.entity_id},{'entity':humidity.entity_id}]
        light=self.row('light.journey','office',None,None,'on',supported_features=0)
        self.states[light.entity_id].name='Fixture Journey Light'
        self.row('light.shared','office',None,None,'on',labels={'office','other'})
        self.row('light.hidden','office',None,None,'on',hidden=True)
        self.row('light.denied','office',None,None,'on');self.denied.add('light.denied')
        self.row('light.denied_control','office',None,None,'on');self.denied_control.add('light.denied_control')
        self.row('light.group','office',None,None,'on').platform='group'
        self.row('light.diagnostic','office',None,None,'on').entity_category='diagnostic'
        self.row('light.foreign','foreign',None,None,'on')
        fallback=self.row('sensor.other_temperature','other','temperature','°C','23')
        self.reg=N(entities=self.rows,async_get=self.rows.get);self.h.registry=self.reg
        handler=next(n for n in ast.walk(self.tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=='workspace')
        flag=next(n for n in handler.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='overview_light' for t in n.targets))
        guard=handler.body[handler.body.index(flag)+1]
        branch=next(n for n in handler.body if isinstance(n,ast.If) and isinstance(n.test,ast.Name) and n.test.id=='overview_light')
        ret=ast.parse('return listing').body[0]
        fn=ast.parse('async def special(hass,registry,user,source,connection,msg,weather_claims,weather_candidates):\n pass').body[0];fn.body=[flag,guard,branch,ret]
        ns=dict(self.ns,ADMIN_ZONE_DISCOVERY_READY=False,NATIVE_MANAGEMENT_WATCH_READY=False,native_management_watches=None);calls=[]
        actual=ns['workspace_listing']
        def listing(h,r,u,a,**kw):
            calls.append((u,a,kw['overview_sensor_rows']));return actual(h,r,u,a,overview_sensor_rows=kw['overview_sensor_rows'])
        ns['workspace_listing']=listing;exec(compile(ast.fix_missing_locations(ast.Module(body=[fn],type_ignores=[])),str(ROOT/'native.py'),'exec'),ns)
        async def cfg(_):return self.config
        async def principal(_):return self.actor
        self.h.data={'lovelace':N(dashboards={'habitus-zonen':N(async_load=cfg,config={})})}
        conn=N(send_error=lambda *args:errors.append(args));errors=[]
        fake=types.ModuleType('homeassistant.components.lovelace.const');fake.LOVELACE_DATA='lovelace'
        msg={'id':1,'type':'pilotsuite_single_action/workspace','include_overview_light_summary':True}
        with patch.dict(sys.modules,{'homeassistant.components.lovelace.const':fake}):
            got=asyncio.run(ns['special'](self.h,self.reg,self.actor,N(_principal=principal,_active=lambda:True),conn,msg,[],None))
            self.assertEqual(len(calls),1);self.assertEqual(errors,[])
            row=next(z for z in got['zones'] if z['anchor']=='binary_sensor.office')
            self.assertEqual([r['kind'] for r in row['light_summary']],['illuminance'])
            self.assertIn('climate_summary',row)
            self.assertEqual(row['climate_summary'],[
                {'entity':temperature.entity_id,'kind':'temperature','unit':'°C','registry_id':temperature.id,'label_id':'office'},
                {'entity':humidity.entity_id,'kind':'humidity','unit':'%','registry_id':humidity.id,'label_id':'office'}])
            self.assertEqual(row['search_lights'],[{'entity':light.entity_id,'name':'Fixture Journey Light'}])
            other=next(z for z in got['zones'] if z['anchor']=='binary_sensor.other')
            self.assertFalse(other.get('search_lights'))
            self.assertEqual(row.get('search_history'),[
                {'entity':temperature.entity_id,'unit':'°C','name':temperature.entity_id},
                {'entity':humidity.entity_id,'unit':'%','name':humidity.entity_id}])
            self.assertFalse(any(key in row for key in ('search_scenes','search_rooms')))
            self.assertFalse(other.get('search_history'))
            for entity in (temperature.entity_id,humidity.entity_id,'sensor.lux'):
                self.assertEqual(self.calls.count(entity),1)
            for extra in ({'anchor':'binary_sensor.office'},{'include_overview_context':True},{'include_overview_light_summary':False}):
                self.assertIsNone(asyncio.run(ns['special'](self.h,self.reg,self.actor,N(_principal=principal,_active=lambda:True),conn,{**msg,**extra},[],None)))
            self.assertEqual(len(calls),1);self.assertEqual(len(errors),3)
            async def changed(_):return N(id='different',is_admin=True)
            self.assertIsNone(asyncio.run(ns['special'](self.h,self.reg,self.actor,N(_principal=changed,_active=lambda:True),conn,msg,[],None)))
            self.assertEqual(len(calls),1);self.assertEqual(errors[-1][1],'changed')
            # Device discovery is independent of optical/dashboard availability;
            # still exactly one listing and the existing search cardinality fence.
            self.h.data={}
            no_config=asyncio.run(ns['special'](self.h,self.reg,self.actor,N(_principal=principal,_active=lambda:True),conn,msg,[],None))
            row=next(z for z in no_config['zones'] if z['anchor']=='binary_sensor.office')
            self.assertEqual(row.get('search_lights'),[{'entity':light.entity_id,'name':'Fixture Journey Light'}])
            self.assertNotIn('climate_summary',row)
            self.assertEqual(len(calls),2)
            for i in range(31):self.add_zone('extra'+str(i))
            too_many=asyncio.run(ns['special'](self.h,self.reg,self.actor,N(_principal=principal,_active=lambda:True),conn,msg,[],None))
            self.assertEqual(len(too_many['zones']),33)
            self.assertFalse(any('search_lights' in r for r in too_many['zones']))
            self.assertEqual(len(calls),3)

if __name__=='__main__':main()

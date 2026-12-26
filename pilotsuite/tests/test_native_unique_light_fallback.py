"""Exact source projection, no Core boot or extra State read."""
import ast
from collections.abc import Mapping
from math import isfinite
from pathlib import Path
import re
from types import SimpleNamespace as N
import unittest

ROOT=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'
def functions(source=None):
    text=ROOT.read_text() if source is None else source
    tree=ast.parse(text)
    selected=[node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name in ('workspace_readings','merge_unique_assigned_light_readings')]
    space={'re':re,'isfinite':isfinite,'Mapping':Mapping,'POLICY_READ':'read',
        'ar':N(async_get=lambda _:N(async_get_area=lambda a:N(labels={'office'}))),
        'lr':N(async_get=lambda _:N(async_get_label=lambda t:True))}
    exec(compile(ast.Module(body=selected,type_ignores=[]),str(ROOT),'exec'),space)
    return space

class UniqueLightSummaryTests(unittest.TestCase):
    def test_exact_optical_fallback_reuses_final_reading(self):
        space=functions();anchor='binary_sensor.anchor';owner=N(entity_id=anchor,domain='binary_sensor',area_id='a',labels={'office','habitus_zone'});tag='office'
        def r(entity,kind,unit,labels=None):return N(entity_id=entity,domain='sensor',labels=labels or {tag},disabled=False,hidden_by=None,device_class=None,original_device_class=kind,unit_of_measurement=unit)
        def s(entity,kind,unit,value,**flags):return N(entity_id=entity,state=value,name=entity,attributes={'device_class':kind,'unit_of_measurement':unit,**flags})
        temp='sensor.office_temperatur';lux='sensor.actual_lux';cov='sensor.actual_coverage';exp='sensor.office_helligkeit';other='sensor.other_lux'
        base=[r(temp,'temperature','°C'),r(lux,'illuminance','lx'),r(cov,None,'%',{tag,'pilotsuite_light_coverage'})]
        states={temp:s(temp,'temperature','°C','21.5'),lux:s(lux,'illuminance','lx','0'),cov:s(cov,None,'%','55')}
        def project(entries,states,summary,denied=()):
            rows={x.entity_id:x for x in [owner,*entries]};calls=[];reg=N(async_get=rows.get,entities=rows);h=N(states=N(get=lambda e:(calls.append(e),states.get(e))[1]));u=N(permissions=N(check_entity=lambda e,p:e not in denied));f=space['workspace_readings'];direct=f(h,reg,u,anchor);chosen=f(h,reg,u,anchor,summary);n=len(calls)
            merged=space.get('merge_unique_assigned_light_readings',lambda direct,chosen,summary:chosen)(direct,chosen,summary)
            self.assertEqual(len(calls),n)
            return {r['kind']:r for r in merged}
        for case,entries,st,summary,denied,expected in [
            ('temp-only',base,states,{temp},(),{'temperature','illuminance','coverage'}),
            ('rooms-only',base,states,frozenset(),(),{'temperature','illuminance','coverage'}),
            ('explicit unavailable',base+[r(exp,'illuminance','lx')],{**states,exp:s(exp,'illuminance','lx','unavailable')},{temp,exp},(),{'temperature','coverage'}),
            ('explicit missing',base,states,{temp,exp},(),{'temperature','coverage'}),
            ('explicit valid',base+[r(exp,'illuminance','lx')],{**states,exp:s(exp,'illuminance','lx','12')},{temp,exp},(),{'temperature','illuminance','coverage'}),
            ('ambiguous alt',base+[r(other,'illuminance','lx')],{**states,other:s(other,'illuminance','lx','7')},{temp},(),{'temperature','coverage'}),
            ('ambiguous unavailable',base+[r(other,'illuminance','lx')],{**states,other:s(other,'illuminance','lx','unavailable')},{temp},(),{'temperature','coverage'}),
            ('shared unique',base[:1]+[r(lux,'illuminance','lx',{tag,'shared'})]+base[2:],states,{temp},(),{'temperature','illuminance','coverage'}),
            ('foreign',base[:1]+[r(lux,'illuminance','lx',{'foreign'})]+base[2:],states,{temp},(),{'temperature','coverage'}),
            ('denied',base,states,{temp},(lux,),{'temperature','coverage'}),
            ('classless plain percent',base[:2]+[r(cov,None,'%')],states,{temp},(),{'temperature','illuminance'}),
            ('explicit coverage missing',base,states,{temp,'sensor.office_raumausleuchtung'},(),{'temperature','illuminance'}),
            ('wrong State identity',base,{**states,lux:s('sensor.foreign','illuminance','lx','0')},{temp},(),{'temperature','coverage'}),
            ('invalid assumed flag',base,{**states,lux:s(lux,'illuminance','lx','0',assumed_state=0)},{temp},(),{'temperature','coverage'}),
        ]:
            with self.subTest(case=case):
                result=project(entries,st,summary,denied);self.assertEqual(set(result),expected)
                if case=='temp-only':
                    self.assertEqual(result['illuminance']['value'],0);self.assertEqual(result['coverage']['value'],55)
                    self.assertTrue(all(result[k]['reading_origin']=='unique_assigned_light' for k in ('coverage','illuminance')))
                if case=='explicit valid':
                    self.assertEqual(result['illuminance']['entity'],exp);self.assertNotIn('reading_origin',result['illuminance'])

    def test_selected_climate_fallback_reuses_final_typed_values_with_explicit_block(self):
        space=functions();anchor='binary_sensor.anchor';tag='office';owner=N(entity_id=anchor,domain='binary_sensor',area_id='a',labels={tag,'habitus_zone'})
        def row(id,kind,unit,labels=None):return N(entity_id=id,domain='sensor',labels=labels or {tag},disabled=False,hidden_by=None,device_class=None,original_device_class=kind,unit_of_measurement=unit)
        def state(id,kind,unit,value,**flags):return N(entity_id=id,state=value,name=id,attributes={'device_class':kind,'unit_of_measurement':unit,**flags})
        t='sensor.direct_temp';h='sensor.direct_hum';declared='sensor.office_temperatur';other='sensor.other_temp';lux='sensor.office_helligkeit'
        entries=[row(t,'temperature','°C',{tag,'shared'}),row(h,'humidity','%'),row(lux,'illuminance','lx')]
        states={t:state(t,'temperature','°C','-5.5'),h:state(h,'humidity','%','0'),lux:state(lux,'illuminance','lx','42')}
        def project(rows,st,summary,denied=()):
            reg=N(entities={r.entity_id:r for r in [owner,*rows]});reg.async_get=reg.entities.get;calls=[]
            hass=N(states=N(get=lambda id:(calls.append(id),st.get(id))[1]));user=N(permissions=N(check_entity=lambda id,p:id not in denied))
            f=space['workspace_readings'];direct=f(hass,reg,user,anchor);chosen=f(hass,reg,user,anchor,summary);n=len(calls)
            merged=space['merge_unique_assigned_light_readings'](direct,chosen,summary)
            self.assertEqual(len(calls),n)
            return {r['kind']:r for r in merged}
        for name,rows,st,summary,denied,expected in [
            ('absent axes',entries,states,{lux},(),{'temperature','humidity','illuminance'}),
            ('missing explicit temp',entries,states,{lux,declared},(),{'humidity','illuminance'}),
            ('unavailable explicit',entries+[row(declared,'temperature','°C')],{**states,declared:state(declared,'temperature','°C','unavailable')},{lux,declared},(),{'humidity','illuminance'}),
            ('valid explicit',entries+[row(declared,'temperature','°C')],{**states,declared:state(declared,'temperature','°C','22')},{lux,declared},(),{'temperature','humidity','illuminance'}),
            ('ambiguous direct',entries+[row(other,'temperature','°C')],{**states,other:state(other,'temperature','°C','unknown')},{lux},(),{'humidity','illuminance'}),
            ('denied direct',entries,states,{lux},(t,),{'humidity','illuminance'}),
            ('invalid climate flag',entries,{**states,h:state(h,'humidity','%','50',restored=True)},{lux},(),{'temperature','illuminance'}),
            ('below absolute zero',entries,{**states,t:state(t,'temperature','°C','-274')},{lux},(),{'humidity','illuminance'}),
            ('humidity exceeds range',entries,{**states,h:state(h,'humidity','%','101')},{lux},(),{'temperature','illuminance'}),
        ]:
            with self.subTest(case=name):
                result=project(rows,st,summary,denied);self.assertEqual(set(result),expected)
                if name=='absent axes':
                    self.assertEqual(result['temperature']['value'],-5.5);self.assertEqual(result['humidity']['value'],0)
                    self.assertEqual(result['temperature']['reading_origin'],'unique_assigned_climate');self.assertEqual(result['humidity']['reading_origin'],'unique_assigned_climate')
                if name=='valid explicit':
                    self.assertEqual(result['temperature']['entity'],declared);self.assertNotIn('reading_origin',result['temperature'])

if __name__=='__main__':unittest.main()

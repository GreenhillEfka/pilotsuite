"""Actual local dialog with current native reading projections (Core-shaped fixtures)."""
import ast
import importlib.util
from math import isfinite
from pathlib import Path
import sys
from types import ModuleType,SimpleNamespace as N
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'


def module(name,**values):
    result=ModuleType(name);result.__dict__.update(values);return result


class NativeStyxMeasurements(unittest.TestCase):
    def setUp(self):
        self.rows={};self.states={};self.denied=set();self.areas={}
        self.anchor='binary_sensor.office';self.other='binary_sensor.kitchen'
        def add_anchor(key,area,tag):
            self.areas[area]=N(id=area,name=area,labels={tag})
            self.rows[key]=N(id=key,entity_id=key,domain='binary_sensor',platform='fixture',unique_id=key,
                area_id=area,labels={tag,'habitus_zone'},disabled=False,hidden_by=None,device_id=None)
            self.states[key]=N(state='on',attributes={'device_class':'occupancy'},name=area)
        add_anchor(self.anchor,'Laborbüro','office')
        add_anchor(self.other,'Küche','kitchen')
        self.add_sensor('sensor.temperature','temperature','°C','21.5')
        self.add_sensor('sensor.humidity','humidity','%','45')
        self.add_sensor('sensor.lux','illuminance','lx','30')
        self.registry=N(entities=self.rows,async_get=self.rows.get)
        self.hass=N(states=self.states)
        self.user=N(id='fixture',permissions=N(check_entity=lambda entity,policy:entity not in self.denied))
        er=N(async_get=lambda _:self.registry);ar=N(async_get=lambda _:N(async_get_area=self.areas.get))
        lr=N(async_get=lambda _:N(async_get_label=lambda key:key in ('office','kitchen','habitus_zone')))
        dr=N(async_get=lambda _:N(async_get=lambda _:None))
        namespace={'er':er,'ar':ar,'lr':lr,'dr':dr,'POLICY_READ':'read','isfinite':isfinite}
        tree=ast.parse((ROOT/'native.py').read_text())
        nodes=[node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name in ('workspace_readings','workspace_sensors')]
        self.assertEqual(len(nodes),2)
        exec(compile(ast.Module(body=nodes,type_ignores=[]),str(ROOT/'native.py'),'exec'),namespace)
        package='fixture_styx_measurements'
        native=module(package+'.native',workspace_readings=namespace['workspace_readings'],workspace_sensors=namespace['workspace_sensors'],
                      current=lambda *args:None,capable=lambda *args:False)
        mocks={package:module(package,__path__=[str(ROOT)]),native.__name__:native,
               package+'.parameters':module(package+'.parameters',brightness=lambda _:None),
               'homeassistant.auth.permissions.const':module('homeassistant.auth.permissions.const',POLICY_READ='read'),
               'homeassistant.helpers':module('homeassistant.helpers',area_registry=ar,device_registry=dr,entity_registry=er,label_registry=lr)}
        self.patch=patch.dict(sys.modules,mocks);self.patch.start();self.addCleanup(self.patch.stop)
        spec=importlib.util.spec_from_file_location(package+'.dialog',ROOT/'dialog.py')
        self.dialog=importlib.util.module_from_spec(spec);spec.loader.exec_module(self.dialog)

    def add_sensor(self,key,kind,unit,value,labels=None):
        self.rows[key]=N(id=key,entity_id=key,domain='sensor',platform='fixture',unique_id=key,
            area_id='Laborbüro',labels=set(labels or {'office'}),disabled=False,hidden_by=None,device_id=None)
        self.states[key]=N(entity_id=key,state=value,attributes={'device_class':kind,'unit_of_measurement':unit},name='Private sensor')

    def answer(self,question,selection=None):
        return self.dialog.answer(self.hass,self.user,question,selection)

    def test_exact_three_measurements_use_real_existing_projections(self):
        for question,text in (('Temperatur im Laborbüro','Temperatur 21,5 °C'),
                              ('Luftfeuchte im Laborbüro','Luftfeuchtigkeit 45 %'),
                              ('Lux im Laborbüro','Beleuchtungsstärke 30 lx')):
            result=self.answer(question)
            self.assertEqual(result['code'],'measurement');self.assertIn(text,result['answer'])
            self.assertIn('Kein Geräteauftrag',result['answer'])
            self.assertNotIn('Private sensor',result['answer']);self.assertEqual(result['choices'],[])

    def test_ambiguity_setting_and_wrong_quantity_never_measurement(self):
        for question in ('Temperatur im Labor','Temperatur im Laborbüro und Küche',
                         'Temperatur und Lux im Laborbüro','Stelle die Temperatur im Laborbüro ein',
                         'Helligkeit im Laborbüro','Leuchtdichte im Laborbüro','Thermostat Temperatur im Laborbüro'):
            result=self.answer(question);self.assertNotEqual(result['code'],'measurement');self.assertNotIn('21,5',result['answer'])
        self.assertEqual(self.answer('Helligkeit im Laborbüro')['code'],'type')
        self.areas['Laborbüro'].name='Lux Büro'
        self.assertEqual(self.answer('Ist die Präsenz in Lux Büro aktiv?')['code'],'presence')
        self.assertEqual(self.answer('Temperatur in Lux Büro')['code'],'measurement')


    def test_unknown_ambiguous_shared_denied_and_wrong_units_fail_neutral(self):
        query='Temperatur im Laborbüro'
        self.denied.add('sensor.temperature')
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable');self.denied.clear()
        self.rows['sensor.temperature'].labels.add('kitchen')
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        self.rows['sensor.temperature'].labels.remove('kitchen')
        self.add_sensor('sensor.duplicate','temperature','°C','22')
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        self.rows.pop('sensor.duplicate');self.states.pop('sensor.duplicate')
        self.states['sensor.temperature'].attributes['unit_of_measurement']='°F?'
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        self.states['sensor.temperature'].attributes['unit_of_measurement']='°C'
        self.states['sensor.temperature'].state='unknown'
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        self.states['sensor.temperature'].state='21.5';self.states['sensor.temperature'].attributes['restored']=True
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        self.states['sensor.temperature'].attributes.pop('restored')
        self.states[self.anchor].state='unknown'
        self.assertEqual(self.answer(query)['code'],'measurement')
        self.states[self.anchor].state='on';self.denied.add(self.anchor)
        self.assertNotEqual(self.answer(query)['code'],'measurement')

    def test_generic_label_and_unknown_presence_allow_exact_measurement(self):
        generic='habitus_status'
        for key in (self.anchor,self.other,'sensor.temperature'):
            self.rows[key].labels.add(generic)
        question='Wie hoch ist die Temperatur im Laborbüro?'
        self.assertIn('21,5 °C',self.answer(question)['answer'])
        self.states[self.anchor].state='unknown'
        self.assertEqual(self.answer(question)['code'],'measurement')
        self.rows[self.other].area_id='missing'
        self.assertEqual(self.answer(question)['code'],'measurement_unavailable')
        self.rows[self.other].area_id='Küche'
        self.states['sensor.temperature'].entity_id='sensor.wrong'
        self.assertEqual(self.answer(question)['code'],'measurement_unavailable')

    def test_malformed_nonbinary_zone_marker_with_overlap_fails_closed(self):
        self.rows['sensor.temperature'].labels.add('habitus_status')
        self.add_sensor('sensor.invalid_marker','humidity','%','40',{'habitus_zone','habitus_status'})
        self.assertEqual(self.answer('Temperatur im Laborbüro')['code'],'measurement_unavailable')

    def test_relative_humidity_reference_bounds_preserve_raw(self):
        native=sys.modules['fixture_styx_measurements.native']
        query='Luftfeuchte im Laborbüro'
        entity='sensor.humidity'
        state=self.states[entity]
        anchor=self.rows[self.anchor]
        for raw in ('-1','101','999','0','57','100'):
            with self.subTest(raw=raw):
                state.state=raw;valid=0<=float(raw)<=100
                rows=[row for row in native.workspace_readings(self.hass,self.registry,self.user,self.anchor) if row['kind']=='humidity']
                self.assertEqual(len(rows),int(valid))
                response=self.answer(query)
                self.assertEqual(response['code'],'measurement' if valid else 'measurement_unavailable')
                if valid:
                    self.assertEqual(rows[0]['value'],float(raw));self.assertIn(f'Luftfeuchtigkeit {raw} %',response['answer'])
                else:self.assertNotIn(f'Luftfeuchtigkeit {raw} %',response['answer'])
                raw_rows=[row for row in native.workspace_sensors(self.hass,self.registry,self.user,self.anchor)['items'] if row['entity']==entity]
                self.assertEqual([row['state'] for row in raw_rows],[raw])
                structural=[row for row in native.workspace_readings(self.hass,self.registry,self.user,self.anchor,references_only=True) if row['kind']=='humidity']
                self.assertEqual(structural,[{'entity':entity,'kind':'humidity','unit':'%'}])
        state.state='45';self.states[self.anchor].state='unknown'
        self.assertEqual(self.answer(query)['code'],'measurement')
        for flag in ('restored','assumed_state'):
            state.attributes[flag]=True;self.assertEqual(self.answer(query)['code'],'measurement_unavailable');state.attributes.pop(flag)
        state.state='unknown';self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        state.state='101';self.add_sensor('sensor.humidity_other','humidity','%','40')
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        state.state='45';self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        self.rows.pop('sensor.humidity_other');self.states.pop('sensor.humidity_other')
        self.assertEqual(self.answer(query)['code'],'measurement')

"""Actual local dialog with current native reading projections (Core-shaped fixtures)."""
import ast
import importlib.util
from collections.abc import Mapping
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
        self.label_ids={'office','kitchen','habitus_zone','pilotsuite_light_coverage'}
        lr=N(async_get=lambda _:N(async_get_label=lambda key:key in self.label_ids))
        dr=N(async_get=lambda _:N(async_get=lambda _:None))
        namespace={'er':er,'ar':ar,'lr':lr,'dr':dr,'POLICY_READ':'read','isfinite':isfinite,'Mapping':Mapping}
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

    def test_exact_device_state_question_is_read_only_not_capability(self):
        native=sys.modules['fixture_styx_measurements.native']
        entity='light.fixture';self.rows[entity]=N(id='light-id',entity_id=entity,domain='light',labels={'office'},disabled=False,device_id=None)
        target=self.states[entity]=N(entity_id=entity,state='on',attributes={},name='Fixture Licht')
        binding=N(zone_id=self.anchor,member_id=entity,registry_id='light-id')
        with patch.object(native,'current',return_value=(binding,target)) as current, patch.object(native,'capable',return_value=True) as capable:
            for question,state,reported in (
                    ('Ist das Licht im Laborbüro an?','off','ausgeschaltet'),
                    ('Ist die Lampe im Laborbüro aus?','on','eingeschaltet'),
                    ('Ist die Leuchte gerade an im Laborbüro?','on','eingeschaltet')):
                target.state=state;result=self.answer(question)
                self.assertEqual(result['code'],'device_state');self.assertIn('meldet '+reported,result['answer'])
                self.assertIn('Kein Geräteauftrag',result['answer']);self.assertEqual(result['choices'],[])
            self.assertEqual(current.call_count,3);capable.assert_not_called()
            for question in ('Schalte das Licht im Laborbüro an','Ist das Licht morgen im Laborbüro an?',
                             'Ist das Licht im Laborbüro nicht an?','Ist das Licht im Laborbüro seit gestern an?'):
                self.assertNotEqual(self.answer(question)['code'],'device_state')
            self.assertTrue(capable.called)
            for flag in ('restored','assumed_state'):
                target.attributes[flag]=0
                self.assertEqual(self.answer('Ist das Licht im Laborbüro an?')['code'],'unknown_state')
                target.attributes.clear()
            for field,value in (('zone_id',self.other),('member_id','light.foreign'),('registry_id','changed')):
                previous=getattr(binding,field);setattr(binding,field,value)
                self.assertEqual(self.answer('Ist das Licht im Laborbüro an?')['code'],'unknown_state')
                setattr(binding,field,previous)
            self.denied.add(entity);self.assertEqual(self.answer('Ist das Licht im Laborbüro an?')['code'],'read_denied');self.denied.clear()
            current.return_value=(binding,N(entity_id=entity,state='on',attributes={},name='Replacement'))
            self.assertEqual(self.answer('Ist das Licht im Laborbüro an?')['code'],'unknown_state')
            current.return_value=None
            self.assertEqual(self.answer('Ist das Licht im Laborbüro an?')['code'],'no_single')


    def test_explicit_beleuchtungsgrad_is_same_labelled_current_coverage_not_dimming(self):
        entity='sensor.coverage_reference';tag='pilotsuite_light_coverage'
        self.add_sensor(entity,None,'%','54',{'office',tag})
        for question in ('Beleuchtungsgrad im Laborbüro','Wie hoch ist der Raumbeleuchtungsgrad im Laborbüro?','Raumausleuchtung im Laborbüro'):
            result=self.answer(question)
            self.assertEqual(result['code'],'measurement',question)
            self.assertIn('Raumausleuchtung (gemeldeter Referenzwert) 54 %',result['answer'])
            self.assertIn('Kein Geräteauftrag',result['answer'])
        native=sys.modules['fixture_styx_measurements.native']
        with patch.object(native,'workspace_readings',wraps=native.workspace_readings) as readings, patch.object(native,'workspace_sensors',wraps=native.workspace_sensors) as sensors:
            for question in ('Beleuchtungsgrad gestern im Laborbüro','Stelle den Beleuchtungsgrad im Laborbüro ein','Helligkeit im Laborbüro'):
                self.assertEqual(self.answer(question)['code'],'type')
            readings.assert_not_called();sensors.assert_not_called()
        self.rows[entity].labels.remove(tag)
        self.assertEqual(self.answer('Beleuchtungsgrad im Laborbüro')['code'],'measurement_unavailable')
        self.rows[entity].labels.add(tag);self.states[entity].state='unknown'
        self.assertEqual(self.answer('Beleuchtungsgrad im Laborbüro')['code'],'measurement_unavailable')


    def test_exact_three_measurements_use_real_existing_projections(self):
        for question,text in (('Temperatur im Laborbüro','Temperatur 21,5 °C'),
                              ('Luftfeuchte im Laborbüro','Luftfeuchtigkeit 45 %'),
                              ('Lux im Laborbüro','Beleuchtungsstärke 30 lx')):
            result=self.answer(question)
            self.assertEqual(result['code'],'measurement');self.assertIn(text,result['answer'])
            self.assertIn('Kein Geräteauftrag',result['answer'])
            self.assertNotIn('Private sensor',result['answer']);self.assertEqual(result['choices'],[])

    def test_explicit_noncurrent_measurement_is_neutral_without_reading(self):
        native=sys.modules['fixture_styx_measurements.native']
        questions=(
            'Temperatur gestern im Laborbüro', 'Temperatur vorhin im Laborbüro',
            'Lux im Laborbüro vor einer Stunde', 'Luftfeuchte im Laborbüro letzte Woche',
            'Temperatur morgen im Laborbüro', 'Temperatur im Laborbüro heute Abend',
            'durchschnittliche Temperatur im Laborbüro', 'Temperatur im Laborbüro im Tagesmittel',
            'Temperatur im Laborbüro um 8', 'Temperatur im Laborbüro nicht gestern sondern jetzt',
            'Temperaturverlauf im Laborbüro und aktuelle Temperatur',
        )
        with patch.object(native,'workspace_readings',wraps=native.workspace_readings) as readings, patch.object(native,'workspace_sensors',wraps=native.workspace_sensors) as sensors:
            for question in questions:
                with self.subTest(question=question):
                    result=self.answer(question)
                    self.assertEqual(result['code'],'type');self.assertEqual(result['choices'],[])
                    self.assertIn('Kein Geräteauftrag',result['answer'])
                    self.assertIn('aktuellen Einzelmesswert',result['answer'])
                    self.assertNotIn('21,5',result['answer']);self.assertNotIn('45 %',result['answer']);self.assertNotIn('30 lx',result['answer'])
            readings.assert_not_called();sensors.assert_not_called()

    def test_explicit_current_measurement_and_temporal_room_name(self):
        for qualifier in ('jetzt','aktuell','gerade','heute'):
            with self.subTest(qualifier=qualifier):
                result=self.answer('Temperatur '+qualifier+' im Laborbüro')
                self.assertEqual(result['code'],'measurement');self.assertIn('21,5 °C',result['answer'])
        self.areas['Laborbüro'].name='Morgen Büro'
        self.assertIn('21,5 °C',self.answer('Temperatur jetzt im Morgen Büro')['answer'])
        self.assertEqual(self.answer('Temperatur gestern im Morgen Büro')['code'],'type')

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

    def test_temperature_reference_physical_bounds_preserve_raw(self):
        native=sys.modules['fixture_styx_measurements.native']
        query='Temperatur im Laborbüro';entity='sensor.temperature';state=self.states[entity]
        for unit,bound,raws in (('°C',-273.15,('-300','-273.16','-273.15','-20','0','21.5')),('°F',-459.67,('-500','-459.68','-459.67','-20','0','70.7'))):
            state.attributes['unit_of_measurement']=unit
            for raw in raws:
                with self.subTest(unit=unit,raw=raw):
                    state.state=raw;valid=float(raw)>=bound
                    rows=[r for r in native.workspace_readings(self.hass,self.registry,self.user,self.anchor) if r['kind']=='temperature']
                    self.assertEqual(len(rows),int(valid))
                    response=self.answer(query)
                    self.assertEqual(response['code'],'measurement' if valid else 'measurement_unavailable')
                    if valid:self.assertEqual((rows[0]['value'],rows[0]['unit']),(float(raw),unit))
                    diagnostic=[r for r in native.workspace_sensors(self.hass,self.registry,self.user,self.anchor)['items'] if r['entity']==entity]
                    self.assertEqual([(r['state'],r['unit']) for r in diagnostic],[(raw,unit)])
                    structural=[r for r in native.workspace_readings(self.hass,self.registry,self.user,self.anchor,references_only=True) if r['kind']=='temperature']
                    self.assertEqual(structural,[{'entity':entity,'kind':'temperature','unit':unit}])
            state.state='unknown';self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
            state.state='-20';self.add_sensor('sensor.temperature_duplicate','temperature',unit,'25')
            self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
            self.rows.pop('sensor.temperature_duplicate');self.states.pop('sensor.temperature_duplicate')
            self.assertEqual(self.answer(query)['code'],'measurement')

    def test_explicit_coverage_only_exact_label_reference(self):
        query='Raumausleuchtung im Laborbüro';entity='sensor.coverage_reference';tag='pilotsuite_light_coverage'
        self.add_sensor(entity,None,'%','54',{'office',tag})
        source=self.rows[entity];state=self.states[entity]
        native=sys.modules['fixture_styx_measurements.native']
        for raw in ('0','54','100','54.5'):
            with self.subTest(valid=raw):
                state.state=raw;result=self.answer(query)
                self.assertEqual(result['code'],'measurement');self.assertIn('Raumausleuchtung (gemeldeter Referenzwert) '+raw.replace('.',',')+' %',result['answer'])
                self.assertIn('Kein Geräteauftrag',result['answer']);self.assertEqual(result['choices'],[]);self.assertNotIn('Private sensor',result['answer'])
        for raw in ('-1','101','NaN','inf','unknown','unavailable','bad','5_4',True):
            with self.subTest(invalid=raw):
                state.state=raw;self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        state.state='54';base=dict(state.attributes)
        for key,value in (('restored',True),('assumed_state',True),('restored',0),('assumed_state',None),('device_class','humidity'),('unit_of_measurement','lx')):
            with self.subTest(attribute=key,value=value):
                state.attributes=base|{key:value};self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        state.attributes=base|{'restored':False,'assumed_state':False};self.assertEqual(self.answer(query)['code'],'measurement')
        state.attributes=base;state.entity_id='sensor.foreign';self.assertEqual(self.answer(query)['code'],'measurement_unavailable');state.entity_id=entity
        for key,value in (('disabled',True),('hidden_by','user'),('device_class','humidity'),('original_device_class','humidity'),('unit_of_measurement','lx')):
            with self.subTest(registry=key):
                previous=getattr(source,key,None);setattr(source,key,value);self.assertEqual(self.answer(query)['code'],'measurement_unavailable');setattr(source,key,previous)
        self.denied.add(entity);self.assertEqual(self.answer(query)['code'],'measurement_unavailable');self.denied.clear()
        source.labels.add('kitchen');self.assertEqual(self.answer(query)['code'],'measurement_unavailable');source.labels.remove('kitchen')
        self.label_ids.remove(tag);self.assertEqual(self.answer(query)['code'],'measurement_unavailable');self.label_ids.add(tag)
        source.labels.remove(tag);self.assertEqual(self.answer(query)['code'],'measurement_unavailable');source.labels.add(tag)
        self.add_sensor('sensor.legacy_raumausleuchtung',None,'%','80',{'office'})
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        self.rows.pop(entity);self.states.pop(entity)
        self.assertEqual(self.answer(query)['code'],'measurement_unavailable','suffix-only reading may never become Styx coverage')
        self.rows[entity]=source;self.states[entity]=state
        self.rows.pop('sensor.legacy_raumausleuchtung');self.states.pop('sensor.legacy_raumausleuchtung')
        self.add_sensor('sensor.coverage_duplicate',None,'%','80',{'office',tag});self.assertEqual(self.answer(query)['code'],'measurement_unavailable')
        self.rows.pop('sensor.coverage_duplicate');self.states.pop('sensor.coverage_duplicate')
        self.assertEqual(self.answer(query)['code'],'measurement')
        raw_rows=[r for r in native.workspace_sensors(self.hass,self.registry,self.user,self.anchor)['items'] if r['entity']==entity]
        self.assertEqual([(r['state'],r['unit']) for r in raw_rows],[('54','%')])
        for question in ('Stelle die Raumausleuchtung im Laborbüro ein','Raumausleuchtung und Lux im Laborbüro','Raumausleuchtung im Labor','Raumausleuchtung im Laborbüro und Küche'):
            self.assertNotEqual(self.answer(question)['code'],'measurement')
        self.assertEqual(self.answer('Helligkeit im Laborbüro')['code'],'type')
        self.assertEqual(self.answer('Lux im Laborbüro')['code'],'measurement')

    def test_measurement_only_is_a_narrow_native_dialog_branch(self):
        native=sys.modules['fixture_styx_measurements.native']
        self.areas['Laborbüro'].name='Lux Büro'
        self.states[self.anchor].state='unknown'
        self.states[self.anchor].name='Lux Büro'
        ask=lambda text,selection=None:self.dialog.answer(self.hass,self.user,text,selection,measurement_only=True)
        with patch.object(native,'current',wraps=native.current) as current, patch.object(native,'capable',wraps=native.capable) as capable:
            with patch.object(native,'workspace_readings',wraps=native.workspace_readings) as readings, patch.object(native,'workspace_sensors',wraps=native.workspace_sensors) as sensors:
                # The only measurement token is inside the exact room name.
                for text in ('Sind die Lampen im Lux Büro an?','Ist das Licht im Lux Büro an?','Ist jemand im Lux Büro?'):
                    self.assertEqual(ask(text)['code'],'type')
                readings.assert_not_called();sensors.assert_not_called()
                current.assert_not_called();capable.assert_not_called()
            for text in ('Wie hoch ist die Temperatur im Lux Büro?','Temperatur in Lux Büro','Lux Büro Temperatur'):
                result=ask(text)
                self.assertEqual(result['code'],'measurement')
                self.assertIn('21,5 °C',result['answer'])
            self.states['sensor.temperature'].state='unknown'
            self.assertEqual(ask('Temperatur im Lux Büro')['code'],'measurement_unavailable')
            self.states['sensor.temperature'].state='21.5'
            self.assertEqual(ask('Temperatur im unbekannten Raum')['code'],'unknown')
            self.areas['Laborbüro'].name='Arbeitsbereich'
            self.assertEqual(ask('Temperatur im Arbeitsbereich und Küche')['code'],'ambiguous')
            self.areas['Laborbüro'].name='Lux Büro'
            self.assertEqual(ask('Wie warm ist es im Lux Büro?')['code'],'type')
            clarification=ask('Wie ist die Helligkeit im Lux Büro?')
            self.assertEqual(clarification['code'],'type');self.assertIn('Lux oder Dimmen',clarification['answer'])
            self.assertEqual(ask('Wie hell ist es im Lux Büro?')['code'],'type')
            self.assertEqual(ask('Temperatur gestern im Lux Büro')['code'],'type')
            self.assertEqual(ask('Stelle die Temperatur im Lux Büro ein')['code'],'type')
            self.assertEqual(ask('Temperatur im Lux Büro','a'*64)['code'],'changed')
            current.assert_not_called();capable.assert_not_called()

    def test_existing_dialog_wire_measurement_only_is_closed(self):
        import asyncio
        register=next(node for node in ast.parse((ROOT/'native.py').read_text()).body
                      if isinstance(node,ast.AsyncFunctionDef) and node.name=='register')
        handler=next(node for node in register.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='dialog')
        handler.decorator_list=[]
        namespace={'__package__':self.dialog.__package__,'hass':self.hass}
        # Existing relative import stays within the exact loaded synthetic
        # Core-shaped dialog module, not an installed or household instance.
        async def principal(_):
            return self.user if active[0] else None
        active=[True];namespace['source']=N(_principal=principal,_active=lambda:active[0])
        sys.modules[self.dialog.__name__]=self.dialog
        self.addCleanup(sys.modules.pop,self.dialog.__name__,None)
        exec(compile(ast.Module(body=[handler],type_ignores=[]),str(ROOT/'native.py'),'exec'),namespace)
        records=[];conn=N(send_result=lambda ident,value:records.append(('result',ident,value)),send_error=lambda ident,code,text:records.append(('error',ident,code)))
        invoke=lambda msg:asyncio.run(namespace['dialog'](self.hass,conn,{'id':7,'question':'Temperatur im Laborbüro'}|msg))
        invoke({'measurement_only':True});self.assertEqual(records.pop()[2]['code'],'measurement')
        for change in ({'measurement_only':False},{'measurement_only':None},{'measurement_only':True,'selection':'a'*64}):
            invoke(change);self.assertEqual(records.pop(),('error',7,'unavailable'))
        active[0]=False;invoke({'measurement_only':True});self.assertEqual(records.pop(),('error',7,'unavailable'))
        active[0]=True;invoke({});self.assertEqual(records.pop()[2]['code'],'measurement')
        self.assertEqual(records,[])

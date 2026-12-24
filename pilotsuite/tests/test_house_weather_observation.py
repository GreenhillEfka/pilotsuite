"""Explicit native label, scope and one closed condition; never auto-selected."""
from pathlib import Path
import runpy
from types import SimpleNamespace
import unittest

ROOT=Path(__file__).resolve().parents[2]
module=runpy.run_path(str(ROOT/'custom_components/pilotsuite_single_action/house_weather_observation.py'))
project=module['project_house_weather']
catalog=module['project_weather_choices']
bind=module['bind_weather_reference']
rain_preview=module['project_rain_scene_preview']
selected_intent=module['project_selected_rain_intent']
LABEL=module['WEATHER_LABEL']
NAME=module['WEATHER_LABEL_NAME']
UNKNOWN={'basis':'explicit_native_house_weather_reference','status':'unknown'}
ENTITY='weather.fixture'


def row(entity=ENTITY, domain='weather',labels=None,**extra):
    return SimpleNamespace(**{'entity_id':entity,'domain':domain,'id':'a'*32,'disabled':False,
        'hidden_by':None,'labels':{LABEL} if labels is None else labels,**extra})


class WeatherTests(unittest.TestCase):
    def setUp(self):
        self.row=row();self.label=SimpleNamespace(label_id=LABEL,name=NAME);self.reads=[];self.allowed=True
        self.state=SimpleNamespace(entity_id=ENTITY,state='sunny',attributes={})

    def call(self,claims):
        def read(entity):
            self.reads.append(entity)
            return self.state
        return project(claims,label=self.label,lookup=lambda key:self.row,
            can_read=lambda key:self.allowed,state_lookup=read)

    def test_exact_observation_one_read(self):
        self.assertEqual(self.call([self.row]),{**UNKNOWN,'status':'observed','entity':ENTITY,'condition':'sunny'})
        self.assertEqual(self.reads,[ENTITY])

    def test_absence_ambiguity_denial_never_read(self):
        for claims in (None,[],[self.row,self.row],[self.row,row('weather.other')],[self.row,row('sensor.other','sensor')]):
            self.assertEqual(self.call(claims),UNKNOWN)
        self.allowed=False
        self.assertEqual(self.call([self.row]),UNKNOWN)
        self.assertEqual(self.reads,[])

    def test_exact_label_registry_and_direct_identity(self):
        for label in (None,SimpleNamespace(label_id=LABEL,name='Renamed'),SimpleNamespace(label_id='other',name=NAME)):
            self.label=label
            self.assertEqual(self.call([self.row]),UNKNOWN)
        self.label=SimpleNamespace(label_id=LABEL,name=NAME)
        for invalid in (row(labels=set()),row(disabled=True),row(hidden_by='user'),row(id='invalid'),
                        row('sensor.fixture','sensor'),row()):
            self.assertEqual(self.call([invalid]),UNKNOWN)
        self.assertEqual(self.reads,[])

    def test_current_closed_condition_only_and_no_state_identity_guess(self):
        for state in ('unknown','unavailable','sad','cloudy<script>',None):
            self.state.state=state
            self.assertEqual(self.call([self.row]),UNKNOWN)
        self.state.state='rainy';self.state.attributes={'restored':True}
        self.assertEqual(self.call([self.row]),UNKNOWN)
        self.state.attributes={'assumed_state':True}
        self.assertEqual(self.call([self.row]),UNKNOWN)
        self.state.attributes={};self.state.entity_id='weather.other'
        self.assertEqual(self.call([self.row]),UNKNOWN)
        self.assertEqual(len(self.reads),8)

    def test_regional_report_is_not_local_rain_or_corroboration(self):
        regional=row('weather.regional')
        mirror=row('weather.mirror',labels=set(),id='b'*32)
        gauge=row('sensor.local_rain_gauge','sensor',labels=set(),id='c'*32)
        registry={item.entity_id:item for item in (regional,mirror,gauge)}
        states={
            regional.entity_id:SimpleNamespace(entity_id=regional.entity_id,state='rainy',
                attributes={'forecast':[{'condition':'sunny'}]}),
            mirror.entity_id:SimpleNamespace(entity_id=mirror.entity_id,state='rainy',attributes={}),
            gauge.entity_id:SimpleNamespace(entity_id=gauge.entity_id,state='unavailable',attributes={})}
        def read(entity):
            self.reads.append(entity)
            return states[entity]
        observed=project([regional],label=self.label,lookup=registry.get,
                         can_read=lambda _:True,state_lookup=read)
        self.assertEqual(observed,{**UNKNOWN,'status':'observed','entity':regional.entity_id,'condition':'rainy'})
        self.assertEqual(self.reads,[regional.entity_id])
        marker=module['RAIN_SCENE_LABEL']
        scene=row('scene.cozy','scene',labels={marker},platform='homeassistant')
        desired={'entity':scene.entity_id,'name':'Explicit labeled scene','revision':'b'*64,'targets':1}
        def preview(weather):
            return rain_preview('binary_sensor.zone',weather,[scene],[desired],
                label=SimpleNamespace(label_id=marker,name=module['RAIN_SCENE_LABEL_NAME']),
                lookup=lambda _key:scene,can_read=lambda _key:True)
        suggestion=preview(observed)
        self.assertEqual(suggestion['preview']['type'],'pilotsuite_single_action/scene_difference')
        self.assertEqual(set(suggestion['preview']),{'type','anchor','entity','revision'})
        self.assertEqual(self.reads,[regional.entity_id])
        # A mirror reporting rain or a forecast predicting rain cannot supply
        # the configured current singleton's unavailable observation.
        states[regional.entity_id].state='unavailable'
        states[regional.entity_id].attributes={'forecast':[{'condition':'rainy'}]}
        unknown=project([regional],label=self.label,lookup=registry.get,
                        can_read=lambda _:True,state_lookup=read)
        self.assertEqual(unknown,UNKNOWN)
        self.assertEqual(preview(unknown)['status'],'no_suggestion')
        self.assertEqual(self.reads,[regional.entity_id,regional.entity_id])

    def test_explicit_choices_only_authorized_exact_identity(self):
        other=row('weather.other',labels=set(),id='b'*32,name='Second')
        denied=row('weather.denied',labels=set(),id='c'*32,name='Hidden privilege')
        lookup={item.entity_id:item for item in (self.row,other,denied)}.get
        allowed=lambda key:key!=denied.entity_id
        for label,claims,status in ((None,[],'missing'),(self.label,[],'unassigned'),
            (self.label,[self.row],'selected'),(self.label,[denied],'conflict'),
            (self.label,[self.row,denied],'conflict'),(None,[self.row],'conflict')):
            answer=catalog([other,self.row,denied],claims,label=label,lookup=lookup,can_read=allowed)
            self.assertEqual(answer['status'],'observed')
            self.assertEqual(answer['label_status'],status)
            self.assertEqual({item['entity'] for item in answer['items']},{ENTITY,other.entity_id})
            self.assertEqual([item['entity'] for item in answer['items'] if item['selected']],
                             [ENTITY] if status=='selected' else [])
            self.assertNotIn(denied.entity_id,str(answer))
        self.assertEqual(catalog([self.row]*129,[],label=self.label,lookup=lookup,can_read=allowed)['status'],'unavailable')
        self.assertEqual(catalog([self.row,self.row],[],label=self.label,lookup=lookup,can_read=allowed)['status'],'unavailable')

    def test_reserved_label_binding_only_assignment_or_removal(self):
        one=row(labels={'unrelated','another'})
        other=row('weather.other',labels={LABEL},id='b'*32)
        lookup={one.entity_id:one,other.entity_id:other}.get
        def scope(claims,entity=one.entity_id,ident=one.id):
            return bind(entity,ident,claims,label=self.label,lookup=lookup,can_read=lambda _key:True)
        empty=scope([])
        self.assertTrue(empty.permits(True));self.assertFalse(empty.permits(False))
        self.assertEqual(empty.changed_labels(True),{'unrelated','another',LABEL})
        occupied=scope([other])
        self.assertFalse(occupied.permits(True));self.assertFalse(occupied.permits(False))
        self.assertNotEqual(empty.revision,occupied.revision)
        self.assertIsNone(scope([other,one]))
        self.assertIsNone(scope([],ident='b'*32))
        self.assertIsNone(scope([one])) # selected claim not actually marked
        selected=scope([other],entity=other.entity_id,ident=other.id)
        self.assertTrue(selected.permits(False));self.assertFalse(selected.permits(True))
        self.assertEqual(selected.changed_labels(False),set())

    def test_explicit_rain_scene_dry_preview_only(self):
        marker=module['RAIN_SCENE_LABEL']
        name=module['RAIN_SCENE_LABEL_NAME']
        scene=row('scene.cozy','scene',labels={marker},platform='homeassistant')
        label=SimpleNamespace(label_id=marker,name=name)
        weather={'status':'observed','condition':'rainy'}
        item={'entity':scene.entity_id,'name':'Explicit labeled scene','revision':'b'*64,'targets':1}
        def suggest(weather=weather,claims=None,admitted=None,allowed=True,label=label):
            return rain_preview('binary_sensor.zone',weather,[scene] if claims is None else claims,
                [item] if admitted is None else admitted,label=label,lookup=lambda _key:scene,can_read=lambda _key:allowed)
        for condition in ('rainy','pouring'):
            result=suggest({'status':'observed','condition':condition})
            self.assertEqual(result,{'basis':'explicit_zone_rain_scene_reference','status':'suggestion',
                'condition':condition,'name':item['name'],'preview':{'type':'pilotsuite_single_action/scene_difference',
                'anchor':'binary_sensor.zone','entity':scene.entity_id,'revision':'b'*64}})
        for condition in ('sunny','cloudy','lightning-rainy','unknown'):
            self.assertEqual(suggest({'status':'observed','condition':condition})['status'],'no_suggestion')
        for result in (suggest({'status':'unknown'}),suggest(claims=[]),suggest(claims=[scene,scene]),
                       suggest(admitted=[]),suggest(admitted=[item,item]),suggest(allowed=False),suggest(label=None),
                       suggest(admitted=[dict(item,from_dashboard=True)]),suggest(admitted=[dict(item,targets=0)])):
            self.assertEqual(result,{'basis':'explicit_zone_rain_scene_reference','status':'no_suggestion'})

    def test_explicit_intent_reuses_exact_scene_reference_without_weather(self):
        marker=module['RAIN_SCENE_LABEL']
        scene=row('scene.cozy','scene',labels={marker},platform='homeassistant')
        label=SimpleNamespace(label_id=marker,name=module['RAIN_SCENE_LABEL_NAME'])
        item={'entity':scene.entity_id,'name':'Explicit labeled scene','revision':'b'*64,'targets':1}
        def choose(claims=None,admitted=None,allowed=True,label=label):
            return selected_intent('binary_sensor.zone',[scene] if claims is None else claims,
                [item] if admitted is None else admitted,label=label,lookup=lambda _key:scene,can_read=lambda _key:allowed)
        none={'basis':'explicit_selected_zone_intent','intent':'rain_atmosphere','status':'no_suggestion'}
        self.assertEqual(choose(),{**none,'status':'matched','name':item['name'],
            'preview':{'type':'pilotsuite_single_action/scene_difference','anchor':'binary_sensor.zone','entity':scene.entity_id,'revision':'b'*64}})
        for value in (choose(claims=[]),choose(claims=[scene,scene]),choose(admitted=[]),choose(admitted=[item,item]),
                      choose(allowed=False),choose(label=None),choose(admitted=[dict(item,from_dashboard=True)])):
            self.assertEqual(value,none)

    def test_explicit_work_intent_never_guesses_or_substitutes_rain(self):
        marker=module['WORK_SCENE_LABEL']
        label=SimpleNamespace(label_id=marker,name=module['WORK_SCENE_LABEL_NAME'])
        scene=row('scene.work','scene',labels={marker},platform='homeassistant')
        item={'entity':scene.entity_id,'name':'Original scene','revision':'b'*64,'targets':1}
        def choose(intent='work',claims=None,admitted=None,allowed=True,label=label):
            return module['project_selected_intent']('binary_sensor.zone',intent,
                [scene] if claims is None else claims,[item] if admitted is None else admitted,
                label=label,lookup=lambda _key:scene,can_read=lambda _key:allowed)
        none={'basis':'explicit_selected_zone_intent','intent':'work','status':'no_suggestion'}
        self.assertEqual(choose(),{**none,'status':'matched','name':item['name'],
            'preview':{'type':'pilotsuite_single_action/scene_difference','anchor':'binary_sensor.zone','entity':scene.entity_id,'revision':'b'*64}})
        for value in (choose(claims=[]),choose(claims=[scene,scene]),choose(admitted=[]),
                      choose(admitted=[item,item]),choose(allowed=False),choose(label=None),
                      choose(label=SimpleNamespace(label_id=marker,name='Work')),
                      choose(admitted=[dict(item,from_dashboard=True)])):
            self.assertEqual(value,none)
        self.assertEqual(choose(intent='rain_atmosphere')['status'],'no_suggestion')
        self.assertIsNone(choose(intent='film'))

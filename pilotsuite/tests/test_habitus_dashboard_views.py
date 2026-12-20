import importlib.util
from pathlib import Path
import unittest

path=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/habitus_views.py'
spec=importlib.util.spec_from_file_location('test_habitus_views_module',path)
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class SubroomTest(unittest.TestCase):
    def test_numeric_settings_require_visible_owned_views_and_literal_cards(self):
        def tile(name):return {'type':'tile','entity':f'input_number.{name}'}
        views=[{'path':'zone','sections':[{'cards':[tile('main'),{
                    'type':'custom:auto-entities','filter':{'entity':'input_number.dynamic'}},
                    {'type':'markdown','content':'input_number.text'}]}]},
               {'path':'settings','subview':True,'back_path':'/habitus-zonen/zone',
                'visible':[{'user':'allowed'}],'cards':[{'type':'entities','entities':[
                    'input_number.reference',{'entity':'input_number.limit'},
                    {'entity':'input_number.external','type':'custom:some-row'}]}]},
               {'path':'zone-config','cards':[tile('guessed_path')]},
               {'path':'neighbor','subview':True,'back_path':'/habitus-zonen/another','cards':[tile('foreign')]}]
        doc={'views':views}
        self.assertEqual(module.existing_numeric_settings(doc,'zone','allowed'),
                         ('input_number.limit','input_number.main','input_number.reference'))
        self.assertEqual(module.existing_numeric_settings(doc,'zone','stranger'),('input_number.main',))
        views.append({'path':'settings','subview':True,'back_path':'/habitus-zonen/zone'})
        self.assertEqual(module.existing_numeric_settings(doc,'zone','allowed'),())

    def test_zone_button_adoption_binds_exact_selector_and_owned_view(self):
        def card(label,service,data=None):
            return {'type':'shortcut','label':label,'tap_action':
                    {'action':'perform-action','perform_action':service,**({'data':data} if data is not None else {})}}
        start=card('Zone ein','script.habitus_zone_einschalten',{'zone':'terrassenbereich'})
        off=card('Alle Lichter aus','script.habitus_alle_lichter_aus',{'scope':'terrassenbereich'})
        restore=card('Vorheriges Licht wiederherstellen','script.terrasse_lichtstimmung_beenden')
        views=[{'path':'terrassenbereich','cards':[start]},
               {'path':'terrasse-config','subview':True,'back_path':'/habitus-zonen/terrassenbereich','cards':[off,restore]},
               {'path':'unowned','cards':[card('Alle Lichter aus','script.fremd',{'scope':'terrassenbereich'})]}]
        doc={'views':views}
        self.assertEqual(set(module.dashboard_zone_actions(doc,'terrassenbereich','user')),{'start','lights_off','restore_light'})
        off['tap_action']['data']={'scope':'badbereich'}
        self.assertEqual(set(module.dashboard_zone_actions(doc,'terrassenbereich','user')),{'start','restore_light'})
        start['tap_action']['data']['unexpected']='other'
        self.assertEqual(set(module.dashboard_zone_actions(doc,'terrassenbereich','user')),{'restore_light'})
        self.assertEqual(module.dashboard_zone_actions(doc,'badbereich','user'),{})

    def test_local_media_and_accent_are_exact_literal_declarations(self):
        def tile(entity):return {'type':'tile','entity':entity}
        def button(service,**extra):return {'type':'button','name':'Akzentlicht ein','tap_action':
            {'action':'perform-action','perform_action':service,**extra}}
        shared='switch.sound_cloud_fixture'
        views=[{'path':'zone','cards':[tile(shared),button('scene.turn_on',target={'entity_id':'scene.zone_akzentlicht'})]},
               {'path':'neighbor','cards':[{'type':'custom:mushroom-template-card','entity':shared,
                                           'tap_action':{'action':'toggle'}}]},
               {'path':'absent','cards':[{'type':'markdown','content':shared},tile('switch.random')]}]
        doc={'views':views}
        self.assertEqual(module.dashboard_zone_actions(doc,'zone','user'),
                         {'soundcloud':(shared,{}),'accent':('scene.zone_akzentlicht',{})})
        self.assertEqual(module.dashboard_zone_actions(doc,'neighbor','user'),{'soundcloud':(shared,{})})
        self.assertEqual(module.dashboard_zone_actions(doc,'absent','user'),{})
        views[0]['cards'] += [tile('switch.sound_cloud_other'),button('script.habitus_zone_akzentlicht_start')]
        self.assertEqual(module.dashboard_zone_actions(doc,'zone','user'),{})

    def test_accent_separates_parent_and_direct_visible_owned_subrooms(self):
        def link(path):return {'type':'button','tap_action':{'action':'navigate','navigation_path':'/habitus-zonen/'+path}}
        def accent(path):return {'type':'button','name':'Akzentlicht ein','tap_action':{'action':'perform-action',
            'perform_action':'scene.turn_on','target':{'entity_id':f"scene.{path.replace('-','_')}_akzentlicht"}}}
        def child(path,**overrides):return {'path':path,'subview':True,'back_path':'/habitus-zonen/zone',
            'cards':[accent(path)],**overrides}
        parent={'path':'zone','cards':[accent('zone'),link('zone-a'),link('zone-b'), link('zone-hidden'),
            link('zone-wrong'), {'type':'conditional','card':link('zone-conditional')}]}
        config={'views':[parent,child('zone-a'),child('zone-b'),child('zone-unlinked'),
                         child('zone-hidden',visible=[{'user':'other'}]), child('zone-wrong',back_path='/habitus-zonen/else'),
                         child('zone-conditional')]}
        self.assertEqual(module.dashboard_zone_actions(config,'zone','user'),{'accent':('scene.zone_akzentlicht',{})})
        for room in ('zone-a','zone-b'):
            self.assertEqual(module.dashboard_zone_actions(config,'zone','user',room=room),
                {'accent':(f"scene.{room.replace('-','_')}_akzentlicht",{})})
        for room in ('zone-unlinked','zone-hidden','zone-wrong','zone-conditional','else-a'):
            self.assertEqual(module.dashboard_zone_actions(config,'zone','user',room=room),{})
        config['views'][1]['cards'].append(accent('zone'))
        self.assertEqual(module.dashboard_zone_actions(config,'zone','user',room='zone-a'),{})
        self.assertEqual(module.dashboard_zone_actions(config,'zone','user'),{'accent':('scene.zone_akzentlicht',{})})

    def test_only_exact_existing_scene_buttons(self):
        def tap(action='scene.turn_on',**target):
            return {'tap_action':{'action':'perform-action','perform_action':action,'target':target}}
        views=[{'path':'zone','cards':[tap(entity_id='scene.mine'),tap(entity_id=['scene.all']),
                                  tap('script.turn_on',entity_id='scene.untrusted'),tap(entity_id='scene.wide',area_id='zone')]},
               {'path':'zone-config','cards':[tap(entity_id='scene.settings')]},
               {'path':'zone-stranger','cards':[tap(entity_id='scene.somewhere')]}]
        self.assertEqual(module.existing_scene_calls({'views':views},'habitus-zonen','zone'),
                         [('zone','scene.mine'),('zone-config','scene.settings')])

    def test_scene_projection_keeps_only_visible_unconditional_cards(self):
        def card(entity,**options):
            return {'type':'button','tap_action':{'action':'perform-action','perform_action':'scene.turn_on',
                                                    'target':{'entity_id':entity}},**options}
        main={'path':'zone','visible':[{'user':'intended'}],'sections':[{'type':'grid','cards':[
            {'type':'button','tap_action':{'action':'navigate','navigation_path':'/habitus-zonen/zone-side'}},
            card('scene.ordinary',visibility=[]),
            card('scene.only_other',visible=[{'user':'other'}]),
            {'type':'conditional','card':card('scene.conditional')},
            {'type':'grid','visibility':[{'condition':'screen','media_query':'(min-width: 700px)'}],
             'cards':[card('scene.wide_screen')]},
            {'type':'markdown','metadata':card('scene.metadata')},
        ]}]}
        side={'path':'zone-side','visible':[{'user':'other'}],'cards':[card('scene.side')]}
        config={'views':[main,side]}
        self.assertEqual(module.existing_scene_calls(config,'habitus-zonen','zone',actor='intended'),
                         [('zone','scene.ordinary')])
        self.assertEqual(module.existing_scene_calls(config,'habitus-zonen','zone',actor='other'),[])
        main.pop('visible')
        self.assertEqual(module.existing_scene_calls(config,'habitus-zonen','zone',actor='other'),
                         [('zone','scene.only_other'),('zone','scene.ordinary'),('zone-side','scene.side')])

    def test_summary_reads_existing_parent_values_only(self):
        doc={'views':[{'path':'zone','cards':[{'entity':'sensor.zone_temperatur'},
            {'entity':'sensor.remote_luftfeuchtigkeit'},{'entity':'sensor.zone_raumausleuchtung'}]},
            {'path':'zone-child','cards':[{'entity':'sensor.zone_luftfeuchtigkeit'}]}]}
        self.assertEqual(module.zone_summary_refs(doc,'zone'),
                         {'sensor.zone_temperatur','sensor.zone_raumausleuchtung'})

    def test_explicit_child_only_no_commands_or_guessing(self):
        main={'path':'zone','cards':[
            {'tap_action':{'navigation_path':'/habitus-zonen/zone-side'}},
            {'tap_action':{'navigation_path':'/habitus-zonen/zone-config'}},
            {'tap_action':{'navigation_path':'https://example.com/habitus-zonen/zone-away'}}]}
        child={'path':'zone-side','title':'Teilraum','cards':[
            {'entity':'sensor.temperature'},{'entities':['light.local',{'entity':'vacuum.local'}]},
            {'entity':'climate.local'},{'tap_action':{'action':'perform-action','perform_action':'scene.turn_on',
                                                    'target':{'entity_id':'scene.local'}}},
            {'content':'input_text.secret'}]}
        config={'views':[main,child,{'path':'zone-config'},{'path':'zone-unlinked'}]}
        self.assertEqual(module.subrooms(config,'habitus-zonen','zone'),[
            {'path':'zone-side','name':'Teilraum','references':['climate.local','light.local','scene.local','sensor.temperature','vacuum.local']}])
        self.assertEqual(module.subrooms(config,'wrong','zone'),[])
        config['views'].append(child)
        self.assertEqual(module.subrooms(config,'habitus-zonen','zone'),[])

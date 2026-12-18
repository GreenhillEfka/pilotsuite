"""Existing HA dashboard shutdown binding: fixture only; no service dispatch."""
from pathlib import Path
import runpy
import unittest

source=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/habitus_views.py'
resolve=runpy.run_path(str(source))['existing_zone_end']


def card(entity,mode='perform-action',**fields):
    key='perform_action' if mode=='perform-action' else 'service'
    return {'name':'Zone beenden','tap_action':{'action':mode,key:entity,**fields}}


class ExistingEnd(unittest.TestCase):
    def test_exact_actions_in_thirteen_zones(self):
        zones=[{'path':f'zone{i}','sections':[{'cards':[
            card(f'script.fake{i}') if i%2 else card('script.turn_on',mode='call-service',
                  service_data={'entity_id':f'script.fake{i}'})]}]} for i in range(13)]
        cfg={'views':zones}
        for i in range(13):
            self.assertEqual(resolve(cfg,f'zone{i}','normal-user'),f'script.fake{i}')
        self.assertIsNone(resolve(cfg,'wrong-zone','normal-user'))

    def test_ambiguity_parameters_multi_targets_and_wrong_label_rejected(self):
        candidates=[
            [card('script.a'),card('script.b')],
            [card('script.a',data={'variables':{'test':1}})],
            [card('script.turn_on',target={'entity_id':['script.a','script.b']})],
            [card('script.turn_on',target={'entity_id':'script.a','area_id':'whole'})],
            [card('script.turn_off')],
            [{'name':'Anderer Vorgang','tap_action':card('script.a')['tap_action']}],
            [{'type':'conditional','card':card('script.a')}],
        ]
        for cards in candidates:
            self.assertIsNone(resolve({'views':[{'path':'zone','cards':cards}]},'zone','actor'))

    def test_existing_config_back_link_no_suffix_guessing(self):
        for i in range(13):
            zone=f'root_zone{i}'
            old=f'historic-settings-{i}'
            root={'path':zone,'cards':[]}
            sub={'path':old,'subview':True,'back_path':'/habitus-zonen/'+zone,
                 'sections':[{'cards':[dict(card(f'script.existing{i}'),type='shortcut')]}]}
            self.assertEqual(resolve({'views':[root,sub]},zone,'actor'),f'script.existing{i}')
            for bad in ('/habitus-zonen/other','/habitus-zonen/'+zone+'#fragment',
                        '/habitus-zonen/'+zone+'?x=1','/else/'+zone,
                        '/habitus-zonen/earlier/../'+zone):
                self.assertIsNone(resolve({'views':[root,dict(sub,back_path=bad)]},zone,'actor'))
            self.assertIsNone(resolve({'views':[root,dict(sub,subview=False)]},zone,'actor'))

    def test_sibling_and_ambiguous_subviews_fail_closed(self):
        root={'path':'zone','cards':[]}
        accepted={'path':'historical-config','subview':True,'back_path':'/habitus-zonen/zone',
                  'cards':[dict(card('script.own'),type='shortcut')]}
        other=dict(accepted,path='other-config',back_path='/habitus-zonen/other',cards=[card('script.other')])
        self.assertEqual(resolve({'views':[root,accepted,other]},'zone','actor'),'script.own')
        self.assertIsNone(resolve({'views':[root,accepted,dict(other,back_path='/habitus-zonen/zone')]},'zone','actor'))
        self.assertIsNone(resolve({'views':[root,accepted,dict(accepted)]},'zone','actor'))
        self.assertIsNone(resolve({'views':[root,dict(accepted,visible=[{'user':'other'}])]},'zone','actor'))

    def test_hidden_view_and_duplicate_paths_rejected(self):
        view={'path':'zone','visible':[{'user':'other'}],'cards':[card('script.a')]}
        self.assertIsNone(resolve({'views':[view]},'zone','user'))
        self.assertEqual(resolve({'views':[view]},'zone','other'),'script.a')
        self.assertIsNone(resolve({'views':[view,view]},'zone','other'))


if __name__=='__main__':unittest.main()

"""One Habitus label can span several physical HA areas. Only synthetic rows."""
import unittest
try:
    from . import test_ha_user_data as f
except ImportError:
    import test_ha_user_data as f
import ha_user_data as ha
import member_view
from brain_layout import valid_anchors

MARKER='habitus_zone'

class MultipleAreas(unittest.TestCase):
    def setUp(self):
        self.home=f.sample()
        self.home["areas"][0]["labels"]=["Flur"]
        self.home["areas"].append(dict(area_id="landing",labels=["Flur"],
                                     temperature_entity_id="sensor.only_elsewhere"))
        self.home['entities'][0]['labels']+=['unrelated','common','shared']
        self.home['entities'][2]['area_id']='landing'

    def test_matched_local_tag_survives_other_areas_without_admitting_all_their_entities(self):
        for i in range(8):
            rows=ha.narrow(self.home,MARKER)
            self.assertEqual(len(valid_anchors(rows,MARKER)),1)
            self.assertEqual([x['entity_id'] for x in rows['entities']],['binary_sensor.anchor','sensor.temp'])
            self.assertEqual(len(member_view.candidates(rows,MARKER)),1)
            self.assertEqual(rows['areas'],[dict(area_id='test',temperature_entity_id='sensor.temp',humidity_entity_id=None)])
            self.home['areas'].append(dict(area_id='extra'+str(i),labels=['Flur']))

    def test_exact_member_in_each_explicitly_tagged_zone_only_once(self):
        self.home['labels'].append(dict(label_id='Office',name='Office'))
        self.home['areas'].append(dict(area_id='office',labels=['Office']))
        self.home['entities'].append(dict(self.home['entities'][0],entity_id='binary_sensor.office',
            labels=[MARKER,'Office','common'],area_id='office',id='4'*32))
        self.home['states'].append(dict(self.home['states'][0],entity_id='binary_sensor.office'))
        self.home['devices']=[dict(id='d',labels=['Office','Flur'],area_id='test')]
        item=dict(entity_id='media_player.portable',id='5'*32,labels=['Flur'],device_id='d',
                  area_id=None,disabled_by=None,hidden_by=None)
        self.home['entities'].append(item)
        self.home['states'].append(dict(entity_id=item['entity_id'],state='idle',attributes={}))
        for tags in (['Flur'],[],['Flur','Office']):
            item['labels']=tags
            rows=ha.narrow(self.home,MARKER)
            got=[z for z in rows['entities'] if z['id']==item['id']]
            self.assertEqual(len(got),1)
            self.assertCountEqual(got[0]['labels'],['Flur','Office'])
            bound=[k[1] for k in member_view.candidates(rows,MARKER) if k[-1]==item['entity_id']]
            self.assertCountEqual(bound,['Flur','Office'])
        self.home['devices'][0]['labels']=[]
        item['labels']=[]
        self.assertNotIn(item['entity_id'],[r['entity_id'] for r in ha.narrow(self.home,MARKER)['entities']])

    def test_shared_tag_never_replaces_anchor_and_never_uses_area_alone(self):
        self.home["areas"][0]["labels"]=["Flur","unrelated"]
        self.assertFalse(ha.narrow(self.home,MARKER)["entities"])
        self.home["areas"][0]["labels"]=[]
        self.assertFalse(ha.narrow(self.home,MARKER)["entities"])
        self.home["areas"][0]["labels"]=["Flur"]
        self.home["entities"][0]["area_id"]="unknown_area"
        self.assertFalse(ha.narrow(self.home,MARKER)["entities"])

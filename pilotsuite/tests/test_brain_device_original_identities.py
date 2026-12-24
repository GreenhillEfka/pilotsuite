from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
from collections import Counter
import unittest

module=run_path(str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/brain_device_scope.py'))
project=module['project_device_original_identities']
restrict=module['restrict_device_original_identities']


class DeviceOriginalIdentities(unittest.TestCase):
    def setUp(self):
        self.anchor='binary_sensor.office';self.oid='a'*32;self.did='b'*32
        def row(entity,identity,labels,device_id=None,area_id=None,platform='ordinary'):
            return SimpleNamespace(entity_id=entity,id=identity,domain=entity.partition('.')[0],labels=set(labels),
              disabled=False,hidden_by=None,device_id=device_id,area_id=area_id,entity_category=None,platform=platform)
        self.rows={self.anchor:row(self.anchor,self.oid,{'habitus_zone','office'},area_id='office_area'),
                   'light.desk':row('light.desk','c'*32,{'office'},self.did),
                   'sensor.lux':row('sensor.lux','d'*32,{'office'},self.did),
                   'binary_sensor.contact':row('binary_sensor.contact','e'*32,{'office'},self.did),
                   'fan.desk':row('fan.desk','f'*32,{'office'},self.did)}
        self.devices={self.did:SimpleNamespace(id=self.did,area_id='office_area',labels=set(),disabled_by=None)}
        self.areas=[SimpleNamespace(id='office_area',labels={'office'}),SimpleNamespace(id='other_area',labels={'other'})]
        self.owners={'office':{self.oid},'other':{'1'*32}}
        self.members=[{'entity':'light.desk'},{'entity':'fan.desk'}]
        self.sensors={'items':[{'entity':'sensor.lux'},{'entity':'binary_sensor.contact'}],'truncated':False}
        self.claims=[(entity,row.id,row.device_id) for entity,row in self.rows.items() if entity!=self.anchor]
        self.denied=set();self.entity_counts=Counter(self.rows.keys());self.registry_counts=Counter(row.id for row in self.rows.values())
    def evaluate(self,**kwargs):
        options=dict(registry_lookup=self.rows.get,device_lookup=self.devices.get,area_rows=self.areas,
                     valid_label=lambda tag: tag in {'office','other','habitus_zone'},can_read=lambda entity:entity not in self.denied,
                     anchor_owners=self.owners,entity_counts=self.entity_counts,registry_counts=self.registry_counts)
        options.update(kwargs)
        return project(self.anchor,'registry:'+self.oid,self.members,self.sensors,self.claims,**options)
    def ids(self):return {row['entity'] for row in self.evaluate()['items']}
    def test_exact_identity_only(self):
        result=self.evaluate();self.assertEqual(result['schema'],'pilotsuite/device-original-identities/1')
        self.assertEqual(result['owner_registry_id'],self.oid)
        self.assertEqual(self.ids(),set(self.rows)-{self.anchor})
        self.assertEqual(next(row for row in result['items'] if row['entity']=='light.desk'),
            {'entity':'light.desk','registry_id':'c'*32,'device_id':self.did,'label_id':'office'})
        self.assertEqual(set(result),{'schema','anchor','owner_registry_id','items'})
    def test_same_name_replaced_entity_and_device_requires_fresh_tuple(self):
        old=self.evaluate();row=self.rows['sensor.lux'];row.id='9'*32
        self.registry_counts[row.id]=1
        self.assertNotIn('sensor.lux',self.ids()) # stale captured claim cannot use replacement
        self.claims=[(entity,r.id,r.device_id) for entity,r in self.rows.items() if entity!=self.anchor]
        new=self.evaluate();self.assertNotEqual(old,new);self.assertIn('sensor.lux',self.ids())
        row.device_id='8'*32;self.devices[row.device_id]=SimpleNamespace(id=row.device_id,area_id='office_area',labels=set(),disabled_by=None)
        self.assertNotIn('sensor.lux',self.ids())
        self.claims=[(entity,r.id,r.device_id) for entity,r in self.rows.items() if entity!=self.anchor]
        self.assertIn('sensor.lux',self.ids());self.assertNotEqual(new,self.evaluate())
    def test_duplicate_registry_entity_and_claims(self):
        self.registry_counts['d'*32]=2;self.assertNotIn('sensor.lux',self.ids());self.registry_counts['d'*32]=1
        self.entity_counts['sensor.lux']=2;self.assertNotIn('sensor.lux',self.ids());self.entity_counts['sensor.lux']=1
        self.claims.append(('sensor.lux','d'*32,self.did));self.assertNotIn('sensor.lux',self.ids())
    def test_owner_replacement_duplicate_foreign_area_and_acl(self):
        self.owners['office'].add('0'*32);self.assertEqual(self.ids(),set());self.owners['office'].remove('0'*32)
        self.areas[1].labels.add('office');self.assertEqual(self.ids(),set());self.areas[1].labels.remove('office')
        self.rows[self.anchor].labels.add('other');self.assertEqual(self.ids(),set());self.rows[self.anchor].labels.remove('other')
        self.denied.add(self.anchor);self.assertEqual(self.ids(),set());self.denied.clear()
        self.rows[self.anchor].id='7'*32;self.registry_counts['7'*32]=1;self.assertEqual(self.ids(),set())
    def test_shared_foreign_and_device_label_no_widen(self):
        row=self.rows['sensor.lux'];row.labels.add('other');self.assertNotIn('sensor.lux',self.ids());row.labels.remove('other')
        # Unreadable/ambiguous marked owner remains foreign even without an eligible area.
        self.owners['unreadable_zone']={'0'*32};row.labels.add('unreadable_zone');self.assertNotIn('sensor.lux',self.ids())
        row.labels.remove('unreadable_zone');self.devices[self.did].labels.add('other');self.assertEqual(self.ids(),set())
    def test_hidden_disabled_foreign_device_area_and_denied(self):
        row=self.rows['sensor.lux'];row.hidden_by='user';self.assertNotIn('sensor.lux',self.ids());row.hidden_by=None
        row.disabled=True;self.assertNotIn('sensor.lux',self.ids());row.disabled=False
        self.denied.add('sensor.lux');self.assertNotIn('sensor.lux',self.ids());self.denied.clear()
        row.area_id='other_area';self.assertNotIn('sensor.lux',self.ids());row.area_id=None
        self.devices[self.did].area_id='other_area';self.assertEqual(self.ids(),set());self.devices[self.did].area_id='office_area'
        self.devices[self.did].disabled_by='user';self.assertEqual(self.ids(),set())
    def test_no_alias_group_helper_camera_or_entity_category(self):
        row=self.rows['light.desk'];row.platform='group';self.assertNotIn('light.desk',self.ids());row.platform='ordinary'
        row.platform='switch_as_x';self.assertNotIn('light.desk',self.ids());row.platform='ordinary'
        row.entity_category='diagnostic';self.assertNotIn('light.desk',self.ids())
        self.claims.extend([('camera.unsupported','1'*32,self.did),('input_boolean.unsupported','2'*32,self.did)])
        self.assertNotIn('camera.unsupported',self.ids());self.assertNotIn('input_boolean.unsupported',self.ids())
    def test_old_truncated_missing_and_duplicate_source(self):
        self.sensors['truncated']=True;self.assertEqual(self.ids(),set());self.sensors['truncated']=False
        self.members.append({'entity':'sensor.lux'});self.assertNotIn('sensor.lux',self.ids());self.members.pop()
        self.claims=[];self.assertEqual(self.ids(),set())
    def test_raw_final_group_membership_and_bounds(self):
        result=self.evaluate();entries=[row['entity'] for row in result['items']]
        grouping={'devices':[{'id':self.did,'entities':entries}],'standalone':[]}
        self.assertEqual(restrict(result,grouping),result)
        grouping['devices'][0]['entities']=entries+['sensor.lux'];self.assertNotIn('sensor.lux',{r['entity'] for r in restrict(result,grouping)['items']})
        grouping['devices'][0]['entities']=entries;grouping['standalone']=['sensor.lux'];self.assertNotIn('sensor.lux',{r['entity'] for r in restrict(result,grouping)['items']})
        grouping['standalone']=[];grouping['devices'].append({'id':self.did,'entities':['sensor.foreign']});self.assertEqual(restrict(result,grouping)['items'],[])
        grouping['devices']=[{'id':self.did,'entities':['sensor.fake'+str(i) for i in range(128)]+entries}];self.assertEqual(restrict(result,grouping)['items'],[])
        self.assertEqual(restrict(result,{'devices':[]})['items'],[])


if __name__=='__main__':unittest.main()

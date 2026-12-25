"""Injected stock-shaped configured evidence; no HA authority or transport."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace as N
import unittest
SOURCE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/brain_topology.py'
SPEC=importlib.util.spec_from_file_location('brain_topology',SOURCE);M=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(M)
class State:
    def __init__(self,entity,state,attrs=None):self.entity_id=entity;self.state=state;self.attributes=attrs or {}
class Automation:pass
class Scene:pass
class DiscoveryConfiguredSources(unittest.TestCase):
    def setUp(self):
        self.hass=object();self.rows={};self.states={};self.automations={};self.scenes={};self.allowed=set();self.lookups=[];self.devices={}
        def make(entity,n,platform,state,attrs=None):
            row=N(entity_id=entity,domain=entity.split('.')[0],platform=platform,id=f'{n:032x}',unique_id=f'id{n}',disabled=False,hidden_by=None,device_id=None,labels=set())
            self.rows[entity]=row;self.states[entity]=State(entity,state,attrs);self.allowed.add(entity);return row
        self.rule=make('automation.rule',1,'automation','on',{'id':'id1'});self.scene=make('scene.room',2,'homeassistant','unknown',{'id':'id2','entity_id':['light.local','light.foreign']})
        make('light.local',3,'fixture','off');make('light.foreign',4,'fixture','on');make('light.hidden',5,'fixture','on').hidden_by='user';make('light.denied',6,'fixture','on');self.allowed.remove('light.denied')
        obj=Automation();obj.hass=self.hass;obj.entity_id=self.rule.entity_id;obj.registry_entry=self.rule;obj.unique_id=self.rule.unique_id;obj.is_on=True;obj.raw_config={'trigger':[],'action':[{'action':'light.turn_on','target':{'entity_id':['light.local','light.foreign','light.hidden','light.denied']}}]};self.automations[obj.entity_id]=obj
        obj=Scene();obj.hass=self.hass;obj.entity_id=self.scene.entity_id;obj.registry_entry=self.scene;obj.unique_id=self.scene.unique_id;obj.from_service=False;obj.scene_config=N(id=self.scene.unique_id,states={key:State(key,'opaque-saved-not-exported') for key in ('light.local','light.foreign')});self.scenes[obj.entity_id]=obj
    def call(self,**kwargs):
        def state_get(entity):self.lookups.append(entity);return self.states.get(entity)
        args=dict(hass=self.hass,registry_get=self.rows.get,state_get=state_get,automation_get=self.automations.get,scene_get=self.scenes.get,automation_type=Automation,scene_type=Scene,state_type=State);args.update(kwargs)
        return M.loaded_discovery_reference_facts(tuple(self.rows.values()),lambda key:key in self.allowed,self.devices.get,**args)
    def test_exact_sources_shared_state_reads_and_no_disclosure(self):
        result=self.call();self.assertEqual(result,{'automation.rule':{'refs':(('target','light.foreign'),('target','light.local')),'incomplete':True},'scene.room':{'refs':(('scene_member','light.foreign'),('scene_member','light.local')),'incomplete':False}})
        self.assertEqual(len(self.lookups),len(set(self.lookups)));self.assertNotIn('light.denied',self.lookups);self.assertNotIn('light.hidden',self.lookups);self.assertNotIn('opaque-saved-not-exported',str(result))
    def test_source_identity_and_scene_membership_mismatch(self):
        mutations=[lambda:setattr(self.automations['automation.rule'],'unique_id','wrong'),lambda:setattr(self.automations['automation.rule'],'registry_entry',N()),lambda:setattr(self.automations['automation.rule'],'is_on',False),lambda:self.states['automation.rule'].attributes.update(restored=True)]
        for mutate in mutations:
            self.setUp();mutate();self.assertNotIn('automation.rule',self.call())
        for mutate in (lambda:setattr(self.scenes['scene.room'],'from_service',True),lambda:self.states['scene.room'].attributes.update(entity_id=['light.local']),lambda:setattr(self.scenes['scene.room'].scene_config.states['light.local'],'entity_id','light.foreign'),lambda:self.states['scene.room'].attributes.update(assumed_state=True)):
            self.setUp();mutate();self.assertNotIn('scene.room',self.call())
    def test_missing_source_and_subject_lifecycle(self):
        self.allowed.remove('automation.rule');self.states['light.foreign'].state='unavailable';result=self.call()
        self.assertNotIn('automation.rule',result);self.assertNotIn('automation.rule',self.lookups)
        self.assertEqual(result['scene.room'],{'refs':(('scene_member','light.local'),),'incomplete':True})
        self.assertIsNone(self.call(automation_get=None));self.assertIsNone(self.call(scene_get=None))
    def test_source_budget(self):
        for i in range(513):
            entity=f'automation.extra_{i}';self.rows[entity]=N(entity_id=entity,domain='automation',platform='automation',id=f'{100+i:032x}',unique_id=f'uid{i}',disabled=False,hidden_by=None,device_id=None,labels=set());self.allowed.add(entity)
        self.assertIsNone(self.call());self.assertEqual(self.lookups,[])
    def test_aggregate_syntax_budget_and_plain_scene_keys(self):
        for i in range(65):
            entity=f'automation.dynamic_{i}';uid=f'dynamic{i}'
            row=N(entity_id=entity,domain='automation',platform='automation',id=f'{100+i:032x}',unique_id=uid,disabled=False,hidden_by=None,device_id=None,labels=set())
            self.rows[entity]=row;self.allowed.add(entity);self.states[entity]=State(entity,'on',{'id':uid})
            obj=Automation();obj.hass=self.hass;obj.entity_id=entity;obj.registry_entry=row;obj.unique_id=uid;obj.is_on=True
            obj.raw_config={'trigger':[{'trigger':'template','value_template':'{{ opaque }}'}]*64,'action':[]};self.automations[entity]=obj
        self.assertIsNone(self.call())

    def test_malformed_scene_member_keys_do_not_compare(self):
        class ForeignKey:
            def __hash__(self):return 731
            def __eq__(self,other):raise AssertionError('no foreign scene key equality')
        self.scenes['scene.room'].scene_config.states={ForeignKey():State('light.local','opaque')}
        self.assertNotIn('scene.room',self.call())

if __name__=='__main__':unittest.main()

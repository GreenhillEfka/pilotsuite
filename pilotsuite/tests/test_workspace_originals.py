import ast
import re
from pathlib import Path
from types import SimpleNamespace as N
import unittest
P=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/zone_label_membership.py'
M={};exec(compile(P.read_text(),str(P),'exec'),M)
def mixed_passive_originals(vacuum_name):
 anchor,other='binary_sensor.fixture','binary_sensor.other'
 rows={key:N(entity_id=key,domain=key.split('.')[0],id=rid*32,labels={'fixture','other'},
             device_id=None,disabled=False,hidden_by=None)
       for key,rid in [('light.passive','b'),('vacuum.shared','c')]}
 states={'light.passive':N(entity_id='light.passive',state='on',name='Lamp'),
         'vacuum.shared':N(entity_id='vacuum.shared',state='docked',name=vacuum_name)}
 membership=M['project_zone_label_membership'](rows.values(),anchor=anchor,
  tag_owners={'fixture':{anchor},'other':{other}},readable_anchors={anchor,other},can_read=rows.__contains__)
 inventory=M['project_workspace_originals'](membership,anchor=anchor,registry_get=rows.get,
  state_get=states.get,device_lookup=lambda _:None,can_read=rows.__contains__,
  entity_counts={key:1 for key in rows},registry_counts={row.id:1 for row in rows.values()})
 return membership,inventory

class PassiveOriginals(unittest.TestCase):
 def test_shared_vacuum_name_preserves_mixed_passive_light_list(self):
  # JS string length counts UTF-16 code units. One bad name rejects the whole inventory.
  emoji='\U0001f916'
  for value in ('Robot\nDock','Robot\x7fDock','\ufeff \ufeff','\ud800','x'*161,emoji*81,'x'+emoji*80,emoji*80,'  Robot  '):
   with self.subTest(value=ascii(value)[:24],length=len(value)):
    _,inventory=mixed_passive_originals(value)
    expected=value.strip() if value in (emoji*80,'  Robot  ') else 'vacuum.shared'
    self.assertEqual(inventory['items'],[
     dict(entity='light.passive',registry_id='b'*32,name='Lamp',relation='shared_assignment'),
     dict(entity='vacuum.shared',registry_id='c'*32,name=expected,relation='shared_service')])

 def test_vacuum_original_per_readable_zone_without_control_or_hidden_zone_disclosure(self):
  a,b='binary_sensor.a','binary_sensor.b'
  entity='vacuum.shared'
  row=N(entity_id=entity,domain='vacuum',id='b'*32,labels={'east','west'},device_id=None,
        disabled=False,hidden_by=None)
  state=N(entity_id=entity,state='docked',name='Robot')
  def service(anchor,visible,*,readable=True,registry_count=1):
   membership=M['project_zone_label_membership']([row],anchor=anchor,
    tag_owners={'east':{a},'west':{b}},readable_anchors=visible,can_read=lambda _:True)
   result=M['project_workspace_originals'](membership,anchor=anchor,registry_get=lambda _:row,
    state_get=lambda _:state,device_lookup=lambda _:None,can_read=lambda _:readable,
    entity_counts={entity:1},registry_counts={row.id:registry_count})
   return result['items']
  shared={'entity':entity,'registry_id':row.id,'name':'Robot','relation':'shared_service'}
  for anchor in (a,b):
   self.assertEqual(service(anchor,{a,b}),[shared])
  self.assertEqual(service(a,{a}),[{**shared,'relation':'service_zone'}])
  self.assertEqual(service(b,{a}),[])
  self.assertEqual(service(a,{a,b},readable=False),[])
  self.assertEqual(service(a,{a,b},registry_count=2),[])
  row.labels.remove('east')
  self.assertEqual(service(a,{a,b}),[])
  state.entity_id='vacuum.foreign'
  self.assertEqual(service(b,{a,b}),[])

 def test_direct_shared_and_no_action_proof(self):
  anchor='binary_sensor.anchor';other='binary_sensor.other';rows={};states={};allow=set()
  def row(id,n,platform,labels):
   rows[id]=N(entity_id=id,domain=id.split('.')[0],id=f'{n:032x}',platform=platform,labels=set(labels),disabled=False,hidden_by=None,device_id=None);states[id]=N(entity_id=id,name=id,state='on');allow.add(id)
  row('light.template',1,'template',['office']);row('light.group',2,'group',['office']);row('light.shared',3,'fixture',['office','other']);row('media_player.shared',4,'sonos',['office','other']);row('light.foreign',5,'fixture',['other']);row('light.denied',6,'fixture',['office']);allow.remove('light.denied')
  row('light.disabled',7,'fixture',['office']);rows['light.disabled'].disabled=True
  row('light.hidden',8,'fixture',['office']);rows['light.hidden'].hidden_by='user'
  row('light.bad_state',9,'fixture',['office']);states['light.bad_state'].entity_id='light.foreign'
  row('light.bad_parent',10,'fixture',['office']);rows['light.bad_parent'].device_id='missing'
  row('light.inherited_only',11,'fixture',[]);rows['light.inherited_only'].device_id='labeled'
  row('sensor.other',12,'fixture',['office'])
  row('switch.soundcloud',13,'fixture',['office','other']);row('switch.foreign',14,'fixture',['other']);row('switch.ordinary',15,'fixture',['office'])
  row('switch.denied',16,'fixture',['office']);allow.remove('switch.denied')
  row('switch.disabled',17,'fixture',['office']);rows['switch.disabled'].disabled=True
  row('switch.hidden',18,'fixture',['office']);rows['switch.hidden'].hidden_by='user'
  row('switch.bad_state',19,'fixture',['office']);states['switch.bad_state'].entity_id='switch.foreign'
  membership=M['project_zone_label_membership'](rows.values(),anchor=anchor,tag_owners={'office':{anchor},'other':{other}},readable_anchors={anchor,other},can_read=allow.__contains__)
  claim={r.id:1 for r in rows.values()};counts={key:1 for key in rows}
  read=M.get('project_workspace_originals');self.assertIsNotNone(read)
  result=read(membership,anchor=anchor,registry_get=rows.get,state_get=states.get,device_lookup=lambda key:N(id=key,disabled_by=None,labels={'office'}) if key=='labeled' else None,can_read=allow.__contains__,entity_counts=counts,registry_counts=claim)
  self.assertEqual(result,{'schema':'pilotsuite/workspace-originals/1','anchor':anchor,'items':[{'entity':key,'registry_id':rows[key].id,'name':key,'relation':relation} for key,relation in [('light.group','assignment'),('light.shared','shared_assignment'),('light.template','assignment'),('media_player.shared','shared_service'),('switch.ordinary','assignment'),('switch.soundcloud','shared_assignment')]],'truncated':False})
  counts['light.group']=2;result=read(membership,anchor=anchor,registry_get=rows.get,state_get=states.get,device_lookup=lambda _:None,can_read=allow.__contains__,entity_counts=counts,registry_counts=claim);self.assertNotIn('light.group',[r['entity'] for r in result['items']])
  self.assertEqual(read({'items':membership['items'],'truncated':True},anchor=anchor,registry_get=rows.get,state_get=states.get,device_lookup=lambda _:None,can_read=allow.__contains__,entity_counts=counts,registry_counts=claim)['items'],[])
 def test_actual_workspace_listing_separates_passive_originals_from_action_members(self):
  anchor='binary_sensor.anchor';other='binary_sensor.other'
  def row(key,n,labels,area=None,platform='fixture'):
   return N(entity_id=key,domain=key.split('.')[0],id=f'{n:032x}',platform=platform,labels=set(labels),disabled=False,hidden_by=None,device_id=None,area_id=area)
  data=[row(anchor,1,['habitus_zone','office'],'office'),row(other,2,['habitus_zone','other'],'other'),
        row('light.template',3,['office'],platform='template'),row('light.shared',4,['office','other']),
        row('media_player.shared',5,['office','other'],platform='sonos'),row('light.denied',6,['office']),row('light.foreign',7,['other']),row('switch.ordinary',8,['office']),row('switch.foreign',9,['other'])]
  rows={r.entity_id:r for r in data}
  states={r.entity_id:N(entity_id=r.entity_id,name=r.entity_id,state='on',attributes={'device_class':'occupancy'} if r.domain=='binary_sensor' else {}) for r in data}
  readable=set(rows)-{'light.denied'};actor=N(permissions=N(check_entity=lambda entity,policy:policy=='read' and entity in readable))
  areas={key:N(labels={key}) for key in ('office','other')};calls=[]
  def action_current(_hass,selected,entity,**kwargs):
   calls.append((selected,entity,kwargs.get('_inventory')))
   return None
  source=P.with_name('native.py');tree=ast.parse(source.read_text())
  function=next(x for x in tree.body if isinstance(x,ast.FunctionDef) and x.name=='workspace_listing')
  ns=dict(re=re,POLICY_READ='read',POLICY_CONTROL='control',DOMAINS={'light','media_player','switch'},
          ar=N(async_get=lambda _:N(async_get_area=areas.get)),dr=N(async_get=lambda _:N(async_get=lambda _:None)),
          lr=N(async_get=lambda _:N(async_get_label=lambda key:key in ('habitus_zone','office','other'))),
          current=action_current,project_zone_label_membership=M['project_zone_label_membership'],
          project_workspace_originals=M.get('project_workspace_originals'),
          lighting_preferences=lambda *_:{},workspace_sensors=lambda *_:{'items':[]},workspace_readings=lambda *_:[])
  exec(compile(ast.Module(body=[function],type_ignores=[]),str(source),'exec'),ns)
  result=ns['workspace_listing'](N(states=states),N(entities=rows,async_get=rows.get),actor,anchor)
  self.assertEqual(result['members'],[],'the existing action-proof inventory remains separate')
  self.assertEqual(calls,[(anchor,key,True) for key in ('light.template','light.shared','media_player.shared','light.foreign','switch.ordinary','switch.foreign')])
  self.assertEqual(result.get('original_inventory'),{'schema':'pilotsuite/workspace-originals/1','anchor':anchor,'items':[
   {'entity':key,'registry_id':rows[key].id,'name':key,'relation':relation} for key,relation in (
    ('light.shared','shared_assignment'),('light.template','assignment'),('media_player.shared','shared_service'),('switch.ordinary','assignment'))],'truncated':False})
  calls.clear();states[anchor].state='unknown'
  unknown=ns['workspace_listing'](N(states=states),N(entities=rows,async_get=rows.get),actor,anchor)
  self.assertEqual(unknown['presence'],'unknown');self.assertEqual(unknown['members'],[]);self.assertEqual(calls,[])
  self.assertEqual(unknown['original_inventory'],result['original_inventory'])
 def test_presence_unknown_preserves_only_exact_passive_measurements(self):
  from collections.abc import Mapping
  from math import isfinite
  anchor='binary_sensor.anchor';rows={};states={};denied=set();calls=[]
  def add(key,labels,kind,unit,value,**flags):
   row=N(entity_id=key,domain=key.split('.')[0],id=f'{len(rows)+1:032x}',platform='fixture',labels=set(labels),
         area_id='office' if key==anchor else None,device_id=None,disabled=False,hidden_by=None,
         device_class=kind,original_device_class=kind,unit_of_measurement=unit)
   rows[key]=row;states[key]=N(entity_id=key,name=key,state=value,attributes={'device_class':kind,'unit_of_measurement':unit,**flags})
   return row
  add(anchor,['office','habitus_zone'],'occupancy',None,'on')
  add('sensor.temp',['office'],'temperature','°C','21.5');add('sensor.lux',['office'],'illuminance','lx','0')
  add('sensor.foreign',['other'],'temperature','°C','99')
  add('sensor.denied',['office'],'temperature','°C','99');denied.add('sensor.denied')
  add('sensor.hidden',['office'],'illuminance','lx','99').hidden_by='user'
  add('sensor.restored',['office'],'humidity','%','70',restored=True)
  add('light.office',['office'],None,None,'on')
  def current(*args,**kwargs):calls.append(args[2]);return None
  actor=N(permissions=N(check_entity=lambda entity,policy:policy=='read' and entity not in denied))
  areas={'office':N(labels={'office'})}
  source=P.with_name('native.py');tree=ast.parse(source.read_text())
  functions=[node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name in ('workspace_listing','workspace_readings','workspace_sensors')]
  ns=dict(re=re,Mapping=Mapping,isfinite=isfinite,POLICY_READ='read',POLICY_CONTROL='control',DOMAINS={'light'},
          ar=N(async_get=lambda _:N(async_get_area=areas.get)),dr=N(async_get=lambda _:N(async_get=lambda _:None)),
          lr=N(async_get=lambda _:N(async_get_label=lambda key:key in ('habitus_zone','office','other'))),
          current=current,project_zone_label_membership=M['project_zone_label_membership'],
          project_workspace_originals=M['project_workspace_originals'],lighting_preferences=lambda *_:{})
  exec(compile(ast.Module(body=functions,type_ignores=[]),str(source),'exec'),ns)
  reg=N(entities=rows,async_get=rows.get);hass=N(states=N(get=states.get))
  def listing():return ns['workspace_listing'](hass,reg,actor,anchor)
  expected=[('temperature',21.5,'°C'),('illuminance',0.0,'lx')]
  def reading_values(result):return [(r['kind'],r['value'],r['unit']) for r in result['readings']]
  for presence in ('on','off','unknown','unavailable'):
   states[anchor].state=presence;calls.clear();result=listing()
   self.assertEqual(result['presence'],presence if presence in ('on','off') else 'unknown')
   self.assertEqual(reading_values(result),expected)
   self.assertEqual(result['members'],[])
   self.assertEqual(result['scenes'],[])
   if presence in ('unknown','unavailable'):self.assertEqual(calls,[])
  # Unknown presence does not relax the existing sensor roster or singleton guards.
  add('sensor.ambiguous',['office'],'temperature','°C','unknown')
  self.assertEqual(reading_values(listing()),[expected[1]])
  states['sensor.lux'].attributes['assumed_state']=True
  self.assertEqual(reading_values(listing()),[])
  denied.add(anchor);self.assertIsNone(listing())
if __name__=='__main__':unittest.main()

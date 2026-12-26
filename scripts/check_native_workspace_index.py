"""Actual synchronous native workspace/current functions with a large local registry.

The default action resolver remains the original full scan. Compare full inventory
responses AND every candidate's binding revision with and without the request
index; count visited registry rows, not unstable elapsed-time assertions.
"""
import ast
from collections import namedtuple
from collections.abc import Mapping
import json
from hashlib import sha256
from math import isfinite
from pathlib import Path
import re
from runpy import run_path
from types import SimpleNamespace as N
from time import perf_counter

root = Path('custom_components/pilotsuite_single_action')
source = root / 'native.py'
names = {'current', 'workspace_listing', 'workspace_readings', 'workspace_sensors', 'lighting_preferences'}
nodes = [n for n in ast.parse(source.read_text()).body if (isinstance(n, ast.FunctionDef) and n.name in names) or (isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in {'READ_ONLY_COVER_CLASSES','READ_ONLY_COVER_STATES'} for t in n.targets))]

class CountedRegistry(dict):
    visited = 0
    def values(self):
        for row in super().values():
            self.visited += 1
            yield row

rows = CountedRegistry()
registry = N(entities=rows, async_get=rows.get)
states = {}
areas = {}
devices = {}
labels = {'habitus_zone','pilotsuite_control','pilotsuite_light_dynamic','pilotsuite_light_mood'} | {f'tag{i}' for i in range(13)}
projectors = run_path(str(root/'zone_label_membership.py'))
ns = dict(re=re,json=json,sha256=sha256,isfinite=isfinite,Mapping=Mapping,
    Binding=namedtuple('Binding','zone_id registry_id revision member_id'), DOMAINS=('light','switch','media_player','fan','input_number','input_boolean'),
    CONTROL_LABEL='pilotsuite_control', SCENE_LABEL='pilotsuite_zone_scene', VACUUM_ACTIONS={'start':1,'pause':2,'return_to_base':4},
    POLICY_READ='read',POLICY_CONTROL='control',
    er=N(async_get=lambda _:registry),ar=N(async_get=lambda _:N(async_get_area=areas.get)),
    dr=N(async_get=lambda _:N(async_get=devices.get)),lr=N(async_get=lambda _:N(async_get_label=lambda k:k in labels)),
    project_zone_label_membership=projectors['project_zone_label_membership'],
    project_workspace_originals=projectors['project_workspace_originals'],
    native_scene=lambda *a:None, wrapper_proof=lambda *a:None,group_targets=lambda *a:None,
    limits=lambda _:None,lux_limits=lambda _:None,percent_limits=lambda _:None)
exec(compile(ast.Module(body=nodes,type_ignores=[]),str(source),'exec'),ns)
original_current=ns['current']

def row(entity, tags=(), *, state='on', area=None, device=None, platform='fixture', disabled=False, hidden=False,
        category=None, attrs=None, id=None):
    rows[entity]=N(entity_id=entity,id=id if id is not None else f'{len(rows)+1:032x}',domain=entity.partition('.')[0],
        unique_id=f'u-{entity}',labels=set(tags),area_id=area,device_id=device,platform=platform,
        disabled=disabled,hidden_by=hidden,entity_category=category)
    states[entity]=N(entity_id=entity,name=entity,state=state,attributes=attrs or {})
    return rows[entity]

for i in range(13):
    areas[f'area{i}']=N(id=f'area{i}',labels={f'tag{i}'})
    row(f'binary_sensor.zone{i}',('habitus_zone',f'tag{i}'),area=f'area{i}',attrs={'device_class':'presence'})
    for j in range(75):
        row(f'light.zone{i}_lamp{j}',(f'tag{i}',),state='off')
    row(f'sensor.zone{i}_temperature',(f'tag{i}',),state='21',attrs={'device_class':'temperature','unit_of_measurement':'°C'})
    row(f'climate.zone{i}',(f'tag{i}',),state='heat',attrs={'supported_features':3})
    row(f'vacuum.zone{i}',(f'tag{i}',),state='docked',attrs={'supported_features':7})
for j in range(2500):row(f'sensor.diagnostic{j}',state='42')
row('light.private',('tag0',))
row('light.hidden',('tag0',),hidden=True)
row('light.disabled',('tag0',),disabled=True)
row('light.diagnostic',('tag0',),category='diagnostic')
row('light.shared',('tag0','tag1'))
row('light.unavailable',('tag0',),state='unavailable')
row('light.restored',('tag0',),attrs={'restored':True})
row('light.assumed',('tag0',),attrs={'assumed_state':True})
row('light.group',('tag0',),platform='group',attrs={'entity_id':['light.zone0_lamp0']})
row('switch.plug',('tag0',),attrs={'device_class':'outlet'})
row('switch.ordinary',('tag0',))
row('input_boolean.dynamic',('tag0','pilotsuite_control','pilotsuite_light_dynamic'),platform='input_boolean')
row('input_boolean.unproved',('tag0',),platform='input_boolean')
row('media_player.shared',('tag0','tag1'),platform='sonos')
row('media_player.grouped',('tag0',),attrs={'group_members':['media_player.shared']})
row('climate.denied',('tag0',),state='heat',attrs={'supported_features':3})
row('vacuum.denied',('tag0',),state='docked',attrs={'supported_features':7})
for entity,kind,state,pos in [('shade','shade','open',40),('blind','blind','opening',30),('curtain','curtain','closed',0),('denied','shutter','closing',60),('bad_position','blind','open',True),('garage','garage','open',100),('door','door','open',100),('gate','gate','open',100),('awning','awning','open',100),('window','window','open',100),('damper','damper','open',100),('unknown','unknown','open',100),('unknown_state','shade','unknown',50),('private','shade','closed',0)]:
    row('cover.'+entity,('tag0',),state=state,attrs={'device_class':kind,'current_position':pos,'supported_features':15})
row('cover.shared',('tag0','tag1'),state='open',attrs={'device_class':'shade'})
row('cover.group',('tag0',),platform='group',state='open',attrs={'device_class':'blind','entity_id':['cover.blind']})
row('cover.restored',('tag0',),state='open',attrs={'device_class':'shade','restored':True})
row('cover.assumed',('tag0',),state='open',attrs={'device_class':'shade','assumed_state':True})
row('cover.disabled',('tag0',),state='open',disabled=True,attrs={'device_class':'shade'})
for key,tags,disabled in [('inherits',{'tag0'},False),('foreign',{'tag1'},False),('disabled',{'tag0'},True)]:
    devices[key]=N(id=key,labels=tags,area_id='area0',disabled_by=disabled)
row('light.inherits',device='inherits')
row('cover.inherits',device='inherits',state='open',attrs={'device_class':'shade'})
row('light.foreign',('tag0',),device='foreign')
row('light.device_disabled',device='disabled')
row('light.device_missing',('tag0',),device='missing')
hass=N(states=states,services=N(has_service=lambda domain,op:True))
checks=[]
def permissions(entity,policy):
    checks.append((entity,policy))
    return entity not in ('light.private','cover.private') and not(entity.endswith('.denied') and policy=='control')
user=N(permissions=N(check_entity=permissions))

def evaluate(anchor, indexed):
    results=[]
    def audit(hass, anchor, entity, **kw):
        index=kw.get('_anchor_index')
        assert index is not None and index[0] is registry
        if not indexed:kw.pop('_anchor_index')
        result=original_current(hass,anchor,entity,**kw)
        results.append((entity,result))
        return result
    ns['current']=audit
    checks.clear();rows.visited=0
    start=perf_counter()
    result=ns['workspace_listing'](hass,registry,user,anchor)
    elapsed=perf_counter()-start
    return result, results, list(checks), rows.visited, elapsed

def compare(anchor):
    old=evaluate(anchor,False);new=evaluate(anchor,True)
    assert old[:3]==new[:3], (anchor,'inventory, binding revisions or permission sequence changed')
    return old,new

old,new=compare('binary_sensor.zone0')
# Baseline on the exact Stage46 fixture had 9 full scans for selected zone,
# 3 for overview. The extra marker scan is now reused from the first pass.
# Pin the complete payload and ACL order including original_inventory. The
# repaired fixture's pre-change digest was 020e60373b5d1e032637d930ccee908014f969fc3e1269162acba81ca5256934.
# Direct membership removed light.inherits from members (digest 01e18f4914c2cc7db548b9a5bdfd4ca5e11d349cd0460d43bfa120ff547e9719).
# The passive vacuum extension adds exactly two Original rows and two read checks.
def snapshot_digest(report):
    return sha256(json.dumps([report[0],report[2]],sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
assert new[3]==8*len(rows),new[3]
assert 'light.inherits' not in {r['entity'] for r in new[0]['members']}
assert original_current(hass,'binary_sensor.zone0','light.inherits') is None
assert [r for r in new[0]['original_inventory']['items'] if r['entity'].startswith('vacuum.')] == [
    dict(entity=key,registry_id=rows[key].id,name=key,relation='service_zone')
    for key in ('vacuum.denied','vacuum.zone0')]
assert [r['entity'] for r in new[0]['vacuums']]==['vacuum.zone0']
assert snapshot_digest(new)=='e232d4b580e017b75a879a17475570b19a0549a9e3e1c1ed779cccddbe1ddad5'
overview=evaluate(None,True)
assert overview[3]==2*len(rows),overview[3]
assert snapshot_digest(overview)=='d60fa13667d96d827f0fa76c7f425cd7673d93b4bd5fa97e25f99cbeb554b6a6'
print(f'Actual request-local marker scan: selected {9*len(rows):,} → {new[3]:,}; overview {3*len(rows):,} → {overview[3]:,}; baseline payload/ACL byte hashes identical')
assert old[3]>new[3]*75, (old[3],new[3])
print(f'Actual inventory on {len(rows)} registry rows: {old[3]:,} → {new[3]:,} visits, {old[4]*1000:.1f} → {new[4]*1000:.1f} ms (informational), byte-equivalent payload/permissions/revisions')
members={r['entity'] for r in new[0]['members']}
covers={r['entity']:r for r in new[0]['covers']}
assert set(covers)=={'cover.shade','cover.blind','cover.curtain','cover.denied','cover.bad_position'}
assert covers['cover.shade']['position']==40 and covers['cover.shade']['original'] is True
assert covers['cover.denied']['original'] is False and covers['cover.bad_position']['position'] is None
assert not any(entity.startswith('cover.') for entity in members)
assert original_current(hass,'binary_sensor.zone0','cover.shade') is None  # generic action resolver unchanged
print('PASS: observed-only exact cover class/label/state/permissions, no generic binding')
assert {'light.unavailable','switch.plug','input_boolean.dynamic'} <= members
assert not any(r['entity']=='light.inherits' for r in new[0]['label_membership']['items'])
assert not any(r['entity']=='light.inherits' for r in new[0]['original_inventory']['items'])
assert not members.intersection({'light.private','light.hidden','light.disabled','light.shared','light.restored','light.assumed','light.group',
    'light.foreign','light.device_disabled','light.device_missing','switch.ordinary','input_boolean.unproved','media_player.shared','media_player.grouped'})
assert new[0]['thermostats'][0]['entity']=='climate.zone0' and new[0]['vacuums'][0]['entity']=='vacuum.zone0'
# Each zone retains order and exact distinct scope, including overview.
for i in range(1,13):compare(f'binary_sensor.zone{i}')
compare(None)
# Conservative anchor scan includes hidden, disabled, unreadable and nonbinary
# markings. Duplicate registry IDs intentionally preserve the original id-based
# ambiguity comparison, even though visual identity independently fails closed.
for domain in ('binary_sensor','sensor'):
    entity=f'{domain}.ambiguous'
    row(entity,('habitus_zone','tag0'),hidden=True,disabled=True)
    _,result=compare('binary_sensor.zone0')
    assert result[0]['members']==[]
    rows.pop(entity);states.pop(entity)
# Corrupted marked-owner rows are still competing claims. Missing or
# unhashable IDs cannot crash the selected view or make its targets controllable.
for malformed in ('missing','unhashable'):
    bad=row('sensor.bad_owner',('habitus_zone','tag0'),hidden=True)
    if malformed=='missing':del bad.id
    else:bad.id=[]
    _,result=compare('binary_sensor.zone0')
    assert result[0]['members']==[] and result[0]['thermostats']==[] and result[0]['vacuums']==[]
    assert original_current(hass,'binary_sensor.zone0','light.zone0_lamp0') is None
    rows.pop('sensor.bad_owner');states.pop('sensor.bad_owner')
anchor=rows['binary_sensor.zone0']
identity=anchor.id
for malformed in (None,[]):
    anchor.id=malformed
    _,result=compare('binary_sensor.zone0')
    assert result[0]['members']==[] and 'visual_id' not in result[0]
    assert original_current(hass,'binary_sensor.zone0','light.zone0_lamp0') is None
anchor.id=identity
row('sensor.same_registry_id',('habitus_zone','tag0'),id=anchor.id)
_,result=compare('binary_sensor.zone0');assert result[0]['members']
rows.pop('sensor.same_registry_id');states.pop('sensor.same_registry_id')
row('sensor.foreign_marking',('habitus_zone','extra'),hidden=True)
rows['light.zone0_lamp0'].labels.add('extra')
_,result=compare('binary_sensor.zone0');assert 'light.zone0_lamp0' not in {r['entity'] for r in result[0]['members']}
rows.pop('sensor.foreign_marking');states.pop('sensor.foreign_marking')
_,result=compare('binary_sensor.zone0');assert 'light.zone0_lamp0' in {r['entity'] for r in result[0]['members']}
# A subsequent request sees new membership, permission, and state. No index
# survives a request; no new native control proof relies on the inventory index.
rows['light.zone0_lamp0'].labels.add('tag1')
_,result=compare('binary_sensor.zone0');assert 'light.zone0_lamp0' not in {r['entity'] for r in result[0]['members']}
assert original_current(hass,'binary_sensor.zone0','light.zone0_lamp0') is None
states['binary_sensor.zone0'].state='unavailable'
_,result=compare('binary_sensor.zone0');assert result[0]['members']==[]
print('PASS: all zone/overview payloads, candidate revisions, permission order; ambiguous/hidden/disabled/multilabel/device/revoked/unknown fail-closed')

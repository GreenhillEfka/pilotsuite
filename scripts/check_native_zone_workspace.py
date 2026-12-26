"""Run from repository root; no HA instance or device dependencies."""
import ast
import re
from collections.abc import Mapping
from math import isfinite
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace as N

path = Path("custom_components/pilotsuite_single_action/native.py")
tree = ast.parse(path.read_text())
fns = [node for node in tree.body if isinstance(node, ast.FunctionDef)
       and node.name in ("workspace_listing", "workspace_readings", "workspace_sensors", "lighting_preferences")]
projectors = run_path(str(path.with_name('zone_label_membership.py')))
namespace = {'re': re, 'Mapping': Mapping, **{name: projectors[name] for name in ('project_zone_label_membership', 'project_workspace_originals')}}
exec(compile(ast.Module(body=fns, type_ignores=[]), str(path), "exec"), namespace)
entities = {}


def row(entity, *, anchor=False, disabled=False, hidden=False):
    entities[entity] = N(entity_id=entity, domain=entity.partition(".")[0],
                         labels={"habitus_zone"} if anchor else set(), id=entity,
                         disabled=disabled, hidden_by=hidden, area_id=entity,
                         platform='synthetic', device_id=None)


for i in range(13):
    row(f"binary_sensor.zone{i}", anchor=True)
    row(f"light.lamp{i}")
row("binary_sensor.secret", anchor=True)
row("binary_sensor.disabled", anchor=True, disabled=True)
row("binary_sensor.hidden", anchor=True, hidden=True)
row("light.private")
row("light.group")
row("script.shutdown")
row("scene.accent")
states = {entity: N(entity_id=entity, name=entity, state="on", attributes={"device_class": "occupancy"}) for entity in entities}
user = N(permissions=N(check_entity=lambda entity, policy: not entity.endswith(("secret", "private"))))
seen = []


def current(_hass, anchor, entity, *, _inventory=False, _stock_vacuum=False, _anchor_index=None):
    if _stock_vacuum:
        assert entity.startswith("vacuum.")
        return None
    assert _inventory, "Workspace discovery must explicitly request inventory, not an action binding"
    seen.append((anchor, entity))
    if anchor.removeprefix("binary_sensor.zone") == entity.removeprefix("light.lamp"):
        return None, states[entity]
    return None


for i in range(13):
    entity=f'binary_sensor.zone{i}'
    entities[entity].labels.add(f'tag{i}')
    row(f'sensor.temperature{i}')
    entities[f'sensor.temperature{i}'].labels={f'tag{i}'}
    states[f'sensor.temperature{i}']=N(entity_id=f'sensor.temperature{i}',name='Temperatur',state=str(20+i),
        attributes={'device_class':'temperature','unit_of_measurement':'°C'})
areas={f'binary_sensor.zone{i}':N(labels={f'tag{i}'}) for i in range(13)}
namespace.update(current=current, DOMAINS=("light",), POLICY_READ="read", POLICY_CONTROL="control", isfinite=isfinite,
    SCENE_LABEL='pilotsuite_zone_scene',native_scene=lambda *args:None,
    ar=N(async_get=lambda _:N(async_get_area=areas.get)),
    dr=N(async_get=lambda _:N(async_get=lambda _device_id:None)),lr=N(async_get=lambda _:N(async_get_label=lambda k:True)))

def read(anchor=None):
    return namespace["workspace_listing"](N(states=states), N(entities=entities,async_get=entities.get), user, anchor)


assert len(read()["zones"]) == 13
for i in range(13):
    assert read(f"binary_sensor.zone{i}")["members"] == [
        {"entity": f"light.lamp{i}", "name": f"light.lamp{i}"}]
    assert read(f"binary_sensor.zone{i}")["readings"] == [
        {'entity':f'sensor.temperature{i}','kind':'temperature','name':'Temperatur','value':20+i,'unit':'°C'}]
for forbidden in ("secret", "disabled", "hidden"):
    assert read("binary_sensor." + forbidden) is None
assert all(entity not in ("light.private", "script.shutdown", "scene.accent")
           for _, entity in seen)
assert any(entity == "light.group" for _, entity in seen)  # current() rejects it.
# One offline lamp remains in the explicitly scoped inventory until recovery;
# an unknown zone anchor still denies the control surface below.
states['light.lamp4'].state = 'unavailable'
assert read('binary_sensor.zone4')['members'] == [{'entity':'light.lamp4','name':'light.lamp4'}]
assert read('binary_sensor.zone5')['members'] == [{'entity':'light.lamp5','name':'light.lamp5'}]
states['binary_sensor.zone4'].state = 'unavailable'
assert len(read()['zones']) == 13
assert next(z for z in read()['zones'] if z['anchor'] == 'binary_sensor.zone4')['state'] == 'unknown'
assert read('binary_sensor.zone4')['members'] == []
assert read('binary_sensor.zone4')['presence'] == 'unknown'
states['sensor.temperature3'].state='nan'
assert read('binary_sensor.zone3')['readings'] == []
row('sensor.temperature_duplicate')
entities['sensor.temperature_duplicate'].labels={'tag2'}
states['sensor.temperature_duplicate']=N(entity_id='sensor.temperature_duplicate',name='Nicht auswählen',state='42',attributes={'device_class':'temperature','unit_of_measurement':'°C'})
assert read('binary_sensor.zone2')['readings'] == []
assert len(read('binary_sensor.zone2')['sensors']['items'])==2
row('sensor.private')
entities['sensor.private'].labels={'tag2'}
states['sensor.private']=N(entity_id='sensor.private',name='Unsichtbar',state='99',attributes={})
assert all(item['name']!='Unsichtbar' for item in read('binary_sensor.zone2')['sensors']['items'])
assert read('binary_sensor.zone4')['sensors']['items'][0]['state']=='24'
row('sensor.test_raumausleuchtung')
entities['sensor.test_raumausleuchtung'].labels={'tag0'}
states['sensor.test_raumausleuchtung']=N(entity_id='sensor.test_raumausleuchtung',name='Ausleuchtung',state='40',attributes={'unit_of_measurement':'%'})
assert {'entity':'sensor.test_raumausleuchtung','kind':'coverage','name':'Ausleuchtung','value':40,'unit':'%'} in read('binary_sensor.zone0')['readings']
states['sensor.test_raumausleuchtung'].attributes['unit_of_measurement']='lx'
assert not any(item['kind']=='coverage' for item in read('binary_sensor.zone0')['readings'])
lighting=namespace['lighting_preferences']
reg=N(entities=entities,async_get=entities.get)
for i in range(13):
    dynamic,mood=f'input_boolean.dynamic_{i}',f'input_boolean.mood_{i}'
    for entity,role in ((dynamic,'dynamic'),(mood,'mood')):
        row(entity)
        entities[entity].labels={f'tag{i}',f'pilotsuite_light_{role}'}
        states[entity]=N(entity_id=entity,state='off' if i in (0,12) else 'on')
    anchor=f'binary_sensor.zone{i}'
    admitted=[{'entity':item,'name':item} for item in (dynamic,mood)]
    resolved=lighting(N(states=states),reg,anchor,admitted)
    assert resolved['dynamic']['entity']==dynamic and resolved['mood']['entity']==mood
    assert resolved['dynamic']['state']==('off' if i in (0,12) else 'on')
    assert lighting(N(states=states),reg,anchor,[])=={'dynamic':None,'mood':None}
    entities[mood].labels.add('pilotsuite_light_dynamic')
    assert lighting(N(states=states),reg,anchor,admitted)=={'dynamic':None,'mood':None}
print("PASS: 13 zone memberships, with unauthorized/disabled anchors and unproved targets excluded")

# These use actual workspace_listing with fixture registries, no HA instance.
for index in (0, 1):
    anchor = entities[f'binary_sensor.zone{index}']
    anchor.area_id = f'physical_area_{index}'
    areas[anchor.area_id] = N(labels={f'tag{index}'})
for entity in ('media_player.shared', 'vacuum.shared', 'sensor.private', 'sensor.area_name_only'):
    row(entity)
    entities[entity].labels = {'tag0', 'tag1'} if not entity.endswith('only') else {'physical_area_0'}
for index in (0, 1):
    result = read(f'binary_sensor.zone{index}')
    shared = [item for item in result['label_membership']['items'] if item['relation'] == 'shared_service']
    assert shared == [
        {'entity': 'media_player.shared', 'label_ids': [f'tag{index}'], 'relation': 'shared_service'},
        {'entity': 'vacuum.shared', 'label_ids': [f'tag{index}'], 'relation': 'shared_service'},
    ]
    assert not result['vacuums']
    assert all(not item['entity'].endswith(('private', 'only')) for item in result['label_membership']['items'])
# Ambiguous ownership of a single label is not intentional membership in distinct zones.
entities['binary_sensor.zone12'].area_id = 'physical_area_0'
entities['binary_sensor.zone12'].labels.add('tag0')
assert read('binary_sensor.zone0')['label_membership']['items'] == []
assert any(item['entity']=='vacuum.shared' for item in read('binary_sensor.zone1')['label_membership']['items'])
print("PASS: explicit shared native labels preserve entity IDs without inferring location or controls")

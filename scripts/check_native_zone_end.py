"""Test the actual native role resolver on synthetic registries; no device access."""
import ast
import json
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace as N

path=Path('custom_components/pilotsuite_single_action/native.py')
tree=ast.parse(path.read_text())
fn=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in ('shutdown','_end_cross_zone_labels_safe')]
rows={}; areas={}; states={}; labels={'habitus_zone','pilotsuite_control'}
services=set(); script_revisions={}
def row(entity,area,tags):
    domain=entity.partition('.')[0]
    rows[entity]=N(entity_id=entity,id='registry:'+entity,domain=domain,area_id=area,
                   labels=set(tags),disabled=False,hidden_by=None,unique_id='unique:'+entity,
                   device_id=None,entity_category=None,platform=domain)
    states[entity]=N(entity_id=entity,name=entity,state='off',attributes={'device_class':'occupancy'} if domain=='binary_sensor' else {})
    if domain=='script':
        services.add(entity.partition('.')[2]);script_revisions[entity]='synthetic-loaded-revision'
for num in range(13):
    tag=f'tag{num}';labels.add(tag);areas[tag]=N(id=tag,labels={tag})
    row(f'binary_sensor.anchor{num}',tag,{'habitus_zone',tag})
    row(f'script.existing{num}',tag,{'pilotsuite_control',tag})
    row(f'script.unrelated{num}',tag,{tag})
registry=N(entities=rows,async_get=rows.get)
hass=N(states=states,services=N(has_service=lambda d,s:d=='script' and s in services))
permissions=N(check_entity=lambda entity,action:entity!='script.existing10')
ns=dict(er=N(async_get=lambda h:registry),lr=N(async_get=lambda h:N(async_get_label=lambda k:k in labels)),
        dr=N(async_get=lambda h:N(async_get=lambda _:None)),
        ar=N(async_get=lambda h:N(async_get_area=areas.get,areas=areas)),CONTROL_LABEL='pilotsuite_control',
        END_LABEL='pilotsuite_zone_end',POLICY_READ='read',sha256=sha256,json=json,Binding=lambda *args:args,
        loaded_end_script_revision=lambda h,e:script_revisions.get(e.entity_id))
exec(compile(ast.Module(body=fn,type_ignores=[]),str(path),'exec'),ns)
shutdown=ns['shutdown']
for num in range(13):
    a=f'binary_sensor.anchor{num}'
    candidate=shutdown(hass,a,review_user=N(permissions=permissions))
    assert candidate==([] if num==10 else [{'entity':f'script.existing{num}','name':f'script.existing{num}','role':False}])
    assert shutdown(hass,a) is None
labels.add('pilotsuite_zone_end')
for num in range(13):
    a=f'binary_sensor.anchor{num}'; e=f'script.existing{num}'
    rows[e].labels.add('pilotsuite_zone_end')
    binding,state=shutdown(hass,a)
    assert binding[:2]==(a,'registry:'+e) and binding[-1]==e and state is states[e]
before_content=shutdown(hass,'binary_sensor.anchor0')[0]
script_revisions['script.existing0']='changed-loaded-revision'
assert shutdown(hass,'binary_sensor.anchor0')[0]!=before_content
script_revisions.pop('script.existing1')
assert shutdown(hass,'binary_sensor.anchor1') is None
before=shutdown(hass,'binary_sensor.anchor2')[0]
rows['script.existing2'].id='registry:new'
assert shutdown(hass,'binary_sensor.anchor2')[0]!=before
rows['script.unrelated2'].labels.add('pilotsuite_zone_end')
rows['script.unrelated2'].hidden_by='user'
assert shutdown(hass,'binary_sensor.anchor2') is None
states['script.existing3'].state='on'
assert shutdown(hass,'binary_sensor.anchor3') is None
labels.add('metadata');rows['binary_sensor.anchor4'].labels.add('metadata');rows['binary_sensor.anchor5'].labels.add('metadata');rows['script.existing4'].labels.add('metadata')
assert shutdown(hass,'binary_sensor.anchor4') is not None
labels.add('unmarked');areas['unmarked']=N(id='unmarked',labels={'unmarked'});rows['script.existing4'].labels.add('unmarked')
assert shutdown(hass,'binary_sensor.anchor4') is None
rows['script.existing4'].labels.remove('unmarked');areas['unmarked'].labels.add('tag4')
assert shutdown(hass,'binary_sensor.anchor4') is None
areas['unmarked'].labels.remove('tag4')
assert shutdown(hass,'binary_sensor.anchor4') is not None
rows['binary_sensor.anchor4'].labels.add('unregistered');rows['script.existing4'].labels.add('unregistered')
assert shutdown(hass,'binary_sensor.anchor4') is None
rows['binary_sensor.anchor4'].labels.remove('unregistered');rows['script.existing4'].labels.remove('unregistered')
rows['script.existing4'].labels.add('tag5')
assert shutdown(hass,'binary_sensor.anchor4') is None
services.remove('existing5')
assert shutdown(hass,'binary_sensor.anchor5') is None
# Verify that the real binding contract admits scripts, not just the resolver fake.
from dataclasses import dataclass
import re
init = Path('custom_components/pilotsuite_single_action/__init__.py')
parsed = ast.parse(init.read_text())
sel = [node for node in parsed.body if (isinstance(node, ast.Assign)
       and any(isinstance(t, ast.Name) and t.id in ('_TEXT', '_MEMBER') for t in node.targets))
       or (isinstance(node, ast.ClassDef) and node.name == 'Binding')]
actual = {'dataclass': dataclass, 're': re}
exec(compile(ast.Module(body=sel,type_ignores=[]),str(init),'exec'),actual)
assert actual['Binding']('binary_sensor.anchor0','registry:script.existing0','revision','script.existing0').valid()
assert not actual['Binding']('binary_sensor.anchor0','registry:automation.demo','revision','automation.demo').valid()

print('PASS: 13 preview and reviewed bindings; visibility, duplicate, rebinding, cross-zone, already running and stale service gates')

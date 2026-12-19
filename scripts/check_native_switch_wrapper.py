"""Synthetic topology fixture using the installed HA LightSwitch class."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace as N
from unittest.mock import patch

path=Path(__file__).resolve().parents[1]/'custom_components/pilotsuite_single_action/switch_wrapper.py'
spec=importlib.util.spec_from_file_location('switch_wrapper',path)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

entity='light.fixture';target='switch.fixture'
r=N(entity_id=entity,domain='light',platform='switch_as_x',labels={'zone'},
    config_entry_id='ce',unique_id='ce',options={'switch_as_x':{'entity_id':target,'invert':False}},
    device_id='dev',id='wrap',area_id=None)
b=N(entity_id=target,domain='switch',platform='zwave_js',labels={'zone'},unique_id='native',
    id='physical',device_id='dev',disabled=False,hidden_by='integration',entity_category=None,area_id=None)
ce=N(domain='switch_as_x',state=m.ConfigEntryState.LOADED,entry_id='ce',
     options={'entity_id':target,'target_domain':'light'})
device=N(id='dev',labels=set(),disabled_by=None,area_id='room')
room=N(id='room',labels={'zone'})
light=object.__new__(m.LightSwitch);light._switch_entity_id=target
entries={k:N(state='off',attributes={}) for k in (entity,target)}
rows={entity:r,target:b}
reg=N(async_get=rows.get,entities=rows)
h=N(config_entries=N(async_get_entry=lambda _: ce),states=entries,
    data={m.LIGHT_DATA:N(get_entity=lambda _:light),m.SWITCH_DATA:N(get_entity=lambda _:b)})
user=N(permissions=N(check_entity=lambda *_: True))
with patch.object(m.er,'async_get',return_value=reg), patch.object(m.er,'async_validate_entity_id',side_effect=lambda _, eid: eid), patch.object(m.dr,'async_get',return_value=N(async_get=lambda _:device)), patch.object(m.ar,'async_get',return_value=N(async_get_area=lambda _:room)):
    assert m.wrapper_proof(h,r,'zone',user)[2]=='physical'
    with patch.object(m,'SWITCH_DATA',None):
        assert m.wrapper_proof(h,r,'zone',user) is None
    for obj,key,bad in ((r.options['switch_as_x'],'invert',True), (ce.options,'entity_id','switch.bogus'),
                        (ce.options,'target_domain','fan'),(room,'labels',{'foreign'}),
                        (b,'platform','group'),(entries[target],'state','unknown')):
        mapping=obj if type(obj) is dict else vars(obj)
        old=mapping[key];mapping[key]=bad
        assert m.wrapper_proof(h,r,'zone',user) is None,(key,bad)
        mapping[key]=old
    user.permissions.check_entity=lambda *args: args[-1]!=m.POLICY_CONTROL
    assert m.wrapper_proof(h,r,'zone',user) is None
    user.permissions.check_entity=lambda *_:True
    rows['light.alias']=N(platform='switch_as_x',id='alias',config_entry_id='ce')
    assert m.wrapper_proof(h,r,'zone',user) is None
print('PASS: exact native bridge, inversion/drift, zone scope, permission and alias guards')

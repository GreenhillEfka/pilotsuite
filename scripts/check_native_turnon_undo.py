"""Private witness invariants for the ordinary native reverse path."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace as N
import sys

file=Path(__file__).resolve().parents[1]/'custom_components/pilotsuite_single_action/native_turnon_undo.py'
spec=importlib.util.spec_from_file_location('undo',file)
module=importlib.util.module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)
now=[0]
store=module.NativeTurnOnUndo(clock=lambda:now[0])
conn=N(user=N(id='user'),refresh_token_id='session')
other=N(user=N(id='user'),refresh_token_id='session')
before=N(state='off',last_updated=1)
binding=N(zone='room',member='light.light',revision='revision')
state=N(state='on',context=N(id='receipt'),last_updated=2,attributes={})
key=store.record(conn,binding,before,'receipt')
assert not store.consume(key,other,binding,state)
assert not store.consume(key,conn,N(zone='other',member=binding.member,revision=binding.revision),state)
assert not store.consume(key,conn,binding,N(**(vars(state)|{'context':N(id='later')})))
assert not store.consume(key,conn,binding,N(**(vars(state)|{'attributes':{'restored':True}})))
assert store.consume(key,conn,binding,state)
assert not store.consume(key,conn,binding,state)
expired=store.record(conn,binding,before,'receipt')
now[0]=121
assert not store.consume(expired,conn,binding,state)
print('PASS: exact contextual leaf observation and no cross-connection, drift, restore, replay or expiry')

"""Finite source-only test of the selected isolated fixture seed and audit.
No Home Assistant import, provider, browser, filesystem mutation or server.
"""
import ast
import asyncio
import copy
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

SOURCE=Path(__file__).with_name('app_direct_core_fixture.py').read_text()
AST=ast.parse(SOURCE)
NAMES={'prepare_direct_styx_humidity','direct_styx_humidity_unchanged'}
EXTRACTED=ast.Module(body=[node for node in AST.body if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)) and node.name in NAMES],type_ignores=[])
assert {node.name for node in EXTRACTED.body}==NAMES
class Registry:
    def __init__(self):self.entries={};self.creations=[];self.updates=[]
    def async_get_or_create(self,domain,platform,uid,*,suggested_object_id):
        key=domain+'.'+suggested_object_id;assert key not in self.entries
        entry=SimpleNamespace(entity_id=key,platform=platform,unique_id=uid,id=f'{len(self.entries)+1:032x}',area_id=None,labels=set(),name=None,hidden_by=None,disabled_by=None)
        self.entries[key]=entry;self.creations.append(key);return entry
    def async_update_entity(self,key,**fields):
        self.updates.append((key,fields));entry=self.entries[key]
        for name,value in fields.items():setattr(entry,name,value)
        return entry
    def async_get(self,key):return self.entries.get(key)
class States:
    def __init__(self):self.entries={};self.calls=[]
    def async_set(self,key,state,attrs):
        assert key not in self.entries;self.calls.append(key);self.entries[key]=SimpleNamespace(entity_id=key,state=state,attributes=attrs)
    def get(self,key):return self.entries.get(key)
async def fixture():
    registry=Registry();states=States();calls=[];area=SimpleNamespace(id='fixture-area');tag='direct_fixture_zone'
    async def hass_done():calls.append('hass-done')
    async def recorder_done():calls.append('recorder-done')
    hass=SimpleNamespace(states=states,async_block_till_done=hass_done)
    ns={'get_instance':lambda candidate:(candidate is hass and SimpleNamespace(async_block_till_done=recorder_done))}
    exec(compile(EXTRACTED,'<exact Core source helpers>','exec'),ns)
    def row(domain,suffix,name):
        uid='direct_fixture_'+suffix;entry=registry.async_get_or_create(domain,'protocol_test',uid,suggested_object_id=uid)
        registry.async_update_entity(entry.entity_id,area_id=area.id,labels={tag},name=name);return entry.entity_id
    receipt,entries,basis=await ns['prepare_direct_styx_humidity'](hass,registry,area,tag,row)
    return SimpleNamespace(receipt=receipt,entries=entries,basis=basis,registry=registry,states=states,calls=calls,area=area,hass=hass,audit=ns['direct_styx_humidity_unchanged'])
class FixtureSourceTests(unittest.IsolatedAsyncioTestCase):
    async def test_exact_real_producer_shape_and_single_seed_each(self):
        f=await fixture();rows=f.receipt['rows']
        self.assertEqual(len(f.registry.creations),4);self.assertEqual(len(f.registry.updates),4)
        self.assertEqual(f.states.calls,f.registry.creations);self.assertEqual(f.calls,['hass-done','recorder-done'])
        self.assertEqual([(x['device_class'],x['unit_of_measurement'],x['state'],x['area_id'],x['labels']) for x in rows],[
            ('humidity','%','42.5','fixture-area',['direct_fixture_zone']),('moisture','%','91','fixture-area',['direct_fixture_zone']),
            ('absolute_humidity','g/m³','22','fixture-area',['direct_fixture_zone']),('humidity','%','73.1',None,[])])
        self.assertEqual(len({x['registry_id'] for x in rows}),4)
        self.assertTrue(f.audit(f.hass,f.registry,f.entries,f.basis))
    async def test_audit_denies_equal_replacement_missing_or_changed_roster(self):
        f=await fixture();k=next(iter(f.entries));before=f.states.entries[k]
        f.states.entries[k]=copy.copy(before);self.assertFalse(f.audit(f.hass,f.registry,f.entries,f.basis))
        f.states.entries[k]=before;entry=f.registry.entries[k];f.registry.entries[k]=copy.copy(entry)
        self.assertFalse(f.audit(f.hass,f.registry,f.entries,f.basis));f.registry.entries[k]=entry
        self.assertFalse(f.audit(f.hass,f.registry,{},{}));self.assertFalse(f.audit(f.hass,f.registry,{**f.entries,'foreign':entry},{**f.basis,'foreign':before}))
        del f.states.entries[k];self.assertFalse(f.audit(f.hass,f.registry,f.entries,f.basis))
    def test_exact_main_mode_only_and_old_observer_unchanged(self):
        assignments=[node for node in ast.walk(AST) if isinstance(node,ast.Assign) and [t.id for t in node.targets if isinstance(t,ast.Name)]==['direct_styx']]
        self.assertEqual(len(assignments),1);expr=compile(ast.Expression(assignments[0].value),'<mode>','eval')
        for argv,allowed in [(['--main-app','--direct-styx-menu'],True),(['--main-app'],False),(['--direct-styx-menu'],False),(['--main-app','--direct-styx-menu','--extra'],False),(['--main-app','--direct-styx-menu-extra'],False),(['--main-app','--daily-fan'],False)]:
            self.assertEqual(eval(expr,{'sys':SimpleNamespace(argv=['fixture',*argv])}),allowed)
        self.assertIn("if any(arg.startswith('--direct-styx-menu') for arg in sys.argv[1:]) and not direct_styx:raise ValueError",SOURCE)
        self.assertIn("if direct_styx and event.data['entity_id'] in styx_entries:changes.append(event)",SOURCE)
        self.assertIn("assert direct_styx_humidity_unchanged(hass,registry,styx_entries,styx_states)",SOURCE)
        self.assertIn("extra={'styx_fixture_unchanged':True}",SOURCE)
if __name__=='__main__':
    if sys.argv[1:]==['--emit-receipt']:
        f=asyncio.run(fixture());print(json.dumps({'area':f.area.id,'styx_fixture':f.receipt},ensure_ascii=False))
    else:unittest.main()

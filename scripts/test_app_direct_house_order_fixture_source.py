"""Finite inert source test of exact House registry seed and audit. No HA import."""
import ast
import asyncio
import copy
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from test_app_direct_styx_fixture_source import Registry, States
SOURCE=Path(__file__).with_name('app_direct_core_fixture.py').read_text()
AST=ast.parse(SOURCE)
NODE=[n for n in AST.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='prepare_house_mixed_order'];assert len(NODE)==1
EXTRACT=ast.Module(body=NODE,type_ignores=[])
class EntryRegistry(Registry):
    def async_get_or_create(self,domain,platform,uid,*,suggested_object_id,original_name=None,device_id=None,config_entry=None):
        e=super().async_get_or_create(domain,platform,uid,suggested_object_id=suggested_object_id)
        e.original_name=original_name;e.device_id=device_id;e.config_entry_id=config_entry.entry_id if config_entry else None;return e
# Model only the pinned 2026.12.3 ordinary DeviceEntry contract. Its legacy
# config_entries property is an error outside an integration, not a set field.
class DeviceRecord(SimpleNamespace):
    @property
    def config_entries(self):
        raise RuntimeError('Deprecated stock DeviceEntry.config_entries is an error for fixture callers')
class Devices:
    def __init__(self,override=None):self.entries={};self.calls=[];self.override=override or {}
    def async_get_or_create(self,*,config_entry_id,identifiers,name):
        assert len(self.entries)==0
        fields=dict(id='a'*32,identifiers=identifiers,name=name,name_by_user=None,disabled_by=None,entry_type=None,
            config_entry_id=config_entry_id,config_subentry_id=None,is_composite_device=False,area_id=None)
        fields.update(self.override);d=DeviceRecord(**fields)
        self.entries[d.id]=d;self.calls.append(('create',config_entry_id));return d
    def async_update_device(self,id,*,area_id):
        self.entries[id].area_id=area_id;self.calls.append(('area',area_id));return self.entries[id]
    def async_get(self,id):return self.entries.get(id)
async def fixture(mode='complete',device_override=None):
    registry=EntryRegistry();states=States();devices=Devices(device_override);area=SimpleNamespace(id='fixture-area');tag='direct_fixture_zone';calls=[]
    unloaded=object();added={}
    def entry(**kwargs):return SimpleNamespace(**kwargs,entry_id='f'*32,state=unloaded)
    async def add(e):assert e.source=='ignore' and e.state is unloaded;added[e.entry_id]=e;calls.append('entry-add')
    config_entries=SimpleNamespace(ConfigEntry=entry,SOURCE_IGNORE='ignore',ConfigEntryState=SimpleNamespace(NOT_LOADED=unloaded))
    async def done():calls.append('hass-done')
    async def recorder_done():calls.append('recorder-done')
    hass=SimpleNamespace(states=states,config=SimpleNamespace(components={'light'}),config_entries=SimpleNamespace(async_add=add,async_get_entry=lambda id:added.get(id)),async_block_till_done=done)
    ns={'get_instance':lambda candidate:(candidate is hass and SimpleNamespace(async_block_till_done=recorder_done))};exec(compile(EXTRACT,'<exact Core source house fixture>','exec'),ns)
    def row(domain,suffix,name):
        uid='direct_fixture_'+suffix;e=registry.async_get_or_create(domain,'light' if domain=='light' else 'protocol_test',uid,suggested_object_id=uid)
        registry.async_update_entity(e.entity_id,area_id=area.id,labels={tag},name=name);return e.entity_id
    light=row('light','light','Direct Fixture Light');temperature=row('sensor','temperature','Direct Fixture Temperature')
    states.async_set(light,'off',{'friendly_name':'Direct Fixture Light'});states.async_set(temperature,'18.75',{'friendly_name':'Direct Fixture Temperature','device_class':'temperature','unit_of_measurement':'°C'})
    proof,entries,unchanged=await ns['prepare_house_mixed_order'](hass,registry,area,tag,row,light,temperature,mode,config_entries,SimpleNamespace(async_get=lambda candidate:devices if candidate is hass else None))
    return SimpleNamespace(proof=proof,entries=entries,unchanged=unchanged,registry=registry,states=states,devices=devices,added=added,calls=calls,area=area,light=light,temperature=temperature)
class FixtureSourceTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_source_seed_creates_one_ignored_device_two_members_and_five_only_new_states(self):
        for mode in ('complete','partial'):
            f=await fixture(mode);p=f.proof
            self.assertEqual(p['mode'],mode);self.assertEqual(len(f.registry.creations),7);self.assertEqual(f.states.calls,f.registry.creations)
            self.assertEqual(f.calls,['entry-add','hass-done','recorder-done']);self.assertEqual(f.devices.calls,[('create','f'*32),('area',f.area.id)])
            self.assertEqual([x['entity_id'] for x in p['members'] if x['device_id']],[ 'sensor.direct_fixture_order_battery','sensor.direct_fixture_order_temperature'])
            self.assertTrue(all(x['config_entry_id']=='f'*32 for x in p['members'] if x['device_id']))
            self.assertTrue(all(x['config_entry_id'] is None for x in p['members'] if not x['device_id']))
            self.assertEqual([(x['name'],x['state']) for x in p['members'][-5:]],[('A Akku','100'),('Y Temperatur','21'),('Z Musik','paused'),('Z Thermostat','heat'),('B Kamera','idle')])
            self.assertTrue(f.unchanged())
    async def test_wrong_device_owner_subentry_or_composite_is_not_admitted(self):
        for mode in ('complete','partial'):
            for override in ({'config_entry_id':'foreign'},{'config_subentry_id':'unexpected'},{'is_composite_device':True}):
                with self.subTest(mode=mode,override=override),self.assertRaises(AssertionError):
                    await fixture(mode,override)
    async def test_exact_identity_audit_detects_equal_replacement_of_device_entry_state_or_registry(self):
        for kind in ('device','entry','state','entity'):
            f=await fixture();mapping,key=(f.devices.entries,'a'*32) if kind=='device' else (f.added,'f'*32) if kind=='entry' else (f.states.entries,f.temperature) if kind=='state' else (f.registry.entries,f.light)
            old=mapping[key];mapping[key]=copy.copy(old);self.assertFalse(f.unchanged(),kind);mapping[key]=old;self.assertTrue(f.unchanged())
    def test_exact_house_suffix_preserves_prior_brain_modes_and_existing_audit(self):
        vals={name:next(n.value for n in ast.walk(AST) if isinstance(n,ast.Assign) and [t.id for t in n.targets if isinstance(t,ast.Name)]==[name]) for name in ('house_overview','brain_mode')}
        mode=compile(ast.Expression(vals['house_overview']),'<mode>','eval');brain=compile(ast.Expression(vals['brain_mode']),'<brain>','eval')
        # Comprehension's separate scope uses globals, not locals.
        for args,expected in [(['--main-app','--brain-complete','--house-overview'],'complete'),(['--main-app','--brain-partial','--house-overview'],'partial'),(['--main-app','--brain-complete'],None),(['--main-app','--brain-partial'],None),(['--main-app','--house-overview'],None),(['--main-app','--brain-partial','--house-overview','--extra'],None)]:
            ns={'sys':SimpleNamespace(argv=['fixture',*args])};value=eval(mode,ns);self.assertEqual(value,expected);ns['house_overview']=value
            self.assertEqual(eval(brain,ns),expected or ('complete' if args==['--main-app','--brain-complete'] else 'partial' if args==['--main-app','--brain-partial'] else None))
        self.assertIn("if any(arg.startswith('--house-overview') for arg in sys.argv[1:]) and house_overview is None:raise ValueError",SOURCE)
        self.assertIn("assert len(recorded)==(14 if brain_mode=='partial' else 13)",SOURCE)
        self.assertIn("extra={'brain_roster_unchanged':True,'brain_states_unchanged':True}",SOURCE)
        self.assertIn("extra['house_order_unchanged']=True",SOURCE)
if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='--emit-receipt' and sys.argv[2] in ('complete','partial'):
        f=asyncio.run(fixture(sys.argv[2]));print(json.dumps({'area':f.area.id,'light':f.light,'temperature':f.temperature,'house_order':f.proof},ensure_ascii=False))
    else:unittest.main()

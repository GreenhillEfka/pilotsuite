"""Finite actual Hue fixture source guard only; no Home Assistant import or runtime."""
import ast
from pathlib import Path
from types import SimpleNamespace
import unittest

SOURCE=Path(__file__).with_name('app_direct_hue_scene_fixture.py').read_text()
TREE=ast.parse(SOURCE)
PREPARE=[n for n in TREE.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='prepare']
assert len(PREPARE)==1
def device_attribute(n,name):
    return isinstance(n,ast.Attribute) and isinstance(n.value,ast.Name) and n.value.id=='device' and n.attr==name
GUARD=[n for n in ast.walk(PREPARE[0]) if isinstance(n,ast.Assert) and any(device_attribute(v,'identifiers') for v in ast.walk(n.test))]
assert len(GUARD)==1
ACTUAL=compile(ast.Module(body=GUARD,type_ignores=[]),'<actual Hue DeviceEntry admission assertion>','exec')

class Device:
    # Model the official pinned Core 2026.12.3 reporter boundary: the
    # deprecated compatibility property on an ordinary DeviceEntry raises
    # for direct fixture code, whereas its singular fields are supported.
    def __init__(self,**delta):
        self.__dict__.update(identifiers={('hue','target-resource')},config_entry_id='fixture-entry',
                             config_subentry_id=None,is_composite_device=False,legacy_accesses=0)
        self.__dict__.update(delta)
    @property
    def config_entries(self):
        self.legacy_accesses+=1
        raise RuntimeError('Deprecated DeviceEntry.config_entries in direct fixture')

def actual_guard(device,entry='fixture-entry',dev='target-resource'):
    exec(ACTUAL,{'device':device,'entry':SimpleNamespace(entry_id=entry),'dev':dev})

class HueDeviceEntrySourceTests(unittest.TestCase):
    def test_exact_pinned_singular_owner_and_identity_without_deprecated_access(self):
        device=Device();actual_guard(device);self.assertEqual(device.legacy_accesses,0)

    def test_wrong_owner_subentry_composite_or_identifier_never_qualifies(self):
        for delta in (
            {'config_entry_id':'foreign-entry'},
            {'config_subentry_id':'foreign-subentry'},
            {'is_composite_device':True},
            {'is_composite_device':None},
            {'identifiers':{('hue','foreign-resource')}},
            {'identifiers':{('hue','target-resource'),('hue','foreign-resource')}},
        ):
            with self.subTest(delta=delta):
                device=Device(**delta)
                with self.assertRaises(AssertionError):actual_guard(device)
                self.assertEqual(device.legacy_accesses,0)
        device=Device()
        with self.assertRaises(AssertionError):actual_guard(device,entry='different-entry')
        self.assertEqual(device.legacy_accesses,0)

    def test_exact_actual_guard_has_no_deprecated_device_accessor(self):
        attrs={n.attr for n in ast.walk(GUARD[0]) if isinstance(n,ast.Attribute) and isinstance(n.value,ast.Name) and n.value.id=='device'}
        self.assertEqual(attrs,{'identifiers','config_entry_id','config_subentry_id','is_composite_device'})
        self.assertFalse(any(device_attribute(n,'config_entries') for n in ast.walk(PREPARE[0])))

class HueInitialSetupSourceTests(unittest.TestCase):
    def test_exact_canonical_config_entry_seed_preserves_raw_bridge_and_single_init(self):
        # Execute only the actual fixture's ConfigEntry constructor and
        # canonicalization statements, without importing or starting Core.
        # The spy represents the independently pinned aiohue 4.9.3
        # normalize_bridge_id contract; this is not a runtime test of aiohue.
        body=PREPARE[0].body
        def call_assignment(n,name):
            return isinstance(n,ast.Assign) and isinstance(n.value,ast.Call) and isinstance(n.value.func,ast.Name) and n.value.func.id==name
        constructors=[i for i,n in enumerate(body) if call_assignment(n,'ConfigEntry')]
        self.assertEqual(len(constructors),1)
        idx=constructors[0]
        self.assertGreaterEqual(idx,2)
        # Old fixture has no preceding canonicalization; execute its exact
        # constructor too, so the old raw unique_id fails independently.
        canonical=call_assignment(body[idx-2],'normalize_bridge_id')
        seed=body[idx-2:idx+1] if canonical else [body[idx]]
        calls=[]
        def normalizer(value):
            calls.append(value)
            self.assertEqual(value,'001788FFFE000001')
            return '001788000001'
        scope={'normalize_bridge_id':normalizer,'BRIDGE_ID':'001788FFFE000001',
               'HOST':'test.invalid','KEY':'synthetic','SOURCE_USER':'user',
               'MappingProxyType':lambda value:value,'ConfigEntry':lambda **kwargs:SimpleNamespace(**kwargs)}
        actual=compile(ast.Module(body=seed,type_ignores=[]),'<actual Hue ConfigEntry seed>','exec')
        exec(actual,scope)
        self.assertEqual(scope['entry'].unique_id,'001788000001')
        self.assertEqual(calls,['001788FFFE000001'])
        self.assertTrue(canonical)
        self.assertIsInstance(seed[1],ast.Assert)
        self.assertEqual(ast.unparse(seed[0].value),'normalize_bridge_id(BRIDGE_ID)')
        self.assertEqual(ast.unparse(seed[1].test),"bridge_entry_uid == '001788000001'")
        for value in ('001788FFFE000001','001788000002',None):
            bad=dict(scope)
            bad.pop('entry')
            bad['normalize_bridge_id']=lambda _raw,value=value:value
            with self.subTest(value=value),self.assertRaises(AssertionError):
                exec(actual,bad)
            self.assertNotIn('entry',bad)
        self.assertEqual(scope['entry'].data,{'host':'test.invalid','api_key':'synthetic','api_version':2})
        self.assertEqual(scope['entry'].source,'user')
        self.assertEqual(scope['BRIDGE_ID'],'001788FFFE000001')
        assertions={ast.unparse(n.test) for n in ast.walk(PREPARE[0]) if isinstance(n,ast.Assert)}
        self.assertIn('api.config.bridge_id == BRIDGE_ID',assertions)
        self.assertIn('entry.unique_id == bridge_entry_uid',assertions)
        self.assertIn('api.initialize.await_count == 1 and (not attempts) and (not completed)',assertions)
        self.assertIn('ctor.assert_called_once_with(HOST, KEY)',{ast.unparse(n) for n in ast.walk(PREPARE[0]) if isinstance(n,ast.Expr)})
        imports=[n for n in ast.walk(PREPARE[0]) if isinstance(n,ast.ImportFrom) and n.module=='aiohue.util']
        self.assertEqual(len(imports),1)
        self.assertEqual([(n.name,n.asname) for n in imports[0].names],[('normalize_bridge_id',None)])

    def test_device_setup_accepts_actual_frontend_dependencies_but_not_logbook(self):
        # Actual Core 2026.12.3 frontend manifest requires diagnostics and
        # search. Exercise the exact fixture statement, not an invented
        # teardown/action or permission grant. Neither absence nor read
        # permission for diagnostics may be inferred from this predicate.
        tree=ast.parse(Path(__file__).with_name('app_direct_core_fixture.py').read_text())
        rows=[n for n in ast.walk(tree) if isinstance(n,ast.If) and isinstance(n.test,ast.Name) and n.test.id=='device_hue'
              and any(isinstance(v,ast.Assert) and 'hass.config.components' in ast.unparse(v.test) for v in n.body)]
        self.assertEqual(len(rows),1)
        guards=[n for n in rows[0].body if isinstance(n,ast.Assert)]
        self.assertEqual(len(guards),1)
        actual=compile(ast.Module(body=guards,type_ignores=[]),'<actual Hue Device frontend dependency guard>','exec')
        def check(components):
            exec(actual,{'hass':SimpleNamespace(config=SimpleNamespace(components=components))})
        basis={'frontend','search','diagnostics'}
        check(basis|{'api','light'})
        for value in (basis-{'frontend'},basis-{'search'},basis-{'diagnostics'},basis|{'logbook'}):
            with self.subTest(value=value),self.assertRaises(AssertionError):
                check(value)

if __name__=='__main__':unittest.main()

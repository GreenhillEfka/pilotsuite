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

if __name__=='__main__':unittest.main()

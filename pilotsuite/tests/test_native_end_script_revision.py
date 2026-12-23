"""Synthetic content shape tests; genuine Core fixture separately tests dispatch."""
from pathlib import Path
import runpy
from types import SimpleNamespace
from unittest.mock import patch
import sys
import unittest

MODULE=runpy.run_path(str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native_end_script_revision.py'))
revision=MODULE['content_revision']
loaded_revision=MODULE['loaded_end_script_revision']


class NativeEndScriptRevision(unittest.TestCase):
    def test_exact_content_including_order_blueprint_and_fields(self):
        raw={'sequence':[{'action':'input_boolean.turn_off','target':{'entity_id':'input_boolean.fixture'}}],
             'variables':{'a':1,'b':'{{ a }}'},'mode':'single'}
        self.assertRegex(revision(raw,None),r'^[a-f0-9]{64}$')
        self.assertEqual(revision(raw,None),revision(raw.copy(),None))
        changed=dict(raw,sequence=[{'action':'input_boolean.turn_on','target':{'entity_id':'input_boolean.fixture'}}])
        self.assertNotEqual(revision(raw,None),revision(changed,None))
        self.assertNotEqual(revision(raw,None),revision(dict(raw,variables={'b':'{{ a }}','a':1}),None))
        self.assertNotEqual(revision(raw,None),revision(dict(raw,mode='restart'),None))
        self.assertNotEqual(revision(raw,{'use_blueprint':{'input':{'target':'one'}}}),
                            revision(raw,{'use_blueprint':{'input':{'target':'two'}}}))
        self.assertIsNotNone(revision({'sequence':{'event':'fixture_end'}},None))

    def test_missing_ambiguous_nonfinite_and_oversized_refused(self):
        for bad in (None, {}, {'sequence':[]}, {'sequence':{'value':float('nan')}},
                    {'sequence':[{1:'not-string'}]}, {'sequence':[object()]},
                    {'sequence':[{'value':'a'*270000}]}, {'sequence':[{'value':10**300}]}):
            with self.subTest(bad=type(bad)):self.assertIsNone(revision(bad,None))
        cyclic=[];cyclic.append(cyclic)
        self.assertIsNone(revision({'sequence':cyclic},None))
        self.assertIsNone(revision({'sequence':[{'event':'test'}]},object()))

    def test_exact_loaded_type_registry_identity_and_named_service(self):
        # Only the shape is synthetic; no substitute product authority.
        class FixtureScript:
            async def _service_handler(self,call):raise AssertionError("must not execute")
        entry=SimpleNamespace(entity_id='script.fixture',unique_id='fixture')
        obj=FixtureScript();obj.entity_id=entry.entity_id;obj.unique_id=entry.unique_id
        obj.available=True;obj.is_on=False;obj.raw_config={'sequence':[{'event':'fixture_end'}]}
        obj.raw_blueprint_inputs=None
        optional=object();registered=SimpleNamespace(job=SimpleNamespace(target=obj._service_handler),supports_response=optional)
        hass=SimpleNamespace(data={'script':SimpleNamespace(get_entity=lambda target:obj if target==entry.entity_id else None)},
                             services=SimpleNamespace(has_service=lambda d,s:(d,s)==('script','fixture'),
                                async_services_for_domain=lambda _: {'fixture':registered}))
        obj.hass=hass
        with patch.dict(sys.modules,{'homeassistant.const':SimpleNamespace(__version__='2026.12.3'),
                  'homeassistant.components.script.entity':SimpleNamespace(ScriptEntity=FixtureScript),
                  'homeassistant.core':SimpleNamespace(SupportsResponse=SimpleNamespace(OPTIONAL=optional))}):
            self.assertEqual(loaded_revision(hass,entry),revision(obj.raw_config,None))
            old=obj.raw_config;obj.raw_config={'sequence':[{'event':'changed'}]}
            self.assertNotEqual(loaded_revision(hass,entry),revision(old,None))
            obj.is_on=True;self.assertIsNone(loaded_revision(hass,entry));obj.is_on=False
            obj.available=False;self.assertIsNone(loaded_revision(hass,entry));obj.available=True
            registered.job.target=FixtureScript()._service_handler;self.assertIsNone(loaded_revision(hass,entry))
            registered.job.target=obj._service_handler
            entry.entity_id='script.renamed';self.assertIsNone(loaded_revision(hass,entry))
            entry.entity_id='script.fixture';obj.unique_id='other';self.assertIsNone(loaded_revision(hass,entry))
        with patch.dict(sys.modules,{'homeassistant.const':SimpleNamespace(__version__='2026.12.4'),
                  'homeassistant.components.script.entity':SimpleNamespace(ScriptEntity=FixtureScript),
                  'homeassistant.core':SimpleNamespace(SupportsResponse=SimpleNamespace(OPTIONAL=optional))}):
            self.assertIsNone(loaded_revision(hass,entry))

    def test_pinned_legacy_core_and_no_unreviewed_module_fallback(self):
        class FixtureScript:
            async def _service_handler(self,call):raise AssertionError("must not execute")
        class OtherScript(FixtureScript):pass
        entry=SimpleNamespace(entity_id='script.fixture',unique_id='fixture')
        obj=FixtureScript();obj.entity_id=entry.entity_id;obj.unique_id=entry.unique_id
        obj.available=True;obj.is_on=False;obj.raw_config={'sequence':[{'event':'fixture_end'}]}
        obj._blueprint_inputs=None
        optional=object();registered=SimpleNamespace(job=SimpleNamespace(target=obj._service_handler),supports_response=optional)
        hass=SimpleNamespace(data={'script':SimpleNamespace(get_entity=lambda target:obj)},
                             services=SimpleNamespace(has_service=lambda d,s:True,
                                async_services_for_domain=lambda _: {'fixture':registered}))
        obj.hass=hass
        for core in ('2026.9.3',):
            with self.subTest(core=core), patch.dict(sys.modules,{
                'homeassistant.const':SimpleNamespace(__version__=core),
                'homeassistant.components.script':SimpleNamespace(ScriptEntity=FixtureScript),
                'homeassistant.components.script.entity':None,
                'homeassistant.core':SimpleNamespace(SupportsResponse=SimpleNamespace(OPTIONAL=optional))}):
                self.assertEqual(loaded_revision(hass,entry),revision(obj.raw_config,None))
                obj._blueprint_inputs={'use_blueprint':{'input':{'delay':7}}}
                self.assertEqual(loaded_revision(hass,entry),revision(obj.raw_config,obj._blueprint_inputs))
                del obj._blueprint_inputs
                self.assertIsNone(loaded_revision(hass,entry));obj._blueprint_inputs=None
                sys.modules['homeassistant.components.script.entity']=SimpleNamespace(ScriptEntity=OtherScript)
                sys.modules['homeassistant.components.script']=None
                self.assertIsNone(loaded_revision(hass,entry))

        # December releases cannot silently fall back to the legacy class.
        for core in ('2026.12.2','2026.12.3'):
            with self.subTest(core=core), patch.dict(sys.modules,{
                'homeassistant.const':SimpleNamespace(__version__=core),
                'homeassistant.components.script':SimpleNamespace(ScriptEntity=FixtureScript),
                'homeassistant.components.script.entity':None,
                'homeassistant.core':SimpleNamespace(SupportsResponse=SimpleNamespace(OPTIONAL=optional))}):
                self.assertIsNone(loaded_revision(hass,entry))
                obj.raw_blueprint_inputs=None
                sys.modules['homeassistant.components.script.entity']=SimpleNamespace(ScriptEntity=FixtureScript)
                self.assertEqual(loaded_revision(hass,entry),revision(obj.raw_config,None))
                del obj.raw_blueprint_inputs
                self.assertIsNone(loaded_revision(hass,entry))

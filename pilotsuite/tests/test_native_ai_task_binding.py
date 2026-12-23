"""Scoped metadata persistence with a ConfigEntries test double; no providers."""
import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace as N
from unittest import TestCase
from unittest.mock import patch
from test_native_ai_task_catalog import fixture, catalogue, package

binding=importlib.import_module(package.__name__+'.native_ai_task_binding')


class FakeManager:
    def __init__(self):self.calls=[]
    def async_add_subentry(self,entry,row):
        self.calls.append('add');row.subentry_id='fixture-subentry';entry.subentries[row.subentry_id]=row;return True
    def async_update_subentry(self,entry,row,*,data):
        self.calls.append('update');row.data=data;return True


class BindingTests(TestCase):
    def setUp(self):
        self.manager=FakeManager();self.hass=N(config_entries=self.manager)
        self.entry=N(entry_id='workspace',subentries={},data={'kind':'native_workspace'},options={})
        self.actor=fixture()['actor'];self.candidate=catalogue.stock_candidate(**fixture());self.candidates=(self.candidate,)
        self.choices={'generate_data':self.candidate.identity.entity_id,'generate_image':None,'evaluate':None}
        module=ModuleType('homeassistant.config_entries');module.ConfigSubentry=lambda **kwargs:N(**kwargs)
        self.patch=patch.dict(sys.modules,{'homeassistant.config_entries':module});self.patch.start();self.addCleanup(self.patch.stop)

    def preview(self,choices=None):
        return binding.preview_binding(self.entry,self.actor,self.candidates,self.choices if choices is None else choices)|{'confirmed':True}

    def save(self,choices=None,expected=None):
        choices=self.choices if choices is None else choices
        expected=self.preview(choices) if expected is None else expected
        expected={k:v for k,v in expected.items() if k!='persistence_available'}
        return binding.save_binding(self.hass,self.entry,self.actor,self.candidates,choices,expected)

    def test_explicit_save_same_entry_readback_and_clear_only_own_record(self):
        self.assertEqual(self.manager.calls,[])
        old=self.preview();self.assertEqual(self.manager.calls,[])
        self.assertEqual(self.save(expected=old)['status'],'configuration_updated')
        self.assertEqual(self.entry.data,{'kind':'native_workspace'});self.assertEqual(self.entry.options,{})
        self.assertEqual(binding.public_binding(self.entry,self.actor,self.candidates)['saved'],self.choices)
        self.assertEqual(self.manager.calls,['add'])
        self.assertIsNone(self.save(expected=old),'stale expected binding cannot repeat save')
        self.assertEqual(self.manager.calls,['add'])
        other=fixture()['actor'];other.id='other-admin'
        self.assertEqual(binding.public_binding(self.entry,other,self.candidates)['saved'],binding.empty_choices())
        self.assertEqual(self.save(choices=binding.empty_choices())['saved'],binding.empty_choices())
        self.assertEqual(len(self.entry.subentries),1);self.assertEqual(self.manager.calls,['add','update'])

    def test_provider_revision_and_confirmation_change_cannot_write(self):
        old=self.preview()
        from datetime import timedelta
        args=fixture();args['entry'].modified_at+=timedelta(seconds=1)
        self.candidates=(catalogue.stock_candidate(**args),)
        self.assertIsNone(self.save(expected=old));self.assertEqual(self.manager.calls,[])
        self.assertIsNone(self.save(expected=self.preview()|{'confirmed':False}));self.assertEqual(self.manager.calls,[])
        self.assertEqual(self.save()['status'],'configuration_updated')
        self.assertEqual(binding.public_binding(self.entry,self.actor,())['stale'],['generate_data'])
        self.assertFalse(binding.public_binding(self.entry,self.actor,())['saved']['generate_data'])

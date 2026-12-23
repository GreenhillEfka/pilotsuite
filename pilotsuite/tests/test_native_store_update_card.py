"""Pure native update original-card proof, no HA service or host access."""
from copy import deepcopy
import importlib.util
from pathlib import Path
import sys
import types
import unittest

ROOT=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
PACKAGE='ps_native_store_fixture'
package=types.ModuleType(PACKAGE);package.__path__=[str(ROOT)]
sys.modules[PACKAGE]=package
spec=importlib.util.spec_from_file_location(PACKAGE+'.native_store_update_card',ROOT/'native_store_update_card.py')
module=importlib.util.module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)


class NativeStoreOriginalTests(unittest.TestCase):
    def setUp(self):
        self.key='update.renamed_fixture'
        self.rows=[dict(entity_id=self.key,platform='hassio',unique_id=module.APP_SLUG+'_version_latest',
                        registry_id='a'*32,hidden_by=None,disabled_by=None)]
        self.states={self.key:dict(state='on',attributes=dict(installed_version='0.1.0-alpha.136',latest_version='0.1.0-alpha.999',
                    supported_features=1|4|8|16,in_progress=False),reported='2026-12-23T09:00:00.123456+00:00',context='fixture-context')}
    def proof(self,**changes):
        options=dict(current_admin=True,can_control=lambda entity:entity==self.key,install_service=True,install_mask=1)
        options.update(changes)
        return module.project_store_original(self.rows,self.states,**options)
    def test_exact_renamed_original_read_only_projection(self):
        before=deepcopy((self.rows,self.states));proof=self.proof()
        self.assertEqual(proof,dict(schema=module.SCHEMA,entity=self.key,registry_id='a'*32,
            installed_version='0.1.0-alpha.136',latest_version='0.1.0-alpha.999',features=29,
            reported='2026-12-23T09:00:00.123456+00:00',context='fixture-context'))
        self.assertEqual(before,(self.rows,self.states))
    def test_never_promote_foreign_hidden_disabled_ambiguous_or_denied(self):
        for change in (dict(platform='template'),dict(unique_id='different_version_latest'),dict(hidden_by='user'),
                       dict(disabled_by='user'),dict(registry_id='bad')):
            with self.subTest(change=change):
                self.setUp();self.rows[0].update(change);self.assertIsNone(self.proof())
        self.setUp();self.rows.append(dict(self.rows[0],entity_id='update.other'));self.assertIsNone(self.proof())
        self.setUp();self.states.clear();self.assertIsNone(self.proof())
        self.setUp();self.assertIsNone(self.proof(current_admin=False));self.assertIsNone(self.proof(can_control=lambda _:False));self.assertIsNone(self.proof(install_service=False))
    def test_unavailable_stale_unsupported_or_update_in_progress(self):
        for change in (dict(in_progress=True),dict(in_progress=1),dict(in_progress=None),dict(supported_features=2),dict(supported_features=True),
                       dict(restored=True),dict(assumed_state=True),dict(latest_version='0.1.0-alpha.136')):
            with self.subTest(change=change):
                self.setUp();self.states[self.key]['attributes'].update(change);self.assertIsNone(self.proof())
        for change in (dict(state='off'),dict(state='unavailable'),dict(context=''),dict(reported='not-a-date')):
            with self.subTest(change=change):
                self.setUp();self.states[self.key].update(change);self.assertIsNone(self.proof())

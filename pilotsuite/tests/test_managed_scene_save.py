from dataclasses import replace
import importlib
from pathlib import Path
import sys
import tempfile
import types
import unittest

package=types.ModuleType("ps_save_scene_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components"/"pilotsuite_single_action")]
sys.modules[package.__name__]=package
save=importlib.import_module(package.__name__+".managed_scene_save")


class SceneSaveTest(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store=save.ManagedSceneStore(Path(temp.name))
        self.existing=save.Preview("operator","session","zone","config_1",{
            "light.a":save.ScopeBinding("registry_a","binding_1"),
            "light.b":save.ScopeBinding("registry_b","binding_2"),
        },{
            "light.a":{"state":"off"},
            "light.b":{"state":"on","color_mode":"brightness","brightness":40},
        })

    def attempt(self,**changes):
        args=dict(presented=self.existing,current=self.existing,name="Abend",
                  selected=["light.a"],confirmed=True,currently_authorized=True)
        return save.save_confirmed_scene(self.store,**(args|changes))

    def test_exact_selected_create_preserves_explicit_off_and_stable_id(self):
        record=self.attempt()
        self.assertEqual(record.targets,{"registry_a":{"last_entity":"light.a","state":{"state":"off"}}})
        self.assertEqual(self.store.list(),(record,))

    def test_identity_auth_confirmation_and_selected_state(self):
        for changes, reason in [
            ({"confirmed":False},"confirmation_required"),
            ({"currently_authorized":False},"unauthorized"),
            ({"current":replace(self.existing,session="another")},"identity_changed"),
            ({"current":replace(self.existing,targets={**self.existing.targets,
                            "light.a":{"state":"on","color_mode":"onoff"}})},"preview_changed"),
            ({"selected":["light.foreign"]},"invalid_selection"),
        ]:
            with self.subTest(reason=reason), self.assertRaisesRegex(save.SaveRefused,reason):
                self.attempt(**changes)
        self.assertEqual(self.store.list(),())

    def test_unselected_binding_revisions_and_complete_scope_must_still_match(self):
        for current in [
            replace(self.existing,config_revision="config_2"),
            replace(self.existing,bindings={**self.existing.bindings,
                    "light.b":save.ScopeBinding("registry_other","binding_2")}),
            replace(self.existing,bindings={**self.existing.bindings,
                    "light.b":save.ScopeBinding("registry_b","binding_changed")}),
            replace(self.existing,bindings={"light.a":self.existing.bindings["light.a"]},
                    targets={"light.a":self.existing.targets["light.a"]}),
        ]:
            with self.assertRaisesRegex(save.SaveRefused,"scope_changed"):
                self.attempt(current=current)
        self.assertEqual(self.store.list(),())

    def test_unselected_state_change_does_not_replace_selected_snapshot(self):
        now=replace(self.existing,targets={**self.existing.targets,"light.b":{"state":"off"}})
        self.assertEqual(self.attempt(current=now).targets["registry_a"]["state"],{"state":"off"})

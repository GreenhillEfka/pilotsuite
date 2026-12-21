import importlib
from pathlib import Path
import sys
import types
from tempfile import TemporaryDirectory
import unittest

package=types.ModuleType("ps_scene_staging_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components/pilotsuite_single_action")]
sys.modules[package.__name__]=package
staging=importlib.import_module(package.__name__+".scene_save_staging")
backup=importlib.import_module(package.__name__+".scene_config_backup").backup_existing_scenes


class SceneSaveStagingTest(unittest.TestCase):
    def setUp(self):
        self.target={"light.test":{"state":"off"}}
        self.intent=staging.Intent("owner","work",self.target,True)
        self.now=staging.Current("owner","work",True,{"light.test"},self.target)

    def test_denies_permission_changed_scope_and_freshness(self):
        for who, zone, admin, scope, state, reason in [
            ("other","work",True,{"light.test"},self.target,"unauthorized"),
            ("owner","other",True,{"light.test"},self.target,"unauthorized"),
            ("owner","work",False,{"light.test"},self.target,"unauthorized"),
            ("owner","work",True,{"light.outside"},self.target,"out_of_scope"),
            ("owner","work",True,{"light.test"},{"light.test":{"state":"on"}},"preview_changed"),
        ]:
            with self.subTest(reason=reason):
                current=staging.Current(who,zone,admin,scope,state)
                self.assertEqual(staging.stage_native_scene_save(self.intent,current),reason)

    def test_verified_actual_backup_cannot_enable_stock_editor(self):
        with TemporaryDirectory() as folder:
            scene=Path(folder)/"scenes.yaml"
            scene.write_text("[]\n")
            copy=backup(folder)
            self.assertEqual(copy.status,"verified")
            self.assertEqual((Path(folder)/copy.filename).read_text(),"[]\n")
            self.assertEqual(staging.stage_native_scene_save(self.intent,self.now,copy),
                             "native_conditional_write_unavailable")
            # An external edit between the successful backup and a theoretical
            # POST would escape a two-request preflight. There is no POST path.
            scene.write_text("- id: external\n  name: External edit\n")
            self.assertEqual(staging.stage_native_scene_save(self.intent,self.now,copy),
                             "native_conditional_write_unavailable")
            self.assertEqual(scene.read_text(),"- id: external\n  name: External edit\n")
            self.assertEqual((Path(folder)/copy.filename).read_text(),"[]\n")

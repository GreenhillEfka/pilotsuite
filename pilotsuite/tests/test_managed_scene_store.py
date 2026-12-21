import importlib
from pathlib import Path
import sqlite3
import sys
import tempfile
import types
import unittest

package=types.ModuleType("ps_managed_store_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components"/"pilotsuite_single_action")]
sys.modules[package.__name__]=package
store=importlib.import_module(package.__name__+".managed_scene_store")


class ManagedSceneTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory=Path(tmp.name)
        self.binding={"light.test":"registry_ab"}
        self.scene={"light.test":{"state":"off"}}

    def test_persistent_distinct_identity_same_display_name(self):
        first=store.ManagedSceneStore(self.directory)
        a=first.add("work","Lieblingslicht",self.scene,self.binding)
        b=first.add("work","Lieblingslicht",self.scene,self.binding)
        self.assertNotEqual(a.native_unique_id,b.native_unique_id)
        new_instance=store.ManagedSceneStore(self.directory)
        self.assertEqual(new_instance.list(),tuple(sorted((a,b),key=lambda row:row.uid)))
        self.assertEqual(a.targets,{"registry_ab":{"last_entity":"light.test","state":{"state":"off"}}})
        self.assertEqual((self.directory/store.DATABASE).stat().st_mode&0o777,0o600)

    def test_collisions_dont_replace_and_out_of_scope_not_persisted(self):
        fixture=store.ManagedSceneStore(self.directory)
        a=fixture.add("work","Name",self.scene,self.binding)
        with self.assertRaises(sqlite3.IntegrityError):
            fixture.add("work","Different",self.scene,self.binding,uid=a.uid)
        with self.assertRaisesRegex(ValueError,"invalid_scope"):
            fixture.add("work","Name",self.scene,{})
        with self.assertRaisesRegex(ValueError,"invalid_scene_state"):
            fixture.add("work","Name",{"light.test":{"state":"off","brightness":8}},self.binding)
        self.assertEqual(fixture.list(),(a,))

    def test_existing_unowned_file_and_symlink_are_not_repurposed(self):
        existing=self.directory/store.DATABASE
        other=self.directory/"other"
        other.write_text("owner")
        existing.symlink_to(other)
        with self.assertRaisesRegex(ValueError,"invalid_storage_file"):
            store.ManagedSceneStore(self.directory).list()
        self.assertEqual(other.read_text(),"owner")

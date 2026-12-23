import importlib
from contextlib import closing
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

    def test_recovery_read_snapshot_never_creates_or_migrates(self):
        fixture=store.ManagedSceneStore(self.directory)
        self.assertEqual(fixture.read_recovery_snapshot(),())
        self.assertFalse(fixture.path.exists())
        fixture.add("work","Name",self.scene,self.binding)
        before=fixture.path.read_bytes()
        self.assertEqual(fixture.read_recovery_snapshot(),())
        self.assertEqual(fixture.path.read_bytes(),before)
        with closing(sqlite3.connect(fixture.path)) as con:self.assertEqual(con.execute("PRAGMA user_version").fetchone()[0],1)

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

    def test_revision_cas_persists_identity_and_rejects_stale_aba(self):
        fixture=store.ManagedSceneStore(self.directory)
        a=fixture.add("work","Name",self.scene,self.binding)
        b=fixture.add("work","Other",self.scene,self.binding)
        edit=fixture.replace_owned_revision(a,"New",self.scene,self.binding)
        self.assertEqual(edit.uid,a.uid)
        self.assertEqual(edit.revision,2)
        back=fixture.replace_owned_revision(edit,"Name",self.scene,self.binding)
        self.assertEqual(back.revision,3)
        with self.assertRaisesRegex(ValueError,"revision_conflict"):
            fixture.replace_owned_revision(a,"Stale",self.scene,self.binding)
        self.assertEqual(fixture.list(),tuple(sorted((back,b),key=lambda x:x.uid)))
        c=fixture.add("work","Later",self.scene,self.binding)
        self.assertEqual(c.revision,1)

    def test_revision_denies_foreign_uid_target_or_zone(self):
        from dataclasses import replace
        fixture=store.ManagedSceneStore(self.directory)
        a=fixture.add("work","Name",self.scene,self.binding)
        for expected in (replace(a,uid="pilotsuite_"+"0"*32),replace(a,zone="foreign")):
            with self.assertRaisesRegex(ValueError,"revision_conflict"):
                fixture.replace_owned_revision(expected,"New",self.scene,self.binding)
        with self.assertRaisesRegex(ValueError,"target_set_changed"):
            fixture.replace_owned_revision(a,"New",self.scene,{"light.test":"foreign"})
        self.assertEqual(fixture.list(),(a,))

    def test_durable_journal_requires_exact_operation_and_survives_reopen(self):
        from dataclasses import replace
        fixture=store.ManagedSceneStore(self.directory)
        old=fixture.add("work","Name",self.scene,self.binding)
        new=replace(old,name="Edited",revision=2)
        journal=fixture.begin_recovery(old=old,new=new,entry="entry",operation="a"*32,
            actor="owner",scope="b"*64,registry="scene_id",entity="scene.fixture",labels={"label"})
        reopened=store.ManagedSceneStore(self.directory)
        self.assertEqual(reopened.recovery_records(),(journal,))
        self.assertEqual(reopened.list(),(old,))
        before=reopened.path.read_bytes()
        self.assertEqual(reopened.read_recovery_snapshot(),((journal,old),))
        self.assertEqual(reopened.path.read_bytes(),before)
        for operation in (None,"c"*32):
            with self.assertRaisesRegex(ValueError,"revision_recovery_required"):
                reopened.replace_owned_revision(old,"Edited",self.scene,self.binding,operation=operation)
        with self.assertRaisesRegex(ValueError,"revision_conflict"):
            reopened.clear_recovery(journal,new)
        self.assertEqual(reopened.replace_owned_revision(old,"Edited",self.scene,self.binding,operation="a"*32),new)
        self.assertEqual(reopened.recovery_records(),(journal,))
        self.assertEqual(reopened.list(),(new,))
        before=reopened.path.read_bytes()
        self.assertEqual(reopened.read_recovery_snapshot(),((journal,new),))
        self.assertEqual(reopened.path.read_bytes(),before)
        reopened.clear_recovery(journal,new)
        self.assertEqual(reopened.recovery_records(),())
        self.assertEqual(reopened.list(),(new,))

    def test_durable_before_commit_recovery_keeps_original(self):
        from dataclasses import replace
        fixture=store.ManagedSceneStore(self.directory)
        old=fixture.add("work","Name",self.scene,self.binding)
        new=replace(old,name="Edited",revision=2)
        journal=fixture.begin_recovery(old=old,new=new,entry="entry",operation="a"*32,
            actor="owner",scope="b"*64,registry="scene_id",entity="scene.fixture",labels=set())
        reopened=store.ManagedSceneStore(self.directory)
        reopened.clear_recovery(journal,old)
        self.assertEqual(reopened.list(),(old,))
        self.assertEqual(reopened.recovery_records(),())

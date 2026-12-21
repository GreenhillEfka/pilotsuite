import importlib
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import types
import unittest
from unittest.mock import patch

package=types.ModuleType("ps_scene_create_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components/pilotsuite_single_action")]
sys.modules[package.__name__]=package
scene=importlib.import_module(package.__name__+".scene_create_only")
_ID="pilotsuite_"+"a"*32


class CreateOnlyTest(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.folder=self.root/scene.FOLDER
        self.target=self.folder/(_ID+".yaml")

    def create(self, **changes):
        args=dict(scene_id=_ID,name="Spät",entities={"light.desk":{"state":"off"}},scope={"light.desk"})
        return scene.create_native_scene_file(self.root,**(args|changes))

    def test_exact_native_list_preserves_all_existing_files(self):
        self.folder.mkdir()
        (self.folder/"existing.yaml").write_bytes(b"# preserve\n[]\n")
        (self.root/"scenes.yaml").write_bytes(b"# main\n[]\n")
        self.assertEqual(self.create().status,"written")
        self.assertEqual(json.loads(self.target.read_bytes()),
                         [{"id":_ID,"name":"Spät","entities":{"light.desk":{"state":"off"}}}])
        self.assertEqual(self.create(name="different").status,"id_in_use")
        self.assertEqual(json.loads(self.target.read_bytes())[0]["name"],"Spät")
        self.assertEqual((self.folder/"existing.yaml").read_bytes(),b"# preserve\n[]\n")
        self.assertEqual((self.root/"scenes.yaml").read_bytes(),b"# main\n[]\n")
        self.assertEqual(len(list(self.folder.iterdir())),2)

    def test_unenrolled_or_symlink_never_writes(self):
        self.assertEqual(self.create().status,"unavailable")
        other=self.root/"other"
        other.mkdir()
        self.folder.symlink_to(other,target_is_directory=True)
        self.assertEqual(self.create().status,"unavailable")
        self.assertEqual(list(other.iterdir()),[])

    def test_target_symlink_not_replaced_and_bounds(self):
        self.folder.mkdir()
        other=self.root/"other"
        other.write_text("unchanged")
        self.target.symlink_to(other)
        self.assertEqual(self.create().status,"id_in_use")
        self.assertTrue(self.target.is_symlink())
        self.assertEqual(other.read_text(),"unchanged")
        for kwargs in ({"scene_id":"../scenes"},{"name":"x"*121},{"scope":set()},
                       {"entities":{"light.desk":{"state":"off","brightness":88}}}):
            self.assertEqual(self.create(**kwargs).status,"invalid")
        self.assertEqual(list(self.folder.iterdir()),[self.target])

    def test_prelink_failure_cleans_stage_postlink_failure_keeps_file(self):
        self.folder.mkdir()
        with patch("os.link",side_effect=OSError):
            self.assertEqual(self.create().status,"unavailable")
        self.assertEqual(list(self.folder.iterdir()),[])
        fsync=os.fsync
        calls=[]
        def delayed_error(fd):
            calls.append(fd)
            if len(calls)==2:
                raise OSError("directory flush")
            fsync(fd)
        with patch("os.fsync",side_effect=delayed_error):
            self.assertEqual(self.create().status,"written_unconfirmed")
        self.assertTrue(self.target.is_file())
        self.assertEqual(list(self.folder.iterdir()),[self.target])

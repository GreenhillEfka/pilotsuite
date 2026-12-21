from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

mod=run_path(str(Path(__file__).resolve().parents[2] /
                  'custom_components/pilotsuite_single_action/scene_config_backup.py'))
copy=mod['backup_existing_scenes']


class SceneBackupTest(unittest.TestCase):
    def test_exact_private_copy_no_overwrite(self):
        with TemporaryDirectory() as folder:
            root=Path(folder)
            source=root/'scenes.yaml'
            source.write_bytes(b'- id: original\n')
            one,two=copy(folder),copy(folder)
            self.assertEqual((one.status,two.status),('verified','verified'))
            self.assertNotEqual(one.filename,two.filename)
            self.assertEqual((root/one.filename).read_bytes(),source.read_bytes())
            self.assertEqual((root/one.filename).stat().st_mode & 0o777,0o600)

    def test_missing_and_link_are_never_followed(self):
        with TemporaryDirectory() as folder:
            root=Path(folder)
            self.assertEqual(copy(root).status,'missing')
            (root/'another').write_text('private')
            (root/'scenes.yaml').symlink_to(root/'another')
            self.assertEqual(copy(root).status,'unavailable')
            self.assertEqual(sorted(x.name for x in root.iterdir()),['another','scenes.yaml'])

    def test_existing_backup_collision_leaves_original_and_backup(self):
        with TemporaryDirectory() as folder:
            root=Path(folder)
            (root/'scenes.yaml').write_text('current')
            previous=root/'scenes.yaml.same.bak'
            previous.write_text('prior')
            with patch('secrets.token_hex',return_value='same'):
                self.assertEqual(copy(root).status,'unavailable')
            self.assertEqual(previous.read_text(),'prior')
            self.assertEqual((root/'scenes.yaml').read_text(),'current')

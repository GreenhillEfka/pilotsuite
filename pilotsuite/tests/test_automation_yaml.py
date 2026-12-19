from pathlib import Path
from importlib.util import find_spec
from runpy import run_path
import tempfile
import unittest

yaml_available=find_spec('yaml') is not None
module=run_path(str(Path(__file__).resolve().parents[2] /
                    'custom_components/pilotsuite_single_action/automation_yaml.py')) if yaml_available else {}


@unittest.skipUnless(yaml_available, "YAML parser tests run in Home Assistant’s pinned environment")
class AutomationYaml(unittest.TestCase):
    def test_only_one_automation_and_untrusted_yaml_is_rejected(self):
        parse=module['parse_draft']
        source="id: 'demo'\nalias: One\ntriggers: []\nactions: []\n"
        self.assertEqual(parse(source,'demo')['alias'],'One')
        for bad in (source+'alias: Two',source.replace("'demo'","'another'"),
                    'alias: [','- alias: list entry','alias: !include private.yaml',
                    'alias: &x string\nother: *x','alias: "One"\n---\nalias: "Two"'):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                parse(bad,'demo')

    def test_revision_diff_and_private_nonoverwriting_backup(self):
        one=module['one_existing']
        original={'id':'demo','alias':'Old','triggers':[],'actions':[]}
        self.assertIs(one([original,{'id':'neighbor'}],'demo'),original)
        self.assertIsNone(one([original,{}],'demo'))
        self.assertIsNone(one([original,{'id':'demo'}],'demo'))
        edited={**original,'alias':'New'}
        self.assertNotEqual(module['revision'](original),module['revision'](edited))
        self.assertIn('+alias: New',module['difference'](original,edited))
        with tempfile.TemporaryDirectory() as temp:
            module['save_rollback'](temp,original)
            module['save_rollback'](temp,edited)
            backups=list((Path(temp)/'.storage'/'pilotsuite-automation-backups').glob('*.bak'))
            self.assertEqual(len(backups),2)
            self.assertTrue(all(path.stat().st_mode & 0o777 == 0o600 for path in backups))
            self.assertTrue(any('alias: Old' in path.read_text() for path in backups))

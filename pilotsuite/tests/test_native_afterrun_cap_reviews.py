import importlib
import unittest

from test_afterrun_review import package

m = importlib.import_module(package.__name__ + '.native_afterrun_cap_reviews')


class CapReviewsTest(unittest.TestCase):
    def test_only_exact_local_scope_document_is_loaded(self):
        scoped = dict(
            model=m.MODEL, scope=['binary_sensor.demo_zone', 'automation.demo', 'input_number.cap',
                                 'action/0/choose/6/sequence/0'],
            helpers=dict(baseline='input_number.base', maximum='input_number.cap',
                         occupied_step_minutes='input_number.step', extra_per_step='input_number.extra'),
            source='binary_sensor.presence', timer='timer.afterrun', usage_timer='timer.usage',
            latch='input_boolean.latch', recorder_guards=['input_boolean.override'],
            native_rule_id='fixture', config={}, duration_data={},
            macro_file='demo.jinja', macro_name='demo', macro_sha256='0' * 64,
        )
        self.assertEqual(m.reviewed_scopes({'reviews': [scoped]})[0]['scope'], tuple(scoped['scope']))
        for bad in (None, {}, {'reviews': [scoped, scoped]}, {'reviews': [dict(scoped, recorder_guards=[])]},
                    {'reviews': [dict(scoped, arbitrary='light.demo')]},
                    {'reviews': [dict(scoped, recorder_guards=['light.demo'])]}):
            self.assertEqual(m.reviewed_scopes(bad), ())

    def test_bad_file_and_symlink_are_ignored_and_not_changed(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as directory:
            path = Path(directory) / m.STORAGE_KEY
            self.assertEqual(m._read_local_review_file(path), ())
            self.assertFalse(path.exists())
            path.write_bytes(b'broken {')
            self.assertEqual(m._read_local_review_file(path), ())
            self.assertEqual(path.read_bytes(), b'broken {')
            self.assertEqual(list(path.parent.iterdir()), [path])
            link = path.with_name('symlink')
            link.symlink_to(path)
            self.assertEqual(m._read_local_review_file(link), ())
            self.assertTrue(link.is_symlink())

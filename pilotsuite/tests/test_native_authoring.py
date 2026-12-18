import unittest
from dataclasses import replace

from pilotsuite.core.native_authoring import Definition, NativeDraftBlocked, basis, preview, exact_fixture_rollback

KEY = b'fixture-secret-key' * 2


class DraftTests(unittest.TestCase):
    def fixtures(self):
        for domain, raw in (
            ('automation', b'{"id":"a","alias":"old","actions":[{"data":{"secret":"never-export"}}]}'),
            ('automation', b'{"id":"a","alias":"old","action":{"data":{"secret":"never-export"}}}'),
            ('script', b'{"alias":"old","sequence":[{"data":{"secret":"never-export"}}]}'),
        ):
            yield Definition('i', domain, domain+'.example', 'registry', 'a', 'a', 'native_editor', True, raw)

    def test_preview_keeps_raw_configuration_and_values_private(self):
        for source in self.fixtures():
            token = basis(source, KEY)
            receipt = preview(source, KEY, token, {'alias':'new-name'})
            self.assertEqual(receipt['operations'], [{'field':'alias','operation':'replace'}])
            self.assertFalse(receipt['apply_supported'])
            for value in ('never-export','old','new-name'):
                self.assertNotIn(value, repr(receipt))
            self.assertNotIn('never-export', repr(source))
            self.assertNotEqual(receipt['draft'], preview(source, KEY, token, {'alias':'other'})['draft'])
            self.assertEqual(preview(source, KEY, token, {'alias':'old'})['operations'], [])

    def test_scope_and_conflicts_fail_closed(self):
        for source in self.fixtures():
            token = basis(source, KEY)
            for altered in (replace(source, raw=source.raw+b' '), replace(source, registry_id='replacement'),
                            replace(source, instance='different'), replace(source, complete=False),
                            replace(source, raw=source.raw[:-3]), replace(source, raw=b' '*131073),
                            replace(source, source_key='other'), replace(source, source_class='unknown'),
                            replace(source, raw=b'{"id":"a","id":"a","actions":[]}'),
                            replace(source, raw=b'{"id":"a","action":[],"actions":[]}')):
                with self.assertRaises(NativeDraftBlocked):
                    preview(altered, KEY, token, {'alias':'new'})
            for changes in ({'actions':[]}, {'sequence':[]}, {'alias':'bad\nname'}):
                with self.assertRaises(NativeDraftBlocked):
                    preview(source, KEY, token, changes)

    def test_rollback_eligibility_requires_exact_applied_revision(self):
        for before in self.fixtures():
            applied = replace(before, raw=before.raw.replace(b'"old"', b'"new"'))
            self.assertTrue(exact_fixture_rollback(before, applied, applied, KEY))
            self.assertFalse(exact_fixture_rollback(before, applied, replace(applied, raw=applied.raw+b' '), KEY))
            self.assertFalse(exact_fixture_rollback(replace(before, entity_id=before.domain+'.other'), applied, applied, KEY))
            self.assertFalse(exact_fixture_rollback(applied, applied, applied, KEY))

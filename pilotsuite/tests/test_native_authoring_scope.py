from dataclasses import replace
from pilotsuite.core.native_authoring import Definition, NativeDraftBlocked, preview
from pilotsuite.core.native_authoring_scope import inventory
import unittest

K = b'fixture' * 8

class Tests(unittest.TestCase):
    def source(self, domain, body, source_class='native_editor'):
        return Definition('ha',domain,domain+'.example','registry','id','id',source_class,True,body)

    def test_native_domains_are_bounded_and_keep_values_private(self):
        for domain, body in (
            ('automation', b'{"id":"id","action":[{"action":"notify.outside_name","target":{"entity_id":["light.zone", "light.external"]},"data":{"message":"private-value"}}]}'),
            ('script', b'{"sequence":[{"service":"notify.outside_name","target":{"entity_id":["light.zone", "light.external"]},"data":{"message":"private-value"}}]}'),
            ('scene', b'{"entities":{"light.zone":{"state":"on","effect":"private-value"},"light.external":"off"}}'),
        ):
            s=self.source(domain,body)
            receipt=inventory(s,K,{s.entity_id,'light.zone'})
            self.assertFalse(receipt['execution_allowed'])
            self.assertFalse(receipt['apply_supported'])
            self.assertEqual(receipt['scope']['known_zone_references'],['light.zone'])
            self.assertEqual(receipt['scope']['outside_or_unassigned_references'],1)
            for hidden in ('private-value','notify.outside_name','light.external'):
                self.assertNotIn(hidden,repr(receipt))
            if domain != 'scene':
                self.assertTrue(preview(s,K,receipt['preview_revision'],{'alias':'new'})['operations'])
            else:
                self.assertIsNone(receipt['preview_revision'])

    def test_fail_closed_and_no_native_edit_preview_for_files(self):
        s=self.source('script',b'{"sequence":[]}')
        for cls in ('file','synthetic','unknown','blueprint'):
            row=inventory(replace(s,source_class=cls),K,{s.entity_id})
            self.assertEqual(row['source_class'],cls)
            self.assertIsNone(row['preview_revision'])
        self.assertIsNone(inventory(replace(s,complete=False),K,{s.entity_id})['scope'])
        self.assertEqual(inventory(replace(s,raw=b'{"sequence":[],"use_blueprint":{}}'),K,{s.entity_id})['source_class'],'blueprint')
        self.assertIsNone(inventory(replace(s,source_key='other'),K,{s.entity_id})['scope'])
        with self.assertRaisesRegex(NativeDraftBlocked,'out_of_zone'):
            inventory(s,K,{'light.zone'})

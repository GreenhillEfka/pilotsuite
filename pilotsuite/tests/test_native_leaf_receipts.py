import importlib.util
from pathlib import Path
import sys
import unittest

path=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/leaf_receipts.py'
spec=importlib.util.spec_from_file_location('pilotsuite_test_leaf_receipts',path)
module=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=module
spec.loader.exec_module(module)
R=module.Reading
A,B='light.a','light.b'
CTX='fixture-context-01'


class LeafReceiptTests(unittest.TestCase):
    def outcomes(self, desired, before, after, *, at=20, settled=True):
        return [r['status'] for r in module.leaf_receipts((A,B),desired,before,after,
            dispatch_context=CTX,dispatched_at=10,read_at=at,settled=settled)]

    def test_partial_on_and_unavailable_off(self):
        self.assertEqual(self.outcomes('on',{A:R(A,'off',9),B:R(B,'off',9)},
            {A:R(A,'on',11,CTX),B:R(B,'off',9)}),['confirmed','mismatch'])
        self.assertEqual(self.outcomes('off',{A:R(A,'on',9),B:R(B,'on',9)},
            {A:R(A,'off',11,CTX),B:R(B,'unavailable',11)}),['confirmed','unknown'])

    def test_context_prior_state_and_read_time(self):
        before={A:R(A,'on',9),B:R(B,'off',9)}
        read={A:R(A,'on',9),B:R(B,'on',11,'manually-changed')}
        self.assertEqual(self.outcomes('on',before,read),['already_at_target','unknown'])
        self.assertEqual(self.outcomes('on',before,read,at=9),['unknown','unknown'])
        self.assertEqual(self.outcomes('on',before,read,settled=False),['submitted','submitted'])

    def test_aggregate_or_restored_read_is_not_a_leaf(self):
        self.assertEqual(self.outcomes('on',{A:R(A,'off',9),B:R(B,'off',9)},
            {A:R('light.group','on',11,CTX),B:R(B,'on',11,CTX,False)}),['unknown','unknown'])

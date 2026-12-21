import importlib.util
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace as N

path=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/manual_light_witnesses.py'
spec=importlib.util.spec_from_file_location('fixture_manual_witness',path)
module=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=module
spec.loader.exec_module(module)
NOW=datetime(2026,12,21,7,tzinfo=timezone.utc)
LAMP='light.desk'


class ManualWitnessTests(unittest.TestCase):
    def setUp(self):
        self.log=module.ManualLightWitnesses()

    def record(self, **kw):
        args={'actor':'a','zone':'work','entity':LAMP,'started':NOW,
              'context':N(id='ctx-1',user_id='a',parent_id=None)}
        return self.log.record_submitted(**dict(args,**kw))

    def read(self, **kw):
        args={'actor':'a','zone':'work','allowed_lights':frozenset({LAMP}),
              'start':NOW,'end':NOW+timedelta(minutes=10)}
        return self.log.scoped_rows(**dict(args,**kw))

    def test_exact_identity_with_no_actor_disclosure(self):
        self.assertTrue(self.record())
        self.assertEqual(self.read(),({'at':NOW.isoformat(),'entity':LAMP,'context_id':'ctx-1','origin':'manual'},))
        for binding in [{'actor':'other'},{'zone':'other'},{'allowed_lights':frozenset()},
                        {'end':NOW+timedelta(minutes=31)},{'start':NOW+timedelta(seconds=1)}]:
            with self.subTest(binding=binding):
                self.assertEqual(self.read(**binding),())

    def test_inherited_or_wrong_actor_context_is_not_manual(self):
        for ctx in (N(id='ctx',user_id='a',parent_id='automation'),
                    N(id='ctx',user_id='other',parent_id=None), N(id='ctx',user_id='a'),
                    N(id='?',user_id='a',parent_id=None)):
            with self.subTest(ctx=ctx):
                self.assertFalse(self.record(context=ctx))
        self.assertFalse(self.record(entity='switch.desk'))
        self.assertEqual(self.read(),())

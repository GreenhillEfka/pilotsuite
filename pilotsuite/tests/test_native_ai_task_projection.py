"""Pure schema projection checks, no HA/provider dependency."""
import unittest
from test_native_ai_task_catalog import package
import importlib

projection=importlib.import_module(package.__name__+'.native_ai_task_projection')


class NativeProjection(unittest.TestCase):
    def test_exact_closed_flat_schema(self):
        document={"type":"object","properties":{"label":{"type":"string"},"score":{"type":"number"}},
                  "required":["label","score"],"additionalProperties":False}
        self.assertEqual([(f.name,f.kind) for f in projection.strict_fields(document)],
                         [("label","string"),("score","number")])
        for invalid in [document|{"additionalProperties":True},document|{"required":["label"]},
                        document|{"properties":{"label":{"type":"string","enum":["a"]},"score":{"type":"number"}}},
                        document|{"properties":{"label":{"type":"array"},"score":{"type":"number"}}},
                        document|{"required":["label","label"]},document|{"description":"unsupported"}]:
            with self.assertRaises(projection.TaskUnavailable):
                projection.strict_fields(invalid)

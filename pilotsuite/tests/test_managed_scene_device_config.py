"""Device action is literal, scoped, and not a legacy call-service grant."""
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest

spec=importlib.util.spec_from_file_location("device_scene_fixture",Path(__file__).resolve().parents[2]/
    "custom_components/pilotsuite_single_action/managed_scene_device_config.py")
config=importlib.util.module_from_spec(spec)
spec.loader.exec_module(config)


class ManagedDeviceConfigTest(unittest.TestCase):
    def test_device_action_shape_and_non_equivalence(self):
        uid="pilotsuite_"+"a"*32
        device="b"*32
        row={"domain":config.DOMAIN,"type":config.ACTION_TYPE,"device_id":device,"scene_uid":uid}
        self.assertEqual(config.exact_device_scene_step({"actions":[row]},0,uid,device),row)
        self.assertIsNone(config.exact_device_scene_step({"actions":[row]},0,uid,"c"*32))
        for bad in ({"action":"scene.turn_on","target":{"entity_id":"scene.fixture"}},
                    row|{"target":{"entity_id":"scene.fixture"}},row|{"scene_uid":"{{ something }}"},
                    row|{"type":"generic"},row|{"device_id":"foreign"},
                    {"choose":[{"sequence":[row]}]}):
            self.assertIsNone(config.exact_device_scene_step({"actions":[bad]},0,uid,device))
        self.assertIsNone(config.exact_device_scene_step({"use_blueprint":{},"actions":[row]},0,uid,device))

    def test_only_exact_current_config_entry_owns_device(self):
        row=SimpleNamespace(config_entry_id="entry",identifiers={config.DEVICE_IDENTIFIER},
                            via_device_id=None,connections=set(),disabled_by=None)
        self.assertTrue(config.exact_companion_device(row,"entry"))
        self.assertFalse(config.exact_companion_device(row,"other"))
        row.config_entry_id="other"
        self.assertFalse(config.exact_companion_device(row,"entry"))

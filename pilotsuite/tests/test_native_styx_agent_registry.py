"""Synthetic Core registry and provider-identity tests, with no provider I/O."""

import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch


package = ModuleType("ps_styx_registry_fixture")
package.__path__ = [str(Path(__file__).resolve().parents[2] / "custom_components" / "pilotsuite_single_action")]
loaded = object()


class Agent:
    pass


modules = {n: ModuleType(n) for n in (
    "homeassistant", "homeassistant.auth", "homeassistant.auth.permissions", "homeassistant.auth.permissions.const",
    "homeassistant.components", "homeassistant.components.conversation", "homeassistant.config_entries",
    "homeassistant.const", "homeassistant.helpers", "homeassistant.helpers.entity_registry",
)}
modules["homeassistant.auth.permissions.const"].POLICY_READ = "read"
modules["homeassistant.const"].__version__ = "2026.12.2"
modules["homeassistant.components.conversation"].ConversationEntity = Agent
modules["homeassistant.components.conversation"].ConversationEntityFeature = SimpleNamespace(CONTROL=1)
modules["homeassistant.components.conversation"].async_get_agent = lambda hass, entity: hass.agent
modules["homeassistant.config_entries"].ConfigEntryState = SimpleNamespace(LOADED=loaded)
modules["homeassistant.helpers.entity_registry"].async_get = lambda hass: SimpleNamespace(async_get=lambda entity: hass.row)
with patch.dict(sys.modules, modules | {package.__name__: package}):
    resolver = importlib.import_module(package.__name__ + ".native_styx_agent_registry")


class RegistryTest(unittest.TestCase):
    def setUp(self):
        self.entity = "conversation.fixture_ollama"
        type_ = type("OllamaConversationEntity", (Agent,), {"__module__": "homeassistant.components.ollama.conversation"})
        model = SimpleNamespace(data={}, subentry_type="conversation")
        self.entry = SimpleNamespace(state=loaded, disabled_by=None, domain="ollama", options={},
                                     data={"provider_private_config": "never serialize"}, subentries={"m": model})
        self.agent = type_()
        self.agent.entry, self.agent.subentry = self.entry, model
        self.agent.entity_id, self.agent.supported_features, self.agent.available = self.entity, 0, True
        row = SimpleNamespace(platform="ollama", disabled_by=None, config_entry_id="e", config_subentry_id="m",
                              name="Fixture provider", original_name=None)
        self.hass = SimpleNamespace(agent=self.agent, row=row, config=SimpleNamespace(components={"conversation"}),
                                    config_entries=SimpleNamespace(async_get_entry=lambda ident: self.entry))
        self.actor = SimpleNamespace(is_admin=True, permissions=SimpleNamespace(check_entity=lambda *args: True))

    def resolve(self):
        return resolver.resolve_text_selection(self.hass, self.actor, self.entity)

    def test_exact_loaded_provider_and_unchanged_binding(self):
        result = self.resolve()
        self.assertEqual((result.provider, result.title), ("ollama", "Fixture provider"))
        self.assertNotIn("never serialize", repr(result))
        self.assertTrue(resolver.same_selection(result, self.resolve()))
        self.entry.data = dict(self.entry.data)
        self.assertFalse(resolver.same_selection(result, self.resolve()))

    def test_account_permissions_denied(self):
        self.actor.is_admin = False
        self.assertIsNone(self.resolve())
        self.actor.is_admin = True
        self.actor.permissions.check_entity = lambda *args: False
        self.assertIsNone(self.resolve())

    def test_tools_template_disable_and_registry_mismatch_denied(self):
        self.agent.supported_features = 1
        self.assertIsNone(self.resolve())
        self.agent.supported_features = 0
        self.agent.subentry.data = {"prompt": "{{ states.light }}"}
        self.assertIsNone(self.resolve())
        self.agent.subentry.data = {}
        self.hass.row.disabled_by = "user"
        self.assertIsNone(self.resolve())
        self.hass.row.disabled_by, self.hass.row.config_subentry_id = None, "another"
        self.assertIsNone(self.resolve())

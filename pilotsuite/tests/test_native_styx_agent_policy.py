"""Verify native chat options cannot silently add house access to a model."""

import importlib.util
from pathlib import Path
import unittest


path = Path(__file__).resolve().parents[2] / "custom_components" / "pilotsuite_single_action" / "native_styx_agent_policy.py"
spec = importlib.util.spec_from_file_location("styx_policy", path)
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


class StyxAgentPolicyTest(unittest.TestCase):
    def candidate(self, provider="ollama", **overrides):
        default = dict(core="2026.12.2", provider=provider,
                       implementation=policy.PROVIDER_CLASSES.get(provider), supports_control=False,
                       entry_data={}, model_data={})
        return policy.stock_text_only(**(default | overrides))

    def test_exact_stock_provider_without_tools_or_custom_prompt(self):
        for provider in policy.PROVIDER_CLASSES:
            with self.subTest(provider=provider):
                self.assertTrue(self.candidate(provider, model_data={"llm_hass_api": [], "prompt": ""}))

    def test_house_tools_and_template_are_denied_at_both_config_levels(self):
        for level in ("entry_data", "model_data"):
            for value in ({"prompt": "{{ states.light }}"}, {"llm_hass_api": ["assist"]},
                          {"llm_hass_api": "assist"}, {"llm_hass_api": False}, {"prompt": False}):
                with self.subTest(level=level, value=value):
                    self.assertFalse(self.candidate(**{level: value}))

    def test_unknown_unproven_or_control_agents_are_not_options(self):
        self.assertFalse(self.candidate("homeassistant"))
        self.assertFalse(self.candidate(implementation=("custom_components.ollama", "OllamaConversationEntity")))
        self.assertFalse(self.candidate(core="2026.12.3"))
        self.assertFalse(self.candidate(supports_control=True))
        self.assertFalse(self.candidate(supports_control=None))
        self.assertFalse(self.candidate(model_data=None))

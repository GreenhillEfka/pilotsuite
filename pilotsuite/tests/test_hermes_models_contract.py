from pathlib import Path
from unittest import IsolatedAsyncioTestCase, TestCase

import yaml
from unittest.mock import AsyncMock
from pilotsuite.core.hermes_models_contract import DEFAULT_HERMES_BASE, catalog_options_status, probe_models


APP = Path(__file__).resolve().parents[1]
LEGACY = APP / "tests/fixtures/alpha168_hermes_catalog.yaml"


class StyxAppSchemaTests(TestCase):
    def setUp(self):
        self.config = yaml.safe_load((APP / "config.yaml").read_text(encoding="utf-8"))

    def test_only_current_options_and_local_defaults(self):
        self.assertEqual(self.config["options"], {
            "zone_marker": "habitus_zone",
            "styx_chat_provider": "bundled",
            "styx_chat_fallback": "none",
        })
        self.assertEqual(self.config["schema"], {
            "zone_marker": "str",
            "styx_chat_provider": "list(bundled|hermes|ollama_local|ollama_cloud)",
            "styx_chat_fallback": "list(none|bundled|ollama_local|ollama_cloud)",
            "styx_hermes_api_key": "password?",
            "styx_hermes_model": "str?",
            "styx_hermes_ca": "str?",
            "styx_ollama_origin": "str?",
            "styx_ollama_model": "str?",
            "styx_ollama_api_key": "password?",
            "styx_ollama_cloud_model": "str?",
            "styx_ollama_cloud_key": "password?",
        })
        self.assertEqual(self.config["backup_exclude"], [
            "styx-provider-secrets", "styx-provider-secrets/*",
            "pilotsuite-connections", "pilotsuite-connections/*",
        ])

    def test_upgrade_preserves_only_the_shared_marker(self):
        # Supervisor merges persisted values over new defaults and skips
        # fields outside the new schema (apps/app.py and apps/options.py).
        previous = yaml.safe_load(LEGACY.read_text(encoding="utf-8"))["options"]
        previous.update(zone_marker="fixture_custom_marker", styx_hermes_manual_enabled=True,
                        styx_hermes_catalog_key="fixture-old-key", styx_hermes_manual_profile="old",
                        styx_assist_provider="hermes_inference", styx_assist_hermes_key="fixture-assist",
                        styx_litellm_key="fixture-litellm", ha_url="https://old.invalid")
        schema = self.config["schema"]
        self.assertEqual(previous.keys() & schema.keys(), {"zone_marker"})
        merged = self.config["options"] | previous
        active = {k: v for k, v in merged.items() if k in schema}
        self.assertEqual(active, {"zone_marker": "fixture_custom_marker",
                                  "styx_chat_provider": "bundled", "styx_chat_fallback": "none"})
        self.assertEqual(catalog_options_status(active), "not_configured")
        active["styx_hermes_api_key"] = "fixture-only-not-secret-1234"
        self.assertEqual(catalog_options_status(active), "not_configured")

    def test_translations_follow_schema_and_explain_where_messages_go(self):
        for lang, password, tools, confirmation in (("de", "Passwort", "Werkzeuge", "bestätig"),
                                                      ("en", "password", "tools", "confirm")):
            with self.subTest(lang=lang):
                labels = yaml.safe_load((APP / "translations" / f"{lang}.yaml").read_text(
                    encoding="utf-8"))["configuration"]
                self.assertEqual(set(labels), set(self.config["schema"]))
                self.assertEqual(len({row["name"].strip() for row in labels.values()}), len(labels))
                self.assertTrue(all(row["name"].strip() and row["description"].strip()
                                    for row in labels.values()))
                self.assertIn(password, labels["styx_hermes_api_key"]["name"])
                self.assertIn(DEFAULT_HERMES_BASE, labels["styx_hermes_api_key"]["description"])
                self.assertIn(tools, labels["styx_chat_provider"]["description"])
                self.assertIn("hermes-agent", labels["styx_hermes_model"]["description"])
                self.assertIn("PEM", labels["styx_hermes_ca"]["description"])
                self.assertIn("HTTPS", labels["styx_ollama_origin"]["description"])
                self.assertIn("https://ollama.com", labels["styx_ollama_cloud_model"]["description"])
                for key in ("styx_chat_provider", "styx_chat_fallback"):
                    self.assertIn(confirmation, labels[key]["description"].lower())


class HermesModelsTests(IsolatedAsyncioTestCase):
    key = 'fixture-only-not-secret-1234'

    def test_visible_empty_supervisor_option_is_not_a_credential(self):
        config = yaml.safe_load(LEGACY.read_text(encoding="utf-8"))
        options = config["options"]
        self.assertEqual(options["styx_hermes_catalog_url"], DEFAULT_HERMES_BASE)
        self.assertEqual(options["styx_hermes_catalog_key"], "")
        self.assertEqual(config["schema"]["styx_hermes_catalog_key"], "password?")
        self.assertNotIn("styx_assist_hermes_key", options)
        self.assertEqual(catalog_options_status(options), "not_configured")
        self.assertIs(options["styx_hermes_manual_enabled"], False)
        for lang in ("de", "en"):
            labels = config["labels"][lang]
            self.assertNotEqual(labels["styx_hermes_catalog_key"]["name"], labels["styx_assist_hermes_key"]["name"])
            self.assertIn("Passwort" if lang == "de" else "password", labels["styx_hermes_catalog_key"]["name"])

    async def probe(self, reader, **kwargs):
        return await probe_models(**({'configured_origin':DEFAULT_HERMES_BASE,'requested_origin':DEFAULT_HERMES_BASE,
                                   'key':self.key,'read_models':reader}|kwargs))

    async def test_exact_one_authenticated_catalogue_request(self):
        reader = AsyncMock(return_value=(200,{'object':'list','data':[{'id':'fixture-model'}]}))
        self.assertEqual(await self.probe(reader),{'status':'connected','model_count':1})
        req = reader.await_args.args[0]
        self.assertEqual((req.origin,req.path,req.method,req.authorization),
                         (DEFAULT_HERMES_BASE,'/v1/models','GET','Bearer '+self.key))
        self.assertNotIn(self.key,repr(req)); reader.assert_awaited_once()

    async def test_invalid_or_different_origin_never_dispatches(self):
        reader=AsyncMock()
        for origin in ('http://homeassistant.local:8443','https://other.invalid:8443',
                       DEFAULT_HERMES_BASE+'/v1/models',DEFAULT_HERMES_BASE+'?ignored=1'):
            self.assertNotEqual((await self.probe(reader,requested_origin=origin))['status'],'connected')
        self.assertEqual((await self.probe(reader,key='fixture\ninvalid-characters'))['status'],'invalid_key')
        reader.assert_not_awaited()

    async def test_response_does_not_echo_reported_ids_or_credentials(self):
        reader=AsyncMock(return_value=(200,{'object':'list','data':[{'id':self.key}]}))
        self.assertEqual(await self.probe(reader),{'status':'unavailable'})
        reader.return_value=(401,{'error':self.key})
        self.assertEqual(await self.probe(reader),{'status':'auth_failed'})
        reader.return_value=(302,{'location':'https://else.invalid'})
        self.assertEqual(await self.probe(reader),{'status':'unavailable'})

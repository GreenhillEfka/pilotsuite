from pathlib import Path
from unittest import IsolatedAsyncioTestCase

import yaml
from unittest.mock import AsyncMock
from pilotsuite.core.hermes_models_contract import DEFAULT_HERMES_BASE, catalog_options_status, probe_models


class HermesModelsTests(IsolatedAsyncioTestCase):
    key = 'fixture-only-not-secret-1234'

    def test_visible_empty_supervisor_option_is_not_a_credential(self):
        app = Path(__file__).resolve().parents[1]
        config = yaml.safe_load((app / "config.yaml").read_text(encoding="utf-8"))
        options = config["options"]
        self.assertEqual(options["styx_hermes_catalog_url"], DEFAULT_HERMES_BASE)
        self.assertEqual(options["styx_hermes_catalog_key"], "")
        self.assertEqual(config["schema"]["styx_hermes_catalog_key"], "password?")
        self.assertNotIn("styx_assist_hermes_key", options)
        self.assertEqual(catalog_options_status(options), "not_configured")
        self.assertIs(options["styx_hermes_manual_enabled"], False)
        for lang in ("de", "en"):
            labels = yaml.safe_load((app / "translations" / f"{lang}.yaml").read_text(encoding="utf-8"))["configuration"]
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

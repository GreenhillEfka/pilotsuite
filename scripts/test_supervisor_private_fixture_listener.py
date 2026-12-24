"""Actual local fixture-only TLS publisher and exact offline boot receipt checks."""
from hashlib import sha256
import json
import os
from pathlib import Path
import socket
import ssl
import subprocess
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from aiohttp import web
from pilotsuite import VERSION,stable_presentation_publisher as publisher
from build_supervisor_private_test_artifact import generate,ROOT,FILES,OPTION,CONFIRM
from supervisor_private_fixture_start import FIXTURE_HOST,FIXTURE_SLUG,create_private_json
from supervisor_private_fixture_listener import startup_receipt_matches,check_loopback_fixture_listener

SOURCE=subprocess.check_output(["git","-C",str(ROOT),"rev-parse","HEAD"],text=True).strip()
RUN="b"*32
GEN="c"*32
OLD="d"*32
DESC={"fixture_only":True,"slug":FIXTURE_SLUG,"hostname":FIXTURE_HOST,"source_commit":SOURCE,
      "app_version":VERSION,"run_id":RUN}
RECEIPT={"fixture_only":True,"source_commit":SOURCE,"run_id":RUN,"boot_generation":GEN,
         "options_public_fields_valid":True,"private_candidate_prepared":False,"supervisor_proof":False,
         "human_authority_proof":False}


class Receipt(unittest.TestCase):
    def test_receipt_requires_fresh_unique_generation_mode_and_exact_schema(self):
        def read(root,**changes):
            return startup_receipt_matches(root,**({"descriptor":DESC,"generation":GEN,"prior_generations":()}|changes))
        with TemporaryDirectory() as temp:
            root=Path(temp);p=root/(GEN+".json")
            self.assertFalse(read(root))
            create_private_json(p,RECEIPT);self.assertTrue(read(root))
            self.assertFalse(read(root,prior_generations=(GEN,)))
            self.assertFalse(read(root,descriptor=DESC|{"source_commit":"0"*40}))
            self.assertFalse(read(root,descriptor=DESC|{"run_id":"0"*32}))
            p.chmod(0o644);self.assertFalse(read(root));p.chmod(0o600)
            p.unlink()
            for row in (RECEIPT|{"supervisor_proof":True},RECEIPT|{"human_authority_proof":True},
                        RECEIPT|{"options_public_fields_valid":1},RECEIPT|{"private_candidate_prepared":1},
                        RECEIPT|{"extra":"not allowed"},RECEIPT|{"boot_generation":OLD}):
                create_private_json(p,row);self.assertFalse(read(root));p.unlink()
            p.write_text(json.dumps(RECEIPT).replace('"fixture_only":','"fixture_only":false,"fixture_only":',1));p.chmod(0o600)
            self.assertFalse(read(root));p.unlink()
            other=root/(OLD+".json");create_private_json(other,RECEIPT|{"boot_generation":OLD})
            p.symlink_to(other);self.assertFalse(read(root,prior_generations=(OLD,)));p.unlink()
            os.link(other,p);self.assertFalse(read(root,prior_generations=(OLD,)));p.unlink()
            create_private_json(p,RECEIPT);self.assertFalse(read(root));self.assertTrue(read(root,prior_generations=(OLD,)))
            other.unlink();self.assertFalse(read(root,prior_generations=(OLD,)))
            create_private_json(other,RECEIPT|{"boot_generation":OLD});self.assertTrue(read(root,prior_generations=(OLD,)))
            root.chmod(0o755);self.assertFalse(read(root,prior_generations=(OLD,)));root.chmod(0o700)
            with TemporaryDirectory() as outer:
                alias=Path(outer)/"alias";alias.symlink_to(root,target_is_directory=True)
                self.assertFalse(read(alias,prior_generations=(OLD,)))

    def test_current_committed_source_artifact_exact_members_and_disabled_gate(self):
        with TemporaryDirectory() as temp:
            parent=Path(temp);target=generate(SOURCE,RUN,parent/"ps_pair_fixture")
            receipt=json.loads((target/"fixture-receipt.json").read_bytes())
            members={str(file.relative_to(target)):sha256(file.read_bytes()).hexdigest()
                     for file in target.rglob("*") if file.is_file() and file.name!="fixture-receipt.json"}
            self.assertEqual(receipt["members"],members)
            self.assertEqual(set(members),set(FILES)|{"config.yaml","Dockerfile","fixture.json","fixture_start.py"})
            self.assertEqual(json.loads((target/"fixture.json").read_bytes()),DESC)
            self.assertEqual((target/"fixture_start.py").read_bytes(),
                subprocess.check_output(["git","-C",str(ROOT),"show",SOURCE+":scripts/supervisor_private_fixture_start.py"]))
            manifest=json.loads((target/"config.yaml").read_bytes())
            for key in ("homeassistant_api","hassio_api","auth_api","ingress","host_network"):self.assertIs(manifest[key],False)
            self.assertEqual(manifest["map"],[]);self.assertNotIn("ports",manifest)
            self.assertEqual(manifest["options"],{OPTION:"",CONFIRM:""});self.assertEqual(manifest["schema"],{OPTION:"str",CONFIRM:"str"})
            self.assertIn(b"PUBLISHER_READY=False",(target/"pilotsuite/stable_presentation_publisher.py").read_bytes())
            self.assertFalse(receipt["supervisor_proof"]);self.assertFalse(receipt["human_authority_proof"])


class Listener(unittest.IsolatedAsyncioTestCase):
    async def test_real_receipt_without_listener_then_exact_public_tls_descriptor(self):
        with TemporaryDirectory() as temp,patch.object(publisher,"PUBLISHER_READY",True),patch.object(publisher,"HOST",FIXTURE_HOST):
            root=Path(temp);run=root/"run";run.mkdir(mode=0o700);create_private_json(run/(GEN+".json"),RECEIPT)
            identity=publisher.provision_identity(root,confirmed=True);self.assertIsNotNone(identity)
            manifest,cards=publisher.presentation_bundle(VERSION,identity)
            leaf=sha256(ssl.PEM_cert_to_DER_cert((identity.directory/"server.pem").read_text("ascii"))).hexdigest()
            with socket.socket() as sock:
                sock.bind(("127.0.0.1",0));port=sock.getsockname()[1]
            args=dict(descriptor=DESC,generation=GEN,prior_generations=(),port=port,
                      expected_manifest=manifest,app_instance=identity.instance,cards_sha256=sha256(cards).hexdigest(),
                      ca=identity.ca,server_sha256=leaf)
            async def check(**changes):
                value=await check_loopback_fixture_listener(run,**(args|changes))
                self.assertFalse(value["process_proof"]);self.assertFalse(value["supervisor_proof"]);self.assertFalse(value["human_authority_proof"])
                return value
            absent=await check();self.assertTrue(absent["startup_receipt_matches"]);self.assertFalse(absent["listener_matches"])
            self.assertEqual(absent["status"],"fixture_listener_unresolved")
            candidate,context=publisher.create_presentation_application(
                SimpleNamespace(canonical_build=True,data_dir=root),version=VERSION)
            runner=web.AppRunner(candidate);await runner.setup()
            site=web.TCPSite(runner,"127.0.0.1",port,ssl_context=context);await site.start()
            try:
                good=await check();self.assertEqual(good,{"status":"fixture_listener_matches","startup_receipt_matches":True,
                    "listener_matches":True,"process_proof":False,"supervisor_proof":False,"human_authority_proof":False})
                for change in ({"server_sha256":"0"*64},{"ca":"not a CA"},
                    {"descriptor":DESC|{"source_commit":"0"*40}},{"descriptor":DESC|{"run_id":"0"*32}},
                    {"prior_generations":(GEN,)},{"app_instance":"0"*32},
                    {"cards_sha256":"0"*64},{"expected_manifest":manifest+b" "},
                    {"expected_manifest":manifest.replace(b'"instance":',b'"instance":"duplicate","instance":',1)}):
                    with self.subTest(change=list(change)):
                        self.assertEqual((await check(**change))["status"],"fixture_listener_unresolved")
            finally:await runner.cleanup()
            stopped=await check()
            self.assertTrue(stopped["startup_receipt_matches"]);self.assertFalse(stopped["listener_matches"])
            self.assertEqual(stopped["status"],"fixture_listener_unresolved")
            # A matching certificate that serves a redirect is not the fixed
            # public manifest. Test-only server, never a production route.
            redirects=[]
            async def redirect(_request):
                raise web.HTTPFound("/redirect-target")
            async def target(_request):
                redirects.append(True)
                return web.Response(body=manifest,content_type="application/json",headers={"Cache-Control":"no-store"})
            redirected=web.Application()
            redirected.router.add_get("/presentation/v1/"+VERSION+"/manifest.json",redirect)
            redirected.router.add_get("/redirect-target",target)
            runner=web.AppRunner(redirected);await runner.setup()
            site=web.TCPSite(runner,"127.0.0.1",port,ssl_context=context);await site.start()
            try:
                self.assertEqual((await check())["status"],"fixture_listener_unresolved")
                self.assertEqual(redirects,[],"never follow a redirect, even on the same loopback TLS server")
            finally:await runner.cleanup()



if __name__=="__main__":unittest.main()

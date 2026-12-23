"""Actual App publisher and private identity, local TLS only; no Supervisor."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch
import importlib.util
import json
import socket
import ssl
from aiohttp import web,ClientSession,TCPConnector,ClientConnectorCertificateError
from aiohttp.abc import AbstractResolver
from pilotsuite import stable_presentation_publisher as app

class Resolver(AbstractResolver):
    async def resolve(self,host,port=0,family=socket.AF_INET):
        assert host in (app.HOST,'wrong.invalid')
        return [{'hostname':host,'host':'127.0.0.1','port':port,'family':socket.AF_INET,'proto':0,'flags':0}]
    async def close(self):pass


def native_validator():
    file=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/stable_presentation.py'
    spec=importlib.util.spec_from_file_location('ps_publisher_native_validator',file);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module


class PublisherTests(IsolatedAsyncioTestCase):
    async def test_disabled_default_no_key_no_route_no_announcement(self):
        with TemporaryDirectory() as root:
            settings=SimpleNamespace(data_dir=Path(root),canonical_build=True)
            self.assertFalse(app.PUBLISHER_READY)
            self.assertIsNone(app.provision_identity(root,confirmed=True));self.assertEqual(list(Path(root).iterdir()),[])
            self.assertIsNone(app.create_presentation_application(settings))
            self.assertIsNone(app.discovery_announcement(None,self_info={},version='0.1.0-alpha.138'))

    async def test_first_explicit_identity_and_no_overwrite(self):
        with TemporaryDirectory() as root,patch.object(app,'PUBLISHER_READY',True):
            p=Path(root);self.assertIsNone(app.provision_identity(p,confirmed=False));self.assertFalse((p/app.IDENTITY_DIR).exists())
            initial=app.provision_identity(p,confirmed=True);self.assertIsNotNone(initial)
            directory=p/app.IDENTITY_DIR;self.assertEqual(set(x.name for x in directory.iterdir()),app.FILES)
            self.assertEqual(directory.stat().st_mode&0o777,0o700)
            original={x.name:(x.read_bytes(),x.stat().st_ino,x.stat().st_mode&0o777) for x in directory.iterdir()}
            self.assertTrue(all(mode==0o600 for _,_,mode in original.values()))
            self.assertEqual(app.load_identity(p),initial);self.assertEqual(app.provision_identity(p,confirmed=True),initial)
            self.assertEqual(original,{x.name:(x.read_bytes(),x.stat().st_ino,x.stat().st_mode&0o777) for x in directory.iterdir()})
            # Missing/corrupt/symlinked key is not silently repaired or replaced.
            (directory/'server.key').unlink();self.assertIsNone(app.provision_identity(p,confirmed=True));self.assertFalse((directory/'server.key').exists())
            external=p/'outside.key';external.write_bytes(original['server.key'][0]);(directory/'server.key').symlink_to(external)
            self.assertIsNone(app.load_identity(p));self.assertIsNone(app.provision_identity(p,confirmed=True));self.assertTrue((directory/'server.key').is_symlink())
            self.assertEqual(external.read_bytes(),original['server.key'][0])

    async def test_exact_discovery_keeps_public_identity_across_versions(self):
        with TemporaryDirectory() as root,patch.object(app,'PUBLISHER_READY',True):
            identity=app.provision_identity(root,confirmed=True);self.assertIsNotNone(identity)
            def observed(version):return {'slug':app.SLUG,'hostname':app.HOST,'version':version,'state':'started','discovery':[app.DOMAIN]}
            a='0.1.0-alpha.138';b='0.1.0-alpha.139'
            first=app.discovery_announcement(identity,self_info=observed(a),version=a)
            self.assertEqual(first,app.discovery_announcement(app.load_identity(root),self_info=observed(b),version=b))
            self.assertEqual(first['service'],app.DOMAIN);self.assertEqual(first['config'],{'protocol':app.PROTOCOL,'host':app.HOST,'port':app.PORT,'instance':identity.instance,'ca':identity.ca,'ca_sha256':identity.fingerprint})
            self.assertNotIn('PRIVATE KEY',json.dumps(first));self.assertNotIn('private',repr(identity).lower())
            for change in ({'slug':'foreign'},{'hostname':'evil.invalid'},{'version':a},{'state':'stopped'},{'discovery':[]},{'discovery':[app.DOMAIN,app.DOMAIN]}):
                self.assertIsNone(app.discovery_announcement(identity,self_info=observed(b)|change,version=b),change)

    async def test_packaged_layout_rejects_unknown_or_hidden_cards(self):
        with TemporaryDirectory() as root,patch.object(app,'PUBLISHER_READY',True):
            identity=app.provision_identity(root,confirmed=True);self.assertIsNotNone(identity)
            layout_file=Path(root)/'layout.json'
            good={'schema':app.LAYOUT_SCHEMA,'order':['illuminance','humidity','temperature','coverage'],'density':'compact'}
            with patch.object(app,'LAYOUT_PATH',layout_file):
                self.assertIsNone(app.presentation_bundle('0.1.0-alpha.138',identity))
                layout_file.write_text(json.dumps(good));bundle=app.presentation_bundle('0.1.0-alpha.138',identity)
                self.assertEqual(json.loads(bundle[1])['layout'],good)
                for invalid in (good|{'hide':['temperature']},good|{'order':['temperature']},good|{'order':['temperature','humidity','coverage','foreign']},good|{'density':'style:display:none'},good|{'action':'turn_on'}):
                    layout_file.write_text(json.dumps(invalid));self.assertIsNone(app.presentation_bundle('0.1.0-alpha.138',identity))

    async def test_real_https_publisher_update_same_identity_native_contract(self):
        native=native_validator()
        with TemporaryDirectory() as root,patch.object(app,'PUBLISHER_READY',True):
            identity=app.provision_identity(root,confirmed=True);self.assertIsNotNone(identity)
            settings=SimpleNamespace(data_dir=Path(root),canonical_build=True)
            trust=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);trust.load_verify_locations(cadata=identity.ca)
            a='0.1.0-alpha.138';b='0.1.0-alpha.139';port=0
            for version in (a,b):
                release,server=app.create_presentation_application(settings,version=version)
                runner=web.AppRunner(release);await runner.setup();site=web.TCPSite(runner,'127.0.0.1',port,ssl_context=server);await site.start();port=site._server.sockets[0].getsockname()[1]
                try:
                    async with ClientSession(connector=TCPConnector(resolver=Resolver()),trust_env=False) as client:
                        origin=f'https://{app.HOST}:{port}';base=origin+'/presentation/v1/'+version
                        async with client.get(base+'/manifest.json',ssl=trust) as response:
                            self.assertEqual(response.status,200);self.assertEqual(response.headers['Cache-Control'],'no-store');manifest=await response.json()
                        async with client.get(base+'/cards.json',ssl=trust) as response:
                            self.assertEqual(response.status,200);raw=await response.read()
                        projected=native.validate_snapshot(raw,installed_version=version,expected_digest=manifest['sha256'],channel_confirmed=True)
                        self.assertEqual(projected['version'],version);self.assertEqual(manifest['instance'],identity.instance);self.assertEqual(manifest['sha256'],sha256(raw).hexdigest());self.assertEqual(len(projected['cards']),5)
                        self.assertEqual(projected['cards'][0]['title'],'Schnellstart');self.assertNotIn('app_secret',str(projected));self.assertNotIn('PRIVATE KEY',str(projected))
                        other=b if version==a else a
                        for url in (origin+'/presentation/v1/'+other+'/cards.json',origin+'/not-a-route',base+'/extra.json'):
                            async with client.get(url,ssl=trust) as response:self.assertEqual(response.status,404)
                        for forbidden in ({'headers':{'Authorization':'Bearer fake'}},{'headers':{'Cookie':'fixture=1'}},{'params':{'q':'x'}}):
                            async with client.get(base+'/cards.json',ssl=trust,**forbidden) as response:self.assertEqual(response.status,403)
                        async with client.post(base+'/cards.json',ssl=trust) as response:self.assertEqual(response.status,405)
                        with self.assertRaises(ClientConnectorCertificateError):
                            async with client.get(base+'/cards.json',ssl=ssl.create_default_context()):pass
                        with self.assertRaises(ClientConnectorCertificateError):
                            async with client.get(base.replace(app.HOST,'wrong.invalid')+'/cards.json',ssl=trust):pass
                finally:await runner.cleanup()
            self.assertEqual(app.load_identity(root),identity)

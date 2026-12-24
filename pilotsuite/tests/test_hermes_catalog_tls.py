"""Local disposable certificate/provider; no actual Hermes endpoint or key."""
import os
import ssl
import subprocess
import tempfile
from pathlib import Path
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch
import json
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from unittest.mock import AsyncMock
from dataclasses import replace
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.hermes_catalog_tls import _BoundCatalogueTransport, MAX_BYTES, catalogue_tls_context, fixed_local_catalogue_transport
from pilotsuite.core.hermes_models_contract import DEFAULT_HERMES_BASE, probe_models
from pilotsuite.core.settings import Settings


class CatalogueTLSTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        temporary=tempfile.TemporaryDirectory(); self.addCleanup(temporary.cleanup)
        folder=Path(temporary.name); self.folder=folder
        cert=folder/'fixture-cert.pem'; key=folder/'fixture-key.pem'
        ca=folder/'ca.pem';ca_key=folder/'ca-key.pem';csr=folder/'leaf.csr';ext=folder/'server.ext'
        def openssl(*args):
            subprocess.run(['openssl',*args],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Fixture CA',
                '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign',
                '-keyout',str(ca_key),'-out',str(ca))
        openssl('req','-new','-newkey','rsa:2048','-nodes','-subj','/CN=localhost','-keyout',str(key),'-out',str(csr))
        ext.write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost\n')
        openssl('x509','-req','-in',str(csr),'-CA',str(ca),'-CAkey',str(ca_key),'-CAcreateserial','-days','1','-extfile',str(ext),'-out',str(cert))
        self.ca_pem=ca.read_text();self.leaf_pem=cert.read_text();self.private_pem=ca_key.read_text()
        server_tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); server_tls.load_cert_chain(cert,key)
        self.trust=catalogue_tls_context(self.ca_pem); self.requests=[]
        self.mode='normal'; self.fixture_key='test-only-hermes-password-123'
        async def handler(request):
            self.requests.append((request.path,request.headers.get('Authorization')))
            if self.mode=='redirect': raise web.HTTPFound('/other')
            if self.mode=='oversize': return web.Response(body=b'x'*(MAX_BYTES+1),content_type='application/json')
            if self.mode=='unauthorized': return web.Response(status=401)
            return web.json_response({'object':'list','data':[{'id':'fixture-model'}]})
        app=web.Application();app.router.add_get('/v1/models',handler);app.router.add_get('/other',handler)
        runner=web.AppRunner(app);await runner.setup();self.addAsyncCleanup(runner.cleanup)
        site=web.TCPSite(runner,'127.0.0.1',0,ssl_context=server_tls);await site.start()
        self.port=site._server.sockets[0].getsockname()[1];self.origin=f'https://localhost:{self.port}'

    async def check(self, origin=None, context=None):
        origin=origin or self.origin
        transport=_BoundCatalogueTransport(approved_origin=origin,tls_context=context or self.trust)
        return await probe_models(configured_origin=origin,requested_origin=origin,key=self.fixture_key,read_models=transport.read)

    async def test_real_tls_hostname_and_trust_before_request(self):
        self.assertEqual(await self.check(context=ssl.create_default_context()),{'status':'tls_untrusted'})
        self.assertEqual(await self.check(origin=f'https://127.0.0.1:{self.port}'),{'status':'tls_untrusted'})
        self.assertEqual(self.requests,[])
        self.assertEqual(await self.check(),{'status':'connected','model_count':1})
        self.assertEqual(self.requests,[('/v1/models','Bearer '+self.fixture_key)])
        insecure=ssl.create_default_context();insecure.check_hostname=False;insecure.verify_mode=ssl.CERT_NONE
        with self.assertRaises(ValueError):
            _BoundCatalogueTransport(approved_origin=self.origin,tls_context=insecure)

    async def test_operator_ca_flattened_and_malformed_secret_not_dispatched(self):
        flat=' '.join(self.ca_pem.splitlines())
        trust=catalogue_tls_context(flat)
        baseline=ssl.create_default_context().cert_store_stats()
        self.assertEqual(trust.cert_store_stats()['x509_ca'],baseline['x509_ca']+1)
        self.assertTrue(trust.check_hostname)
        self.assertEqual(await self.check(context=trust),{'status':'connected','model_count':1})
        self.requests.clear()
        for malformed in (self.leaf_pem,self.private_pem,self.ca_pem+self.ca_pem,self.ca_pem+self.private_pem,
                          'not a certificate','x'*20000,None):
            with self.assertRaisesRegex(ValueError,'^invalid Hermes CA$'):
                catalogue_tls_context(malformed)
        self.assertEqual(self.requests,[])
        fixed=fixed_local_catalogue_transport(flat)
        self.assertEqual(fixed._origin,DEFAULT_HERMES_BASE)
        self.assertEqual(fixed._tls.cert_store_stats()['x509'],baseline['x509']+1)
        self.assertEqual(ssl.create_default_context().cert_store_stats(),baseline)

    async def test_redirect_oversize_auth_fail_without_retry(self):
        for mode, status in [('redirect','unavailable'),('oversize','unavailable'),('unauthorized','auth_failed')]:
            self.mode=mode;self.requests.clear()
            self.assertEqual(await self.check(),{'status':status})
            self.assertEqual(self.requests,[('/v1/models','Bearer '+self.fixture_key)])

    async def test_only_dedicated_option_reports_configured_no_secret_in_settings(self):
        options=self.folder/'options.json'
        with patch.dict(os.environ,{'PILOTSUITE_CANONICAL_BUILD':'1','PILOTSUITE_DATA_DIR':str(self.folder),'PILOTSUITE_OPTIONS':str(options)}):
            options.write_text(json.dumps({'styx_assist_hermes_key':self.fixture_key}))
            self.assertFalse(Settings.load().hermes_catalog_configured)
            options.write_text(json.dumps({'styx_hermes_catalog_key':self.fixture_key,'styx_hermes_catalog_url':DEFAULT_HERMES_BASE}))
            settings=Settings.load();self.assertTrue(settings.hermes_catalog_configured)
            self.assertNotIn(self.fixture_key,repr(settings))
            app=create_app(replace(settings,ingress_allowed_peers=('127.0.0.1',)))
            app[SERVICE_KEY].start=AsyncMock();app[SERVICE_KEY].stop=AsyncMock()
            client=TestClient(TestServer(app));await client.start_server();self.addAsyncCleanup(client.close)
            response=await client.get('/chat');self.assertEqual(response.status,200)
            html=await response.text()
            self.assertIn('Hermes API-Passwort in der App-Konfiguration vorhanden; Modellliste noch nicht geprüft.',html)
            self.assertNotIn(self.fixture_key,html)
            self.assertEqual(self.requests,[])
            options.write_text(json.dumps({'styx_hermes_catalog_key':self.fixture_key,'styx_hermes_catalog_url':'https://external.invalid'}))
            self.assertFalse(Settings.load().hermes_catalog_configured)

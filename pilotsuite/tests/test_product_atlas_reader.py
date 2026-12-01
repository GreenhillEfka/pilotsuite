"""Product Atlas consumer contract; no live source or household data."""
import asyncio
from contextlib import asynccontextmanager, closing
from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import secrets
import sqlite3
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from typing import cast
import unittest
from unittest.mock import patch

from aiohttp import ClientConnectorError, ClientSession, UnixConnector, web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import (
    LAB_STYX_KEY, RUN_INSPECTOR_KEY, SERVICE_KEY, _habitus_guidance, _index, ingress_guard, request_context,
)
from pilotsuite.core.evidence_store import SourceFacts
from pilotsuite.core.knowledge_query import KnowledgeCatalog
from pilotsuite.core.knowledge_review import KnowledgeReview
from pilotsuite.local_knowledge_api import NATIVE_POLICY, NATIVE_SCOPE, bind_native_publication
from pilotsuite.product_atlas_reader import register_product_atlas_reader
from pilotsuite.service import PilotSuiteService
from test_rl110_product_knowledge import OLD, NEW, CLAIM


@asynccontextmanager
async def publication(*, second_page=False):
    # Relative path keeps AF_UNIX below the macOS sockaddr length limit.
    with TemporaryDirectory(dir='.', prefix='.atlas-test-') as name:
        root = Path(name)
        directory = root / 'atlas-native'
        directory.mkdir(mode=0o700)
        (directory / 'socket').mkdir(mode=0o700)
        database = directory / 'published.sqlite3'
        grant = directory / 'reader-key'
        token = secrets.token_urlsafe(32)
        grant.write_text(token, encoding='ascii')
        grant.chmod(0o600)
        store = KnowledgeReview(database, NATIVE_SCOPE, NATIVE_POLICY)
        store.open(read_only=False)
        first, unpublished = deepcopy(OLD), deepcopy(NEW)
        for item, revision in ((first, 2**53 + 1), (unpublished, 2**53 + 2)):
            ref = item['reference']
            ref['scope'] = NATIVE_SCOPE.evidence_scope()
            ref['provenance']['instance_id'] = NATIVE_SCOPE.instance_id
            ref['revision'] = revision
        store.baseline(CLAIM, first['reference'], bytes.fromhex(first['original_bytes_hex']))
        store.propose(CLAIM, 1, first['reference'],
                      unpublished['reference'], bytes.fromhex(unpublished['original_bytes_hex']))
        if second_page:
            second = deepcopy(first)
            second_id = 'second-atlas-proof'
            second_raw = b'Separat gepruefter zweiter Beleg.'
            locator = {'document_id': second_id, 'line_start': 2**53 + 1, 'line_end': 2**53 + 3}
            second['reference'].update(source_id=second_id, revision='9007199254740993', locator=locator,
                                       coverage={'status': 'complete', 'locator': locator})
            second['reference']['hash']['digest'] = sha256(second_raw).hexdigest()
            with closing(sqlite3.connect(database)) as db, db:
                # The baseline writer accepts only passages; exercise the reader's
                # wider schema through the trusted catalog in this owned fixture.
                catalog = KnowledgeCatalog(db)
                reference = second['reference']
                catalog.evidence.append(reference, second_raw, facts=SourceFacts(line_count=2**53 + 3))
                catalog.register(NATIVE_SCOPE, second_id, reference)
                catalog.confirm(NATIVE_SCOPE, reference, reference['known_at'])
                db.execute('UPDATE knowledge_versions SET rowid = rowid + ?', (2**53,))
        app = web.Application()
        bind_native_publication(app, SimpleNamespace(local_test_build=True, supervisor_token=True, data_dir=root))
        runner = web.AppRunner(app)
        # Shorten only the socket address, not the database path or provider behavior.
        unix_site = web.UnixSite
        with patch.object(web, 'UnixSite', side_effect=lambda r, path: unix_site(r, os.path.relpath(path))):
            await runner.setup()
        try:
            yield Path(os.path.relpath(directory / 'socket/read.sock')), grant, token, database, first
        finally:
            await runner.cleanup()


def browser_app(*, peers=('127.0.0.1',), **options):
    app = web.Application(middlewares=[request_context, ingress_guard])
    app[SERVICE_KEY] = cast(PilotSuiteService, SimpleNamespace(
        settings=SimpleNamespace(ingress_allowed_peers=peers, chat_enabled=False,
                                 local_test_build=False, canonical_build=True,
                                 atlas_editorial_transport='', atlas_editorial_sha256='', data_dir=Path('.')),
        _rescue_error=None))
    app[LAB_STYX_KEY] = app[RUN_INSPECTOR_KEY] = False
    app.router.add_get('/', _index)
    app.router.add_get('/api/v1/habitus-guidance', _habitus_guidance)
    register_product_atlas_reader(app, **options)
    return app


class ProductAtlasReaderTests(unittest.IsolatedAsyncioTestCase):
    async def test_unconfigured_view_is_explicit_and_never_returns_evidence(self):
        async with TestClient(TestServer(browser_app())) as client:
            async with client.get('/belege/atlas') as response:
                self.assertEqual(response.status, 200)
                self.assertIn('Lokal in PilotSuite weiterarbeiten', await response.text())
            async with client.get('/belege/atlas/catalog') as response:
                self.assertEqual(response.status, 503)
                self.assertEqual(await response.json(), {'error': 'publication_not_configured'})
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
            async with client.post('/belege/atlas/catalog') as response:
                self.assertEqual(response.status, 405)

    async def test_real_private_publication_excludes_proposals_and_revokes_without_fallback_rows(self):
        async with publication() as (socket_path, grant, token, database, item):
            digest = sha256(database.read_bytes()).digest()
            options = dict(socket_path=socket_path, reader_token=token, scope=NATIVE_SCOPE, policy=NATIVE_POLICY)
            async with TestClient(TestServer(browser_app(**options))) as client:
                path = '/belege/atlas/catalog'
                async with client.get(path, headers={'Authorization': 'Bearer browser-not-the-reader'}) as response:
                    self.assertEqual(response.status, 200)
                    self.assertEqual(await response.json(), {
                        'source': 'pilotsuite', 'records': [item | {
                            'revision_text': '9007199254740993', 'locator_text': item['reference']['locator']['passage_id'],
                        }],
                        'next_after': None,
                    })
                    self.assertNotIn(token, await response.text())
                for query in ('?after=01', '?after=9223372036854775808', '?scope=foreign', '?after=1&after=2'):
                    async with client.get(path + query) as response:
                        self.assertEqual(response.status, 400)
                async with client.get(path, headers={'Sec-Fetch-Site': 'cross-site'}) as response:
                    self.assertEqual(response.status, 403)
                grant.unlink()
                async with client.get(path) as response:
                    self.assertEqual(response.status, 503)
                    self.assertEqual(await response.json(), {'error': 'publication_unavailable'})
            self.assertEqual(sha256(database.read_bytes()).digest(), digest)

    async def test_untrusted_peer_cannot_use_publication_routes(self):
        async with TestClient(TestServer(browser_app(peers=()))) as client:
            for path in ('/belege/atlas', '/belege/atlas/catalog', '/belege/atlas/reader.js', '/belege/atlas/reader.css'):
                async with client.get(path, headers={'X-Forwarded-For': '127.0.0.1'}) as response:
                    self.assertEqual(response.status, 403)

    async def test_late_detail_integrity_failure_withholds_the_whole_section(self):
        async with publication(second_page=True) as (provider, _, token, _, _):
            calls = []

            async def fail_second_detail(request):
                path = request.path
                self.assertNotIn('Authorization', request.headers)
                # Forward to the real provider, altering only the second original after a successful read.
                async with ClientSession(connector=UnixConnector(path=str(provider))) as upstream:
                    async with upstream.post('http://localhost' + path, json=await request.json(),
                                             headers={'Authorization': f'Bearer {token}'}) as response:
                        payload = await response.json()
                        calls.append((path.rsplit('/', 1)[-1], response.status))
                        if len(calls) == 3:
                            payload['original_bytes_hex'] = '00'
                        return web.json_response(payload, status=response.status)

            socket_path = provider.with_name('fault.sock')
            fixture = web.Application()
            for operation in ('catalog', 'detail'):
                fixture.router.add_post('/api/v1/local-knowledge/' + operation, fail_second_detail)
            runner = web.AppRunner(fixture)
            await runner.setup()
            try:
                await web.UnixSite(runner, str(socket_path)).start()
                app = browser_app(socket_path=socket_path, scope=NATIVE_SCOPE, policy=NATIVE_POLICY)
                async with TestClient(TestServer(app)) as client:
                    async with client.get('/belege/atlas/catalog') as response:
                        self.assertEqual(response.status, 503)
                        self.assertEqual(await response.json(), {'error': 'publication_unavailable'})
                self.assertEqual(calls, [('catalog', 200), ('detail', 200), ('detail', 200)])
            finally:
                await runner.cleanup()

    @unittest.skipUnless(os.environ.get('PILOTSUITE_TEST_PLAYWRIGHT'), 'Chromium required')
    async def test_phone_keyboard_continuation_failure_recovery_and_local_return(self):
        async with publication(second_page=True) as (socket_path, grant, token, database, item):
            original = sha256(database.read_bytes()).digest()
            prefix = '/fixture-ingress'
            root = web.Application()
            root.add_subapp(prefix, browser_app(socket_path=socket_path, reader_token=token,
                                               scope=NATIVE_SCOPE, policy=NATIVE_POLICY, page_size=1))
            async with TestClient(TestServer(root)) as client:
                script = Path(__file__).with_name('product_atlas_browser.cjs')
                proc = await asyncio.create_subprocess_exec(
                    'node', str(script), str(client.make_url(prefix + '/')),
                    stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                )
                stdin, stdout = proc.stdin, proc.stdout
                assert stdin is not None and stdout is not None

                async def receive():
                    line = await asyncio.wait_for(stdout.readline(), 15)
                    self.assertTrue(line, 'Chromium exited before returning a receipt')
                    return json.loads(line)

                async def read(expect, *, continuation=False):
                    stdin.write((json.dumps({'code': expect, 'next': continuation}) + '\n').encode())
                    await stdin.drain()
                    return await receive()

                try:
                    self.assertEqual(await receive(), {'ready': True})
                    first = await read(200)
                    self.assertEqual(first['body']['next_after'], '9007199254740993')
                    self.assertEqual(first['body']['records'], [item | {
                        'revision_text': '9007199254740993', 'locator_text': item['reference']['locator']['passage_id'],
                    }])
                    self.assertIn('Revision 9007199254740993', first['text'])
                    self.assertIn(item['reference']['hash']['digest'], first['text'])
                    second = await read(200, continuation=True)
                    self.assertIsNone(second['body']['next_after'])
                    self.assertIn('Revision 9007199254740993 (benannt)', second['text'])
                    self.assertIn('Zeilen 9007199254740993–9007199254740995', second['text'])
                    self.assertIn('Separat gepruefter zweiter Beleg.', second['text'])
                    self.assertEqual((await read(200))['body'], first['body'])
                    grant.unlink()
                    failed = await read(503, continuation=True)
                    self.assertEqual(failed['body'], {'error': 'publication_unavailable'})
                    self.assertEqual(failed['text'], '')
                    self.assertNotIn('Katalogende', failed['status'])
                    grant.touch(mode=0o600)
                    grant.write_text(token, encoding='ascii')
                    self.assertEqual((await read(200))['body'], first['body'])
                    # Remove the owned socket address, not just its grant; new connections must fail.
                    socket_path.rename(socket_path.with_name('detached.sock'))
                    async with ClientSession(connector=UnixConnector(path=str(socket_path))) as direct:
                        with self.assertRaises(ClientConnectorError):
                            await direct.post('http://localhost/api/v1/local-knowledge/catalog')
                    lost = await read(503)
                    self.assertEqual(lost['body'], {'error': 'publication_unavailable'})
                    self.assertEqual(lost['text'], '')
                    stdin.close()
                    self.assertEqual(await receive(), {'fallback': 'builtin-v1'})
                    self.assertEqual(await asyncio.wait_for(proc.wait(), 10), 0)
                finally:
                    if proc.returncode is None:
                        proc.kill()
                        await proc.wait()
            self.assertEqual(sha256(database.read_bytes()).digest(), original)

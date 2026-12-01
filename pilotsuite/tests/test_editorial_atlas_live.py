"""Real HTTP through product ingress and a separate local publication listener."""
import hashlib
import json
import os
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings


class EditorialAtlasLiveTest(unittest.IsolatedAsyncioTestCase):
    async def test_opt_in_one_explicit_read_then_listener_stop_and_recovery(self):
        if not hasattr(web, 'UnixSite'):
            self.skipTest('Unix sockets are required')
        with TemporaryDirectory(prefix='pa-') as scratch:
            data = Path(scratch)
            socket = data / 'atlas-editorial' / 'access.sock'
            socket.parent.mkdir()
            options = data / 'options.json'
            raw = json.dumps({'schema': 'pilotsuite-atlas-editorial-v1', 'topic': 'habitus-evidence',
                              'revision': 'atlas-lab-4', 'reference': 'fixture/atlas#guide',
                              'text': 'Synthetischer Atlas-Laborbestand.'}).encode()
            pin = hashlib.sha256(raw).hexdigest()
            seen = []
            state = {'body': raw, 'status': 200}
            (data / 'atlas-editorial.json').write_bytes(raw)  # never used as live fallback

            async def read(request):
                seen.append((request.method, request.path_qs, request.headers.get('Authorization')))
                return web.Response(body=state['body'], status=state['status'], content_type='application/json',
                                    headers={'Location': 'http://127.0.0.1:1/other'})

            provider = web.Application()
            provider.router.add_get('/archive/v1/pilotsuite-editorial/habitus-evidence', read)
            runner = web.AppRunner(provider)
            self.addAsyncCleanup(runner.cleanup)
            await runner.setup()
            site = web.UnixSite(runner, str(socket))
            await site.start()

            async def start(peers, mode):
                options.write_text(json.dumps({'atlas_editorial_sha256': pin if mode else '',
                                               'atlas_editorial_transport': mode}))
                with patch.dict(os.environ, {'PILOTSUITE_DATA_DIR': scratch, 'PILOTSUITE_OPTIONS': str(options),
                                 'PILOTSUITE_LOCAL_KNOWLEDGE_MODE': 'off', 'SUPERVISOR_TOKEN': ''}):
                    settings = replace(Settings.load(), ingress_allowed_peers=peers)
                client = TestClient(TestServer(create_app(settings)))
                await client.start_server()
                return client

            route = '/api/v1/habitus-guidance'
            async with await start(('127.0.0.1',), '') as standalone:
                local = await (await standalone.get(route)).json()
                self.assertEqual((local['source'], local['atlas_status']), ('local', 'disabled'))
            async with await start((), 'unix') as denied:
                self.assertEqual((await denied.get(route)).status, 403)
            async with await start(('127.0.0.1',), 'unix') as app:
                self.assertEqual((await app.get(route + '?topic=other')).status, 400)
                self.assertEqual((await app.post(route)).status, 405)
                self.assertEqual(seen, [])
                response = await app.get(route, headers={'Authorization': 'Bearer lab-ingress-not-forwarded'})
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                expected = {'source': 'atlas_live', 'atlas_status': 'verified', 'revision': 'atlas-lab-4',
                            'reference': 'fixture/atlas#guide', 'text': 'Synthetischer Atlas-Laborbestand.'}
                self.assertEqual(await response.json(), expected)
                self.assertEqual(seen, [('GET', '/archive/v1/pilotsuite-editorial/habitus-evidence', None)])
                for body, status, verdict in ((raw + b' ', 200, 'live_invalid'), (raw, 302, 'live_invalid'),
                                              (raw + b' ' * 17000, 200, 'live_invalid')):
                    state.update(body=body, status=status)
                    self.assertEqual(await (await app.get(route)).json(), dict(local, atlas_status=verdict))
                await site.stop()
                self.assertEqual(await (await app.get(route)).json(), dict(local, atlas_status='live_unavailable'))
                self.assertEqual(len(seen), 4)
                socket.unlink(missing_ok=True)
                state.update(body=raw, status=200)
                await web.UnixSite(runner, str(socket)).start()
                self.assertEqual(await (await app.get(route)).json(), expected)
                self.assertEqual(len(seen), 5)

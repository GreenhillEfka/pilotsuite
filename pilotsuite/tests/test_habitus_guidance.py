"""Product HTTP: pinned editorial Atlas snapshot is not an HA/runtime authority."""
import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings


class HabitusGuidanceTest(unittest.IsolatedAsyncioTestCase):
    async def test_explicit_editorial_read_uses_local_on_disable_or_source_loss(self):
        with TemporaryDirectory() as directory:
            data = Path(directory)
            raw = json.dumps({'schema': 'pilotsuite-atlas-editorial-v1', 'topic': 'habitus-evidence',
                              'revision': 'reviewed-fixture-v1', 'reference': 'fixture/evidence#scope',
                              'text': 'Synthetischer redaktioneller Hinweis.'}).encode()
            digest = hashlib.sha256(raw).hexdigest()
            snapshot, options = data / 'atlas-editorial.json', data / 'options.json'
            snapshot.write_bytes(raw)
            route = '/api/v1/habitus-guidance'

            async def start(pin, peers):
                options.write_text(json.dumps({'atlas_editorial_sha256': pin}))
                with patch.dict(os.environ, {'PILOTSUITE_DATA_DIR': directory, 'PILOTSUITE_OPTIONS': str(options),
                        'PILOTSUITE_LOCAL_KNOWLEDGE_MODE': 'off', 'SUPERVISOR_TOKEN': ''}):
                    from dataclasses import replace
                    settings = replace(Settings.load(), ingress_allowed_peers=peers)
                client = TestClient(TestServer(create_app(settings)))
                await client.start_server()
                return client

            async with await start('', ('127.0.0.1',)) as app:
                response = await app.get(route)
                self.assertEqual(response.status, 200)
                local = await response.json()
                self.assertEqual((local['source'], local['atlas_status']), ('local', 'disabled'))
            async with await start(digest, ('127.0.0.1',)) as app:
                remote = await (await app.get(route)).json()
                self.assertEqual((remote['source'], remote['atlas_status'], remote['revision']),
                                 ('atlas_snapshot', 'verified', 'reviewed-fixture-v1'))
                self.assertEqual(remote['text'], 'Synthetischer redaktioneller Hinweis.')
                snapshot.unlink()
                fallback = await (await app.get(route)).json()
                self.assertEqual(fallback, dict(local, atlas_status='unavailable'))
                snapshot.write_bytes(raw.replace(b'reviewed-fixture-v1', b'wrong-revision'))
                self.assertEqual(await (await app.get(route)).json(), dict(local, atlas_status='invalid'))
                snapshot.write_bytes(raw)
                self.assertEqual(await (await app.get(route)).json(), remote)
                self.assertEqual((await app.post(route, json={'topic': 'custom'})).status, 405)
            async with await start(digest, ()) as app:
                self.assertEqual((await app.get(route, headers={'X-Forwarded-For':'172.30.32.2'})).status, 403)

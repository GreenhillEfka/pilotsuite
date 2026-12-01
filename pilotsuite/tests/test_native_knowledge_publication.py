"""HTTP contract for the isolated native Atlas publication listener."""
import hashlib
import json
from pathlib import Path
import secrets
import stat
import tempfile
import unittest

import aiohttp
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.core.knowledge_review import KnowledgeReview
from pilotsuite.core.settings import Settings


class NativeKnowledgePublicationTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_armed_unix_listener_reads_exact_published_original(self):
        from pilotsuite.local_knowledge_api import NATIVE_SCOPE, bind_native_publication

        with tempfile.TemporaryDirectory(prefix='ps-atlas-') as folder:
            root = Path(folder)
            settings = Settings(root, root/'absent.json', local_test_build=True, supervisor_token='lab-supervisor')
            native = root/'atlas-native'
            path = native/'socket'/'read.sock'
            # Use the same lifecycle hook as the built standard app plus a real TCP listener.
            application = web.Application()
            bind_native_publication(application, settings)
            async with TestClient(TestServer(application)):
                self.assertFalse(path.exists())

            native.mkdir(mode=0o700)
            path.parent.mkdir(mode=0o700)
            key = secrets.token_urlsafe(32)
            grant = native/'reader-key'
            grant.write_text(key)
            grant.chmod(0o600)
            fixture = json.loads((Path(__file__).parent/'fixtures/rl110_sources.json').read_bytes())['records'][0]
            ref = fixture['reference']
            ref['scope']['instance_id'] = ref['provenance']['instance_id'] = NATIVE_SCOPE.instance_id
            db = native/'published.sqlite3'
            review = KnowledgeReview(db, NATIVE_SCOPE, 'knowledge-lab-v1')
            review.open(read_only=False)
            original = bytes.fromhex(fixture['original_bytes_hex'])
            review.baseline('retro-nachlauf', ref, original)
            before = db.read_bytes()

            application = web.Application()
            bind_native_publication(application, settings)
            async with TestClient(TestServer(application)) as ingress:
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
                prefix = '/api/v1/local-knowledge/'
                headers = {'Authorization': 'Bearer '+key}
                async with ingress.post(prefix+'catalog', json={}, headers=headers) as response:
                    self.assertEqual(response.status, 404)
                async with aiohttp.ClientSession(connector=aiohttp.UnixConnector(path=str(path))) as client:
                    async def post(operation, payload, auth=headers):
                        async with client.post('http://localhost'+prefix+operation, json=payload, headers=auth) as response:
                            return response.status, await response.text()

                    self.assertEqual((await post('catalog', {}, {}))[0], 403)
                    self.assertEqual((await post('catalog', {}, [('Authorization', headers['Authorization'])]*2))[0], 403)
                    self.assertEqual((await post('baseline', {}))[0], 404)
                    status, payload = await post('catalog', {})
                    self.assertEqual((status, json.loads(payload)), (200, {'references': [ref], 'next_after': None}))
                    status, payload = await post('detail', {'reference': ref})
                    self.assertEqual((status, json.loads(payload)), (200, fixture))
                    self.assertEqual(hashlib.sha256(original).hexdigest(), ref['hash']['digest'])
                    self.assertEqual((await post('detail', {'reference': {**ref, 'revision': 2}}))[0], 404)
                    grant.unlink()
                    self.assertEqual((await post('catalog', {}))[0], 403)
            self.assertFalse(path.exists())
            self.assertEqual(db.read_bytes(), before)

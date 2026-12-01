"""Offline and dedicated Unix read contracts for the product publication."""
from contextlib import closing
from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest

import aiohttp.web  # Load before entering IsolatedAsyncioTestCase's debug loop.

from pilotsuite.core.knowledge_query import KnowledgeCatalog, Scope
from pilotsuite.core.knowledge_review import KnowledgeReview


SCOPE = Scope('pilotsuite', 'product-fixture', 'editorial', 'published')
POLICY = 'product-publication-v1'


def reference(source, revision, raw):
    return {
        'schema_version': 1, 'source_kind': 'knowledge', 'source_id': source, 'revision': revision,
        'locator': {'document_id': source, 'passage_id': 'entry'}, 'scope': SCOPE.evidence_scope(),
        'provenance': {'kind': 'synthetic', 'instance_id': SCOPE.instance_id,
                       'reader': 'product-test', 'reader_version': 1},
        'observed_at': '2025-01-01T10:00:00Z', 'known_at': '2025-01-01T10:00:00Z',
        'valid_from': '2025-01-01T00:00:00Z', 'coverage': {'status': 'complete', 'passage_id': 'entry'},
        'access': {'policy_ref': POLICY, 'operation': 'detail_read'},
        'hash': {'algorithm': 'sha256', 'byte_profile': 'stored-bytes-v1', 'digest': sha256(raw).hexdigest()},
    }


class PublicationFixture:
    def __init__(self, root):
        self.root = root
        self.directory = root / 'atlas-product'
        self.directory.mkdir(mode=0o700)
        self.db = self.directory / 'published.sqlite3'
        self.store = KnowledgeReview(self.db, SCOPE, POLICY)
        self.store.open(read_only=False)
        self.db.chmod(0o600)
        self.original = 'Freigegebener lokaler Hinweis.\n'.encode()
        self.ref = reference('public-guide', '001', self.original)
        self.store.baseline('public-guide', self.ref, self.original)
        self.hidden_raw = b'Unlisted publication: withhold from both views.'
        self.hidden = reference('not-for-atlas', 1, self.hidden_raw)
        self.store.baseline('not-for-atlas', self.hidden, self.hidden_raw)
        self.pending_raw = b'Pending review: withhold from both views.'
        self.pending = reference('public-guide', 2, self.pending_raw)
        self.proposal = self.store.propose('public-guide', 1, self.ref, self.pending, self.pending_raw)
        self.manifest = self.directory / 'publication.json'
        self.pin = self.write_manifest([self.ref])

    def write_manifest(self, refs, **fields):
        raw = json.dumps({
            'schema': 'pilotsuite-atlas-publication-v1',
            'scope': {**SCOPE.evidence_scope(), 'binding_id': SCOPE.binding_id},
            'policy': POLICY, 'references': refs, **fields,
        }).encode()
        self.manifest.write_bytes(raw)
        self.manifest.chmod(0o600)
        return sha256(raw).hexdigest()


class ProductAtlasTests(unittest.TestCase):
    def test_offline_summary_lists_only_explicit_reviewed_exact_revisions(self):
        from pilotsuite.core.product_atlas import read_product_atlas_summary

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            before = fixture.db.read_bytes()
            self.assertEqual(read_product_atlas_summary(fixture.root, fixture.pin), {
                'status': 'available', 'source': 'local_pilotsuite_publication',
                'manifest_sha256': fixture.pin, 'count': 1, 'references': [fixture.ref],
            })
            self.assertEqual(fixture.db.read_bytes(), before)

    def test_missing_modified_and_restored_publication_never_uses_stale_references(self):
        from pilotsuite.core.product_atlas import read_product_atlas_summary

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            read = lambda: read_product_atlas_summary(fixture.root, fixture.pin)
            before = read()
            raw = fixture.manifest.read_bytes()
            self.assertEqual(read_product_atlas_summary(fixture.root)['status'], 'unconfigured')
            fixture.manifest.unlink()
            self.assertEqual(read(), {'status': 'unavailable', 'source': 'local_pilotsuite_publication',
                                      'manifest_sha256': None, 'count': None, 'references': []})
            fixture.manifest.write_bytes(raw + b' ')
            fixture.manifest.chmod(0o600)
            self.assertEqual(read(), {'status': 'not_verified', 'source': 'local_pilotsuite_publication',
                                      'manifest_sha256': None, 'count': None, 'references': []})
            fixture.manifest.write_bytes(raw)
            self.assertEqual(read(), before)

    def test_repinning_a_draft_or_altered_reference_does_not_make_it_published(self):
        from pilotsuite.core.product_atlas import read_product_atlas_summary

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            changed = deepcopy(fixture.ref)
            changed['revision'] = 1  # Distinct from the named revision '001'.
            wrong_hash = deepcopy(fixture.ref)
            wrong_hash['hash']['digest'] = '0' * 64
            for ref in (fixture.pending, changed, wrong_hash):
                with self.subTest(reference=ref):
                    result = read_product_atlas_summary(fixture.root, fixture.write_manifest([ref]))
                    self.assertEqual(result['status'], 'not_verified')
                    self.assertIsNone(result['count'])
                    self.assertEqual(result['references'], [])

    def test_explicit_empty_is_distinct_from_missing_store(self):
        from pilotsuite.core.product_atlas import read_product_atlas_summary

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            pin = fixture.write_manifest([])
            self.assertEqual(read_product_atlas_summary(fixture.root, pin)['count'], 0)
            fixture.db.unlink()
            result = read_product_atlas_summary(fixture.root, pin)
            self.assertEqual(result['status'], 'unavailable')
            self.assertIsNone(result['count'])
            self.assertFalse(fixture.db.exists())

    def test_exact_indexed_original_requires_confirmation_before_admission(self):
        from pilotsuite.core.product_atlas import read_product_atlas_summary

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            with closing(sqlite3.connect(fixture.db)) as db, db:
                catalog = KnowledgeCatalog(db)
                catalog.evidence.append(fixture.pending, fixture.pending_raw)
                catalog.register(SCOPE, 'public-guide', fixture.pending)
            pin = fixture.write_manifest([fixture.ref, fixture.pending])
            self.assertEqual(read_product_atlas_summary(fixture.root, pin)['status'], 'not_verified')

    def test_newly_approved_revision_still_requires_allowlist_and_does_not_replace_old_revision(self):
        from pilotsuite.core.product_atlas import read_product_atlas_detail, read_product_atlas_summary

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            decision = fixture.store.decide(fixture.proposal['id'], 'approve')
            if decision is None:
                self.fail('review decision was not stored')
            self.assertEqual(decision['status'], 'approved')
            self.assertEqual(read_product_atlas_summary(fixture.root, fixture.pin)['references'], [fixture.ref])
            self.assertEqual(read_product_atlas_detail(fixture.root, fixture.pin, reference=fixture.pending)['status'],
                             'not_found')
            pin = fixture.write_manifest([fixture.ref, fixture.pending])
            self.assertEqual(read_product_atlas_summary(fixture.root, pin)['references'], [fixture.ref, fixture.pending])

    def test_exact_local_detail_never_reveals_unlisted_or_typed_alias_references(self):
        from pilotsuite.core.product_atlas import read_product_atlas_detail

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            args = fixture.root, fixture.pin
            self.assertEqual(read_product_atlas_detail(*args, reference=fixture.ref), {
                'status': 'available', 'source': 'local_pilotsuite_publication',
                'manifest_sha256': fixture.pin,
                'record': {'reference': fixture.ref, 'original_bytes_hex': fixture.original.hex()},
            })
            alias = deepcopy(fixture.ref)
            alias['schema_version'] = True  # Python equality is not strict JSON equality.
            for denied in (fixture.pending, fixture.hidden, alias):
                result = read_product_atlas_detail(*args, reference=denied)
                self.assertEqual(result['status'], 'not_found')
                self.assertIsNone(result['record'])
            with closing(sqlite3.connect(fixture.db)) as db, db:
                db.execute('UPDATE evidence_revisions SET payload=? WHERE payload=?', (b'bad', fixture.original))
            result = read_product_atlas_detail(*args, reference=fixture.ref)
            self.assertEqual(result['status'], 'not_verified')
            self.assertIsNone(result['record'])

    def test_repinning_cannot_change_the_installation_binding_even_for_empty_catalog(self):
        from pilotsuite.core.product_atlas import read_product_atlas_summary

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            pin = fixture.write_manifest([], scope={**SCOPE.evidence_scope(), 'binding_id': 'other'})
            self.assertEqual(read_product_atlas_summary(fixture.root, pin)['status'], 'not_verified')

    def test_rejects_re_pinned_duplicate_json_keys(self):
        from pilotsuite.core.product_atlas import read_product_atlas_summary

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            raw = b'{"policy":"first",' + fixture.manifest.read_bytes()[1:]
            fixture.manifest.write_bytes(raw)
            self.assertEqual(read_product_atlas_summary(fixture.root, sha256(raw).hexdigest())['status'],
                             'not_verified')


class ProductAtlasMachineTests(unittest.IsolatedAsyncioTestCase):
    async def test_unix_machine_pages_and_exact_detail_while_source_can_disappear(self):
        from pilotsuite.core.product_atlas import serve_product_atlas

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            raw = b'Second allowlisted claim.'
            second = reference('second-public-guide', 1, raw)
            fixture.store.baseline('second-public-guide', second, raw)
            pin = fixture.write_manifest([fixture.ref, second])
            before = fixture.db.read_bytes()
            async with serve_product_atlas(fixture.root, pin, peer_uid=os.geteuid()) as path:
                if path is None:
                    self.fail('machine listener disabled')
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                async with aiohttp.ClientSession(connector=aiohttp.UnixConnector(path=str(path))) as client:
                    async def post(operation, body):
                        async with client.post(f'http://localhost/api/v1/local-knowledge/{operation}', json=body) as res:
                            self.assertEqual(res.headers['Cache-Control'], 'no-store')
                            return res.status, await res.json()

                    self.assertEqual(await post('catalog', {'limit': 1}),
                                     (200, {'references': [fixture.ref], 'next_after': 1}))
                    self.assertEqual(await post('catalog', {'limit': 1, 'after': 1}),
                                     (200, {'references': [second], 'next_after': None}))
                    self.assertEqual(await post('catalog', {'after': True}), (400, {'error': 'invalid_request'}))
                    self.assertEqual(await post('catalog', {'scope': 'foreign'}), (400, {'error': 'invalid_request'}))
                    self.assertEqual(await post('detail', {'reference': fixture.ref}),
                                     (200, {'reference': fixture.ref, 'original_bytes_hex': fixture.original.hex()}))
                    self.assertEqual(await post('detail', {'reference': fixture.hidden}), (404, {'error': 'not_found'}))
                    manifest = fixture.manifest.read_bytes()
                    fixture.manifest.unlink()
                    self.assertEqual(await post('catalog', {}), (503, {'error': 'knowledge_store_unavailable'}))
                    fixture.manifest.write_bytes(manifest)
                    fixture.manifest.chmod(0o600)
                    self.assertEqual(await post('catalog', {}),
                                     (200, {'references': [fixture.ref, second], 'next_after': None}))
                    url = 'http://localhost/api/v1/local-knowledge/'
                    async with client.post(url + 'baseline', json={}) as res:
                        self.assertEqual(res.status, 404)
                    async with client.get(url + 'catalog') as res:
                        self.assertEqual(res.status, 405)
                    async with client.post(url + 'catalog', json={}, headers={'Origin': 'http://localhost'}) as res:
                        self.assertEqual(res.status, 403)
                self.assertEqual(fixture.db.read_bytes(), before)
            self.assertFalse(path.exists())

    async def test_unix_machine_requires_explicit_kernel_peer_and_never_touches_denied_source(self):
        from unittest.mock import patch
        from pilotsuite.core.product_atlas import serve_product_atlas

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            path = fixture.directory / 'read.sock'
            with patch('pilotsuite.core.product_atlas._load', side_effect=AssertionError('unexpected source read')):
                async with serve_product_atlas(fixture.root, fixture.pin) as disabled:
                    self.assertIsNone(disabled)
                    self.assertFalse(path.exists())
                async with serve_product_atlas(fixture.root, fixture.pin, peer_uid=os.geteuid() + 1) as socket_path:
                    async with aiohttp.ClientSession(connector=aiohttp.UnixConnector(path=str(socket_path))) as client:
                        async with client.post('http://localhost/api/v1/local-knowledge/catalog', json={},
                                               headers={'X-Peer-UID': str(os.geteuid())}) as res:
                            self.assertEqual(res.status, 403)
                            self.assertEqual(await res.json(), {'error': 'local_knowledge_access_required'})
            self.assertFalse(path.exists())

    async def test_group_socket_directory_keeps_product_files_out_of_peer_path(self):
        from pilotsuite.core.product_atlas import serve_product_atlas

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            handoff = fixture.root / 'peer'
            handoff.mkdir(mode=0o710)
            handoff.chmod(0o710)
            async with serve_product_atlas(fixture.root, fixture.pin, peer_uid=os.geteuid(),
                                           socket_directory=handoff) as path:
                if path is None:
                    self.fail('machine listener disabled')
                self.assertEqual(path, handoff / 'read.sock')
                self.assertEqual(path.stat().st_mode & 0o777, 0o660)
                self.assertEqual(path.stat().st_gid, handoff.stat().st_gid)
                self.assertEqual(list(handoff.iterdir()), [path])
                self.assertEqual(fixture.directory.stat().st_mode & 0o777, 0o700)
                async with aiohttp.ClientSession(connector=aiohttp.UnixConnector(path=str(path))) as client:
                    async with client.post('http://localhost/api/v1/local-knowledge/catalog', json={}) as res:
                        self.assertEqual(res.status, 200)
            self.assertFalse(path.exists())

    async def test_machine_listener_does_not_replace_preexisting_path(self):
        from pilotsuite.core.product_atlas import serve_product_atlas

        with tempfile.TemporaryDirectory(prefix='p') as folder:
            fixture = PublicationFixture(Path(folder))
            path = fixture.directory / 'read.sock'
            path.write_bytes(b'other owner')
            with self.assertRaises(OSError):
                async with serve_product_atlas(fixture.root, fixture.pin, peer_uid=os.geteuid()):
                    self.fail('unexpected listening socket')
            self.assertEqual(path.read_bytes(), b'other owner')

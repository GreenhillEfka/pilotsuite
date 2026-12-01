from copy import deepcopy
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import sqlite3
from threading import Thread
from typing import cast
import unittest

from pilotsuite.core.evidence_store import EvidenceStore
from test_evidence_bundle import reference, SCOPE
from pilotsuite.core import knowledge_query as query

E0 = '2026-01-01T00:00:00Z'
K0 = '2026-01-01T10:00:00Z'
E1 = '2026-01-02T18:20:00Z'
K1 = '2026-01-02T19:01:59Z'
KR = '2026-01-02T19:02:00Z'
NOW = '2026-01-02T19:03:00Z'
BEFORE = '2025-12-31T23:59:59Z'


class QueryTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.store = EvidenceStore(self.db)
        self.store.initialize()
        self.catalog = query.KnowledgeCatalog(self.db)
        self.catalog.initialize()
        self.scope = query.Scope(SCOPE['project_id'], SCOPE['instance_id'], SCOPE['knowledge_area_id'], 'retro')
        self.denied = set()
        self.grants = {'search', 'detail'}
        self.trace = []
        self.engine = query.KnowledgeQuery(
            self.catalog, grant=lambda op, scope: op in self.grants and scope == self.scope,
            authorize=lambda op, ref: (op, ref['revision']) not in self.denied,
            clock=lambda: NOW, observe=lambda *args: self.trace.append(args))

    def add(self, revision, *, claim=None, known=K0, start: str | None = E0, end=None,
            confirmed=True, supersedes=(), scope=None, text='nachlauf', point_at=None):
        scope = self.scope if scope is None else scope
        payload = text.encode()
        ref = reference(revision)
        ref.update(scope=scope.evidence_scope(), known_at=known, observed_at=K0)
        ref['hash']['digest'] = sha256(payload).hexdigest()
        ref.pop('valid_from', None)
        if start is not None:
            ref['valid_from'] = start
        if end is not None:
            ref['valid_to'] = end
        self.store.append(ref, payload)
        self.catalog.register(scope, claim or revision, ref, point_at=point_at)
        if confirmed:
            self.catalog.confirm(scope, ref, known, supersedes=supersedes)
        return ref, payload

    def basis(self):
        old = self.add('O', claim='rule', text='nachlauf vier minuten im arbeitsbereich laut archivierter regel')
        new = self.add('N', claim='rule', known=KR, confirmed=False,
                       text='nachlauf zwei minuten im arbeitsbereich laut freigegebener wartungsnotiz')
        strong = 'nachlauf nachlauf nachlauf'
        self.add('F', scope=query.Scope(self.scope.project_id, self.scope.instance_id, 'foreign', 'retro'), text=strong)
        self.add('X', known=KR, end=E1, text=strong)
        self.add('Z', start='2099-01-01T00:00:00Z', text=strong)
        self.add('U', known='2026-01-03T00:00:00Z', text=strong)
        self.add('B', scope=query.Scope(self.scope.project_id, self.scope.instance_id, self.scope.knowledge_area_id,
                                        'other'), text=strong)
        return old, new

    def approve(self, old, new, at=KR):
        self.catalog.confirm(self.scope, new[0], at, supersedes=(old[0],))

    def history(self, e=E1, k=KR, **kwargs):
        return self.engine.history(self.scope, 'nachlauf', query.Stand('damals', e, k), **kwargs)

    @staticmethod
    def ids(result):
        return tuple(record.reference['revision'] for record in result.hits)

    def detail(self, ref):
        result = self.engine.archive(self.scope, ref)
        self.assertIsNotNone(result)
        return cast(query.ArchiveDetail, result).record

    def test_live_excludes_proposal_then_uses_confirmed_revision(self):
        old, new = self.basis()
        self.assertEqual(self.ids(self.engine.live(self.scope, 'nachlauf')), ('O',))
        self.approve(old, new)
        self.assertEqual(self.ids(self.engine.live(self.scope, 'nachlauf')), ('N',))

    def test_archive_reads_exact_original_without_ranking_or_time_filter(self):
        old, new = self.basis()
        self.approve(old, new)
        self.assertEqual(self.detail(old[0]).payload, old[1])
        self.assertEqual(self.detail(new[0]).reference, new[0])
        self.assertEqual(self.trace, [])
        self.grants = {'search'}
        self.assertIsNone(self.engine.archive(self.scope, old[0]))

    def test_history_uses_both_clocks_including_equal_known_and_excluding_equal_end(self):
        old, new = self.basis()
        self.approve(old, new)
        self.assertEqual(self.ids(self.history(k=K1)), ('O',))
        self.assertEqual(self.ids(self.history(k='2026-01-02T20:02:00+01:00')), ('N',))
        self.assertEqual(self.ids(self.history(e=BEFORE)), ())

    def test_compare_keeps_empty_and_different_sides_separate(self):
        old, new = self.basis()
        self.approve(old, new)
        left = query.Stand('alt', E1, K1)
        right = query.Stand('neu', E1, KR)
        a, b = self.engine.compare(self.scope, 'nachlauf', left, right)
        self.assertEqual((a.stand.label, b.stand.label), ('alt', 'neu'))
        self.assertEqual((self.ids(a), self.ids(b)), (('O',), ('N',)))
        a, b = self.engine.compare(self.scope, 'nachlauf', query.Stand('leer', BEFORE, KR), right)
        self.assertEqual((self.ids(a), self.ids(b)), ((), ('N',)))

    def test_conflict_not_collapsed_by_top_one_or_resolved_retroactively(self):
        c2, _ = self.add('C2', claim='conflict', text='sechs minuten')
        c1, _ = self.add('C1', claim='conflict', text='nachlauf zwei minuten')
        self.add('R', claim='conflict', known=NOW, supersedes=(c1, c2), text='nachlauf drei minuten')
        result = self.history(limit=1)
        self.assertEqual(self.ids(result), ())
        self.assertEqual([[p.reference['revision'] for p in group] for group in result.conflicts], [['C1', 'C2']])
        self.assertEqual(self.ids(self.history(k=NOW)), ('R',))
        self.denied.add(('search', 'C2'))
        result = self.history(limit=1)
        self.assertEqual((self.ids(result), result.conflicts), ((), ()))

    def test_damaged_or_denied_successor_does_not_reactivate_old_version(self):
        old, new = self.basis()
        self.approve(old, new)
        self.denied.add(('search', 'N'))
        self.assertEqual(self.ids(self.history()), ())
        self.denied.clear()
        self.db.execute('UPDATE evidence_revisions SET payload=? WHERE envelope LIKE ?', (b'damaged', '%"revision":"N"%'))
        self.assertEqual(self.ids(self.history()), ())
        self.assertIsNone(self.engine.archive(self.scope, new[0]))
        self.assertEqual(self.detail(old[0]).payload, old[1])

    def test_hybrid_and_outage_score_only_admitted_passages(self):
        old, new = self.basis()
        self.approve(old, new)
        batches = []

        def embed(batch):
            batches.append(batch)
            return ((1, 0), (0.6, 0.8))

        self.engine.embed = embed
        hybrid = self.history(k=NOW, limit=1)
        self.assertEqual((hybrid.retrieval, self.ids(hybrid)), ('hybrid', ('N',)))
        self.assertEqual(batches, [('nachlauf', new[1].decode())])
        self.assertEqual(self.trace, [('bm25_input', ('N',)), ('vector_input', ('N',)),
                                      ('fusion_input', ('N',), ('N',))])
        self.trace.clear()

        def unavailable(batch):
            batches.append(batch)
            raise ConnectionRefusedError('test outage')

        self.engine.embed = unavailable
        fallback = self.history(k=NOW, limit=1)
        self.assertEqual((fallback.retrieval, self.ids(fallback)), ('fulltext', ('N',)))
        self.assertEqual(batches[0], batches[1])
        self.assertEqual(self.trace, [('bm25_input', ('N',)), ('vector_input', ('N',)), ('embedding_unavailable',)])
        self.trace.clear()
        empty = self.history(e=BEFORE, k=NOW)
        self.assertEqual(self.ids(empty), ())
        self.assertEqual((self.trace, len(batches)), ([], 2))

    def test_invalid_request_denied_scope_and_archive_tampering_never_open_payload(self):
        ref, _ = self.add('O')
        tampered = deepcopy(ref)
        tampered['locator']['passage_id'] = 'nonexistent'
        self.assertIsNone(self.engine.archive(self.scope, tampered))
        self.assertIsNone(self.engine.archive(self.scope, dict(ref, revision='latest')))
        statements = []
        self.db.set_trace_callback(statements.append)
        with self.assertRaises(ValueError):
            self.history(k='2026-01-02T19:01:59')
        self.grants.clear()
        self.assertIsNone(self.engine.archive(self.scope, ref))
        self.assertEqual(self.ids(self.history()), ())
        self.assertEqual(statements, [])

    def test_restricted_cohort_does_not_become_a_single_winner_after_revocation(self):
        self.add('A', claim='conflict')
        self.add('B', claim='conflict')

        def revoked(batch):
            self.denied.add(('search', 'B'))
            return ((1, 0),) * len(batch)

        self.engine.embed = revoked
        result = self.history(limit=1)
        self.assertEqual((self.ids(result), result.conflicts), ((), ()))

    def test_point_is_only_searchable_at_its_attested_instant(self):
        self.add('P', start=None, point_at=K0)
        self.add('A', start=None)  # A source acquisition time is not an event time.
        self.assertEqual(self.ids(self.history(e=K0)), ('P',))
        self.assertEqual(self.ids(self.history()), ())

    def test_compare_rechecks_right_before_sending_to_embedder(self):
        old, new = self.basis()
        self.approve(old, new)
        batches = []

        def revoke_right(batch):
            batches.append(batch)
            self.denied.add(('search', 'N'))
            return ((1, 0),) * len(batch)

        self.engine.embed = revoke_right
        a, b = self.engine.compare(self.scope, 'nachlauf', query.Stand('alt', E1, K1),
                                   query.Stand('neu', E1, KR))
        self.assertEqual((self.ids(a), self.ids(b)), (('O',), ()))
        self.assertEqual(batches, [('nachlauf', old[1].decode())])

    def test_confirmation_and_source_knowledge_are_separate_clocks(self):
        old = self.add('O', claim='rule')
        new = self.add('N', claim='rule', known=K1, confirmed=False)
        self.approve(old, new)
        self.assertEqual(self.ids(self.history(k=K1)), ('O',))
        self.assertEqual(self.ids(self.history(k=KR)), ('N',))

    def test_revision_supersession_is_limited_to_successors_effective_interval(self):
        old = self.add('O', claim='rule')
        self.add('N', claim='rule', start=E1, end=NOW, supersedes=(old[0],))
        self.assertEqual(self.ids(self.history(e=K0)), ('O',))
        self.assertEqual(self.ids(self.history()), ('N',))
        self.assertEqual(self.ids(self.history(e=NOW)), ('O',))

    def test_loopback_ollama_protocol_and_http_failure(self):
        old, new = self.basis()
        self.approve(old, new)
        requests = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                requests.append((self.path, request))
                self.send_response(200 if len(requests) == 1 else 503)
                self.end_headers()
                self.wfile.write(b'{"embeddings":[[1,0],[0.6,0.8]]}')

            def log_message(self, format, *args):
                pass

        from pilotsuite.core.ollama_embeddings import OllamaEmbedder

        with HTTPServer(('127.0.0.1', 0), Handler) as server:
            thread = Thread(target=server.serve_forever, kwargs={'poll_interval': 0.01})
            thread.start()
            try:
                self.engine.embed = OllamaEmbedder('test-embeddings', port=server.server_port)
                first, second = self.history(limit=1), self.history(limit=1)
            finally:
                server.shutdown()
                thread.join()
        self.assertEqual((first.retrieval, second.retrieval), ('hybrid', 'fulltext'))
        self.assertEqual((self.ids(first), self.ids(second)), (('N',), ('N',)))
        self.assertEqual(requests, [('/api/embed', {'model': 'test-embeddings', 'truncate': False,
                                                    'input': ['nachlauf', new[1].decode()]})] * 2)

    def test_unusable_vectors_use_fulltext_without_fusion(self):
        self.add('A')
        self.engine.embed = lambda _: [(1, 0), (float('nan'), 0)]
        fallback = self.history()
        self.assertEqual((fallback.retrieval, self.ids(fallback)), ('fulltext', ('A',)))
        self.assertNotIn('fusion_input', [event[0] for event in self.trace])

    def test_vector_branch_can_retrieve_passage_without_a_lexical_match(self):
        self.add('A', text='ventilator ausschaltverzögerung')
        self.assertEqual(self.ids(self.history()), ())
        self.engine.embed = lambda _: [(1, 0), (1, 0)]
        self.assertEqual(self.ids(self.history()), ('A',))
        self.assertIn(('fusion_input', (), ('A',)), self.trace)

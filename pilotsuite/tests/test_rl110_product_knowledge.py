"""RL-110 uses the product entrypoint, not the PS-012 HTTP lab."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import secrets
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from threading import Barrier
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = json.loads(Path(__file__).with_name('fixtures').joinpath('rl110_sources.json').read_bytes())
OLD, NEW, RIVAL = FIXTURE['records']
SCOPE = ['pilotsuite-lab', 'fixture', 'retro', 'demo-hardware-A']
CLAIM = 'retro-nachlauf'
POLICY = 'knowledge-lab-v1'
PREFIX = '/api/v1/local-knowledge/'
DB_NAME = 'knowledge.sqlite3'


class ProductKnowledgeTests(unittest.TestCase):
    @contextmanager
    def app(self, data, *, mode: str | None='rw', scope=SCOPE, endpoint=None, log_lines=None):
        if endpoint is None:
            with socket.socket() as sock:
                sock.bind(('127.0.0.1', 0))
                port = sock.getsockname()[1]
            token = secrets.token_urlsafe(32)
        else:
            port, token = endpoint
        env = dict(os.environ, PYTHONPATH=str(ROOT), SUPERVISOR_TOKEN='',
                   PILOTSUITE_HOST='127.0.0.1', PILOTSUITE_PORT=str(port),
                   PILOTSUITE_DATA_DIR=str(data), PILOTSUITE_OPTIONS=str(data / 'absent.json'),
                   PILOTSUITE_LOCAL_KNOWLEDGE_MODE=mode or '',
                   PILOTSUITE_LOCAL_KNOWLEDGE_SCOPE=json.dumps(scope),
                   PILOTSUITE_LOCAL_KNOWLEDGE_POLICY=POLICY,
                   PILOTSUITE_LOCAL_KNOWLEDGE_TOKEN=token)
        if mode is None:
            for setting in tuple(env):
                if setting.startswith('PILOTSUITE_LOCAL_KNOWLEDGE_'):
                    del env[setting]
        origin = f'http://127.0.0.1:{port}'
        opener = build_opener(ProxyHandler({}))

        def send(path, body=None, *, auth=True, headers=None):
            request = Request(origin + (path if path.startswith('/') else PREFIX + path),
                              data=None if body is None else json.dumps(body).encode(),
                              headers={'Content-Type': 'application/json',
                                       **({'Authorization': 'Bearer ' + token} if auth else {}),
                                       **(headers or {})})
            try:
                response = opener.open(request, timeout=8)
            except HTTPError as exc:
                response = exc
            with response:
                raw = response.read()
                return response.status, json.loads(raw) if response.headers.get_content_type() == 'application/json' else None

        with tempfile.TemporaryFile() as log:
            proc = subprocess.Popen([sys.executable, '-B', '-m', 'pilotsuite.app'], cwd=ROOT,
                                    env=env, stdout=log, stderr=subprocess.STDOUT)
            try:
                deadline = time.monotonic() + 12
                while time.monotonic() < deadline and proc.poll() is None:
                    try:
                        if send('/health')[0] == 200 and proc.poll() is None:
                            break
                    except URLError:
                        time.sleep(.05)
                else:
                    log.seek(0)
                    self.fail('PilotSuite failed to start: ' + log.read().decode(errors='replace'))
                yield send, proc.pid
            finally:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
                if log_lines is not None:
                    log.seek(0)
                    log_lines.extend(log.read().decode(errors='replace').splitlines())

    def expect(self, send, path, body=None, status=200):
        actual_status, value = send(path, body)
        self.assertEqual(actual_status, status, value)
        return value

    def seed(self, send):
        return self.expect(send, 'baseline', {'claim': CLAIM, **OLD}, 201)

    def propose(self, send, record):
        return self.expect(send, 'proposals', {'claim': CLAIM, 'base_revision': 1,
                                               'base_reference': OLD['reference'], **record}, 201)

    def decide(self, send, row, action='approve'):
        return self.expect(send, 'proposals/' + row['id'] + '/decision', {'action': action})

    def stand(self, label, effective, known):
        return {'label': label, 'effective_at': effective, 'as_known_at': known}

    def compare(self, send, known_new, known_old):
        effective_old, effective_new = '2026-01-01T23:59:59Z', '2026-01-02T00:00:00Z'
        stands = [self.stand('Sachzeit davor', effective_old, known_new),
                  self.stand('Sachzeit danach', effective_new, known_new),
                  self.stand('Kenntniszeit davor', effective_new, known_old),
                  self.stand('Kenntniszeit danach', effective_new, known_new)]
        results = []
        for i in (0, 2):
            results.extend(self.expect(send, 'compare', {'question': FIXTURE['question'],
                                                          'left': stands[i], 'right': stands[i + 1]}))
        for stand, result in zip(stands, results, strict=True):
            self.assertEqual(result['stand']['label'], stand['label'])
            for axis in ('effective_at', 'as_known_at'):
                self.assertEqual(datetime.fromisoformat(result['stand'][axis]), datetime.fromisoformat(stand[axis]))
            self.assertEqual((result['retrieval'], result['conflicts']), ('fulltext', []))
        return results

    def assert_hits(self, results, records):
        self.assertEqual([out['hits'] for out in results], [[item['reference']] for item in records])

    def published(self, db_path):
        with closing(sqlite3.connect(db_path.as_uri() + '?mode=ro', uri=True)) as db:
            return tuple(db.execute(f'SELECT * FROM {table} ORDER BY 1').fetchall()
                         for table in ('knowledge_heads', 'knowledge_versions', 'evidence_revisions'))

    def readback(self, send, a, b, known_new):
        known_old = (datetime.fromisoformat(known_new) - timedelta(microseconds=1)).isoformat()
        outputs = self.compare(send, known_new, known_old)
        self.assert_hits(outputs, [OLD, NEW, OLD, NEW])
        details = [self.expect(send, 'detail', {'reference': item['reference']}) for item in (OLD, NEW)]
        self.assertEqual(details, [OLD, NEW])
        for record in details:
            ref = record['reference']
            self.assertEqual(sha256(bytes.fromhex(record['original_bytes_hex'])).hexdigest(), ref['hash']['digest'])
            wrong = deepcopy(ref)
            wrong['locator']['passage_id'] = wrong['coverage']['passage_id'] = 'different'
            self.expect(send, 'detail', {'reference': wrong}, 404)
            wrong = deepcopy(ref)
            wrong['scope']['project_id'] = 'different'
            self.expect(send, 'detail', {'reference': wrong}, 404)
        self.expect(send, 'detail', {'reference': RIVAL['reference']}, 404)
        proposals = [self.expect(send, 'proposals/' + item['id']) for item in (a, b)]
        self.assertEqual([item['candidate'] for item in proposals], [NEW, RIVAL])
        self.assertEqual([item['base_reference'] for item in proposals], [OLD['reference']] * 2)
        return outputs, details, proposals

    def test_product_approval_publishes_exact_frozen_source(self):
        with tempfile.TemporaryDirectory() as temp, self.app(Path(temp)) as (send, _):
            self.assertEqual(self.seed(send), {'revision': 1, 'reference': OLD['reference']})
            proposal = self.propose(send, NEW)
            self.assertEqual(proposal['base_reference'], OLD['reference'])
            self.assertEqual(proposal['candidate'], NEW)
            self.expect(send, 'detail', {'reference': NEW['reference']}, 404)
            now = datetime.now(timezone.utc).isoformat()
            self.assert_hits(self.compare(send, now, now), [OLD] * 4)
            # Approval supplies no resubmitted source or timestamp to substitute for the frozen original.
            fixed = self.decide(send, proposal)
            self.assertEqual((fixed['status'], fixed['reason'], fixed['head_before'], fixed['result_revision']),
                             ('approved', 'review_approved', 1, 2))
            self.assertEqual(self.decide(send, proposal), fixed)
            self.assertEqual(self.expect(send, 'detail', {'reference': NEW['reference']}), NEW)
            self.assertEqual(self.expect(send, 'detail', {'reference': OLD['reference']}), OLD)
            before = (datetime.fromisoformat(fixed['decided_at']) - timedelta(microseconds=1)).isoformat()
            self.assert_hits(self.compare(send, fixed['decided_at'], before), [OLD, NEW, OLD, NEW])

    def test_atlas_reads_all_published_revisions_without_review_or_write_access(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            with self.app(root) as (send, _):
                self.seed(send)
                published = self.propose(send, NEW)
                fixed = self.decide(send, published)
                assert isinstance(fixed, dict)
                self.expect(send, 'catalog', {}, 403)
                pending = self.expect(send, 'proposals', {
                    'claim': CLAIM, 'base_revision': 2, 'base_reference': NEW['reference'], **RIVAL
                }, 201)
                assert isinstance(pending, dict)
            digest = sha256((root / DB_NAME).read_bytes()).hexdigest()
            with self.app(root, mode=None) as (send, _):
                self.assertEqual(send('/health', auth=False)[0], 200)
                self.expect(send, 'catalog', {}, 403)
            with self.app(root, mode='atlas-ro') as (send, _):
                self.assertEqual(send('catalog', {}, auth=False)[0], 403)
                self.assertEqual(send('catalog', {}, headers={'Authorization':'Bearer ' + secrets.token_urlsafe(32)})[0], 403)
                self.expect(send, '/api/v1/status', status=403)  # Atlas is not an Ingress principal.
                self.expect(send, 'catalog', {'after': True}, 400)
                self.expect(send, 'catalog', {'limit': 0}, 400)
                self.expect(send, 'catalog', {'scope': SCOPE}, 400)
                first = self.expect(send, 'catalog', {'limit': 1})
                assert isinstance(first, dict)
                self.assertEqual(first['references'], [OLD['reference']])
                self.assertIsNotNone(first['next_after'])
                last = self.expect(send, 'catalog', {'after': first['next_after'], 'limit': 1})
                assert isinstance(last, dict)
                self.assertEqual(last, {'references': [NEW['reference']], 'next_after': None})
                self.assertEqual(self.expect(send, 'catalog', {}), {
                    'references': [OLD['reference'], NEW['reference']], 'next_after': None})
                self.assertEqual(len({r['source_id'] for r in first['references']+last['references']}), 2)
                for record in (OLD, NEW):
                    result = self.expect(send, 'detail', {'reference': record['reference']})
                    assert isinstance(result, dict)
                    self.assertEqual(result, record)
                    self.assertEqual(sha256(bytes.fromhex(result['original_bytes_hex'])).hexdigest(),
                                     result['reference']['hash']['digest'])
                before = (datetime.fromisoformat(fixed['decided_at']) - timedelta(microseconds=1)).isoformat()
                self.assert_hits(self.compare(send, fixed['decided_at'], before), [OLD, NEW, OLD, NEW])
                self.expect(send, 'detail', {'reference': RIVAL['reference']}, 404)
                self.expect(send, 'proposals/' + pending['id'], status=403)
                self.expect(send, 'proposals/' + pending['id'] + '/decision', {'action': 'approve'}, 405)
                self.expect(send, 'baseline', {'claim': 'other', **RIVAL}, 405)
                self.assertEqual(send('/health', auth=False)[0], 200)
            with self.app(root, mode=None) as (send, _):
                self.assertEqual(send('/health', auth=False)[0], 200)
                self.expect(send, 'detail', {'reference': OLD['reference']}, 403)
            self.assertEqual(sha256((root / DB_NAME).read_bytes()).hexdigest(), digest)

    def test_stale_loser_and_full_readback_from_cold_sqlite_restore(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            live_dir, restored_dir = root / 'live', root / 'restored'
            restored_dir.mkdir()
            active, backup, restored = live_dir / DB_NAME, root / 'backup.sqlite3', restored_dir / DB_NAME
            with self.app(live_dir) as (send, live_pid):
                self.seed(send)
                a, b = self.propose(send, NEW), self.propose(send, RIVAL)
                fixed = self.decide(send, a)
                published = self.published(active)
                stale = self.decide(send, b)
                self.assertEqual((stale['status'], stale['reason'], stale['head_before'], stale['result_revision']),
                                 ('rejected', 'stale_base', 2, None))
                self.assertEqual(self.decide(send, b), stale)
                self.assertEqual(self.published(active), published)
                self.assertEqual([len(rows) for rows in published], [1, 2, 2])
                before = self.readback(send, a, b, fixed['decided_at'])
                self.assertEqual([item['decision'] for item in before[2]], [fixed, stale])
                with closing(sqlite3.connect(active.as_uri() + '?mode=ro', uri=True)) as source, \
                        closing(sqlite3.connect(backup)) as dest:
                    source.backup(dest)

            self.assertFalse(restored.exists())
            with closing(sqlite3.connect(backup.as_uri() + '?mode=ro', uri=True)) as source, \
                    closing(sqlite3.connect(restored)) as dest:
                source.backup(dest)
                self.assertEqual(dest.execute('PRAGMA integrity_check').fetchall(), [('ok',)])
            self.assertEqual(len({p.stat().st_ino for p in (active, backup, restored)}), 3)
            active.unlink()
            backup.unlink()
            digest = sha256(restored.read_bytes()).hexdigest()
            with self.app(restored_dir, mode='ro') as (send, restored_pid):
                self.assertNotEqual(live_pid, restored_pid)
                self.assertEqual(self.readback(send, a, b, fixed['decided_at']), before)
                self.expect(send, 'proposals/' + a['id'] + '/decision', {'action': 'approve'}, 405)
            self.assertEqual(sha256(restored.read_bytes()).hexdigest(), digest)
            with self.assertRaisesRegex(AssertionError, 'configured authority does not match'):
                with self.app(restored_dir, mode='ro', scope=[*SCOPE[:3], 'other-binding']):
                    self.fail('Wrong binding started')
            self.assertEqual(sha256(restored.read_bytes()).hexdigest(), digest)

    def test_two_app_processes_racing_on_one_base_only_publish_one_revision(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            with self.app(root) as (one, _), self.app(root) as (two, _):
                self.seed(one)
                a, b = self.propose(one, NEW), self.propose(two, RIVAL)
                gate = Barrier(2, timeout=5)

                def race(send, row):
                    gate.wait()
                    return self.decide(send, row)

                with ThreadPoolExecutor(max_workers=2) as pool:
                    futures = [pool.submit(race, one, a), pool.submit(race, two, b)]
                    rows = [future.result(timeout=12) for future in futures]
                self.assertCountEqual([(row['status'], row['reason'], row['head_before'], row['result_revision'])
                                       for row in rows], [('approved', 'review_approved', 1, 2),
                                                          ('rejected', 'stale_base', 2, None)])
                self.assertEqual([len(rows) for rows in self.published(root / DB_NAME)], [1, 2, 2])
                for row, record in zip(rows, (NEW, RIVAL), strict=True):
                    approval = row['status'] == 'approved'
                    detail = self.expect(one, 'detail', {'reference': record['reference']}, 200 if approval else 404)
                    if approval:
                        self.assertEqual(detail, record)

    def test_failed_decision_insert_rolls_back_head_evidence_and_catalog(self):
        with tempfile.TemporaryDirectory() as temp, self.app(Path(temp)) as (send, _):
            self.seed(send)
            proposal = self.propose(send, NEW)
            path = Path(temp) / DB_NAME
            published = self.published(path)
            with closing(sqlite3.connect(path)) as db:
                db.execute('''CREATE TRIGGER stop_decision BEFORE INSERT ON knowledge_decisions
                    BEGIN SELECT RAISE(ABORT, 'intentional test failure'); END''')
                self.expect(send, 'proposals/' + proposal['id'] + '/decision', {'action': 'approve'}, 409)
                self.assertEqual(self.published(path), published)
                self.assertEqual(self.expect(send, 'proposals/' + proposal['id']), proposal)
                self.expect(send, 'detail', {'reference': NEW['reference']}, 404)
                db.execute('DROP TRIGGER stop_decision')
            self.assertEqual(self.decide(send, proposal)['result_revision'], 2)

    def test_local_capability_and_exact_input_fail_closed(self):
        with tempfile.TemporaryDirectory() as temp, self.app(Path(temp)) as (send, _):
            body = {'claim': CLAIM, **OLD}
            self.assertEqual(send('baseline', body, auth=False)[0], 403)
            self.assertEqual(send('baseline', body, auth=False,
                                  headers={'X-Forwarded-For': '127.0.0.1', 'X-Role': 'reviewer',
                                           'Authorization': 'Bearer invalid'})[0], 403)
            self.assertEqual(send('/api/v1/status')[0], 403)  # no widened loopback Ingress access
            self.seed(send)
            self.expect(send, 'baseline', body, 409)
            payload = {'claim': CLAIM, 'base_revision': 1, 'base_reference': OLD['reference'], **NEW}
            self.expect(send, 'proposals', payload | {'original_bytes_hex': '00'}, 400)
            wrong = deepcopy(OLD['reference'])
            wrong['locator']['passage_id'] = wrong['coverage']['passage_id'] = 'different'
            self.expect(send, 'proposals', payload | {'base_reference': wrong}, 409)
            proposal = self.propose(send, NEW)
            path = 'proposals/' + proposal['id'] + '/decision'
            self.expect(send, path, {'action': 'approve', 'reference': RIVAL['reference']}, 400)
            self.assertEqual(self.expect(send, 'proposals/' + proposal['id']), proposal)
            rejection = self.decide(send, proposal, 'reject')
            self.assertEqual((rejection['status'], rejection['reason']), ('rejected', 'review_rejected'))
            self.assertEqual(self.decide(send, proposal), rejection)
            self.expect(send, 'detail', {'reference': NEW['reference']}, 404)

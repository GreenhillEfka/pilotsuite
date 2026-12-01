"""Product HTTP review -> local maintenance -> cold product HTTP, no seed."""
from copy import deepcopy
from contextlib import closing
from datetime import datetime, timedelta
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from typing import Any

import test_rl110_product_knowledge as rl


class KnowledgeBackupTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.donor = self.directory('donor')
        self.target = self.directory('target')
        self.artifact = self.directory('survivor') / 'confirmed.json'
        # Reuse the RL-110 HTTP client and validation, not its manual SQLite backup.
        self.http = rl.ProductKnowledgeTests()

    def directory(self, name):
        path = self.root / name
        path.mkdir(mode=0o700)
        return path

    def command(self, op, data, digest=None, *, artifact=None, scope=rl.SCOPE,
                mode='rw', host='127.0.0.1', supervisor='', status=0) -> Any:
        env = dict(os.environ, PYTHONPATH=str(rl.ROOT), SUPERVISOR_TOKEN=supervisor,
                   PILOTSUITE_HOST=host, PILOTSUITE_DATA_DIR=str(data),
                   PILOTSUITE_LOCAL_KNOWLEDGE_MODE=mode,
                   PILOTSUITE_LOCAL_KNOWLEDGE_SCOPE=json.dumps(scope),
                   PILOTSUITE_LOCAL_KNOWLEDGE_POLICY=rl.POLICY,
                   PILOTSUITE_LOCAL_KNOWLEDGE_TOKEN='A' * 43)
        args = [] if digest is None else ['--sha256', digest]
        result = subprocess.run([sys.executable, '-B', '-m', 'pilotsuite.knowledge_backup',
                                 op, str(artifact or self.artifact), *args],
                                cwd=rl.ROOT, env=env, capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, status, result.stderr)
        if status:
            self.assertEqual(result.stdout, '')
            return result.stderr.strip()
        self.assertEqual(result.stderr, '')
        return json.loads(result.stdout)

    def confirmed(self, send):
        self.assertEqual(self.http.seed(send), {'revision': 1, 'reference': rl.OLD['reference']})
        approved = self.http.propose(send, rl.NEW)
        decision = self.http.decide(send, approved)
        self.assertEqual((decision['status'], decision['reason'], decision['head_before'], decision['result_revision']),
                         ('approved', 'review_approved', 1, 2))
        return approved | {'status': 'approved', 'decision': decision}

    def readback(self, send, approved):
        known = approved['decision']['decided_at']
        prior = (datetime.fromisoformat(known) - timedelta(microseconds=1)).isoformat()
        self.assertGreater(datetime.fromisoformat(prior), datetime.fromisoformat(rl.NEW['reference']['known_at']))
        matrix = self.http.compare(send, known, prior)
        self.http.assert_hits(matrix, [rl.OLD, rl.NEW, rl.OLD, rl.NEW])
        evidence = [self.http.expect(send, 'detail', {'reference': item['reference']}) for item in (rl.OLD, rl.NEW)]
        self.assertEqual(evidence, [rl.OLD, rl.NEW])
        for item in evidence:
            self.assertEqual(sha256(bytes.fromhex(item['original_bytes_hex'])).hexdigest(),
                             item['reference']['hash']['digest'])
        wrong = deepcopy(rl.OLD['reference'])
        wrong['scope']['knowledge_area_id'] = 'different'
        self.assertEqual(send('detail', {'reference': wrong}), (404, {'error': 'not_found'}))
        self.assertEqual(send('detail', {'reference': rl.RIVAL['reference']}), (404, {'error': 'not_found'}))
        self.assertEqual(send('detail', {'reference': rl.OLD['reference']}, auth=False)[0], 403)
        state = self.http.expect(send, 'proposals/' + approved['id'])
        self.assertEqual(state, approved)
        return matrix, evidence, state

    def test_app_backup_survives_loss_and_cold_start(self):
        with self.http.app(self.donor) as (send, donor_pid):
            approved = self.confirmed(send)
            before = self.readback(send, approved)
            rejected, pending = [self.http.expect(send, 'proposals', {
                'claim': rl.CLAIM, 'base_revision': 2, 'base_reference': rl.NEW['reference'], **rl.RIVAL,
            }, 201) for _ in range(2)]
            self.assertEqual(self.http.decide(send, rejected, action='reject')['status'], 'rejected')
            # Other app data is outside this backup, even under the same data directory.
            (self.donor / 'options.json').write_text('{"sentinel":"OTHER_APP_DATA"}')
            exported = self.command('backup', self.donor)
        shutil.rmtree(self.donor)
        self.assertFalse((self.donor / rl.DB_NAME).exists())
        self.assertEqual(list(self.target.iterdir()), [])
        body = self.artifact.read_bytes()
        self.assertEqual(stat.S_IMODE(self.artifact.stat().st_mode), 0o600)
        self.assertEqual(exported['sha256'], sha256(body).hexdigest())
        self.assertEqual((exported['claims'], exported['revisions'], exported['approvals']), (1, 2, 1))
        self.assertEqual(exported['latest_confirmed_at'], approved['decision']['decided_at'])
        self.assertGreaterEqual(datetime.fromisoformat(exported['snapshot_at']),
                                datetime.fromisoformat(approved['decision']['decided_at']))
        for excluded in (rejected['id'], pending['id'], rl.RIVAL['original_bytes_hex'], 'OTHER_APP_DATA', 'A' * 43):
            self.assertNotIn(excluded.encode(), body)

        started = time.monotonic()
        self.assertEqual(self.command('restore', self.target, exported['sha256']), exported)
        self.assertEqual([path.name for path in self.target.iterdir()], [rl.DB_NAME])
        self.assertEqual(stat.S_IMODE((self.target / rl.DB_NAME).stat().st_mode), 0o600)
        target_digest = sha256((self.target / rl.DB_NAME).read_bytes()).hexdigest()
        with self.http.app(self.target, mode='ro') as (send, cold_pid):
            self.assertNotEqual(cold_pid, donor_pid)
            self.assertEqual(self.readback(send, approved), before)
            for row in (rejected, pending):
                self.assertEqual(send('proposals/' + row['id']), (404, {'error': 'not_found'}))
            self.assertEqual(send('proposals/' + approved['id'] + '/decision', {'action': 'approve'}),
                             (405, {'error': 'read_only'}))
            elapsed = time.monotonic() - started
        self.assertEqual(sha256((self.target / rl.DB_NAME).read_bytes()).hexdigest(), target_digest)
        print(json.dumps({'ps060': 'cold_readback_equal', 'versions': [1, 2],
                          'snapshot': exported, 'approval': approved['decision'],
                          'original_digests': [item['reference']['hash']['digest'] for item in before[1]],
                          'donor_pid': donor_pid, 'cold_pid': cold_pid,
                          'restore_to_last_http_ms': round(elapsed * 1000, 3)}, sort_keys=True), flush=True)

    def test_restore_refuses_corruption_wrong_binding_and_nonempty_target(self):
        with self.http.app(self.donor) as (send, _):
            self.confirmed(send)
            exported = self.command('backup', self.donor)
        digest = exported['sha256']
        self.assertIn('authority', self.command('restore', self.target, digest,
                                               scope=[*rl.SCOPE[:3], 'other-binding'], status=1))
        self.assertEqual(list(self.target.iterdir()), [])
        corrupted = self.artifact.parent / 'corrupted.json'
        doc = json.loads(self.artifact.read_bytes())
        # Second source only; the first valid revision must never be published by itself.
        doc['claims'][0]['revisions'][1]['original_bytes_hex'] = '00'
        raw = json.dumps(doc, ensure_ascii=True, separators=(',', ':'), sort_keys=True).encode('ascii')
        corrupted.write_bytes(raw)
        corrupted.chmod(0o600)
        self.assertIn('digest', self.command('restore', self.target, digest, artifact=corrupted, status=1))
        self.assertEqual(list(self.target.iterdir()), [])
        self.assertIn('invalid', self.command('restore', self.target, sha256(raw).hexdigest(),
                                             artifact=corrupted, status=1))
        self.assertEqual(list(self.target.iterdir()), [])
        wrong_approval = json.loads(self.artifact.read_bytes())
        wrong_approval['claims'][0]['revisions'][1]['review']['decision']['result_revision'] = 3
        raw = json.dumps(wrong_approval, ensure_ascii=True, separators=(',', ':'), sort_keys=True).encode('ascii')
        corrupted.write_bytes(raw)
        self.assertIn('invalid', self.command('restore', self.target, sha256(raw).hexdigest(),
                                             artifact=corrupted, status=1))
        self.assertEqual(list(self.target.iterdir()), [])
        with self.http.app(self.target) as (send, _):
            self.assertEqual(send('detail', {'reference': rl.NEW['reference']}), (404, {'error': 'not_found'}))
        target_before = {p.name: p.read_bytes() for p in self.target.iterdir() if p.is_file()}
        self.assertIn('empty', self.command('restore', self.target, digest, status=1))
        self.assertEqual({p.name: p.read_bytes() for p in self.target.iterdir() if p.is_file()}, target_before)

    def test_maintenance_boundaries(self):
        with self.http.app(self.donor) as (send, _):
            self.confirmed(send)
            for overrides in ({'mode': 'off'}, {'host': '0.0.0.0'}, {'supervisor': 'synthetic'}):
                self.assertIn('authority', self.command('backup', self.donor, status=1, **overrides))
            self.assertFalse(self.artifact.exists())
            inside = self.donor / self.artifact.name
            self.assertIn('separate', self.command('backup', self.donor, artifact=inside, status=1))
            self.assertFalse(inside.exists())
            self.command('backup', self.donor, mode='ro')
            saved = self.artifact.read_bytes()
            self.assertIn('exists', self.command('backup', self.donor, status=1))
            self.assertEqual(self.artifact.read_bytes(), saved)
        digest = sha256(saved).hexdigest()
        self.assertIn('authority', self.command('restore', self.target, digest, mode='ro', status=1))
        alias = self.artifact.with_name('alias.json')
        alias.symlink_to(self.artifact)
        self.assertIn('private regular file', self.command('restore', self.target, digest, artifact=alias, status=1))
        self.assertEqual(list(self.target.iterdir()), [])

    def test_backup_refuses_orphan_approval_instead_of_silently_omitting_it(self):
        with self.http.app(self.donor) as (send, _):
            approved = self.confirmed(send)
            # Simulate store damage, not a product review or import.
            with closing(sqlite3.connect(self.donor / rl.DB_NAME)) as db, db:
                db.execute('INSERT INTO knowledge_decisions SELECT ?, status, reason, head_before, '
                           'result_revision, decided_at FROM knowledge_decisions WHERE proposal_id=?',
                           ('f' * 32, approved['id']))
            self.assertIn('invalid', self.command('backup', self.donor, status=1))
            self.assertFalse(self.artifact.exists())

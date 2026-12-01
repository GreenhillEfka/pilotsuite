"""Local product review; one SQLite transaction owns every publication."""
from contextlib import closing, contextmanager
import json
import sqlite3
from uuid import uuid4

from .evidence_bundle import EvidenceInvalid, _positive, _time, _token
from .evidence_store import _encode, _event_key, _identity, _verify_bytes
from .knowledge_query import KnowledgeCatalog, KnowledgeQuery, _MAX_TEXT_BYTES, _local_reference, _utc_now


class ReviewConflict(ValueError):
    pass


class ProposalNotFound(LookupError):
    pass


class KnowledgeReview:
    """Exactly one configured local scope/policy; callers authenticate before entering.

    Only this writer owns the product store. The generic catalog still supports
    deliberate conflicts in other stores; it is not a substitute for review.
    """

    def __init__(self, path, scope, policy):
        self.path = path
        self.scope = scope
        self.policy = policy
        self.installation = _encode([1, scope.key(), policy])

    @contextmanager
    def _transaction(self, mode):
        with closing(sqlite3.connect(self.path.as_uri() + '?mode=' + mode, uri=True)) as db, db:
            db.row_factory = sqlite3.Row
            # Acquire the SQLite writer lock BEFORE reading the head. Readers take
            # a single snapshot, including both comparison sides and exact evidence.
            db.execute('BEGIN' if mode == 'ro' else 'BEGIN IMMEDIATE')
            yield db

    @staticmethod
    def _tables(db):
        return {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}

    def _check_installation(self, db, existing):
        tables = {'knowledge_installation', 'knowledge_heads', 'knowledge_proposals',
                  'knowledge_decisions', 'knowledge_versions', 'evidence_revisions'}
        if not tables <= existing or [row[0] for row in db.execute(
                'SELECT identity FROM knowledge_installation')] != [self.installation]:
            raise RuntimeError('Knowledge database schema or configured authority does not match')

    def open(self, *, read_only):
        with self._transaction('ro' if read_only else 'rwc') as db:
            existing = self._tables(db)
            if not existing and not read_only:
                self._initialize(db)
            else:
                self._check_installation(db, existing)

    def _initialize(self, db):
        catalog = KnowledgeCatalog(db)
        catalog.evidence.initialize()
        catalog.initialize()
        db.execute('CREATE TABLE knowledge_installation (identity TEXT PRIMARY KEY NOT NULL)')
        db.execute('INSERT INTO knowledge_installation VALUES (?)', (self.installation,))
        db.execute('''CREATE TABLE knowledge_heads (
            claim TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL,
            envelope TEXT NOT NULL, confirmed_at TEXT NOT NULL)''')
        db.execute('''CREATE TABLE knowledge_proposals (
            id TEXT PRIMARY KEY NOT NULL, claim TEXT NOT NULL,
            base_revision INTEGER NOT NULL, base_envelope TEXT NOT NULL,
            envelope TEXT NOT NULL, payload BLOB NOT NULL, created_at TEXT NOT NULL)''')
        db.execute('''CREATE TABLE knowledge_decisions (
            proposal_id TEXT PRIMARY KEY NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('approved','rejected')),
            reason TEXT NOT NULL CHECK (reason IN ('review_approved','review_rejected','stale_base')),
            head_before INTEGER NOT NULL, result_revision INTEGER, decided_at TEXT NOT NULL,
            CHECK ((status='approved' AND result_revision=head_before+1 AND result_revision IS NOT NULL)
                OR (status='rejected' AND result_revision IS NULL)))''')

    def _permitted(self, ref):
        return ref['access']['policy_ref'] == self.policy

    def _source(self, ref, raw):
        _local_reference(self.scope, ref)
        # Minimal product profile: complete, interval-based searchable passages.
        if (not self._permitted(ref) or ref['coverage']['status'] != 'complete'
                or 'valid_from' not in ref or 'passage_id' not in ref['locator']):
            raise EvidenceInvalid('invalid_product_source')
        _verify_bytes(ref, raw)
        if not 1 <= len(raw) <= _MAX_TEXT_BYTES:
            raise EvidenceInvalid('invalid_text')
        try:
            if not raw.decode('utf-8').strip():
                raise EvidenceInvalid('invalid_text')
        except UnicodeError as exc:
            raise EvidenceInvalid('invalid_text') from exc

    @staticmethod
    def _head(db, claim):
        return db.execute('SELECT * FROM knowledge_heads WHERE claim=?', (claim,)).fetchone()

    @staticmethod
    def _claim(claim):
        if not _token(claim):
            raise EvidenceInvalid('invalid_claim')

    def _publish(self, db, claim, ref, raw, at, *, parents=()):
        catalog = KnowledgeCatalog(db)
        if parents and catalog.evidence.read_revision(
                parents[0], request_scope=self.scope.evidence_scope(), authorize=self._permitted) is None:
            raise ReviewConflict('missing_base_original')
        catalog.evidence.append(ref, raw)
        catalog.register(self.scope, claim, ref)
        catalog.confirm(self.scope, ref, at, supersedes=parents)

    def baseline(self, claim, reference, raw):
        """Trusted import of an already-confirmed local baseline, once per claim."""
        self._claim(claim)
        self._source(reference, raw)
        at = _event_key(_time(reference['known_at']))
        with self._transaction('rw') as db:
            if self._head(db, claim) is not None:
                raise ReviewConflict('baseline_exists')
            if at > _utc_now():
                raise EvidenceInvalid('future_baseline')
            self._publish(db, claim, reference, raw, at)
            db.execute('INSERT INTO knowledge_heads VALUES (?, 1, ?, ?)', (claim, _encode(reference), at))
        return {'revision': 1, 'reference': reference}

    def propose(self, claim, base_revision, base_reference, reference, raw):
        self._claim(claim)
        if not _positive(base_revision):
            raise EvidenceInvalid('invalid_base')
        _local_reference(self.scope, base_reference)
        self._source(reference, raw)
        ident = uuid4().hex
        with self._transaction('rw') as db:
            head = self._head(db, claim)
            if head is None or (head['revision'], head['envelope']) != (base_revision, _encode(base_reference)):
                raise ReviewConflict('stale_base')
            created_at = _utc_now()
            if _event_key(_time(reference['known_at'])) > created_at:
                raise EvidenceInvalid('future_source')
            db.execute('INSERT INTO knowledge_proposals VALUES (?, ?, ?, ?, ?, ?, ?)',
                       (ident, claim, base_revision, head['envelope'], _encode(reference), raw, created_at))
            return self._proposal(db, ident)

    @staticmethod
    def _row(db, ident):
        row = db.execute('SELECT * FROM knowledge_proposals WHERE id=?', (ident,)).fetchone()
        if row is None:
            raise ProposalNotFound
        return row

    @staticmethod
    def _decision(db, ident):
        row = db.execute('SELECT * FROM knowledge_decisions WHERE proposal_id=?', (ident,)).fetchone()
        return dict(row) if row is not None else None

    def _proposal(self, db, ident):
        row = self._row(db, ident)
        decision = self._decision(db, ident)
        return {'id': ident, 'claim': row['claim'], 'base_revision': row['base_revision'],
                'base_reference': json.loads(row['base_envelope']), 'created_at': row['created_at'],
                'candidate': {'reference': json.loads(row['envelope']), 'original_bytes_hex': row['payload'].hex()},
                'status': 'pending' if decision is None else decision['status'], 'decision': decision}

    def proposal(self, ident):
        with self._transaction('ro') as db:
            return self._proposal(db, ident)

    def decide(self, ident, action):
        if action not in ('approve', 'reject'):
            raise EvidenceInvalid('invalid_decision')
        with self._transaction('rw') as db:
            proposal = self._row(db, ident)
            previous = self._decision(db, ident)
            if previous is not None:
                return previous  # terminal, including retries with a different action
            claim = proposal['claim']
            head = self._head(db, claim)
            revision = head['revision']
            at = _utc_now()
            result = None
            if (revision, head['envelope']) != (proposal['base_revision'], proposal['base_envelope']):
                status, reason = 'rejected', 'stale_base'
            elif action == 'reject':
                status, reason = 'rejected', 'review_rejected'
            else:
                if at <= head['confirmed_at'] or at < proposal['created_at']:
                    raise ReviewConflict('review_clock_not_monotonic')
                ref, raw = json.loads(proposal['envelope']), proposal['payload']
                self._source(ref, raw)
                result = revision + 1
                updated = db.execute('''UPDATE knowledge_heads SET revision=?, envelope=?, confirmed_at=?
                    WHERE claim=? AND revision=? AND envelope=?''',
                    (result, proposal['envelope'], at, claim, proposal['base_revision'], proposal['base_envelope']))
                if updated.rowcount != 1:
                    raise ReviewConflict('head_changed')
                self._publish(db, claim, ref, raw, at, parents=(json.loads(proposal['base_envelope']),))
                status, reason = 'approved', 'review_approved'
            db.execute('INSERT INTO knowledge_decisions VALUES (?, ?, ?, ?, ?, ?)',
                       (ident, status, reason, revision, result, at))
            return self._decision(db, ident)

    @contextmanager
    def query(self, *, published_only=False):
        with self._transaction('ro') as db:
            yield self._query(db, published_only=published_only)

    def _query(self, db, *, published_only):
        def authorize(op, ref):
            return self._permitted(ref) and (not published_only or db.execute('''SELECT 1
                FROM knowledge_versions WHERE identity=? AND scope_key=? AND envelope=? AND confirmed_at IS NOT NULL''',
                (_identity(ref), self.scope.key(), _encode(ref))).fetchone() is not None)

        return KnowledgeQuery(KnowledgeCatalog(db),
            grant=lambda op, scope: scope == self.scope and op in ('search', 'detail'),
            authorize=authorize)

    def published_page(self, after, limit):
        if type(after) is not int or not 0 <= after <= 2**63 - 1 or type(limit) is not int or not 1 <= limit <= 32:
            raise EvidenceInvalid('invalid_catalog_page')
        with self._transaction('ro') as db:
            rows = db.execute('''SELECT rowid, envelope FROM knowledge_versions
                WHERE scope_key=? AND confirmed_at IS NOT NULL AND rowid>?
                ORDER BY rowid LIMIT ?''', (self.scope.key(), after, limit + 1)).fetchall()
            query = self._query(db, published_only=True)
            references = []
            for row in rows[:limit]:
                detail = query.archive(self.scope, json.loads(row['envelope']))
                if detail is None:
                    # A missing or unauthorized original is not an empty, complete catalog.
                    raise ReviewConflict('published_catalog_unverifiable')
                references.append(detail.record.reference)
            return {'references': references, 'next_after': rows[limit - 1]['rowid'] if len(rows) > limit else None}

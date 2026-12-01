"""Bounded local PS-011 read adapter. Not a public API or an HA reader."""
from __future__ import annotations

from collections import defaultdict
from contextlib import closing
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import math
import re
import sqlite3

from .evidence_bundle import EvidenceInvalid, _time, _token, validate_reference
from .evidence_store import EvidenceStore, _encode, _event_key, _identity


_MAX_COHORT = 128
_MAX_TEXT_BYTES = 16_384


@dataclass(frozen=True)
class Scope:
    project_id: str
    instance_id: str
    knowledge_area_id: str
    binding_id: str

    def evidence_scope(self):
        return dict(project_id=self.project_id, instance_id=self.instance_id,
                    knowledge_area_id=self.knowledge_area_id)

    def key(self):
        parts = (*self.evidence_scope().values(), self.binding_id)
        if not all(_token(part) for part in parts):
            raise EvidenceInvalid('invalid_scope')
        return _encode(parts)


@dataclass(frozen=True)
class Stand:
    label: str
    effective_at: str
    as_known_at: str

    def normalized(self):
        if (type(self.label) is not str or not 1 <= len(self.label) <= 80
                or not self.label.isprintable() or not self.label.strip()):
            raise EvidenceInvalid('invalid_label')
        return Stand(self.label, _event_key(_time(self.effective_at)), _event_key(_time(self.as_known_at)))


@dataclass(frozen=True)
class Record:
    reference: dict
    payload: bytes


@dataclass(frozen=True)
class ArchiveDetail:
    record: Record  # Only the addressed original; no claim about the current stand.


@dataclass(frozen=True)
class SearchResult:
    stand: Stand
    retrieval: str  # not_run / fulltext / hybrid
    hits: tuple[Record, ...] = ()
    conflicts: tuple[tuple[Record, ...], ...] = ()


@dataclass(frozen=True)
class _Candidate:
    claim: str
    record: Record
    text: str


def _local_reference(scope, ref):
    validate_reference(ref, request_scope=scope.evidence_scope())
    if ref['source_kind'] != 'knowledge' or ref['provenance']['kind'] == 'external':
        raise EvidenceInvalid('unsupported_source')


class KnowledgeCatalog:
    """Trusted append/confirm interface; originals stay in PS-010's store.

    Caller owns the connection, commits and ingestion authorization. A catalog
    row must survive missing payloads: otherwise an older claim could revive.
    """

    def __init__(self, db: sqlite3.Connection):
        self.db = db
        self.evidence = EvidenceStore(db)

    def initialize(self):
        self.db.execute('''CREATE TABLE IF NOT EXISTS knowledge_versions (
            identity TEXT PRIMARY KEY NOT NULL, scope_key TEXT NOT NULL,
            claim TEXT NOT NULL, envelope TEXT NOT NULL, known_at TEXT NOT NULL,
            valid_from TEXT, valid_to TEXT, point_at TEXT,
            confirmed_at TEXT, supersedes TEXT NOT NULL DEFAULT '[]'
        )''')
        self.db.execute('''CREATE INDEX IF NOT EXISTS knowledge_versions_scope
                           ON knowledge_versions(scope_key, confirmed_at, known_at)''')

    def register(self, scope: Scope, claim: str, ref: dict, *, point_at: str | None = None):
        """Index an exact PS-010 reference as an open proposal, not a search hit.

        The trusted importer attests any point event time separately from
        observed_at (which can be the acquisition time of a passage).
        """
        key = scope.key()
        _local_reference(scope, ref)
        if not _token(claim):
            raise EvidenceInvalid('invalid_claim')
        known = _event_key(_time(ref['known_at']))
        if point_at is not None:
            point_at = _event_key(_time(point_at))
            if 'valid_from' in ref or point_at > known:
                raise EvidenceInvalid('invalid_point')
        if self.evidence.read_revision(ref, request_scope=scope.evidence_scope(), authorize=lambda _: True) is None:
            raise EvidenceInvalid('missing_original')
        bounds = tuple(_event_key(_time(ref[name])) if name in ref else None for name in ('valid_from', 'valid_to'))
        self.db.execute('''INSERT INTO knowledge_versions
            (identity, scope_key, claim, envelope, known_at, valid_from, valid_to, point_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)''', (_identity(ref), key, claim, _encode(ref), known, *bounds, point_at))

    def confirm(self, scope: Scope, ref: dict, at: str, *, supersedes: tuple[dict, ...] = ()):
        """One-way trusted review. Only explicit, already confirmed parents count."""
        key = scope.key()
        _local_reference(scope, ref)
        at = _event_key(_time(at))
        if (at < _event_key(_time(ref['known_at'])) or type(supersedes) is not tuple
                or len(supersedes) > _MAX_COHORT):
            raise EvidenceInvalid('invalid_confirmation')
        identity = _identity(ref)
        row = self.db.execute('''SELECT claim FROM knowledge_versions
            WHERE scope_key=? AND identity=? AND envelope=? AND confirmed_at IS NULL''',
                              (key, identity, _encode(ref))).fetchone()
        if row is None:
            raise EvidenceInvalid('not_open')
        parents = set()
        for parent in supersedes:
            _local_reference(scope, parent)
            parent_id = _identity(parent)
            found = self.db.execute('''SELECT 1 FROM knowledge_versions
                WHERE scope_key=? AND identity=? AND envelope=? AND claim=? AND confirmed_at<=?''',
                                    (key, parent_id, _encode(parent), row[0], at)).fetchone()
            if found is None or parent_id in parents:
                raise EvidenceInvalid('invalid_predecessor')
            parents.add(parent_id)
        updated = self.db.execute('''UPDATE knowledge_versions SET confirmed_at=?, supersedes=?
            WHERE identity=? AND confirmed_at IS NULL''', (at, _encode(sorted(parents)), identity))
        if updated.rowcount != 1:
            raise EvidenceInvalid('not_open')

    def contains(self, scope, ref):
        return self.db.execute('''SELECT 1 FROM knowledge_versions
            WHERE scope_key=? AND identity=? AND envelope=?''',
                               (scope.key(), _identity(ref), _encode(ref))).fetchone() is not None

    def applicable(self, scope, stand):
        effect, known = stand.effective_at, stand.as_known_at
        rows = self.db.execute('''SELECT identity, claim, envelope, supersedes FROM knowledge_versions
            WHERE scope_key=? AND confirmed_at<=? AND known_at<=?
              AND ((valid_from<=? AND (valid_to IS NULL OR ?<valid_to)) OR point_at=?)
            ORDER BY identity LIMIT ?''', (scope.key(), known, known, effect, effect, effect,
                                           _MAX_COHORT + 1)).fetchall()
        if len(rows) > _MAX_COHORT:
            return None  # Refuse to rank a truncated cohort or miss a competing claim.
        replaced = {parent for _, _, _, parents in rows for parent in json.loads(parents)}
        return tuple((claim, json.loads(ref)) for identity, claim, ref, _ in rows if identity not in replaced)


def _bm25(question, candidates, limit):
    terms = re.findall(r'[^\W_]+', question)
    if not terms:
        return ()
    # Per-stand corpus: even term statistics cannot see rejected versions.
    with closing(sqlite3.connect(':memory:')) as db:
        db.execute('CREATE VIRTUAL TABLE corpus USING fts5(body)')
        db.executemany('INSERT INTO corpus(rowid, body) VALUES (?, ?)',
                       ((i, candidate.text) for i, candidate in enumerate(candidates, 1)))
        match = ' OR '.join(f'"{term}"' for term in terms)
        return tuple(rowid - 1 for (rowid,) in db.execute('''SELECT rowid FROM corpus WHERE corpus MATCH ?
            ORDER BY bm25(corpus), rowid LIMIT ?''', (match, limit)))


class EmbeddingUnavailable(RuntimeError):
    """Provider unavailable or incompatible response; safe to use full text."""


def _vector_rank(vectors, count, limit):
    if not isinstance(vectors, (tuple, list)) or len(vectors) != count + 1:
        raise EmbeddingUnavailable('invalid embedding count')
    normal = []
    for vector in vectors:
        if (not isinstance(vector, (tuple, list)) or not 1 <= len(vector) <= 8192
                or (normal and len(vector) != len(normal[0]))
                or any(type(x) not in (float, int) or not -math.inf < x < math.inf for x in vector)):
            raise EmbeddingUnavailable('invalid vector')
        scale = max(map(abs, vector))
        if scale == 0:
            raise EmbeddingUnavailable('zero vector')
        scaled = [x / scale for x in vector]
        norm = math.hypot(*scaled)
        normal.append(tuple(x / norm for x in scaled))
    ranked = sorted(range(count), key=lambda i: -math.fsum(a*b for a, b in zip(normal[0], normal[i+1])))
    return tuple(ranked[:limit])


def _fuse(bm25, vector, limit):
    scores = defaultdict(float)
    for branch in (bm25, vector):
        for rank, index in enumerate(branch, 1):
            scores[index] += 1 / (60 + rank)
    return tuple(sorted(scores, key=lambda index: (-scores[index], index))[:limit])


def _utc_now():
    return _event_key(datetime.now(timezone.utc))


class KnowledgeQuery:
    """Entry point for authorized local callers, with an optional embedder.

    grant(operation, scope) checks stable binding and the right to query it;
    authorize(operation, reference) checks the exact projection/fields under
    current policy. Callbacks must explicitly return True. Never populate
    them from request parameters. observe is a trusted lab-only trace sink.
    """

    def __init__(self, catalog: KnowledgeCatalog, *, grant, authorize,
                 clock=_utc_now, embed=None, observe=None):
        self.catalog = catalog
        self.grant = grant
        self.authorize = authorize
        self.clock = clock
        self.embed = embed
        self.observe = observe

    def live(self, scope: Scope, question: str, *, limit: int = 8):
        now = self.clock()
        return self._search(scope, question, Stand('Live', now, now).normalized(), limit)

    def history(self, scope: Scope, question: str, stand: Stand, *, limit: int = 8):
        return self._search(scope, question, stand.normalized(), limit)

    def compare(self, scope: Scope, question: str, left: Stand, right: Stand, *, limit: int = 8):
        a, b = left.normalized(), right.normalized()
        if a.label == b.label:
            raise EvidenceInvalid('duplicate_label')
        # Prepare each side just before its own ranking/embedding. Then
        # recheck each nonempty cohort before returning the comparison.
        self._request(scope, question, limit)
        l_records = self._prepare(scope, a)
        l_result = self._rank(question, a, l_records, limit)
        r_records = self._prepare(scope, b)
        r_result = self._rank(question, b, r_records, limit)
        return self._verified(scope, l_result, l_records), self._verified(scope, r_result, r_records)

    def archive(self, scope: Scope, ref: dict):
        try:
            scope.key()
            _local_reference(scope, ref)
        except EvidenceInvalid:
            return None
        ref = deepcopy(ref)
        if not self._permitted('detail', scope, ref) or not self.catalog.contains(scope, ref):
            return None
        record = self._read('detail', scope, ref)
        return ArchiveDetail(record) if record is not None else None

    def _permitted(self, operation, scope, ref):
        return self.grant(operation, scope) is True and self.authorize(operation, deepcopy(ref)) is True

    def _read(self, operation, scope, ref, stand=None):
        # Reuse the PS-010 time guard for interval evidence. Attested point
        # evidence has no interval and is selected by the catalog instead.
        cutoffs = {} if stand is None or 'valid_from' not in ref else {
            'effective_at': stand.effective_at, 'as_known_at': stand.as_known_at}
        found = self.catalog.evidence.read_revision(ref, request_scope=scope.evidence_scope(),
                    authorize=lambda item: self._permitted(operation, scope, item), **cutoffs)
        return Record(*found) if found is not None else None

    @staticmethod
    def _request(scope, question, limit):
        scope.key()
        if (type(question) is not str or not 1 <= len(question) <= 512 or not question.strip()
                or not question.isprintable() or type(limit) is not int or not 1 <= limit <= 32):
            raise EvidenceInvalid('invalid_search')

    def _prepare(self, scope, stand):
        if self.grant('search', scope) is not True:
            return ()
        applicable = self.catalog.applicable(scope, stand)
        if not applicable:
            return ()
        groups = defaultdict(list)
        for claim, ref in applicable:
            groups[claim].append(ref)
        admitted = []
        for claim, refs in groups.items():
            group = []
            for ref in refs:
                record = self._read('search', scope, ref, stand)
                if record is None or not 1 <= len(record.payload) <= _MAX_TEXT_BYTES:
                    break
                try:
                    text = record.payload.decode('utf-8')
                except UnicodeDecodeError:
                    break
                group.append(_Candidate(claim, record, text))
            else:
                # Never rank a partial group: a hidden or broken opponent
                # neither wins nor turns a visible source into a sole answer.
                admitted.extend(group)
        if not all(self._permitted('search', scope, c.record.reference) for c in admitted):
            return ()
        return tuple(admitted)

    def _search(self, scope, question, stand, limit):
        self._request(scope, question, limit)
        candidates = self._prepare(scope, stand)
        return self._verified(scope, self._rank(question, stand, candidates, limit), candidates)

    def _verified(self, scope, result, candidates):
        if candidates and candidates != self._prepare(scope, result.stand):
            return SearchResult(result.stand, 'not_run')
        return result

    def _trace(self, event, candidates, *branches):
        if self.observe is not None:
            if not branches:
                self.observe(event)
            else:
                self.observe(event, *(tuple(candidates[i].record.reference['revision'] for i in branch)
                                      for branch in branches))

    def _rank(self, question, stand, candidates, limit):
        if not candidates:
            return SearchResult(stand, 'not_run')
        all_indices = range(len(candidates))
        self._trace('bm25_input', candidates, all_indices)
        text = _bm25(question, candidates, limit)
        retrieval, selected = 'fulltext', text
        if self.embed is not None:
            self._trace('vector_input', candidates, all_indices)
            try:
                vectors = self.embed((question, *(c.text for c in candidates)))
                vector = _vector_rank(vectors, len(candidates), limit)
            except (OSError, EmbeddingUnavailable):
                self._trace('embedding_unavailable', candidates)
            else:
                self._trace('fusion_input', candidates, text, vector)
                retrieval, selected = 'hybrid', _fuse(text, vector, limit)
        groups = defaultdict(list)
        for c in candidates:
            groups[c.claim].append(c.record)
        hits, conflicts, emitted = [], [], set()
        for index in selected:
            claim = candidates[index].claim
            if claim in emitted:
                continue
            emitted.add(claim)
            group = groups[claim]
            if len(group) > 1:
                conflicts.append(tuple(group))
            else:
                hits.append(group[0])
        return SearchResult(stand, retrieval, tuple(hits), tuple(conflicts))
